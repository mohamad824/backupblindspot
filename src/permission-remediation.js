// Operator remediation for the 260 missing Confluence space-permission
// grants (historical live diff 21 Dec 2026 reached 87.2/100; current 90.3/100 PARTIALLY PROVEN
// on app 6.3.0 after this remediation landed all 260 grants):
// two system app holders (Chat Notifications, Microsoft Teams for
// Confluence Cloud) x 26 operations x 5 spaces exist in the source
// tenant and are absent in the restored target. The space-permissions
// UI cannot add them ("No options" for both names, proven live), so the
// only lawful path left is the role-assignments API:
//   GET  /wiki/api/v2/spaces/{id}/role-assignments
//   POST /wiki/api/v2/spaces/{id}/role-assignments
//        [{ principal: { principalType, principalId }, roleId }]
// (write:space.permission:confluence; permission to manage roles in the
// space). A Forge app sees ONE tenant, so the flow is operator-carried:
// export the plan in the source installation, carry the JSON to the
// target installation, test ONE holder in ONE space, and only continue
// when the re-read proves the exact principal + role landed and the
// space permission count rose by exactly the source operation count.
//
// Fail-closed contract:
//   - Candidate app holders are identified by pattern, never by name
//     guessing: a principal assigned the SAME role in EVERY space with
//     >= 20 operations in every space. Anything else (a human missing
//     in the target, a one-space holder) is never auto-granted.
//   - The source plan carries EVERY pattern candidate (live v6.1.0:
//     4 holders, not 2). In the target, candidates are classified by
//     their OPERATION SET per space, not assignment existence alone:
//     live v6.2.0 read all 4 candidates "already existing" (missing
//     0) while capture still showed source 715 vs target 455
//     permission items (260 missing) — the role assignment row exists
//     in the target but its operation grants do not. A candidate is
//     missing only when the source operation set is absent in EVERY
//     target space, existing only when the full set is present in
//     every space; that missing set must be exactly the expected
//     number (default 2) or apply is refused. Candidates with the
//     full operation set everywhere are never re-granted; a partial
//     operation set (outside the recorded test-one landing) refuses
//     the run. POST role-assignments is Atlassian's "set space role
//     assignments" operation; if it conflicts with the pre-existing
//     assignment row, the exact HTTP error is recorded as a dead-end
//     and nothing further is forced.
//   - Operation sets are deduplicated (live: 27 rows, 26 unique,
//     delete:comment twice); verification compares the unique set
//     and the raw permission-count rise separately.
//   - Apply stops at the first failure and reports it verbatim
//     (HTTP status + body excerpt). No hash normalization, no
//     substitute holder, no partial-success claim.
//   - "all" mode requires a recorded successful one-holder test for
//     the same plan hash (the resolver stores it in KVS); the core
//     refuses without that gate.
//   - Reports carry principal hashes, never raw principal ids. The
//     plan JSON itself contains principal ids (account ids, not
//     secrets) and is operator-only material.
import { createHash } from 'node:crypto';
import { canonical } from './core/engine.js';

export const ROLE_PLAN_SCHEMA = 'backupblindspot.space-role-plan/v1';
export const hashRef = v =>
  createHash('sha256').update(String(v)).digest('hex');

export class RemediationError extends Error {}

const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const sorted = list => [...list].sort();

// Cursor pagination, exhaustive or throw (same contract as capture).
async function pagedCursor(get, label, pathFor, pageCap = 50) {
  const rows = []; let cursor = null;
  for (let page = 0; page < pageCap; page += 1) {
    const json = await get(pathFor(cursor));
    if (!Array.isArray(json?.results))
      throw new RemediationError(`${label}: page shape unexpected; ` +
        'refusing partial registry');
    rows.push(...json.results);
    const m = String(json?._links?.next || '').match(/[?&]cursor=([^&]+)/);
    if (!m) return rows;
    const next = decodeURIComponent(m[1]);
    if (next === cursor)
      throw new RemediationError(`${label}: cursor repeated`);
    cursor = next;
    if (page === pageCap - 1)
      throw new RemediationError(`${label}: pagination cap reached`);
  }
  return rows;
}

export async function listSpaces(get, pageSize = 100) {
  const rows = await pagedCursor(get, 'spaces', cursor =>
    `/wiki/api/v2/spaces?limit=${pageSize}` +
    (cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''));
  return rows.map(s => {
    if (s?.id == null || !s?.key)
      throw new RemediationError('spaces: row missing id/key');
    return { id: String(s.id), key: String(s.key) };
  }).sort((a, b) => (a.key < b.key ? -1 : 1));
}

