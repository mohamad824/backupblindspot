#!/usr/bin/env node
// One-command external validation pack.
//
// A third party runs this in a fresh clone to re-verify every piece of
// committed evidence (drill v2, superseded v1 + live-tenant snapshot
// negative controls, empty-tenant receipt + its fail-closed drill
// evidence, recorded-real Semantic Recovery Diff fixture + a Recovery
// Evidence Certificate signed on the spot, tamper/relabel controls, and
// the docs-consistency guard) and to emit a signed JSON + Markdown report.
//
// Honest boundary, by construction: the organization/validator identity in
// the report is SELF-DECLARED by whoever holds the signing key. Nothing
// here identity-proofs an organization, and a report produced by this
// tool does not by itself prove other-organization validation — it makes
// such validation cheap, reproducible, and tamper-evident when a real
// independent organization runs it and publishes the report through a
// channel that binds it to them. Re-verifying committed evidence is not
// a new restore, and historical validity is not freshness: stale evidence
// is checked both as-of its checkedAt (cryptographic/policy validity) and
// as-of now (freshness), and both results are recorded verbatim.
//
// No npm install needed: Node >=20 standard library plus this repo's pure
// modules only. Python 3 is used for the independent Python verifiers when
// present; without it those checks are recorded as skipped (verdict
// INCOMPLETE unless --allow-missing-python is passed and disclosed).
//
// Usage:
//   node connector/external-validation.mjs \
//     --org "Example Org" --validator "Jane Admin" --role "site admin" \
//     [--key validator-key.pem | --generate-key validator-key.pem] \
//     [--out-dir ./external-validation-report] [--allow-missing-python]
//
// Signing key resolution: --key <pem file>, else --generate-key <path>
// (writes a new Ed25519 private key, mode 0600, refuses to overwrite),
// else env BB_VALIDATOR_PRIVATE_KEY (PEM), else an ephemeral key whose
// private half is discarded and labelled ephemeral in the report.
// The private key is never written into the report.
//
// Exit codes: 0 = all checks pass (or pass-with-disclosed-skips),
// 1 = a check failed / incomplete, 2 = usage error. The signed report is
// written even when checks fail — a failing report is still evidence.
import { spawnSync, execFileSync } from 'node:child_process';
import { createHash, createPrivateKey, createPublicKey, generateKeyPairSync,
  sign as cryptoSign } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync,
  writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { verifyEvidenceIndependent } from './verify-evidence.mjs';
import { verifyCertificate, canonicalJson }
  from './verify-recovery-certificate.mjs';
import { checkConsistency } from './check-consistency.mjs';
import { semanticRecoveryDiff, buildRecoveryCertificate,
  signRecoveryCertificate } from '../src/core/semantic-recovery-diff.js';
import { recordedRealManifests, RECORDED_REAL_LABEL }
  from '../src/core/recovery-diff-fixture.js';

export const REPORT_SCHEMA = 'backupblindspot.external-validation-report/v1';
export const BOUNDARIES = [
  'Organization and validator identity are self-declared by the signer and are not identity-verified; the signature proves only that the holder of this key produced this report.',
  'Other-organization validation is NOT proven by this report alone; it counts only when an independent organization publishes the report through a channel that binds the key/report to that organization.',
  'Pure clean/empty Atlassian tenant restore remains NOT PROVEN; no check here restores into an Atlassian tenant.',
  'Re-verifying committed evidence is not a new restore and proves nothing about any live tenant today.',
  'Historical validity (as-of checkedAt) is not freshness; evidence past its expiry is expected to fail the as-of-now check closed.',
  'The recorded-real diff fixture is a composite of documented blindspots, not a live run and not new evidence.',
  'A passing report means the committed evidence and its honest labels re-verified on this machine at this commit — not that recovery of any tenant is proven.',
];
const sha256 = s => createHash('sha256').update(s).digest('hex');
const clean = (v, n = 200) => String(v ?? '')
  .replace(/[\u0000-\u001f\u007f]/g, ' ').trim().slice(0, n) || 'undeclared';

