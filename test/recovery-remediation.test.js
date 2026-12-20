// Recovery Remediation / What-If engine: exact evidence per component,
// points at stake, priority roadmap, PROJECTED — NOT PROVEN what-if
// scores. The actual score/verdict must never move, a projection must
// never be passable as a diff/summary/certificate, and tampering with a
// plan (raising actual, stripping the label, inflating projected) must
// be detected. Recorded-real fixture stays 27/100 RECOVERY NOT PROVEN.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { semanticRecoveryDiff, diffSummary, diffSummaryOk,
  buildRecoveryCertificate, DIFF_COMPONENTS }
  from '../src/core/semantic-recovery-diff.js';
import { recordedRealDiff } from '../src/core/recovery-diff-fixture.js';
import { remediationPlan, projectRemediation, remediationPlanOk,
  PROJECTION_LABEL } from '../src/core/recovery-remediation.js';

const comp = items => ({ present: true, items });
const fullManifest = (overrides = {}, meta = {}) => ({
  label: meta.label || 'manifest', targetKind: meta.targetKind || 'isolated-empty',
  origin: meta.origin || 'synthetic-test',
  components: Object.fromEntries(DIFF_COMPONENTS.map(name => [name,
    comp(overrides[name] ?? [{ id: `${name}-1`, fields: { name } }])])),
});
const byName = plan => Object.fromEntries(
  plan.components.map(c => [c.component, c]));
const deepFreeze = v => { if (v && typeof v === 'object') {
  for (const x of Object.values(v)) deepFreeze(x); Object.freeze(v); } return v; };

test('recorded-real plan: actual 27 NOT PROVEN, 73 at stake, priority + ladder', () => {
  const { diff } = recordedRealDiff();
  const plan = remediationPlan(diff);
  assert.equal(plan.label, PROJECTION_LABEL);
  assert.equal(plan.actual.score, 27);
  assert.equal(plan.actual.complete, false);
  assert.match(plan.actual.verdict, /RECOVERY NOT PROVEN/);
  assert.equal(plan.totalPointsAtStake, 73);
  const c = byName(plan);
  assert.deepEqual([c.data.pointsEarned, c.data.pointsAtStake], [27, 3]);
  assert.deepEqual([c.permission.pointsAtStake, c.workflow.pointsAtStake,
    c.configuration.pointsAtStake, c.user.pointsAtStake,
    c.dependency.pointsAtStake], [20, 15, 15, 10, 10]);
  assert.deepEqual(plan.priorityOrder,
    ['permission', 'workflow', 'configuration', 'user', 'dependency', 'data']);
  assert.deepEqual(plan.knownDefects, ['data']);
  assert.deepEqual(plan.ladder.map(r =>
    r.projectedScoreIfEvidenceShowsIdentical), [47, 62, 77, 87, 97, 100]);
  assert.ok(plan.ladder.every(r => r.label === PROJECTION_LABEL));
  assert.equal(plan.allResolvedScenario.projectedScoreIfEvidenceShowsIdentical, 100);
  assert.equal(plan.allResolvedScenario.actualScore, 27);
  assert.match(plan.allResolvedScenario.note, /not proof/);
  assert.equal(remediationPlanOk(plan, diff).ok, true);
  // Roadmap is priority-ordered and every step carries the label.
  assert.ok(plan.roadmap.every(s => s.projectionLabel === PROJECTION_LABEL));
  assert.deepEqual([...new Set(plan.roadmap.map(s => s.component))],
    plan.priorityOrder);
});

