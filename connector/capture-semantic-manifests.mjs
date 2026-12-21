// Semantic manifest capture for source AND target Atlassian sites
// (operator-token transport; component capture itself lives in the shared
// core src/semantic-capture.js, also used by the Forge asApp resolver).
//
// The Semantic Recovery Diff (src/core/semantic-recovery-diff.js) compares a
// source manifest (before) against a restored manifest (after) per component
// — data, configuration, permission, workflow, user, dependency — but until
// now manifests came from export bundles or hand-written JSON. This connector
// captures both manifests directly from the two sites through official
// Atlassian REST APIs, so the before/after comparison is read from the sites
// themselves instead of from whatever an export happened to carry.
//
// Fail-closed contract, same posture as capture-empty-target.mjs:
//   - Identity first: cloudId is read from the site (/_edge/tenant_info) and
//     the API token is proven against /rest/api/3/myself. If either fails,
//     NO manifest is emitted — a manifest without a proven site and a proven
//     credential is not evidence.
//   - Per component: exhaustive pagination or nothing. A component whose
//     registry cannot be read completely (HTTP error, unexpected shape,
//     pagination cap, duplicate semantic id, row missing its key) is emitted
//     as present:false with the failure named, and its partial items are
//     discarded. The diff then classifies it UNVERIFIED with zero credit —
//     never IDENTICAL, never silently dropped.
//   - Dependency is present:false by construction unless the operator
//     supplies a complete dependency inventory: Marketplace apps, automation
//     rules and the IdP cannot be listed through an Atlassian API token, so
//     this connector refuses to call its observable subset (webhooks,
//     application roles — recorded under capture.observedDependencies) a
//     complete dependency registry. Operator-supplied items are labelled
//     operator-declared in the capture provenance; they are not API-verified.
//   - Source and target must be different tenants: identical site URL or
//     identical cloudId is refused, because a site diffed against itself is
//     trivially IDENTICAL and proves nothing about a restore.
//   - Semantic ids are stable across tenants where the API allows it
//     (project/issue/space keys, scheme/workflow/status/priority names,
//     SHA-256 of account ids). Numeric ids that a restore remaps (Confluence
//     page ids) stay numeric on purpose: the remap is a finding, not noise
//     to normalize away.
//   - Content is hashed, not copied: issue summaries, page/space/project
//     names, display names, emails and webhook URLs enter the manifest only
//     as SHA-256 hashes. Equality is still decidable; the artifact does not
//     become a second copy of the tenant's content. The API token and the
//     operator email never enter any artifact.
//
// What this does NOT prove: capturing two manifests proves what the APIs
// reported at capture time, within each component's declared scope (see
// capture.componentStatus[*].scope). It is not a backup, not a restore, and
// not proof that a restore preserved anything — that verdict belongs to the
// diff over a source captured BEFORE and a target captured AFTER a real
// restore, and even an IDENTICAL diff is scoped to what was captured
// (comments, worklogs, page bodies and attachment binaries are out of
// scope and named in capture.notCaptured). No live run is claimed by this
// file: without operator env credentials the CLI refuses to run.
//
// Credentials (env only, never argv, never written to disk):
//   source: BB_SOURCE_EMAIL / BB_SOURCE_TOKEN
//   target: BB_TARGET_EMAIL / BB_TARGET_TOKEN
//   fallback for either side: ATLASSIAN_EMAIL / ATLASSIAN_API_TOKEN
// (one Atlassian account with access to both sites may serve both sides).
//
// Usage:
//   BB_SOURCE_TOKEN=... BB_TARGET_TOKEN=... \
//   node connector/capture-semantic-manifests.mjs \
//     --source-site https://<source>.atlassian.net \
//     --target-site https://<target>.atlassian.net \
//     --target-kind atlassian-tenant --out-dir ./semantic-capture
// Writes source-manifest.json, target-manifest.json, diff.json and
// capture-report.json. Exit codes: 0 diff complete (every component
// IDENTICAL), 3 capture succeeded but diff incomplete (changed / missing /
// unverified components named), 1 usage or identity/capture error (no
// manifest claim is emitted).
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { normalizeSiteUrl } from './capture-empty-target.mjs';
import {
  CAPTURE_SCHEMA, COMPONENT_SCOPES, NOT_CAPTURED, CaptureError,
  captureManifestWithTransport, diffSemanticManifests, hashRef,
  validateOperatorDependencies,
} from '../src/semantic-capture.js';

