// Atomic anti-replay nonce consumption.
// Forge KVS set with keyPolicy FAIL_IF_EXISTS is an atomic create: exactly
// one writer wins a nonce, across instances. The claim binds connector,
// tenant/site, record, kind, digest and expiry. Re-evaluating the exact
// same evidence on the same record is idempotent; the same nonce with any
// different payload/record/kind/site is rejected as replay.
import { createHash } from 'node:crypto';

export const nonceKey = (connectorId, siteId, nonce, kind = '') =>
  `nonce-claim:${createHash('sha256').update(`${connectorId}\n${siteId}\n${kind}\n${nonce}`).digest('hex')}`;

export async function consumeNonce(kv, evidence, record) {
  const claim = {
    connectorId: evidence.connectorId, siteId: record.siteId,
    recordId: record.id, kind: evidence.kind, nonce: evidence.nonce,
    digest: evidence.digest, expiresAt: evidence.expiresAt,
    claimedAt: new Date().toISOString(),
  };
  const key = nonceKey(claim.connectorId, claim.siteId, claim.nonce, claim.kind);
  try {
    await kv.set(key, claim, { keyPolicy: 'FAIL_IF_EXISTS' });
    return { ok: true, firstUse: true, claim };
  } catch (e) {
    const existing = await kv.get(key).catch(() => null);
    if (!existing) throw e;
    const same = existing.connectorId === claim.connectorId &&
      existing.siteId === claim.siteId && existing.recordId === claim.recordId &&
      existing.kind === claim.kind && existing.digest === claim.digest &&
      existing.expiresAt === claim.expiresAt;
    return same
      ? { ok: true, firstUse: false, claim: existing }
      : { ok: false, reason: `anti-replay: nonce already consumed for ${existing.recordId}/${existing.kind} with a different payload`, claim: existing };
  }
}

export async function consumeEvidenceNonces(kv, record, audits = []) {
  const accepted = new Set(audits.map(a => `${a.connectorId}:${a.nonce}`));
  for (const ev of [record.coverageEvidence, record.drillEvidence, record.dependencyEvidence]) {
    if (!ev?.nonce || !accepted.has(`${ev.connectorId}:${ev.nonce}`)) continue;
    const r = await consumeNonce(kv, ev, record);
    if (!r.ok) return r;
  }
  return { ok: true };
}
