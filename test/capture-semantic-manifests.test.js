import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  captureSemanticManifest, captureSemanticManifestPair,
  runCaptureSemanticManifestsCli, validateOperatorDependencies,
} from '../connector/capture-semantic-manifests.mjs';
import { semanticRecoveryDiff } from '../src/core/semantic-recovery-diff.js';

const NOW = '2026-12-21T00:00:00.000Z';

// Mock Atlassian site serving every registry the connector reads, with real
// pagination semantics (startAt/total, cursor, short-page). Numeric ids are
// per-site parameters so tests can prove semantic ids survive a tenant move
// while remapped page ids are still reported as changes.
function mockSite(over = {}) {
  const state = {
    cloudId: 'cloud-source', schemeId: 10001, roleId: 10002,
    pageId: '851971', failPaths: [], issueTotalOverride: null,
    issues: [{
      key: 'KAN-1',
      fields: { summary: 'Secret summary text', status: { name: 'Done' },
        priority: { name: 'Low' }, resolution: { name: 'Done' },
        project: { key: 'KAN' }, created: '2026-12-01T00:00:00.000+0000',
        assignee: { accountId: 'user-account-1' },
        reporter: { accountId: 'user-account-1' },
        attachment: [{ id: 55, filename: 'evidence.pdf', size: 123,
          mimeType: 'application/pdf' }] },
    }],
    users: [
      { accountId: 'user-account-1', accountType: 'atlassian', active: true,
        displayName: 'Operator Name', emailAddress: 'op@example.com' },
      { accountId: 'app-account-1', accountType: 'app', active: true,
        displayName: 'Some App' },
    ],
    priorities: [{ id: '4', name: 'Low', isDefault: false },
      { id: '3', name: 'Medium', isDefault: true }],
    grants: null, // default built from roleId below
    ...over,
  };
  const grants = state.grants || [
    { permission: 'BROWSE_PROJECTS', holder: { type: 'group', parameter: 'jira-users' } },
    { permission: 'ADMINISTER_PROJECTS',
      holder: { type: 'projectRole', parameter: state.roleId } },
    { permission: 'EDIT_ISSUES',
      holder: { type: 'user', accountId: 'user-account-1' } },
  ];
  const seen = [];
  const fetchFn = async (url, opts = {}) => {
    const u = new URL(url);
    seen.push({ path: u.pathname, auth: opts.headers?.Authorization || null });
    const json = body => ({ ok: true, status: 200, json: async () => body });
    if (state.failPaths.some(p => u.pathname.includes(p)))
      return { ok: false, status: 500, json: async () => ({}) };
    const startAt = Number(u.searchParams.get('startAt') || 0);
    const maxResults = Number(u.searchParams.get('maxResults') || 50);
    const limit = Number(u.searchParams.get('limit') || 50);
    const cursor = Number(u.searchParams.get('cursor') || 0);
    const pageOf = rows => rows.slice(startAt, startAt + maxResults);
    const cursorPage = rows => {
      const batch = rows.slice(cursor, cursor + limit);
      const next = cursor + batch.length;
      return { results: batch,
        _links: next < rows.length ? { next: `?cursor=${next}` } : {} };
    };
    const p = u.pathname;
    if (p === '/_edge/tenant_info') return json({ cloudId: state.cloudId });
    if (p === '/rest/api/3/myself') return json({ accountId: 'user-account-1' });
    if (p === '/rest/api/3/project/search')
      return json({ values: pageOf([{ id: '1', key: 'KAN', name: 'Kanban',
        projectTypeKey: 'software', style: 'classic',
        lead: { accountId: 'user-account-1' } }]), total: 1 });
    if (p === '/wiki/api/v2/spaces')
      return json(cursorPage([{ id: '10', key: 'ENG', name: 'Engineering',
        type: 'global', status: 'current' }]));
    if (p === '/rest/api/3/search')
      return json({ issues: pageOf(state.issues),
        total: state.issueTotalOverride ?? state.issues.length });
    if (p === '/wiki/api/v2/pages')
      return json(cursorPage([{ id: state.pageId, title: 'Secret page title',
        spaceId: '10', status: 'current', version: { number: 3 } }]));
    if (p === '/rest/api/3/priority') return json(state.priorities);
    if (p === '/rest/api/3/resolution')
      return json([{ id: '10000', name: 'Done' }, { id: '10001', name: 'Duplicate' }]);
    if (p === '/rest/api/3/issuetype')
      return json([{ id: '10001', name: 'Task', subtask: false, hierarchyLevel: 0 }]);
    if (p === '/rest/api/3/field')
      return json([{ id: 'summary', name: 'Summary', custom: false,
          schema: { type: 'string' } },
        { id: state.fieldId || 'customfield_10001', name: 'Risk Score',
          custom: true, schema: { type: 'number',
            custom: 'com.atlassian.jira.plugin.system.customfieldtypes:float' } }]);
    if (p === '/rest/api/3/permissionscheme')
      return json({ permissionSchemes: [{ id: state.schemeId, name: 'Default Scheme' }] });
    if (p === '/rest/api/3/role')
      return json([{ id: state.roleId, name: 'Administrators' }]);
    if (p === '/rest/api/3/project/KAN/permissionscheme')
      return json({ id: state.schemeId, name: 'Default Scheme' });
    if (p === `/rest/api/3/permissionscheme/${state.schemeId}`)
      return json({ id: state.schemeId, name: 'Default Scheme', permissions: grants });
    if (p === '/wiki/api/v2/spaces/10/permissions')
      return json(cursorPage([{ id: 'p1',
        principal: { type: 'user', id: 'user-account-1' },
        operation: { key: 'administer', targetType: 'space' } }]));
    if (p === '/rest/api/3/workflow/search')
      return json({ values: pageOf([{ id: { entityId: 'wf-1' },
        name: 'Software Workflow', isDefault: true,
        statuses: [{ name: 'To Do' }, { name: 'Done' }] }]), total: 1 });
    if (p === '/rest/api/3/status')
      return json([{ id: '1', name: 'To Do', statusCategory: { key: 'new' } },
        { id: '6', name: 'Done', statusCategory: { key: 'done' } }]);
    if (p === '/rest/api/3/users/search') return json(pageOf(state.users));
    if (p === '/rest/api/3/group/bulk')
      return json({ values: pageOf([{ groupId: 'g1', name: 'jira-users' }]), total: 1 });
    if (p === '/rest/api/3/webhook')
      return json({ values: [{ id: 1, name: 'audit-hook',
        url: 'https://hooks.example.com/secret-path',
        events: ['jira:issue_created'], enabled: true }] });
    if (p === '/rest/api/3/applicationrole')
      return json([{ key: 'jira-software', name: 'Jira Software',
        groups: ['jira-users'] }]);
    return { ok: false, status: 404, json: async () => ({}) };
  };
  return { fetchFn, seen };
}

