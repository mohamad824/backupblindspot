// Recovery Attestation Record: a portable, third-party-verifiable record of
// one BackupBlindspot examination — verdicts, evidence audits, drill result,
// scope fingerprint, receipt head, verifier identity, expiry. It is a
// record of an examination at a timestamp, NOT a certificate from an
// authority and NOT a guarantee of recovery. Signing happens outside Forge
// by the verifier/connector (private keys are never stored in Forge KVS);
// the app emits the unsigned record + hash, connector/sign-attestation.mjs
// signs it, connector/verify-evidence.mjs verifies it independently.
import { createHash, createPublicKey, sign as cryptoSign, verify as cryptoVerify } from 'node:crypto';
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
    verifier: { identity: verifier?.identity || 'unidentified verifier',
      role: verifier?.role || 'examiner' },
    statement: ATTESTATION_STATEMENT,
  };
  return { ...body, attestationHash: sha256(canonical(body)) };
}

export function signAttestation(record, privateKeyPem, keyId = null) {
  const { attestationHash, ...body } = record;
  if (sha256(canonical(body)) !== attestationHash)
    throw new Error('attestation hash mismatch: refusing to sign tampered record');
  return { ...record, signature: { alg: 'ed25519', keyId,
    value: cryptoSign(null, Buffer.from(canonical(record)), privateKeyPem).toString('base64') } };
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
  if (!signature?.value || signature.alg !== 'ed25519')
    return fail('unsigned attestation record (hash alone is not proof of verifier)');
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
