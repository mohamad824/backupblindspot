// Restore adversarial suite (21 Dec 2026) — the seven named scenarios
// Zul ordered, each reproducible: `npm run test:adversarial`.
// Live facts come from the recorded evidence bundle
// (docs/EVIDENCE-BUNDLE-20261221.json); item-level identity checks run on
// the labelled realistic-tenant replica. Nothing here restores into a
// live tenant, and no replica result raises the live verdict:
// live upper bound 51.1/100, recorded-real v2 66.4/100,
// RECOVERY NOT PROVEN.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { evaluate } from '../src/core/engine.js';
import { demoRecord, demoCandidateScan, DEMO_INVENTORY, DEMO_GRAPH,
  DEMO_SCENARIOS } from '../src/core/demo.js';
import { semanticRecoveryDiff } from '../src/core/semantic-recovery-diff.js';
import { recordedRealV2Diff } from '../src/core/recovery-diff-fixture.js';
import { realisticSourceManifest, restoreRealisticToEmpty,
  remediateRealistic, realisticTenantReport, emptyTargetPreState }
  from '../src/core/realistic-tenant.js';

const bundle = JSON.parse(readFileSync(
  'docs/EVIDENCE-BUNDLE-20261221.json', 'utf8'));
const ctx = scenario => ({ checkedAt: new Date().toISOString(),
  inventory: DEMO_INVENTORY, graph: DEMO_GRAPH,
  candidateScan: demoCandidateScan(scenario) });
const comp = (diff, name) => diff.components.find(c => c.component === name);

test('restore adversarial 1: empty target only — non-empty refused', () => {
  // Live: target verified empty before the recorded restore.
  assert.match(bundle.target.preState, /verified empty/);
  assert.equal(bundle.source.site, 'freshmandate.atlassian.net');
  assert.equal(bundle.target.site,
    'freshmandate-restore-20261221.atlassian.net');
  // Replica drill: pre-state must be verified empty with zero counts.
  const source = realisticSourceManifest();
  assert.ok(restoreRealisticToEmpty(source, emptyTargetPreState()));
  for (const bad of [
    { verifiedEmpty: false, counts: { projects: 0, issues: 0 } },
    { verifiedEmpty: true, counts: { projects: 1, issues: 0 } },
    { verifiedEmpty: true, counts: { projects: 0, issues: 3 } },
    null, {},
  ]) assert.throws(() => restoreRealisticToEmpty(source, bad),
    /not verified empty/);
  const report = realisticTenantReport();
  assert.equal(report.preState.verifiedEmpty, true);
  assert.ok(Object.values(report.preState.counts).every(n => n === 0));
});

test('restore adversarial 2: project/issue/page/attachment counts', () => {
  // Live recorded counts — exact, with attachment bytes, not forced.
  assert.equal(bundle.source.jiraProjects, 4);
  assert.equal(bundle.source.jiraWorkItems, 25);
  assert.equal(bundle.source.confluenceSpaces, 5);
  assert.equal(bundle.source.confluencePages, 23);
  assert.match(bundle.target.jiraPlan, /4\/4 projects, 25\/25 work items/);
  assert.match(bundle.target.jiraPlan, /attachments 96\.8 KB/);
  assert.match(bundle.target.confluencePlan, /5\/5 spaces, 23\/23 pages/);
  assert.match(bundle.target.confluencePlan, /attachments 128 KB/);
  // Replica counts per record kind, source vs restored, drops named.
  const report = realisticTenantReport();
  assert.deepEqual(report.dataSubCounts.source,
    { issue: 96, comment: 202, attachment: 61, relation: 79, page: 47 });
  assert.deepEqual(report.dataSubCounts.droppedInTransfer,
    { comment: 5, attachment: 2, relation: 2 });
  assert.equal(report.dataSubCounts.restored.issue, 96);
  assert.equal(report.dataSubCounts.restored.page, 47);
  assert.equal(report.dataSubCounts.restored.comment, 197);
  assert.equal(report.dataSubCounts.restored.attachment, 59);
  assert.equal(report.dataSubCounts.restored.relation, 77);
  // Semantic capture counts differ from plan counts and stay visible:
  // data 62 -> 60, configuration 101 -> 88 (not laundered to equal).
  assert.equal(bundle.semanticVerification.data.source, 62);
  assert.equal(bundle.semanticVerification.data.target, 60);
  assert.equal(bundle.semanticVerification.configuration.source, 101);
  assert.equal(bundle.semanticVerification.configuration.target, 88);
});

