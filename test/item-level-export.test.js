import { test } from 'node:test';
import assert from 'node:assert/strict';
import { semanticRecoveryDiff } from '../src/core/semantic-recovery-diff.js';
import { residualGaps } from '../src/gap-analysis.js';
import { buildVerificationReport, formatVerificationReportText,
  itemName } from '../src/item-level-export.js';

// Labelled synthetic manifests shaped like the live 90.3 diff: every
// component present, permission scheme + space-row residuals, user
// hashes, and >50 changed data items to prove full lists are uncapped.
const items = (list) => ({ present: true, items: list });
const source = { label: 'source', components: {
  data: items([
    ...Array.from({ length: 60 }, (_, i) =>
      ({ id: `page:${1000 + i}`, fields: { title: `P${i}` } })),
    { id: 'issue:KAN-1', fields: { summary: 'kept' } },
    { id: 'issue:KAN-9', fields: { summary: 'gone' } },
  ]),
  configuration: items([{ id: 'field:Priority',
    fields: { name: 'Priority' } }]),
  permission: items([
    { id: 'permission-scheme:KAN Simplified Permission Scheme',
      fields: { kind: 'permission-scheme', grants: ['BROWSE'] } },
    { id: 'space-permission:FIN:read:space:user:abc123',
      fields: { kind: 'space-permission', operation: 'read' } },
    { id: 'space-permission:FIN:edit:space:user:def456',
      fields: { kind: 'space-permission', operation: 'edit' } },
  ]),
  workflow: items([{ id: 'workflow:KAN', fields: { statuses: ['To Do'] } }]),
  user: items([
    { id: 'user:humanHash', fields: { accountType: 'atlassian', active: true } },
    { id: 'user:appHash', fields: { accountType: 'app', active: true } },
    { id: 'user:missingHash', fields: { accountType: 'app', active: true } },
    { id: 'group:jira-users-{site}', fields: { kind: 'group' } },
  ]),
  dependency: items([{ id: 'app:backupblindspot',
    fields: { name: 'BackupBlindspot', status: 'installed' } }]),
} };
const restored = { label: 'restored', components: {
  data: items([
    ...Array.from({ length: 60 }, (_, i) =>
      ({ id: `page:${2000 + i}`, restoredFrom: `page:${1000 + i}`,
        fields: { title: `P${i}` } })),
    { id: 'issue:KAN-1', fields: { summary: 'kept' } },
    { id: 'issue:KAN-10', fields: { summary: 'invented' } },
  ]),
  configuration: items([{ id: 'field:Priority',
    fields: { name: 'Priority' } },
    { id: 'field:Extra', fields: { name: 'Extra' } }]),
  permission: items([
    { id: 'permission-scheme:KAN Simplified Permission Scheme',
      fields: { kind: 'permission-scheme', grants: ['BROWSE', 'EDIT'] } },
    { id: 'space-permission:FIN:read:space:user:abc123',
      fields: { kind: 'space-permission', operation: 'read' } },
    { id: 'space-permission:FIN:comment:space:user:def456',
      fields: { kind: 'space-permission', operation: 'comment' } },
  ]),
  workflow: items([{ id: 'workflow:KAN',
    fields: { statuses: ['To Do', 'Done'] } }]),
  user: items([
    { id: 'user:humanHash', fields: { accountType: 'atlassian', active: true } },
    { id: 'user:appHash', fields: { accountType: 'app', active: false } },
    { id: 'user:extraHash', fields: { accountType: 'app', active: true } },
    { id: 'group:jira-users-{site}', fields: { kind: 'group' } },
  ]),
  dependency: items([{ id: 'app:backupblindspot',
    fields: { name: 'BackupBlindspot', status: 'installed' } },
    { id: 'app:extra', fields: { name: 'Extra', status: 'installed' } }]),
} };
const registry = { count: 3, byType: { atlassian: 1, app: 2 }, users: [
  { userHash: 'humanHash', displayName: 'Test Operator',
    accountType: 'atlassian', active: true, emailVisible: true },
  { userHash: 'appHash', displayName: 'Some App',
    accountType: 'app', active: false, emailVisible: false },
  { userHash: 'extraHash', displayName: 'Extra App',
    accountType: 'app', active: true, emailVisible: false },
] };

test('full item lists are uncapped; default diff caps at 50, score same', () => {
  const capped = semanticRecoveryDiff(source, restored);
  const full = semanticRecoveryDiff(source, restored,
    { fullItemLists: true });
  const dataCapped = capped.components.find(c => c.component === 'data');
  const dataFull = full.components.find(c => c.component === 'data');
  assert.equal(dataCapped.counts.changed, 60);
  assert.equal(dataCapped.changed.length, 50);
  assert.equal(dataFull.changed.length, 60);
  assert.equal(full.score, capped.score);
  assert.equal(full.verdictTier, capped.verdictTier);
});