test('evidence needed is exact per component (UNVERIFIED registry capture)', () => {
  const plan = remediationPlan(recordedRealDiff().diff);
  const c = byName(plan);
  const perm = c.permission;
  assert.equal(perm.actualStatus, 'UNVERIFIED');
  assert.deepEqual(perm.evidenceNeeded.map(s => s.kind),
    ['capture-source-registry', 'capture-restored-registry', 're-diff']);
  assert.match(perm.evidenceNeeded[0].artifact, /permission manifest.*scheme\/grant\/role-actor/);
  assert.match(perm.evidenceNeeded[2].acceptance, /equal permission and holder/);
  assert.ok(perm.blockers.some(b => /Retroactivity limit/.test(b) &&
    /new backup/.test(b)));
  assert.ok(perm.blockers.some(b => /negative-access/.test(b)));
  assert.ok(c.user.blockers.some(b => /log in does not prove/.test(b)));
  assert.ok(c.dependency.evidenceNeeded[0].artifact
    .includes('app/automation/integration/IdP'));
  // Every unverified component names source + restored capture + re-diff.
  for (const name of plan.actual.unverifiedComponents)
    assert.equal(c[name].evidenceNeeded.length, 3, name);
});

test('data defects: field actions, identity remap cannot upgrade by evidence', () => {
  const plan = remediationPlan(recordedRealDiff().diff);
  const data = byName(plan).data;
  const byKind = Object.fromEntries(
    data.evidenceNeeded.map(s => [s.kind, s]));
  assert.match(byKind['scheme-value-migrated'].action, /SVS2-4.*Low \(migrated\)/);
  assert.equal(byKind['scheme-value-migrated'].requiresNewRestore, true);
  assert.match(byKind['field-added'].action, /resolution.*Adjudicate/);
  assert.equal(byKind['field-added'].evidenceAloneCanUpgrade, true);
  assert.match(byKind['identity-remapped'].action, /851971 -> 5439504/);
  assert.match(byKind['identity-remapped'].action,
    /does NOT upgrade|can never score IDENTICAL/);
  assert.equal(byKind['identity-remapped'].evidenceAloneCanUpgrade, false);
  assert.ok(data.blockers.some(b => /cannot be upgraded by evidence/.test(b)));
});

test('what-if subsets: projected math, range, remaining, unknown rejected', () => {
  const { diff } = recordedRealDiff();
  const one = projectRemediation(diff, ['permission']);
  assert.equal(one.label, PROJECTION_LABEL);
  assert.equal(one.actualScore, 27);
  assert.equal(one.projectedScoreIfEvidenceShowsIdentical, 47);
  assert.deepEqual(one.projectedRangeIfNoRegression, [27, 47]);
  assert.equal(one.projectedCompleteIfEvidenceShowsIdentical, false);
  assert.deepEqual(one.remainingComponents,
    ['data', 'configuration', 'workflow', 'user', 'dependency']);
  const none = projectRemediation(diff, []);
  assert.equal(none.projectedScoreIfEvidenceShowsIdentical, 27);
  assert.throws(() => projectRemediation(diff, ['bogus']), /unknown component/);
  assert.throws(() => remediationPlan(diff, { assumeComponents: ['x'] }),
    /unknown component/);
  // Assuming an already-identical component is a labelled no-op.
  const identical = semanticRecoveryDiff(fullManifest(), fullManifest());
  const noop = projectRemediation(identical, ['data']);
  assert.deepEqual(noop.alreadyIdenticalAssumed, ['data']);
  assert.equal(noop.projectedScoreIfEvidenceShowsIdentical, 100);
  assert.equal(noop.actualScore, 100);
});

