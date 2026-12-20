// One-command external validation pack: a third party re-verifies all
// committed evidence in a fresh clone and emits an Ed25519-signed report
// whose organization identity is SELF-DECLARED and never identity-verified.
// These tests prove the pack passes on the committed evidence, that the
// independent report verifier rejects tampering / verdict laundering /
// verified-organization claims even when correctly re-signed, that missing
// Python degrades honestly to skipped checks, and that stale evidence
// fails closed as-of now while historical validity stays checkable.
// No test here claims any other organization has validated anything.
import { test, before } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync, spawnSync } from 'node:child_process';
import { createHash, createPrivateKey, generateKeyPairSync,
  sign as cryptoSign } from 'node:crypto';
import { existsSync, mkdtempSync, readFileSync, statSync, writeFileSync }
  from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { buildReport, renderMarkdown, BOUNDARIES }
  from '../connector/external-validation.mjs';
import { verifyExternalValidationReport }
  from '../connector/verify-external-validation.mjs';
import { canonicalJson } from '../connector/verify-recovery-certificate.mjs';

const root = new URL('..', import.meta.url).pathname;
const { privateKey } = generateKeyPairSync('ed25519');
const privateKeyPem = privateKey.export({ type: 'pkcs8', format: 'pem' });
const identity = { organization: 'Example Org (test fixture)',
  validator: 'Test Validator', role: 'site admin' };
let report;
before(() => {
  report = buildReport({ root, identity, privateKeyPem,
    keySource: 'test-fixture key' });
});
const sha256 = s => createHash('sha256').update(s).digest('hex');
// Re-hash + re-sign a mutated report with the same key: policy checks in
// the verifier must reject it despite a valid signature.
function resign(mutated) {
  const { signature, reportHash, ...body } = mutated;
  const unsigned = { ...body, reportHash: sha256(canonicalJson(body)) };
  return { ...unsigned, signature: { alg: 'ed25519',
    keyFingerprint: unsigned.identity.keyFingerprint,
    value: cryptoSign(null, Buffer.from(canonicalJson(unsigned)),
      createPrivateKey(privateKeyPem)).toString('base64') } };
}

test('pack re-verifies all committed evidence: 18/18, signed, self-declared', () => {
  assert.equal(report.verdict, 'ALL-CHECKS-PASS');
  assert.deepEqual(report.summary, { total: 18, pass: 18, fail: 0, skipped: 0 });
  assert.equal(report.identity.selfDeclared, true);
  assert.equal(report.identity.identityVerified, false);
  assert.equal(report.repository.packageVersion,
    JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version);
  assert.ok(report.environment.node.startsWith('v'));
  assert.ok(report.boundaries.some(b =>
    b.includes('Other-organization validation is NOT proven by this report alone')));
  const ids = report.checks.map(c => c.id);
  for (const id of ['drill-v2-node-historical', 'empty-tenant-receipt-python',
    'recorded-real-diff-fixture', 'recovery-certificate-python',
    'tamper-drill-v2-python', 'certificate-relabel-rejected'])
    assert.ok(ids.includes(id), `missing check ${id}`);
  const fixture = report.checks.find(c => c.id === 'recorded-real-diff-fixture');
  assert.match(fixture.detail, /score 27\/100/);
  const verified = verifyExternalValidationReport(report, report.publicKey);
  assert.equal(verified.ok, true, JSON.stringify(verified));
  assert.equal(verified.identity.identityVerified, false);
  const md = renderMarkdown(report);
  assert.match(md, /self-declared by the signer and not identity-verified/);
  assert.match(md, /ALL-CHECKS-PASS/);
  assert.ok(!md.includes('PRIVATE KEY'));
  assert.ok(!JSON.stringify(report).includes('PRIVATE KEY'));
});

test('tampered report rejected; re-signed verdict laundering rejected', () => {
  const tampered = structuredClone(report);
  tampered.checks[0].status = 'fail';
  assert.equal(verifyExternalValidationReport(tampered).ok, false);
  // Flip a check to fail but keep the ALL-CHECKS-PASS verdict, re-signed:
  // summary/verdict re-derivation must catch it.
  const laundered = resign(tampered);
  const r = verifyExternalValidationReport(laundered);
  assert.equal(r.ok, false);
  assert.match(r.reason, /not re-derivable/);
  const truncated = structuredClone(report);
  truncated.checks = truncated.checks.slice(0, 5);
  truncated.summary = { total: 5, pass: 5, fail: 0, skipped: 0 };
  const r2 = verifyExternalValidationReport(resign(truncated));
  assert.equal(r2.ok, false);
  assert.match(r2.reason, /required check missing/);
});

test('verified-organization claim and boundary removal rejected even re-signed', () => {
  const claimed = structuredClone(report);
  claimed.identity.identityVerified = true;
  const r = verifyExternalValidationReport(resign(claimed));
  assert.equal(r.ok, false);
  assert.match(r.reason, /identityVerified must be false/);
  const stripped = structuredClone(report);
  stripped.boundaries = BOUNDARIES.filter(b =>
    !b.includes('Other-organization validation'));
  const r2 = verifyExternalValidationReport(resign(stripped));
  assert.equal(r2.ok, false);
  assert.match(r2.reason, /boundary statement missing/);
});

