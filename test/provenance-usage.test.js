import test from 'node:test';
import assert from 'node:assert/strict';
import { classifyProvenance } from '../src/core/provenance.js';
import { emptyUsageDay, recordUsage, summarizeUsage } from '../src/core/usage-metrics.js';
import { checkConsistency } from '../connector/check-consistency.mjs';

test('provenance visually separates demo, signed demo and production', () => {
  assert.equal(classifyProvenance({ ctx: { source: 'demo-scenario' } }).kind, 'DEMO-SCENARIO');
  assert.equal(classifyProvenance({ record: { id: 'BB-SIGNED-DEMO' }, ctx: { source: 'signed-demo' } }).isProductionEvidence, false);
  assert.equal(classifyProvenance({ ctx: { source: 'live-inventory+signed-evidence' } }).kind, 'LIVE-PRODUCTION');
  assert.match(classifyProvenance({ ctx: { source: 'demo-scenario' } }).warning, /NOT production evidence/);
});
test('usage metrics never count demo as sustained production use', () => {
  let d = emptyUsageDay('2026-12-19');
  d = recordUsage(d, { at: '2026-12-19T01:00:00Z', provenanceKind: 'DEMO-SCENARIO', coverage: 'COVERED', recovery: 'RECOVERABLE' });
  d = recordUsage(d, { at: '2026-12-19T02:00:00Z', provenanceKind: 'LIVE-PRODUCTION', coverage: 'UNVERIFIED', recovery: 'UNVERIFIED' });
  const s = summarizeUsage([d]);
  assert.equal(s.productionChecks, 1); assert.equal(s.demoChecks, 1);
  assert.equal(s.sustainedUseProven, false); assert.match(s.note, /NOT proven/);
});
test('docs consistency guard catches stale README claims', () => {
  const r = checkConsistency(process.cwd());
  assert.equal(r.ok, true, r.problems.join('; '));
});
import { validateBundleOrigin } from '../connector/restore-drill.mjs';
test('vendor harness cannot relabel synthetic bundle as vendor restore', () => {
  assert.throws(() => validateBundleOrigin({ origin: 'vendor-export', operator: 'A', organization: 'B',
    exportMeta: { source: 'synthetic export generator' } }), /cannot be relabelled/);
  assert.throws(() => validateBundleOrigin({ origin: 'vendor-export' }), /requires --operator/);
  assert.equal(validateBundleOrigin({ origin: 'synthetic', source: 'synthetic drill (not Atlassian/vendor restore)' }).productionEvidence, false);
  assert.equal(validateBundleOrigin({ origin: 'vendor-export', operator: 'Admin', organization: 'Org', targetKind: 'vendor-tenant' }).productionEvidence, true);
  // Fail closed: real origin without a declared tenant target, or restored
  // into an isolated empty directory, is never production evidence.
  assert.equal(validateBundleOrigin({ origin: 'vendor-export', operator: 'Admin', organization: 'Org' }).productionEvidence, false);
  assert.throws(() => validateBundleOrigin({ origin: 'atlassian-export', operator: 'Admin', organization: 'Org', targetKind: 'isolated-empty' }), /not a tenant restore/);
  assert.equal(validateBundleOrigin({ origin: 'real-export-isolated-target', operator: 'Admin', targetKind: 'isolated-empty' }).productionEvidence, false);
});
