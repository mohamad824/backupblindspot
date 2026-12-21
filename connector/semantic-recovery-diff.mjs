#!/usr/bin/env node
// Semantic Recovery Diff CLI (operator/examiner surface).
//
//   node connector/semantic-recovery-diff.mjs --recorded-real
//   node connector/semantic-recovery-diff.mjs --source before.json --restored after.json
//   node connector/semantic-recovery-diff.mjs --source-bundle ./export --restored-bundle ./restored \
//     --target-kind isolated-empty --issuer "operator name" --prev-hash <hex>
//
// Manifests are { label?, origin?, targetKind?, components: { data|
// configuration|permission|workflow|user|dependency: { present, items:
// [{ id, fields }] } } }. A component absent from a manifest is UNVERIFIED.
// Output: diff + Recovery Completeness Score + signed Recovery Evidence
// Certificate. Signing key: BB_PRIVATE_KEY (PEM) when set; otherwise an
// ephemeral Ed25519 key is generated, its public key printed, and the
// private key discarded (labelled ephemeral — not an enrolled examiner).
// Verify independently: connector/verify-recovery-certificate.mjs / .py.
// An isolated-empty target can never be certified as clean-site proven.
import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { semanticRecoveryDiff, buildRecoveryCertificate,
  signRecoveryCertificate } from '../src/core/semantic-recovery-diff.js';
import { recordedRealManifests, RECORDED_REAL_LABEL,
  recordedRealV2Manifests, RECORDED_REAL_V2_LABEL }
  from '../src/core/recovery-diff-fixture.js';
import { remediationPlan } from '../src/core/recovery-remediation.js';
import { generateConnectorKeyPair } from '../src/core/signed-evidence.js';
import { bundleRecoveryDiff } from './restore-drill.mjs';

const args = process.argv.slice(2);
const one = name => { const i = args.indexOf(`--${name}`);
  return i >= 0 ? args[i + 1] : undefined; };
const has = name => args.includes(`--${name}`);

let source; let restored; let diff; let label;
if (has('recorded-real-v2')) {
  ({ source, restored } = recordedRealV2Manifests());
  diff = semanticRecoveryDiff(source, restored);
  label = RECORDED_REAL_V2_LABEL;
} else if (has('recorded-real')) {
  ({ source, restored } = recordedRealManifests());
  diff = semanticRecoveryDiff(source, restored);
  label = RECORDED_REAL_LABEL;
} else if (one('source-bundle') && one('restored-bundle')) {
  ({ source, restored, diff } = bundleRecoveryDiff(one('source-bundle'),
    one('restored-bundle'), { targetKind: one('target-kind') || 'undeclared',
      origin: one('origin') || null }));
  label = 'operator bundle diff';
} else if (one('source') && one('restored')) {
  source = JSON.parse(readFileSync(one('source'), 'utf8'));
  restored = JSON.parse(readFileSync(one('restored'), 'utf8'));
  if (one('target-kind')) restored.targetKind = one('target-kind');
  diff = semanticRecoveryDiff(source, restored);
  label = 'operator manifest diff';
} else {
  console.error('usage: --recorded-real | --recorded-real-v2 | --source before.json --restored after.json | --source-bundle dir --restored-bundle dir');
  process.exit(2);
}

const ephemeral = !process.env.BB_PRIVATE_KEY;
const keys = ephemeral ? generateConnectorKeyPair()
  : { privateKey: process.env.BB_PRIVATE_KEY, publicKey: one('public-key') || null };
const certificate = signRecoveryCertificate(buildRecoveryCertificate({
  diff, sourceManifest: source, restoredManifest: restored,
  prevCertificateHash: one('prev-hash') || null,
  issuedAt: new Date().toISOString(),
  issuer: one('issuer') || (ephemeral
    ? 'ephemeral examiner key (labelled; private key discarded)'
    : 'operator connector key'),
  claimCleanSite: has('claim-clean-site'),
}), keys.privateKey);

// --remediation adds the PROJECTED — NOT PROVEN what-if plan beside the
// diff. It is never embedded in the certificate and never alters the
// actual score/verdict.
const remediation = has('remediation')
  ? remediationPlan(diff, { assumeComponents:
      (one('assume') || '').split(',').map(s => s.trim()).filter(Boolean) })
  : undefined;
const out = { label, diff, certificate,
  ...(remediation ? { remediation,
    remediationNote: 'PROJECTED — NOT PROVEN: remediation projections '
      + 'assume evidence is obtained AND a re-diff shows IDENTICAL; the '
      + 'certificate and actual score/verdict are unchanged.' } : {}),
  publicKey: keys.publicKey,
  signingKey: ephemeral ? 'ephemeral (private key discarded, never written to disk)'
    : 'BB_PRIVATE_KEY (operator connector key)',
  verify: 'node connector/verify-recovery-certificate.mjs cert.json <publicKey>  |  python3 connector/verify-recovery-certificate.py cert.json <publicKey>' };
if (one('out')) writeFileSync(one('out'), JSON.stringify(certificate, null, 2));
console.log(JSON.stringify(out, null, 2));
if (resolve(process.argv[1] || '') !== resolve(new URL(import.meta.url).pathname))
  process.exit(0);
