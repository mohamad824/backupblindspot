// Property-based tests (fast-check, audit round 3). Seed fixed so CI is
// deterministic; the full 10-property x 1000-run audit harness results are
// recorded in INDEPENDENT-SECURITY-AUDIT.md.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as fc from 'fast-check';
import { evaluate, parseTimestamp, CRITICAL_SURFACES, scopeFingerprint }
  from '../src/core/engine.js';
import { buildSignedEvidence, completenessFor, generateConnectorKeyPair }
  from '../src/core/signed-evidence.js';
import { coreDependencyNodes, coreDependencyEdges, dependencyCompletenessFor } from '../src/core/dependency-graph.js';
import { semanticDemoValidation } from '../src/core/semantic-validator.js';

const SEED = 20261219;
const NOW = new Date('2026-12-19T12:00:00.000Z');
const iso = ms => new Date(ms).toISOString();
const SITE = 'site-1', REC = 'BB-PROP-1';
const INV = { status: 'ok', tenantId: SITE, projects: ['KAN', 'OPS'], spaces: ['FIN', 'ENG'] };
const FP = scopeFingerprint({ tenantId: SITE, projects: INV.projects,
  spaces: INV.spaces, surfaces: CRITICAL_SURFACES });
const { publicKey, privateKey } = generateConnectorKeyPair();

function buildWithDepStatuses(statuses) {
  const checkedAt = iso(NOW - 3600e3);
  const covItems = CRITICAL_SURFACES.map(surface => ({ surface, status: 'covered' }));
  const drillItem = { restoreId: 'r1', completedAt: iso(NOW - 10 * 864e5),
    measuredRtoHours: 3, measuredRpoHours: 12, scopeFingerprint: FP,
    countsAfter: { projects: 2, spaces: 2 },
    validation: { countsMatch: true, samplesMatch: true, attachmentsChecked: true,
      permissionsChecked: true, attachmentsMatch: true, semantic: semanticDemoValidation() } };
  const depNodes = coreDependencyNodes(statuses);
  const sign = (kind, items, extra = {}) => buildSignedEvidence({
    connectorId: 'vendor-1', kind, source: 'vendor', checkedAt, siteId: SITE,
    recordId: REC, items, privateKey,
    completeness: kind === 'dependency'
      ? dependencyCompletenessFor(items, 'inventory', 'scope + per-class inventory', checkedAt, 'vendor')
      : completenessFor(items, 'inventory', 'scope', checkedAt, 'vendor'), ...extra });
  const record = { id: REC, siteId: SITE, rtoHours: 8, rpoHours: 24,
    surfaces: CRITICAL_SURFACES.map(key => ({ key, label: key, critical: true })),
    coverageEvidence: sign('coverage', covItems, { backup: { backupId: 'bk-1',
      status: 'complete', createdAt: iso(NOW - 7200e3),
      expiresAt: iso(NOW.getTime() + 29 * 864e5) } }),
    drillEvidence: sign('drill', [drillItem]),
    dependencyEvidence: sign('dependency', depNodes, { extra: {
      edges: coreDependencyEdges(), scope: { projects: INV.projects, spaces: INV.spaces } } }) };
  const ctx = { checkedAt: iso(NOW), inventory: INV, tenantId: SITE,
    graph: { status: 'ok', teams: ['T'], goals: ['G'] },
    trustedConnectors: { 'vendor-1': { publicKey,
      kinds: ['coverage', 'drill', 'dependency'], siteId: SITE,
      status: 'approved', approvedBy: 'admin' } } };
  return evaluate(record, ctx);
}

test('property: RECOVERABLE implies every dependency node ready and 23/23', () => {
  const status = fc.constantFrom('ready', 'blocked', 'unverified');
  fc.assert(fc.property(
    fc.record({ backup: status, restoreTarget: status, identityAdmin: status,
      appsAutomation: status, runbookOwner: status, service: status }),
    statuses => {
      const r = buildWithDepStatuses(statuses);
      if (r.recovery === 'RECOVERABLE') {
        assert.equal(r.passed, r.total);
        assert.ok(Object.values(statuses).every(s => s === 'ready'));
      }
      if (Object.values(statuses).includes('blocked'))
        assert.notEqual(r.recovery, 'RECOVERABLE');
    }), { seed: SEED, numRuns: 200 });
});

test('property: garbage record/ctx fail closed without throwing', () => {
  fc.assert(fc.property(fc.jsonValue(), fc.jsonValue(), (record, ctx) => {
    const r = evaluate(record, ctx);
    assert.notEqual(r.coverage, 'COVERED');
    assert.notEqual(r.recovery, 'RECOVERABLE');
  }), { seed: SEED, numRuns: 500 });
});

test('property: parseTimestamp accepts only real calendar dates', () => {
  fc.assert(fc.property(
    fc.integer({ min: 2020, max: 2030 }), fc.integer({ min: 1, max: 12 }),
    fc.integer({ min: 28, max: 31 }), fc.integer({ min: 0, max: 25 }),
    (y, mo, d, h) => {
      const ts = `${y}-${String(mo).padStart(2, '0')}-${String(d).padStart(2, '0')}` +
        `T${String(h).padStart(2, '0')}:00:00Z`;
      const parsed = parseTimestamp(ts);
      if (Number.isFinite(parsed)) {
        const dt = new Date(parsed);
        assert.equal(dt.getUTCDate(), d);
        assert.equal(dt.getUTCHours(), h);
      }
    }), { seed: SEED, numRuns: 500 });
});