test('pinned public key: match verifies, mismatch rejected', () => {
  assert.equal(verifyExternalValidationReport(report, report.publicKey).ok, true);
  const other = generateKeyPairSync('ed25519').publicKey
    .export({ type: 'spki', format: 'der' }).toString('base64');
  const r = verifyExternalValidationReport(report, other);
  assert.equal(r.ok, false);
  assert.match(r.reason, /pinned/);
});

test('missing Python degrades to disclosed skips, never silent pass', () => {
  const incomplete = buildReport({ root, identity, privateKeyPem,
    keySource: 'test-fixture key', noPython: true });
  assert.ok(incomplete.summary.skipped > 0);
  assert.equal(incomplete.summary.fail, 0);
  assert.equal(incomplete.verdict, 'INCOMPLETE-SKIPPED-CHECKS');
  assert.equal(verifyExternalValidationReport(incomplete).ok, true);
  const allowed = buildReport({ root, identity, privateKeyPem,
    keySource: 'test-fixture key', noPython: true, allowMissingPython: true });
  assert.equal(allowed.verdict, 'PASS-WITH-SKIPPED-CHECKS');
  assert.equal(allowed.options.allowMissingPython, true);
  assert.equal(verifyExternalValidationReport(allowed).ok, true);
});

test('stale evidence: historical validity holds, as-of-now fails closed', () => {
  // 15 Jan 2027: drill v2 (expires 26 Dec 2026) and empty drill evidence
  // are stale; the empty-tenant receipt (expires 20 Mar 2027) is not.
  const later = buildReport({ root, identity, privateKeyPem,
    keySource: 'test-fixture key', now: Date.parse('2027-01-15T00:00:00Z') });
  // The injected clock drives the Node-side checks; the Python verifier
  // subprocesses read the real wall clock, so under time travel exactly
  // those two checks disagree (drill v2 still fresh to Python today, the
  // certificate future-dated to Python). In a real future run the wall
  // clock and the pack clock are the same clock.
  const failed = later.checks.filter(c => c.status === 'fail').map(c => c.id);
  assert.deepEqual(failed.sort(),
    ['drill-v2-python-current', 'recovery-certificate-python']);
  const current = later.checks.find(c => c.id === 'drill-v2-node-current');
  assert.equal(current.status, 'pass');
  assert.match(current.detail, /stale|expired/);
  const historical = later.checks.find(c => c.id === 'drill-v2-node-historical');
  assert.equal(historical.status, 'pass');
});

test('CLI: writes JSON+MD, generate-key refuses overwrite, verifier CLI ok', () => {
  const dir = mkdtempSync(join(tmpdir(), 'bb-extval-cli-'));
  const keyPath = join(dir, 'validator-key.pem');
  const out = execFileSync('node', [join(root, 'connector/external-validation.mjs'),
    '--org', 'CLI Test Org', '--validator', 'CLI Validator',
    '--generate-key', keyPath, '--out-dir', join(dir, 'out')],
    { encoding: 'utf8' });
  const summary = JSON.parse(out);
  assert.equal(summary.verdict, 'ALL-CHECKS-PASS');
  assert.equal(summary.identity.identityVerified, false);
  assert.ok(existsSync(join(dir, 'out/external-validation-report.json')));
  assert.ok(existsSync(join(dir, 'out/external-validation-report.md')));
  assert.equal(statSync(keyPath).mode & 0o777, 0o600);
  const verifyOut = execFileSync('node',
    [join(root, 'connector/verify-external-validation.mjs'),
      join(dir, 'out/external-validation-report.json')], { encoding: 'utf8' });
  assert.equal(JSON.parse(verifyOut).ok, true);
  const overwrite = spawnSync('node',
    [join(root, 'connector/external-validation.mjs'),
      '--generate-key', keyPath, '--out-dir', join(dir, 'out2')],
    { encoding: 'utf8' });
  assert.equal(overwrite.status, 2);
  const usage = spawnSync('node',
    [join(root, 'connector/external-validation.mjs'), '--bogus'],
    { encoding: 'utf8' });
  assert.equal(usage.status, 2);
  // Tampered report file fails the verifier CLI with exit 1.
  const reportPath = join(dir, 'out/external-validation-report.json');
  const parsed = JSON.parse(readFileSync(reportPath, 'utf8'));
  parsed.verdict = 'ALL-CHECKS-PASS';
  parsed.checks[0].detail = 'forged';
  writeFileSync(reportPath, JSON.stringify(parsed));
  const forged = spawnSync('node',
    [join(root, 'connector/verify-external-validation.mjs'), reportPath],
    { encoding: 'utf8' });
  assert.equal(forged.status, 1);
  assert.equal(JSON.parse(forged.stdout).ok, false);
});