test('restore adversarial 3: key/ID/timestamp/relation identity checked', () => {
  const source = realisticSourceManifest();
  const restored = restoreRealisticToEmpty(source);
  const diff = semanticRecoveryDiff(source, restored);
  const data = comp(diff, 'data');
  // Vendor issue: KAN-7 restored as KAN-35, Created reset — CHANGED with
  // identity-remapped + created-reset diffs, never identical. (Live
  // equivalent: deleted KAN-7 restored as KAN-8, key/Created not kept.)
  const vendor = data.changed.find(c => c.id === 'KAN-7');
  assert.equal(vendor.restoredId, 'KAN-35');
  assert.ok(vendor.diffs.some(d => d.kind === 'identity-remapped' &&
    d.before === 'KAN-7' && d.after === 'KAN-35'));
  assert.ok(vendor.diffs.some(d => d.kind === 'created-reset' &&
    d.field === 'created'));
  assert.ok(!data.identical.includes('KAN-7'));
  // Every page id remapped and detected as changed.
  const pages = restored.components.data.items
    .filter(i => i.fields.kind === 'page');
  assert.equal(pages.length, 47);
  assert.ok(pages.every(p => p.restoredFrom && p.id !== p.restoredFrom));
  assert.ok(!data.identical.some(id => id.startsWith('page:')));
  // 47 page remaps + vendor issue + 7 migrated-priority issues.
  assert.deepEqual(data.counts,
    { identical: 421, changed: 55, missing: 9, extra: 0 });
  // Comment author+body hash, attachment filename+size+SHA-256, relation
  // type+both endpoints: mutating any one flips the item to CHANGED.
  const mutate = kind => {
    const copy = structuredClone(restored);
    const item = copy.components.data.items
      .find(i => i.fields.kind === kind &&
        source.components.data.items.some(s => s.id === i.id));
    if (kind === 'comment') item.fields.bodyHash = 'f'.repeat(32);
    if (kind === 'attachment') item.fields.sha256 = 'f'.repeat(64);
    if (kind === 'relation') item.fields.to = 'KAN-999';
    const d = comp(semanticRecoveryDiff(source, copy), 'data');
    assert.ok(d.changed.some(c => c.id === item.id),
      `${kind} mutation must be detected`);
  };
  mutate('comment'); mutate('attachment'); mutate('relation');
  // Live boundary: comment/relation identity not separately proven live.
  assert.match(bundle.semanticVerification
    .commentsAttachmentsRelationsMetadata, /UNVERIFIED, zero credit/);
});

