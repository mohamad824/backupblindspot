#!/usr/bin/env node
// Independent verifier for external validation reports
// (backupblindspot.external-validation-report/v1). Deliberately does NOT
// import the report builder or the app engine: canonical JSON follows the
// published spec (docs/CONNECTORS.md), and the policy checks below
// re-derive the honest boundary from the report itself:
//   - identity must be selfDeclared:true and identityVerified:false — a
//     report claiming a verified organization is rejected outright
//   - all required checks present, statuses sane, summary counts and
//     verdict re-derivable from the per-check results
//   - boundary statements intact (self-declared, other-organization
//     validation not proven by the report alone, clean-tenant restore
//     not proven, re-verification is not a new restore, historical
//     validity is not freshness)
//   - report hash + Ed25519 signature + key fingerprint binding
// A valid result means: this exact report was produced by the holder of
// this key and its internal claims are consistent and honestly bounded.
// It never means the named organization is verified — that requires the
// organization to publish the key/report through its own channel, and
// the optional expected-public-key argument is how a reader pins that.
//
// Usage: node connector/verify-external-validation.mjs report.json [expectedPublicKeyBase64Der]
import { createHash, createPublicKey, verify as cryptoVerify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const SCHEMA = 'backupblindspot.external-validation-report/v1';
const REQUIRED_CHECK_IDS = [
  'docs-consistency', 'committed-evidence-labels',
  'drill-v2-node-historical', 'drill-v2-node-current',
  'drill-v2-python-current', 'drill-v1-negative-control',
  'live-snapshot-negative-control', 'empty-tenant-receipt-python',
  'empty-drill-evidence-node-negative',
  'empty-drill-evidence-python-negative', 'recorded-real-diff-fixture',
  'recovery-certificate-node', 'recovery-certificate-python',
  'tamper-drill-v2-node', 'tamper-drill-v2-python',
  'tamper-empty-receipt-python', 'certificate-lying-score-rejected',
  'certificate-relabel-rejected',
];
const REQUIRED_BOUNDARY_SUBSTRINGS = [
  'self-declared by the signer and are not identity-verified',
  'Other-organization validation is NOT proven by this report alone',
  'Pure clean/empty Atlassian tenant restore remains NOT PROVEN',
  'Re-verifying committed evidence is not a new restore',
  'Historical validity (as-of checkedAt) is not freshness',
];

function canonicalJson(v) {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'number') {
    if (!Number.isFinite(v) || (Number.isInteger(v) && !Number.isSafeInteger(v)))
      throw new Error('canonical: unsafe number');
    return JSON.stringify(v);
  }
  if (typeof v === 'string') {
    if (/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(v))
      throw new Error('canonical: lone surrogate in string');
    return JSON.stringify(v);
  }
  if (typeof v === 'boolean') return JSON.stringify(v);
  if (Array.isArray(v))
    return `[${v.map(x => (x === undefined ? 'null' : canonicalJson(x))).join(',')}]`;
  if (typeof v === 'object')
    return `{${Object.keys(v).filter(k => v[k] !== undefined).sort()
      .map(k => `${canonicalJson(k)}:${canonicalJson(v[k])}`).join(',')}}`;
  throw new Error(`canonical: unsupported type ${typeof v}`);
}
const sha256 = s => createHash('sha256').update(s).digest('hex');

