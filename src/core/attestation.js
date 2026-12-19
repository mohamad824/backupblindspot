// Recovery Attestation Record: a portable, third-party-verifiable record of
// one BackupBlindspot examination — verdicts, evidence audits, drill result,
// scope fingerprint, receipt head, verifier identity, expiry. It is a
// record of an examination at a timestamp, NOT a certificate from an
// authority and NOT a guarantee of recovery. Signing happens outside Forge
// by the verifier/connector (private keys are never stored in Forge KVS);
// the app emits the unsigned record + hash, connector/sign-attestation.mjs
// signs it, connector/verify-evidence.mjs verifies it independently.
import { createHash, createPublicKey, createPrivateKey, sign as cryptoSign, verify as cryptoVerify } from 'node:crypto';
import { canonical, POLICY_VERSION, parseTimestamp } from './engine.js';

export const ATTESTATION_SCHEMA = 'backupblindspot.attestation/v1';
export const ATTESTATION_STATEMENT = 'This record attests the result of one BackupBlindspot examination at the stated time and scope fingerprint. It is evidence of that examination, not a guarantee that recovery will succeed.';
const sha256 = s => createHash('sha256').update(s).digest('hex');

export function buildAttestationRecord({ record, result, receiptHash, verifier, issuedAt, validDays = 7 }) {
  const issued = parseTimestamp(issuedAt);
  if (!Number.isFinite(issued)) throw new Error('attestation issuedAt must be a valid ISO timestamp');
  const body = {
    schema: ATTESTATION_SCHEMA, policyVersion: POLICY_VERSION,
    recordId: record?.id || null, tenantId: result?.tenantId || record?.siteId || null,
    issuedAt, expiresAt: new Date(issued + validDays * 864e5).toISOString(),
    coverage: result?.coverage || 'UNVERIFIED', recovery: result?.recovery || 'UNVERIFIED',
    overall: result?.overall || 'UNVERIFIED / UNVERIFIED',
    proofLevel: result?.proofLevel ?? 0,
    passed: result?.passed ?? 0, total: result?.total ?? 0,
    failedRules: result?.failedRules || [], blindspots: result?.blindspots || [],
    scopeFingerprint: result?.fingerprint || null,
    receiptHash: receiptHash || null,
    evidenceAudits: (result?.audits || []).map(a => ({ connectorId: a.connectorId,
      alg: a.alg, trustLevel: a.trustLevel, digestVerified: a.digestVerified,
      signatureVerified: a.signatureVerified, source: a.source, checkedAt: a.checkedAt })),
    // Verifier identity is bound to a key: keyId + SHA-256 fingerprint of
    // the Ed25519 public key that must sign. A name without the matching
    // key proves nothing; verification rejects any other key.
    verifier: { identity: verifier?.identity || 'unidentified verifier',
      role: verifier?.role || 'examiner',
      keyId: verifier?.keyId || null,
      keyFingerprint: verifier?.keyFingerprint || null },
    statement: ATTESTATION_STATEMENT,
  };
  return { ...body, attestationHash: sha256(canonical(body)) };
}

export const publicKeyFingerprint = publicKeyBase64Der =>
  createHash('sha256').update(Buffer.from(publicKeyBase64Der, 'base64')).digest('hex');

export function signAttestation(record, privateKeyPem, keyId = null) {
  const { attestationHash, ...body } = record;
  if (sha256(canonical(body)) !== attestationHash)
    throw new Error('attestation hash mismatch: refusing to sign tampered record');
  // Derive the signing key's fingerprint and bind it into the signed body:
  // if the record already declares a verifier key, it must be this key.
  const pubDer = createPublicKey(createPrivateKey(privateKeyPem))
    .export({ format: 'der', type: 'spki' }).toString('base64');
  const fingerprint = publicKeyFingerprint(pubDer);
  const declared = record.verifier?.keyFingerprint;
  if (declared && declared !== fingerprint)
    throw new Error('signing key does not match verifier keyFingerprint declared in record: refusing to sign under another identity');
  const declaredKeyId = record.verifier?.keyId || null;
  if (keyId && declaredKeyId && keyId !== declaredKeyId)
    throw new Error('keyId does not match verifier keyId declared in record');
  const boundBody = { ...body, verifier: { ...body.verifier,
    keyId: declaredKeyId || keyId || null, keyFingerprint: fingerprint } };
  const bound = { ...boundBody, attestationHash: sha256(canonical(boundBody)) };
  return { ...bound, signature: { alg: 'ed25519', keyId: bound.verifier.keyId,
    keyFingerprint: fingerprint,
    value: cryptoSign(null, Buffer.from(canonical(bound)), privateKeyPem).toString('base64') } };
}

