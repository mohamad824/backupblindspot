// Live semantic capture via Forge asApp transport (src/semantic-capture.js
// shared core + src/index.js semanticCapture/semanticCaptureDiff wiring).
// HONEST SCOPE: mock asApp transport only — no live site was captured by
// these tests. Live capture happens when the deployed app is invoked in a
// source and a target installation; until that is observed, live Forge
// capture is implemented + mock-proven, not live-proven.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  captureManifestWithTransport, diffSemanticManifests, summarizeManifest,
  validateManifestInput, CaptureError,
} from '../src/semantic-capture.js';

const NOW = '2026-12-21T01:00:00.000Z';
const LATER = '2026-12-21T02:00:00.000Z';

// Mock asApp transport: getJira/getConfluence(path) -> JSON, throwing a
// CaptureError naming HTTP status like src/index.js forgeGet does when a
// scope is not held (failPaths) — the scope-denied path is the point.
function mockTransport({ failPaths = [], pageId = '99', appRoleGroups = null,
    groupNames = null, schemeGroup = 'jira-users', pages = null } = {}) {
  const routes = [
    ['/rest/api/3/project/search', () => ({ total: 1, values: [
      { key: 'KAN', name: 'Kanban Secret', projectTypeKey: 'software',
        style: 'classic', lead: { accountId: 'user-1' } }] })],
    ['/wiki/api/v2/spaces/1/permissions', () => ({ results: [
      { principal: { type: 'group', id: 'jira-users' },
        operation: { key: 'read', targetType: 'space' } }], _links: {} })],
    ['/wiki/api/v2/spaces', () => ({ results: [
      { id: '1', key: 'DOC', name: 'Docs Secret', type: 'global',
        status: 'current' }], _links: {} })],
    ['/wiki/api/v2/pages', () => ({ results: pages || [
      { id: pageId, title: 'Home Secret', spaceId: '1', status: 'current',
        version: { number: 3 } }], _links: {} })],
    ['/rest/api/3/search/jql', () => ({ total: 1, issues: [
      { key: 'KAN-1', fields: { summary: 'Secret summary',
        status: { name: 'Done' }, priority: { name: 'Low' },
        resolution: { name: 'Done' }, project: { key: 'KAN' },
        created: '2026-12-01T00:00:00.000+0000',
        assignee: { accountId: 'user-1' }, reporter: { accountId: 'user-1' },
        attachment: [] } }] })],
    ['/rest/api/3/priority', () => [{ name: 'Low', isDefault: false }]],
    ['/rest/api/3/resolution', () => [{ name: 'Done' }]],
    ['/rest/api/3/issuetype', () => [{ name: 'Task', subtask: false,
      hierarchyLevel: 0 }]],
    ['/rest/api/3/field', () => [{ name: 'Summary', custom: false,
      schema: { type: 'string' } }]],
    ['/rest/api/3/project/KAN/permissionscheme', () => ({ id: 10,
      name: 'Default' })],
    ['/rest/api/3/permissionscheme/10', () => ({ permissions: [
      { permission: 'BROWSE_PROJECTS',
        holder: { type: 'group', parameter: schemeGroup } }] })],
    ['/rest/api/3/permissionscheme', () => ({ permissionSchemes: [
      { id: 10, name: 'Default' }] })],
    ['/rest/api/3/role', () => [{ id: 10002, name: 'Administrators' }]],
    ['/rest/api/3/project/KAN/statuses', () => [
      { id: '10001', name: 'Task', subtask: false, statuses: [
        { id: '1', name: 'To Do', statusCategory: { key: 'new' } },
        { id: '6', name: 'Done', statusCategory: { key: 'done' } }] }]],
    ['/rest/api/3/status', () => [
      { id: '1', name: 'To Do', statusCategory: { key: 'new' } },
      { id: '6', name: 'Done', statusCategory: { key: 'done' } }]],
    ['/rest/api/3/users/search', () => [
      { accountId: 'user-1', accountType: 'atlassian', active: true,
        displayName: 'Operator Secret', emailAddress: 'op@example.com' }]],
    ['/rest/api/3/group/bulk', () => ({ total: (groupNames || ['jira-users']).length,
      values: (groupNames || ['jira-users']).map(name => ({ name })) })],
    ['/rest/api/3/webhook', () => ({ values: [] })],
    ['/rest/api/3/applicationrole', () => appRoleGroups
      ? [{ key: 'jira-software', name: 'Jira', groups: appRoleGroups }] : []],
  ];
  const get = async path => {
    const fail = failPaths.find(f => path.startsWith(f));
    if (fail)
      throw new CaptureError(`capture ${fail} HTTP 403 asApp (scope not ` +
        'held or app lacks access); refusing partial registry');
    const hit = routes.find(([prefix]) => path.startsWith(prefix));
    if (!hit) throw new CaptureError(`capture ${path} HTTP 404 asApp`);
    return hit[1]();
  };
  return { getJira: get, getConfluence: get };
}

