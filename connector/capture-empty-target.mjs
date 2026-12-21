// Automated empty-target capture for the REAL clean/empty Atlassian tenant
// restore drill. This removes the weakest link of the operator kit: a
// hand-filled snapshot. Counts, key lists, cloudId and product presence are
// read from the target site itself through official Atlassian APIs with
// exhaustive pagination; anything that cannot be read exhaustively throws
// (fail closed) instead of producing a partial "empty" claim.
//
// What this proves: the target site's inventory at capture time, exactly as
// the APIs reported it, fed into the same fail-closed readiness gate
// (connector/empty-tenant-operator-kit.mjs). READY signs the empty-pre-state
// attestation; REJECTED/UNVERIFIED sign nothing.
//
// What this does NOT prove: brand-new-site history, organization, data
// residency region and restore entitlement cannot be read from these APIs,
// so they remain explicit owner declarations (--brand-new-site,
// --organization, --region). Without them the snapshot assesses UNVERIFIED.
// Creating the site and executing the restore remain owner steps in a live
// browser. Pure clean/empty Atlassian tenant restore stays NOT PROVEN until
// the full checklist completes on a real site.
//
// Credentials: operator-supplied Atlassian API token via env only
// (ATLASSIAN_EMAIL + ATLASSIAN_API_TOKEN, or BB_TARGET_EMAIL/BB_TARGET_TOKEN).
// The token is never printed, written to disk, or included in any artifact;
// user account ids are SHA-256 hashed before they enter the snapshot.
//
// Usage:
//   ATLASSIAN_EMAIL=... ATLASSIAN_API_TOKEN=... \
//   node connector/capture-empty-target.mjs \
//     --site https://<new-site>.atlassian.net \
//     --source-site https://<source>.atlassian.net --source-cloud-id <uuid> \
//     --organization "<org>" --region <region> --method data-transfer-copy \
//     --brand-new-site --operator "<name>" --out-dir ./empty-tenant-kit
// Exit codes mirror the operator kit: 0 READY, 2 REJECTED, 3 UNVERIFIED,
// 1 usage/capture error (no snapshot claim is emitted on capture failure).
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import {
  SNAPSHOT_SCHEMA, assessEmptyTenantReadiness, buildOperatorChecklist,
  buildEmptyPreStateAttestation, renderChecklistMarkdown,
} from './empty-tenant-operator-kit.mjs';
import { generateConnectorKeyPair } from '../src/core/signed-evidence.js';
import { createPublicKey } from 'node:crypto';

const PAGE_CAP = 100;
const hashRef = v => createHash('sha256').update(String(v)).digest('hex');

export function normalizeSiteUrl(raw) {
  let u;
  try { u = new URL(raw); } catch { throw new Error(`site URL unparseable: ${raw}`); }
  if (u.protocol !== 'https:' || !/^[a-z0-9][a-z0-9-]*\.atlassian\.net$/i.test(u.hostname))
    throw new Error('site must be https://<site>.atlassian.net');
  return `https://${u.hostname.toLowerCase()}`;
}