export { CAPTURE_SCHEMA, COMPONENT_SCOPES, NOT_CAPTURED,
  validateOperatorDependencies };

// One site's API reader over fetch + Basic auth. Throws CaptureError with
// the path and status named; the shared core turns component-level throws
// into present:false with that failure recorded.
function siteGet({ siteUrl, email, token, fetchFn }) {
  const base = normalizeSiteUrl(siteUrl);
  const auth = 'Basic ' + Buffer.from(`${email}:${token}`).toString('base64');
  const get = async (path, { authenticated = true } = {}) => {
    let res;
    try {
      res = await fetchFn(`${base}${path}`, {
        headers: { Accept: 'application/json',
          ...(authenticated ? { Authorization: auth } : {}) },
        ...(typeof AbortSignal !== 'undefined' && AbortSignal.timeout
          ? { signal: AbortSignal.timeout(60_000) } : {}),
      });
    } catch (e) {
      throw new CaptureError(`capture ${path} request failed (${e.message}); ` +
        'refusing partial registry');
    }
    if (!res.ok)
      throw new CaptureError(`capture ${path} HTTP ${res.status}; ` +
        'refusing partial registry');
    try { return await res.json(); }
    catch { throw new CaptureError(`capture ${path} returned non-JSON; ` +
      'refusing partial registry'); }
  };
  return { base, get };
}

export async function captureSemanticManifest({
  siteUrl, email, token, fetchFn = fetch, role = 'site',
  label = null, targetKind = null, capturedAt = new Date().toISOString(),
  liveCapture = false, operatorDependencies = null,
} = {}) {
  if (!email || !token)
    throw new CaptureError(`${role} credentials required via env API token ` +
      '(BB_SOURCE_EMAIL/BB_SOURCE_TOKEN, BB_TARGET_EMAIL/BB_TARGET_TOKEN, ' +
      'or ATLASSIAN_EMAIL/ATLASSIAN_API_TOKEN); none is created here and ' +
      'no live capture is claimed without them');
  // Validate the operator inventory before any fetch, so a malformed
  // declaration fails fast instead of after two site captures.
  validateOperatorDependencies(operatorDependencies, role);
  const api = siteGet({ siteUrl, email, token, fetchFn });

  // Identity gate: site identity from the site, credential proven live.
  // Failure here emits nothing.
  const tenant = await api.get('/_edge/tenant_info', { authenticated: false });
  const cloudId = tenant?.cloudId || tenant?.cloudID || null;
  if (!cloudId)
    throw new CaptureError(`${role} tenant_info carried no cloudId; ` +
      'refusing manifest without site identity');
  const myself = await api.get('/rest/api/3/myself');
  if (!myself?.accountId)
    throw new CaptureError(`${role} /myself carried no accountId; ` +
      'credential not proven, refusing manifest');

  return captureManifestWithTransport({
    getJira: path => api.get(path),
    getConfluence: path => api.get(path),
    cloudId, operatorAccountHash: hashRef(myself.accountId),
    role, label, targetKind, capturedAt, liveCapture,
    operatorDependencies, siteUrl: api.base,
    method: 'connector/capture-semantic-manifests.mjs: official Atlassian ' +
      'REST APIs, exhaustive pagination per component; a component that ' +
      'cannot be read completely is present:false with the failure named',
  });
}