function pythonCheck(root, script, file, pub, { noPython }) {
  if (noPython) return { skipped: true, reason: 'python checks disabled by --no-python' };
  const r = spawnSync('python3', [join(root, 'connector', script), file, pub],
    { encoding: 'utf8', timeout: 60000 });
  if (r.error?.code === 'ENOENT')
    return { skipped: true, reason: 'python3 not found on PATH' };
  let out = null;
  try { out = JSON.parse(r.stdout); } catch { /* keep null */ }
  return { exitCode: r.status, output: out,
    stderr: clean(r.stderr || '', 300) === 'undeclared' ? '' : clean(r.stderr, 300) };
}
function pythonVersion(noPython) {
  if (noPython) return null;
  const r = spawnSync('python3', ['--version'], { encoding: 'utf8', timeout: 10000 });
  return r.error ? null : clean(`${r.stdout || ''}${r.stderr || ''}`, 60);
}
function gitInfo(root) {
  const run = args => {
    try {
      return execFileSync('git', ['-C', root, ...args],
        { encoding: 'utf8', timeout: 10000,
          stdio: ['ignore', 'pipe', 'ignore'] }).trim();
    } catch { return null; }
  };
  const commit = run(['rev-parse', 'HEAD']);
  const status = commit === null ? null : run(['status', '--porcelain']);
  const dirtyFiles = status ? status.split('\n').filter(Boolean).length : 0;
  return { commit, dirty: commit === null ? null : dirtyFiles > 0,
    dirtyFileCount: commit === null ? null : dirtyFiles };
}

// Expected outcome for time-bound evidence checked as-of now: fresh
// evidence must verify ok; stale/expired evidence must fail closed with a
// staleness reason (that failure is the correct result, not tampering).
function freshnessExpectation(checkedAt, expiresAt, now) {
  const checked = Date.parse(checkedAt); const expires = Date.parse(expiresAt);
  if (!Number.isFinite(checked) || !Number.isFinite(expires)) return 'invalid';
  if (now > expires || now - checked > 7 * 24 * 3600 * 1000) return 'stale';
  return 'fresh';
}
const staleReason = r => /stale|expired/i.test(String(r?.reason || ''));

