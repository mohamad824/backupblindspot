// BackupBlindspot — Your backup succeeded. What did it leave behind?
// Independent Backup Coverage & Recovery Readiness Verification for Atlassian.
// Not a backup app, not a restore tool, not a monitoring dashboard.
import ResolverModule from '@forge/resolver';
import apiModule, { route } from '@forge/api';
const Resolver = ResolverModule?.default ?? ResolverModule;
const api = apiModule?.default ?? apiModule;
import { kvs } from '@forge/kvs';
import { evaluate, buildReceipt, verifyChain, CRITICAL_SURFACES, stripSecrets } from './core/engine.js';
import { demoRecord, demoCandidateScan, DEMO_ID, DEMO_INVENTORY, DEMO_GRAPH, DEMO_SCENARIOS } from './core/demo.js';
import { fetchLiveInventory } from './inventory.js';
import { fetchCandidateScan } from './candidate-scan.js';
import { fetchOwnerContext, formatGraphContext } from './teamwork-graph.js';
import { appendReceiptSerialized, loadReceiptChain } from './receipt-store.js';
import { principalOf, actionPrincipalOf, authorizeRecord, authorizeRegistration } from './core/auth.js';
import { generateConnectorKeyPair, buildSignedEvidence, completenessFor } from './core/signed-evidence.js';
import { scopeFingerprint } from './core/engine.js';
import { buildModules } from './core/modules.js';
import { semanticDemoValidation } from './core/semantic-validator.js';
import { buildAttestationRecord } from './core/attestation.js';
import { detectDrift, alertDedupeKeys } from './core/drift-monitor.js';
import { createMonitorRecords } from './monitor-records.js';
import { coreDependencyNodes, coreDependencyEdges, dependencyCompletenessFor } from './core/dependency-graph.js';
import { randomUUID } from 'node:crypto';
import { consumeEvidenceNonces } from './nonce-store.js';
import { trustKey, validateEnrollment, isTrustAdmin } from './core/trust.js';
import { classifyProvenance } from './core/provenance.js';
import { buildRecoveryCertificate, signRecoveryCertificate }
  from './core/semantic-recovery-diff.js';
import { recordedRealDiff, RECORDED_REAL_LABEL }
  from './core/recovery-diff-fixture.js';
import { remediationPlan } from './core/recovery-remediation.js';
import { captureManifestWithTransport, diffSemanticManifests,
  summarizeManifest, validateManifestInput, hashRef, CaptureError, compactManifest, expandCompactManifest, chunkString }
  from './semantic-capture.js';
import { buildRoute } from './forge-route.js';
import { validateOperatorInventory } from './core/manifest-transfer.js';
import { exportRolePlan, applyRolePlan } from './permission-remediation.js';
import { gapAnalysis } from './gap-analysis.js';
import { buildVerificationReport, formatVerificationReportText }
  from './item-level-export.js';
import { emptyUsageDay, recordUsage, summarizeUsage } from './core/usage-metrics.js';

const nowIso = () => new Date().toISOString();
export const DRILL_DISCLAIMER = 'request_restore_drill only REQUESTS a restore drill (status: requested): it creates a remediation issue when projectKey is given, otherwise posts a Jira comment on issueKey. It does NOT run a backup or restore, and is NOT proof of recoverability; only a later signed, content-validated drill can prove it.';
const explain = r => r.rules.map(x => `${x.pass ? '✓' : '✗'} [${x.axis}] ${x.id}: ${x.detail}`).join('\n');
function hmacConnectors() {
  // Admin-configured only, and each secret must be tenant+kind bound:
  // [{connectorId, secret, siteId, kinds}] — unbound entries are dropped.
  try { return Object.fromEntries(JSON.parse(process.env.BACKUPBLINDSPOT_HMAC_CONNECTORS || '[]')
    .filter(c => c?.connectorId && c?.secret && c?.siteId && Array.isArray(c?.kinds))
    .map(c => [c.connectorId, { secret: c.secret, siteId: c.siteId, kinds: c.kinds,
      status: 'approved', approvedBy: 'admin-env' }])); }
  catch { return {}; }
}
export const tenantOf = (context, payload = null) => context?.cloudId ||
  payload?.context?.cloudId ||
  context?.installation?.contexts?.find(c => c?.cloudId)?.cloudId ||
  String(context?.installContext || '').match(/::site\/([^/]+)/)?.[1] || null;
async function loadTrustedConnectors(record) {
  const out = {};
  for (const ev of [record?.coverageEvidence, record?.drillEvidence, record?.dependencyEvidence]) {
    if (!ev?.connectorId || out[ev.connectorId]) continue;
    const enrolled = await kvs.get(trustKey(record.siteId, ev.connectorId)).catch(() => null);
    if (enrolled) out[ev.connectorId] = enrolled;
  }
  return out;
}
async function isSiteAdmin(principal) {
  if (isTrustAdmin(principal)) return true;
  try {
    const res = await api.asUser().requestJira(route`/rest/api/3/mypermissions?permissions=ADMINISTER`);
    if (!res.ok) return false;
    const body = await res.json();
    return body?.permissions?.ADMINISTER?.havePermission === true;
  } catch { return false; }
}
async function loadChain(id) {
  // Authoritative child-claim chain; head key is only a cache.
  const chain = await loadReceiptChain(kvs, id);
  return chain.slice(-200);
}
export function sanitizeEvidence(ev) {
  if (!ev?.payload || !ev?.signature || !ev?.connectorId || !['coverage', 'drill', 'dependency'].includes(ev.kind)) return null;
  return { connectorId: String(ev.connectorId).slice(0, 100), kind: ev.kind, source: ev.source,
    checkedAt: ev.checkedAt, recordId: ev.recordId, nonce: ev.nonce, expiresAt: ev.expiresAt, digest: ev.digest,
    payload: stripSecrets(ev.payload),
    signature: { alg: ev.signature.alg, keyId: ev.signature.keyId || null,
      value: String(ev.signature.value || '').slice(0, 512) } };
}
export const DEFAULT_RECORD_ID = 'BB-LIVE-CHECK';
// Jira project key that receives scheduled drift-alert issues. Without a
// settable alertProjectKey the scheduled monitor can only record pending
// alerts in KVS, so no alert artefact can ever appear. Strict shape only;
// anything else becomes null (pending-alert path), never an injection.
export const validAlertProjectKey = key =>
  typeof key === 'string' && /^[A-Z][A-Z0-9_]{1,9}$/.test(key) ? key : null;