test('projection cannot label anything proven (no diff/summary/cert mimicry)', () => {
  const { source, restored, diff } = recordedRealDiff();
  const plan = remediationPlan(diff, { assumeComponents: DIFF_COMPONENTS });
  assert.equal(plan.requestedScenario.projectedScoreIfEvidenceShowsIdentical, 100);
  // No top-level diff-shaped keys; actual stays 27 / NOT PROVEN.
  for (const k of ['score', 'complete', 'verdict']) assert.ok(!(k in plan), k);
  assert.equal(plan.actual.score, 27);
  assert.match(plan.actual.verdict, /RECOVERY NOT PROVEN/);
  // Plan and scenario are rejected as diff summaries.
  assert.equal(diffSummaryOk(plan).ok, false);
  assert.equal(diffSummaryOk(plan.requestedScenario).ok, false);
  assert.equal(diffSummaryOk(diffSummary(plan)).ok, false);
  // A plan cannot be certified, and a real certificate carries no projection.
  assert.throws(() => buildRecoveryCertificate({ diff: plan,
    sourceManifest: source, restoredManifest: restored,
    issuedAt: new Date().toISOString() }));
  const cert = buildRecoveryCertificate({ diff, sourceManifest: source,
    restoredManifest: restored, issuedAt: new Date().toISOString() });
  assert.equal(cert.score, 27);
  assert.ok(!JSON.stringify(cert).includes('projected'));
  // Components inside the plan keep ACTUAL status/credit.
  assert.equal(byName(plan).permission.actualStatus, 'UNVERIFIED');
  assert.equal(byName(plan).permission.actualCredit, 0);
});

test('tamper: raising actual, stripping label, inflating projected all fail', () => {
  const { diff } = recordedRealDiff();
  const plan = remediationPlan(diff, { assumeComponents: ['permission'] });
  assert.equal(remediationPlanOk(plan, diff).ok, true);
  const raised = structuredClone(plan); raised.actual.score = 100;
  raised.actual.complete = true;
  assert.equal(remediationPlanOk(raised, diff).ok, false);
  assert.equal(remediationPlanOk(raised).ok, false);
  const unlabelled = structuredClone(plan); delete unlabelled.label;
  assert.equal(remediationPlanOk(unlabelled, diff).ok, false);
  const inflated = structuredClone(plan);
  inflated.requestedScenario.projectedScoreIfEvidenceShowsIdentical = 100;
  assert.equal(remediationPlanOk(inflated, diff).ok, false);
  const relabelled = structuredClone(plan);
  relabelled.actual.verdict = 'RECOVERY PROVEN';
  assert.equal(remediationPlanOk(relabelled, diff).ok, false);
  const mimic = structuredClone(plan); mimic.score = 100; mimic.complete = true;
  assert.equal(remediationPlanOk(mimic, diff).ok, false);
  // A plan bound to a different diff does not verify against this one.
  const other = remediationPlan(semanticRecoveryDiff(
    fullManifest(), fullManifest()));
  assert.equal(remediationPlanOk(other, diff).ok, false);
});

test('invalid/inflated diff input is refused; input diff never mutated', () => {
  const { diff } = recordedRealDiff();
  const inflated = structuredClone(diff); inflated.score = 100;
  inflated.complete = true;
  assert.throws(() => remediationPlan(inflated), /invalid diff/);
  const verdictFlip = structuredClone(diff);
  verdictFlip.verdict = 'RECOVERY PROVEN';
  assert.throws(() => remediationPlan(verdictFlip), /verdict inconsistent/);
  assert.throws(() => remediationPlan({ schema: 'x' }), /requires a Semantic/);
  const frozen = deepFreeze(structuredClone(diff));
  const before = JSON.stringify(frozen);
  const plan = remediationPlan(frozen, { assumeComponents: ['data'] });
  assert.equal(JSON.stringify(frozen), before);
  assert.equal(plan.actual.score, 27);
  assert.ok(Object.isFrozen(plan) && Object.isFrozen(plan.components));
});