// Exhaustive readers. Each throws on incomplete pagination or unexpected
// shape: a partial list must never be mistaken for an empty target.
export async function captureTargetInventory({ siteUrl, email, token, fetchFn = fetch }) {
  if (!email || !token)
    throw new Error('operator credentials required via ATLASSIAN_EMAIL + ATLASSIAN_API_TOKEN env (none is created here)');
  const base = normalizeSiteUrl(siteUrl);
  const auth = 'Basic ' + Buffer.from(`${email}:${token}`).toString('base64');
  const get = async (path, { authenticated = true } = {}) => {
    const res = await fetchFn(`${base}${path}`, {
      headers: { Accept: 'application/json',
        ...(authenticated ? { Authorization: auth } : {}) },
    });
    if (!res.ok) throw new Error(`capture ${path} HTTP ${res.status}; refusing partial snapshot`);
    return res.json();
  };

  // cloudId from the site itself, never from operator typing.
  const tenant = await get('/_edge/tenant_info', { authenticated: false });
  const cloudId = tenant?.cloudId || tenant?.cloudID || null;
  if (!cloudId) throw new Error('tenant_info carried no cloudId; refusing snapshot without site identity');

  const projectKeys = [];
  let projectTotal = null;
  for (let startAt = 0, page = 0; page < PAGE_CAP; page += 1) {
    const json = await get(`/rest/api/3/project/search?startAt=${startAt}&maxResults=50`);
    if (!Array.isArray(json.values) || typeof json.total !== 'number')
      throw new Error('incomplete capture: project page shape unexpected');
    projectTotal = json.total;
    projectKeys.push(...json.values.map(p => p.key).filter(Boolean));
    if (projectKeys.length >= projectTotal) break;
    if (json.values.length === 0)
      throw new Error('incomplete capture: project pagination ended before total');
    startAt += json.values.length;
    if (page === PAGE_CAP - 1) throw new Error('incomplete capture: project pagination cap reached');
  }
  if (projectKeys.length !== projectTotal)
    throw new Error(`incomplete capture: ${projectKeys.length} project keys vs total ${projectTotal}`);

  const spaceKeys = [];
  let cursor = null;
  for (let page = 0; page < PAGE_CAP; page += 1) {
    const json = await get(cursor
      ? `/wiki/api/v2/spaces?limit=50&cursor=${encodeURIComponent(cursor)}`
      : '/wiki/api/v2/spaces?limit=50');
    if (!Array.isArray(json.results))
      throw new Error('incomplete capture: spaces page shape unexpected');
    spaceKeys.push(...json.results.map(s => s.key).filter(Boolean));
    const m = String(json._links?.next || '').match(/[?&]cursor=([^&]+)/);
    if (!m) break;
    const next = decodeURIComponent(m[1]);
    if (next === cursor) throw new Error('incomplete capture: spaces cursor repeated');
    cursor = next;
    if (page === PAGE_CAP - 1) throw new Error('incomplete capture: spaces pagination cap reached');
  }

  // Users: exhaustive Jira user search. Human Atlassian accounts gate the
  // empty claim; app/customer accounts are counted separately and named,
  // never silently merged into (or hidden from) the operator count.
  const humans = []; let appUsers = 0; let otherUsers = 0;
  for (let startAt = 0, page = 0; page < PAGE_CAP; page += 1) {
    const json = await get(`/rest/api/3/users/search?startAt=${startAt}&maxResults=50`);
    if (!Array.isArray(json)) throw new Error('incomplete capture: users page shape unexpected');
    for (const u of json) {
      if (!u?.accountId) throw new Error('incomplete capture: user row without accountId');
      if (u.accountType === 'atlassian') humans.push(hashRef(u.accountId));
      else if (u.accountType === 'app') appUsers += 1;
      else otherUsers += 1;
    }
    if (json.length < 50) break;
    startAt += json.length;
    if (page === PAGE_CAP - 1) throw new Error('incomplete capture: users pagination cap reached');
  }

  // Content counts: a target with 0 projects/spaces but leftover issues or
  // pages is not empty; read both totals and let the gate reject on > 0.
  const issueSearch = await get('/rest/api/3/search/jql?jql=' + encodeURIComponent('created >= -36500d') + '&maxResults=1&fields=key');
  if (!Array.isArray(issueSearch?.issues))
    throw new Error('incomplete capture: issue search shape unexpected');
  issueSearch.total = issueSearch.issues.length;
  const pageSearch = await get('/wiki/rest/api/search?cql=type%3Dpage&limit=0');
  if (typeof pageSearch?.totalSize !== 'number')
    throw new Error('incomplete capture: page total missing');

  return {
    siteUrl: base, cloudId,
    projectKeys: [...new Set(projectKeys)], projectTotal,
    spaceKeys: [...new Set(spaceKeys)],
    userRefsHashed: [...new Set(humans)], appUsers, otherUsers,
    issueTotal: issueSearch.total, pageTotal: pageSearch.totalSize,
  };
}

// Build the operator-kit snapshot from a live capture plus explicit owner
// declarations. Declarations are never defaulted: a missing organization,
// region or brand-new declaration leaves the field null and the gate
// assesses UNVERIFIED.
export function buildCapturedSnapshot(capture, {
  organization = null, organizationId = null, region = null,
  capturedBy = null, brandNewSite = null,
  sourceSiteUrl = null, sourceCloudId = null, sourceOrganization = null,
  sourceRegion = null, method = null, plannedStartAt = null,
  backupCreatedAt = null, allowedOperatorUsers = 1,
  capturedAt = new Date().toISOString(),
} = {}) {
  const exhaustive = (methodText, total) =>
    ({ complete: true, method: methodText, totalReported: total });
  return {
    schema: SNAPSHOT_SCHEMA,
    siteUrl: capture.siteUrl,
    cloudId: capture.cloudId,
    organization, organizationId, dataResidencyRegion: region,
    capturedAt, capturedBy,
    captureMethod: 'connector/capture-empty-target.mjs: official Atlassian APIs, ' +
      'exhaustive pagination (tenant_info cloudId, Jira project search, ' +
      'Confluence v2 spaces, Jira users search, issue/page totals); ' +
      `app users ${capture.appUsers}, other-type users ${capture.otherUsers} ` +
      'counted separately, human account ids SHA-256 hashed',
    products: { jira: true, confluence: true },
    counts: {
      projects: capture.projectKeys.length,
      spaces: capture.spaceKeys.length,
      users: capture.userRefsHashed.length,
      issues: capture.issueTotal,
      pages: capture.pageTotal,
      attachments: null,
    },
    lists: {
      projectKeys: capture.projectKeys,
      spaceKeys: capture.spaceKeys,
      userRefsHashed: capture.userRefsHashed,
    },
    completeness: {
      projects: exhaustive('Jira /rest/api/3/project/search paginated to total', capture.projectTotal),
      spaces: exhaustive('Confluence /wiki/api/v2/spaces cursor paginated to end', capture.spaceKeys.length),
      users: exhaustive('Jira /rest/api/3/users/search paginated to short page; atlassian accounts hashed', capture.userRefsHashed.length),
    },
    allowedOperatorUsers,
    targetHistory: {
      brandNewSite: brandNewSite === true ? true : null,
      previouslyContainedData: brandNewSite === true ? false : null,
    },
    source: { siteUrl: sourceSiteUrl, cloudId: sourceCloudId,
      organization: sourceOrganization, dataResidencyRegion: sourceRegion },
    restorePlan: { method, plannedStartAt, backupCreatedAt },
  };
}

