// Verification checklist from the 22 Dec 2026 external review.
// Deterministic labelled-synthetic manifests: these tests prove the
// verifier detects each named mutation; they are not live Atlassian
// tenant evidence and never replace the 90.3/100 live diff.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { semanticRecoveryDiff, DIFF_COMPONENTS }
  from '../src/core/semantic-recovery-diff.js';

const LABEL = 'labelled-synthetic verification checklist 20261222';
const item = (id, fields = {}) => ({ id, fields });
const manifest = (overrides = {}, targetKind = 'isolated-empty') => ({
  label: LABEL, origin: 'synthetic-test', targetKind,
  components: Object.fromEntries(DIFF_COMPONENTS.map(name => [name, {
    present: true,
    items: overrides[name] ?? [item(`${name}-baseline`, { name })],
  }])),
});
const jira = [
  item('project:KAN', { kind: 'jira-project', name: 'Freshmandate' }),
  item('project:SRT2', { kind: 'jira-project', name: 'Seed Restore Test' }),
  item('issue:KAN-1', { kind: 'jira-issue', project: 'KAN', status: 'Done',
    created: '2026-12-01T00:00:00Z' }),
  item('issue:SRT2-1', { kind: 'jira-issue', project: 'SRT2',
    status: 'To Do', created: '2026-12-01T00:00:00Z' }),
];
const confluence = [
  item('space:FIN', { kind: 'confluence-space', name: 'Finance Ops' }),
  item('space:SRT2', { kind: 'confluence-space', name: 'Seed Restore Test' }),
  item('page:101', { kind: 'confluence-page', space: 'FIN', title: 'SOP' }),
  item('page:102', { kind: 'confluence-page', space: 'SRT2', title: 'Restore seed' }),
];
const baseline = () => manifest({
  data: structuredClone([...jira, ...confluence]),
  configuration: [item('field:Priority', { type: 'priority' })],
  permission: [item('grant:FIN:collaborator', { operation: 'read' })],
  workflow: [item('workflow:KAN', { statuses: 'To Do,In Progress,Done' })],
  user: [item('user:operator', { accountType: 'atlassian', active: true }),
    item('user:app-backupblindspot', { accountType: 'app', active: true })],
  dependency: [item('app:backupblindspot', { installed: true })],
});
const component = (diff, name) =>
  diff.components.find(c => c.component === name);
const clone = value => structuredClone(value);

test('checklist 1 backup Jira: projects and issues recorded with checksum', () => {
  const source = baseline();
  const snapshot = clone(source);
  const checksum = createHash('sha256')
    .update(JSON.stringify(jira)).digest('hex');
  assert.match(checksum, /^[a-f0-9]{64}$/);
  assert.equal(jira.filter(x => x.fields.kind === 'jira-project').length, 2);
  assert.equal(jira.filter(x => x.fields.kind === 'jira-issue').length, 2);
  assert.equal(component(semanticRecoveryDiff(source, snapshot), 'data').status,
    'IDENTICAL');
});

test('checklist 2 backup Confluence: spaces and pages recorded', () => {
  const source = baseline();
  assert.equal(confluence.filter(x =>
    x.fields.kind === 'confluence-space').length, 2);
  assert.equal(confluence.filter(x =>
    x.fields.kind === 'confluence-page').length, 2);
  assert.equal(component(semanticRecoveryDiff(source, clone(source)), 'data')
    .counts.identical, 8);
});

test('checklist 3 delete one issue: missing issue detected by id', () => {
  const restored = baseline();
  restored.components.data.items = restored.components.data.items
    .filter(x => x.id !== 'issue:KAN-1');
  const data = component(semanticRecoveryDiff(baseline(), restored), 'data');
  assert.equal(data.status, 'CHANGED');
  assert.deepEqual(data.missing, ['issue:KAN-1']);
});

