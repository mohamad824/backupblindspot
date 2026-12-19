// Authorization from trusted Forge principal only. UI resolvers expose
// context.accountId; Rovo/MCP action functions expose
// context.principal.accountId (Forge Function Arguments), and the platform
// may also populate payload.context.accountId deterministically. Model-
// supplied top-level action inputs are never trusted for identity.
export const principalOf = c => c?.accountId || c?.principal?.accountId ||
  (typeof c?.principal === 'string' ? c.principal : null) || null;
export const actionPrincipalOf = (payload, context) =>
  principalOf(context) || payload?.context?.accountId || null;
export function isAuthorized(r, p, tenantId = null) {
  if (r?.siteShared) return !!p && (!tenantId || !r.siteId ||
    r.siteId === tenantId || r.siteId === 'unbound-live-site');
  if (!r?.ownerAccountId) return true;
  if (!p) return false;
  return p === r.ownerAccountId || (r.authorizedAccountIds || []).includes(p);
}
export function authorizeRecord(r, p, a = 'inspect', tenantId = null) {
  return isAuthorized(r, p, tenantId) ? { ok: true } :
    { ok: false, error: `Forbidden: principal ${p || 'anonymous'} is not authorized to ${a} record ${r?.id}.` };
}
export function authorizeRegistration(existing, p, id) {
  if (!p) return { ok: false, error: 'Forbidden: no trusted principal; cannot register anonymously.' };
  if (existing?.ownerAccountId && p !== existing.ownerAccountId &&
      !(existing.authorizedAccountIds || []).includes(p))
    return { ok: false, error: `Forbidden: record ${id} is owned by another principal.` };
  return { ok: true, ownerAccountId: existing?.ownerAccountId || p };
}
