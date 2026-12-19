import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate } from '../src/core/engine.js';
import { buildModules, MODULE_NAMES } from '../src/core/modules.js';
import { demoRecord, DEMO_INVENTORY, DEMO_GRAPH } from '../src/core/demo.js';
test('all 13 modules computed from check', () => {
  const rec = demoRecord('marketplace-uncovered');
  const ctx = { checkedAt: new Date().toISOString(), inventory: DEMO_INVENTORY, graph: DEMO_GRAPH };
  const m = buildModules(rec, ctx, evaluate(rec, ctx));
  assert.deepEqual(Object.keys(m).sort(), [...MODULE_NAMES].sort());
  assert.equal(m.marketplaceScanner.status, 'uncovered');
  assert.ok(m.remediationPlanner.length >= 2);
  assert.ok(m.businessImpact.riskScore > 0);
  assert.equal(m.coverageMatrix.length, 8);
});
test('proven drill dashboard low risk', () => {
  const rec = demoRecord('proven-by-drill');
  const ctx = { checkedAt: new Date().toISOString(), inventory: DEMO_INVENTORY, graph: DEMO_GRAPH };
  const m = buildModules(rec, ctx, evaluate(rec, ctx));
  assert.equal(m.executiveDashboard.recovery, 'RECOVERABLE');
  assert.equal(m.drillVerification.measuredRtoHours, 3);
});
test('remediation owner comes from signed graph, not self-declared dependencies', () => {
  const rec = demoRecord('marketplace-uncovered');
  rec.dependencies = { runbookOwner: 'ready' };
  const ctx = { checkedAt: new Date().toISOString(), inventory: DEMO_INVENTORY, graph: DEMO_GRAPH };
  const result = evaluate(rec, ctx);
  result.dependencyGraph = null;
  const m = buildModules(rec, ctx, result);
  assert.ok(m.remediationPlanner.every(r => r.owner.startsWith('UNASSIGNED')));
});
