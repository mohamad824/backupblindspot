// Audit round 3 regression tests (19 Dec 2026 independent logic audit,
// findings F-01..F-19 + mutation survivors). Each test names the finding it
// locks in: a signed-but-contradictory evidence set must never reach the
// top verdict, and forged evidence must never render as coverage.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, parseTimestamp, canonical, CRITICAL_SURFACES, scopeFingerprint }
  from '../src/core/engine.js';
import { buildSignedEvidence, completenessFor, generateConnectorKeyPair }
  from '../src/core/signed-evidence.js';
import { coreDependencyNodes, coreDependencyEdges, dependencyCompletenessFor } from '../src/core/dependency-graph.js';
import { semanticDemoValidation, validateSemanticRestore } from '../src/core/semantic-validator.js';
import { buildModules } from '../src/core/modules.js';
import { classifyProvenance } from '../src/core/provenance.js';
import { consumeEvidenceNonces } from '../src/nonce-store.js';

const NOW = new Date('2026-12-19T12:00:00.000Z');
const iso = ms => new Date(ms).toISOString();
const SITE = 'site-1', REC = 'BB-AUDIT-3';
const INV = { status: 'ok', tenantId: SITE, projects: ['KAN', 'OPS'], spaces: ['FIN', 'ENG'] };
const FP = scopeFingerprint({ tenantId: SITE, projects: INV.projects,
  spaces: INV.spaces, surfaces: CRITICAL_SURFACES });
const { publicKey, privateKey } = generateConnectorKeyPair();

function buildValid(mut = {}) {
  const checkedAt = mut.checkedAt ?? iso(NOW - 3600e3);
  const covItems = mut.covItems ?? CRITICAL_SURFACES.map(surface => ({ surface, status: 'covered' }));
  const backup = mut.backup === undefined
    ? { backupId: 'bk-1', status: 'complete', createdAt: iso(NOW - 7200e3),
        expiresAt: iso(NOW.getTime() + 29 * 864e5) } : mut.backup;
  const drillItem = { restoreId: 'r1', target: 'sandbox',
    completedAt: mut.drillCompletedAt ?? iso(NOW - 10 * 864e5),
    measuredRtoHours: mut.measuredRtoHours === undefined ? 3 : mut.measuredRtoHours,
    measuredRpoHours: mut.measuredRpoHours === undefined ? 12 : mut.measuredRpoHours,
    scopeFingerprint: FP, countsAfter: { projects: 2, spaces: 2 },
    validation: mut.validation ?? { countsMatch: true, samplesMatch: true,
      attachmentsChecked: true, permissionsChecked: true, attachmentsMatch: true,
      semantic: semanticDemoValidation() } };
  const depNodes = mut.depNodes ?? coreDependencyNodes();
  const depEdges = mut.depEdges ?? coreDependencyEdges();
  const sign = (kind, items, extra = {}) => buildSignedEvidence({
    connectorId: 'vendor-1', kind, source: 'vendor', checkedAt, siteId: SITE,
    recordId: REC, items, privateKey,
    completeness: kind === 'dependency'
      ? dependencyCompletenessFor(items, 'inventory', 'scope + per-class inventory', checkedAt, 'vendor')
      : completenessFor(items, 'inventory', 'scope', checkedAt, 'vendor'),
    ...extra });
  const record = { id: REC, siteId: SITE,
    surfaces: CRITICAL_SURFACES.map(key => ({ key, label: key, critical: true })),
    rtoHours: 8, rpoHours: 24,
    coverageEvidence: sign('coverage', covItems, { backup }),
    drillEvidence: sign('drill', [drillItem]),
    dependencyEvidence: sign('dependency', depNodes,
      { extra: { edges: depEdges, scope: { projects: INV.projects, spaces: INV.spaces } } }) };
  const ctx = { checkedAt: iso(NOW), inventory: mut.inventory ?? INV,
    graph: { status: 'ok', teams: ['T'], goals: ['G'] }, tenantId: SITE,
    trustedConnectors: { 'vendor-1': { publicKey, kinds: ['coverage', 'drill', 'dependency'],
      siteId: SITE, status: 'approved', approvedBy: 'admin' } } };
  return { record, ctx };
}
const run = mut => { const { record, ctx } = buildValid(mut); return evaluate(record, ctx); };

test('round3 baseline: valid signed evidence is COVERED/RECOVERABLE 23/23', () => {
  const r = run({});
  assert.equal(r.coverage, 'COVERED'); assert.equal(r.recovery, 'RECOVERABLE');
  assert.equal(r.passed, 23); assert.equal(r.total, 23);
});

