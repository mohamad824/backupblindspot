import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate } from '../src/core/engine.js';
import { demoRecord, DEMO_INVENTORY, DEMO_GRAPH, DEMO_SCENARIOS } from '../src/core/demo.js';
test('all demo scenarios evaluate with rules', () => {
  for (const s of DEMO_SCENARIOS) {
    const r = evaluate(demoRecord(s), { checkedAt: new Date().toISOString(),
      inventory: DEMO_INVENTORY, graph: DEMO_GRAPH, source: 'demo-scenario', scenario: s });
    assert.ok(r.total >= 18, s); assert.ok(r.coverage && r.recovery, s);
  }
});
test('unknown scenario falls back to covered-not-proven, never RECOVERABLE', () => {
  const r = evaluate(demoRecord('bogus'), { checkedAt: new Date().toISOString(),
    inventory: DEMO_INVENTORY, graph: DEMO_GRAPH });
  assert.notEqual(r.recovery, 'RECOVERABLE');
});
