// Target-80 thorough varied-data validation: remediation-applied v2
// crosses 80 at item level (85.4) while recorded-real v2 stays 66.4
// NOT PROVEN; named scenarios across tiny/empty/small/medium/large/
// unicode/permission-collapse/missing-registry/extra/duplicate/
// dependency-missing data; seeded 200-case mutation sweep invariants;
// monotonic repair; order invariance; certificate over remediated diff.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { semanticRecoveryDiff, diffSummary, diffSummaryOk,
  buildRecoveryCertificate, signRecoveryCertificate,
  verifyRecoveryCertificate } from '../src/core/semantic-recovery-diff.js';
import { recordedRealV2Diff } from '../src/core/recovery-diff-fixture.js';
import { remediatedV2Manifests, runTarget80Scenarios, mutationSweep,
  TARGET80_LABEL } from '../src/core/target80-scenarios.js';
import { generateConnectorKeyPair } from '../src/core/signed-evidence.js';

test('target80: remediated v2 item-level re-diff crosses 80 (85.4), live v2 stays 66.4', () => {
  assert.match(TARGET80_LABEL, /not live evidence/);
  const { source, restored } = remediatedV2Manifests();
  const diff = semanticRecoveryDiff(source, restored);
  assert.equal(diff.score, 85.4);
  assert.ok(diff.score >= 80);
  assert.equal(diff.complete, false);
  assert.match(diff.verdict, /RECOVERY PARTIALLY PROVEN/);
  const byName = Object.fromEntries(diff.components.map(c => [c.component, c]));
  assert.equal(byName.permission.status, 'IDENTICAL');
  assert.equal(byName.permission.sourceCount, 585);
  assert.equal(byName.user.status, 'IDENTICAL');
  assert.equal(byName.user.sourceCount, 40);
  // Untouched v2 blindspots remain visible, not laundered by the score.
  assert.equal(byName.data.counts.missing, 2);
  assert.equal(byName.dependency.counts.missing, 3);
  assert.equal(recordedRealV2Diff().diff.score, 66.4);
});

test('target80: named varied-data scenarios all meet expectations', () => {
  const results = runTarget80Scenarios();
  assert.equal(results.length, 12);
  for (const r of results)
    assert.ok(r.ok, `${r.name}: score ${r.score} complete ${r.complete}`);
  const byName = Object.fromEntries(results.map(r => [r.name, r]));
  assert.equal(byName['tiny-identical'].score, 100);
  assert.equal(byName['verified-empty'].score, 100);
  assert.ok(byName['large-scale'].score >= 80);
  assert.ok(byName['permission-collapse'].score < 80);
  assert.deepEqual(byName['missing-registries-unverified'].unverifiedComponents,
    ['permission', 'workflow', 'user', 'dependency']);
});

test('target80: seeded 200-case mutation sweep invariants', () => {
  const sweep = mutationSweep(200);
  assert.equal(sweep.length, 200);
  for (const { diff } of sweep) {
    assert.ok(diff.score >= 0 && diff.score <= 100);
    if (!diff.complete) assert.ok(diff.score <= 99.9);
    if (diff.unverifiedComponents.length)
      assert.match(diff.verdict, /RECOVERY NOT PROVEN/);
    assert.equal(diffSummaryOk(diffSummary(diff)).ok, true);
  }
  // Deterministic: same seed, same scores.
  assert.deepEqual(mutationSweep(200).map(x => x.diff.score),
    sweep.map(x => x.diff.score));
  // The sweep actually exercises both sides of the 80 line.
  assert.ok(sweep.some(x => x.diff.score >= 80));
  assert.ok(sweep.some(x => x.diff.score < 80));
});

test('target80: monotonic repair — fixing a component never lowers score', () => {
  for (const { source, restored, diff } of mutationSweep(60, 42)) {
    for (const name of ['permission', 'user', 'dependency']) {
      const repaired = structuredClone(restored);
      repaired.components[name] = structuredClone(source.components[name]);
      const after = semanticRecoveryDiff(source, repaired);
      assert.ok(after.score >= diff.score,
        `${name} repair lowered ${diff.score} -> ${after.score}`);
    }
  }
});

test('target80: order invariance and field-order invariance', () => {
  const { source, restored } = remediatedV2Manifests();
  const shuffled = structuredClone(restored);
  for (const component of Object.values(shuffled.components))
    component.items.reverse();
  assert.equal(semanticRecoveryDiff(source, shuffled).score, 85.4);
});

test('target80: certificate binds remediated 85.4, tamper to 100 rejected', () => {
  const { source, restored } = remediatedV2Manifests();
  const diff = semanticRecoveryDiff(source, restored);
  const { publicKey, privateKey } = generateConnectorKeyPair();
  const cert = signRecoveryCertificate(buildRecoveryCertificate({
    diff, sourceManifest: source, restoredManifest: restored,
    issuedAt: new Date().toISOString(), issuer: 'target80 test examiner',
  }), privateKey);
  assert.equal(cert.score, 85.4);
  assert.equal(cert.productionEvidence, false);
  assert.equal(verifyRecoveryCertificate(cert, publicKey).ok, true);
  assert.equal(verifyRecoveryCertificate(
    { ...cert, score: 100, complete: true }, publicKey).ok, false);
});

test('target80: CLI validation pack reports scenarios + sweep', () => {
  const out = JSON.parse(execFileSync('node',
    ['connector/target80-validation.mjs'], { encoding: 'utf8' }));
  assert.match(out.label, /not live evidence/);
  assert.equal(out.recordedRealV2Score, 66.4);
  assert.equal(out.remediatedV2Score, 85.4);
  assert.equal(out.scenarios.length, 12);
  assert.ok(out.scenarios.every(s => s.ok));
  assert.equal(out.sweep.cases, 200);
  assert.ok(out.sweep.atOrAbove80 > 0 && out.sweep.below80 > 0);
});