test('F-01/F-14 dependency graph: backup/service/disconnected blocked gates verdict', () => {
  for (const statuses of [{ backup: 'blocked' }, { service: 'blocked' },
      { backup: 'unverified' }, { service: 'unverified' }]) {
    const r = run({ depNodes: coreDependencyNodes(statuses) });
    assert.notEqual(r.recovery, 'RECOVERABLE', JSON.stringify(statuses));
    assert.ok(r.failedRules.includes('dependency_graph_ready'));
  }
  const extra = [...coreDependencyNodes(),
    { id: 'legacyDb', type: 'database', label: 'legacy', status: 'blocked' }];
  assert.equal(run({ depNodes: extra }).recovery, 'BLOCKED');
});

test('F-02 harness attachment failures gate drill contents', () => {
  const validation = { countsMatch: true, samplesMatch: true, attachmentsChecked: true,
    permissionsChecked: true, attachmentsMatch: false,
    attachmentFailures: ['hash mismatch attachments/a1.bin'],
    semantic: semanticDemoValidation() };
  const r = run({ validation });
  assert.notEqual(r.recovery, 'RECOVERABLE');
  assert.ok(r.failedRules.includes('drill_contents_validated'));
});

test('F-03 forged evidence renders unverified in modules, never covered', () => {
  const { record, ctx } = buildValid({});
  record.coverageEvidence.payload.items[0].status = 'covered-forged';
  const result = evaluate(record, ctx);
  const mods = buildModules(record, ctx, result);
  assert.equal(result.coverage, 'UNVERIFIED');
  assert.equal(mods.executiveDashboard.matrixCounts.covered, 0);
  assert.equal(mods.marketplaceScanner.status, 'unverified');
  assert.ok(mods.coverageMatrix.every(m => m.status === 'unverified'));
});

test('F-04 semantic empty bundle and zero counts never validate', () => {
  const empty = validateSemanticRestore({ projects: [], spaces: [], issues: [],
    pages: [], attachments: [], permissionSchemes: [], workflows: [], statuses: [] });
  assert.equal(empty.ok, false);
  const validation = { countsMatch: true, samplesMatch: true, attachmentsChecked: true,
    permissionsChecked: true, attachmentsMatch: true,
    semantic: { ok: true, violationCount: 0, counts: { projects: 0, spaces: 0 },
      checks: semanticDemoValidation().checks } };
  assert.notEqual(run({ validation }).recovery, 'RECOVERABLE');
});

test('F-05 RTO/RPO type confusion fails closed', () => {
  for (const bad of [null, -999, '0', '', true, [], [0]]) {
    const r = run({ measuredRtoHours: bad });
    assert.notEqual(r.recovery, 'RECOVERABLE', `RTO ${JSON.stringify(bad)}`);
    assert.ok(r.failedRules.includes('drill_rto_rpo_met'));
  }
  assert.ok(run({ measuredRtoHours: 99 }).failedRules.includes('drill_rto_rpo_met'));
});

test('F-06 dependency nonce is consumed; same nonce other kind is not replay', async () => {
  const store = new Map();
  const kv = { async set(k, v) { if (store.has(k)) throw new Error('exists'); store.set(k, v); },
    async get(k) { return store.get(k) || null; } };
  const { record, ctx } = buildValid({});
  const result = evaluate(record, ctx);
  assert.equal((await consumeEvidenceNonces(kv, record, result.audits)).ok, true);
  const dep = structuredClone(record);
  dep.dependencyEvidence = { ...dep.dependencyEvidence, digest: 'different-digest' };
  const replay = await consumeEvidenceNonces(kv, dep, result.audits);
  assert.equal(replay.ok, false);
  assert.match(replay.reason, /dependency/);
});

test('F-07/F-15/F-16 signature encoding, covered+active, duplicate inventory', () => {
  const { record, ctx } = buildValid({});
  record.coverageEvidence.signature.value += '!!!junk';
  assert.equal(evaluate(record, ctx).coverage, 'UNVERIFIED');
  const active = CRITICAL_SURFACES.map(surface =>
    ({ surface, status: 'covered', ...(surface === 'jira' ? { access: 'active' } : {}) }));
  assert.notEqual(run({ covItems: active }).coverage, 'COVERED');
  const dup = run({ inventory: { ...INV, projects: ['KAN', 'KAN'] } });
  assert.notEqual(dup.coverage, 'COVERED');
  assert.ok(dup.failedRules.includes('scope_fingerprint_current'));
});

