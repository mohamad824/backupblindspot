// Recorded live 90.3 export bundle: both independent verifiers
// (Node + Python, no engine import) recompute credits/score/ceiling/
// verdict from the exact recorded counts, and tampering is rejected —
// including tampering that recomputes the bundle checksum, because the
// recorded facts are pinned inside each verifier.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BUNDLE = 'docs/recorded-live-90-3/bundle.json';
const run = (cmd, args) => {
  try {
    return { ok: true,
      out: JSON.parse(execFileSync(cmd, args, { encoding: 'utf8' })) };
  } catch (e) {
    return { ok: false, out: JSON.parse(e.stdout.toString()) };
  }
};
const verifyNode = p => run('node',
  ['connector/verify-recorded-live-90-3.mjs', p]);
const verifyPy = p => run('python3',
  ['connector/verify-recorded-live-90-3.py', p]);
const load = () => JSON.parse(readFileSync(BUNDLE, 'utf8'));
const writeTmp = bundle => {
  const dir = mkdtempSync(join(tmpdir(), 'bb-recorded-live-'));
  const path = join(dir, 'bundle.json');
  writeFileSync(path, JSON.stringify(bundle));
  return path;
};
// Canonical checksum recomputation, to prove a tamperer who fixes the
// checksum is still rejected by the pinned recorded facts.
const sortKeys = v => Array.isArray(v) ? v.map(sortKeys)
  : v && typeof v === 'object'
    ? Object.fromEntries(Object.entries(v)
        .sort(([a], [b]) => (a < b ? -1 : 1))
        .map(([k, x]) => [k, sortKeys(x)]))
    : v;
const rechecksum = bundle => {
  const { canonicalSha256, ...body } = bundle;
  return { ...body, canonicalSha256: createHash('sha256')
    .update(JSON.stringify(sortKeys(body))).digest('hex') };
};

test('recorded-live 90.3: Node verifier recomputes score and ceiling', () => {
  const r = verifyNode(BUNDLE);
  assert.equal(r.ok, true, JSON.stringify(r.out.problems));
  assert.equal(r.out.derivedScore, 90.3);
  assert.equal(r.out.derivedCeiling, 93.7);
  assert.equal(r.out.verdict, 'RECOVERY PARTIALLY PROVEN');
  assert.equal(r.out.certificateHashPrefix, '437aca17');
  assert.equal(r.out.sourceLabel, 'recorded-live-export');
  assert.deepEqual(r.out.credits, { data: 0.7813, configuration: 1,
    permission: 0.99, workflow: 1, user: 0.7054, dependency: 1 });
});

test('recorded-live 90.3: Python verifier recomputes the same result', () => {
  const r = verifyPy(BUNDLE);
  assert.equal(r.ok, true, JSON.stringify(r.out.problems));
  assert.equal(r.out.derivedScore, 90.3);
  assert.equal(r.out.derivedCeiling, 93.7);
  assert.equal(r.out.canonicalSha256, load().canonicalSha256);
});

test('recorded-live 90.3: tampered score/verdict/counts rejected by both', () => {
  const b = load();
  const cases = [
    { ...b, score: 100, verdict: 'RECOVERY PROVEN' },
    { ...b, honestCeiling: 100 },
    { ...b, components: b.components.map(c => c.component === 'permission'
        ? { ...c, counts: { identical: 715, changed: 0, missing: 0, extra: 0 },
            status: 'IDENTICAL', credit: 1 }
        : c) },
    { ...b, components: b.components.map(c => c.component === 'user'
        ? { ...c, counts: { ...c.counts, extra: 0 } } : c) },
  ];
  for (const [i, tampered] of cases.entries()) {
    const path = writeTmp(tampered);
    assert.equal(verifyNode(path).ok, false, `node tamper case ${i}`);
    assert.equal(verifyPy(path).ok, false, `python tamper case ${i}`);
  }
});

test('recorded-live 90.3: tamper with recomputed checksum still rejected', () => {
  const b = load();
  const cases = [
    // Inflate the score and fix the checksum to match.
    rechecksum({ ...b, score: 99.9 }),
    // Quietly rename a permission residual, checksum fixed.
    rechecksum({ ...b, components: b.components.map(c =>
      c.component === 'permission'
        ? { ...c, changedResiduals: ['KAN Simplified Permission Scheme'] }
        : c) }),
    // Forge the certificate prefix / export timestamp, checksum fixed.
    rechecksum({ ...b, certificate: { ...b.certificate,
      hashPrefix: 'deadbeef' } }),
    rechecksum({ ...b, exportedAt: '2026-12-22T00:00:00.000Z' }),
    // Relabel the honest boundaries away, checksum fixed.
    rechecksum({ ...b, sourceLabel: 'live-manifests-included',
      rawManifests: { included: true, fabricated: false },
      screenshot90_3: { status: 'included', included: true } }),
  ];
  for (const [i, tampered] of cases.entries()) {
    const path = writeTmp(tampered);
    const node = verifyNode(path); const py = verifyPy(path);
    assert.equal(node.ok, false, `node rechecksummed tamper case ${i}`);
    assert.equal(py.ok, false, `python rechecksummed tamper case ${i}`);
    assert.ok(node.out.problems.length > 0);
    assert.ok(py.out.problems.length > 0);
  }
});