const capture = (over = {}) => captureManifestWithTransport({
  ...mockTransport(over.transport),
  cloudId: 'cloud-source', role: 'source', capturedAt: NOW,
  liveCapture: true, origin: 'forge-asapp-capture',
  label: 'source manifest (Forge asApp, this installation)',
  pageCap: 50, pageSize: 100, itemCap: 5000, ...over.args,
});

test('forge capture: readable registries present, dependency UNVERIFIED by construction', async () => {
  const m = await capture();
  assert.equal(m.capture.liveCapture, true);
  assert.equal(m.origin, 'forge-asapp-capture');
  assert.equal(m.capture.cloudId, 'cloud-source');
  for (const c of ['data', 'configuration', 'permission', 'workflow', 'user'])
    assert.equal(m.components[c].present, true, c);
  assert.equal(m.components.dependency.present, false);
  assert.match(m.capture.componentStatus.dependency.failure,
    /no operator dependency inventory/);
  assert.equal(m.capture.complete, false);
  const text = JSON.stringify(m);
  for (const secret of ['Secret summary', 'Kanban Secret', 'Docs Secret',
      'Home Secret', 'Operator Secret', 'op@example.com', 'user-1'])
    assert.ok(!text.includes(secret), `leaked ${secret}`);
  const s = summarizeManifest(m);
  assert.match(s.manifestHash, /^[0-9a-f]{64}$/);
  assert.equal(s.components.find(c => c.component === 'data').count, 4);
});

test('forge capture: scope-denied components fail closed named, diff UNVERIFIED zero credit', async () => {
  const denied = { failPaths: ['/rest/api/3/users/search',
    '/rest/api/3/group/bulk', '/rest/api/3/project/KAN/statuses'] };
  const source = await capture({ transport: denied });
  assert.equal(source.components.user.present, false);
  assert.equal(source.components.workflow.present, false);
  assert.match(source.capture.componentStatus.workflow.failure,
    /project\/KAN\/statuses HTTP 403/);
  assert.match(source.capture.componentStatus.user.failure, /HTTP 403/);
  assert.equal(source.components.data.present, true);
  const target = await capture({ transport: denied,
    args: { cloudId: 'cloud-target', role: 'target', capturedAt: LATER,
      targetKind: 'atlassian-tenant' } });
  const { diff, sameTenant } = diffSemanticManifests(source, target);
  assert.equal(sameTenant, false);
  // data 30 + configuration 15 + permission 20 identical; user/workflow/
  // dependency UNVERIFIED zero credit. Never laundered to 100.
  assert.equal(diff.score, 65);
  assert.equal(diff.complete, false);
  assert.deepEqual(diff.unverifiedComponents.sort(),
    ['dependency', 'user', 'workflow']);
});