test('checklist 4 delete one page: missing page detected by id', () => {
  const restored = baseline();
  restored.components.data.items = restored.components.data.items
    .filter(x => x.id !== 'page:101');
  const data = component(semanticRecoveryDiff(baseline(), restored), 'data');
  assert.deepEqual(data.missing, ['page:101']);
  assert.ok(data.credit < 1);
});

test('checklist 5 change permission: permission drift detected', () => {
  const restored = baseline();
  restored.components.permission.items[0].fields.operation = 'admin';
  const permission = component(
    semanticRecoveryDiff(baseline(), restored), 'permission');
  assert.equal(permission.status, 'CHANGED');
  assert.equal(permission.changed[0].id, 'grant:FIN:collaborator');
  assert.equal(permission.changed[0].diffs[0].field, 'operation');
});

test('checklist 6 change user: missing, extra and app-user mismatch detected', () => {
  const restored = baseline();
  restored.components.user.items = [
    item('user:operator', { accountType: 'atlassian', active: false }),
    item('user:app-target-only', { accountType: 'app', active: true }),
  ];
  const user = component(semanticRecoveryDiff(baseline(), restored), 'user');
  assert.equal(user.status, 'CHANGED');
  assert.deepEqual(user.missing, ['user:app-backupblindspot']);
  assert.deepEqual(user.extra, ['user:app-target-only']);
  assert.equal(user.changed[0].id, 'user:operator');
});

test('checklist 7 change workflow: workflow/configuration drift detected', () => {
  const restored = baseline();
  restored.components.workflow.items[0].fields.statuses = 'To Do,Done';
  restored.components.configuration.items[0].fields.type = 'select';
  const diff = semanticRecoveryDiff(baseline(), restored);
  assert.equal(component(diff, 'workflow').status, 'CHANGED');
  assert.equal(component(diff, 'configuration').status, 'CHANGED');
});

test('checklist 8 restore to empty target: empty is missing, restored is identical', () => {
  const empty = manifest(Object.fromEntries(
    DIFF_COMPONENTS.map(name => [name, []])));
  const beforeRestore = semanticRecoveryDiff(baseline(), empty);
  assert.equal(beforeRestore.score, 0);
  assert.ok(beforeRestore.components.every(c => c.status === 'MISSING'));
  const afterRestore = semanticRecoveryDiff(baseline(), baseline());
  assert.equal(afterRestore.score, 100);
  assert.equal(afterRestore.targetKind, 'isolated-empty');
  assert.match(afterRestore.note, /does not by itself prove a clean/);
});

test('checklist 9 compare source and target: every difference identified', () => {
  const restored = baseline();
  restored.components.data.items = restored.components.data.items
    .filter(x => x.id !== 'issue:SRT2-1')
    .map(x => x.id === 'page:101'
      ? { ...x, id: 'page:901', restoredFrom: 'page:101',
          fields: { ...x.fields, created: '2026-12-22T00:00:00Z' } }
      : x);
  restored.components.permission.items = [];
  restored.components.user.items.push(
    item('user:extra', { accountType: 'atlassian', active: true }));
  const diff = semanticRecoveryDiff(baseline(), restored);
  assert.deepEqual(component(diff, 'data').missing, ['issue:SRT2-1']);
  const page = component(diff, 'data').changed
    .find(x => x.id === 'page:101');
  assert.equal(page.restoredId, 'page:901');
  assert.ok(page.diffs.some(d => d.kind === 'identity-remapped'));
  assert.equal(component(diff, 'permission').status, 'MISSING');
  assert.deepEqual(component(diff, 'user').extra, ['user:extra']);
  assert.ok(diff.score < 100);
});

test('checklist 10 repeat restore verification: deterministic and reproducible', () => {
  const restored = baseline();
  restored.components.data.items[2].fields.created =
    '2026-12-22T00:00:00Z';
  const first = semanticRecoveryDiff(baseline(), restored);
  const second = semanticRecoveryDiff(baseline(), clone(restored));
  assert.deepEqual(second, first);
  const created = component(first, 'data').changed[0].diffs
    .find(d => d.field === 'created');
  assert.equal(created.kind, 'created-reset');
});