export function runChecks({ root, now = Date.now(), noPython = false,
  privateKeyPem, publicKeyB64 }) {
  const checks = [];
  const add = (id, title, expectation, status, detail, extra = {}) =>
    checks.push({ id, title, expectation, status, detail, ...extra });
  const readJson = rel => JSON.parse(readFileSync(join(root, rel), 'utf8'));
  const readText = rel => readFileSync(join(root, rel), 'utf8').trim();
  const artifact = rel => ({ path: rel,
    sha256: sha256(readFileSync(join(root, rel))) });
  const tmp = mkdtempSync(join(tmpdir(), 'bb-external-validation-'));
  const tmpFile = (name, obj) => {
    const p = join(tmp, name); writeFileSync(p, JSON.stringify(obj, null, 2));
    return p;
  };
  try {
    // 1. Docs-consistency guard (stale claims, labels, screenshots).
    const docs = checkConsistency(root);
    add('docs-consistency', 'Docs-consistency guard (check:docs)',
      'ok:true, no stale claims, honest labels intact',
      docs.ok ? 'pass' : 'fail',
      docs.ok ? `version ${docs.version}, test claim ${docs.testClaim}, ${docs.screenshots} distinct screenshots`
        : `problems: ${docs.problems.join('; ')}`,
      { verifier: 'connector/check-consistency.mjs' });

    // 2. Committed-evidence labels stay honest.
    const v2 = readJson('docs/drill-evidence-v2/drill-evidence.json');
    const v2Pub = readText('docs/drill-evidence-v2/connector-public-key.txt');
    const receipt = readJson('docs/empty-tenant-drill/receipt.json');
    const receiptPub = readText('docs/empty-tenant-drill/connector-public-key.txt');
    const labelsOk = /synthetic/i.test(v2.source || '') &&
      /not Atlassian\/vendor/i.test(v2.source || '') &&
      receipt.productionEvidence === false &&
      receipt.targetIsAtlassianTenant === false &&
      (receipt.notProven || []).includes('other-organization validation') &&
      (receipt.notProven || []).includes('pure clean/empty Atlassian tenant restore');
    add('committed-evidence-labels', 'Committed evidence honest labels',
      'drill v2 labelled synthetic/not-vendor; receipt productionEvidence=false, not a tenant, notProven intact',
      labelsOk ? 'pass' : 'fail',
      labelsOk ? 'labels intact' : 'a committed label/boundary was altered or removed',
      { artifacts: [artifact('docs/drill-evidence-v2/drill-evidence.json'),
          artifact('docs/empty-tenant-drill/receipt.json')] });

    // 3-4. Drill v2: historical validity + as-of-now freshness, Node.
    const v2Hist = verifyEvidenceIndependent(v2, v2Pub, Date.parse(v2.checkedAt));
    add('drill-v2-node-historical', 'Drill v2 evidence, Node verifier, as-of checkedAt',
      'ok:true (signature + full policy gate at evidence time)',
      v2Hist.ok ? 'pass' : 'fail',
      v2Hist.ok ? `connector ${v2Hist.connectorId}, checkedAt ${v2Hist.checkedAt}`
        : `rejected: ${v2Hist.reason}`,
      { verifier: 'connector/verify-evidence.mjs',
        artifact: artifact('docs/drill-evidence-v2/drill-evidence.json') });
    const v2Fresh = freshnessExpectation(v2.checkedAt, v2.expiresAt, now);
    const v2Now = verifyEvidenceIndependent(v2, v2Pub, now);
    const v2NowPass = v2Fresh === 'fresh' ? v2Now.ok
      : v2Fresh === 'stale' && !v2Now.ok && staleReason(v2Now);
    add('drill-v2-node-current', 'Drill v2 evidence, Node verifier, as-of now',
      v2Fresh === 'fresh' ? 'ok:true (still within 7d freshness window)'
        : 'ok:false with stale/expired reason (fail-closed; not tampering)',
      v2NowPass ? 'pass' : 'fail',
      v2Now.ok ? 'fresh and valid' : `rejected: ${v2Now.reason}`,
      { verifier: 'connector/verify-evidence.mjs' });

    // 5. Drill v2, independent Python verifier, as-of now.
    const v2Py = pythonCheck(root, 'verify-evidence.py',
      join(root, 'docs/drill-evidence-v2/drill-evidence.json'), v2Pub, { noPython });
    if (v2Py.skipped)
      add('drill-v2-python-current', 'Drill v2 evidence, Python verifier, as-of now',
        'same outcome as Node as-of-now', 'skipped', v2Py.reason,
        { verifier: 'connector/verify-evidence.py' });
    else {
      const pass = v2Fresh === 'fresh' ? v2Py.output?.ok === true && v2Py.exitCode === 0
        : v2Py.output?.ok === false && v2Py.exitCode === 1 && staleReason(v2Py.output);
      add('drill-v2-python-current', 'Drill v2 evidence, Python verifier, as-of now',
        v2Fresh === 'fresh' ? 'ok:true, exit 0' : 'ok:false stale/expired, exit 1',
        pass ? 'pass' : 'fail',
        `exit ${v2Py.exitCode}, output ${JSON.stringify(v2Py.output)}`,
        { verifier: 'connector/verify-evidence.py' });
    }

    // 6-7. Negative controls: superseded v1 + live-tenant snapshot must
    // fail the semantic policy gate even as-of their checkedAt.
    for (const [id, title, dir, file] of [
      ['drill-v1-negative-control', 'Superseded drill v1 must fail semantic policy',
        'docs/drill-evidence', 'drill-evidence.json'],
      ['live-snapshot-negative-control', 'Live-tenant snapshot must fail semantic policy',
        'docs/live-tenant-snapshot', 'snapshot-evidence.json'],
    ]) {
      const ev = readJson(`${dir}/${file}`);
      const pub = readText(`${dir}/connector-public-key.txt`);
      const r = verifyEvidenceIndependent(ev, pub, Date.parse(ev.checkedAt));
      const pass = !r.ok && /semantic restore validation not ok/.test(r.reason || '');
      add(id, title, 'ok:false, reason "semantic restore validation not ok"',
        pass ? 'pass' : 'fail',
        r.ok ? 'UNEXPECTEDLY VERIFIED — policy gate broken' : `rejected: ${r.reason}`,
        { verifier: 'connector/verify-evidence.mjs', artifact: artifact(`${dir}/${file}`) });
    }

    // 8. Empty-tenant receipt, independent Python verifier.
    const receiptFresh = now <= Date.parse(receipt.expiresAt);
    const recPy = pythonCheck(root, 'verify-empty-tenant.py',
      join(root, 'docs/empty-tenant-drill/receipt.json'), receiptPub, { noPython });
    if (recPy.skipped)
      add('empty-tenant-receipt-python', 'Empty-tenant receipt, Python verifier',
        'ok:true, verdict RESTORED-TO-ISOLATED-EMPTY / RECOVERY NOT PROVEN',
        'skipped', recPy.reason, { verifier: 'connector/verify-empty-tenant.py',
          artifact: artifact('docs/empty-tenant-drill/receipt.json') });
    else {
      const pass = receiptFresh
        ? recPy.output?.ok === true && recPy.exitCode === 0 &&
          /RECOVERY NOT PROVEN/.test(recPy.output?.verdict || '')
        : recPy.output?.ok === false && /expired/i.test(recPy.output?.reason || '');
      add('empty-tenant-receipt-python', 'Empty-tenant receipt, Python verifier',
        receiptFresh ? 'ok:true, exit 0, verdict carries RECOVERY NOT PROVEN'
          : 'ok:false expired, exit 1 (fail-closed)',
        pass ? 'pass' : 'fail',
        `exit ${recPy.exitCode}, output ${JSON.stringify(recPy.output)}`,
        { verifier: 'connector/verify-empty-tenant.py',
          artifact: artifact('docs/empty-tenant-drill/receipt.json') });
    }

    // 9-10. Empty-tenant drill evidence must fail closed (registries
    // absent from export files) in both evidence verifiers.
    const emptyEv = readJson('docs/empty-tenant-drill/drill-evidence.json');
    const emptyHist = verifyEvidenceIndependent(emptyEv, receiptPub,
      Date.parse(emptyEv.checkedAt));
    add('empty-drill-evidence-node-negative',
      'Empty-tenant drill evidence must fail semantic policy (Node, as-of checkedAt)',
      'ok:false, reason "semantic restore validation not ok"',
      !emptyHist.ok && /semantic restore validation not ok/.test(emptyHist.reason || '')
        ? 'pass' : 'fail',
      emptyHist.ok ? 'UNEXPECTEDLY VERIFIED — fail-closed broken'
        : `rejected: ${emptyHist.reason}`,
      { verifier: 'connector/verify-evidence.mjs',
        artifact: artifact('docs/empty-tenant-drill/drill-evidence.json') });
    const emptyPy = pythonCheck(root, 'verify-evidence.py',
      join(root, 'docs/empty-tenant-drill/drill-evidence.json'), receiptPub, { noPython });
    if (emptyPy.skipped)
      add('empty-drill-evidence-python-negative',
        'Empty-tenant drill evidence must fail closed (Python, as-of now)',
        'ok:false, exit 1', 'skipped', emptyPy.reason,
        { verifier: 'connector/verify-evidence.py' });
    else
      add('empty-drill-evidence-python-negative',
        'Empty-tenant drill evidence must fail closed (Python, as-of now)',
        'ok:false, exit 1 (semantic, or stale/expired once past freshness)',
        emptyPy.output?.ok === false && emptyPy.exitCode === 1 ? 'pass' : 'fail',
        `exit ${emptyPy.exitCode}, output ${JSON.stringify(emptyPy.output)}`,
        { verifier: 'connector/verify-evidence.py' });

    // 11. Recorded-real diff fixture: exact honest result.
    const { source, restored } = recordedRealManifests();
    const diff = semanticRecoveryDiff(source, restored);
    const byComp = Object.fromEntries(diff.components.map(c => [c.component, c.status]));
    const unverified = diff.components.filter(c => c.status === 'UNVERIFIED').length;
    const fixtureOk = diff.score === 25 && diff.complete === false &&
      byComp.data === 'CHANGED' && unverified === 5 &&
      /NOT PROVEN/.test(diff.verdict || '');
    add('recorded-real-diff-fixture', 'Recorded-real Semantic Recovery Diff fixture',
      'score 25/100, data CHANGED, 5 components UNVERIFIED, verdict RECOVERY NOT PROVEN',
      fixtureOk ? 'pass' : 'fail',
      `score ${diff.score}/100, components ${JSON.stringify(byComp)}, verdict ${diff.verdict}; ${RECORDED_REAL_LABEL}`,
      { verifier: 'src/core/semantic-recovery-diff.js + recovery-diff-fixture.js' });

    // 12-13. Recovery Evidence Certificate over the fixture, signed with
    // the validator's own key, verified by both independent verifiers.
    const cert = signRecoveryCertificate(buildRecoveryCertificate({
      diff, sourceManifest: source, restoredManifest: restored,
      prevCertificateHash: null, issuedAt: new Date(now).toISOString(),
      issuer: 'external-validation pack (validator key, self-declared identity)',
    }), privateKeyPem);
    const certNode = verifyCertificate(cert, publicKeyB64, null, now);
    add('recovery-certificate-node',
      'Recovery Evidence Certificate (fixture), Node verifier',
      'ok:true, score 25, productionEvidence=false',
      certNode.ok && certNode.score === 25 && certNode.productionEvidence === false
        ? 'pass' : 'fail',
      certNode.ok ? `certificateHash ${certNode.certificateHash}`
        : `rejected: ${certNode.reason}`,
      { verifier: 'connector/verify-recovery-certificate.mjs',
        certificateHash: cert.certificateHash });
    const certFile = tmpFile('certificate.json', cert);
    const certPy = pythonCheck(root, 'verify-recovery-certificate.py',
      certFile, publicKeyB64, { noPython });
    if (certPy.skipped)
      add('recovery-certificate-python',
        'Recovery Evidence Certificate (fixture), Python verifier',
        'ok:true, exit 0', 'skipped', certPy.reason,
        { verifier: 'connector/verify-recovery-certificate.py' });
    else
      add('recovery-certificate-python',
        'Recovery Evidence Certificate (fixture), Python verifier',
        'ok:true, exit 0',
        certPy.output?.ok === true && certPy.exitCode === 0 ? 'pass' : 'fail',
        `exit ${certPy.exitCode}, output ${JSON.stringify(certPy.output)}`,
        { verifier: 'connector/verify-recovery-certificate.py' });

    // 14-15. Tamper controls on committed evidence.
    const tamperedV2 = structuredClone(v2);
    tamperedV2.payload.items[0].restoredCount =
      (tamperedV2.payload.items[0].restoredCount ?? 0) + 1;
    const tamperNode = verifyEvidenceIndependent(tamperedV2, v2Pub,
      Date.parse(v2.checkedAt));
    add('tamper-drill-v2-node', 'Tampered drill v2 (restoredCount +1) rejected (Node)',
      'ok:false (digest/signature mismatch)',
      !tamperNode.ok ? 'pass' : 'fail',
      tamperNode.ok ? 'TAMPER NOT DETECTED' : `rejected: ${tamperNode.reason}`,
      { verifier: 'connector/verify-evidence.mjs' });
    const tamperPy = pythonCheck(root, 'verify-evidence.py',
      tmpFile('tampered-drill-v2.json', tamperedV2), v2Pub, { noPython });
    if (tamperPy.skipped)
      add('tamper-drill-v2-python', 'Tampered drill v2 rejected (Python)',
        'ok:false, exit 1', 'skipped', tamperPy.reason,
        { verifier: 'connector/verify-evidence.py' });
    else
      add('tamper-drill-v2-python', 'Tampered drill v2 rejected (Python)',
        'ok:false, exit 1',
        tamperPy.output?.ok === false && tamperPy.exitCode === 1 ? 'pass' : 'fail',
        `exit ${tamperPy.exitCode}, output ${JSON.stringify(tamperPy.output)}`,
        { verifier: 'connector/verify-evidence.py' });
    const tamperedReceipt = structuredClone(receipt);
    tamperedReceipt.countsAfter.issues += 1;
    const receiptTamperPy = pythonCheck(root, 'verify-empty-tenant.py',
      tmpFile('tampered-receipt.json', tamperedReceipt), receiptPub, { noPython });
    if (receiptTamperPy.skipped)
      add('tamper-empty-receipt-python',
        'Tampered empty-tenant receipt (countsAfter.issues +1) rejected (Python)',
        'ok:false, exit 1', 'skipped', receiptTamperPy.reason,
        { verifier: 'connector/verify-empty-tenant.py' });
    else
      add('tamper-empty-receipt-python',
        'Tampered empty-tenant receipt (countsAfter.issues +1) rejected (Python)',
        'ok:false, exit 1',
        receiptTamperPy.output?.ok === false && receiptTamperPy.exitCode === 1
          ? 'pass' : 'fail',
        `exit ${receiptTamperPy.exitCode}, output ${JSON.stringify(receiptTamperPy.output)}`,
        { verifier: 'connector/verify-empty-tenant.py' });

    // 16-17. Policy controls: even correctly re-signed by the validator
    // key, a lying certificate (score 100 over incomplete diff) and a
    // relabelled certificate (isolated target as clean-site proven) must
    // be rejected — signature validity is not policy validity.
    const resign = mutated => {
      const { signature, certificateHash, ...body } = mutated;
      const withHash = { ...body, certificateHash: sha256(canonicalJson(body)) };
      return signRecoveryCertificate(withHash, privateKeyPem);
    };
    const lying = resign({ ...structuredClone(cert), score: 100, complete: true });
    const lyingResult = verifyCertificate(lying, publicKeyB64, null, now);
    add('certificate-lying-score-rejected',
      'Re-signed certificate claiming score 100 over incomplete diff rejected',
      'ok:false (score not re-derivable / 100 over incomplete diff)',
      !lyingResult.ok ? 'pass' : 'fail',
      lyingResult.ok ? 'LYING CERTIFICATE ACCEPTED' : `rejected: ${lyingResult.reason}`,
      { verifier: 'connector/verify-recovery-certificate.mjs' });
    const relabelled = resign({ ...structuredClone(cert),
      productionEvidence: true, verdict: 'clean-site restore proven' });
    const relabelResult = verifyCertificate(relabelled, publicKeyB64, null, now);
    add('certificate-relabel-rejected',
      'Re-signed certificate relabelling isolated target as clean-site proven rejected',
      'ok:false (non-tenant target must carry productionEvidence=false)',
      !relabelResult.ok ? 'pass' : 'fail',
      relabelResult.ok ? 'RELABELLED CERTIFICATE ACCEPTED'
        : `rejected: ${relabelResult.reason}`,
      { verifier: 'connector/verify-recovery-certificate.mjs' });
  } finally {
    rmSync(tmp, { recursive: true, force: true });
  }
  return checks;
}