export const isDefaultCheck = payload => !payload?.recordId && !payload?.issueKey;
// The default live-site record Rovo/MCP check when no recordId/issueKey is
// given: registered/refreshed for the calling principal, evidence absent
// unless previously supplied, so the verdict is real but fail-closed.
async function ensureLiveRecord(principal, tenantId) {
  const id = DEFAULT_RECORD_ID;
  if (!principal) return { error: 'Forbidden: no trusted principal for live check.' };
  const existing = await kvs.get(`record:${id}`);
  if (existing?.siteId && tenantId && existing.siteId !== tenantId &&
      existing.siteId !== 'unbound-live-site')
    return { error: 'Forbidden: live record is bound to another tenant.' };
  // Site-shared posture record: any authenticated principal on this tenant
  // may inspect the verdict (UI user and Rovo principal may differ), but
  // registerRecord overwrite remains owner/authorized-only.
  const record = { id, siteId: tenantId || existing?.siteId || 'unbound-live-site',
    environment: 'production', siteShared: true,
    ownerAccountId: existing?.ownerAccountId || principal,
    authorizedAccountIds: existing?.authorizedAccountIds || [],
    surfaces: CRITICAL_SURFACES.map(key => ({ key, label: key, critical: true })),
    rpoHours: 24, rtoHours: 8, connectors: {},
    dependencies: existing?.dependencies || {},
    alertProjectKey: validAlertProjectKey(existing?.alertProjectKey),
    coverageEvidence: existing?.coverageEvidence || null,
    drillEvidence: existing?.drillEvidence || null, dependencyEvidence: existing?.dependencyEvidence || null };
  await kvs.set(`record:${id}`, record);
  const index = (await kvs.get('record-index')) || [];
  if (!index.includes(id)) await kvs.set('record-index', [...index, id]);
  return { record };
}
async function resolveRecord(payload) {
  let id = payload?.recordId || null;
  if (!id && payload?.issueKey) {
    try {
      const res = await api.asUser().requestJira(route`/rest/api/3/issue/${payload.issueKey}?fields=summary,description`);
      const text = JSON.stringify((await res.json())?.fields || {});
      id = text.match(/BB-[A-Z0-9-]+/)?.[0] || null;
      if (!id) return { error: `Issue ${payload.issueKey} carries no BB- record id.` };
    } catch (e) { return { error: `Issue ${payload.issueKey} unreadable: ${e.message}` }; }
  }
  if (!id) return { error: 'recordId or issueKey required here; action checks default to BB-LIVE-CHECK.' };
  if (id === DEMO_ID) return { record: demoRecord('covered-not-proven'), demo: true };
  const stored = await kvs.get(`record:${id}`);
  if (!stored) return { error: `Record ${id} not registered. Register it first (registerRecord).` };
  return { record: stored };
}
// Refused checks never write receipts (no unauthorized receipt injection).
function refused(error) {
  return { coverage: 'UNVERIFIED', recovery: 'UNVERIFIED', overall: 'UNVERIFIED / UNVERIFIED',
    proofLevel: 0, passed: 0, total: 0, failedRules: ['authorization'], rules: [],
    receiptHash: null, receiptWritten: false, explanation: error, error };
}
async function runCheck(record, ctx) {
  const trustedConnectors = ctx.trustedConnectors ?? await loadTrustedConnectors(record);
  const fullCtx = { ...ctx, trustedConnectors, hmacConnectors: hmacConnectors(),
    receiptId: ctx.receiptId || randomUUID() };
  const result = evaluate(record, fullCtx);
  // Anti-replay: atomic nonce consumption (FAIL_IF_EXISTS). Exact same
  // evidence re-evaluated is idempotent; same nonce, different payload,
  // record, kind or site is rejected and writes no receipt.
  const replay = await consumeEvidenceNonces(kvs, record, result.audits);
  if (!replay.ok) return { ...refused(replay.reason), rules: result.rules,
    explanation: replay.reason };
  const receipt = await appendReceiptSerialized(kvs, record.id,
    prevHash => ({ receipt: buildReceipt(record, fullCtx, result, prevHash),
      bundle: { recordId: record.id, checkedAt: ctx.checkedAt, source: ctx.source } }));
  const provenance = classifyProvenance({ record, ctx, result });
  // Aggregate sustained-use telemetry (counts only, no identities). Demo and
  // production are counted separately; telemetry failure never changes verdict.
  try {
    const date = String(ctx.checkedAt).slice(0, 10);
    const day = await kvs.get(`usage:${date}`).catch(() => null);
    await kvs.set(`usage:${date}`, recordUsage(day || emptyUsageDay(date),
      { at: ctx.checkedAt, provenanceKind: provenance.kind, coverage: result.coverage, recovery: result.recovery }));
    const index = (await kvs.get('usage-index').catch(() => null)) || [];
    if (!index.includes(date)) await kvs.set('usage-index', [...index, date].slice(-370));
  } catch {}
  return { ...result, provenance, modules: buildModules(record, ctx, result), receiptHash: receipt.hash, receiptWritten: true, receiptPersisted: true,
    explanation: explain(result) + (result.semanticRecoveryDiff
      ? `\nSemantic Recovery Diff: score ${result.semanticRecoveryDiff.score}/100, complete=${result.semanticRecoveryDiff.complete}, unverified=[${(result.semanticRecoveryDiff.unverifiedComponents || []).join(', ')}], missing=[${(result.semanticRecoveryDiff.missingComponents || []).join(', ')}] (target ${result.semanticRecoveryDiff.targetKind}; a diff never proves a clean tenant restore by itself)`
      : ''), graphContext: ctx.graph ? formatGraphContext(ctx.graph) : '', tenantId: result.tenantId,
    inventory: ctx.inventory, disclaimer: 'Backup success is not recovery proof. Metadata alone never yields RECOVERABLE.' };
}
async function liveCtx(principal, tenantId = null) {
  const inventory = await fetchLiveInventory({
    requestJira: r => api.asUser().requestJira(r),
    requestConfluence: r => api.asApp().requestConfluence(r), route });
  const graph = await fetchOwnerContext((q, v) => api.asUser().requestTeamworkGraph(q, v), principal);
  // Candidate scan: Forge-visible traces of undeclared dependencies, using
  // scopes already held. Partial/unavailable fail-closes in the engine.
  const candidateScan = await fetchCandidateScan({
    requestJira: r => api.asUser().requestJira(r),
    requestConfluence: r => api.asApp().requestConfluence(r), route,
    projects: inventory.projects || [] });
  return { checkedAt: nowIso(), inventory: { ...inventory, tenantId }, graph, tenantId,
    candidateScan, source: 'live-inventory+signed-evidence' };
}
async function scheduledCtx(record, tenantId) {
  // Scheduled trigger has no user principal: read inventory and owner graph
  // as the app. If either is unreadable the engine fail-closes (UNVERIFIED /
  // PARTIAL) and drift detection reports it instead of hiding it.
  const inventory = await fetchLiveInventory({
    requestJira: r => api.asApp().requestJira(r),
    requestConfluence: r => api.asApp().requestConfluence(r), route });
  const graph = await fetchOwnerContext(
    (q, v) => api.asApp().requestTeamworkGraph(q, v), record?.ownerAccountId);
  const candidateScan = await fetchCandidateScan({
    requestJira: r => api.asApp().requestJira(r),
    requestConfluence: r => api.asApp().requestConfluence(r), route,
    projects: inventory.projects || [] });
  return { checkedAt: nowIso(), inventory: { ...inventory, tenantId }, graph,
    tenantId, candidateScan, source: 'scheduled-drift-monitor' };
}
async function actionCheck(payload, context) {
  const principal = actionPrincipalOf(payload, context);
  const tenantId = tenantOf(context, payload);
  // Rovo/MCP with no recordId/issueKey: default to the live site check so
  // "Are we actually recoverable?" returns a verdict, not a request for an id.
  const { record, error, demo } = isDefaultCheck(payload)
    ? await ensureLiveRecord(principal, tenantId)
    : await resolveRecord(payload || {});
  if (error) return refused(error);
  const auth = authorizeRecord(record, principal, 'inspect', tenantId);
  if (!auth.ok) return refused(auth.error);
  const ctx = demo ? { checkedAt: nowIso(), inventory: DEMO_INVENTORY, graph: DEMO_GRAPH,
    candidateScan: demoCandidateScan('covered-not-proven'),
    tenantId: 'demo-site', source: 'demo-scenario', scenario: 'covered-not-proven' }
    : await liveCtx(principal, tenantId);
  return runCheck(record, ctx);
}
const actionOut = r => ({ verdict: r.overall, coverage: r.coverage, recovery: r.recovery,
  provenance: r.provenance?.label || 'PRODUCTION — live inventory + signed evidence gate',
  failedRules: r.failedRules?.join(', ') || 'none', receiptHash: r.receiptHash || 'none',
  explanation: r.explanation || '', graphContext: r.graphContext || '' });