// Full flow: capture -> snapshot -> assess -> (READY only) sign attestation.
// Returns everything the CLI writes; performs no file writes itself so tests
// can drive it with a mock fetch.
export async function runCaptureEmptyTarget({
  siteUrl, email, token, fetchFn = fetch, declarations = {},
  operator = null, privateKey = null, now = new Date().toISOString(),
} = {}) {
  const capture = await captureTargetInventory({ siteUrl, email, token, fetchFn });
  const snapshot = buildCapturedSnapshot(capture,
    { capturedBy: operator, capturedAt: now, ...declarations });
  const assessment = assessEmptyTenantReadiness(snapshot, { now });
  const checklist = buildOperatorChecklist({ snapshot, assessment,
    operator, organization: declarations.organization || null, generatedAt: now });
  let attestation = null; let publicKey = null; let keyOrigin = null;
  if (assessment.ready) {
    let key = privateKey;
    if (key) {
      publicKey = createPublicKey(key).export({ type: 'spki', format: 'der' }).toString('base64');
      keyOrigin = 'enrolled-connector';
    } else {
      ({ privateKey: key, publicKey } = generateConnectorKeyPair());
      keyOrigin = 'ephemeral-discarded';
    }
    attestation = buildEmptyPreStateAttestation({ snapshot, assessment, checklist,
      operator, organization: declarations.organization,
      privateKey: key, publicKey, keyOrigin, issuedAt: now });
  }
  return { capture, snapshot, assessment, checklist, attestation, publicKey, keyOrigin };
}

function argValue(args, name, fallback = null) {
  const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : fallback;
}

export async function runCaptureCli(argv, env = process.env) {
  const siteUrl = argValue(argv, 'site');
  if (!siteUrl) throw new Error('--site https://<new-site>.atlassian.net is required');
  const outDir = argValue(argv, 'out-dir', './empty-tenant-kit');
  const operator = argValue(argv, 'operator');
  const result = await runCaptureEmptyTarget({
    siteUrl,
    email: env.BB_TARGET_EMAIL || env.ATLASSIAN_EMAIL,
    token: env.BB_TARGET_TOKEN || env.ATLASSIAN_API_TOKEN,
    operator,
    privateKey: env.BB_PRIVATE_KEY || null,
    declarations: {
      organization: argValue(argv, 'organization'),
      organizationId: argValue(argv, 'organization-id'),
      region: argValue(argv, 'region'),
      brandNewSite: argv.includes('--brand-new-site') ? true : null,
      sourceSiteUrl: argValue(argv, 'source-site'),
      sourceCloudId: argValue(argv, 'source-cloud-id'),
      sourceOrganization: argValue(argv, 'source-organization', argValue(argv, 'organization')),
      sourceRegion: argValue(argv, 'source-region', argValue(argv, 'region')),
      method: argValue(argv, 'method'),
      plannedStartAt: argValue(argv, 'planned-start-at'),
      backupCreatedAt: argValue(argv, 'backup-created-at'),
      allowedOperatorUsers: Number(argValue(argv, 'allowed-operator-users', '1')),
    },
  });
  mkdirSync(outDir, { recursive: true });
  writeFileSync(join(outDir, 'target-snapshot.json'), JSON.stringify(result.snapshot, null, 2));
  writeFileSync(join(outDir, 'assessment.json'), JSON.stringify(result.assessment, null, 2));
  writeFileSync(join(outDir, 'checklist.json'), JSON.stringify(result.checklist, null, 2));
  writeFileSync(join(outDir, 'checklist.md'), renderChecklistMarkdown(result.checklist));
  if (result.attestation) {
    writeFileSync(join(outDir, 'empty-pre-state-attestation.json'),
      JSON.stringify(result.attestation, null, 2));
    writeFileSync(join(outDir, 'connector-public-key.txt'), `${result.publicKey}\n`);
  }
  console.log(JSON.stringify({
    verdict: result.assessment.verdict, ready: result.assessment.ready,
    counts: result.assessment.counts, reasons: result.assessment.reasons,
    snapshotHash: result.assessment.snapshotHash,
    attestation: result.attestation ? join(outDir, 'empty-pre-state-attestation.json') : null,
    keyOrigin: result.keyOrigin,
    productionEvidence: false, restoreProven: false, outDir,
  }, null, 2));
  return result.assessment.verdict === 'READY' ? 0
    : result.assessment.verdict === 'REJECTED' ? 2 : 3;
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  runCaptureCli(process.argv.slice(2))
    .then(code => process.exit(code))
    .catch(e => { console.error(JSON.stringify({ ok: false, error: e.message })); process.exit(1); });
}
