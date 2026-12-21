// Proven narrow-scope operator drill: the engine reaches RECOVERABLE
// 23/23 proof 5 for the explicit PRV1/PRV operator drill dataset scope
// only — labelled operator drill, productionEvidence=false, full live
// tenant still 69.5/100 RECOVERY NOT PROVEN. Tampering fails both
// verifiers (checksum, and re-evaluation even with a fixed checksum),
// a non-empty target is refused, and widening the inventory beyond
// the drill scope breaks the verdict (scope binding, no tenant claim).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { runProvenScopeDrill, DRILL_LABEL }
  from '../connector/proven-scope-drill.mjs';
import { verifyProvenScopeDrill }
  from '../connector/verify-proven-scope-drill.mjs';
import { canonical, evaluate, sha256, verifyReceipt }
  from '../src/core/engine.js';

const tmpOut = () => mkdtempSync(join(tmpdir(), 'bb-proven-scope-'));
const pyVerify = path => {
  try {
    return JSON.parse(execFileSync('python3',
      ['connector/verify-proven-scope-drill.py', path], { encoding: 'utf8' }));
  } catch (e) { return JSON.parse(e.stdout); }
};

test('proven-scope drill: RECOVERABLE 23/23 proof 5 for PRV1/PRV scope only', () => {
  const outDir = tmpOut();
  const bundle = runProvenScopeDrill({ outDir });
  assert.equal(bundle.verdict.coverage, 'COVERED');
  assert.equal(bundle.verdict.recovery, 'RECOVERABLE');
  assert.equal(bundle.verdict.overall, 'RECOVERABLE — PROVEN BY DRILL');
  assert.equal(bundle.verdict.proofLevel, 5);
  assert.equal(bundle.verdict.passed, 23);
  assert.equal(bundle.verdict.total, 23);
  assert.deepEqual(bundle.verdict.failedRules, []);
  assert.ok(bundle.verdict.rules.every(r => r.pass));
  assert.equal(bundle.semanticDiff.score, 100);
  assert.equal(bundle.semanticDiff.complete, true);
  assert.ok(bundle.semanticDiff.components
    .every(c => c.status === 'IDENTICAL'));
  assert.deepEqual(bundle.counts.before, bundle.counts.after);
  assert.equal(bundle.counts.after.projects, 1);
  assert.equal(bundle.counts.after.spaces, 1);
  assert.ok(bundle.measured.rtoHours > 0 &&
    bundle.measured.rtoHours <= bundle.targets.rtoHours);
  assert.ok(bundle.measured.rpoHours >= 0 &&
    bundle.measured.rpoHours <= bundle.targets.rpoHours);
  assert.equal(verifyReceipt(bundle.receipt), true);
  assert.equal(bundle.receipt.overall, 'RECOVERABLE — PROVEN BY DRILL');
  // Honest labels: operator drill, never production, never demo,
  // full live tenant explicitly still NOT PROVEN.
  assert.equal(bundle.label, DRILL_LABEL);
  assert.match(bundle.label, /operator drill dataset/);
  assert.match(bundle.label, /not live tenant data/);
  assert.match(bundle.label, /not Atlassian\/vendor restore/);
  assert.equal(bundle.productionEvidence, false);
  assert.deepEqual(bundle.scope.projects, ['PRV1']);
  assert.deepEqual(bundle.scope.spaces, ['PRV']);
  assert.equal(bundle.fullTenant.score, 69.5);
  assert.equal(bundle.fullTenant.verdict, 'RECOVERY NOT PROVEN');
  assert.notEqual(bundle.record.environment, 'demo');
  assert.ok(!bundle.record.demo);
  assert.ok(!JSON.stringify(bundle).includes('PRIVATE KEY'),
    'private key must never be stored in the bundle');
  // Engine re-evaluation from the bundle alone reproduces the verdict.
  const again = evaluate(bundle.record, bundle.ctx);
  assert.equal(again.recovery, 'RECOVERABLE');
  assert.equal(again.passed, 23);
  assert.ok(again.audits.every(a => a.trustLevel === 'operator-drill'));
  // Both verifiers accept the freshly generated bundle.
  const path = join(outDir, 'evidence-bundle.json');
  assert.equal(verifyProvenScopeDrill(path).ok, true);
  assert.equal(pyVerify(path).ok, true);
});

