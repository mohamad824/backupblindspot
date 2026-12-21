// Recovery Remediation / What-If engine: what exact evidence would move
// each Semantic Recovery Diff component to IDENTICAL, how many score points
// are at stake, in what order to chase them, and what the score WOULD be
// if that evidence were obtained AND showed identity.
//
// Honesty contract (the whole point of this module):
//   - The actual score/verdict are copied verbatim from the diff and are
//     never changed by a projection. A plan over the recorded-real fixture
//     still says actual 25/100, RECOVERY NOT PROVEN.
//   - Every projected number is labelled PROJECTED — NOT PROVEN, lives in
//     fields named projected*, and the plan deliberately has no top-level
//     score/complete/verdict keys, so it cannot be passed off as a diff,
//     a diff summary, or certificate input (diffSummaryOk rejects it).
//   - Obtaining evidence does not guarantee IDENTICAL: capturing a missing
//     registry may reveal CHANGED/MISSING items. A projection is the
//     conditional upper bound "if the evidence shows identity", with the
//     no-regression range [actual, projected] stated.
//   - Some changes cannot be upgraded by evidence alone (an identity
//     remap stays CHANGED however well documented); those steps say so and
//     require a new restore that preserves identity, then a re-diff.
//   - A registry never captured on the source side cannot be proven
//     retroactively for that backup; that requires a new backup+restore
//     cycle. The plan states this instead of pretending otherwise.
// Pure module: no IO, no clock reads. Input diff is validated fail-closed
// (score must re-derive from component credits) and never mutated; the
// returned plan is deep-frozen and hash-bound to the diff.
import { createHash } from 'node:crypto';
import { canonical } from './engine.js';
import { DIFF_COMPONENTS, DIFF_WEIGHTS, completenessScore, diffHash,
  diffSummary, diffSummaryOk } from './semantic-recovery-diff.js';

export const REMEDIATION_SCHEMA = 'backupblindspot.recovery-remediation-plan/v1';
export const PROJECTION_LABEL = 'PROJECTED — NOT PROVEN';
export const PROJECTION_STATEMENT =
  'Projection only: these scores describe what the Recovery Completeness '
  + 'Score would become IF the named evidence were obtained AND a re-run '
  + 'Semantic Recovery Diff showed the assumed components IDENTICAL. '
  + 'Obtaining evidence may instead reveal changed/missing items. A '
  + 'projection is not evidence, does not change the actual score or '
  + 'verdict, and must never be quoted as recovery proven.';

const sha256 = s => createHash('sha256').update(s).digest('hex');
const round1 = n => Number(n.toFixed(1));
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
function deepFreeze(v) {
  if (v && typeof v === 'object') {
    for (const x of Object.values(v)) deepFreeze(x);
    Object.freeze(v);
  }
  return v;
}

