// Alert-delivery code-path proof with mock KVS + mock Jira, exercising the
// exact monitorRecords loop the scheduledTrigger runs (extracted to
// src/monitor-records.js, real detectDrift/alertDedupeKeys). HONEST SCOPE:
// this proves the code creates/dedupes/fails correctly against mocks. It
// does NOT prove live alert delivery — that still requires an observed
// alert issue (or scheduled log with alerts > 0) on a real site, which
// has not happened: the one observed scheduled run monitored 0 records.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createMonitorRecords } from '../src/monitor-records.js';
import { detectDrift, alertDedupeKeys } from '../src/core/drift-monitor.js';

const TENANT = 'cloud-1';
const prevReceipt = { coverage: 'COVERED', recovery: 'RECOVERABLE',
  failedRules: [], fingerprint: 'fp1' };
const downgraded = { coverage: 'COVERED', recovery: 'PARTIAL',
  overall: 'COVERED / PARTIAL', failedRules: ['drill_fresh'],
  fingerprint: 'fp1', receiptHash: 'receipt-abc' };

function harness({ records, result = downgraded, jira } = {}) {
  const store = new Map(Object.entries({
    'record-index': records.map(r => r.id),
    ...Object.fromEntries(records.map(r => [`record:${r.id}`, r])),
  }));
  const kvs = { get: async k => store.get(k) ?? null,
    set: async (k, v) => { store.set(k, v); } };
  const calls = { asApp: [], asUser: [], scheduledCtx: 0, liveCtx: 0 };
  const requester = who => ({ requestJira: async (path, opts) => {
    calls[who].push({ path, opts, body: JSON.parse(opts.body) });
    return jira ? jira(calls[who].length)
      : { ok: true, status: 201, json: async () => ({ key: 'KAN-99' }) };
  } });
  const monitorRecords = createMonitorRecords({
    kvs, route: (strings, ...vals) =>
      strings.reduce((a, s, i) => a + s + (vals[i] ?? ''), ''),
    api: { asApp: () => requester('asApp'), asUser: () => requester('asUser') },
    loadChain: async () => [prevReceipt],
    scheduledCtx: async () => { calls.scheduledCtx++; return { source: 'scheduled-drift-monitor' }; },
    liveCtx: async () => { calls.liveCtx++; throw new Error('liveCtx must not run scheduled'); },
    runCheck: async () => (typeof result === 'function' ? result() : result),
    authorizeRecord: () => ({ ok: true }),
    detectDrift, alertDedupeKeys, nowIso: () => '2026-12-21T00:00:00.000Z',
  });
  const run = () => monitorRecords({ principal: null, tenantId: TENANT,
    projectKey: null, scheduled: true });
  const dedupeKeys = () => [...store.keys()].filter(k => k.startsWith('drift-alert:'));
  return { store, calls, run, dedupeKeys };
}
const prod = (id, extra = {}) => ({ id, siteId: TENANT,
  environment: 'production', alertProjectKey: 'KAN', ...extra });

test('alert created: scheduled downgrade posts one Jira issue asApp, dedupe keys stored', async () => {
  const h = harness({ records: [prod('BB-1')] });
  const [m] = await h.run();
  assert.equal(m.alert.status, 'created');
  assert.equal(m.alert.issueKey, 'KAN-99');
  assert.deepEqual(m.alert.newEvents.sort(),
    ['new-critical-failure', 'verdict-downgrade']);
  assert.equal(h.calls.asApp.length, 1);
  assert.equal(h.calls.asUser.length, 0, 'scheduled must not act as user');
  assert.equal(h.calls.scheduledCtx, 1);
  const { path, opts, body } = h.calls.asApp[0];
  assert.equal(path, '/rest/api/3/issue');
  assert.equal(opts.method, 'POST');
  assert.equal(body.fields.project.key, 'KAN');
  assert.match(body.fields.summary, /drift alert \[critical\] BB-1/);
  assert.match(JSON.stringify(body.fields.description),
    /by scheduled monitor.*Receipt receipt-abc/);
  assert.equal(h.dedupeKeys().length, 2);
  for (const k of h.dedupeKeys())
    assert.equal(h.store.get(k).issueKey, 'KAN-99');
});