export async function readRoleAssignments(get, spaceId, pageSize = 100) {
  const rows = await pagedCursor(get, `space ${spaceId} role-assignments`,
    cursor => `/wiki/api/v2/spaces/${encodeURIComponent(spaceId)}` +
      `/role-assignments?limit=${pageSize}` +
      (cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''));
  return rows.map(r => {
    const principalType = r?.principal?.principalType;
    const principalId = r?.principal?.principalId;
    if (!principalType || principalId == null || !r?.roleId)
      throw new RemediationError(
        `space ${spaceId} role-assignment row missing principal/roleId`);
    return { principalType: String(principalType),
      principalId: String(principalId), roleId: String(r.roleId) };
  });
}

export async function readSpacePermissions(get, spaceId, pageSize = 100) {
  const rows = await pagedCursor(get, `space ${spaceId} permissions`,
    cursor => `/wiki/api/v2/spaces/${encodeURIComponent(spaceId)}` +
      `/permissions?limit=${pageSize}` +
      (cursor ? `&cursor=${encodeURIComponent(cursor)}` : ''));
  return rows.map(r => {
    const type = r?.principal?.type;
    const id = r?.principal?.id;
    const operation = r?.operation?.key;
    const targetType = r?.operation?.targetType ?? '';
    if (!type || id == null || !operation)
      throw new RemediationError(
        `space ${spaceId} permission row missing principal/operation`);
    return { principalType: String(type), principalId: String(id),
      operation: String(operation), targetType: String(targetType) };
  });
}

// Atlassian v2 casing differs per endpoint (proven live 21 Dec 2026,
// app 6.0.0 export: candidateCount 0, operations [] on all 30
// assignments, permissionCount 147/space): role-assignments carry
// principal.principalType "USER"/"GROUP" (uppercase), while space
// permissions carry principal.type "user"/"group" (lowercase, per
// Atlassian's published SpacePermissionAssignment example). Joining
// on the raw type string therefore never matches. The join key
// lowercases the TYPE only; principal ids stay byte-exact and the
// original principalType is preserved for the POST body.
export const principalKey = (principalType, principalId) =>
  `${String(principalType).toLowerCase()}:${principalId}`;

const opsByPrincipal = permissions => {
  const map = new Map();
  for (const p of permissions) {
    const key = principalKey(p.principalType, p.principalId);
    if (!map.has(key)) map.set(key, []);
    map.get(key).push(`${p.operation}:${p.targetType}`);
  }
  // Dedupe: Atlassian can list the same operation twice for one
  // principal (live: delete:comment x2, 27 rows / 26 unique).
  for (const [key, ops] of map) map.set(key, [...new Set(ops)].sort());
  return map;
};
const rawOpsByPrincipal = permissions => {
  const map = new Map();
  for (const p of permissions) {
    const key = principalKey(p.principalType, p.principalId);
    map.set(key, (map.get(key) || 0) + 1);
  }
  return map;
};