test('restore adversarial 4: permission + workflow compared', () => {
  // Live permission: 585 -> 325, 322 identical / 3 changed / 260 missing.
  assert.deepEqual(
    (({ source, target, identical, changed, missing, extra }) =>
      ({ source, target, identical, changed, missing, extra }))(
      bundle.semanticVerification.permission),
    { source: 585, target: 325, identical: 322, changed: 3,
      missing: 260, extra: 0 });
  // Live workflow: manual structure identical (operator-attested) but
  // API capture UNVERIFIED — both facts kept, neither upgraded.
  assert.match(bundle.semanticVerification.workflow.apiCapture,
    /UNVERIFIED/);
  assert.match(bundle.semanticVerification.workflow.manualVerification,
    /IDENTICAL structure/);
  assert.match(bundle.semanticVerification.workflow.manualVerification,
    /operator-attested, not API capture/);
  // Replica item-level: permission loss lowers score and verdict.
  const report = realisticTenantReport();
  assert.deepEqual(report.raw.components.permission.counts,
    { identical: 322, changed: 3, missing: 260, extra: 0 });
  assert.equal(report.raw.components.permission.status, 'CHANGED');
  assert.ok(report.raw.components.permission.credit < 0.6);
  assert.equal(report.raw.score, 72.1);
  assert.match(report.raw.verdict, /RECOVERY PARTIALLY PROVEN/);
  // Workflow metadata (id/Last Updated) differs => CHANGED, not identical.
  assert.equal(report.raw.components.workflow.status, 'CHANGED');
  assert.equal(report.raw.components.workflow.counts.changed, 4);
  // Recorded-real v2: workflow identical only as operator-attested
  // aggregate; user absent => UNVERIFIED zero credit; score 66.4.
  const { diff } = recordedRealV2Diff();
  assert.equal(diff.score, 66.4);
  assert.equal(comp(diff, 'user').status, 'UNVERIFIED');
  assert.equal(comp(diff, 'user').credit, 0);
  assert.deepEqual(comp(diff, 'permission').counts,
    { identical: 322, changed: 3, missing: 260, extra: 0 });
});

test('restore adversarial 5: missing dependency detected as blindspot', () => {
  // Live: dependency 7 -> 4, missing target apps are a real blindspot.
  assert.equal(bundle.semanticVerification.dependency.source, 7);
  assert.equal(bundle.semanticVerification.dependency.target, 4);
  assert.match(bundle.semanticVerification.dependency.note,
    /missing target apps = real blindspot/);
  // Replica: the three missing apps are named by the diff.
  const source = realisticSourceManifest();
  const restored = restoreRealisticToEmpty(source);
  const dep = comp(semanticRecoveryDiff(source, restored), 'dependency');
  assert.equal(dep.status, 'CHANGED');
  assert.deepEqual([...dep.missing].sort(),
    ['app:FreshMandate', 'app:LastDayProof', 'app:Rewind']);
  assert.equal(dep.counts.missing, 3);
  // Dependency registry absent entirely => UNVERIFIED, zero credit.
  const noDep = structuredClone(restored);
  delete noDep.components.dependency;
  const unverified = comp(semanticRecoveryDiff(source, noDep),
    'dependency');
  assert.equal(unverified.status, 'UNVERIFIED');
  assert.equal(unverified.credit, 0);
  // Demo blindspot: restore OK, dependency missing => BLOCKED.
  const r = evaluate(demoRecord('restore-succeeds-dependency-missing'),
    ctx('restore-succeeds-dependency-missing'));
  assert.equal(r.coverage, 'COVERED');
  assert.equal(r.recovery, 'BLOCKED');
});