export async function checkBackupCoverage(payload, context) { return actionOut(await actionCheck(payload, context)); }
export async function explainBlindspot(payload, context) { return actionOut(await actionCheck(payload, context)); }
export async function listUncoveredSurfaces(payload, context) {
  const r = await actionCheck(payload, context);
  const out = actionOut(r);
  out.explanation = `Blindspots: ${JSON.stringify(r.blindspots || [])}\nAnswers: ${JSON.stringify(r.answers || {})}\n${out.explanation}`;
  return out;
}
export async function requestRestoreDrill(payload, context) {
  const r = await actionCheck(payload, context);
  const out = actionOut(r);
  if (r.recovery === 'RECOVERABLE') { out.explanation = `Refused: already RECOVERABLE — PROVEN BY DRILL. ${DRILL_DISCLAIMER}`; return out; }
  if (r.coverage === 'UNVERIFIED' && r.recovery === 'UNVERIFIED') {
    out.explanation = `Refused (blocked-unverified): fix evidence/inventory first. ${DRILL_DISCLAIMER}`; return out;
  }
  if (payload?.projectKey) {
    try {
      const res = await api.asUser().requestJira(route`/rest/api/3/issue`, {
        method: 'POST', headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ fields: { project: { key: payload.projectKey },
          summary: `BackupBlindspot remediation: coverage ${r.coverage}, recovery ${r.recovery}`,
          issuetype: { name: 'Task' },
          description: { type: 'doc', version: 1, content: [{ type: 'paragraph',
            content: [{ type: 'text', text: `Blindspots: ${JSON.stringify(r.blindspots)}. Remediation: ${JSON.stringify(r.modules?.remediationPlanner || [])}. ${DRILL_DISCLAIMER}` }] }] } } }) });
      const body = await res.json().catch(() => ({}));
      out.explanation = res.ok ? `status: requested — remediation issue ${body.key || ''} created. ${DRILL_DISCLAIMER}`
        : `status: failed — remediation issue HTTP ${res.status}. ${DRILL_DISCLAIMER}`;
      return out;
    } catch (e) { out.explanation = `status: failed — ${e.message}. ${DRILL_DISCLAIMER}`; return out; }
  }
  if (!payload?.issueKey) { out.explanation = `status: failed — issueKey or projectKey required. ${DRILL_DISCLAIMER}`; return out; }
  try {
    const res = await api.asUser().requestJira(route`/rest/api/3/issue/${payload.issueKey}/comment`, {
      method: 'POST', headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ body: { type: 'doc', version: 1, content: [{ type: 'paragraph',
        content: [{ type: 'text', text: `BackupBlindspot: restore drill REQUESTED. Coverage ${r.coverage}, recovery ${r.recovery}. Blindspots: ${JSON.stringify(r.blindspots)}. ${DRILL_DISCLAIMER}` }] }] } }) });
    out.explanation = res.ok ? `status: requested (Jira comment posted). ${DRILL_DISCLAIMER}`
      : `status: failed — Jira comment HTTP ${res.status}. ${DRILL_DISCLAIMER}`;
  } catch (e) { out.explanation = `status: failed — ${e.message}. ${DRILL_DISCLAIMER}`; }
  return out;
}

