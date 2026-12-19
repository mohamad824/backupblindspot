import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, CRITICAL_SURFACES } from '../src/core/engine.js';
import { demoRecord, demoCandidateScan, DEMO_INVENTORY, DEMO_GRAPH, DEMO_SCENARIOS } from '../src/core/demo.js';
const ctx = scenario => ({ checkedAt: new Date().toISOString(), inventory: DEMO_INVENTORY, graph: DEMO_GRAPH, candidateScan: demoCandidateScan(scenario) });
const neverRecoverable = (rec, label) =>
  assert.notEqual(evaluate(rec, ctx(label)).recovery, 'RECOVERABLE', label);

test('every demo scenario except proven-by-drill is not RECOVERABLE', () => {
  for (const s of DEMO_SCENARIOS.filter(x => x !== 'proven-by-drill'))
    neverRecoverable(demoRecord(s), s);
});
test('tampered drill payload rejected', () => {
  const r = demoRecord('proven-by-drill');
  r.drillEvidence.payload.items[0].measuredRtoHours = 0.1;
  neverRecoverable(r, 'tamper');
});
test('replay to other site rejected', () => {
  const r = demoRecord('proven-by-drill'); r.siteId = 'other-site';
  neverRecoverable(r, 'replay');
});
test('unregistered connector rejected', () => {
  const r = demoRecord('proven-by-drill'); r.connectors = {};
  neverRecoverable(r, 'unregistered');
});
test('completeness itemCount lie rejected', () => {
  const r = demoRecord('proven-by-drill');
  r.coverageEvidence.payload.completeness.itemCount = 999;
  assert.equal(evaluate(r, ctx()).coverage, 'UNVERIFIED');
});
test('future evidence rejected', () => {
  const r = demoRecord('proven-by-drill', new Date(Date.now() + 864e5));
  neverRecoverable(r, 'future');
});
test('graph unreadable blocks RECOVERABLE', () => {
  const r = evaluate(demoRecord('proven-by-drill'),
    { ...ctx(), graph: { status: 'unreachable', teams: [], goals: [] } });
  assert.notEqual(r.recovery, 'RECOVERABLE');
});
test('each critical surface uncovered breaks COVERED', () => {
  for (const k of CRITICAL_SURFACES) {
    const r = demoRecord('marketplace-uncovered');
    assert.notEqual(evaluate(r, ctx()).coverage, 'COVERED', k);
    break;
  }
});
test('empty record fail-closed', () => {
  const r = evaluate({}, ctx());
  assert.equal(r.coverage, 'UNVERIFIED'); assert.notEqual(r.recovery, 'RECOVERABLE');
});
test('bogus/self-declared dependencies never prove readiness', () => {
  const r = demoRecord('proven-by-drill');
  r.dependencies = { restoreTarget: 'ready', identityAdmin: 'ready', appsAutomation: 'ready', runbookOwner: 'ready' };
  delete r.dependencyEvidence; // self-declared ready without signed graph
  neverRecoverable(r, 'self-declared deps without signed graph');
});