test('dedupe: identical rerun creates nothing; a new event kind alerts again alone', async () => {
  let result = downgraded;
  const h = harness({ records: [prod('BB-1')], result: () => result });
  await h.run();
  const [again] = await h.run();
  assert.equal(again.alert.status, 'deduplicated');
  assert.deepEqual(again.alert.newEvents, []);
  assert.equal(h.calls.asApp.length, 1, 'no second Jira issue');
  // Same downgrade + new scope drift: only the new kind is new.
  result = { ...downgraded, fingerprint: 'fp2' };
  const [third] = await h.run();
  assert.equal(third.alert.status, 'created');
  assert.deepEqual(third.alert.newEvents, ['scope-drift']);
  assert.equal(h.calls.asApp.length, 2);
  assert.match(h.calls.asApp[1].body.fields.summary, /: scope-drift \(/);
});

test('failure HTTP: alert not marked seen, next run retries and creates', async () => {
  const h = harness({ records: [prod('BB-1')],
    jira: n => n === 1
      ? { ok: false, status: 403, json: async () => ({}) }
      : { ok: true, status: 201, json: async () => ({ key: 'KAN-100' }) } });
  const [failed] = await h.run();
  assert.equal(failed.alert.status, 'failed HTTP 403');
  assert.equal(h.dedupeKeys().length, 0,
    'failed delivery must not write dedupe keys (would suppress retry)');
  const [retried] = await h.run();
  assert.equal(retried.alert.status, 'created');
  assert.equal(retried.alert.issueKey, 'KAN-100');
  assert.equal(h.calls.asApp.length, 2);
});

test('failure throw: reported per record, no dedupe keys, run does not abort', async () => {
  const h = harness({ records: [prod('BB-1')],
    jira: () => { throw new Error('network down'); } });
  const [m] = await h.run();
  assert.equal(m.alert.status, 'failed: network down');
  assert.equal(h.dedupeKeys().length, 0);
});

test('no alert project: pending recorded once, rerun deduplicated, zero Jira calls', async () => {
  const h = harness({ records: [prod('BB-1', { alertProjectKey: null })] });
  const [m] = await h.run();
  assert.equal(m.alert.status, 'pending-no-alert-project');
  assert.equal(h.calls.asApp.length + h.calls.asUser.length, 0);
  assert.equal(h.dedupeKeys().length, 2);
  for (const k of h.dedupeKeys()) assert.equal(h.store.get(k).pending, true);
  const [again] = await h.run();
  assert.equal(again.alert.status, 'deduplicated');
});

test('scheduled scope + isolation: demo/other-tenant skipped, one bad record, rest still alert; no drift = none', async () => {
  let checks = 0;
  const h = harness({
    records: [prod('BB-DEMO', { demo: true, environment: 'demo' }),
      prod('BB-OTHER', { siteId: 'cloud-2' }), prod('BB-BAD'), prod('BB-OK')],
    result: () => { checks++;
      if (checks === 1) throw new Error('KVS exploded');
      return downgraded; } });
  const out = await h.run();
  assert.deepEqual(out.map(m => m.recordId), ['BB-BAD', 'BB-OK']);
  assert.match(out[0].error, /KVS exploded/);
  assert.equal(out[1].alert.status, 'created');
  const calm = harness({ records: [prod('BB-1')],
    result: { ...prevReceipt, overall: 'COVERED / RECOVERABLE',
      receiptHash: 'receipt-calm' } });
  const [m] = await calm.run();
  assert.equal(m.alert.status, 'none');
  assert.equal(calm.calls.asApp.length, 0);
});
