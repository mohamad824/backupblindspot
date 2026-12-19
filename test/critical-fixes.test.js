import { test } from 'node:test';
import { semanticDemoValidation } from '../src/core/semantic-validator.js';
import assert from 'node:assert/strict';
import { evaluate, verifySignedEvidence, validateCoverageItems, parseTimestamp,
  CRITICAL_SURFACES, scopeFingerprint, EVIDENCE_FRESH_MS } from '../src/core/engine.js';
import { generateConnectorKeyPair, buildSignedEvidence, completenessFor } from '../src/core/signed-evidence.js';
import { demoRecord, DEMO_INVENTORY, DEMO_GRAPH } from '../src/core/demo.js';
import { consumeNonce } from '../src/nonce-store.js';
import { validateEnrollment, isTrustAdmin, keyFingerprint } from '../src/core/trust.js';
import { coreDependencyNodes, coreDependencyEdges, dependencyCompletenessFor } from '../src/core/dependency-graph.js';

const TENANT = 'tenant-123';
function atomicKv() {
  const store = new Map();
  return { store,
    get: async k => store.get(k),
    set: async (k, v, opts) => {
      if (opts?.keyPolicy === 'FAIL_IF_EXISTS' && store.has(k)) throw new Error('key exists');
      store.set(k, v);
    } };
}
function productionRecord(now = new Date()) {
  const { publicKey, privateKey } = generateConnectorKeyPair();
  const checkedAt = now.toISOString();
  const items = CRITICAL_SURFACES.map(surface => ({ surface, status: 'covered' }));
  const fingerprint = scopeFingerprint({ tenantId: TENANT, projects: ['KAN'], spaces: ['FIN'],
    surfaces: CRITICAL_SURFACES });
  const coverageEvidence = buildSignedEvidence({ connectorId: 'vendor-1', kind: 'coverage',
    source: 'vendor', checkedAt, siteId: TENANT, recordId: 'BB-PROD-1', items,
    backup: { backupId: 'b1', status: 'complete',
      createdAt: new Date(now - 3600e3).toISOString(),
      expiresAt: new Date(now.getTime() + 29 * 864e5).toISOString() },
    completeness: completenessFor(items, 'vendor inventory', 'all critical', checkedAt, 'vendor'),
    privateKey });
  const drillItems = [{ restoreId: 'r1', target: 'empty sandbox',
    completedAt: new Date(now - 864e5).toISOString(), measuredRtoHours: 2, measuredRpoHours: 6,
    scopeFingerprint: fingerprint, countsAfter: { projects: 1, spaces: 1 },
    validation: { countsMatch: true, samplesMatch: true, attachmentsChecked: true, permissionsChecked: true, semantic: semanticDemoValidation() } }];
  const drillEvidence = buildSignedEvidence({ connectorId: 'vendor-1', kind: 'drill',
    source: 'vendor', checkedAt, siteId: TENANT, recordId: 'BB-PROD-1', items: drillItems,
    completeness: completenessFor(drillItems, 'vendor drill', 'drill', checkedAt, 'vendor'),
    privateKey });
  const depNodes = coreDependencyNodes();
  const dependencyEvidence = buildSignedEvidence({ connectorId: 'vendor-1', kind: 'dependency',
    source: 'vendor', checkedAt, siteId: TENANT, recordId: 'BB-PROD-1', items: depNodes,
    extra: { edges: coreDependencyEdges(), scope: { projects: ['KAN'], spaces: ['FIN'] } },
    completeness: dependencyCompletenessFor(depNodes, 'vendor dependency graph', 'core dependencies + per-class inventory', checkedAt, 'vendor'),
    privateKey });
  const record = { id: 'BB-PROD-1', siteId: TENANT, environment: 'production',
    ownerAccountId: 'owner', surfaces: CRITICAL_SURFACES.map(key => ({ key, critical: true })),
    rpoHours: 24, rtoHours: 8, connectors: {},
    dependencies: { restoreTarget: 'ready', identityAdmin: 'ready', appsAutomation: 'ready', runbookOwner: 'ready' },
    coverageEvidence, drillEvidence, dependencyEvidence };
  const trustedConnectors = { 'vendor-1': { publicKey, kinds: ['coverage', 'drill', 'dependency'],
    siteId: TENANT, status: 'approved', trustLevel: 'admin-enrolled', approvedBy: 'site-admin',
    keyFingerprint: keyFingerprint(publicKey) } };
  const ctx = { checkedAt, tenantId: TENANT, trustedConnectors,
    inventory: { status: 'ok', projects: ['KAN'], spaces: ['FIN'], tenantId: TENANT },
    graph: DEMO_GRAPH };
  return { record, ctx, privateKey, publicKey };
}