// Read this tenant's spaces + role assignments + permission operations
// and build the operator plan. Candidate app holders: same principal +
// same role in EVERY space, >= minOps operations in every space.
export async function exportRolePlan({ get, cloudId,
    capturedAt = new Date().toISOString(), expectedHolders = 2,
    minOps = 20 } = {}) {
  if (!cloudId) throw new RemediationError(
    'source cloudId unavailable; refusing plan without site identity');
  const spaces = await listSpaces(get);
  if (!spaces.length) throw new RemediationError('no spaces readable');
  const planSpaces = [];
  const holderSpaces = new Map(); // principalKey -> {roleIds:Set, spaces:Map}
  let totalPermissions = 0; let joinedOperations = 0;
  const permissionPrincipalTypes = new Set();
  const assignmentPrincipalTypes = new Set();
  for (const space of spaces) {
    const [assignments, permissions] = await Promise.all([
      readRoleAssignments(get, space.id),
      readSpacePermissions(get, space.id),
    ]);
    const ops = opsByPrincipal(permissions);
    const rawOps = rawOpsByPrincipal(permissions);
    totalPermissions += permissions.length;
    for (const p of permissions) permissionPrincipalTypes.add(p.principalType);
    for (const a of assignments) {
      assignmentPrincipalTypes.add(a.principalType);
      joinedOperations +=
        (ops.get(principalKey(a.principalType, a.principalId)) || []).length;
    }
    planSpaces.push({ key: space.key, id: space.id,
      permissionCount: permissions.length,
      assignments: assignments.map(a => ({ ...a,
        principalHash: hashRef(a.principalId),
        operations: ops.get(principalKey(a.principalType, a.principalId)) || [],
        operationsRawCount:
          rawOps.get(principalKey(a.principalType, a.principalId)) || 0,
      })).sort((x, y) => x.principalHash < y.principalHash ? -1 : 1) });
    for (const a of assignments) {
      const key = principalKey(a.principalType, a.principalId);
      if (!holderSpaces.has(key))
        holderSpaces.set(key, { ...a, roleIds: new Set(), perSpace: new Map() });
      const h = holderSpaces.get(key);
      h.roleIds.add(a.roleId);
      h.perSpace.set(space.key,
        (ops.get(key) || []).length);
    }
  }
  // Fail closed with the diagnosis instead of a silent candidate 0:
  // permission rows exist but none join to any role assignment means
  // the endpoint shapes drifted again; guessing holders is refused.
  if (totalPermissions > 0 && joinedOperations === 0)
    throw new RemediationError(
      `operations join empty: ${totalPermissions} permission rows ` +
      `(principal types ${[...permissionPrincipalTypes].sort().join('/')}) ` +
      `joined to 0 role assignments (principal types ` +
      `${[...assignmentPrincipalTypes].sort().join('/')}); ` +
      'refusing to guess candidate holders');
  const candidates = [...holderSpaces.values()]
    .filter(h => h.roleIds.size === 1 &&
      h.perSpace.size === spaces.length &&
      [...h.perSpace.values()].every(n => n >= minOps))
    .map(h => ({ principalType: h.principalType,
      principalId: h.principalId, principalHash: hashRef(h.principalId),
      roleId: [...h.roleIds][0],
      operationsPerSpace: Object.fromEntries(
        [...h.perSpace].sort(([a], [b]) => (a < b ? -1 : 1))) }))
    .sort((a, b) => (a.principalHash < b.principalHash ? -1 : 1));
  const plan = { schema: ROLE_PLAN_SCHEMA, sourceCloudId: cloudId,
    capturedAt, expectedHolders, minOps, spaces: planSpaces,
    candidateAppHolders: candidates,
    diagnostics: { totalPermissions, joinedOperations,
      permissionPrincipalTypes: [...permissionPrincipalTypes].sort(),
      assignmentPrincipalTypes: [...assignmentPrincipalTypes].sort() },
    note: 'Operator-only: contains principal ids (account ids, not ' +
      'secrets). Candidate app holders are pattern-identified (same ' +
      'role in every space, >= minOps operations in every space), ' +
      'never name-guessed. The plan carries every pattern candidate; ' +
      'apply in the target selects candidates whose operation set is ' +
      'missing in every target space and refuses unless that missing ' +
      'set is exactly expectedHolders.' };
  plan.planHash = hashRef(canonical({ ...plan, planHash: undefined }));
  return plan;
}

export function validateRolePlan(plan, targetCloudId) {
  if (!isObj(plan) || plan.schema !== ROLE_PLAN_SCHEMA)
    throw new RemediationError(`plan schema must be ${ROLE_PLAN_SCHEMA}`);
  if (!plan.sourceCloudId || !Array.isArray(plan.spaces) ||
      !Array.isArray(plan.candidateAppHolders))
    throw new RemediationError('plan malformed: sourceCloudId/spaces/' +
      'candidateAppHolders required');
  if (targetCloudId && plan.sourceCloudId === targetCloudId)
    throw new RemediationError('plan source cloudId equals this ' +
      'installation cloudId; refusing to apply a plan to its own tenant');
  const expected = plan.expectedHolders ?? 2;
  if (plan.candidateAppHolders.length < expected)
    throw new RemediationError(`candidate app holders ` +
      `${plan.candidateAppHolders.length} < expected missing ` +
      `${expected}; refusing to guess which holders to grant`);
  for (const h of plan.candidateAppHolders)
    if (!h.principalType || h.principalId == null || !h.roleId ||
        h.principalHash !== hashRef(h.principalId))
      throw new RemediationError('candidate holder malformed or hash ' +
        'mismatch; refusing tampered plan');
  const recomputed = hashRef(canonical({ ...plan, planHash: undefined }));
  if (plan.planHash !== recomputed)
    throw new RemediationError('plan hash mismatch; refusing tampered plan');
  return plan;
}