const creds = { email: 'op@example.com', token: 'secret-token-value' };
const operatorDeps = { complete: true,
  method: 'operator CMDB export 2026-12-21 (mock)',
  items: [{ id: 'marketplace-app:example', fields: { kind: 'marketplace-app',
    name: 'Example App', status: 'installed' } }] };

async function pair(sourceOver = {}, targetOver = {}, pairOpts = {}) {
  const source = mockSite(sourceOver);
  const target = mockSite({ cloudId: 'cloud-target', schemeId: 20001,
    roleId: 20002, fieldId: 'customfield_20001', ...targetOver });
  const result = await captureSemanticManifestPair({
    source: { siteUrl: 'https://source.atlassian.net', ...creds,
      ...(pairOpts.sourceDeps ? { operatorDependencies: operatorDeps } : {}) },
    target: { siteUrl: 'https://target.atlassian.net', ...creds,
      targetKind: 'atlassian-tenant',
      ...(pairOpts.targetDeps ? { operatorDependencies: operatorDeps } : {}) },
    fetchFnForRole: role => (role === 'source' ? source.fetchFn : target.fetchFn),
    capturedAt: NOW,
  });
  return { ...result, source, target };
}

test('capture: identical semantics across tenants, dependency UNVERIFIED without operator inventory', async () => {
  const { sourceManifest, targetManifest, diff } = await pair();
  for (const name of ['data', 'configuration', 'permission', 'workflow', 'user']) {
    assert.equal(sourceManifest.components[name].present, true, name);
    assert.equal(targetManifest.components[name].present, true, name);
    assert.equal(diff.components.find(c => c.component === name).status,
      'IDENTICAL', name);
  }
  // Numeric scheme/role/field ids differ per tenant; semantic ids do not.
  assert.deepEqual(
    sourceManifest.components.permission.items.map(i => i.id),
    targetManifest.components.permission.items.map(i => i.id));
  assert.equal(sourceManifest.components.dependency.present, false);
  assert.match(sourceManifest.capture.componentStatus.dependency.failure,
    /Marketplace apps/);
  assert.ok(sourceManifest.capture.observedDependencies
    .some(i => i.id === 'webhook:audit-hook'));
  assert.equal(diff.score, 90);
  assert.equal(diff.complete, false);
  assert.deepEqual(diff.unverifiedComponents, ['dependency']);
  assert.equal(sourceManifest.capture.liveCapture, false);
  assert.equal(sourceManifest.capture.productionEvidence, false);
  assert.equal(sourceManifest.capture.restoreProven, false);
  assert.equal(targetManifest.targetKind, 'atlassian-tenant');
});