// Exact registry evidence per component: what must be captured on BOTH
// sides, in the same schema, for the diff to be able to classify the
// component at all — and what identity then requires.
export const REGISTRY_EVIDENCE = {
  data: {
    registry: 'data items (projects, issues, spaces, pages, attachments)',
    sourceArtifact: 'source data manifest captured before/at backup time: every project/issue/space/page/attachment id with fields (summary/title, status, priority, resolution, projectKey/spaceKey, created) and attachment sha256',
    restoredArtifact: 'restored data manifest in the identical schema, captured after restore from the target',
    acceptance: 'same ids on both sides, every field equal, attachment hashes equal, no missing, extra or changed items',
    doesNotProve: 'presence-only checks (JQL hits, counts) do not prove field identity',
  },
  configuration: {
    registry: 'configuration items (global/project settings, custom fields, screens, field configurations, priority/status schemes as configured)',
    sourceArtifact: 'source configuration manifest captured before/at backup time: every configuration item id with name and value',
    restoredArtifact: 'restored configuration manifest in the identical schema, captured after restore from the target',
    acceptance: 'same configuration item ids on both sides with equal name/value, no missing, extra or changed items',
    doesNotProve: 'a settings screenshot or an export that omits configuration does not prove configuration identity',
  },
  permission: {
    registry: 'permission schemes, grants (permission + holder type/id), project role actors and access-affecting group memberships',
    sourceArtifact: 'source permission manifest captured before/at backup time: every scheme/grant/role-actor id with its permission and holder fields',
    restoredArtifact: 'restored permission manifest in the identical schema, captured after restore from the target',
    acceptance: 'same scheme/grant ids on both sides with equal permission and holder fields, no missing, extra or changed grants',
    doesNotProve: 'diff identity of grants does not by itself prove runtime enforcement; a negative-access test (a user who must NOT see a project) is separate evidence',
  },
  workflow: {
    registry: 'workflows, statuses, transitions (with conditions/validators/post-functions) and workflow scheme mappings per project/issue type',
    sourceArtifact: 'source workflow manifest captured before/at backup time: every workflow/status/transition/scheme-mapping id with its fields',
    restoredArtifact: 'restored workflow manifest in the identical schema, captured after restore from the target',
    acceptance: 'same workflow/status/transition ids on both sides with equal fields and scheme mappings, no missing, extra or changed items',
    doesNotProve: 'issues merely landing in a status does not prove transitions, validators or scheme mappings survived',
  },
  user: {
    registry: 'users and groups with identity mapping (accountId), display name/email, group membership and deactivated-user state',
    sourceArtifact: 'source user manifest captured before/at backup time: every user/group id (accountId) with identity and membership fields',
    restoredArtifact: 'restored user manifest in the identical schema, captured after restore, including the old->new accountId identity mapping if ids changed',
    acceptance: 'same user/group ids on both sides with equal identity/membership fields, no missing, extra or changed items; a remapped accountId is CHANGED, not identical, however well documented',
    doesNotProve: 'a user being able to log in does not prove identity mapping, group membership or authorship attribution survived',
  },
  dependency: {
    registry: 'Marketplace apps + versions, app data, automation rules, integrations/webhooks and IdP/SSO configuration references',
    sourceArtifact: 'source dependency manifest captured before/at backup time: every app/automation/integration/IdP item id with name, version and enabled state',
    restoredArtifact: 'restored dependency manifest in the identical schema, captured after restore from the target',
    acceptance: 'same dependency ids on both sides with equal name/version/enabled fields, no missing, extra or changed items',
    doesNotProve: 'core data restoring does not prove apps, automation or SSO came back; an uninstalled app is a missing dependency even if issues look fine',
  },
};

// Known-loss severity: a component already shown MISSING/CHANGED is a
// confirmed defect, an UNVERIFIED one is an unknown. Priority is points
// at stake weighted by this factor, then points, then criticality.
const SEVERITY = { MISSING: 1.5, CHANGED: 1.25, UNVERIFIED: 1, IDENTICAL: 0 };
const CRITICALITY = { permission: 0, data: 1, workflow: 2,
  configuration: 3, user: 4, dependency: 5 };

function assertDiff(diff) {
  if (!isObj(diff) || diff.schema !== 'backupblindspot.semantic-recovery-diff/v1')
    throw new Error('remediation requires a Semantic Recovery Diff '
      + '(schema backupblindspot.semantic-recovery-diff/v1); a projection '
      + 'or summary cannot be remediated into proof');
  const gate = diffSummaryOk(diffSummary(diff));
  if (!gate.ok)
    throw new Error(`refusing to plan over an invalid diff: ${gate.reason}`);
  if (diff.complete && !/IDENTICAL/.test(String(diff.verdict || '')))
    throw new Error('diff verdict inconsistent with complete=true');
  // Incomplete diffs carry NOT PROVEN, or PARTIALLY PROVEN only when the
  // diffSummaryOk gate above re-derived that tier (complete capture,
  // zero UNVERIFIED, score >= 70). A forged PARTIALLY PROVEN verdict
  // already failed that gate.
  if (!diff.complete &&
      !/RECOVERY (NOT|PARTIALLY) PROVEN/.test(String(diff.verdict || '')))
    throw new Error('diff verdict inconsistent with complete=false: '
      + 'an incomplete diff must carry RECOVERY NOT PROVEN or the '
      + 'gate-derived RECOVERY PARTIALLY PROVEN tier');
  return diff;
}