// Apply candidate assignments missing in THIS tenant.
// mode 'test-one': exactly one holder in one space, then re-read proof.
// mode 'all': every missing candidate assignment, one POST each,
//   stopping at the first failure; requires testGate(planHash) true.
// post(path, body) -> { status, bodyText } (never throws on HTTP error).
export async function applyRolePlan({ get, post, plan, targetCloudId,
    mode = 'test-one', testGate = null } = {}) {
  validateRolePlan(plan, targetCloudId);
  if (!['test-one', 'all'].includes(mode))
    throw new RemediationError("mode must be 'test-one' or 'all'");
  if (mode === 'all' && !(testGate && await testGate(plan.planHash)))
    throw new RemediationError('all mode refused: no recorded ' +
      'successful one-holder test for this plan hash; run test-one first');
  const targetSpaces = await listSpaces(get);
  const targetByKey = new Map(targetSpaces.map(s => [s.key, s]));
  const candidateByKey = new Map(plan.candidateAppHolders.map(h =>
    [principalKey(h.principalType, h.principalId), h]));
  // Per-candidate, per-space operation-set state in the target.
  // Assignment existence alone proved misleading live (v6.2.0:
  // existing 4 / missing 0 while 260 operation grants were absent),
  // so classification joins target space permissions and compares
  // the unique operation set against the source set for that space.
  const spaceState = new Map();
  const entriesByCandidate = new Map(
    [...candidateByKey.keys()].map(k => [k, []]));
  const stateByCandidate = new Map(
    [...candidateByKey.keys()].map(k => [k, []]));
  for (const planSpace of plan.spaces) {
    const target = targetByKey.get(planSpace.key);
    if (!target) throw new RemediationError(
      `target space ${planSpace.key} not found; refusing partial apply`);
    const [assignments, permissions] = await Promise.all([
      readRoleAssignments(get, target.id),
      readSpacePermissions(get, target.id),
    ]);
    spaceState.set(planSpace.key, { target, assignments, permissions });
    const assignmentPresent = new Set(assignments.map(
      a => `${principalKey(a.principalType, a.principalId)}:${a.roleId}`));
    const targetOps = opsByPrincipal(permissions);
    const targetRawOps = rawOpsByPrincipal(permissions);
    for (const a of planSpace.assignments) {
      const key = principalKey(a.principalType, a.principalId);
      const candidate = candidateByKey.get(key);
      if (!candidate || candidate.roleId !== a.roleId) continue;
      const expectedOperations = [...new Set(a.operations)].sort();
      const actualOperations = targetOps.get(key) || [];
      const actualSet = new Set(actualOperations);
      const missingOps = expectedOperations.filter(o => !actualSet.has(o));
      const state = missingOps.length === 0 ? 'complete'
        : actualOperations.length === 0 ? 'absent' : 'partial';
      const entry = { spaceKey: planSpace.key, targetSpaceId: target.id,
        principalType: a.principalType, principalId: a.principalId,
        principalHash: a.principalHash, roleId: a.roleId,
        expectedOperations,
        expectedRawRise: a.operationsRawCount ?? a.operations.length,
        assignmentPresent: assignmentPresent.has(`${key}:${a.roleId}`),
        targetOperationCount: actualOperations.length,
        targetRawOperationCount: targetRawOps.get(key) || 0,
        missingOperationCount: missingOps.length, state };
      entriesByCandidate.get(key).push(entry);
      stateByCandidate.get(key).push(state);
    }
  }
  // A candidate is grantable only when its operation set is absent in
  // EVERY target space (assignment row may or may not exist — live it
  // exists without grants). Full set everywhere = already restored,
  // never re-granted. Anything mixed is partial: in 'all' mode the
  // recorded test-one landing makes one missing candidate complete in
  // exactly one space; that single partial is allowed only behind
  // the test gate checked above.
  const spaceCount = plan.spaces.length;
  const expected = plan.expectedHolders ?? 2;
  const classify = k => {
    const states = stateByCandidate.get(k);
    if (states.length !== spaceCount) return 'partial';
    if (states.every(st => st === 'absent')) return 'missing';
    if (states.every(st => st === 'complete')) return 'existing';
    return 'partial';
  };
  const missingCandidates = [...candidateByKey.keys()]
    .filter(k => classify(k) === 'missing');
  const existingCandidates = [...candidateByKey.keys()]
    .filter(k => classify(k) === 'existing');
  const partialCandidates = [...candidateByKey.keys()]
    .filter(k => classify(k) === 'partial');
  const grantable = mode === 'all'
    ? [...missingCandidates, ...partialCandidates] : missingCandidates;
  if (grantable.length !== expected ||
      (mode === 'test-one' && partialCandidates.length))
    throw new RemediationError(
      `missing candidate holders ${grantable.length} != expected ` +
      `${expected} (pattern candidates ${candidateByKey.size}, ` +
      `already existing ${existingCandidates.length}, partial ` +
      `${partialCandidates.length}; classified by operation set, ` +
      'not assignment existence); refusing to guess which holders ' +
      'to grant');
  const missing = grantable.flatMap(k =>
    entriesByCandidate.get(k).filter(e => e.state !== 'complete'));
  missing.sort((a, b) =>
    a.spaceKey.localeCompare(b.spaceKey) ||
    a.principalHash.localeCompare(b.principalHash));
  const alreadyPresent = existingCandidates.reduce(
    (n, k) => n + entriesByCandidate.get(k).length, 0);
  const hashList = keys => keys.map(k =>
    candidateByKey.get(k).principalHash).sort();
  const report = { mode, planHash: plan.planHash,
    candidateHolders: plan.candidateAppHolders.map(h => ({
      principalType: h.principalType, principalHash: h.principalHash,
      roleId: h.roleId, operationsPerSpace: h.operationsPerSpace })),
    classification: 'operation-set',
    missingCandidateHashes: hashList(grantable),
    existingCandidateHashes: hashList(existingCandidates),
    assignmentPresentWithoutOperations: missing
      .filter(e => e.assignmentPresent).length,
    alreadyPresent,
    missingBefore: missing.length, attempts: [], applied: 0,
    deadEnd: null, note: 'Principal ids never reported; hashes only. ' +
      'No hash normalization, no substitute holder. Only candidates ' +
      'whose operation set is missing in every target space are ' +
      'granted.' };
  if (!missing.length) {
    report.deadEnd = 'no missing candidate operation sets in this ' +
      'tenant; nothing to apply (already remediated or wrong tenant)';
    return report;
  }
  const queue = mode === 'test-one' ? missing.slice(0, 1) : missing;
  for (const entry of queue) {
    const before = spaceState.get(entry.spaceKey);
    const countBefore = before.permissions.length;
    const res = await post(
      `/wiki/api/v2/spaces/${encodeURIComponent(entry.targetSpaceId)}` +
      '/role-assignments',
      [{ principal: { principalType: entry.principalType,
          principalId: entry.principalId }, roleId: entry.roleId }]);
    const attempt = { spaceKey: entry.spaceKey,
      principalHash: entry.principalHash, roleId: entry.roleId,
      assignmentPresentBefore: entry.assignmentPresent,
      targetOperationsBefore: entry.targetOperationCount,
      httpStatus: res.status, permissionCountBefore: countBefore };
    report.attempts.push(attempt);
    if (res.status < 200 || res.status >= 300) {
      attempt.error = String(res.bodyText || '').slice(0, 500);
      report.deadEnd = `POST role-assignments refused HTTP ${res.status} ` +
        `for holder ${entry.principalHash.slice(0, 12)}… in space ` +
        `${entry.spaceKey}; stopping, no further assignments attempted`;
      return report;
    }
    // Re-read proof: exact principal + role present, permission count
    // rose by exactly the source operation count, operation set equal.
    const [assignmentsAfter, permissionsAfter] = await Promise.all([
      readRoleAssignments(get, entry.targetSpaceId),
      readSpacePermissions(get, entry.targetSpaceId),
    ]);
    const landed = assignmentsAfter.some(a =>
      principalKey(a.principalType, a.principalId) ===
        principalKey(entry.principalType, entry.principalId) &&
      a.roleId === entry.roleId);
    const opsAfter = (opsByPrincipal(permissionsAfter)
      .get(principalKey(entry.principalType, entry.principalId)) || []);
    attempt.permissionCountAfter = permissionsAfter.length;
    attempt.operationsAfter = opsAfter.length;
    attempt.expectedOperations = entry.expectedOperations.length;
    attempt.expectedPermissionRise = entry.expectedRawRise;
    if (!landed || permissionsAfter.length !==
          countBefore + entry.expectedRawRise ||
        JSON.stringify(opsAfter) !==
          JSON.stringify(entry.expectedOperations)) {
      attempt.error = `re-read mismatch: landed=${landed} ` +
        `count ${countBefore}->${permissionsAfter.length} ` +
        `(expected +${entry.expectedRawRise} raw rows) ` +
        `unique ops ${opsAfter.length}/${entry.expectedOperations.length}`;
      report.deadEnd = 'assignment did not land exactly as source; ' +
        'stopping, no further assignments attempted';
      return report;
    }
    attempt.verified = true;
    report.applied += 1;
    spaceState.set(entry.spaceKey, { target: before.target,
      assignments: assignmentsAfter, permissions: permissionsAfter });
  }
  report.remainingMissing = missing.length - report.applied;
  report.testPassed = mode === 'test-one' && report.applied === 1;
  return report;
}