test('capture: operator dependency inventory on both sides can complete the diff', async () => {
  const { diff, sourceManifest } = await pair({}, {},
    { sourceDeps: true, targetDeps: true });
  assert.equal(sourceManifest.components.dependency.present, true);
  assert.match(sourceManifest.capture.componentStatus.dependency.method,
    /operator-declared/);
  assert.equal(diff.score, 100);
  assert.equal(diff.complete, true);
});

test('capture: restore mutations surface as semantic diffs, never identical', async () => {
  const mutatedIssues = [{
    key: 'KAN-1',
    fields: { summary: 'Secret summary text', status: { name: 'Done' },
      priority: { name: 'Low (migrated)' }, resolution: null,
      project: { key: 'KAN' }, created: '2026-12-20T00:00:00.000+0000',
      assignee: { accountId: 'user-account-1' },
      reporter: { accountId: 'user-account-1' }, attachment: [] },
  }];
  const { diff } = await pair({}, { pageId: '5439504', issues: mutatedIssues,
    priorities: [{ id: '4', name: 'Low (migrated)', isDefault: false },
      { id: '3', name: 'Medium', isDefault: true }] });
  const data = diff.components.find(c => c.component === 'data');
  assert.equal(data.status, 'CHANGED');
  const issue = data.changed.find(c => c.id === 'issue:KAN-1');
  const kinds = Object.fromEntries(issue.diffs.map(d => [d.field, d.kind]));
  assert.equal(kinds.priority, 'scheme-value-migrated');
  assert.equal(kinds.resolution, 'field-lost');
  assert.equal(kinds.created, 'created-reset');
  assert.ok(data.missing.includes('page:851971'));
  assert.ok(data.extra.includes('page:5439504'));
  assert.ok(data.missing.includes('attachment:55'));
  assert.equal(diff.components.find(c => c.component === 'configuration').status,
    'CHANGED');
  assert.ok(diff.score < 90);
  assert.match(diff.verdict, /RECOVERY NOT PROVEN/);
});

test('capture: component read failure is present:false with named cause, partial items discarded', async () => {
  const { targetManifest, diff } = await pair({}, { failPaths: ['workflow/search'] });
  assert.equal(targetManifest.components.workflow.present, false);
  assert.deepEqual(targetManifest.components.workflow.items, []);
  assert.match(targetManifest.capture.componentStatus.workflow.failure,
    /workflow\/search\?startAt=0&maxResults=100 HTTP 500/);
  assert.equal(targetManifest.capture.complete, false);
  assert.equal(diff.components.find(c => c.component === 'workflow').status,
    'UNVERIFIED');
  assert.equal(diff.components.find(c => c.component === 'data').status,
    'IDENTICAL');
});

test('capture: incomplete pagination and duplicate semantic ids fail closed per component', async () => {
  const lying = mockSite({ issueTotalOverride: 5 });
  const m1 = await captureSemanticManifest({
    siteUrl: 'https://source.atlassian.net', ...creds,
    fetchFn: lying.fetchFn, role: 'source', capturedAt: NOW });
  assert.equal(m1.components.data.present, false);
  assert.match(m1.capture.componentStatus.data.failure, /pagination ended/);

  const dup = mockSite({ priorities: [{ name: 'Low' }, { name: 'Low' }] });
  const m2 = await captureSemanticManifest({
    siteUrl: 'https://source.atlassian.net', ...creds,
    fetchFn: dup.fetchFn, role: 'source', capturedAt: NOW });
  assert.equal(m2.components.configuration.present, false);
  assert.match(m2.capture.componentStatus.configuration.failure,
    /duplicate semantic id priority:Low/);
});

