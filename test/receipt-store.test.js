import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createReceiptAppender, loadReceiptChain, auditReceipts } from '../src/receipt-store.js';
import { buildReceipt, verifyChain, evaluate } from '../src/core/engine.js';
import { demoRecord, DEMO_INVENTORY, DEMO_GRAPH } from '../src/core/demo.js';
function atomicKv() {
  const store = new Map();
  const jitter = () => new Promise(r => setTimeout(r, Math.random() * 3));
  return { store,
    get: async k => { await jitter(); return store.get(k); },
    set: async (k, v, opts) => { await jitter();
      if (opts?.keyPolicy === 'FAIL_IF_EXISTS' && store.has(k)) throw new Error('key exists');
      store.set(k, v); } };
}
const rec = demoRecord('covered-not-proven');
const baseCtx = { checkedAt: new Date().toISOString(), inventory: DEMO_INVENTORY,
  graph: DEMO_GRAPH, tenantId: 'demo-site' };
const result = evaluate(rec, baseCtx);
let seq = 0;
const build = prev => ({ receipt: buildReceipt(rec, { ...baseCtx, receiptId: `r-${seq += 1}` }, result, prev) });
test('16 concurrent appends, one instance, one chain no fork', async () => {
  const kv = atomicKv(); const app = createReceiptAppender();
  await Promise.all(Array.from({ length: 16 }, () => app.append(kv, rec.id, build)));
  const chain = await loadReceiptChain(kv, rec.id);
  assert.equal(chain.length, 16); assert.equal(verifyChain(chain).ok, true);
});
test('distributed: 8 independent instances x 4 appends, single chain, no fork/orphan', async () => {
  const kv = atomicKv();
  const apps = Array.from({ length: 8 }, () => createReceiptAppender());
  const receipts = await Promise.all(apps.flatMap(app =>
    Array.from({ length: 4 }, () => app.append(kv, rec.id, build))));
  assert.equal(new Set(receipts.map(r => r.hash)).size, 32);
  const chain = await loadReceiptChain(kv, rec.id);
  assert.equal(chain.length, 32); assert.equal(verifyChain(chain).ok, true);
  const stored = [...kv.store.entries()].filter(([k]) => k.startsWith('receipt:')).map(([, v]) => v);
  const claims = [...kv.store.entries()].filter(([k]) => k.startsWith('child:')).map(([, v]) => v);
  assert.equal(stored.length, 32);
  assert.deepEqual(auditReceipts(stored, claims),
    { ok: true, forks: [], orphans: [], missingBodies: [] });
});
test('fork and orphan detection', async () => {
  const kv = atomicKv(); const app = createReceiptAppender();
  const r1 = await app.append(kv, rec.id, build);
  const orphan = buildReceipt(rec, { ...baseCtx, receiptId: 'orphan' }, result, r1.hash);
  kv.store.set(`receipt:${orphan.hash}`, orphan);
  const stored = [...kv.store.entries()].filter(([k]) => k.startsWith('receipt:')).map(([, v]) => v);
  const claims = [...kv.store.entries()].filter(([k]) => k.startsWith('child:')).map(([, v]) => v);
  const audit = auditReceipts(stored, claims);
  assert.equal(audit.ok, false); assert.ok(audit.orphans.includes(orphan.hash));
  const forkAudit = auditReceipts([r1, orphan,
    buildReceipt(rec, { ...baseCtx, receiptId: 'fork' }, result, r1.hash)], claims);
  assert.equal(forkAudit.forks.length, 1);
  const chain = await loadReceiptChain(kv, rec.id);
  assert.deepEqual(chain.map(r => r.hash), [r1.hash]);
});
test('legacy head chain migrates and extends without fork', async () => {
  const kv = atomicKv();
  const legacy1 = buildReceipt(rec, { ...baseCtx, receiptId: 'legacy-1' }, result, null);
  const legacy2 = buildReceipt(rec, { ...baseCtx, receiptId: 'legacy-2' }, result, legacy1.hash);
  kv.store.set(`receipt:${legacy1.hash}`, legacy1);
  kv.store.set(`receipt:${legacy2.hash}`, legacy2);
  kv.store.set(`head:${rec.id}`, legacy2.hash);
  const apps = [createReceiptAppender(), createReceiptAppender()];
  await Promise.all(apps.map(app => app.append(kv, rec.id, build)));
  const chain = await loadReceiptChain(kv, rec.id);
  assert.equal(chain.length, 4); assert.equal(chain[0].hash, legacy1.hash);
  assert.equal(verifyChain(chain).ok, true);
});
test('claimed receipt with missing body breaks loudly', async () => {
  const kv = atomicKv();
  kv.store.set(`child:${rec.id}:GENESIS`, { hash: 'deadbeef', prevHash: null, recordId: rec.id });
  await assert.rejects(loadReceiptChain(kv, rec.id), /body missing/);
});