export function summarize(checks, allowMissingPython) {
  const summary = { total: checks.length,
    pass: checks.filter(c => c.status === 'pass').length,
    fail: checks.filter(c => c.status === 'fail').length,
    skipped: checks.filter(c => c.status === 'skipped').length };
  const verdict = summary.fail > 0 ? 'CHECKS-FAILED'
    : summary.skipped > 0
      ? (allowMissingPython ? 'PASS-WITH-SKIPPED-CHECKS' : 'INCOMPLETE-SKIPPED-CHECKS')
      : 'ALL-CHECKS-PASS';
  return { summary, verdict };
}

export function buildReport({ root, identity, privateKeyPem, keySource,
  allowMissingPython = false, noPython = false, now = Date.now() }) {
  const publicKeyB64 = createPublicKey(createPrivateKey(privateKeyPem))
    .export({ type: 'spki', format: 'der' }).toString('base64');
  const keyFingerprint = sha256(Buffer.from(publicKeyB64, 'base64'));
  const checks = runChecks({ root, now, noPython, privateKeyPem, publicKeyB64 });
  const { summary, verdict } = summarize(checks, allowMissingPython);
  let packageVersion = null;
  try {
    packageVersion = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version;
  } catch { /* recorded as null */ }
  const body = {
    schema: REPORT_SCHEMA,
    generatedAt: new Date(now).toISOString(),
    statement: 'Independent re-verification of BackupBlindspot committed evidence '
      + 'by the holder of the signing key below. Identity is self-declared and '
      + 'not identity-verified.',
    identity: {
      organization: clean(identity?.organization),
      validator: clean(identity?.validator),
      role: clean(identity?.role),
      contact: identity?.contact ? clean(identity.contact) : null,
      selfDeclared: true,
      identityVerified: false,
      verificationMethod: 'none — self-declared by the signer; no identity proofing performed',
      keySource,
      keyFingerprint,
    },
    environment: {
      node: process.version, platform: process.platform, arch: process.arch,
      python: pythonVersion(noPython),
    },
    repository: { ...gitInfo(root), packageVersion },
    options: { allowMissingPython, noPython },
    checks, summary, verdict,
    boundaries: BOUNDARIES,
    notProven: [
      'other-organization validation (by this report alone)',
      'pure clean/empty Atlassian tenant restore',
      'recovery of any live tenant',
      'signer identity / organization affiliation',
    ],
    publicKey: publicKeyB64,
  };
  const reportHash = sha256(canonicalJson(body));
  const unsigned = { ...body, reportHash };
  const signature = { alg: 'ed25519', keyFingerprint,
    value: cryptoSign(null, Buffer.from(canonicalJson(unsigned)),
      createPrivateKey(privateKeyPem)).toString('base64') };
  return { ...unsigned, signature };
}