const resolver = new Resolver();
resolver.define('check', async ({ payload, context }) => actionCheck(payload, context));
resolver.define('demo', async ({ payload }) => {
  const scenario = DEMO_SCENARIOS.includes(payload?.scenario) ? payload.scenario : 'covered-not-proven';
  return runCheck(demoRecord(scenario), { checkedAt: nowIso(), inventory: DEMO_INVENTORY,
    graph: DEMO_GRAPH, candidateScan: demoCandidateScan(scenario), tenantId: 'demo-site', source: 'demo-scenario', scenario });
});
// Candidate-dependency list API: Forge-visible traces of dependencies not
// declared in signed evidence. Inference only — full auto-discovery of
// installed apps / IdP configuration is impossible from Forge.
resolver.define('candidateDependencies', async ({ context }) => {
  const tenantId = tenantOf(context);
  const principal = principalOf(context);
  if (!principal) return refused('Forbidden: no trusted principal.');
  const { record, error } = await ensureLiveRecord(principal, tenantId);
  if (error) return refused(error);
  const r = await runCheck(record, await liveCtx(principal, tenantId));
  return { candidates: r.candidateDependencies || [], candidateScan: r.candidateScan || null,
    coverage: r.coverage, recovery: r.recovery, receiptHash: r.receiptHash,
    note: 'Candidates are inferred from Forge-visible traces and downgrade readiness until declared in signed dependency evidence or adjudicated as non-dependencies.' };
});
resolver.define('liveCheck', async ({ context }) => {
  const tenantId = tenantOf(context);
  const principal = principalOf(context);
  if (!principal) return refused('Forbidden: no trusted principal for live check.');
  const { record, error } = await ensureLiveRecord(principal, tenantId);
  if (error) return refused(error);
  const ctx = await liveCtx(principal, tenantId);
  // Live inventory alone must verdict UNVERIFIED, never COVERED.
  return runCheck(record, ctx);
});
resolver.define('signedDemo', async ({ context }) => {
  const tenantId = tenantOf(context);
  const principal = principalOf(context);
  if (!principal) return refused('Forbidden: no trusted principal.');
  const id = 'BB-SIGNED-DEMO';
  const existing = await kvs.get(`record:${id}`);
  const reg = authorizeRegistration(existing, principal, id);
  if (!reg.ok) return refused(reg.error);
  const ctx = await liveCtx(principal, tenantId);
  const checkedAt = ctx.checkedAt;
  const demoSiteId = `demo:${tenantId || 'local'}`;
  const { publicKey, privateKey } = generateConnectorKeyPair();
  const items = CRITICAL_SURFACES.map(surface => ({ surface, status: 'covered' }));
  const fingerprint = scopeFingerprint({ tenantId: demoSiteId, projects: ctx.inventory.projects || [],
    spaces: ctx.inventory.spaces || [], surfaces: CRITICAL_SURFACES });
  const src = 'demo-reference-connector (labelled demo, not a real backup vendor)';
  const coverageEvidence = buildSignedEvidence({ connectorId: 'demo-connector', kind: 'coverage',
    source: src, checkedAt, siteId: demoSiteId, recordId: id, items,
    backup: { backupId: 'demo-backup', status: 'complete',
      createdAt: new Date(Date.now() - 3600e3).toISOString(),
      expiresAt: new Date(Date.now() + 29 * 864e5).toISOString() },
    completeness: completenessFor(items, 'labelled demo inventory', 'all critical surfaces', checkedAt, 'demo'),
    privateKey });
  const drillItems = [{ restoreId: 'demo-restore', target: 'empty sandbox (demo)',
    completedAt: new Date(Date.now() - 10 * 864e5).toISOString(), measuredRtoHours: 3,
    measuredRpoHours: 12, scopeFingerprint: fingerprint,
    countsAfter: { projects: (ctx.inventory.projects || []).length, spaces: (ctx.inventory.spaces || []).length },
    validation: { countsMatch: true, samplesMatch: true, attachmentsChecked: true, permissionsChecked: true, semantic: semanticDemoValidation() } }];
  const drillEvidence = buildSignedEvidence({ connectorId: 'demo-connector', kind: 'drill',
    source: src, checkedAt, siteId: demoSiteId, recordId: id, items: drillItems,
    completeness: completenessFor(drillItems, 'labelled demo drill', 'restore drill', checkedAt, 'demo'),
    privateKey });
  const depNodes = coreDependencyNodes();
  const dependencyEvidence = buildSignedEvidence({ connectorId: 'demo-connector', kind: 'dependency',
    source: src, checkedAt, siteId: demoSiteId, recordId: id, items: depNodes,
    extra: { edges: coreDependencyEdges(), scope: { projects: ctx.inventory.projects || [], spaces: ctx.inventory.spaces || [], surfaces: CRITICAL_SURFACES, declaredBy: 'labelled demo CMDB' } },
    completeness: dependencyCompletenessFor(depNodes, 'labelled demo dependency graph', 'core recovery dependencies + per-class inventory attestation (labelled demo)', checkedAt, 'demo'),
    privateKey });
  const record = { id, siteId: demoSiteId, environment: 'demo', demo: true,
    ownerAccountId: reg.ownerAccountId,
    surfaces: CRITICAL_SURFACES.map(key => ({ key, label: key, critical: true })),
    rpoHours: 24, rtoHours: 8,
    connectors: { 'demo-connector': { publicKey, kinds: ['coverage', 'drill', 'dependency'],
      trustLevel: 'demo', siteId: demoSiteId, status: 'approved' } },
    dependencies: { restoreTarget: 'ready', identityAdmin: 'ready', appsAutomation: 'ready', runbookOwner: 'ready' },
    coverageEvidence, drillEvidence, dependencyEvidence };
  await kvs.set(`record:${id}`, record);
  return runCheck(record, { ...ctx, tenantId: demoSiteId, source: 'signed-demo' });
});
resolver.define('enrollConnector', async ({ payload, context }) => {
  const principal = principalOf(context);
  const tenantId = tenantOf(context);
  if (!(await isSiteAdmin(principal)))
    return refused('Forbidden: connector trust enrollment requires a site admin (ADMINISTER) or admin allowlist; record owners cannot self-enroll keys.');
  const v = validateEnrollment(payload || {}, tenantId, principal);
  if (!v.ok) return refused(v.reason);
  const key = trustKey(tenantId, v.enrollment.connectorId);
  const existing = await kvs.get(key);
  if (existing && existing.keyFingerprint !== v.enrollment.keyFingerprint && !payload?.rotate)
    return refused('Connector already enrolled with a different key; admin must explicitly rotate.');
  await kvs.set(key, v.enrollment);
  const { publicKey, ...audit } = v.enrollment;
  return { enrolled: audit };
});
resolver.define('revokeConnector', async ({ payload, context }) => {
  const principal = principalOf(context);
  const tenantId = tenantOf(context);
  if (!tenantId || !(await isSiteAdmin(principal)))
    return refused('Forbidden: connector revocation requires a site admin on this tenant.');
  const key = trustKey(tenantId, String(payload?.connectorId || ''));
  const existing = await kvs.get(key);
  if (!existing) return refused('Connector is not enrolled on this tenant.');
  await kvs.set(key, { ...existing, status: 'revoked', revokedBy: principal,
    revokedAt: nowIso() });
  return { revoked: payload.connectorId, tenantId };
});
resolver.define('registerRecord', async ({ payload, context }) => {
  const principal = principalOf(context);
  const tenantId = tenantOf(context);
  const id = payload?.recordId;
  if (!id || !/^BB-[A-Z0-9-]+$/.test(id)) return refused('recordId must match BB-…');
  if (!tenantId) return refused('Forbidden: invocation tenant (cloudId) unavailable; production records are tenant-bound.');
  const existing = await kvs.get(`record:${id}`);
  const reg = authorizeRegistration(existing, principal, id);
  if (!reg.ok) return refused(reg.error);
  const depIn = payload.dependencies || {};
  const dep = Object.fromEntries(['restoreTarget', 'identityAdmin', 'appsAutomation', 'runbookOwner']
    .map(k => [k, ['ready', 'blocked', 'unverified'].includes(depIn[k]) ? depIn[k] : 'unverified']));
  const record = { id, siteId: tenantId, environment: 'production',
    ownerAccountId: reg.ownerAccountId,
    authorizedAccountIds: Array.isArray(payload.authorizedAccountIds) ? payload.authorizedAccountIds.slice(0, 20) : [],
    surfaces: CRITICAL_SURFACES.map(key => ({ key, label: key, critical: true })),
    rpoHours: Number(payload.rpoHours) || 24, rtoHours: Number(payload.rtoHours) || 8,
    // Connector keys from the owner payload are NEVER trusted or stored.
    connectors: {}, dependencies: dep,
    alertProjectKey: validAlertProjectKey(payload.alertProjectKey),
    coverageEvidence: sanitizeEvidence(payload.coverageEvidence),
    drillEvidence: sanitizeEvidence(payload.drillEvidence),
    dependencyEvidence: sanitizeEvidence(payload.dependencyEvidence) };
  // Validate supplied evidence against admin-enrolled trust before consuming
  // nonces, so forged payloads cannot burn a legitimate nonce.
  const trustedConnectors = await loadTrustedConnectors(record);
  const probe = evaluate(record, { checkedAt: nowIso(), tenantId, trustedConnectors,
    hmacConnectors: hmacConnectors(),
    inventory: { status: 'ok', projects: [], spaces: [], tenantId }, graph: { status: 'empty', teams: [], goals: [] } });
  for (const [kind, ev] of [['coverage', record.coverageEvidence], ['drill', record.drillEvidence], ['dependency', record.dependencyEvidence]]) {
    if (payload?.[`${kind}Evidence`] && !ev) return refused(`Invalid ${kind} evidence shape.`);
    if (ev && !probe.audits.some(a => a.connectorId === ev.connectorId && a.nonce === ev.nonce))
      return refused(`Invalid ${kind} evidence: ${probe.rules.find(r => r.id === `${kind}_evidence_signed`)?.detail || 'rejected'}`);
  }
  const replay = await consumeEvidenceNonces(kvs, record, probe.audits);
  if (!replay.ok) return refused(replay.reason);
  await kvs.set(`record:${id}`, record);
  const index = (await kvs.get('record-index')) || [];
  if (!index.includes(id)) await kvs.set('record-index', [...index, id]);
  return { registered: id, ownerAccountId: reg.ownerAccountId, tenantId };
});
resolver.define('verifyChain', async ({ payload, context }) => {
  const principal = principalOf(context);
  const { record, error, demo } = await resolveRecord(payload || { recordId: DEMO_ID });
  if (error) return refused(error);
  const auth = authorizeRecord(record, principal, 'verify', tenantOf(context));
  if (!auth.ok) return refused(auth.error);
  let chain = await loadChain(record.id);
  let seededDemoReceipt = false;
  if (demo && !chain.length) {
    // A fresh install has no demo receipts yet: write one labelled
    // DEMO-SCENARIO receipt, then read the persisted chain back.
    await runCheck(demoRecord('covered-not-proven'), { checkedAt: nowIso(),
      inventory: DEMO_INVENTORY, graph: DEMO_GRAPH, candidateScan: demoCandidateScan('covered-not-proven'),
      tenantId: 'demo-site', source: 'demo-scenario', scenario: 'covered-not-proven' });
    chain = await loadChain(record.id);
    seededDemoReceipt = true;
  }
  return { recordId: record.id, ...verifyChain(chain), receipts: chain.length,
    seededDemoReceipt };
});
// Alert-delivery loop lives in src/monitor-records.js (injected deps,
// mock-tested); production wiring passes the real Forge KVS/API here.
const monitorRecords = createMonitorRecords({ kvs, api, route, loadChain,
  scheduledCtx, liveCtx, runCheck, authorizeRecord, detectDrift,
  alertDedupeKeys, nowIso });
