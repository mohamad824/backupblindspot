// Connector trust enrollment: production keys are approved by a site admin
// (or an admin-configured allowlist), bound to one tenant, and stored in the
// trust registry — never accepted from the record owner's payload.
import { createHash, createPublicKey } from 'node:crypto';

export const trustKey = (siteId, connectorId) => `trust:connector:${siteId}:${connectorId}`;

export function keyFingerprint(publicKeyB64) {
  return createHash('sha256').update(Buffer.from(publicKeyB64, 'base64')).digest('hex');
}

export function validateEnrollment(payload, tenantId, principal) {
  const fail = reason => ({ ok: false, reason });
  if (!principal) return fail('Forbidden: no trusted principal.');
  if (!tenantId) return fail('Forbidden: invocation tenant (cloudId) unavailable; enrollment is tenant-bound.');
  const connectorId = String(payload?.connectorId || '');
  if (!/^[A-Za-z0-9][A-Za-z0-9._-]{1,99}$/.test(connectorId)) return fail('connectorId invalid.');
  if (connectorId === 'demo-connector') return fail('demo-connector is reserved for labelled demo records.');
  const kinds = Array.isArray(payload?.kinds)
    ? [...new Set(payload.kinds.filter(k => ['coverage', 'drill', 'dependency'].includes(k)))] : [];
  if (!kinds.length) return fail('kinds must include coverage, drill and/or dependency.');
  const publicKey = String(payload?.publicKey || '');
  try {
    const key = createPublicKey({ key: Buffer.from(publicKey, 'base64'), format: 'der', type: 'spki' });
    if (key.asymmetricKeyType !== 'ed25519') return fail('public key must be Ed25519.');
  } catch { return fail('publicKey is not a valid Ed25519 SPKI key.'); }
  return { ok: true, enrollment: {
    connectorId, siteId: tenantId, publicKey, kinds,
    keyId: payload?.keyId ? String(payload.keyId).slice(0, 100) : null,
    keyFingerprint: keyFingerprint(publicKey),
    status: 'approved', trustLevel: 'admin-enrolled',
    approvedBy: principal, approvedAt: new Date().toISOString(),
  } };
}

export function isTrustAdmin(principal, env = process.env) {
  const allow = String(env.BACKUPBLINDSPOT_TRUST_ADMINS || '')
    .split(',').map(s => s.trim()).filter(Boolean);
  return !!principal && allow.includes(principal);
}