test('capture: exhaustive pagination beyond one page for issues and users', async () => {
  const issues = Array.from({ length: 205 }, (_, i) => ({
    key: `KAN-${i + 1}`,
    fields: { summary: `s${i}`, status: { name: 'To Do' },
      priority: { name: 'Medium' }, resolution: null,
      project: { key: 'KAN' }, created: '2026-12-01T00:00:00.000+0000',
      assignee: null, reporter: null, attachment: [] },
  }));
  const users = Array.from({ length: 150 }, (_, i) => ({
    accountId: `account-${i}`, accountType: 'atlassian', active: true,
    displayName: `User ${i}` }));
  const { fetchFn } = mockSite({ issues, users });
  const m = await captureSemanticManifest({
    siteUrl: 'https://source.atlassian.net', ...creds, fetchFn,
    role: 'source', capturedAt: NOW });
  assert.equal(m.components.data.present, true);
  assert.equal(m.components.data.items
    .filter(i => i.id.startsWith('issue:')).length, 205);
  assert.equal(m.components.user.items
    .filter(i => i.id.startsWith('user:')).length, 150);
});

test('capture: identity and credential failures emit no manifest', async () => {
  const { fetchFn } = mockSite();
  await assert.rejects(captureSemanticManifest({
    siteUrl: 'https://source.atlassian.net', fetchFn }),
    /credentials required via env API token/);
  const badAuth = mockSite({ failPaths: ['/myself'] });
  await assert.rejects(captureSemanticManifest({
    siteUrl: 'https://source.atlassian.net', ...creds,
    fetchFn: badAuth.fetchFn }), /refusing partial registry|credential/);
  const noCloud = mockSite({ failPaths: ['tenant_info'] });
  await assert.rejects(captureSemanticManifest({
    siteUrl: 'https://source.atlassian.net', ...creds,
    fetchFn: noCloud.fetchFn }), /refusing partial registry|cloudId/);
});

test('capture: self-diff refused by URL and by cloudId', async () => {
  const { fetchFn } = mockSite();
  await assert.rejects(captureSemanticManifestPair({
    source: { siteUrl: 'https://same.atlassian.net', ...creds },
    target: { siteUrl: 'https://same.atlassian.net', ...creds },
    fetchFn }), /same site/);
  await assert.rejects(pair({}, { cloudId: 'cloud-source' }), /share one cloudId/);
});

test('capture: secrets and content never enter the manifest, hashes do', async () => {
  const { sourceManifest, targetManifest, diff, report } = await pair();
  const blob = JSON.stringify({ sourceManifest, targetManifest, diff, report });
  for (const secret of ['secret-token-value', 'op@example.com',
      'user-account-1', 'Secret summary text', 'Secret page title',
      'Operator Name', 'hooks.example.com', 'evidence.pdf'])
    assert.ok(!blob.includes(secret), `leaked: ${secret}`);
  const issue = sourceManifest.components.data.items
    .find(i => i.id === 'issue:KAN-1');
  assert.match(issue.fields.summaryHash, /^[0-9a-f]{64}$/);
  assert.match(sourceManifest.capture.operatorAccountHash, /^[0-9a-f]{64}$/);
});

test('capture: malformed operator dependency inventory is rejected, not repaired', () => {
  assert.throws(() => validateOperatorDependencies(
    { complete: false, method: 'x', items: [] }, 'source'), /complete: true/);
  assert.throws(() => validateOperatorDependencies(
    { complete: true, items: [] }, 'source'), /complete: true/);
  assert.throws(() => validateOperatorDependencies(
    { complete: true, method: 'x', items: [{ id: 'a' }] }, 'source'),
    /fields/);
  assert.equal(validateOperatorDependencies(null, 'source'), null);
});

test('capture: manifests feed the semantic diff CLI shape directly', async () => {
  const { sourceManifest, targetManifest } = await pair();
  const roundTripped = semanticRecoveryDiff(
    JSON.parse(JSON.stringify(sourceManifest)),
    JSON.parse(JSON.stringify(targetManifest)));
  assert.equal(roundTripped.score, 90);
  assert.equal(roundTripped.components.length, 6);
});

test('capture CLI: missing env token refuses before writing anything', async () => {
  const outDir = join(mkdtempSync(join(tmpdir(), 'bb-capture-')), 'out');
  await assert.rejects(runCaptureSemanticManifestsCli(
    ['--source-site', 'https://source.atlassian.net',
     '--target-site', 'https://target.atlassian.net',
     '--out-dir', outDir], {}),
    /credentials required via env API token/);
  assert.equal(existsSync(outDir), false);
});