test('missing/extra/duplicate components get their own evidence paths', () => {
  const source = fullManifest({
    permission: [{ id: 'scheme-1', fields: { name: 'scheme-1' } }],
    data: [{ id: 'A-1', fields: {} }, { id: 'A-2', fields: {} }],
    user: [{ id: 'u1', fields: {} }, { id: 'u1', fields: {} }] });
  const restored = fullManifest({
    permission: [],
    data: [{ id: 'A-1', fields: {} }, { id: 'A-9', fields: {} }] });
  const plan = remediationPlan(semanticRecoveryDiff(source, restored));
  const c = byName(plan);
  assert.equal(c.permission.actualStatus, 'MISSING');
  assert.equal(c.permission.pointsAtStake, 20);
  assert.equal(plan.priorityOrder[0], 'permission'); // known loss x1.5
  assert.ok(c.permission.evidenceNeeded.some(s =>
    s.kind === 'restore-missing-items' && /scheme-1/.test(s.action)));
  assert.ok(c.data.evidenceNeeded.some(s =>
    s.kind === 'restore-missing-items' && /A-2/.test(s.action)));
  assert.ok(c.data.evidenceNeeded.some(s =>
    s.kind === 'resolve-extra-items' && /A-9/.test(s.action)));
  assert.equal(c.user.actualStatus, 'UNVERIFIED');
  assert.deepEqual(c.user.evidenceNeeded.map(s => s.kind),
    ['fix-item-identity', 're-diff']);
  assert.equal(remediationPlanOk(plan,
    semanticRecoveryDiff(source, restored)).ok, true);
});

test('identical diff: empty roadmap, zero at stake, actual 100 stands', () => {
  const diff = semanticRecoveryDiff(fullManifest(), fullManifest());
  const plan = remediationPlan(diff);
  assert.equal(plan.actual.score, 100);
  assert.equal(plan.totalPointsAtStake, 0);
  assert.deepEqual(plan.priorityOrder, []);
  assert.deepEqual(plan.roadmap, []);
  assert.deepEqual(plan.ladder, []);
  assert.ok(plan.components.every(c => c.priority === null &&
    c.evidenceNeeded.length === 0));
  assert.equal(remediationPlanOk(plan, diff).ok, true);
});

test('CLI: recorded-real JSON + text, assume subset, invalid assume fails', () => {
  const out = JSON.parse(execFileSync('node',
    ['connector/recovery-remediation.mjs', '--recorded-real',
     '--assume', 'permission,workflow'], { encoding: 'utf8' }));
  assert.match(out.label, /recorded-real/);
  assert.equal(out.plan.actual.score, 27);
  assert.equal(out.plan.requestedScenario
    .projectedScoreIfEvidenceShowsIdentical, 62);
  assert.equal(out.planCheck.ok, true);
  const text = execFileSync('node',
    ['connector/recovery-remediation.mjs', '--recorded-real', '--text'],
    { encoding: 'utf8' });
  assert.match(text, /ACTUAL score 27\/100 — RECOVERY NOT PROVEN/);
  assert.match(text, /PROJECTED — NOT PROVEN/);
  assert.match(text, /#1 permission/);
  assert.throws(() => execFileSync('node',
    ['connector/recovery-remediation.mjs', '--recorded-real',
     '--assume', 'bogus'], { encoding: 'utf8', stdio: 'pipe' }));
  // Diff CLI --remediation: plan beside diff, certificate unchanged.
  const withPlan = JSON.parse(execFileSync('node',
    ['connector/semantic-recovery-diff.mjs', '--recorded-real',
     '--remediation', '--assume', 'permission'], { encoding: 'utf8' }));
  assert.equal(withPlan.diff.score, 27);
  assert.equal(withPlan.certificate.score, 27);
  assert.ok(!JSON.stringify(withPlan.certificate).includes('projected'));
  assert.equal(withPlan.remediation.actual.score, 27);
  assert.equal(withPlan.remediation.requestedScenario
    .projectedScoreIfEvidenceShowsIdentical, 47);
});

test('resolver + UI wiring carry the labelled plan, no new scopes', () => {
  const index = readFileSync('src/index.js', 'utf8');
  const frontend = readFileSync('src/frontend/index.jsx', 'utf8');
  const manifest = readFileSync('manifest.yml', 'utf8');
  assert.match(index, /remediationPlan\(diff\)/);
  assert.match(frontend, /Recovery Remediation \/ What-If — PROJECTED — NOT PROVEN/);
  assert.match(frontend, /Actual score stays/);
  assert.ok(!/recovery-remediation|what-if/i.test(manifest),
    'remediation must not add manifest scopes/modules');
});