resolver.define('monitor', async ({ payload, context }) => {
  const monitored = await monitorRecords({ principal: principalOf(context),
    tenantId: tenantOf(context), projectKey: payload?.projectKey, scheduled: false });
  return { monitored,
    note: 'Evidence Drift Monitor also runs daily via Forge scheduledTrigger (same transition logic); on-demand run shown here.' };
});
// Forge scheduledTrigger handler (daily): rechecks this tenant's production
// records as the app, detects downgrades, deduplicated alerts. The return
// value is ignored by the platform, so each run emits one structured
// console.log line: that log line (forge logs -f drift-monitor-fn), the
// SCHEDULED-PRODUCTION receipt/usage day, or the alert issue are the
// artefacts that count as an observed scheduled execution. Counts and
// verdicts only — no cloudId, no evidence, no secrets in logs.
export async function scheduledDriftMonitor(event, context) {
  const tenantId = tenantOf(context);
  try {
    const monitored = await monitorRecords({ principal: null, tenantId,
      projectKey: null, scheduled: true });
    const summary = { monitored: monitored.length,
      alerts: monitored.filter(m => m.alert && m.alert.status !== 'none').length,
      errors: monitored.filter(m => m.error).length,
      records: monitored.map(m => m.error
        ? { recordId: m.recordId, error: m.error }
        : { recordId: m.recordId, coverage: m.coverage, recovery: m.recovery,
            alert: m.alert?.status || 'none' }) };
    console.log(`BackupBlindspot scheduled-drift-monitor ${JSON.stringify(summary)}`);
    return summary;
  } catch (e) {
    console.log(`BackupBlindspot scheduled-drift-monitor ERROR ${String(e?.message || e).slice(0, 300)}`);
    throw e;
  }
}
resolver.define('sendAlertTest', async ({ payload, context }) => {
  const principal = principalOf(context); if (!principal) return refused('Forbidden: no trusted principal.');
  const projectKey = validAlertProjectKey(payload?.projectKey || 'KAN'); if (!projectKey) return refused('Invalid projectKey.');
  const res = await api.asUser().requestJira(route`/rest/api/3/issue`, { method:'POST', headers:{'Content-Type':'application/json'},
    body: JSON.stringify({ fields:{ project:{key:projectKey}, issuetype:{name:'Task'},
      summary:'BackupBlindspot ALERT TEST — delivery proof (labelled test, not drift)',
      description:{type:'doc',version:1,content:[{type:'paragraph',content:[{type:'text',text:'Labelled alert-delivery test created by BackupBlindspot sendAlertTest resolver. Proves issue creation path only; not a drift event.'}]}]} } }) });
  const body = await res.json().catch(()=>({}));
  return { alertTest: res.ok, status: res.status, issueKey: body.key || null, projectKey };
});
resolver.define('usageMetrics', async ({ context }) => {
  if (!principalOf(context)) return refused('Forbidden: no trusted principal.');
  const index = (await kvs.get('usage-index').catch(() => null)) || [];
  const days = [];
  for (const date of index) { const d = await kvs.get(`usage:${date}`).catch(() => null); if (d) days.push(d); }
  return { usage: summarizeUsage(days), days };
});
resolver.define('attestation', async ({ payload, context }) => {
  // Emits the unsigned Recovery Attestation Record for the current check.
  // Signing is done outside Forge by the verifier (sign-attestation.mjs);
  // private keys are never stored in Forge KVS.
  const r = await actionCheck(payload || {}, context);
  if (r.error) return r;
  const principal = actionPrincipalOf(payload || {}, context) || principalOf(context);
  const attestation = buildAttestationRecord({
    record: { id: payload?.recordId || DEFAULT_RECORD_ID, siteId: r.tenantId },
    result: r, receiptHash: r.receiptHash,
    verifier: { identity: principal || 'authenticated examiner', role: 'examiner' },
    issuedAt: nowIso() });
  return { attestation,
    note: 'Unsigned examination record. Sign outside Forge with connector/sign-attestation.mjs; verify independently with connector/verify-evidence.mjs. Not a guarantee of recovery.' };
});
// Semantic Recovery Diff surface: before/after classification per component
// (data/configuration/permission/workflow/user/dependency), Recovery
// Completeness Score, and a signed Recovery Evidence Certificate over the
// recorded-real fixture (documented 20 Dec 2026 blindspots, composite — not
// a live run, not new evidence, clean tenant restore NOT PROVEN). Signing
// uses an ephemeral labelled key; private key is discarded, never stored.
resolver.define('semanticRecoveryDiff', async ({ context }) => {
  if (!principalOf(context)) return refused('Forbidden: no trusted principal.');
  const { source, restored, diff } = recordedRealDiff();
  const { publicKey, privateKey } = generateConnectorKeyPair();
  const certificate = signRecoveryCertificate(buildRecoveryCertificate({
    diff, sourceManifest: source, restoredManifest: restored,
    issuedAt: nowIso(),
    issuer: 'ephemeral examiner key (labelled recorded-real fixture; private key discarded)',
  }), privateKey);
  // Remediation/what-if plan beside the diff: exact evidence per
  // component, points at stake, priority roadmap, PROJECTED — NOT PROVEN
  // scores. Pure computation, no new scopes; never alters the actual
  // score/verdict and is not embedded in the certificate.
  const remediation = remediationPlan(diff);
  const verificationReport = buildVerificationReport({ diff,
    exportedAt: nowIso(), certificateHash: certificate.certificateHash,
    label: RECORDED_REAL_LABEL });
  return { label: RECORDED_REAL_LABEL, diff, certificate, publicKey,
    remediation, gapAnalysis: gapAnalysis(diff),
    verificationReport,
    verificationReportText: formatVerificationReportText(verificationReport),
    note: 'Recorded-real fixture diff: green restore, score below 100 because '
      + 'permission/workflow/configuration/user/dependency registries were '
      + 'not carried or not proven (UNVERIFIED) and data changed '
      + '(priority migrated, page id remapped). Pure clean/empty Atlassian '
      + 'tenant restore remains NOT PROVEN. Verify the certificate '
      + 'independently with connector/verify-recovery-certificate.mjs/.py.' };
});
// Live semantic capture via Forge asApp (this installation only). Install
// the app on the source site AND the target site; capture role=source in
// the source installation and role=target in the target installation (or
// both roles in one installation for a before/after restore into the same
// site). A Forge app cannot read another tenant: cross-tenant diffs carry
// the manifest JSON (returned here, includeManifest) to the other side's
// semanticCaptureDiff payload or to connector/semantic-recovery-diff.mjs.
// No new scopes: components the held scopes cannot read (e.g. user
// registry without read:jira-user) fail closed present:false with the
// HTTP failure named, so the diff marks them UNVERIFIED, never IDENTICAL.
// Dependency likewise stays UNVERIFIED without an operator inventory.
const CAPTURE_ROLES = ['source', 'target'];
const CAPTURE_TARGET_KINDS = ['atlassian-tenant', 'vendor-tenant',
  'isolated-empty', 'undeclared'];