// Field-level remediation for one changed item. Returns the exact action
// and whether evidence alone can upgrade it, or a new restore is required.
function fieldAction(item, d) {
  const where = `${item.id}${item.restoredId && item.restoredId !== item.id
    ? ` -> ${item.restoredId}` : ''} field ${d.field}: `
    + `${JSON.stringify(d.before ?? null)} -> ${JSON.stringify(d.after ?? null)}`;
  switch (d.kind) {
    case 'identity-remapped':
      return { item: item.id, field: d.field, kind: d.kind,
        evidenceAloneCanUpgrade: false, requiresNewRestore: true,
        action: `${where}. Documenting the identity mapping does NOT upgrade this: remapping is a change. IDENTICAL requires a restore that preserves the original id, then a re-diff showing the same id on both sides. If the platform cannot preserve the id, this item can never score IDENTICAL and the projection for it is unreachable.` };
    case 'scheme-value-migrated':
      return { item: item.id, field: d.field, kind: d.kind,
        evidenceAloneCanUpgrade: false, requiresNewRestore: true,
        action: `${where}. Restore/repair the underlying scheme so the value returns exactly as before (no "(migrated)" suffix), re-export both manifests and re-diff; acceptance is field equality, not an explanation of the migration.` };
    case 'created-reset':
      return { item: item.id, field: d.field, kind: d.kind,
        evidenceAloneCanUpgrade: false, requiresNewRestore: true,
        action: `${where}. A restore that resets Created to restore time cannot be re-labelled identical; IDENTICAL requires a restore path that preserves the original created timestamp, then a re-diff.` };
    case 'field-lost':
      return { item: item.id, field: d.field, kind: d.kind,
        evidenceAloneCanUpgrade: false, requiresNewRestore: true,
        action: `${where}. Recover the lost value in the restored item (re-restore or repair from the source record), then re-diff; acceptance is the restored field equal to the source value.` };
    case 'field-added':
      return { item: item.id, field: d.field, kind: d.kind,
        evidenceAloneCanUpgrade: true, requiresNewRestore: false,
        action: `${where}. Adjudicate with source evidence: record the source value of ${d.field} from before the backup. If it equalled the restored value, a corrected source manifest + re-diff can show identity; if it differed or was absent, the restored item must be repaired/re-restored. Until then this stays CHANGED.` };
    default:
      return { item: item.id, field: d.field, kind: d.kind || 'value-changed',
        evidenceAloneCanUpgrade: false, requiresNewRestore: true,
        action: `${where}. Repair or re-restore so the field equals the source value, then re-diff; acceptance is field equality on a fresh manifest pair.` };
  }
}