test('residuals cover all six components with complete item entries', () => {
  const diff = semanticRecoveryDiff(source, restored,
    { fullItemLists: true });
  const r = residualGaps(diff);
  assert.deepEqual(Object.keys(r).sort(), ['configuration', 'data',
    'dependency', 'permission', 'user', 'workflow']);
  for (const name of Object.keys(r))
    assert.equal(r[name].itemListsComplete, true, name);
  assert.equal(r.data.items.changed.length, 60);
  assert.deepEqual(r.data.items.missing, ['issue:KAN-9']);
  assert.deepEqual(r.data.items.extra, ['issue:KAN-10']);
  assert.deepEqual(r.configuration.items.extra, ['field:Extra']);
  assert.deepEqual(r.dependency.items.extra, ['app:extra']);
  assert.equal(r.workflow.items.changed[0].id, 'workflow:KAN');
  // Capped diff is flagged incomplete, never silently exhaustive.
  const capped = residualGaps(semanticRecoveryDiff(source, restored));
  assert.equal(capped.data.listsCapped, true);
  assert.equal(capped.data.itemListsComplete, false);
});

test('verification report names every item, permission residuals structured', () => {
  const diff = semanticRecoveryDiff(source, restored,
    { fullItemLists: true });
  const report = buildVerificationReport({ diff,
    exportedAt: '2026-12-22T00:00:00.000Z',
    certificateHash: 'abc123', userRegistry: registry });
  assert.equal(report.itemListsComplete, true);
  assert.equal(report.score, diff.score);
  const perm = report.components.find(c => c.component === 'permission');
  assert.equal(perm.changed[0].kind, 'permission-scheme');
  assert.equal(perm.changed[0].name,
    'KAN Simplified Permission Scheme');
  assert.ok(perm.changed[0].diffs.some(d => d.field === 'grants'));
  assert.equal(perm.missing[0].kind, 'space-permission');
  assert.equal(perm.missing[0].spaceKey, 'FIN');
  assert.equal(perm.missing[0].operation, 'edit');
  assert.equal(perm.extra[0].operation, 'comment');
  for (const c of report.components) {
    assert.equal(c.changed.length, c.counts.changed, c.component);
    assert.equal(c.missing.length, c.counts.missing, c.component);
    assert.equal(c.extra.length, c.counts.extra, c.component);
  }
  const text = formatVerificationReportText(report);
  assert.match(text, /Exported: 2026-12-22T00:00:00\.000Z/);
  assert.match(text, /MISSING issue:KAN-9/);
  assert.match(text, /EXTRA field:Extra/);
  assert.match(text, /permission-scheme:KAN Simplified Permission Scheme/);
  assert.match(text, /Item lists complete: true/);
});

test('user registry merged; app users hash-only, no email exported', () => {
  const diff = semanticRecoveryDiff(source, restored,
    { fullItemLists: true });
  const report = buildVerificationReport({ diff,
    exportedAt: '2026-12-22T00:00:00.000Z', userRegistry: registry });
  const ur = report.userRegistry;
  assert.equal(ur.registryCount, 3);
  const changedApp = ur.changed.find(u => u.id === 'user:appHash');
  assert.equal(changedApp.displayName, null);
  assert.match(changedApp.displayNameRedacted, /hash only/);
  const extraApp = ur.extra.find(u => u.id === 'user:extraHash');
  assert.equal(extraApp.displayName, null);
  const missing = ur.missing.find(u => u.id === 'user:missingHash');
  assert.equal(missing.registry, 'not-in-this-site-registry');
  const text = formatVerificationReportText(report);
  assert.ok(!text.includes('Some App'));
  assert.ok(!text.includes('Extra App'));
  assert.ok(!/@/.test(text.split('user registry')[1] || ''));
});

test('capped diff report warns not exhaustive; bad timestamp refused', () => {
  const capped = semanticRecoveryDiff(source, restored);
  const report = buildVerificationReport({ diff: capped,
    exportedAt: '2026-12-22T00:00:00.000Z' });
  assert.equal(report.itemListsComplete, false);
  assert.match(report.note, /NOT exhaustive/);
  assert.throws(() => buildVerificationReport({ diff: capped,
    exportedAt: 'not-a-date' }), /exportedAt/);
  assert.equal(itemName('data', 'issue:KAN-9').name, 'KAN-9');
});