export const semanticManifestKey = role => `semantic-manifest:latest:${role}`;
const KVS_MANIFEST_BYTE_CAP = 200_000;
async function forgeGet(request, path) {
  const res = await request(buildRoute(route, path));
  if (!res.ok)
    throw new CaptureError(`capture ${path.split('?')[0]} HTTP ${res.status} ` +
      'asApp (scope not held or app lacks access); refusing partial registry');
  try { return await res.json(); }
  catch { throw new CaptureError(`capture ${path.split('?')[0]} returned ` +
    'non-JSON asApp; refusing partial registry'); }
}
// Operator dependency inventory, stored per installation in KVS so each
// site declares its own Marketplace apps/automation/IdP (Forge cannot
// list them). Operator-declared, not API-verified; validated fail-closed.
export const OPERATOR_INVENTORY_KEY = 'operator-dependency-inventory';
resolver.define('getOperatorInventory', async ({ context }) => {
  if (!principalOf(context)) return refused('Forbidden: no trusted principal.');
  const saved = await kvs.get(OPERATOR_INVENTORY_KEY).catch(() => null);
  return { inventory: saved?.inventory ?? null, savedAt: saved?.savedAt ?? null,
    note: saved ? 'Per-installation operator inventory loaded from KVS.'
      : 'No operator inventory saved for this installation yet; dependency capture stays UNVERIFIED until one is saved.' };
});
resolver.define('saveOperatorInventory', async ({ payload, context }) => {
  if (!principalOf(context)) return refused('Forbidden: no trusted principal.');
  let inventory;
  try {
    inventory = validateOperatorInventory(
      typeof payload?.inventory === 'string'
        ? JSON.parse(payload.inventory) : payload?.inventory);
  } catch (e) { return refused(`Operator inventory refused: ${e.message}`); }
  const savedAt = nowIso();
  await kvs.set(OPERATOR_INVENTORY_KEY, { inventory, savedAt });
  return { saved: true, savedAt, items: inventory.items.length,
    ids: inventory.items.map(i => i.id),
    note: 'Operator-declared inventory saved for THIS installation only; not API-verified.' };
});
resolver.define('semanticCapture', async ({ payload, context }) => {
  const principal = principalOf(context);
  const tenantId = tenantOf(context);
  if (!principal) return refused('Forbidden: no trusted principal.');
  if (!tenantId)
    return refused('Forbidden: invocation tenant (cloudId) unavailable; ' +
      'refusing manifest without site identity.');
  const role = payload?.role;
  if (!CAPTURE_ROLES.includes(role))
    return refused("role must be 'source' or 'target' (capture source in " +
      'the source installation, target in the target installation).');
  const targetKind = payload?.targetKind ?? null;
  if (targetKind !== null && !CAPTURE_TARGET_KINDS.includes(targetKind))
    return refused(`targetKind must be one of ${CAPTURE_TARGET_KINDS.join(', ')}.`);
  let operatorDependencies = payload?.operatorDependencies ?? null;
  try {
    if (operatorDependencies)
      operatorDependencies = validateOperatorInventory(operatorDependencies);
    else {
      const saved = await kvs.get(OPERATOR_INVENTORY_KEY).catch(() => null);
      if (saved?.inventory)
        operatorDependencies = validateOperatorInventory(saved.inventory);
    }
  } catch (e) {
    return refused(`Operator inventory refused: ${e.message}`);
  }
  let manifest;
  try {
    manifest = await captureManifestWithTransport({
      getJira: path => forgeGet(r => api.asApp().requestJira(r), path),
      getJiraUser: path => forgeGet(r => api.asUser().requestJira(r), path),
      getConfluence: path => forgeGet(r => api.asApp().requestConfluence(r), path),
      cloudId: tenantId, operatorAccountHash: hashRef(principal),
      role, targetKind: role === 'target' ? targetKind : null,
      capturedAt: nowIso(), liveCapture: true,
      operatorDependencies,
      origin: 'forge-asapp-capture',
      label: `${role} manifest (Forge asApp, this installation)`,
      method: 'Forge resolver semanticCapture: api.asApp() official ' +
        'Jira/Confluence REST APIs in this installation, exhaustive ' +
        'pagination per component within held scopes; a component that ' +
        'cannot be read completely is present:false with the failure named',
      // Resolver time/size bounds: exhaustive within these caps or absent.
      pageCap: 50, pageSize: 100, itemCap: 5000,
    });
  } catch (e) {
    return refused(`Semantic capture refused: ${e.message}`);
  }
  const summary = summarizeManifest(manifest);
  let stored = false; let storeNote = null;
  const json = JSON.stringify(manifest); const bytes = json.length;
  try {
    const chunks = chunkString(json);
    for (let i=0;i<chunks.length;i++)
      await kvs.set(`${semanticManifestKey(role)}:chunk:${i}`, chunks[i]);
    await kvs.set(semanticManifestKey(role),
      { chunked:true, chunks:chunks.length, bytes, manifestHash:summary.manifestHash, storedAt:nowIso() });
    stored = true; storeNote = `chunked ${chunks.length} KVS chunks`;
  } catch(e){ storeNote = `KVS chunk store failed: ${e.message}`; }
  const compact = compactManifest(manifest);
  return { role, stored, storeNote, summary, compact, compactBytes: JSON.stringify(compact).length,
    ...(payload?.includeManifest === false ? {} : { manifest }),
    note: 'Live asApp capture of THIS installation only. Capture the ' +
      'other side in its own installation (install on source + target), ' +
      'then diff the stored pair here or carry the manifest JSON across. ' +
      'Components present:false are UNVERIFIED in any diff, never ' +
      'identical. Capture is not a backup/restore and not recovery proof.' };
});
// Diff two captured manifests: payload pair (cross-tenant carry-over) or
// the stored latest source+target pair in this installation. Same capture
// refused; same tenant at two times labelled sameTenant (before/after),
// not cross-tenant restore proof. Certificate is ephemeral-signed and
// productionEvidence stays false.
resolver.define('semanticCaptureDiff', async ({ payload, context }) => {
  if (!principalOf(context)) return refused('Forbidden: no trusted principal.');
  let sourceManifest; let targetManifest; let pairSource;
  const hasPayloadPair = payload?.sourceManifest || payload?.targetManifest || payload?.sourceCompact || payload?.targetCompact;
  try {
    if (hasPayloadPair) {
      if (payload.sourceCompact || payload.targetCompact) {
        if (!payload.sourceCompact || !payload.targetCompact)
          return refused('Provide both compact manifests.');
        sourceManifest = expandCompactManifest(typeof payload.sourceCompact==='string'?JSON.parse(payload.sourceCompact):payload.sourceCompact);
        targetManifest = expandCompactManifest(typeof payload.targetCompact==='string'?JSON.parse(payload.targetCompact):payload.targetCompact);
        pairSource = 'compact cross-tenant manifests (id+fieldHash)';
      } else {
      if (!payload.sourceManifest || !payload.targetManifest)
        return refused('Provide both sourceManifest and targetManifest, or neither (stored pair).');
      for (const [m, role] of [[payload.sourceManifest, 'source'],
          [payload.targetManifest, 'target']]) {
        if (JSON.stringify(m).length > 1_000_000)
          return refused(`${role} manifest payload exceeds 1MB cap.`);
        validateManifestInput(m, role);
      }
      sourceManifest = payload.sourceManifest;
      targetManifest = payload.targetManifest;
      pairSource = 'payload manifests (captured in their own installations, carried over)'; }
    } else {
      const [s, t] = await Promise.all([
        kvs.get(semanticManifestKey('source')).catch(() => null),
        kvs.get(semanticManifestKey('target')).catch(() => null),
      ]);
      const load = async rec => {
        if (rec?.manifest) return rec.manifest;
        if (!rec?.chunked) return null;
        let json=''; for(let i=0;i<rec.chunks;i++){const c=await kvs.get(`${semanticManifestKey(rec===s?'source':'target')}:chunk:${i}`); if(typeof c!=='string') return null; json+=c;}
        return JSON.parse(json);
      };
      const sMan = await load(s); const tMan = await load(t);
      if (!sMan || !tMan)
        return refused('Stored pair incomplete: ' +
          `${!sMan ? 'no stored source capture (run semanticCapture role=source) ' : ''}` +
          `${!tMan ? 'no stored target capture (run semanticCapture role=target)' : ''}` +
          '— or pass sourceManifest+targetManifest captured in the other installation.');
      sourceManifest = sMan; targetManifest = tMan;
      pairSource = 'stored latest source+target captures in this installation';
    }
    const { diff, sameTenant, source, target, pageIdentityMap } =
      diffSemanticManifests(sourceManifest, targetManifest,
        { fullItemLists: true });
    const { publicKey, privateKey } = generateConnectorKeyPair();
    const certificate = signRecoveryCertificate(buildRecoveryCertificate({
      diff, sourceManifest, restoredManifest: targetManifest,
      issuedAt: nowIso(),
      issuer: 'ephemeral examiner key (Forge semanticCaptureDiff; private key discarded)',
    }), privateKey);
    // Item-level verification report: every changed/missing/extra item
    // named per component, user registry of THIS installation merged
    // in (app users hash-only). Registry read failure is named in the
    // report note path, never fatal to the diff.
    let registry = null;
    try { registry = await fetchUserRegistry(); } catch { registry = null; }
    const verificationReport = buildVerificationReport({ diff,
      exportedAt: nowIso(), certificateHash: certificate.certificateHash,
      userRegistry: registry });
    return { pairSource, sameTenant, source, target, diff, certificate,
      gapAnalysis: gapAnalysis(diff),
      verificationReport,
      verificationReportText:
        formatVerificationReportText(verificationReport),
      pageIdentityMap,
      publicKey, remediation: remediationPlan(diff),
      note: (sameTenant
        ? 'Same-tenant before/after diff (same cloudId, different capture times): not cross-tenant restore proof. '
        : 'Cross-tenant diff (different cloudIds): each side captured in its own installation. ')
        + 'An IDENTICAL diff is scoped to the captured registries; '
        + 'present:false components are UNVERIFIED with zero credit. '
        + 'Pure clean/empty Atlassian tenant restore is not proven by '
        + 'capture+diff alone. Verify the certificate independently with '
        + 'connector/verify-recovery-certificate.mjs/.py.' };
  } catch (e) {
    return refused(`Semantic capture diff refused: ${e.message}`);
  }
});

