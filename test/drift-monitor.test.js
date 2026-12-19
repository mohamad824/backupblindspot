import { test } from 'node:test';
import assert from 'node:assert/strict';
import { detectDrift, alertDedupeKey, alertEventDedupeKey, evidenceExpiryForecast } from '../src/core/drift-monitor.js';

const now = Date.parse('2026-12-19T00:00:00.000Z');
const prev = { coverage: 'COVERED', recovery: 'RECOVERABLE', failedRules: [], fingerprint: 'fp1' };

test('drift: downgrade alerts with new failures and scope drift named', () => {
  const r = { coverage: 'COVERED', recovery: 'PARTIAL', failedRules: ['drill_fresh'], fingerprint: 'fp2' };
  const d = detectDrift(prev, r, {}, now);
  assert.equal(d.transition, 'downgrade');
  assert.equal(d.alert, true);
  assert.deepEqual(d.newFailures, ['drill_fresh']);
  assert.equal(d.scopeDrifted, true);
});

test('drift: unchanged and improvement do not alert; baseline does not alert', () => {
  assert.equal(detectDrift(prev, { ...prev }, {}, now).alert, false);
  const up = detectDrift({ coverage: 'PARTIAL', recovery: 'PARTIAL', failedRules: ['x'] },
    { coverage: 'COVERED', recovery: 'RECOVERABLE', failedRules: [] }, {}, now);
  assert.equal(up.transition, 'improvement');
  assert.equal(up.alert, false);
  assert.equal(detectDrift(null, { coverage: 'UNVERIFIED', recovery: 'UNVERIFIED' }, {}, now).alert, false);
});

test('drift: evidence expiry forecast flags expired and expiring-soon', () => {
  const record = { coverageEvidence: { expiresAt: '2026-12-18T00:00:00.000Z',
      payload: { backup: { expiresAt: '2026-12-25T00:00:00.000Z' } } },
    drillEvidence: { expiresAt: '2027-01-01T00:00:00.000Z',
      payload: { items: [{ completedAt: '2026-09-25T00:00:00.000Z' }] } } };
  const f = evidenceExpiryForecast(record, now);
  assert.equal(f.find(x => x.kind === 'coverage-evidence').expired, true);
  const d = detectDrift(prev, { ...prev }, record, now);
  assert.ok(d.expired.length >= 1);
  assert.ok(d.reasons.some(r => r.includes('expired')));
});

test('drift adversarial: dedupe key stable for same downgrade, differs for another', () => {
  const r = { coverage: 'COVERED', recovery: 'PARTIAL', failedRules: ['drill_fresh'], fingerprint: 'fp1' };
  const d1 = detectDrift(prev, r, {}, now);
  const d2 = detectDrift(prev, r, {}, now + 864e5);
  assert.equal(alertDedupeKey('BB-1', d1), alertDedupeKey('BB-1', d2));
  const d3 = detectDrift(prev, { ...r, recovery: 'BLOCKED', failedRules: ['dependency_restore_target'] }, {}, now);
  assert.notEqual(alertDedupeKey('BB-1', d1), alertDedupeKey('BB-1', d3));
  assert.notEqual(alertDedupeKey('BB-1', d1), alertDedupeKey('BB-2', d1));
});

test('drift adversarial: successive scope drifts have distinct dedupe identities', () => {
  const base = { coverage: 'COVERED', recovery: 'RECOVERABLE', failedRules: [] };
  const d1 = detectDrift({ ...base, fingerprint: 'fp1' }, { ...base, fingerprint: 'fp2' }, {}, now);
  const d2 = detectDrift({ ...base, fingerprint: 'fp2' }, { ...base, fingerprint: 'fp3' }, {}, now);
  const e1 = d1.alertEvents.find(e => e.kind === 'scope-drift');
  const e2 = d2.alertEvents.find(e => e.kind === 'scope-drift');
  assert.deepEqual(e1.identity, { from: 'fp1', to: 'fp2' });
  assert.notEqual(alertEventDedupeKey('BB-1', e1), alertEventDedupeKey('BB-1', e2));
});
