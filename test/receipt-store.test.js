import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createReceiptAppender } from '../src/receipt-store.js';
import { buildReceipt, verifyChain, evaluate } from '../src/core/engine.js';
import { demoRecord, DEMO_INVENTORY, DEMO_GRAPH } from '../src/core/demo.js';
test('16 concurrent appends form one chain, no fork', async () => {
  const store = new Map();
  const kv = { get: async k => store.get(k), set: async (k, v) => store.set(k, v) };
  const app = createReceiptAppender();
  const rec = demoRecord('covered-not-proven');
  const ctx = { checkedAt: new Date().toISOString(), inventory: DEMO_INVENTORY, graph: DEMO_GRAPH };
  const result = evaluate(rec, ctx);
  await Promise.all(Array.from({ length: 16 }, () =>
    app.append(kv, rec.id, prev => ({ receipt: buildReceipt(rec, ctx, result, prev) }))));
  const chain = []; let h = store.get(`head:${rec.id}`);
  while (h) { const r = store.get(`receipt:${h}`); chain.unshift(r); h = r.prevHash; }
  assert.equal(chain.length, 16); assert.equal(verifyChain(chain).ok, true);
});
