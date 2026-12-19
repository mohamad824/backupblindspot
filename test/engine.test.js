import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, buildReceipt, verifyReceipt, verifyChain, CRITICAL_SURFACES } from '../src/core/engine.js';
import { demoRecord, DEMO_INVENTORY, DEMO_GRAPH } from '../src/core/demo.js';
const ctx = (over = {}) => ({ checkedAt: new Date().toISOString(), inventory: DEMO_INVENTORY, graph: DEMO_GRAPH, source: 'test', ...over });
const run = s => evaluate(demoRecord(s), ctx());

test('covered but no drill: COVERED, recovery not proven', () => {
  const r = run('covered-not-proven');
  assert.equal(r.coverage, 'COVERED'); assert.notEqual(r.recovery, 'RECOVERABLE');
  assert.match(r.overall, /NOT PROVEN/); assert.equal(r.proofLevel, 2);
});
test('proven by drill: both machines pass', () => {
  const r = run('proven-by-drill');
  assert.equal(r.coverage, 'COVERED'); assert.equal(r.recovery, 'RECOVERABLE');
  assert.equal(r.proofLevel, 5); assert.equal(r.passed, r.total);
});
test('marketplace uncovered: PARTIAL coverage', () => {
  const r = run('marketplace-uncovered');
  assert.equal(r.coverage, 'PARTIAL');
  assert.ok(r.blindspots.some(b => b.surface === 'marketplaceAppData'));
});
test('dependency blocked: BLOCKED recovery despite coverage', () => {
  const r = run('dependency-blocked');
  assert.equal(r.coverage, 'COVERED'); assert.equal(r.recovery, 'BLOCKED');
});
test('stale drill, scope drift, unvalidated restore never RECOVERABLE', () => {
  assert.equal(run('stale-drill').recovery, 'STALE-DRILL');
  assert.notEqual(run('scope-drift').recovery, 'RECOVERABLE');
  assert.notEqual(run('unvalidated-restore').recovery, 'RECOVERABLE');
});
test('forged/metadata-only evidence UNVERIFIED', () => {
  assert.equal(run('forged-evidence').coverage, 'UNVERIFIED');
  assert.equal(run('metadata-only').coverage, 'UNVERIFIED');
});
test('incomplete/expired backup not COVERED', () => {
  assert.notEqual(run('incomplete-backup').coverage, 'COVERED');
  assert.notEqual(run('expired-backup').coverage, 'COVERED');
});
test('missing check time fail-closed', () => {
  const r = evaluate(demoRecord('proven-by-drill'), ctx({ checkedAt: null }));
  assert.equal(r.coverage, 'UNVERIFIED'); assert.equal(r.recovery, 'UNVERIFIED');
});
test('unreadable inventory fail-closed', () => {
  const r = evaluate(demoRecord('proven-by-drill'),
    ctx({ inventory: { status: 'unavailable', projects: [], spaces: [], note: 'HTTP 403' } }));
  assert.equal(r.coverage, 'UNVERIFIED'); assert.notEqual(r.recovery, 'RECOVERABLE');
});
test('critical surface scoped out cannot COVER', () => {
  const rec = demoRecord('proven-by-drill');
  rec.surfaces = rec.surfaces.filter(s => s.key !== 'marketplaceAppData');
  assert.equal(evaluate(rec, ctx()).coverage, 'UNVERIFIED');
});
test('receipt chain verifies and tamper breaks', () => {
  const rec = demoRecord('proven-by-drill'); const c = ctx();
  const r1 = buildReceipt(rec, c, evaluate(rec, c), null);
  const r2 = buildReceipt(rec, c, evaluate(rec, c), r1.hash);
  assert.ok(verifyReceipt(r1)); assert.equal(verifyChain([r1, r2]).ok, true);
  assert.equal(verifyChain([{ ...r1, passed: 0 }, r2]).ok, false);
});
test('five answers present', () => {
  const r = run('marketplace-uncovered');
  assert.ok(r.answers.leftBehind.includes('marketplaceAppData'));
  assert.equal(CRITICAL_SURFACES.length, 8);
});