export function renderMarkdown(report) {
  const esc = s => String(s ?? '').replace(/\|/g, '\\|').replace(/\n/g, ' ');
  const rows = report.checks.map(c =>
    `| ${esc(c.id)} | ${esc(c.status.toUpperCase())} | ${esc(c.expectation)} | ${esc(c.detail)} |`)
    .join('\n');
  return `# BackupBlindspot external validation report

**Verdict: ${report.verdict}** (${report.summary.pass}/${report.summary.total} pass, ${report.summary.fail} fail, ${report.summary.skipped} skipped)
Generated (UTC): ${report.generatedAt}

> Identity below is **self-declared by the signer and not identity-verified**.
> The Ed25519 signature proves only that the holder of the key produced this
> report. Other-organization validation is NOT proven by this report alone.

## Identity (self-declared)

- Organization: ${esc(report.identity.organization)}
- Validator: ${esc(report.identity.validator)}
- Role: ${esc(report.identity.role)}
- Contact: ${esc(report.identity.contact ?? 'not provided')}
- Key source: ${esc(report.identity.keySource)}
- Key fingerprint (SHA-256 of public key): \`${report.identity.keyFingerprint}\`

## Environment

- Node ${esc(report.environment.node)} on ${esc(report.environment.platform)}/${esc(report.environment.arch)}; Python: ${esc(report.environment.python ?? 'not available / disabled')}
- Repository commit: \`${report.repository.commit ?? 'unknown (not a git checkout)'}\`${report.repository.dirty ? ` (working tree DIRTY, ${report.repository.dirtyFileCount} changed file(s) — checks ran on uncommitted content)` : report.repository.dirty === false ? ' (clean working tree)' : ''}
- Package version: ${esc(report.repository.packageVersion ?? 'unknown')}

## Checks

| Check | Status | Expectation | Detail |
|---|---|---|---|
${rows}

## Boundaries — what this does NOT prove

${report.boundaries.map(b => `- ${b}`).join('\n')}

## Signature

- Report hash (SHA-256 of canonical report body): \`${report.reportHash}\`
- Signature: Ed25519, key fingerprint \`${report.signature.keyFingerprint}\`
- Public key (base64 DER): \`${report.publicKey}\`

The JSON report is the authoritative signed artifact; this Markdown file is a
rendering of it. Verify independently:

\`\`\`sh
node connector/verify-external-validation.mjs external-validation-report.json
\`\`\`
`;
}

