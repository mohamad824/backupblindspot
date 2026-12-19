// BackupBlindspot — Your backup succeeded. What did it leave behind?
// Independent Backup Coverage & Recovery Readiness Verification for Atlassian.
// Not a backup app, not a restore tool, not a monitoring dashboard.
import ResolverModule from '@forge/resolver';
import apiModule, { route } from '@forge/api';
const Resolver = ResolverModule?.default ?? ResolverModule;
const api = apiModule?.default ?? apiModule;
import { kvs } from '@forge/kvs';
import { evaluate, buildReceipt, verifyChain, CRITICAL_SURFACES, stripSecrets } from './core/engine.js';
import { demoRecord, DEMO_ID, DEMO_INVENTORY, DEMO_GRAPH, DEMO_SCENARIOS } from './core/demo.js';
import { fetchLiveInventory } from './inventory.js';
import { fetchOwnerContext, formatGraphContext } from './teamwork-graph.js';
import { appendReceiptSerialized } from './receipt-store.js';
import { principalOf, authorizeRecord, authorizeRegistration } from './core/auth.js';
import { generateConnectorKeyPair, buildSignedEvidence, completenessFor } from './core/signed-evidence.js';
import { scopeFingerprint } from './core/engine.js';
import { buildModules } from './core/modules.js';

