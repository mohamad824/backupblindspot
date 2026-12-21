#!/usr/bin/env node
// Independent verifier for Recovery Evidence Certificates
// (backupblindspot.recovery-evidence-certificate/v1). Deliberately does NOT
// import the app engine: canonical JSON follows the published spec in
// docs/CONNECTORS.md and the policy checks re-derive the honest boundary
// from the certificate itself:
//   - all 6 components classified, weights/credits sane, UNVERIFIED = 0
//   - score re-derivable from component credits; never 100 unless complete
//   - non-tenant target => productionEvidence=false, clean-tenant restore
//     stated not proven, verdict never claims clean-site proven
//   - hash chain link (optional expected prev hash), expiry, Ed25519 sig
// Usage: node connector/verify-recovery-certificate.mjs cert.json <publicKeyBase64Der> [prevCertificateHash]
import { createHash, createPublicKey, verify as cryptoVerify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const SCHEMA = 'backupblindspot.recovery-evidence-certificate/v1';
const WEIGHTS = { data: 30, configuration: 15, permission: 20, workflow: 15,
  user: 10, dependency: 10 };
const STATUSES = ['IDENTICAL', 'CHANGED', 'MISSING', 'UNVERIFIED'];
const TENANT_KINDS = ['atlassian-tenant', 'vendor-tenant'];

export function canonicalJson(v) {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'number') {
    if (!Number.isFinite(v) || (Number.isInteger(v) && !Number.isSafeInteger(v)))
      throw new Error('canonical: unsafe number');
    return JSON.stringify(v);
  }
  if (typeof v === 'string') return JSON.stringify(v);
  if (typeof v === 'boolean') return JSON.stringify(v);
  if (Array.isArray(v))
    return `[${v.map(x => (x === undefined ? 'null' : canonicalJson(x))).join(',')}]`;
  if (typeof v === 'object')
    return `{${Object.keys(v).filter(k => v[k] !== undefined).sort()
      .map(k => `${canonicalJson(k)}:${canonicalJson(v[k])}`).join(',')}}`;
  throw new Error(`canonical: unsupported type ${typeof v}`);
}
const sha256 = s => createHash('sha256').update(s).digest('hex');

export function verifyCertificate(cert, publicKeyB64Der, expectedPrevHash, now = Date.now()) {
  const fail = reason => ({ ok: false, reason });
  if (!cert || cert.schema !== SCHEMA) return fail('not a Recovery Evidence Certificate');
  const { signature, certificateHash, ...body } = cert;
  let hashOk = false;
  try { hashOk = sha256(canonicalJson(body)) === certificateHash; } catch { hashOk = false; }
  if (!hashOk) return fail('certificate hash mismatch (tampered)');
  const issued = Date.parse(cert.issuedAt); const expires = Date.parse(cert.expiresAt);
  if (!Number.isFinite(issued) || !Number.isFinite(expires))
    return fail('certificate timestamps invalid');
  if (issued > now + 5 * 60 * 1000) return fail('certificate future-dated');
  if (expires <= now) return fail('certificate expired');
  if (expectedPrevHash !== undefined &&
      (cert.prevCertificateHash || null) !== (expectedPrevHash || null))
    return fail('certificate hash-chain link mismatch (prevCertificateHash)');
  if (!TENANT_KINDS.includes(cert.targetKind)) {
    if (cert.productionEvidence !== false)
      return fail('non-tenant target certificate must carry productionEvidence=false');
    if (!(cert.notProven || []).includes('pure clean/empty Atlassian tenant restore'))
      return fail('non-tenant certificate must state pure clean/empty Atlassian tenant restore as not proven');
    if (/clean-site restore proven|tenant restore proven/i.test(String(cert.verdict || '')))
      return fail('isolated/undeclared target relabelled as clean-site/tenant restore proven');
  }
  const comps = cert.components;
  if (!Array.isArray(comps) || comps.length !== 6 ||
      !Object.keys(WEIGHTS).every(n => comps.some(c => c?.component === n)))
    return fail('certificate must classify all 6 components');
  let derived = 0; let complete = true;
  for (const c of comps) {
    if (!STATUSES.includes(c.status) || c.weight !== WEIGHTS[c.component] ||
        typeof c.credit !== 'number' || !(c.credit >= 0 && c.credit <= 1))
      return fail(`component ${c.component} malformed`);
    if (c.status === 'UNVERIFIED' && c.credit !== 0)
      return fail(`UNVERIFIED component ${c.component} must carry zero credit`);
    if (c.status === 'IDENTICAL' && c.credit !== 1)
      return fail(`IDENTICAL component ${c.component} must carry full credit`);
    if (c.status !== 'IDENTICAL' && c.credit >= 1)
      return fail(`non-identical component ${c.component} cannot carry full credit`);
    if (c.status !== 'IDENTICAL') complete = false;
    derived += WEIGHTS[c.component] * c.credit;
  }
  derived = Number(derived.toFixed(1));
  if (!complete) derived = Math.min(derived, 99.9);
  if (cert.score !== derived || cert.complete !== complete)
    return fail(`score ${cert.score} not re-derivable (derived ${derived})`);
  if (cert.score >= 100 && !complete)
    return fail('certificate claims 100 over an incomplete diff');
  // Verdict tier re-derived: PARTIALLY PROVEN only for a complete
  // capture (zero UNVERIFIED) scoring >= 70; never RECOVERABLE.
  const unverifiedCount = comps.filter(c => c.status === 'UNVERIFIED').length;
  const derivedTier = complete ? 'IDENTICAL'
    : unverifiedCount === 0 && derived >= 70 ? 'PARTIALLY_PROVEN'
    : 'NOT_PROVEN';
  if (cert.verdictTier != null && cert.verdictTier !== derivedTier)
    return fail(`verdictTier ${cert.verdictTier} inconsistent with components (derived ${derivedTier})`);
  if (/PARTIALLY PROVEN/.test(String(cert.verdict || '')) &&
      derivedTier !== 'PARTIALLY_PROVEN')
    return fail('certificate claims PARTIALLY PROVEN without score >= 70 and zero UNVERIFIED components');
  if (signature?.alg !== 'ed25519' || !signature.value)
    return fail('unsigned certificate (hash alone is not proof of examiner)');
  const fp = sha256(Buffer.from(publicKeyB64Der, 'base64'));
  if (signature.keyFingerprint !== fp)
    return fail('signature keyFingerprint does not match supplied public key');
  const { signature: _s, ...unsigned } = cert;
  try {
    const key = createPublicKey({ key: Buffer.from(publicKeyB64Der, 'base64'),
      type: 'spki', format: 'der' });
    if (!cryptoVerify(null, Buffer.from(canonicalJson(unsigned)), key,
        Buffer.from(signature.value, 'base64')))
      return fail('Ed25519 signature invalid');
  } catch (e) { return fail(`verification error: ${e.message}`); }
  return { ok: true, score: cert.score, complete: cert.complete,
    targetKind: cert.targetKind, productionEvidence: cert.productionEvidence,
    certificateHash, verifier: 'node-independent' };
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  const cert = JSON.parse(readFileSync(process.argv[2], 'utf8'));
  const result = verifyCertificate(cert, process.argv[3], process.argv[4]);
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.ok ? 0 : 1);
}
