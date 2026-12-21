import { test } from 'node:test';
import assert from 'node:assert/strict';
import { exportRolePlan, applyRolePlan, validateRolePlan, hashRef }
  from '../src/permission-remediation.js';

const OPS = Array.from({ length: 26 }, (_, i) => ({
  key: `op${i}`, targetType: 'space' }));
const SPACES = ['FIN', 'SD', 'SRT2', 'SVS2', 'TEAM'];
const HOLDERS = [
  { principalType: 'USER', principalId: 'app-chat-notifications', roleId: 'admin' },
  { principalType: 'USER', principalId: 'app-ms-teams', roleId: 'admin' },
];
const HUMAN = { principalType: 'USER', principalId: 'human-1', roleId: 'admin' };

// In-memory tenant: spaces with assignments; permissions derived from
// assignments (26 ops per admin holder, 3 for the human).
function tenant({ holders = HOLDERS, human = true, postStatus = 200,
    postLands = true, duplicateOp = false } = {}) {
  const state = new Map(SPACES.map((key, i) => [key, {
    id: String(100 + i), key,
    assignments: [...holders, ...(human ? [HUMAN] : [])]
      .map(h => ({ ...h })),
  }]));
  const permsOf = space => space.assignments.flatMap(a =>
    (a.principalId === HUMAN.principalId ? OPS.slice(0, 3)
      : a.opsCount != null ? OPS.slice(0, a.opsCount)
      : duplicateOp ? [...OPS, OPS[0]] : OPS)
      // Real v2 shape: permissions principal.type is lowercase
      // ("user"/"group") while role-assignments principalType is
      // uppercase ("USER"/"GROUP") — the live 6.0.0 dead-end.
      .map(o => ({ principal: { type: a.principalType.toLowerCase(),
          id: a.principalId }, operation: o })));
  const get = async path => {
    if (path.startsWith('/wiki/api/v2/spaces?'))
      return { results: [...state.values()].map(s => ({ id: s.id, key: s.key })) };
    const m = path.match(/^\/wiki\/api\/v2\/spaces\/(\d+)\/(role-assignments|permissions)/);
    assert.ok(m, path);
    const space = [...state.values()].find(s => s.id === m[1]);
    return { results: m[2] === 'role-assignments'
      ? space.assignments.map(a => ({
          principal: { principalType: a.principalType,
            principalId: a.principalId }, roleId: a.roleId }))
      : permsOf(space) };
  };
  const posts = [];
  const post = async (path, body) => {
    posts.push({ path, body });
    if (postStatus >= 300)
      return { status: postStatus, bodyText: '{"message":"principal not found"}' };
    if (postLands) {
      const id = path.match(/spaces\/(\d+)\//)[1];
      const space = [...state.values()].find(s => s.id === id);
      for (const entry of body) {
        // POST is Atlassian's "set space role assignments": re-setting
        // an existing assignment materializes its operation grants
        // instead of duplicating the row.
        const existing = space.assignments.find(a =>
          a.principalId === entry.principal.principalId &&
          a.roleId === entry.roleId);
        if (existing) delete existing.opsCount;
        else space.assignments.push({
          principalType: entry.principal.principalType,
          principalId: entry.principal.principalId, roleId: entry.roleId });
      }
    }
    return { status: 200, bodyText: '{"results":[]}' };
  };
  return { get, post, posts, state };
}

const sourcePlan = async () => exportRolePlan({
  get: tenant().get, cloudId: 'source-cloud' });

test('export identifies exactly the two app holders by pattern', async () => {
  const plan = await sourcePlan();
  assert.equal(plan.candidateAppHolders.length, 2);
  assert.deepEqual(plan.candidateAppHolders.map(h => h.principalHash).sort(),
    HOLDERS.map(h => hashRef(h.principalId)).sort());
  assert.ok(plan.candidateAppHolders.every(h =>
    Object.values(h.operationsPerSpace).every(n => n === 26)));
  assert.equal(plan.spaces.length, 5);
  assert.ok(plan.spaces.every(s => s.permissionCount === 55));
});

test('export refuses wrong candidate count', async () => {
  const plan = await exportRolePlan({
    get: tenant({ holders: HOLDERS.slice(0, 1) }).get,
    cloudId: 'source-cloud' });
  assert.equal(plan.candidateAppHolders.length, 1);
  assert.throws(() => validateRolePlan(plan, 'target-cloud'),
    /candidate app holders 1 < expected missing 2/);
});

test('test-one applies one holder one space and verifies +26', async () => {
  const plan = await sourcePlan();
  const target = tenant({ holders: [] });
  const report = await applyRolePlan({ get: target.get, post: target.post,
    plan, targetCloudId: 'target-cloud', mode: 'test-one' });
  assert.equal(report.testPassed, true);
  assert.equal(report.applied, 1);
  assert.equal(report.missingBefore, 10);
  assert.equal(report.attempts[0].permissionCountAfter -
    report.attempts[0].permissionCountBefore, 26);
  assert.equal(target.posts.length, 1);
  assert.ok(!JSON.stringify(report).includes('app-chat') &&
    !JSON.stringify(report).includes('app-ms-teams'),
    'report carries hashes only');
});

test('all mode refused without recorded test, then applies 10/10', async () => {
  const plan = await sourcePlan();
  const target = tenant({ holders: [] });
  await assert.rejects(applyRolePlan({ get: target.get, post: target.post,
    plan, targetCloudId: 'target-cloud', mode: 'all' }),
    /no recorded successful one-holder test/);
  const report = await applyRolePlan({ get: target.get, post: target.post,
    plan, targetCloudId: 'target-cloud', mode: 'all',
    testGate: async hash => hash === plan.planHash });
  assert.equal(report.applied, 10);
  assert.equal(report.remainingMissing, 0);
  assert.ok(report.attempts.every(a => a.verified));
});

test('API refusal is a dead-end with exact error, stops immediately', async () => {
  const plan = await sourcePlan();
  const target = tenant({ holders: [], postStatus: 400 });
  const report = await applyRolePlan({ get: target.get, post: target.post,
    plan, targetCloudId: 'target-cloud', mode: 'test-one' });
  assert.equal(report.applied, 0);
  assert.match(report.deadEnd, /HTTP 400/);
  assert.match(report.attempts[0].error, /principal not found/);
  assert.equal(target.posts.length, 1);
});

test('assignment that does not land exact is a dead-end', async () => {
  const plan = await sourcePlan();
  const target = tenant({ holders: [], postLands: false });
  const report = await applyRolePlan({ get: target.get, post: target.post,
    plan, targetCloudId: 'target-cloud', mode: 'test-one' });
  assert.equal(report.applied, 0);
  assert.match(report.deadEnd, /did not land exactly/);
});

test('different principal id in target is never substituted', async () => {
  const plan = await sourcePlan();
  // Target has lookalike app users with different ids: still missing,
  // and apply grants only the exact source principal ids.
  const target = tenant({ holders: [
    { principalType: 'USER', principalId: 'app-chat-OTHER', roleId: 'admin' },
    { principalType: 'USER', principalId: 'app-teams-OTHER', roleId: 'admin' },
  ] });
  const report = await applyRolePlan({ get: target.get, post: target.post,
    plan, targetCloudId: 'target-cloud', mode: 'test-one' });
  assert.equal(report.missingBefore, 10);
  assert.ok(HOLDERS.some(h =>
    h.principalId === target.posts[0].body[0].principal.principalId));
});

test('same-tenant plan and tampered plan refused', async () => {
  const plan = await sourcePlan();
  assert.throws(() => validateRolePlan(plan, 'source-cloud'),
    /equals this installation/);
  const tampered = structuredClone(plan);
  tampered.candidateAppHolders[0].principalId = 'someone-else';
  assert.throws(() => validateRolePlan(tampered, 'target-cloud'),
    /hash mismatch/);
});

test('real v2 casing: USER assignments join user permissions, exactly 2 candidates', async () => {
  const plan = await sourcePlan();
  assert.equal(plan.candidateAppHolders.length, 2);
  assert.ok(plan.spaces.every(sp => sp.assignments
    .filter(a => a.principalId !== HUMAN.principalId)
    .every(a => a.operations.length === 26)));
  assert.deepEqual(plan.diagnostics.permissionPrincipalTypes, ['user']);
  assert.deepEqual(plan.diagnostics.assignmentPrincipalTypes, ['USER']);
  assert.ok(plan.diagnostics.joinedOperations > 0);
  // POST body keeps the original uppercase principalType.
  const target = tenant({ holders: [] });
  const report = await applyRolePlan({ get: target.get, post: target.post,
    plan, targetCloudId: 'target-cloud', mode: 'test-one' });
  assert.equal(report.testPassed, true);
  assert.equal(target.posts[0].body[0].principal.principalType, 'USER');
});

test('operations join empty fails closed with diagnosis, no guessing', async () => {
  const base = tenant();
  const get = async path => {
    const json = await base.get(path);
    if (path.includes('/permissions'))
      return { results: json.results.map(r => ({ ...r,
        principal: { type: r.principal.type, id: 'unrelated-' + r.principal.id } })) };
    return json;
  };
  await assert.rejects(exportRolePlan({ get, cloudId: 'source-cloud' }),
    /operations join empty.*refusing to guess/);
});

test('group holder joins across GROUP/group casing', async () => {
  const groupHolders = [
    { principalType: 'GROUP', principalId: 'group-app-a', roleId: 'admin' },
    { principalType: 'GROUP', principalId: 'group-app-b', roleId: 'admin' },
  ];
  const plan = await exportRolePlan({
    get: tenant({ holders: groupHolders }).get, cloudId: 'source-cloud' });
  assert.equal(plan.candidateAppHolders.length, 2);
  assert.deepEqual(plan.diagnostics.permissionPrincipalTypes, ['group', 'user']);
});

const FOUR = [
  ...HOLDERS,
  { principalType: 'USER', principalId: 'app-existing-a', roleId: 'admin' },
  { principalType: 'USER', principalId: 'app-existing-b', roleId: 'admin' },
];

test('live shape: 4 pattern candidates, target diff selects exactly the 2 missing', async () => {
  const plan = await exportRolePlan({
    get: tenant({ holders: FOUR }).get, cloudId: 'source-cloud' });
  assert.equal(plan.candidateAppHolders.length, 4);
  // Target already has two of the four holders in every space.
  const target = tenant({ holders: FOUR.slice(2) });
  const report = await applyRolePlan({ get: target.get, post: target.post,
    plan, targetCloudId: 'target-cloud', mode: 'test-one' });
  assert.equal(report.testPassed, true);
  assert.equal(report.missingBefore, 10);
  assert.deepEqual(report.missingCandidateHashes,
    HOLDERS.map(h => hashRef(h.principalId)).sort());
  assert.deepEqual(report.existingCandidateHashes,
    FOUR.slice(2).map(h => hashRef(h.principalId)).sort());
  assert.ok(HOLDERS.some(h =>
    h.principalId === target.posts[0].body[0].principal.principalId),
    'only a missing holder is granted, never an existing one');
  // Apply-all behind the test gate grants only the remaining missing
  // assignments (9 after the test landing), existing holders untouched.
  const all = await applyRolePlan({ get: target.get, post: target.post,
    plan, targetCloudId: 'target-cloud', mode: 'all',
    testGate: async hash => hash === plan.planHash });
  assert.equal(all.applied, 9);
  assert.equal(all.remainingMissing, 0);
  assert.ok(target.posts.every(post => HOLDERS.some(h =>
    h.principalId === post.body[0].principal.principalId)));
});

test('missing count other than exactly 2 is refused, no grant attempted', async () => {
  const plan = await exportRolePlan({
    get: tenant({ holders: FOUR }).get, cloudId: 'source-cloud' });
  for (const existing of [FOUR.slice(3), FOUR.slice(1)]) {
    const target = tenant({ holders: existing });
    await assert.rejects(applyRolePlan({ get: target.get,
      post: target.post, plan, targetCloudId: 'target-cloud',
      mode: 'test-one' }), /missing candidate holders \d != expected 2/);
    assert.equal(target.posts.length, 0);
  }
  // Partially-present candidate in test-one mode also refuses.
  const partial = tenant({ holders: FOUR.slice(2) });
  partial.state.get('FIN').assignments.push({ ...HOLDERS[0] });
  await assert.rejects(applyRolePlan({ get: partial.get,
    post: partial.post, plan, targetCloudId: 'target-cloud',
    mode: 'test-one' }), /missing candidate holders/);
  assert.equal(partial.posts.length, 0);
});

test('duplicate operation rows dedupe to the unique 26 set, raw rise verified', async () => {
  const plan = await exportRolePlan({
    get: tenant({ holders: FOUR, duplicateOp: true }).get,
    cloudId: 'source-cloud' });
  assert.equal(plan.candidateAppHolders.length, 4);
  assert.ok(plan.candidateAppHolders.every(h =>
    Object.values(h.operationsPerSpace).every(n => n === 26)));
  const holderAssignment = plan.spaces[0].assignments
    .find(a => a.principalId === HOLDERS[0].principalId);
  assert.equal(holderAssignment.operations.length, 26);
  assert.equal(holderAssignment.operationsRawCount, 27);
  const target = tenant({ holders: FOUR.slice(2), duplicateOp: true });
  const report = await applyRolePlan({ get: target.get, post: target.post,
    plan, targetCloudId: 'target-cloud', mode: 'test-one' });
  assert.equal(report.testPassed, true);
  assert.equal(report.attempts[0].expectedOperations, 26);
  assert.equal(report.attempts[0].operationsAfter, 26);
  assert.equal(report.attempts[0].expectedPermissionRise, 27);
  assert.equal(report.attempts[0].permissionCountAfter -
    report.attempts[0].permissionCountBefore, 27);
});

test('live v6.2.0 shape: assignment rows exist, operation grants absent -> missing by operation set', async () => {
  const plan = await exportRolePlan({
    get: tenant({ holders: FOUR, duplicateOp: true }).get,
    cloudId: 'source-cloud' });
  // Target: all 4 assignment rows present in every space (the v6.2.0
  // read: existing 4 / missing 0), but the 2 app holders have ZERO
  // operation grants — capture source 715 vs target 455, 260 missing.
  const target = tenant({ duplicateOp: true, holders: [
    ...HOLDERS.map(h => ({ ...h, opsCount: 0 })),
    ...FOUR.slice(2),
  ] });
  const report = await applyRolePlan({ get: target.get, post: target.post,
    plan, targetCloudId: 'target-cloud', mode: 'test-one' });
  assert.equal(report.classification, 'operation-set');
  assert.equal(report.testPassed, true);
  assert.equal(report.missingBefore, 10);
  assert.equal(report.assignmentPresentWithoutOperations, 10);
  assert.deepEqual(report.missingCandidateHashes,
    HOLDERS.map(h => hashRef(h.principalId)).sort());
  assert.deepEqual(report.existingCandidateHashes,
    FOUR.slice(2).map(h => hashRef(h.principalId)).sort());
  assert.equal(report.attempts[0].assignmentPresentBefore, true);
  assert.equal(report.attempts[0].targetOperationsBefore, 0);
  assert.equal(report.attempts[0].expectedOperations, 26);
  assert.equal(report.attempts[0].operationsAfter, 26);
  assert.equal(report.attempts[0].permissionCountAfter -
    report.attempts[0].permissionCountBefore, 27);
  const all = await applyRolePlan({ get: target.get, post: target.post,
    plan, targetCloudId: 'target-cloud', mode: 'all',
    testGate: async hash => hash === plan.planHash });
  assert.equal(all.applied, 9);
  assert.equal(all.remainingMissing, 0);
  assert.ok(all.attempts.every(a => a.verified));
});

test('complete operation set everywhere is existing, never re-granted', async () => {
  const plan = await exportRolePlan({
    get: tenant({ holders: FOUR }).get, cloudId: 'source-cloud' });
  const target = tenant({ holders: FOUR });
  await assert.rejects(applyRolePlan({ get: target.get, post: target.post,
    plan, targetCloudId: 'target-cloud', mode: 'test-one' }),
    /missing candidate holders 0 != expected 2.*already existing 4.*operation set/);
  assert.equal(target.posts.length, 0);
});

test('partial operation set refuses, zero POSTs', async () => {
  const plan = await exportRolePlan({
    get: tenant({ holders: FOUR }).get, cloudId: 'source-cloud' });
  // One holder absent, one holder with only half its operations:
  // grantable count is 1, partial 1 -> refused, nothing guessed.
  const target = tenant({ holders: [
    { ...HOLDERS[0], opsCount: 0 },
    { ...HOLDERS[1], opsCount: 13 },
    ...FOUR.slice(2),
  ] });
  await assert.rejects(applyRolePlan({ get: target.get, post: target.post,
    plan, targetCloudId: 'target-cloud', mode: 'test-one' }),
    /missing candidate holders 1 != expected 2.*partial 1/);
  assert.equal(target.posts.length, 0);
  // Complete in one space, absent in the rest is also partial.
  const mixed = tenant({ holders: [
    ...HOLDERS.map(h => ({ ...h, opsCount: 0 })), ...FOUR.slice(2)] });
  delete mixed.state.get('FIN').assignments
    .find(a => a.principalId === HOLDERS[0].principalId).opsCount;
  await assert.rejects(applyRolePlan({ get: mixed.get, post: mixed.post,
    plan, targetCloudId: 'target-cloud', mode: 'test-one' }),
    /partial 1/);
  assert.equal(mixed.posts.length, 0);
});