function componentPlan(c) {
  const spec = REGISTRY_EVIDENCE[c.component];
  const pointsEarned = round1(c.weight * c.credit);
  const pointsAtStake = round1(c.weight * (1 - c.credit));
  const base = { component: c.component, actualStatus: c.status,
    weight: c.weight, actualCredit: c.credit, pointsEarned, pointsAtStake,
    sourceCount: c.sourceCount ?? null, restoredCount: c.restoredCount ?? null,
    reason: c.reason || null,
    targetStatus: 'IDENTICAL',
    projectedStatusIfEvidenceShowsIdentical:
      c.status === 'IDENTICAL' ? 'IDENTICAL (already actual)' : 'IDENTICAL',
    projectionLabel: PROJECTION_LABEL };
  if (c.status === 'IDENTICAL')
    return { ...base, priority: null, priorityScore: 0, knownDefect: false,
      evidenceNeeded: [], blockers: [],
      note: 'Already IDENTICAL on actual evidence; no points at stake. '
        + 'Retain the manifest pair so the classification stays re-derivable.' };

  const steps = []; const blockers = [];
  if (c.status === 'UNVERIFIED' &&
      (c.sourceCount === null || c.restoredCount === null)) {
    const absent = c.sourceCount === null && c.restoredCount === null
      ? 'both manifests' : c.sourceCount === null
        ? 'the source manifest' : 'the restored manifest';
    steps.push(
      { step: 1, kind: 'capture-source-registry',
        artifact: spec.sourceArtifact,
        acceptance: 'registry present in the source manifest with unique keyed items (an explicit empty list is verified-empty; an absent registry is not)' },
      { step: 2, kind: 'capture-restored-registry',
        artifact: spec.restoredArtifact,
        acceptance: 'registry present in the restored manifest in the identical schema with unique keyed items' },
      { step: 3, kind: 're-diff',
        artifact: `re-run Semantic Recovery Diff over the new manifest pair for ${c.component} (${spec.registry})`,
        acceptance: spec.acceptance });
    blockers.push(`The ${c.component} registry is absent from ${absent}, so `
      + 'this component is UNVERIFIED with zero credit. Capturing it may '
      + 'reveal CHANGED/MISSING items instead of identity — the projected '
      + 'points are conditional on the captured evidence actually matching.');
    if (c.sourceCount === null)
      blockers.push('Retroactivity limit: if no source-side capture exists '
        + 'from before/at backup time, this backup can never prove this '
        + 'component; proof requires a new backup taken with the registry '
        + 'captured, then a restore and re-diff.');
    blockers.push(spec.doesNotProve + '.');
  } else if (c.status === 'UNVERIFIED') {
    steps.push(
      { step: 1, kind: 'fix-item-identity',
        artifact: `${c.component} manifests where every item carries a unique stable id (no unkeyed items, no duplicate ids) on both sides: ${spec.registry}`,
        acceptance: 'diff can identify every item; duplicate/unkeyed items make the component UNVERIFIED fail-closed' },
      { step: 2, kind: 're-diff',
        artifact: `re-run Semantic Recovery Diff over the corrected manifest pair for ${c.component}`,
        acceptance: spec.acceptance });
    blockers.push('The registry was present but its items could not be '
      + 'identified (unkeyed/duplicate), so nothing about this component '
      + 'is proven yet; fixing identity may reveal changed/missing items.');
  } else {
    // CHANGED or MISSING: named defects first, then re-diff acceptance.
    const counts = c.counts || { identical: (c.identical || []).length,
      changed: (c.changed || []).length, missing: (c.missing || []).length,
      extra: (c.extra || []).length };
    let n = 0;
    for (const item of c.changed || [])
      for (const d of item.diffs || [])
        steps.push({ step: ++n, kind: 'resolve-field-diff',
          ...fieldAction(item, d),
          acceptance: 'fresh manifest pair re-diffed with this field equal (or, for identity, the original id preserved)' });
    if (counts.changed > (c.changed || []).length)
      steps.push({ step: ++n, kind: 'resolve-field-diff',
        evidenceAloneCanUpgrade: false, requiresNewRestore: true,
        action: `${counts.changed - (c.changed || []).length} further changed ${c.component} item(s) beyond the listed cap must each be resolved the same way; the cap is a display limit, not a scope limit.`,
        acceptance: spec.acceptance });
    if ((c.missing || []).length || counts.missing)
      steps.push({ step: ++n, kind: 'restore-missing-items',
        items: c.missing || [], missingCount: counts.missing,
        evidenceAloneCanUpgrade: false, requiresNewRestore: true,
        action: `Restore the ${counts.missing} missing ${c.component} item(s) (${(c.missing || []).join(', ') || 'listed in diff'}) into the target with their source ids and fields, then re-diff. Absence after restore is lost recovery, not a documentation gap.`,
        acceptance: 'every source item present after restore with equal fields; missing count zero on re-diff' });
    if ((c.extra || []).length || counts.extra)
      steps.push({ step: ++n, kind: 'resolve-extra-items',
        items: c.extra || [], extraCount: counts.extra,
        evidenceAloneCanUpgrade: true, requiresNewRestore: false,
        action: `Resolve the ${counts.extra} extra restored ${c.component} item(s) (${(c.extra || []).join(', ') || 'listed in diff'}): either source evidence shows they existed before (corrected source manifest + re-diff) or they are restore-invented and must be removed/re-restored. Extra items enlarge the denominator; they cannot be ignored into identity.`,
        acceptance: 'extra count zero on re-diff over a manifest pair whose source side is evidence-backed' });
    steps.push({ step: ++n, kind: 're-diff',
      artifact: `re-run Semantic Recovery Diff over the repaired manifest pair for ${c.component} (${spec.registry})`,
      acceptance: spec.acceptance });
    if (steps.some(s => s.requiresNewRestore))
      blockers.push('At least one defect here cannot be upgraded by '
        + 'evidence or explanation alone; it requires repair or a new '
        + 'restore, then a re-diff. The projection assumes that succeeds.');
  }
  return { ...base, knownDefect: c.status === 'CHANGED' || c.status === 'MISSING',
    priorityScore: round1(pointsAtStake * SEVERITY[c.status]),
    evidenceNeeded: steps, blockers };
}