test('F-10 provenance follows demo trust, not production label', () => {
  const p = classifyProvenance({ record: { id: 'BB-X', environment: 'production' },
    ctx: { source: 'live' }, result: { audits: [{ trustLevel: 'demo' }] } });
  assert.equal(p.kind, 'SIGNED-DEMO'); assert.equal(p.isProductionEvidence, false);
});

test('F-17 temporal consistency: drill/backup after checkedAt, expiry cap', () => {
  assert.notEqual(run({ drillCompletedAt: iso(NOW - 1800e3) }).recovery, 'RECOVERABLE');
  const lateBackup = { backupId: 'bk-2', status: 'complete',
    createdAt: iso(NOW - 1800e3), expiresAt: iso(NOW.getTime() + 29 * 864e5) };
  assert.equal(run({ backup: lateBackup }).coverage, 'UNVERIFIED');
  const eternal = { backupId: 'bk-3', status: 'complete', createdAt: iso(NOW - 7200e3),
    expiresAt: '9999-01-01T00:00:00.000Z' };
  assert.equal(run({ backup: eternal }).coverage, 'UNVERIFIED');
});

test('F-19 parseTimestamp rejects normalized calendar dates', () => {
  for (const bad of ['2026-02-30T00:00:00Z', '2026-12-19T24:00:00Z',
      '2020-04-31T00:00:00Z', '0000-01-01T00:00:00Z', '2026-13-01T00:00:00Z'])
    assert.ok(Number.isNaN(parseTimestamp(bad)), bad);
  assert.ok(Number.isFinite(parseTimestamp('2026-12-19T12:00:00.123Z')));
  assert.ok(Number.isFinite(parseTimestamp('2026-12-19T19:00:00+07:00')));
});

test('canonical rejects unsafe numbers and lone surrogates', () => {
  assert.throws(() => canonical({ n: 9007199254740993 }), /unsafe/);
  assert.throws(() => canonical({ n: NaN }), /unsafe/);
  assert.throws(() => canonical({ s: '\ud800' }), /surrogate/);
  assert.equal(canonical({ b: 1, a: [undefined, 2] }), '{"a":[null,2],"b":1}');
});

test('garbage record/ctx fail closed without throwing', () => {
  for (const [record, ctx] of [[false, null], [null, 'x'], [[], 42],
      [{ surfaces: 'nope' }, { inventory: { status: 'ok', projects: 'KAN' } }]]) {
    const r = evaluate(record, ctx);
    assert.notEqual(r.coverage, 'COVERED');
    assert.notEqual(r.recovery, 'RECOVERABLE');
  }
});

test('mutation survivors: expiry, freshness, transplant, completeness, trust binding', async () => {
  const { verifySignedEvidence } = await import('../src/core/engine.js');
  const { record, ctx } = buildValid({});
  const ev = record.coverageEvidence;
  const now = NOW.getTime();
  assert.equal(verifySignedEvidence(ev, record, 'coverage', now, ctx).ok, true);
  // Expired evidence (re-signed with past expiry window).
  const stale = buildValid({ checkedAt: iso(NOW - 8 * 864e5) });
  assert.equal(verifySignedEvidence(stale.record.coverageEvidence, stale.record,
    'coverage', now, stale.ctx).ok, false);
  // Transplant: same evidence, different record id / site.
  assert.equal(verifySignedEvidence(ev, { ...record, id: 'OTHER' }, 'coverage', now, ctx).ok, false);
  assert.equal(verifySignedEvidence(ev, { ...record, siteId: 'other-site' }, 'coverage', now, ctx).ok, false);
  // Trust kinds/site binding.
  const wrongKinds = structuredClone(ctx);
  wrongKinds.trustedConnectors['vendor-1'].kinds = ['drill'];
  assert.equal(verifySignedEvidence(ev, record, 'coverage', now, wrongKinds).ok, false);
  const wrongSite = structuredClone(ctx);
  wrongSite.trustedConnectors['vendor-1'].siteId = 'elsewhere';
  assert.equal(verifySignedEvidence(ev, record, 'coverage', now, wrongSite).ok, false);
  // Completeness lie: itemCount mismatch after re-signing payload shape.
  const lying = structuredClone(record);
  lying.coverageEvidence.payload.completeness.itemCount = 99;
  assert.equal(evaluate(lying, ctx).coverage, 'UNVERIFIED');
});