// Operator permission remediation (260 missing Confluence app-holder
// grants): export the role-assignment plan in the SOURCE installation,
// carry the JSON to the TARGET installation, test one holder in one
// space, then apply all only after the recorded test passed. Apply runs
// asUser: the operator must hold permission to manage roles in the
// space; the app never grants on its own authority.
const confGet = path => forgeGet(r => api.asApp().requestConfluence(r), path);
const confGetUser = path => forgeGet(r => api.asUser().requestConfluence(r), path);
resolver.define('exportSpaceRolePlan', async ({ context }) => {
  if (!principalOf(context)) return refused('Forbidden: no trusted principal.');
  const tenantId = tenantOf(context);
  if (!tenantId) return refused('Forbidden: invocation tenant unavailable.');
  try {
    const plan = await exportRolePlan({ get: confGet, cloudId: tenantId,
      capturedAt: nowIso() });
    return { plan, planJson: JSON.stringify(plan),
      candidateCount: plan.candidateAppHolders.length,
      note: 'Operator-only plan (contains principal ids). Carry this ' +
        'JSON to the TARGET installation and run test-one there first. ' +
        'All pattern candidates are carried; the target grants only ' +
        'candidates missing in every target space (exactly 2 required).' };
  } catch (e) { return refused(`Role plan export refused: ${e.message}`); }
});
resolver.define('applySpaceRolePlan', async ({ payload, context }) => {
  if (!principalOf(context)) return refused('Forbidden: no trusted principal.');
  const tenantId = tenantOf(context);
  if (!tenantId) return refused('Forbidden: invocation tenant unavailable.');
  let plan;
  try { plan = typeof payload?.plan === 'string'
    ? JSON.parse(payload.plan) : payload?.plan; }
  catch { return refused('Plan JSON unparseable.'); }
  const mode = payload?.mode === 'all' ? 'all' : 'test-one';
  const post = async (path, body) => {
    const res = await api.asUser().requestConfluence(buildRoute(route, path), {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify(body) });
    return { status: res.status,
      bodyText: await res.text().catch(() => '') };
  };
  try {
    const report = await applyRolePlan({ get: confGetUser, post, plan,
      targetCloudId: tenantId, mode,
      testGate: async planHash =>
        !!(await kvs.get(`permission-remediation:test:${planHash}`)
          .catch(() => null))?.passed });
    if (report.testPassed)
      await kvs.set(`permission-remediation:test:${report.planHash}`,
        { passed: true, at: nowIso(), report });
    return { report,
      note: report.testPassed
        ? 'One-holder test verified exact (unique 26-operation set). Apply-all ' +
          'is now unlocked for this plan hash in this installation.'
        : 'Fail-closed report: no substitute holder, no hash ' +
          'normalization. Capture + diff decide the new score.' };
  } catch (e) { return refused(`Role plan apply refused: ${e.message}`); }
});