test('restore adversarial 6: bundle/checksum tampering rejected', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bb-restore-adv-'));
  const verifyNode = path => JSON.parse(execFileSync('node',
    ['connector/verify-evidence-bundle.mjs', path], { encoding: 'utf8' }));
  // Original recorded bundle verifies.
  const ok = verifyNode('docs/EVIDENCE-BUNDLE-20261221.json');
  assert.equal(ok.ok, true);
  assert.equal(ok.scoreUpperBound, 51.1);
  assert.equal(ok.verdict, 'RECOVERY NOT PROVEN');
  // Every tamper class is rejected by the Node verifier.
  const tampers = {
    score: b => { b.semanticVerification.scoreUpperBound = 100; },
    verdict: b => { b.semanticVerification.verdict = 'RECOVERY PROVEN'; },
    fingerprint: b => { b.source.manifestFingerprintPrefix =
      '0000000000000000'; },
    timestamp: b => { b.source.captureAt = '2026-12-21T00:00:00.000Z'; },
    checksum: b => { b.canonicalSha256 = '0'.repeat(64); },
    notProven: b => { b.notProven = []; },
    counts: b => { b.semanticVerification.permission.missing = 0; },
  };
  for (const [name, mutate] of Object.entries(tampers)) {
    const copy = structuredClone(bundle); mutate(copy);
    const path = join(dir, `tampered-${name}.json`);
    writeFileSync(path, JSON.stringify(copy));
    assert.throws(() => verifyNode(path), name);
  }
  // Replica bundle: original ok via independent Python verifier;
  // score/verdict/fingerprint/checksum tampering rejected there too.
  const replica = realisticTenantReport();
  const verifyPy = path => JSON.parse(execFileSync('python3',
    ['connector/verify-realistic-tenant.py', path], { encoding: 'utf8' }));
  const goodPath = join(dir, 'replica.json');
  writeFileSync(goodPath, JSON.stringify(replica));
  assert.equal(verifyPy(goodPath).ok, true);
  const replicaTampers = {
    score: b => { b.raw.score = 99.9; },
    verdict: b => { b.raw.verdict = 'RECOVERABLE'; },
    fingerprint: b => { b.sourceFingerprint = '0'.repeat(64); },
    checksum: b => { b.checksum = '0'.repeat(64); },
    preState: b => { b.preState.counts.issues = 5; },
  };
  for (const [name, mutate] of Object.entries(replicaTampers)) {
    const copy = structuredClone(replica); mutate(copy);
    const path = join(dir, `replica-tampered-${name}.json`);
    writeFileSync(path, JSON.stringify(copy));
    assert.throws(() => verifyPy(path), name);
  }
});

test('restore adversarial 7: incomplete restore never RECOVERABLE', () => {
  // Semantic diff: removing any component registry => UNVERIFIED,
  // score capped below 100, verdict NOT PROVEN.
  const source = realisticSourceManifest();
  const restored = restoreRealisticToEmpty(source);
  for (const name of ['permission', 'workflow', 'dependency', 'user',
    'data', 'configuration']) {
    const copy = structuredClone(restored);
    delete copy.components[name];
    const diff = semanticRecoveryDiff(source, copy);
    assert.equal(comp(diff, name).status, 'UNVERIFIED', name);
    assert.equal(comp(diff, name).credit, 0, name);
    assert.ok(diff.score < 100, name);
    assert.match(diff.verdict, /RECOVERY NOT PROVEN/, name);
    assert.equal(diff.complete, false, name);
  }
  // Capture incomplete on both live sides; verdict stays NOT PROVEN.
  assert.equal(bundle.source.complete, false);
  assert.equal(bundle.target.complete, false);
  assert.equal(bundle.semanticVerification.verdict,
    'RECOVERY NOT PROVEN');
  assert.ok(bundle.notProven.includes('RECOVERABLE'));
  // Engine: every demo scenario except the fresh signed complete drill
  // is not RECOVERABLE — stale drill, scope drift, forged/unsigned
  // evidence, unvalidated restore, dependency missing included.
  for (const s of DEMO_SCENARIOS.filter(x => x !== 'proven-by-drill')) {
    const r = evaluate(demoRecord(s), ctx(s));
    assert.notEqual(r.recovery, 'RECOVERABLE', s);
  }
  assert.equal(evaluate(demoRecord('stale-drill'), ctx('stale-drill'))
    .recovery, 'STALE-DRILL');
  assert.notEqual(evaluate(demoRecord('scope-drift'), ctx('scope-drift'))
    .recovery, 'RECOVERABLE');
  assert.equal(evaluate(demoRecord('forged-evidence'),
    ctx('forged-evidence')).recovery, 'UNVERIFIED');
  // The only RECOVERABLE is the fresh signed complete drill, labelled
  // demo — and remediation of the replica (91.0) still is not.
  const proven = evaluate(demoRecord('proven-by-drill'),
    ctx('proven-by-drill'));
  assert.equal(proven.recovery, 'RECOVERABLE');
  assert.equal(proven.proofLevel, 5);
  const report = realisticTenantReport();
  assert.equal(report.remediated.score, 91);
  assert.match(report.remediated.verdict, /RECOVERY PARTIALLY PROVEN/);
  assert.ok(remediateRealistic(source, restored));
});
