import { test } from 'node:test';
import assert from 'node:assert/strict';
import { principalOf, actionPrincipalOf, authorizeRecord, authorizeRegistration } from '../src/core/auth.js';
import { verifyChain, buildReceipt, evaluate } from '../src/core/engine.js';
import { createReceiptAppender, loadReceiptChain } from '../src/receipt-store.js';
import { demoRecord, DEMO_INVENTORY, DEMO_GRAPH } from '../src/core/demo.js';

test('rovo action principal: context.principal.accountId, resolver accountId, platform payload.context', () => {
  assert.equal(principalOf({ accountId: 'ui-user' }), 'ui-user');
  assert.equal(principalOf({ principal: { accountId: 'rovo-user' } }), 'rovo-user');
  assert.equal(actionPrincipalOf({ context: { accountId: 'platform-user' } }, {}), 'platform-user');
  // Model-supplied top-level identity is never trusted.
  assert.equal(actionPrincipalOf({ accountId: 'forged' }, {}), null);
  assert.equal(actionPrincipalOf({}, null), null);
});

test('tenantOf: resolver cloudId, payload.context, installation, installContext', async () => {
  const { tenantOf } = await import('../src/index.js');
  assert.equal(tenantOf({ cloudId: 'c1' }), 'c1');
  assert.equal(tenantOf({}, { context: { cloudId: 'c2' } }), 'c2');
  assert.equal(tenantOf({ installation: { contexts: [{ cloudId: 'c3' }] } }), 'c3');
  assert.equal(tenantOf({ installContext: 'ari:cloud:jira::site/c4' }), 'c4');
  assert.equal(tenantOf({}), null);
});

test('site-shared live record: same-tenant Rovo principal may inspect, other tenant/anon may not, overwrite stays owner-only', () => {
  const r = { id: 'BB-LIVE-CHECK', siteShared: true, siteId: 'tenant-1', ownerAccountId: 'ui-user' };
  assert.ok(authorizeRecord(r, 'rovo-principal', 'inspect', 'tenant-1').ok);
  assert.ok(!authorizeRecord(r, 'rovo-principal', 'inspect', 'tenant-2').ok);
  assert.ok(!authorizeRecord(r, null, 'inspect', 'tenant-1').ok);
  assert.ok(!authorizeRegistration(r, 'rovo-principal', r.id).ok);
  assert.ok(authorizeRegistration(r, 'ui-user', r.id).ok);
});

test('empty receipt chain is NOT verified', () => {
  assert.deepEqual(verifyChain([]), { ok: false, count: 0, head: null,
    error: 'empty chain: no receipts persisted yet' });
});

const rec = demoRecord('covered-not-proven');
const ctx = { checkedAt: new Date().toISOString(), inventory: DEMO_INVENTORY,
  graph: DEMO_GRAPH, tenantId: 'demo-site' };
const result = evaluate(rec, ctx);
const build = prev => ({ receipt: buildReceipt(rec, { ...ctx, receiptId: 'persist-1' }, result, prev) });

test('append read-back: silently dropped KVS write fails loudly, never false success', async () => {
  const kv = { get: async () => undefined, set: async () => {} };
  await assert.rejects(createReceiptAppender().append(kv, rec.id, build),
    /persistence read-back failed/);
});

test('append persists and loadReceiptChain reads it back (non-empty)', async () => {
  const store = new Map();
  const kv = { get: async k => store.get(k),
    set: async (k, v, opts) => {
      if (opts?.keyPolicy === 'FAIL_IF_EXISTS' && store.has(k)) throw new Error('exists');
      store.set(k, v);
    } };
  const receipt = await createReceiptAppender().append(kv, rec.id, build);
  const chain = await loadReceiptChain(kv, rec.id);
  assert.equal(chain.length, 1);
  assert.equal(chain[0].hash, receipt.hash);
  assert.equal(verifyChain(chain).ok, true);
});

test('orphan legacy head with no body recovers from genesis instead of empty chain', async () => {
  const store = new Map([[`head:${rec.id}`, 'missing-legacy-hash']]);
  const kv = { get: async k => store.get(k),
    set: async (k, v, opts) => {
      if (opts?.keyPolicy === 'FAIL_IF_EXISTS' && store.has(k)) throw new Error('exists');
      store.set(k, v);
    } };
  await createReceiptAppender().append(kv, rec.id, build);
  const chain = await loadReceiptChain(kv, rec.id);
  assert.equal(chain.length, 1);
  assert.equal(chain[0].prevHash, null);
  assert.equal(verifyChain(chain).ok, true);
});