test('proven-scope drill: tampered bundle/verdict fails Node and Python verifiers', () => {
  const outDir = tmpOut();
  runProvenScopeDrill({ outDir });
  const path = join(outDir, 'evidence-bundle.json');
  const original = JSON.parse(readFileSync(path, 'utf8'));
  // Tamper 1: downgrade the verdict, checksum left stale.
  const stale = structuredClone(original);
  stale.verdict.recovery = 'PARTIAL';
  stale.verdict.overall = 'COVERED — RECOVERY NOT PROVEN';
  writeFileSync(path, JSON.stringify(stale, null, 2));
  assert.equal(verifyProvenScopeDrill(path).ok, false);
  assert.equal(pyVerify(path).ok, false);
  // Tamper 2: inflate measured RTO beyond target AND fix the checksum.
  // Re-evaluation / independent checks must still refuse it.
  const fixed = structuredClone(original);
  fixed.measured.rtoHours = 99;
  const { checksum, ...body } = fixed;
  fixed.checksum = sha256(canonical(body));
  writeFileSync(path, JSON.stringify(fixed, null, 2));
  const nodeResult = verifyProvenScopeDrill(path);
  assert.equal(nodeResult.ok, false);
  assert.ok(nodeResult.problems.some(p => /RTO/.test(p)),
    nodeResult.problems.join('; '));
  assert.equal(pyVerify(path).ok, false);
  // Tamper 3: relabel as production evidence, checksum fixed.
  const relabelled = structuredClone(original);
  relabelled.productionEvidence = true;
  const { checksum: _c, ...rbody } = relabelled;
  relabelled.checksum = sha256(canonical(rbody));
  writeFileSync(path, JSON.stringify(relabelled, null, 2));
  assert.equal(verifyProvenScopeDrill(path).ok, false);
  assert.equal(pyVerify(path).ok, false);
});

test('proven-scope drill: non-empty restore target is refused', () => {
  const outDir = tmpOut();
  mkdirSync(join(outDir, 'restored-target'), { recursive: true });
  writeFileSync(join(outDir, 'restored-target', 'existing.txt'), 'x');
  assert.throws(() => runProvenScopeDrill({ outDir }), /not empty/);
});

test('proven-scope drill: committed evidence bundle verifies (Node + Python)', () => {
  const path = 'docs/proven-scope-drill/evidence-bundle.json';
  const nodeResult = verifyProvenScopeDrill(path);
  assert.equal(nodeResult.ok, true, nodeResult.problems.join('; '));
  assert.equal(nodeResult.passed, 23);
  assert.equal(nodeResult.total, 23);
  const py = pyVerify(path);
  assert.equal(py.ok, true, (py.problems || []).join('; '));
  assert.equal(py.checksum, nodeResult.checksum);
  assert.equal(py.fingerprint, nodeResult.fingerprint);
  const bundle = JSON.parse(readFileSync(path, 'utf8'));
  assert.equal(bundle.productionEvidence, false);
  assert.match(bundle.label, /not live tenant data/);
  assert.equal(bundle.fullTenant.verdict, 'RECOVERY NOT PROVEN');
});

test('proven-scope drill: widening scope beyond PRV1/PRV breaks RECOVERABLE (no full-tenant claim)', () => {
  const bundle = JSON.parse(readFileSync(
    'docs/proven-scope-drill/evidence-bundle.json', 'utf8'));
  const widened = structuredClone(bundle.ctx);
  widened.inventory = { status: 'ok',
    projects: ['PRV1', 'KAN', 'OPS', 'SRT2'], spaces: ['PRV', 'FIN', 'ENG'] };
  const result = evaluate(bundle.record, widened);
  assert.notEqual(result.recovery, 'RECOVERABLE');
  assert.ok(result.failedRules.includes('scope_unchanged_since_drill'));
  assert.ok(result.failedRules.includes('dependency_scope_reconciled'));
});