// What-if scenario: assume the named components' evidence is obtained AND
// shows IDENTICAL. Everything else keeps its actual credit. The result is
// explicitly a projection; it carries no verdict of its own.
export function projectRemediation(diff, assumeComponents = []) {
  assertDiff(diff);
  if (!Array.isArray(assumeComponents))
    throw new Error('assumeComponents must be an array of component names');
  const assumed = [...new Set(assumeComponents)];
  for (const name of assumed)
    if (!DIFF_COMPONENTS.includes(name))
      throw new Error(`unknown component to assume: ${name} `
        + `(expected one of ${DIFF_COMPONENTS.join(', ')})`);
  const hypothetical = diff.components.map(c => ({
    component: c.component,
    status: assumed.includes(c.component) ? 'IDENTICAL' : c.status,
    credit: assumed.includes(c.component) ? 1 : c.credit }));
  const projected = completenessScore(hypothetical);
  const remaining = diff.components
    .filter(c => c.status !== 'IDENTICAL' && !assumed.includes(c.component))
    .map(c => c.component);
  return deepFreeze({
    label: PROJECTION_LABEL,
    statement: PROJECTION_STATEMENT,
    assumedComponents: assumed,
    alreadyIdenticalAssumed: assumed.filter(name =>
      diff.components.find(c => c.component === name)?.status === 'IDENTICAL'),
    actualScore: diff.score,
    actualVerdict: diff.verdict,
    projectedScoreIfEvidenceShowsIdentical: projected.score,
    projectedRangeIfNoRegression: [diff.score, projected.score],
    projectedCompleteIfEvidenceShowsIdentical: projected.complete,
    remainingComponents: remaining,
    note: projected.complete
      ? 'Even a projected 100 is not proof: it becomes actual only when a '
        + 'real re-diff over captured evidence classifies every component '
        + 'IDENTICAL, and a manifest diff alone still does not prove a '
        + 'pure clean/empty Atlassian tenant restore.'
      : 'Remaining components keep their actual status/credit in this '
        + 'projection; the actual verdict is unchanged.',
  });
}

export function remediationPlan(diff, opts = {}) {
  assertDiff(diff);
  const requestedAssume = opts.assumeComponents || [];
  const plans = diff.components.map(componentPlan);
  const ranked = plans.filter(p => p.actualStatus !== 'IDENTICAL')
    .sort((a, b) => b.priorityScore - a.priorityScore
      || b.pointsAtStake - a.pointsAtStake
      || CRITICALITY[a.component] - CRITICALITY[b.component]);
  ranked.forEach((p, i) => { p.priority = i + 1; });
  for (const p of plans) {
    const only = projectRemediation(diff, [p.component]);
    p.projectedScoreIfOnlyThisResolved =
      only.projectedScoreIfEvidenceShowsIdentical;
  }
  // Cumulative ladder in priority order: projected score after each
  // component is resolved (evidence obtained AND identity shown).
  const ladder = []; const assumedSoFar = [];
  for (const p of ranked) {
    assumedSoFar.push(p.component);
    const s = projectRemediation(diff, assumedSoFar);
    ladder.push({ afterResolving: p.component, priority: p.priority,
      pointsAtStake: p.pointsAtStake, label: PROJECTION_LABEL,
      projectedScoreIfEvidenceShowsIdentical:
        s.projectedScoreIfEvidenceShowsIdentical,
      remainingComponents: s.remainingComponents });
  }
  const body = {
    schema: REMEDIATION_SCHEMA,
    label: PROJECTION_LABEL,
    statement: PROJECTION_STATEMENT,
    diffHash: diffHash(diff),
    targetKind: diff.targetKind, origin: diff.origin,
    actual: { score: diff.score, complete: diff.complete,
      verdict: diff.verdict,
      unverifiedComponents: [...diff.unverifiedComponents],
      missingComponents: [...diff.missingComponents] },
    totalPointsAtStake: round1(plans.reduce((s, p) => s + p.pointsAtStake, 0)),
    priorityOrder: ranked.map(p => p.component),
    priorityRationale: 'points at stake (weight x (1 - actual credit)) '
      + 'weighted by known-loss severity (MISSING x1.5, CHANGED x1.25, '
      + 'UNVERIFIED x1), then points, then criticality '
      + '(permission > data > workflow > configuration > user > dependency)',
    knownDefects: ranked.filter(p => p.knownDefect).map(p => p.component),
    components: DIFF_COMPONENTS.map(name =>
      plans.find(p => p.component === name)),
    roadmap: ranked.flatMap(p => p.evidenceNeeded.map(s => ({
      priority: p.priority, component: p.component,
      actualStatus: p.actualStatus, pointsAtStake: p.pointsAtStake,
      projectionLabel: PROJECTION_LABEL, ...s }))),
    ladder,
    requestedScenario: projectRemediation(diff, requestedAssume),
    allResolvedScenario: projectRemediation(diff,
      ranked.map(p => p.component)),
    notProven: [
      'actual recovery completeness beyond the actual score/verdict above',
      ...(diff.targetKind === 'atlassian-tenant' ||
          diff.targetKind === 'vendor-tenant'
        ? [] : ['pure clean/empty Atlassian tenant restore']),
      'that obtaining the named evidence will show identity (it may reveal changed/missing items)',
      'other-organization validation',
    ],
  };
  return deepFreeze({ ...body, planHash: sha256(canonical(body)) });
}