function resolveKey({ keyPath, generateKeyPath, env }) {
  if (keyPath)
    return { privateKeyPem: readFileSync(keyPath, 'utf8'), keySource: 'file' };
  if (generateKeyPath) {
    if (existsSync(generateKeyPath))
      throw new Error(`--generate-key refuses to overwrite existing ${generateKeyPath}`);
    const { privateKey } = generateKeyPairSync('ed25519');
    const pem = privateKey.export({ type: 'pkcs8', format: 'pem' });
    writeFileSync(generateKeyPath, pem, { mode: 0o600 });
    return { privateKeyPem: pem, keySource: 'generated-file' };
  }
  if (env.BB_VALIDATOR_PRIVATE_KEY)
    return { privateKeyPem: env.BB_VALIDATOR_PRIVATE_KEY, keySource: 'env' };
  const { privateKey } = generateKeyPairSync('ed25519');
  return { privateKeyPem: privateKey.export({ type: 'pkcs8', format: 'pem' }),
    keySource: 'ephemeral-generated (private key discarded)' };
}

const USAGE = 'usage: node connector/external-validation.mjs --org <name> '
  + '--validator <name> [--role <role>] [--contact <contact>] '
  + '[--key <pem> | --generate-key <path>] [--out-dir <dir>] '
  + '[--root <repo>] [--allow-missing-python] [--no-python]';