test('admin-enrolled production evidence can RECOVERABLE; audit shows trust', () => {
  const { record, ctx } = productionRecord();
  const r = evaluate(record, ctx);
  assert.equal(r.coverage, 'COVERED'); assert.equal(r.recovery, 'RECOVERABLE');
  assert.equal(r.audits[0].trustLevel, 'admin-enrolled');
  assert.equal(r.tenantId, TENANT);
});
test('owner self-registered key is never trusted', () => {
  const { record, ctx, publicKey } = productionRecord();
  record.connectors = { 'vendor-1': { publicKey, kinds: ['coverage', 'drill'] } };
  const r = evaluate(record, { ...ctx, trustedConnectors: {} });
  assert.equal(r.coverage, 'UNVERIFIED'); assert.notEqual(r.recovery, 'RECOVERABLE');
  assert.match(r.rules.find(x => x.id === 'coverage_evidence_signed').detail, /self-registered|admin enrollment/);
});
test('demo key on production record rejected; revoked/wrong-tenant trust rejected', () => {
  const { record, ctx, publicKey } = productionRecord();
  record.connectors = { 'vendor-1': { publicKey, kinds: ['coverage', 'drill'],
    trustLevel: 'demo', siteId: TENANT, status: 'approved' } };
  assert.equal(evaluate(record, { ...ctx, trustedConnectors: {} }).coverage, 'UNVERIFIED');
  const revoked = structuredClone(ctx);
  revoked.trustedConnectors['vendor-1'].status = 'revoked';
  assert.equal(evaluate(record, revoked).coverage, 'UNVERIFIED');
  const wrongTenant = structuredClone(ctx);
  wrongTenant.trustedConnectors['vendor-1'].siteId = 'other-tenant';
  assert.equal(evaluate(record, wrongTenant).coverage, 'UNVERIFIED');
  assert.notEqual(evaluate(record, { ...ctx, tenantId: 'other-tenant' }).recovery, 'RECOVERABLE');
});
test('enrollment validation: admin allowlist, tenant bound, demo id reserved', () => {
  const { publicKey } = generateConnectorKeyPair();
  assert.ok(validateEnrollment({ connectorId: 'vendor-1', publicKey, kinds: ['coverage'] }, TENANT, 'admin').ok);
  assert.ok(!validateEnrollment({ connectorId: 'demo-connector', publicKey, kinds: ['coverage'] }, TENANT, 'admin').ok);
  assert.ok(!validateEnrollment({ connectorId: 'vendor-1', publicKey: 'junk', kinds: ['coverage'] }, TENANT, 'admin').ok);
  assert.ok(!validateEnrollment({ connectorId: 'vendor-1', publicKey, kinds: ['coverage'] }, null, 'admin').ok);
  assert.ok(isTrustAdmin('a', { BACKUPBLINDSPOT_TRUST_ADMINS: 'a,b' }));
  assert.ok(!isTrustAdmin('c', { BACKUPBLINDSPOT_TRUST_ADMINS: 'a,b' }));
});
test('nonce atomic: exact reuse idempotent, different payload/record rejected, race one winner', async () => {
  const { record } = productionRecord();
  const kv = atomicKv();
  const ev = record.coverageEvidence;
  assert.ok((await consumeNonce(kv, ev, record)).ok);
  assert.ok((await consumeNonce(kv, ev, record)).ok); // exact re-evaluation
  const forged = { ...ev, digest: 'f'.repeat(64) };
  assert.ok(!(await consumeNonce(kv, forged, record)).ok);
  assert.ok(!(await consumeNonce(kv, ev, { ...record, id: 'BB-OTHER' })).ok);
  const kv2 = atomicKv();
  const results = await Promise.all(Array.from({ length: 16 }, (_, i) =>
    consumeNonce(kv2, { ...ev, digest: String(i).padStart(64, '0') }, record)));
  assert.equal(results.filter(r => r.ok).length, 1);
});
test('signature binds nonce, expiry, record and tenant', () => {
  const { record, ctx } = productionRecord();
  for (const mutate of [
    r => { r.coverageEvidence.nonce = 'another-nonce-value'; },
    r => { r.coverageEvidence.expiresAt = new Date(Date.now() + 864e5).toISOString(); },
    r => { r.coverageEvidence.recordId = 'BB-OTHER'; },
    r => { r.coverageEvidence.payload.siteId = 'other-tenant'; },
  ]) {
    const rec = structuredClone(record); mutate(rec);
    assert.equal(evaluate(rec, ctx).coverage, 'UNVERIFIED');
  }
});
test('timestamps: NaN/junk/future rejected everywhere, freshness boundary exact', () => {
  assert.ok(Number.isNaN(parseTimestamp('not-a-date')));
  assert.ok(Number.isNaN(parseTimestamp('2026-13-99T99:99:99Z')));
  assert.ok(Number.isNaN(parseTimestamp(12345)));
  const now = new Date();
  const { record, ctx } = productionRecord(now);
  const at = (mutate, label) => {
    const rec = structuredClone(record); mutate(rec);
    assert.equal(evaluate(rec, ctx).coverage, 'UNVERIFIED', label);
  };
  at(r => { r.coverageEvidence.expiresAt = 'junk'; }, 'expiresAt junk');
  at(r => { r.coverageEvidence.payload.completeness.attestedAt = 'junk'; }, 'attestedAt junk');
  at(r => { r.coverageEvidence.payload.completeness.attestedAt =
    new Date(now.getTime() + 3600e3).toISOString(); }, 'attestedAt future');
  at(r => { r.coverageEvidence.payload.backup.createdAt = 'junk'; }, 'backup created junk');
  at(r => { r.coverageEvidence.payload.backup.expiresAt = 'junk'; }, 'backup expires junk');
  at(r => { r.coverageEvidence.payload.backup.createdAt =
    new Date(now.getTime() + 3600e3).toISOString(); }, 'backup future');
  // Drill completedAt junk/future blocks recovery (signature also breaks).
  const rec = structuredClone(record);
  rec.drillEvidence.payload.items[0].completedAt = 'junk';
  assert.notEqual(evaluate(rec, ctx).recovery, 'RECOVERABLE');
  // Freshness boundary: evidence exactly 7d old passes age, 7d+1s fails.
  const old = productionRecord(new Date(now.getTime() - EVIDENCE_FRESH_MS));
  assert.ok(verifySignedEvidence(old.record.coverageEvidence, old.record, 'coverage',
    now.getTime() - 1000, old.ctx).ok);
  assert.ok(!verifySignedEvidence(old.record.coverageEvidence, old.record, 'coverage',
    now.getTime() + 1000, old.ctx).ok);
});
test('coverage shape: unknown status, duplicate, extra, missing all UNVERIFIED', () => {
  const base = CRITICAL_SURFACES.map(surface => ({ surface, status: 'covered' }));
  assert.ok(validateCoverageItems(base).ok);
  assert.ok(!validateCoverageItems(base.map(i => i.surface === 'jira' ? { ...i, status: 'green' } : i)).ok);
  assert.ok(!validateCoverageItems([...base, { surface: 'jira', status: 'covered' }]).ok);
  assert.ok(!validateCoverageItems([...base.slice(1), { surface: 'jira', status: 'covered' },
    { surface: 'jira', status: 'uncovered' }]).ok);
  assert.ok(!validateCoverageItems([...base, { surface: 'mystery', status: 'covered' }]).ok);
  assert.ok(!validateCoverageItems(base.slice(1)).ok);
  assert.ok(!validateCoverageItems(base.map(i => ({ ...i, status: 'COVERED' }))).ok);
  // Signed evidence carrying an unknown status is rejected at the gate.
  const { record, ctx, privateKey } = productionRecord();
  const items = base.map(i => i.surface === 'assets' ? { ...i, status: 'probably-fine' } : i);
  record.coverageEvidence = buildSignedEvidence({ connectorId: 'vendor-1', kind: 'coverage',
    source: 'vendor', checkedAt: ctx.checkedAt, siteId: TENANT, recordId: record.id, items,
    backup: record.coverageEvidence.payload.backup,
    completeness: completenessFor(items, 'm', 's', ctx.checkedAt, 'vendor'), privateKey });
  assert.equal(evaluate(record, ctx).coverage, 'UNVERIFIED');
});
test('tenant fingerprint: same inventory, different tenant, different fingerprint', () => {
  const a = scopeFingerprint({ tenantId: 't1', projects: ['KAN'], spaces: ['FIN'], surfaces: CRITICAL_SURFACES });
  const b = scopeFingerprint({ tenantId: 't2', projects: ['KAN'], spaces: ['FIN'], surfaces: CRITICAL_SURFACES });
  assert.notEqual(a, b);
  const { record, ctx } = productionRecord();
  const drifted = evaluate(record, { ...ctx,
    inventory: { ...ctx.inventory, projects: ['KAN', 'NEW'] } });
  assert.notEqual(drifted.recovery, 'RECOVERABLE');
});
test('demo still proven-by-drill and labelled demo trust', () => {
  const r = evaluate(demoRecord('proven-by-drill'),
    { checkedAt: new Date().toISOString(), inventory: DEMO_INVENTORY, graph: DEMO_GRAPH, tenantId: 'demo-site' });
  assert.equal(r.recovery, 'RECOVERABLE');
  assert.equal(r.audits[0].trustLevel, 'demo');
});
