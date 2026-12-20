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
async function monitorRecords({ principal, tenantId, projectKey, scheduled }) {
  const index = (await kvs.get('record-index')) || [];
  const out = [];
  for (const id of index) {
    const record = await kvs.get(`record:${id}`);
    if (!record) continue;
    if (scheduled) {
      // System run: only this tenant's production records, never demo records.
      if (record.demo || record.environment === 'demo') continue;
      if (tenantId && record.siteId !== tenantId && record.siteId !== 'unbound-live-site') continue;
    } else if (!authorizeRecord(record, principal, 'monitor', tenantId).ok) continue;
    // Per-record isolation: one failing record (KVS/API error) must not
    // abort the whole run — scheduled invocations are never retried, so
    // an abort would silently skip every remaining record that day.
    try {
    const chain = await loadChain(id);
    const prev = chain.length ? chain[chain.length - 1] : null;
    const ctx = scheduled ? await scheduledCtx(record, tenantId)
      : await liveCtx(principal, tenantId);
    const r = await runCheck(record, ctx);
    if (r.error) { out.push({ recordId: id, error: r.error }); continue; }
    const drift = detectDrift(prev, r, record, Date.now());
    // Per-event-kind dedupe: each alert kind (downgrade / scope-drift /
    // evidence-expired / evidence-expiring / new-critical-failure) alerts
    // once per identity; a new kind alerts even if another was seen.
    const eventKeys = drift.alert ? alertDedupeKeys(id, drift) : [];
    const newEvents = [];
    for (const ek of eventKeys) {
      const seen = await kvs.get(ek.key).catch(() => null);
      if (!seen) newEvents.push(ek);
    }
    let alert = { status: drift.alert ? 'alert-due' : 'none',
      severity: drift.severity || null,
      events: (drift.alertEvents || []).map(e => `${e.severity}:${e.kind}`),
      newEvents: newEvents.map(e => e.kind) };
    const alertProject = projectKey || record.alertProjectKey || null;
    if (drift.alert && !newEvents.length) {
      alert = { ...alert, status: 'deduplicated' };
    } else if (drift.alert && alertProject) {
      try {
        const requester = scheduled ? api.asApp() : api.asUser();
        const res = await requester.requestJira(route`/rest/api/3/issue`, {
          method: 'POST', headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ fields: { project: { key: alertProject },
            summary: `BackupBlindspot drift alert [${drift.severity}] ${id}: ${newEvents.map(e => e.kind).join(', ')} (${drift.from} -> ${drift.to})`,
            issuetype: { name: 'Task' },
            description: { type: 'doc', version: 1, content: [{ type: 'paragraph',
              content: [{ type: 'text', text: `Evidence drift detected${scheduled ? ' by scheduled monitor' : ''}. ${drift.reasons.join('; ')}. Receipt ${r.receiptHash}. A safe verdict does not stay safe forever: re-sign evidence / re-run drill.` }] }] } } }) });
        const body = await res.json().catch(() => ({}));
        if (res.ok) {
          for (const ek of newEvents)
            await kvs.set(ek.key, { issueKey: body.key || null, kind: ek.kind, at: nowIso() });
          alert = { ...alert, status: 'created', issueKey: body.key || null };
        } else alert = { ...alert, status: `failed HTTP ${res.status}` };
      } catch (e) { alert = { ...alert, status: `failed: ${e.message}` }; }
    } else if (drift.alert) {
      // No alert project configured: record pending alerts deduplicated
      // per event kind so the next UI/Rovo run surfaces each exactly once.
      for (const ek of newEvents)
        await kvs.set(ek.key, { issueKey: null, pending: true, kind: ek.kind, at: nowIso() });
      alert = { ...alert, status: 'pending-no-alert-project' };
    }
    out.push({ recordId: id, coverage: r.coverage, recovery: r.recovery,
      overall: r.overall, drift, alert });
    } catch (e) {
      out.push({ recordId: id, error: String(e?.message || e).slice(0, 300) });
    }
  }
  return out;
}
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
  return { label: RECORDED_REAL_LABEL, diff, certificate, publicKey,
    remediation,
    note: 'Recorded-real fixture diff: green restore, score below 100 because '
      + 'permission/workflow/configuration/user/dependency registries were '
      + 'not carried or not proven (UNVERIFIED) and data changed '
      + '(priority migrated, page id remapped). Pure clean/empty Atlassian '
      + 'tenant restore remains NOT PROVEN. Verify the certificate '
      + 'independently with connector/verify-recovery-certificate.mjs/.py.' };
});
export const handler = resolver.getDefinitions();
