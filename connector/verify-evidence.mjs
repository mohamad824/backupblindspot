// Independent evidence verifier. Deliberately does NOT import the app engine:
// it re-implements canonical JSON, payload digest and the signature envelope
// from the published spec (docs/CONNECTORS.md) so a third party can check a
// signed evidence file with only the enrolled public key. If this verifier
// and the engine ever disagree, that is a bug worth failing closed on.
//
// Usage: node connector/verify-evidence.mjs evidence.json <publicKeyBase64Der>
import { createHash, createPublicKey, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const canonical = v => v === null || typeof v !== 'object' ? JSON.stringify(v)
  : Array.isArray(v) ? `[${v.map(canonical).join(',')}]`
  : `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
const sha256 = s => createHash('sha256').update(s).digest('hex'); // string or Buffer

export function verifyEvidenceIndependent(ev, publicKeyBase64Der, now = Date.now()) {
  const fail = reason => ({ ok: false, reason });
  if (!ev || typeof ev !== 'object') return fail('not an evidence object');
  if (ev.digest !== sha256(canonical(ev.payload))) return fail('digest does not match payload');
  if (!ev.nonce || ev.nonce.length < 8) return fail('nonce missing/short');
  const expires = Date.parse(ev.expiresAt); const checked = Date.parse(ev.checkedAt);
  if (!Number.isFinite(expires) || !Number.isFinite(checked)) return fail('timestamps invalid');
  if (expires <= now) return fail('evidence expired');
  if (checked > now + 5 * 60 * 1000) return fail('checkedAt future-dated');
  const c = ev.payload?.completeness;
  if (!c?.complete || c.itemCount !== ev.payload?.items?.length)
    return fail('completeness attestation missing or itemCount lies');
  if (ev.signature?.alg !== 'ed25519') return fail('only ed25519 independently verifiable here');
  const envelope = canonical({ connectorId: ev.connectorId, kind: ev.kind, source: ev.source,
    checkedAt: ev.checkedAt, nonce: ev.nonce, expiresAt: ev.expiresAt,
    recordId: ev.recordId, siteId: ev.payload?.siteId || null,
    digest: ev.digest, payload: ev.payload });
  try {
    const key = createPublicKey({ key: Buffer.from(publicKeyBase64Der, 'base64'), format: 'der', type: 'spki' });
    if (!verify(null, Buffer.from(envelope), key, Buffer.from(ev.signature.value, 'base64')))
      return fail('Ed25519 signature invalid');
  } catch (e) { return fail(`verification error: ${e.message}`); }
  return { ok: true, connectorId: ev.connectorId, kind: ev.kind, recordId: ev.recordId,
    siteId: ev.payload.siteId, checkedAt: ev.checkedAt, expiresAt: ev.expiresAt };
}

// Independent attestation verification (same no-engine-import rule).
export function verifyAttestationIndependent(rec, publicKeyBase64Der, now = Date.now()) {
  const fail = reason => ({ ok: false, reason });
  if (!rec || rec.schema !== 'backupblindspot.attestation/v1')
    return fail('not a BackupBlindspot attestation record');
  const { signature, attestationHash, ...body } = rec;
  if (!attestationHash || sha256(canonical(body)) !== attestationHash)
    return fail('attestation hash mismatch (tampered)');
  const expires = Date.parse(rec.expiresAt); const issued = Date.parse(rec.issuedAt);
  if (!Number.isFinite(expires) || !Number.isFinite(issued)) return fail('attestation timestamps invalid');
  if (issued > now + 5 * 60 * 1000) return fail('attestation future-dated');
  if (expires <= now) return fail('attestation expired');
  if (!signature?.value || signature.alg !== 'ed25519') return fail('unsigned attestation record');
  const expectedFingerprint = sha256(Buffer.from(publicKeyBase64Der, 'base64'));
  if (!rec.verifier?.keyFingerprint) return fail('verifier identity not bound to a key fingerprint');
  if (rec.verifier.keyFingerprint !== expectedFingerprint)
    return fail('verifier keyFingerprint does not match supplied public key (identity not bound)');
  if (signature.keyFingerprint && signature.keyFingerprint !== expectedFingerprint)
    return fail('signature keyFingerprint mismatch');
  if ((signature.keyId || null) !== (rec.verifier.keyId || null))
    return fail('signature keyId does not match verifier keyId');
  try {
    const key = createPublicKey({ key: Buffer.from(publicKeyBase64Der, 'base64'), format: 'der', type: 'spki' });
    const { signature: _s, ...unsigned } = rec;
    if (!verify(null, Buffer.from(canonical(unsigned)), key, Buffer.from(signature.value, 'base64')))
      return fail('Ed25519 signature invalid');
  } catch (e) { return fail(`verification error: ${e.message}`); }
  return { ok: true, recordId: rec.recordId, coverage: rec.coverage, recovery: rec.recovery,
    issuedAt: rec.issuedAt, expiresAt: rec.expiresAt, verifier: rec.verifier };
}

if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  const ev = JSON.parse(readFileSync(process.argv[2], 'utf8'));
  const result = ev.schema === 'backupblindspot.attestation/v1'
    ? verifyAttestationIndependent(ev, process.argv[3])
    : verifyEvidenceIndependent(ev, process.argv[3]);
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.ok ? 0 : 1);
}