// Capture both sides and diff them. Refuses a self-diff before any fetch
// (same URL) and after identity capture (same cloudId behind two URLs).
export async function captureSemanticManifestPair({
  source, target, fetchFn = fetch, fetchFnForRole = null,
  capturedAt = new Date().toISOString(), liveCapture = false,
} = {}) {
  if (!source?.siteUrl || !target?.siteUrl)
    throw new CaptureError('source and target site URLs are required');
  if (normalizeSiteUrl(source.siteUrl) === normalizeSiteUrl(target.siteUrl))
    throw new CaptureError('source and target are the same site; a site ' +
      'diffed against itself proves nothing about a restore');
  const pick = role => (fetchFnForRole ? fetchFnForRole(role) : fetchFn);
  const sourceManifest = await captureSemanticManifest({
    ...source, role: 'source', fetchFn: pick('source'),
    capturedAt, liveCapture });
  const targetManifest = await captureSemanticManifest({
    ...target, role: 'target', fetchFn: pick('target'),
    capturedAt, liveCapture });
  const { diff } = diffSemanticManifests(sourceManifest, targetManifest,
    { refuseSameTenant: true });
  return { sourceManifest, targetManifest, diff,
    report: {
      schema: CAPTURE_SCHEMA, capturedAt, liveCapture: liveCapture === true,
      source: { siteUrl: sourceManifest.capture.siteUrl,
        cloudId: sourceManifest.capture.cloudId,
        complete: sourceManifest.capture.complete,
        componentStatus: sourceManifest.capture.componentStatus },
      target: { siteUrl: targetManifest.capture.siteUrl,
        cloudId: targetManifest.capture.cloudId,
        complete: targetManifest.capture.complete,
        componentStatus: targetManifest.capture.componentStatus },
      diff: { score: diff.score, complete: diff.complete,
        verdict: diff.verdict,
        unverifiedComponents: diff.unverifiedComponents,
        missingComponents: diff.missingComponents,
        components: diff.components.map(c => ({ component: c.component,
          status: c.status, sourceCount: c.sourceCount,
          restoredCount: c.restoredCount })) },
      productionEvidence: false, restoreProven: false,
      note: 'Capture + diff only. An IDENTICAL diff is scoped to the ' +
        'captured registries; it does not by itself prove a clean ' +
        'Atlassian tenant restore.',
    } };
}

function argValue(args, name, fallback = null) {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
}

const readDependencyFile = (args, name, role) => {
  const path = argValue(args, name);
  if (!path) return null;
  let parsed;
  try { parsed = JSON.parse(readFileSync(path, 'utf8')); }
  catch (e) { throw new CaptureError(`${role} dependency file unreadable: ${e.message}`); }
  return validateOperatorDependencies(parsed, role) && parsed;
};

export async function runCaptureSemanticManifestsCli(argv, env = process.env) {
  const sourceSite = argValue(argv, 'source-site', env.BB_SOURCE_SITE || null);
  const targetSite = argValue(argv, 'target-site', env.BB_TARGET_SITE || null);
  if (!sourceSite || !targetSite)
    throw new CaptureError('--source-site and --target-site ' +
      '(https://<site>.atlassian.net) are required');
  const outDir = argValue(argv, 'out-dir', './semantic-capture');
  const result = await captureSemanticManifestPair({
    liveCapture: true,
    source: { siteUrl: sourceSite,
      email: env.BB_SOURCE_EMAIL || env.ATLASSIAN_EMAIL,
      token: env.BB_SOURCE_TOKEN || env.ATLASSIAN_API_TOKEN,
      label: argValue(argv, 'source-label'),
      operatorDependencies: readDependencyFile(argv, 'source-dependencies', 'source') },
    target: { siteUrl: targetSite,
      email: env.BB_TARGET_EMAIL || env.ATLASSIAN_EMAIL,
      token: env.BB_TARGET_TOKEN || env.ATLASSIAN_API_TOKEN,
      label: argValue(argv, 'target-label'),
      targetKind: argValue(argv, 'target-kind'),
      operatorDependencies: readDependencyFile(argv, 'target-dependencies', 'target') },
  });
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'source-manifest.json'),
    JSON.stringify(result.sourceManifest, null, 2));
  writeFileSync(join(outDir, 'target-manifest.json'),
    JSON.stringify(result.targetManifest, null, 2));
  writeFileSync(join(outDir, 'diff.json'), JSON.stringify(result.diff, null, 2));
  writeFileSync(join(outDir, 'capture-report.json'),
    JSON.stringify(result.report, null, 2));
  console.log(JSON.stringify({ ...result.report, outDir,
    next: 'node connector/semantic-recovery-diff.mjs --source ' +
      `${join(outDir, 'source-manifest.json')} --restored ` +
      `${join(outDir, 'target-manifest.json')}` }, null, 2));
  return result.diff.complete ? 0 : 3;
}

if (process.argv[1] &&
    resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  runCaptureSemanticManifestsCli(process.argv.slice(2))
    .then(code => process.exit(code))
    .catch(e => {
      console.error(JSON.stringify({ ok: false, error: e.message }));
      process.exit(1);
    });
}