test('forge capture: status registry denied derives status set, workflow still present honestly scoped', async () => {
  const m = await capture({ transport: { failPaths: ['/rest/api/3/status'] } });
  assert.equal(m.components.workflow.present, true);
  assert.deepEqual(m.components.workflow.items.map(i => i.id),
    ['project-workflow:KAN:Task', 'status:Done', 'status:To Do']);
  assert.match(m.capture.componentStatus.workflow.scope,
    /could not be read \(capture \/rest\/api\/3\/status HTTP 403/);
  assert.match(m.capture.componentStatus.workflow.scope,
    /derived from project statuses only/);
  assert.match(m.capture.componentStatus.workflow.scope,
    /global workflow registry.*not captured/);
  assert.ok(m.capture.notCaptured
    .some(x => /global Jira workflow registry/.test(x)));
});

test('forge capture: asApp project statuses denied falls back to invoking user', async () => {
  const m = await capture({
    transport: { failPaths: ['/rest/api/3/project/KAN/statuses'] },
    args: { getJiraUser: mockTransport().getJira } });
  assert.equal(m.components.workflow.present, true);
  assert.deepEqual(m.components.workflow.items.map(i => i.id),
    ['project-workflow:KAN:Task', 'status:Done', 'status:To Do']);
});

test('forge capture: identity gate and item cap refuse/truncate never', async () => {
  await assert.rejects(capture({ args: { cloudId: null } }),
    /cloudId unavailable; refusing manifest/);
  const capped = await capture({ args: { itemCap: 2 } });
  assert.equal(capped.components.data.present, false);
  assert.match(capped.capture.componentStatus.data.failure,
    /exceeds capture item cap 2; refusing truncated registry/);
});

test('forge capture: operator dependency inventory completes, malformed rejected', async () => {
  const m = await capture({ args: { operatorDependencies: {
    complete: true, method: 'operator CMDB export (mock)',
    items: [{ id: 'app:example', fields: { kind: 'app' } }] } } });
  assert.equal(m.components.dependency.present, true);
  assert.equal(m.capture.complete, true);
  assert.match(m.capture.componentStatus.dependency.method,
    /operator-declared complete inventory/);
  await assert.rejects(capture({ args: { operatorDependencies: {
    complete: false, method: 'x', items: [] } } }), /complete: true/);
});

test('capture diff guards: identical/same-capture refused, same-tenant before/after labelled', async () => {
  const source = await capture();
  assert.throws(() => diffSemanticManifests(source, source),
    /manifests are identical/);
  const sameCapture = await capture({ args: { role: 'target' } });
  assert.throws(() => diffSemanticManifests(source, sameCapture),
    /same capture/);
  const after = await capture({ args: { role: 'target', capturedAt: LATER },
    transport: { pageId: '12345' } });
  const { diff, sameTenant } = diffSemanticManifests(source, after);
  assert.equal(sameTenant, true);
  const data = diff.components.find(c => c.component === 'data');
  assert.equal(data.status, 'CHANGED'); // page id remap is a finding
  assert.throws(
    () => diffSemanticManifests(source, after, { refuseSameTenant: true }),
    /share one cloudId/);
});

test('capture diff: untrusted manifest payload validated before diff', () => {
  assert.throws(() => validateManifestInput(null, 'source'),
    /components object/);
  assert.throws(() => validateManifestInput(
    { components: { data: { present: true, items: [{ fields: {} }] } } },
    'target'), /unkeyed item/);
  assert.throws(() => validateManifestInput(
    { components: { data: { present: 'yes', items: [] } } }, 'source'),
    /malformed/);
});

test('forge wiring: resolvers asApp, manifest scopes/modules unchanged (no major)', () => {
  const index = readFileSync(new URL('../src/index.js', import.meta.url), 'utf8');
  assert.match(index, /resolver\.define\('semanticCapture'/);
  assert.match(index, /resolver\.define\('semanticCaptureDiff'/);
  assert.match(index, /api\.asApp\(\)\.requestJira/);
  assert.match(index, /api\.asApp\(\)\.requestConfluence/);
  assert.match(index, /semantic-manifest:latest:/);
  const manifest = readFileSync(
    new URL('../manifest.yml', import.meta.url), 'utf8');
  const scopes = manifest.split('scopes:')[1].split('app:')[0]
    .match(/- [\w:.-]+/g).map(s => s.slice(2));
  assert.deepEqual(scopes, [
    'read:chat:rovo', 'read:jira-work', 'read:jira-user',
    'manage:jira-configuration', 'read:workflow:jira', 'read:status:jira', 'write:jira-work',
    'read:confluence-content.all', 'read:confluence-content.summary',
    'read:confluence-user', 'read:space:confluence',
    'read:space.permission:confluence',
    'write:space.permission:confluence',
    'read:page:confluence', 'search:confluence', 'storage:app',
    'read:graph:user:atlassian', 'read:graph:team:atlassian',
    'read:graph:issue:jira', 'read:graph:page:confluence',
    'read:graph:goal:atlassian',
  ]);
  const frontend = readFileSync(
    new URL('../src/frontend/index.jsx', import.meta.url), 'utf8');
  assert.match(frontend, /Live semantic capture/);
  assert.match(frontend, /semanticCaptureDiff/);
});

test('compact manifest + chunking roundtrip', async () => {
  const { compactManifest, expandCompactManifest, chunkString } = await import('../src/semantic-capture.js');
  const m={label:'s',components:{data:{present:true,items:[{id:'KAN-1',status:'Done'}]},configuration:{present:false,items:[]},permission:{present:false,items:[]},workflow:{present:false,items:[]},user:{present:false,items:[]},dependency:{present:false,items:[]}},capture:{cloudId:'a',role:'source',capturedAt:'t'}};
  const c=compactManifest(m); assert.equal(expandCompactManifest(c).components.data.items[0].id,'KAN-1');
  assert.equal(chunkString('abcdef',2).join(''),'abcdef');
});

test('dependency: default access group sitename suffix normalized, real differences kept', async () => {
  const { normalizeDefaultAccessGroup } = await import('../src/semantic-capture.js');
  assert.equal(normalizeDefaultAccessGroup('jira-users-freshmandate'),
    'jira-users-{site}');
  assert.equal(
    normalizeDefaultAccessGroup('jira-users-freshmandate-restore-20261221'),
    'jira-users-{site}');
  assert.equal(normalizeDefaultAccessGroup('confluence-users-acme'),
    'confluence-users-{site}');
  // Custom names and bare defaults are verbatim, never normalized away.
  assert.equal(normalizeDefaultAccessGroup('finance-approvers'),
    'finance-approvers');
  assert.equal(normalizeDefaultAccessGroup('jira-users'), 'jira-users');
  const inventory = { complete: true, method: 'test inventory', items: [
    { id: 'app:rewind', fields: { kind: 'marketplace-app', status: 'trial' } }] };
  const source = await capture({
    transport: { appRoleGroups: ['jira-users-freshmandate'] },
    args: { operatorDependencies: inventory } });
  const target = await capture({
    transport: { appRoleGroups: ['jira-users-freshmandate-restore-20261221'] },
    args: { cloudId: 'cloud-target', role: 'target', capturedAt: LATER,
      targetKind: 'atlassian-tenant', operatorDependencies: inventory } });
  const dep = diffSemanticManifests(source, target).diff.components
    .find(c => c.component === 'dependency');
  assert.equal(dep.status, 'IDENTICAL');
  assert.equal(dep.credit, 1);
  // A genuinely different group still scores CHANGED, not laundered.
  const drifted = await capture({
    transport: { appRoleGroups: ['jira-users-freshmandate-restore-20261221',
      'finance-approvers'] },
    args: { cloudId: 'cloud-target', role: 'target', capturedAt: LATER,
      targetKind: 'atlassian-tenant', operatorDependencies: inventory } });
  const dep2 = diffSemanticManifests(source, drifted).diff.components
    .find(c => c.component === 'dependency');
  assert.equal(dep2.status, 'CHANGED');
  assert.ok(dep2.credit < 1);
});

test('user+permission: default group sitename normalized, custom verbatim, real drift kept', async () => {
  const source = await capture({ transport: {
    groupNames: ['jira-users-freshmandate', 'confluence-users-freshmandate',
      'finance-approvers'],
    schemeGroup: 'jira-users-freshmandate' } });
  const target = await capture({ transport: {
    groupNames: ['jira-users-freshmandate-restore-20261221',
      'confluence-users-freshmandate-restore-20261221', 'finance-approvers'],
    schemeGroup: 'jira-users-freshmandate-restore-20261221' },
    args: { cloudId: 'cloud-target', role: 'target', capturedAt: LATER,
      targetKind: 'atlassian-tenant' } });
  // Normalized names in the manifest itself, custom name verbatim, and the
  // declared scopes document the normalization.
  assert.deepEqual(source.components.user.items
    .filter(i => i.id.startsWith('group:')).map(i => i.id),
    ['group:confluence-users-{site}', 'group:finance-approvers',
      'group:jira-users-{site}']);
  assert.match(source.capture.componentStatus.user.scope,
    /normalize only the sitename suffix/);
  assert.match(source.capture.componentStatus.permission.scope,
    /normalize only the sitename suffix/);
  const { diff } = diffSemanticManifests(source, target);
  for (const name of ['user', 'permission']) {
    const c = diff.components.find(x => x.component === name);
    assert.equal(c.status, 'IDENTICAL', name);
    assert.equal(c.credit, 1, name);
  }
  // A genuinely different custom group / scheme holder still scores
  // CHANGED in both components, never laundered by normalization.
  const drifted = await capture({ transport: {
    groupNames: ['jira-users-freshmandate-restore-20261221',
      'confluence-users-freshmandate-restore-20261221', 'legal-approvers'],
    schemeGroup: 'legal-approvers' },
    args: { cloudId: 'cloud-target', role: 'target', capturedAt: LATER,
      targetKind: 'atlassian-tenant' } });
  const diff2 = diffSemanticManifests(source, drifted).diff;
  for (const name of ['user', 'permission']) {
    const c = diff2.components.find(x => x.component === name);
    assert.equal(c.status, 'CHANGED', name);
    assert.ok(c.credit < 1, name);
  }
  // Exact live target case (21 Dec 2026, app 5.5.0): the restored tenant
  // holds BOTH its own default group and the source tenant's default
  // group carried over by the restore. Both are the same semantic
  // default access group, so they dedupe to one registry item and the
  // user component stays present instead of going UNVERIFIED.
  const restored = await capture({ transport: {
    groupNames: ['jira-users-freshmandate-restore-20261221',
      'jira-users-freshmandate',
      'confluence-users-freshmandate-restore-20261221',
      'confluence-users-freshmandate', 'finance-approvers'],
    schemeGroup: 'jira-users-freshmandate-restore-20261221' },
    args: { cloudId: 'cloud-target', role: 'target', capturedAt: LATER,
      targetKind: 'atlassian-tenant' } });
  assert.equal(restored.components.user.present, true);
  assert.equal(restored.capture.componentStatus.user.present, true);
  assert.deepEqual(restored.components.user.items
    .filter(i => i.id.startsWith('group:')).map(i => i.id),
    ['group:confluence-users-{site}', 'group:finance-approvers',
      'group:jira-users-{site}']);
  const restoredDiff = diffSemanticManifests(source, restored).diff;
  for (const name of ['user', 'permission']) {
    const c = restoredDiff.components.find(x => x.component === name);
    assert.equal(c.status, 'IDENTICAL', name);
    assert.equal(c.credit, 1, name);
  }
  // A custom group borrowing the literal normalized name is not a
  // genuine default group: colliding with it still fails the user
  // component closed instead of merging into one registry item.
  const colliding = await capture({ transport: {
    groupNames: ['jira-users-freshmandate', 'jira-users-{site}'] } });
  assert.equal(colliding.components.user.present, false);
  assert.match(colliding.capture.componentStatus.user.failure,
    /collide after default-group normalization/);
});

test('page identityMap: unique space+title pairs remapped page as CHANGED half credit', async () => {
  const source = await capture({ transport: { pageId: '851971' } });
  const target = await capture({ transport: { pageId: '5439504' },
    args: { cloudId: 'cloud-target', role: 'target', capturedAt: LATER,
      targetKind: 'atlassian-tenant' } });
  const { diff, pageIdentityMap } = diffSemanticManifests(source, target);
  assert.deepEqual(pageIdentityMap, { 'page:851971': 'page:5439504' });
  const data = diff.components.find(c => c.component === 'data');
  assert.equal(data.status, 'CHANGED'); // remap is a finding, not identity
  assert.deepEqual(data.counts,
    { identical: 3, changed: 1, missing: 0, extra: 0 });
  assert.equal(data.credit, 0.875); // (3 + 0.5) / 4: half credit, not full
  const changed = data.changed.find(c => c.id === 'page:851971');
  assert.ok(changed.diffs.some(d => d.kind === 'identity-remapped' &&
    d.before === 'page:851971' && d.after === 'page:5439504'));
  assert.ok(!data.identical.includes('page:851971'));
  // Compact cross-tenant path pairs identically via the page pairing key.
  const { compactManifest, expandCompactManifest } =
    await import('../src/semantic-capture.js');
  const compactDiff = diffSemanticManifests(
    expandCompactManifest(compactManifest(source)),
    expandCompactManifest(compactManifest(target)));
  assert.deepEqual(compactDiff.pageIdentityMap,
    { 'page:851971': 'page:5439504' });
  const cData = compactDiff.diff.components.find(c => c.component === 'data');
  assert.deepEqual(cData.counts,
    { identical: 3, changed: 1, missing: 0, extra: 0 });
  assert.equal(cData.credit, 0.875);
});

test('page identityMap: duplicate title in space fails closed, no pairing guessed', async () => {
  const dupPages = ids => ids.map(id => ({ id, title: 'Home Secret',
    spaceId: '1', status: 'current', version: { number: 3 } }));
  const source = await capture({ transport: { pages: dupPages(['11', '12']) } });
  const target = await capture({ transport: { pages: dupPages(['21', '22']) },
    args: { cloudId: 'cloud-target', role: 'target', capturedAt: LATER,
      targetKind: 'atlassian-tenant' } });
  const { diff, pageIdentityMap } = diffSemanticManifests(source, target);
  assert.deepEqual(pageIdentityMap, {});
  const data = diff.components.find(c => c.component === 'data');
  assert.deepEqual(data.counts,
    { identical: 3, changed: 0, missing: 2, extra: 2 });
  // Same title in a different space, or a changed title, never pairs.
  const { derivePageIdentityMap } = await import('../src/semantic-capture.js');
  const manifest = (id, spaceKey, titleHash) => ({ components: { data: {
    present: true, items: [{ id, fields: { kind: 'page', spaceKey,
      titleHash, status: 'current', versionNumber: 1 } }] } } });
  assert.deepEqual(derivePageIdentityMap(
    manifest('page:1', 'DOC', 'aaa'), manifest('page:2', 'OTHER', 'aaa')), {});
  assert.deepEqual(derivePageIdentityMap(
    manifest('page:1', 'DOC', 'aaa'), manifest('page:2', 'DOC', 'bbb')), {});
  assert.deepEqual(derivePageIdentityMap(
    manifest('page:1', 'DOC', null), manifest('page:2', 'DOC', null)), {});
  // An id present on both sides is a direct match/collision, not a remap.
  assert.deepEqual(derivePageIdentityMap(
    manifest('page:1', 'DOC', 'aaa'), manifest('page:1', 'DOC', 'aaa')), {});
});