// Verify a plan: internal consistency always; when the diff is supplied,
// the plan must re-derive from it exactly (hash-bound), so raising the
// actual score, stripping the projection label or inflating a projected
// score is detected.
export function remediationPlanOk(plan, diff = null) {
  const fail = reason => ({ ok: false, reason });
  if (!isObj(plan) || plan.schema !== REMEDIATION_SCHEMA)
    return fail('not a recovery remediation plan');
  if (plan.label !== PROJECTION_LABEL || plan.statement !== PROJECTION_STATEMENT)
    return fail('projection label/statement missing or altered: a plan '
      + 'without its PROJECTED — NOT PROVEN label is not acceptable');
  if ('score' in plan || 'complete' in plan || 'verdict' in plan)
    return fail('plan carries top-level score/complete/verdict: projections '
      + 'must not mimic a diff');
  const { planHash, ...body } = plan;
  if (!planHash || sha256(canonical(body)) !== planHash)
    return fail('plan hash mismatch (tampered)');
  if (!isObj(plan.actual) || typeof plan.actual.score !== 'number' ||
      !Array.isArray(plan.components) ||
      plan.components.length !== DIFF_COMPONENTS.length)
    return fail('plan actual/components malformed');
  const atStake = round1(plan.components.reduce(
    (s, c) => s + (c.pointsAtStake || 0), 0));
  if (atStake !== plan.totalPointsAtStake ||
      Math.abs(plan.actual.score + atStake - 100) > 0.25)
    return fail('points at stake do not reconcile with the actual score');
  for (const c of plan.components) {
    if (c.weight !== DIFF_WEIGHTS[c.component] ||
        c.pointsAtStake !== round1(c.weight * (1 - c.actualCredit)) ||
        c.projectionLabel !== PROJECTION_LABEL)
      return fail(`component ${c.component} points/label malformed`);
    if (c.actualStatus === 'UNVERIFIED' && c.actualCredit !== 0)
      return fail(`UNVERIFIED component ${c.component} carries credit`);
  }
  let prev = plan.actual.score;
  for (const rung of plan.ladder || []) {
    if (rung.label !== PROJECTION_LABEL ||
        rung.projectedScoreIfEvidenceShowsIdentical < prev ||
        rung.projectedScoreIfEvidenceShowsIdentical > 100)
      return fail('projection ladder malformed or unlabelled');
    prev = rung.projectedScoreIfEvidenceShowsIdentical;
  }
  if (plan.allResolvedScenario?.label !== PROJECTION_LABEL ||
      plan.allResolvedScenario?.actualScore !== plan.actual.score)
    return fail('all-resolved scenario unlabelled or actual score altered');
  if (diff) {
    try {
      const expected = remediationPlan(diff,
        { assumeComponents: plan.requestedScenario?.assumedComponents || [] });
      if (expected.planHash !== planHash)
        return fail('plan does not re-derive from the supplied diff '
          + '(actual score, evidence, priority or projection altered)');
    } catch (e) { return fail(`diff rejected: ${e.message}`); }
  }
  return { ok: true, actualScore: plan.actual.score,
    totalPointsAtStake: plan.totalPointsAtStake,
    priorityOrder: plan.priorityOrder, label: plan.label };
}
