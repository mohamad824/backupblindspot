// Evidence-bundle verifier security: the recorded bundle verifies, and any
// tampering with the verdict/score is rejected by the independent verifier
// (connector/verify-evidence-bundle.mjs recomputes the canonical SHA-256).
// The realistic-tenant bundle has the same treatment in
// test/realistic-tenant.test.js via the Python verifier.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const BUNDLE = 'docs/EVIDENCE-BUNDLE-20261221.json';
const verify = path => JSON.parse(execFileSync('node',
  ['connector/verify-evidence-bundle.mjs', path], { encoding: 'utf8' }));

test('evidence verifier: recorded bundle ok, tampered verdict/score rejected', () => {
  const ok = verify(BUNDLE);
  assert.equal(ok.ok, true);
  assert.equal(ok.verdict, 'RECOVERY NOT PROVEN');
  assert.equal(ok.scoreUpperBound, 51.1);

  const dir = mkdtempSync(join(tmpdir(), 'bb-evidence-'));
  const bundle = JSON.parse(readFileSync(BUNDLE, 'utf8'));
  const tampered = [
    // Inflate the score and flip the verdict to a pass.
    { ...bundle, semanticVerification: { ...bundle.semanticVerification,
      scoreUpperBound: 100, verdict: 'RECOVERY PROVEN' } },
    // Quietly drop a not-proven item.
    { ...bundle, notProven: [] },
    // Forge the checksum itself.
    { ...bundle, canonicalSha256: '0'.repeat(64) },
  ];
  tampered.forEach((b, i) => {
    const path = join(dir, `tampered-${i}.json`);
    writeFileSync(path, JSON.stringify(b));
    assert.throws(() => verify(path), `tamper case ${i} must be rejected`);
  });
});