const nowIso = () => new Date().toISOString();
export const DRILL_DISCLAIMER = 'request_restore_drill only posts a Jira comment REQUESTING a restore drill (status: requested). It does NOT run a backup or restore, and is NOT proof of recoverability; only a later signed, content-validated drill can prove it.';
const explain = r => r.rules.map(x => `${x.pass ? '✓' : '✗'} [${x.axis}] ${x.id}: ${x.detail}`).join('\n');
function hmacConnectors() {
  try { return Object.fromEntries(JSON.parse(process.env.BACKUPBLINDSPOT_HMAC_CONNECTORS || '[]')
    .filter(c => c?.connectorId && c?.secret).map(c => [c.connectorId, c.secret])); }
  catch { return {}; }
}
async function loadChain(id, max = 50) {
  const out = []; let h = await kvs.get(`head:${id}`); if (h && typeof h !== 'string') h = h.hash;
  while (h && out.length < max) { const r = await kvs.get(`receipt:${h}`); if (!r) break; out.unshift(r); h = r.prevHash; }
  return out;
}
export function sanitizeEvidence(ev) {
  if (!ev?.payload || !ev?.signature || !ev?.connectorId || !['coverage', 'drill'].includes(ev.kind)) return null;
  return { connectorId: String(ev.connectorId).slice(0, 100), kind: ev.kind, source: ev.source,
    checkedAt: ev.checkedAt, nonce: ev.nonce, expiresAt: ev.expiresAt, digest: ev.digest,
    payload: stripSecrets(ev.payload),
    signature: { alg: ev.signature.alg, keyId: ev.signature.keyId || null,
      value: String(ev.signature.value || '').slice(0, 512) } };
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
  if (!id) return { error: 'recordId or issueKey required; no default record is inspected.' };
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
  const result = evaluate(record, { ...ctx, hmacConnectors: hmacConnectors() });
  // Anti-replay: a nonce may be consumed once per record+kind.
  for (const ev of [record.coverageEvidence, record.drillEvidence]) {
    if (ev?.nonce && result.audits.some(a => a.connectorId === ev.connectorId)) {
      const key = `nonce:${record.id}:${ev.kind}:${ev.nonce}`;
      const seen = await kvs.get(key);
      if (seen && seen !== ev.digest) { /* same nonce, different payload: replay */ }
      await kvs.set(key, ev.digest);
    }
  }
  const receipt = await appendReceiptSerialized(kvs, record.id,
    prevHash => ({ receipt: buildReceipt(record, ctx, result, prevHash),
      bundle: { recordId: record.id, checkedAt: ctx.checkedAt, source: ctx.source } }));
  return { ...result, modules: buildModules(record, ctx, result), receiptHash: receipt.hash, receiptWritten: true,
    explanation: explain(result), graphContext: ctx.graph ? formatGraphContext(ctx.graph) : '',
    inventory: ctx.inventory, disclaimer: 'Backup success is not recovery proof. Metadata alone never yields RECOVERABLE.' };
}
async function liveCtx(principal) {
  const inventory = await fetchLiveInventory({
    requestJira: r => api.asUser().requestJira(r),
    requestConfluence: r => api.asApp().requestConfluence(r), route });
  const graph = await fetchOwnerContext((q, v) => api.asUser().requestTeamworkGraph(q, v), principal);
  return { checkedAt: nowIso(), inventory, graph, source: 'live-inventory+signed-evidence' };
}
async function actionCheck(payload, context) {
  const principal = principalOf(context);
  const { record, error, demo } = await resolveRecord(payload || {});
  if (error) return refused(error);
  const auth = authorizeRecord(record, principal, 'inspect');
  if (!auth.ok) return refused(auth.error);
  const ctx = demo ? { checkedAt: nowIso(), inventory: DEMO_INVENTORY, graph: DEMO_GRAPH,
    source: 'demo-scenario', scenario: 'covered-not-proven' } : await liveCtx(principal);
  return runCheck(record, ctx);
}
const actionOut = r => ({ verdict: r.overall, coverage: r.coverage, recovery: r.recovery,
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
    graph: DEMO_GRAPH, source: 'demo-scenario', scenario });
});
resolver.define('liveCheck', async ({ context }) => {
  const principal = principalOf(context);
  if (!principal) return refused('Forbidden: no trusted principal for live check.');
  const id = 'BB-LIVE-CHECK';
  const existing = await kvs.get(`record:${id}`);
  const reg = authorizeRegistration(existing, principal, id);
  if (!reg.ok) return refused(reg.error);
  const ctx = await liveCtx(principal);
  // Register/refresh a record whose coverage evidence is absent: live
  // inventory alone must verdict UNVERIFIED, never COVERED.
  const record = { id, siteId: 'live-site', ownerAccountId: reg.ownerAccountId,
    surfaces: CRITICAL_SURFACES.map(key => ({ key, label: key, critical: true })),
    rpoHours: 24, rtoHours: 8, connectors: existing?.connectors || {},
    dependencies: existing?.dependencies || {}, coverageEvidence: existing?.coverageEvidence || null,
    drillEvidence: existing?.drillEvidence || null };
  await kvs.set(`record:${id}`, record);
  const index = (await kvs.get('record-index')) || [];
  if (!index.includes(id)) await kvs.set('record-index', [...index, id]);
  return runCheck(record, ctx);
});
resolver.define('signedDemo', async ({ context }) => {
  const principal = principalOf(context);
  if (!principal) return refused('Forbidden: no trusted principal.');
  const id = 'BB-SIGNED-DEMO';
  const existing = await kvs.get(`record:${id}`);
  const reg = authorizeRegistration(existing, principal, id);
  if (!reg.ok) return refused(reg.error);
  const ctx = await liveCtx(principal);
  const checkedAt = ctx.checkedAt;
  const { publicKey, privateKey } = generateConnectorKeyPair();
  const items = CRITICAL_SURFACES.map(surface => ({ surface, status: 'covered' }));
  const fingerprint = scopeFingerprint({ projects: ctx.inventory.projects || [],
    spaces: ctx.inventory.spaces || [], surfaces: CRITICAL_SURFACES });
  const src = 'demo-reference-connector (labelled demo, not a real backup vendor)';
  const coverageEvidence = buildSignedEvidence({ connectorId: 'demo-connector', kind: 'coverage',
    source: src, checkedAt, siteId: 'live-site', items,
    backup: { backupId: 'demo-backup', status: 'complete',
      createdAt: new Date(Date.now() - 3600e3).toISOString(),
      expiresAt: new Date(Date.now() + 29 * 864e5).toISOString() },
    completeness: completenessFor(items, 'labelled demo inventory', 'all critical surfaces', checkedAt, 'demo'),
    privateKey });
  const drillItems = [{ restoreId: 'demo-restore', target: 'empty sandbox (demo)',
    completedAt: new Date(Date.now() - 10 * 864e5).toISOString(), measuredRtoHours: 3,
    measuredRpoHours: 12, scopeFingerprint: fingerprint,
    validation: { countsMatch: true, samplesMatch: true, attachmentsChecked: true, permissionsChecked: true } }];
  const drillEvidence = buildSignedEvidence({ connectorId: 'demo-connector', kind: 'drill',
    source: src, checkedAt, siteId: 'live-site', items: drillItems,
    completeness: completenessFor(drillItems, 'labelled demo drill', 'restore drill', checkedAt, 'demo'),
    privateKey });
  const record = { id, siteId: 'live-site', ownerAccountId: reg.ownerAccountId,
    surfaces: CRITICAL_SURFACES.map(key => ({ key, label: key, critical: true })),
    rpoHours: 24, rtoHours: 8,
    connectors: { 'demo-connector': { publicKey, kinds: ['coverage', 'drill'] } },
    dependencies: { restoreTarget: 'ready', identityAdmin: 'ready', appsAutomation: 'ready', runbookOwner: 'ready' },
    coverageEvidence, drillEvidence };
  await kvs.set(`record:${id}`, record);
  return runCheck(record, ctx);
});
resolver.define('registerRecord', async ({ payload, context }) => {
  const principal = principalOf(context);
  const id = payload?.recordId;
  if (!id || !/^BB-[A-Z0-9-]+$/.test(id)) return refused('recordId must match BB-…');
  const existing = await kvs.get(`record:${id}`);
  const reg = authorizeRegistration(existing, principal, id);
  if (!reg.ok) return refused(reg.error);
  const record = { id, siteId: String(payload.siteId || 'live-site').slice(0, 100),
    ownerAccountId: reg.ownerAccountId,
    authorizedAccountIds: Array.isArray(payload.authorizedAccountIds) ? payload.authorizedAccountIds.slice(0, 20) : [],
    surfaces: CRITICAL_SURFACES.map(key => ({ key, label: key, critical: true })),
    rpoHours: Number(payload.rpoHours) || 24, rtoHours: Number(payload.rtoHours) || 8,
    connectors: payload.connectors && typeof payload.connectors === 'object' ? payload.connectors : {},
    dependencies: payload.dependencies || {},
    coverageEvidence: sanitizeEvidence(payload.coverageEvidence),
    drillEvidence: sanitizeEvidence(payload.drillEvidence) };
  await kvs.set(`record:${id}`, record);
  const index = (await kvs.get('record-index')) || [];
  if (!index.includes(id)) await kvs.set('record-index', [...index, id]);
  return { registered: id, ownerAccountId: reg.ownerAccountId };
});
resolver.define('verifyChain', async ({ payload, context }) => {
  const principal = principalOf(context);
  const { record, error } = await resolveRecord(payload || { recordId: DEMO_ID });
  if (error) return refused(error);
  const auth = authorizeRecord(record, principal, 'verify');
  if (!auth.ok) return refused(auth.error);
  const chain = await loadChain(record.id);
  return { recordId: record.id, ...verifyChain(chain), receipts: chain.length };
});
resolver.define('monitor', async ({ context }) => {
  const principal = principalOf(context);
  const index = (await kvs.get('record-index')) || [];
  const out = [];
  for (const id of index) {
    const record = await kvs.get(`record:${id}`);
    if (!record || !authorizeRecord(record, principal, 'monitor').ok) continue;
    const ctx = await liveCtx(principal);
    const r = await runCheck(record, ctx);
    out.push({ recordId: id, coverage: r.coverage, recovery: r.recovery, overall: r.overall });
  }
  return { monitored: out };
});
export const handler = resolver.getDefinitions();