export function verifyExternalValidationReport(report, expectedPublicKeyB64,
  now = Date.now()) {
  const fail = reason => ({ ok: false, reason });
  if (!report || typeof report !== 'object' || Array.isArray(report))
    return fail('not an external validation report object');
  if (report.schema !== SCHEMA) return fail('not an external validation report');
  const { signature, reportHash, ...body } = report;
  let hashOk = false;
  try { hashOk = !!reportHash && sha256(canonicalJson(body)) === reportHash; }
  catch { hashOk = false; }
  if (!hashOk) return fail('report hash mismatch (tampered)');
  const generated = Date.parse(report.generatedAt);
  if (!Number.isFinite(generated)) return fail('generatedAt invalid');
  if (generated > now + 5 * 60 * 1000) return fail('report future-dated');

  const identity = report.identity || {};
  if (identity.selfDeclared !== true)
    return fail('identity must be marked selfDeclared:true');
  if (identity.identityVerified !== false)
    return fail('identityVerified must be false: this pack performs no identity proofing, a verified-organization claim is rejected');
  if (!identity.organization || !identity.validator || !identity.keyFingerprint)
    return fail('identity organization/validator/keyFingerprint missing');
  if (/identity[- ]verified|verified organization/i.test(String(report.statement || '')) &&
      !/not identity-verified/i.test(String(report.statement || '')))
    return fail('statement claims a verified identity/organization');

  const boundaries = Array.isArray(report.boundaries) ? report.boundaries : [];
  for (const required of REQUIRED_BOUNDARY_SUBSTRINGS)
    if (!boundaries.some(b => typeof b === 'string' && b.includes(required)))
      return fail(`boundary statement missing or altered: "${required}"`);
  if (!(report.notProven || []).some(s =>
      /other-organization validation/.test(String(s))))
    return fail('notProven must state other-organization validation');

  const checks = report.checks;
  if (!Array.isArray(checks) || checks.length === 0)
    return fail('checks missing');
  const ids = checks.map(c => c?.id);
  if (new Set(ids).size !== ids.length) return fail('duplicate check ids');
  for (const required of REQUIRED_CHECK_IDS)
    if (!ids.includes(required))
      return fail(`required check missing (truncated report?): ${required}`);
  for (const c of checks)
    if (!['pass', 'fail', 'skipped'].includes(c?.status))
      return fail(`check ${c?.id} has unknown status ${c?.status}`);
  const derived = { total: checks.length,
    pass: checks.filter(c => c.status === 'pass').length,
    fail: checks.filter(c => c.status === 'fail').length,
    skipped: checks.filter(c => c.status === 'skipped').length };
  const s = report.summary || {};
  if (s.total !== derived.total || s.pass !== derived.pass ||
      s.fail !== derived.fail || s.skipped !== derived.skipped)
    return fail(`summary ${JSON.stringify(s)} not re-derivable from checks ${JSON.stringify(derived)}`);
  const allowSkips = report.options?.allowMissingPython === true;
  const derivedVerdict = derived.fail > 0 ? 'CHECKS-FAILED'
    : derived.skipped > 0
      ? (allowSkips ? 'PASS-WITH-SKIPPED-CHECKS' : 'INCOMPLETE-SKIPPED-CHECKS')
      : 'ALL-CHECKS-PASS';
  if (report.verdict !== derivedVerdict)
    return fail(`verdict ${report.verdict} not re-derivable (derived ${derivedVerdict})`);

  if (typeof report.publicKey !== 'string' || !report.publicKey)
    return fail('publicKey missing');
  if (expectedPublicKeyB64 && expectedPublicKeyB64 !== report.publicKey)
    return fail('publicKey does not match the expected (pinned) public key');
  const fingerprint = sha256(Buffer.from(report.publicKey, 'base64'));
  if (identity.keyFingerprint !== fingerprint)
    return fail('identity keyFingerprint does not match publicKey');
  if (signature?.alg !== 'ed25519' || !signature.value)
    return fail('unsigned report (hash alone is not proof of signer)');
  if (signature.keyFingerprint !== fingerprint)
    return fail('signature keyFingerprint does not match publicKey');
  const { signature: _s, ...unsigned } = report;
  try {
    const key = createPublicKey({ key: Buffer.from(report.publicKey, 'base64'),
      type: 'spki', format: 'der' });
    if (!cryptoVerify(null, Buffer.from(canonicalJson(unsigned)), key,
        Buffer.from(signature.value, 'base64')))
      return fail('Ed25519 signature invalid');
  } catch (e) { return fail(`verification error: ${e.message}`); }
  return { ok: true, verdict: report.verdict, summary: derived,
    generatedAt: report.generatedAt,
    identity: { organization: identity.organization,
      validator: identity.validator, selfDeclared: true,
      identityVerified: false },
    commit: report.repository?.commit ?? null,
    dirty: report.repository?.dirty ?? null,
    keyFingerprint: fingerprint, reportHash,
    note: 'signature + internal consistency verified; organization identity remains self-declared, not verified',
    verifier: 'node-independent' };
}

if (process.argv[1] &&
    resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  let report;
  try { report = JSON.parse(readFileSync(process.argv[2], 'utf8')); }
  catch (e) {
    console.log(JSON.stringify({ ok: false, reason: `cannot read report: ${e.message}` }, null, 2));
    process.exit(1);
  }
  const result = verifyExternalValidationReport(report, process.argv[3]);
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.ok ? 0 : 1);
}