// Operator-only user registry export for THIS installation: maps the
// captured user hash to display name / account type / active flag so the
// operator can identify missing/extra/changed user hashes from a diff and
// align app set + provisioning in Atlassian admin. Names stay in this
// tenant's UI; nothing is published and hashes are never normalized.
async function fetchUserRegistry() {
  const users = [];
  for (let startAt = 0; ; startAt += 50) {
    const rows = await forgeGet(r => api.asApp().requestJira(r),
      `/rest/api/3/users/search?startAt=${startAt}&maxResults=50`);
    if (!Array.isArray(rows)) throw new Error('User registry shape unexpected.');
    for (const u of rows) users.push({
      userHash: hashRef(u.accountId), displayName: u.displayName ?? null,
      accountType: u.accountType ?? null, active: u.active ?? null,
      emailVisible: u.emailAddress != null });
    if (rows.length < 50) break;
    if (users.length > 5000) throw new Error('User registry exceeds operator cap.');
  }
  const byType = {};
  for (const u of users) byType[u.accountType || 'unknown'] =
    (byType[u.accountType || 'unknown'] || 0) + 1;
  return { users, count: users.length, byType };
}
resolver.define('exportUserRegistry', async ({ context }) => {
  if (!principalOf(context)) return refused('Forbidden: no trusted principal.');
  try {
    const { users, count, byType } = await fetchUserRegistry();
    return { users, count, byType,
      note: 'Operator-only, this installation only. Match userHash ' +
        'against diff missing/extra/changed user ids in both tenants, ' +
        'then align installed app set (same apps, production) and ' +
        'provisioning in Atlassian admin. App users of apps that must ' +
        'stay installed cannot be removed; that gap stays CHANGED.' };
  } catch (e) { return refused(`User registry export refused: ${e.message}`); }
});
export const handler = resolver.getDefinitions();