export function main(argv = process.argv.slice(2), env = process.env) {
  const valueFlags = ['org', 'validator', 'role', 'contact', 'key',
    'generate-key', 'out-dir', 'root'];
  const boolFlags = ['allow-missing-python', 'no-python'];
  const opts = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i];
    if (!arg.startsWith('--')) { console.error(USAGE); return 2; }
    const name = arg.slice(2);
    if (boolFlags.includes(name)) opts[name] = true;
    else if (valueFlags.includes(name) && argv[i + 1] !== undefined)
      opts[name] = argv[++i];
    else { console.error(USAGE); return 2; }
  }
  if (opts.key && opts['generate-key']) { console.error(USAGE); return 2; }
  const root = resolve(opts.root
    || join(dirname(fileURLToPath(import.meta.url)), '..'));
  let key;
  try {
    key = resolveKey({ keyPath: opts.key,
      generateKeyPath: opts['generate-key'], env });
    createPrivateKey(key.privateKeyPem); // fail early on a bad key
  } catch (e) {
    console.error(`signing key error: ${e.message}`);
    return 2;
  }
  const report = buildReport({ root,
    identity: { organization: opts.org, validator: opts.validator,
      role: opts.role, contact: opts.contact },
    privateKeyPem: key.privateKeyPem, keySource: key.keySource,
    allowMissingPython: !!opts['allow-missing-python'] || !!opts['no-python'],
    noPython: !!opts['no-python'] });
  const outDir = resolve(opts['out-dir'] || 'external-validation-report');
  mkdirSync(outDir, { recursive: true });
  const jsonPath = join(outDir, 'external-validation-report.json');
  const mdPath = join(outDir, 'external-validation-report.md');
  writeFileSync(jsonPath, JSON.stringify(report, null, 2) + '\n');
  writeFileSync(mdPath, renderMarkdown(report));
  console.log(JSON.stringify({ verdict: report.verdict,
    summary: report.summary, reportHash: report.reportHash,
    keyFingerprint: report.identity.keyFingerprint,
    identity: { organization: report.identity.organization,
      validator: report.identity.validator, selfDeclared: true,
      identityVerified: false },
    json: jsonPath, markdown: mdPath }, null, 2));
  return report.verdict === 'ALL-CHECKS-PASS' ||
    report.verdict === 'PASS-WITH-SKIPPED-CHECKS' ? 0 : 1;
}

if (process.argv[1] &&
    resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url)))
  process.exit(main());