export function verifyAttestation(signed, publicKeyBase64Der, now = Date.now()) {
  const fail = reason => ({ ok: false, reason });
  if (!signed || signed.schema !== ATTESTATION_SCHEMA) return fail('not a BackupBlindspot attestation record');
  const { signature, attestationHash, ...body } = signed;
  if (!attestationHash || sha256(canonical(body)) !== attestationHash)
    return fail('attestation hash mismatch (tampered)');
  const expires = parseTimestamp(signed.expiresAt);
  const issued = parseTimestamp(signed.issuedAt);
  if (!Number.isFinite(expires) || !Number.isFinite(issued)) return fail('attestation timestamps invalid');
  if (issued > now + 5 * 60 * 1000) return fail('attestation future-dated');
  if (expires <= now) return fail('attestation expired: examination no longer current');
  if (expires - issued > 90 * 864e5) return fail('attestation validity window exceeds 90 days');
  // Internal consistency: a signed record whose verdict contradicts its own
  // rule counts is not a valid examination record, whoever signed it.
  if (!Number.isSafeInteger(signed.passed) || !Number.isSafeInteger(signed.total) ||
      signed.passed < 0 || signed.total <= 0 || signed.passed > signed.total ||
      !Array.isArray(signed.failedRules) ||
      signed.failedRules.length !== signed.total - signed.passed)
    return fail('attestation rule counts inconsistent with failedRules');
  if (signed.recovery === 'RECOVERABLE' &&
      (signed.coverage !== 'COVERED' || signed.passed !== signed.total ||
       signed.failedRules.length !== 0 || signed.proofLevel !== 5))
    return fail('attestation claims RECOVERABLE without full rule pass / proof level 5');
  if (!signature?.value || signature.alg !== 'ed25519')
    return fail('unsigned attestation record (hash alone is not proof of verifier)');
  // Identity binding: the verifier named in the body must be the key that
  // signed, and the key supplied for verification must be that same key
  // (fingerprint compared out-of-band against the enrolled verifier key).
  const expectedFingerprint = publicKeyFingerprint(publicKeyBase64Der);
  if (!signed.verifier?.keyFingerprint)
    return fail('verifier identity not bound to a key fingerprint');
  if (signed.verifier.keyFingerprint !== expectedFingerprint)
    return fail('verifier keyFingerprint does not match supplied public key (identity not bound)');
  if (signature.keyFingerprint && signature.keyFingerprint !== expectedFingerprint)
    return fail('signature keyFingerprint mismatch');
  if ((signature.keyId || null) !== (signed.verifier.keyId || null))
    return fail('signature keyId does not match verifier keyId');
  try {
    const key = createPublicKey({ key: Buffer.from(publicKeyBase64Der, 'base64'), format: 'der', type: 'spki' });
    const { signature: _s, ...unsigned } = signed;
    if (!cryptoVerify(null, Buffer.from(canonical(unsigned)), key, Buffer.from(signature.value, 'base64')))
      return fail('Ed25519 signature invalid');
  } catch (e) { return fail(`verification error: ${e.message}`); }
  return { ok: true, recordId: signed.recordId, coverage: signed.coverage,
    recovery: signed.recovery, issuedAt: signed.issuedAt, expiresAt: signed.expiresAt,
    verifier: signed.verifier, receiptHash: signed.receiptHash };
}
