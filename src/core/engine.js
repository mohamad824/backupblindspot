// BackupBlindspot deterministic engine. Two separate machines:
//  1) Backup Coverage Intelligence: COVERED / PARTIAL / UNCOVERED / UNVERIFIED
//  2) Recovery Readiness Verdict: RECOVERABLE / PARTIAL / BLOCKED /
//     UNVERIFIED / STALE-DRILL
// Coverage never automatically means recoverable. Metadata alone never
// produces RECOVERABLE: only a fresh, signed, content-validated restore
// drill whose scope fingerprint still matches today's live inventory does.
import { createHash, createPublicKey, verify as cryptoVerify, createHmac, timingSafeEqual } from 'node:crypto';

export const POLICY_VERSION = 'backupblindspot.policy/v5';
import { semanticValidationOk } from './semantic-validator.js';
import { validateDependencyGraph, validateDependencyInventory,
  REQUIRED_DEPENDENCY_INVENTORY_CLASSES } from './dependency-graph.js';
import { reconcileRecoveryEvidence, reconcileDependencyScope } from './reconciliation.js';
import { inferCandidateDependencies } from './candidate-dependencies.js';
import { diffSummaryOk } from './semantic-recovery-diff.js';
export const COVERAGE_STATUSES = ['covered', 'partial', 'uncovered', 'unverified'];
export const BACKUP_STATUSES = ['complete', 'incomplete', 'failed', 'expired'];
export const CLOCK_SKEW_MS = 5 * 60 * 1000;
export const CRITICAL_SURFACES = ['jira', 'confluence', 'attachments', 'automation',
  'assets', 'marketplaceAppData', 'configuration', 'identityAdmin'];
export const DRILL_FRESH_MS = 90 * 24 * 3600 * 1000;
export const EVIDENCE_FRESH_MS = 7 * 24 * 3600 * 1000;

// Canonical JSON with explicit semantics (audit round 3): object keys sorted
// by UTF-16 code unit, undefined object values dropped / array values null
// (JSON semantics), non-finite or unsafe-integer numbers and lone surrogates
// rejected by throwing — a digest over ambiguous numbers is not evidence.
export function canonical(v) {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'number') {
    if (!Number.isFinite(v) || (Number.isInteger(v) && !Number.isSafeInteger(v)))
      throw new Error(`canonical: unsafe number ${v}`);
    return JSON.stringify(v);
  }
  if (typeof v === 'string') {
    if (/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(v))
      throw new Error('canonical: lone surrogate in string');
    return JSON.stringify(v);
  }
  if (typeof v === 'boolean') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(x => x === undefined ? 'null' : canonical(x)).join(',')}]`;
  if (typeof v === 'object')
    return `{${Object.keys(v).filter(k => v[k] !== undefined).sort()
      .map(k => `${canonical(k)}:${canonical(v[k])}`).join(',')}}`;
  throw new Error(`canonical: unsupported type ${typeof v}`);
}
export const sha256 = s => createHash('sha256').update(s).digest('hex');
export const payloadDigest = p => sha256(canonical(p));
export const scopeFingerprint = inventory => sha256(canonical({
  tenantId: inventory?.tenantId || inventory?.siteId || null,
  projects: [...new Set(inventory?.projects || [])].sort(),
  spaces: [...new Set(inventory?.spaces || [])].sort(),
  surfaces: [...new Set(inventory?.surfaces || [])].sort(),
}));
// Strict ISO-8601 only: Date.parse alone accepts junk and yields NaN that
// comparisons silently pass. Every evidence timestamp goes through here.
export function parseTimestamp(value) {
  if (typeof value !== 'string' ||
      !/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}(\.\d{1,3})?(Z|[+-]\d{2}:\d{2})$/.test(value)) return NaN;
  const t = Date.parse(value);
  if (!Number.isFinite(t)) return NaN;
  // Reject calendar normalization (2026-02-30 -> Mar 2, T24:00 -> next day):
  // the written components must round-trip in the written offset.
  const m = value.match(/^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})/);
  const off = value.endsWith('Z') ? 0
    : (value.slice(-6, -5) === '-' ? -1 : 1) *
      (Number(value.slice(-5, -3)) * 60 + Number(value.slice(-2)));
  const d = new Date(t + off * 60000);
  const ok = d.getUTCFullYear() === Number(m[1]) && d.getUTCMonth() + 1 === Number(m[2]) &&
    d.getUTCDate() === Number(m[3]) && d.getUTCHours() === Number(m[4]) &&
    d.getUTCMinutes() === Number(m[5]) && d.getUTCSeconds() === Number(m[6]) &&
    Number(m[1]) >= 1970 && Number(m[4]) <= 23 && Number(m[5]) <= 59 && Number(m[6]) <= 60;
  return ok ? t : NaN;
}
export const isFreshTimestamp = (value, now, maxAgeMs) => {
  const t = parseTimestamp(value);
  return Number.isFinite(t) && t <= now + CLOCK_SKEW_MS && now - t <= maxAgeMs;
};

const SECRET_KEYS = /^(secret|password|token|apiKey|key|privateKey|credentialValue)$/i;
export function stripSecrets(v) {
  if (Array.isArray(v)) return v.map(stripSecrets);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v)
    .filter(([k]) => !SECRET_KEYS.test(k)).map(([k, x]) => [k, stripSecrets(x)]));
  return v;
}
// Signature binds connector, kind, source, record, tenant/site, nonce and
// expiry — transplanting evidence to another record/site or re-dating it
// breaks the signature, not just a lookup.
export const evidenceEnvelope = e => canonical({ connectorId: e.connectorId, kind: e.kind,
  source: e.source, checkedAt: e.checkedAt, nonce: e.nonce, expiresAt: e.expiresAt,
  recordId: e.recordId, siteId: e.payload?.siteId || null, digest: e.digest, payload: e.payload });

// Trust resolution. Production connector keys NEVER come from the record
// owner payload: they come from admin-approved enrollment (ctx.trustedConnectors,
// loaded from the trust registry) or admin-configured HMAC env, each bound to
// one tenant/site and authorized kinds. Demo keys are accepted only on
// explicitly demo records and are labelled demo in the audit.
export function resolveTrust(ev, record, kind, ctx = {}) {
  const fail = reason => ({ ok: false, reason });
  const enrolled = ctx.trustedConnectors?.[ev.connectorId];
  const hmac = ctx.hmacConnectors?.[ev.connectorId];
  const demoKey = record?.connectors?.[ev.connectorId];
  let trust = null;
  if (enrolled) trust = { ...enrolled, trustLevel: enrolled.trustLevel || 'admin-enrolled' };
  else if (hmac && typeof hmac === 'object' && hmac.secret)
    trust = { ...hmac, trustLevel: 'admin-configured-hmac' };
  else if (demoKey?.trustLevel === 'demo') {
    if (!(record?.demo || record?.environment === 'demo'))
      return fail('demo connector key presented on a production record (demo/production separation)');
    trust = { ...demoKey, trustLevel: 'demo' };
  } else if (demoKey)
    return fail('self-registered connector key on the record is not trusted; admin enrollment required');
  else if (hmac) return fail('HMAC connector is not tenant/kind bound in admin configuration');
  else return fail(`connector ${ev.connectorId} is not admin-enrolled for this tenant`);
  if (trust.status && trust.status !== 'approved') return fail(`connector trust status ${trust.status}`);
  if (!(trust.kinds || []).includes(kind)) return fail(`connector not authorized for ${kind}`);
  if (!trust.siteId || trust.siteId !== record?.siteId)
    return fail('connector trust is bound to a different tenant/site');
  if (ctx.tenantId && trust.siteId !== ctx.tenantId)
    return fail('connector trust tenant does not match invocation tenant');
  return { ok: true, trust };
}

// Verify signed connector evidence. Signature proves origin+integrity only,
// never that the source told the truth; content validation is separate.
export function verifySignedEvidence(ev, record, kind, now, ctx = {}) {
  const fail = reason => ({ ok: false, reason });
  if (!ev || typeof ev !== 'object') return fail('no evidence supplied');
  if (ev.kind !== kind) return fail(`evidence kind ${ev.kind} != ${kind}`);
  if (!ev.connectorId || typeof ev.connectorId !== 'string') return fail('connectorId missing');
  if (ev.recordId !== record?.id) return fail('evidence recordId mismatch (transplant/replay?)');
  const resolved = resolveTrust(ev, record, kind, ctx);
  if (!resolved.ok) return resolved;
  const trust = resolved.trust;
  let digestOk = false;
  try { digestOk = !!ev.payload && ev.digest === payloadDigest(ev.payload); }
  catch { return fail('payload cannot be canonically digested (unsafe number/string)'); }
  if (!digestOk) return fail('digest does not match payload');
  if (ev.payload.siteId !== record.siteId) return fail('evidence subject site mismatch (replay?)');
  if (ctx.tenantId && ev.payload.siteId !== ctx.tenantId)
    return fail('evidence tenant does not match invocation tenant');
  const checked = parseTimestamp(ev.checkedAt);
  if (!Number.isFinite(checked)) return fail('checkedAt is not a valid ISO timestamp');
  if (checked > now + CLOCK_SKEW_MS) return fail('checkedAt future-dated');
  if (now - checked > EVIDENCE_FRESH_MS) return fail('evidence stale (>7d)');
  const expires = parseTimestamp(ev.expiresAt);
  if (!ev.nonce || typeof ev.nonce !== 'string' || ev.nonce.length < 8)
    return fail('nonce missing or too short');
  if (!Number.isFinite(expires)) return fail('expiresAt is not a valid ISO timestamp');
  if (expires <= now) return fail('evidence expired');
  if (expires <= checked || expires - checked > EVIDENCE_FRESH_MS + CLOCK_SKEW_MS)
    return fail('evidence expiry window invalid (>7d from checkedAt)');
  const sig = ev.signature;
  if (!sig?.value || typeof sig.value !== 'string' ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(sig.value) || sig.value.length % 4 !== 0 ||
      Buffer.from(sig.value, 'base64').toString('base64') !== sig.value)
    return fail('unsigned or non-canonical base64 signature (digest-only is not proof)');
  let envelope;
  try { envelope = evidenceEnvelope(ev); }
  catch { return fail('evidence cannot be canonically enveloped (unsafe number/string)'); }
  try {
    if (sig.alg === 'ed25519') {
      if (!trust.publicKey) return fail('no admin-enrolled Ed25519 public key');
      if (trust.keyId && sig.keyId !== trust.keyId) return fail('signature keyId does not match enrolled key');
      const key = createPublicKey({ key: Buffer.from(trust.publicKey, 'base64'), format: 'der', type: 'spki' });
      if (!cryptoVerify(null, Buffer.from(envelope), key, Buffer.from(sig.value, 'base64')))
        return fail('Ed25519 signature invalid');
    } else if (sig.alg === 'hmac-sha256') {
      if (!trust.secret || trust.publicKey)
        return fail('HMAC presented for a connector not enrolled as HMAC-only');
      if (trust.keyId && sig.keyId !== trust.keyId) return fail('signature keyId does not match enrolled key');
      const expected = createHmac('sha256', trust.secret).update(envelope).digest();
      const given = Buffer.from(sig.value, 'base64');
      if (given.length !== expected.length || !timingSafeEqual(given, expected))
        return fail('HMAC signature invalid');
    } else return fail(`unsupported signature alg ${sig.alg}`);
  } catch (e) { return fail(`signature verification error: ${e.message}`); }
  const c = ev.payload.completeness;
  const items = ev.payload.items;
  if (!Array.isArray(items)) return fail('payload items missing');
  if (!c?.complete || c.itemCount !== items.length || !c.method || !c.inventoryScope)
    return fail('inventory completeness attestation missing or itemCount lies');
  const attested = parseTimestamp(c.attestedAt);
  if (!Number.isFinite(attested)) return fail('completeness attestedAt is not a valid ISO timestamp');
  if (attested > now + CLOCK_SKEW_MS) return fail('completeness attestation future-dated');
  if (now - attested > EVIDENCE_FRESH_MS) return fail('completeness attestation stale');
  if (kind === 'coverage') {
    const shape = validateCoverageItems(items);
    if (!shape.ok) return fail(shape.reason);
    const backup = ev.payload.backup;
    if (backup != null) {
      if (!BACKUP_STATUSES.includes(backup.status)) return fail(`unknown backup status ${backup.status}`);
      const created = parseTimestamp(backup.createdAt);
      const backupExpires = parseTimestamp(backup.expiresAt);
      if (!Number.isFinite(created) || !Number.isFinite(backupExpires))
        return fail('backup timestamps are not valid ISO timestamps');
      if (created > now + CLOCK_SKEW_MS) return fail('backup createdAt future-dated');
      if (created > checked + CLOCK_SKEW_MS)
        return fail('backup created after the evidence claiming it was checked');
      if (backupExpires <= created) return fail('backup expiry precedes creation');
      if (backupExpires - created > 5 * 365 * 24 * 3600 * 1000)
        return fail('backup retention claim exceeds 5 years (implausible expiry)');
    }
  }
  if (kind === 'dependency') {
    const graph = validateDependencyGraph(items, ev.payload.edges);
    if (!graph.ok) return fail(graph.reason);
    // Per-class inventory attestation: signed + graph-valid is not enough.
    // Omitting a whole dependency class (Marketplace apps / IdP / automation
    // / APIs / databases / applications) must fail closed, never silently
    // yield service=ready. Folded into dependency_evidence_signed below.
    const inventory = validateDependencyInventory(items, c);
    if (!inventory.ok) return fail(inventory.reason);
  }
  if (kind === 'drill') {
    if (items.length !== 1) return fail('drill evidence must contain exactly one drill');
    const completed = parseTimestamp(items[0]?.completedAt);
    if (!Number.isFinite(completed)) return fail('drill completedAt is not a valid ISO timestamp');
    if (completed > now + CLOCK_SKEW_MS) return fail('drill completedAt future-dated');
    if (completed > checked + CLOCK_SKEW_MS)
      return fail('drill completed after the evidence claiming it was checked');
  }
  return { ok: true, audit: { connectorId: ev.connectorId, alg: sig.alg, keyId: sig.keyId || null,
    trustLevel: trust.trustLevel, approvedBy: trust.approvedBy || null,
    keyFingerprint: trust.keyFingerprint || null, nonce: ev.nonce,
    digestVerified: true, signatureVerified: true, source: ev.source, checkedAt: ev.checkedAt } };
}

// Coverage shape: explicit status allowlist, exactly one item per critical
// surface, no duplicates, no unknown extra surfaces. Anything else is
// UNVERIFIED, never silently dropped from grouping.
export function validateCoverageItems(items) {
  if (!Array.isArray(items)) return { ok: false, reason: 'coverage items missing' };
  const seen = new Set();
  for (const item of items) {
    if (!item || typeof item !== 'object') return { ok: false, reason: 'coverage item is not an object' };
    if (!CRITICAL_SURFACES.includes(item.surface))
      return { ok: false, reason: `unknown coverage surface ${item.surface}` };
    if (seen.has(item.surface)) return { ok: false, reason: `duplicate coverage surface ${item.surface}` };
    seen.add(item.surface);
    if (!COVERAGE_STATUSES.includes(item.status))
      return { ok: false, reason: `unknown coverage status ${item.status} for ${item.surface}` };
  }
  const missing = CRITICAL_SURFACES.filter(k => !seen.has(k));
  if (missing.length) return { ok: false, reason: `coverage evidence missing critical surfaces: ${missing.join(', ')}` };
  if (items.length !== CRITICAL_SURFACES.length)
    return { ok: false, reason: 'coverage evidence must contain exactly one item per critical surface' };
  return { ok: true };
}

// record: { id, siteId, ownerAccountId, authorizedAccountIds, connectors,
//   surfaces:[{key,label,critical}], dependencies:{restoreTarget,identityAdmin,
//   appsAutomation,runbookOwner}, rpoHours, rtoHours, coverageEvidence,
//   drillEvidence, baselineFingerprint }
// ctx: { checkedAt, inventory:{status,projects,spaces}, graph:{status,teams,goals},
//   source, scenario, hmacConnectors }
export function evaluate(record, ctx = {}) {
  // Garbage in, structured UNVERIFIED out — never a throw, never a top verdict.
  if (!record || typeof record !== 'object' || Array.isArray(record)) record = {};
  if (!ctx || typeof ctx !== 'object' || Array.isArray(ctx)) ctx = {};
  const rules = [];
  const add = (id, axis, pass, detail) => rules.push({ id, axis, pass: !!pass, detail });
  const now = parseTimestamp(ctx.checkedAt);
  const timeOk = Number.isFinite(now);
  add('check_time_supplied', 'coverage', timeOk,
    timeOk ? `check time ${ctx.checkedAt}` : 'no valid check time supplied; never falls back to local clock');
  const t = timeOk ? now : 0;

  const inv = ctx.inventory || {};
  const invOk = inv.status === 'ok';
  add('live_inventory_readable', 'coverage', invOk, invOk
    ? `live inventory: ${inv.projects?.length || 0} Jira projects, ${inv.spaces?.length || 0} Confluence spaces`
    : `live inventory unreadable (${inv.status || 'missing'}): ${inv.note || 'no source'} — fail-closed`);
  const surfaces = Array.isArray(record.surfaces) ? record.surfaces.filter(x => x && typeof x === 'object') : [];
  const surfaceKeys = surfaces.map(s => s.key);
  const tenantId = ctx.tenantId || inv.tenantId || record?.siteId || null;
  const inventoryShapeOk = Array.isArray(inv.projects) && Array.isArray(inv.spaces) &&
    [...inv.projects, ...inv.spaces].every(x => typeof x === 'string' && x.length > 0) &&
    new Set(inv.projects).size === inv.projects.length &&
    new Set(inv.spaces).size === inv.spaces.length;
  const fingerprint = invOk && inventoryShapeOk && tenantId
    ? scopeFingerprint({ tenantId, projects: inv.projects, spaces: inv.spaces, surfaces: surfaceKeys }) : null;
  add('tenant_bound', 'coverage', !!tenantId && (!ctx.tenantId || record?.siteId === ctx.tenantId),
    tenantId ? `tenant/site ${tenantId}` : 'no tenant identity bound to this check');
  add('scope_fingerprint_current', 'coverage', !!fingerprint,
    fingerprint ? `scope fingerprint ${fingerprint.slice(0, 16)}…` : 'no fingerprint without live inventory');

  const missingCritical = CRITICAL_SURFACES.filter(k => !surfaceKeys.includes(k));
  const duplicateSurfaces = surfaceKeys.filter((k, i) => surfaceKeys.indexOf(k) !== i);
  const unknownSurfaces = surfaceKeys.filter(k => !CRITICAL_SURFACES.includes(k));
  if (duplicateSurfaces.length) missingCritical.push(...duplicateSurfaces.map(k => `duplicate:${k}`));
  if (unknownSurfaces.length) missingCritical.push(...unknownSurfaces.map(k => `unknown:${k}`));
  add('critical_baseline_in_scope', 'coverage', missingCritical.length === 0,
    missingCritical.length ? `critical surfaces scoped out: ${missingCritical.join(', ')} — cannot claim COVERED`
      : 'all 8 critical surfaces in scope (incl. Marketplace app data)');

  const cov = verifySignedEvidence(record?.coverageEvidence, record, 'coverage', t, ctx);
  add('coverage_evidence_signed', 'coverage', cov.ok,
    cov.ok ? `signed coverage evidence from ${cov.audit.connectorId} (${cov.audit.alg})`
      : `coverage evidence rejected: ${cov.reason}`);
  const covItems = cov.ok ? record.coverageEvidence.payload.items : [];
  const byKey = Object.fromEntries(covItems.map(i => [i.surface, i]));
  const uncovered = CRITICAL_SURFACES.filter(k => byKey[k]?.status === 'uncovered');
  const partial = CRITICAL_SURFACES.filter(k => byKey[k]?.status === 'partial');
  const unknown = CRITICAL_SURFACES.filter(k => !byKey[k] || byKey[k].status === 'unverified');
  const activeButWrong = covItems.filter(i => i.status === 'covered' && i.access === 'active');
  add('all_critical_covered', 'coverage', cov.ok && !uncovered.length && !partial.length && !unknown.length && !activeButWrong.length,
    !cov.ok ? 'no valid coverage evidence'
      : uncovered.length ? `uncovered: ${uncovered.join(', ')}`
      : partial.length ? `partially covered: ${partial.join(', ')}`
      : unknown.length ? `coverage unknown: ${unknown.join(', ')}`
      : activeButWrong.length ? 'contradictory covered+active claim rejected'
      : 'every critical surface covered');
  add('marketplace_app_data_covered', 'coverage', byKey.marketplaceAppData?.status === 'covered',
    byKey.marketplaceAppData?.status === 'covered'
      ? 'Marketplace app data covered by signed vendor evidence (Atlassian Backup does not support it)'
      : `Marketplace app data ${byKey.marketplaceAppData?.status || 'unknown'} — Atlassian Backup and Restore does not support app data`);
  const backup = cov.ok ? record.coverageEvidence.payload.backup : null;
  const backupCreated = backup ? parseTimestamp(backup.createdAt) : NaN;
  const backupExpires = backup ? parseTimestamp(backup.expiresAt) : NaN;
  const backupFresh = !!backup && backup.status === 'complete' &&
    Number.isFinite(backupCreated) && Number.isFinite(backupExpires) &&
    backupCreated <= t + CLOCK_SKEW_MS && backupExpires > t &&
    t - backupCreated <= EVIDENCE_FRESH_MS;
  add('backup_complete_and_unexpired', 'coverage', backupFresh,
    !backup ? 'no backup metadata in signed evidence'
      : backup.status !== 'complete' ? `backup status ${backup.status} (incomplete/failed cannot prove coverage)`
      : backupExpires <= t ? 'backup expired (Atlassian backups expire after 30 days)'
      : 'latest backup complete and unexpired');

  // --- Recovery readiness machine (separate; coverage != recoverable) ---
  // Dependencies are proven only by signed graph evidence. Self-declared
  // record.dependencies are shown for context but never count as ready.
  const depEv = verifySignedEvidence(record?.dependencyEvidence, record, 'dependency', t, ctx);
  const depGraph = depEv.ok
    ? validateDependencyGraph(record.dependencyEvidence.payload.items, record.dependencyEvidence.payload.edges)
    : null;
  add('dependency_evidence_signed', 'recovery', depEv.ok && depGraph?.ok,
    depEv.ok ? `signed dependency graph from ${depEv.audit.connectorId}: ${depGraph.nodes.length} typed nodes, per-class inventory attested (${REQUIRED_DEPENDENCY_INVENTORY_CLASSES.map(cls => `${cls}=${depGraph.nodes.filter(n => n.type === cls).length}`).join(', ')}), recovery order ${depGraph.recoveryOrder.join(' -> ')}`
      : `dependency graph evidence rejected: ${depEv.reason} — self-declared dependencies are not proof`);
  // Candidate dependencies inferred from Forge-visible traces (external
  // links, remote links, non-native macros, app property namespaces,
  // webhook/automation targets, identity/database hints). Full
  // auto-discovery is impossible from Forge, but a trace of an undeclared
  // app/IdP/API in visible content is a blindspot: it downgrades readiness
  // until declared in signed evidence. A partial/unavailable scan cannot
  // prove "none exist" either. No scan supplied (legacy/demo ctx) is
  // disclosed as not-run; live paths always scan.
  const candidateScanIn = ctx.candidateScan || null;
  const candidateInference = candidateScanIn
    ? inferCandidateDependencies(candidateScanIn.signals || [], depGraph?.nodes || [])
    : { candidates: [], scannedSignals: 0, ignored: 0, matchedDeclared: 0, truncated: false,
        note: 'candidate scan not run in this context; undeclared dependencies were not inferred' };
  const candidates = candidateInference.candidates;
  const candidateScan = { status: candidateScanIn?.status || 'not-run',
    scanned: candidateScanIn?.scanned || null,
    scannedSignals: candidateInference.scannedSignals,
    matchedDeclared: candidateInference.matchedDeclared,
    ignored: candidateInference.ignored, truncated: candidateInference.truncated,
    note: candidateScanIn?.note || candidateInference.note,
    inferenceNote: candidateInference.note };
  const candidateGateOk = candidateScan.status === 'not-run' ||
    (candidateScan.status === 'ok' && candidates.length === 0);
  add('dependency_graph_ready', 'recovery',
    depGraph?.serviceStatus === 'ready' && candidateGateOk,
    !depGraph ? 'no valid signed dependency graph'
      : depGraph.serviceStatus !== 'ready'
        ? depGraph.blockers.length ? `recovery BLOCKED by dependency: ${depGraph.blockers.join(', ')} (propagated through requires edges)`
          : `dependency unverified: ${depGraph.unverified.join(', ')}`
      : candidates.length
        ? `signed graph ready, but ${candidates.length} UNDECLARED candidate dependenc${candidates.length === 1 ? 'y' : 'ies'} inferred from Forge-visible traces: ${candidates.map(c => `${c.id} (${c.type}, ${c.confidence})`).join(', ')} \u2014 declare in signed dependency evidence or adjudicate as non-dependency`
      : candidateScan.status === 'partial' || candidateScan.status === 'unavailable'
        ? `signed graph ready, but candidate-dependency scan ${candidateScan.status}: ${candidateScan.note} \u2014 absence of undeclared dependencies not proven`
      : candidateScan.status === 'not-run'
        ? 'every transitive recovery dependency ready; topological recovery order valid, no cycles (candidate scan not run in this context)'
        : `every transitive recovery dependency ready and candidate scan found no undeclared dependencies (${candidateScan.scannedSignals} Forge-visible signals, ${candidateScan.matchedDeclared} matched declared nodes)`);
  const dep = depGraph ? { restoreTarget: depGraph.effective.restoreTarget,
    identityAdmin: depGraph.effective.identityAdmin,
    appsAutomation: depGraph.effective.appsAutomation,
    runbookOwner: depGraph.effective.runbookOwner } : {};
  const depRule = (id, v, label) => add(id, 'recovery', v === 'ready',
    v === 'ready' ? `${label} ready (signed graph, propagated)` : v === 'blocked' ? `${label} BLOCKED (signed graph)` : `${label} unverified — signed graph evidence required`);
  depRule('dependency_restore_target', dep.restoreTarget, 'empty restore target/sandbox');
  depRule('dependency_identity_admin', dep.identityAdmin, 'identity/admin recovery path');
  depRule('dependency_apps_automation', dep.appsAutomation, 'Marketplace apps + automation dependencies');
  depRule('dependency_runbook_owner', dep.runbookOwner, 'runbook + accountable owner');
  const graph = ctx.graph || {};
  add('graph_owner_linked', 'recovery', graph.status === 'ok' || graph.status === 'empty',
    graph.status === 'ok' ? `Teamwork Graph owner context: ${(Array.isArray(graph.teams) ? graph.teams : []).join(', ') || 'no team'} / ${(Array.isArray(graph.goals) ? graph.goals : []).join(', ') || 'no goal'}`
      : graph.status === 'empty' ? 'Teamwork Graph readable, no team/goal linked (verified empty)'
      : `Teamwork Graph unreadable (${graph.status || 'missing'}) — owner linkage unverified`);

  const drill = verifySignedEvidence(record?.drillEvidence, record, 'drill', t, ctx);
  const drillPayload = drill.ok ? record.drillEvidence.payload : null;
  const drillItem = drillPayload?.items?.[0] || null;
  add('drill_evidence_signed', 'recovery', drill.ok,
    drill.ok ? `signed drill evidence from ${drill.audit.connectorId}`
      : `no valid signed drill evidence: ${drill.reason} — backup success is not recovery proof`);
  const drillAt = drillItem ? parseTimestamp(drillItem.completedAt) : NaN;
  const drillFresh = drill.ok && Number.isFinite(drillAt) && t - drillAt <= DRILL_FRESH_MS && drillAt <= t + CLOCK_SKEW_MS;
  add('drill_fresh', 'recovery', drillFresh,
    !drill.ok ? 'no drill to age' : drillFresh ? `restore drill ${Math.floor((t - drillAt) / 86400000)}d old (fresh ≤90d)`
      : 'restore drill stale (>90d) or future-dated');
  const validated = drillItem?.validation;
  const semanticOk = semanticValidationOk(validated);
  // Harness failure fields are gates, not decoration: a drill that detected
  // attachment hash mismatch / missing files can never validate contents.
  const harnessFailures = !validated || validated.attachmentsMatch === false ||
    validated.countsMatch === false || validated.samplesMatch === false ||
    (Array.isArray(validated.attachmentFailures) && validated.attachmentFailures.length > 0) ||
    (Array.isArray(validated.mismatches) && validated.mismatches.length > 0) ||
    (Array.isArray(validated.missing) && validated.missing.length > 0) ||
    validated.filesChecked === 0;
  // Semantic counts must reconcile with the drill's own countsAfter and the
  // live inventory: validating zero objects proves nothing about a live site.
  const semCounts = validated?.semantic?.counts;
  const countsAfter = drillItem?.countsAfter;
  const semanticCountsOk = !!semCounts && !!countsAfter &&
    ['projects', 'spaces'].every(k =>
      Number.isSafeInteger(semCounts[k]) && semCounts[k] >= 0 &&
      semCounts[k] >= (countsAfter[k] ?? Infinity) &&
      semCounts[k] >= (invOk ? (inv[k]?.length || 0) : 0)) &&
    (semCounts.projects + semCounts.spaces) > 0;
  // Semantic Recovery Diff gate: when drill evidence carries a before/after
  // diff summary it must be honest (score re-derivable, never 100 over an
  // incomplete diff, isolated target never relabelled clean-site) and must
  // not show lost records or mutated data/permission components — a restore
  // that changed priority schemes or dropped records has not validated its
  // contents, however green the job looked. UNVERIFIED registries are gated
  // by the semantic validator / dependency graph above, not double-counted.
  const diffGate = diffSummaryOk(validated?.semanticRecoveryDiff);
  const contentsOk = drill.ok && validated?.countsMatch && validated?.samplesMatch &&
    validated?.attachmentsChecked && validated?.permissionsChecked && semanticOk &&
    !harnessFailures && semanticCountsOk && diffGate.ok &&
    !(diffGate.checked && (diffGate.hasMissing || diffGate.hasChangedCritical));
  add('drill_contents_validated', 'recovery', contentsOk,
    contentsOk ? `restored contents semantically validated: counts, samples, attachments, permissions, referential integrity (no orphans/dangling refs)${diffGate.checked ? `; semantic recovery diff score ${diffGate.score}/100${diffGate.complete ? ' (identical before/after)' : ' (incomplete components named in diff)'}` : ''}`
      : drill.ok && diffGate.checked && !diffGate.ok ? `semantic recovery diff rejected: ${diffGate.reason}`
      : drill.ok && diffGate.checked && (diffGate.hasMissing || diffGate.hasChangedCritical) ? `semantic recovery diff shows lost/mutated records (score ${diffGate.score}/100): restore finished but contents changed versus before`
      : drill.ok && !semanticOk ? 'semantic restore validation missing/failed: boolean claims are not enough, per-check referential integrity required'
      : 'restore finished is not enough: contents not fully validated');
  const hours = v => typeof v === 'number' && Number.isFinite(v) && v >= 0;
  const rtoOk = drill.ok && hours(drillItem.measuredRtoHours) && hours(drillItem.measuredRpoHours) &&
    hours(record?.rtoHours) && hours(record?.rpoHours) &&
    drillItem.measuredRtoHours <= record.rtoHours &&
    drillItem.measuredRpoHours <= record.rpoHours;
  add('drill_rto_rpo_met', 'recovery', rtoOk,
    drill.ok ? `measured RTO ${drillItem.measuredRtoHours}h (target ${record?.rtoHours}h), RPO ${drillItem.measuredRpoHours}h (target ${record?.rpoHours}h)`
      : 'RTO/RPO unmeasured without a drill');
  const scopeSame = drill.ok && !!fingerprint && drillItem.scopeFingerprint === fingerprint;
  add('scope_unchanged_since_drill', 'recovery', scopeSame,
    !drill.ok ? 'no drill scope to compare'
      : !fingerprint ? 'live fingerprint unavailable — drift cannot be ruled out'
      : scopeSame ? 'live scope fingerprint matches drill scope'
      : 'SCOPE DRIFT: projects/spaces/surfaces changed since the drill — old proof no longer covers today');

  // Dependency scope reconciliation + Recovery Evidence Reconciliation:
  // signed claims must agree with live inventory and with each other.
  const depScope = reconcileDependencyScope(
    depEv.ok ? record.dependencyEvidence.payload.scope : null, inv);
  add('dependency_scope_reconciled', 'recovery', depEv.ok && depScope.ok,
    depEv.ok ? depScope.reason
      : 'no valid signed dependency graph: declared scope cannot be reconciled');
  const reconciliation = reconcileRecoveryEvidence({ inventory: inv,
    coverage: { ok: cov.ok, backup }, dependency: { ok: depEv.ok,
      scope: depEv.ok ? record.dependencyEvidence.payload.scope : null },
    drill: { ok: drill.ok, item: drillItem }, fingerprint });
  add('evidence_reconciled', 'recovery', reconciliation.ok,
    reconciliation.ok
      ? 'live inventory, signed coverage/dependency evidence and drill result reconcile with no discrepancies'
      : reconciliation.discrepancies.length
        ? `evidence discrepancies: ${reconciliation.discrepancies.map(d => `${d.id} (${d.detail})`).join('; ')}`
        : `evidence not fully reconcilable: ${reconciliation.unverified.map(d => d.id).join(', ')}`);

  // Coverage verdict. COVERED is gated on every coverage-axis rule passing:
  // a failed fingerprint, contradictory covered+active claim, or missing
  // tenant binding can never sit under a COVERED verdict.
  const coverageRulesOk = rules.filter(r => r.axis === 'coverage').every(r => r.pass);
  let coverage;
  if (!timeOk || !invOk || !cov.ok || missingCritical.length) coverage = 'UNVERIFIED';
  else if (uncovered.length) coverage = partial.length || CRITICAL_SURFACES.some(k => byKey[k]?.status === 'covered') ? 'PARTIAL' : 'UNCOVERED';
  else if (partial.length || unknown.length || !backupFresh || !coverageRulesOk) coverage = 'PARTIAL';
  else coverage = 'COVERED';

  // Recovery verdict — independent machine
  const depBlocked = [dep.restoreTarget, dep.identityAdmin, dep.appsAutomation, dep.runbookOwner].includes('blocked')
    || depGraph?.serviceStatus === 'blocked' || (depGraph?.blockers?.length > 0);
  const depUnknown = [dep.restoreTarget, dep.identityAdmin, dep.appsAutomation, dep.runbookOwner].some(v => v !== 'ready' && v !== 'blocked')
    || !(graph.status === 'ok' || graph.status === 'empty')
    || candidates.length > 0
    || candidateScan.status === 'partial' || candidateScan.status === 'unavailable';
  let recovery;
  if (!timeOk || !invOk) recovery = 'UNVERIFIED';
  else if (depBlocked) recovery = 'BLOCKED';
  else if (drill.ok && !drillFresh) recovery = 'STALE-DRILL';
  else if (!drill.ok || depUnknown || depGraph?.serviceStatus !== 'ready' ||
      !contentsOk || !rtoOk || !scopeSame || !reconciliation.ok)
    recovery = drill.ok || coverage === 'COVERED' ? 'PARTIAL' : 'UNVERIFIED';
  else if (coverage !== 'COVERED') recovery = 'PARTIAL';
  // RECOVERABLE requires every one of the 23 rules to pass — no rule is
  // merely a report sitting under the top verdict.
  else if (rules.some(r => !r.pass)) recovery = 'PARTIAL';
  else recovery = 'RECOVERABLE';

  const proofLevel = !cov.ok ? (record?.coverageEvidence ? 1 : 0)
    : !drill.ok ? 2 : !contentsOk ? 3 : recovery === 'RECOVERABLE' ? 5 : 4;
  const overall = recovery === 'RECOVERABLE' ? 'RECOVERABLE — PROVEN BY DRILL'
    : coverage === 'COVERED' && recovery !== 'BLOCKED' ? `COVERED — RECOVERY ${recovery === 'STALE-DRILL' ? 'STALE-DRILL' : 'NOT PROVEN'}`
    : `${coverage} / ${recovery}`;
  const failed = rules.filter(r => !r.pass);
  return { coverage, recovery, overall, proofLevel, rules,
    passed: rules.length - failed.length, total: rules.length,
    failedRules: failed.map(r => r.id), fingerprint, tenantId,
    blindspots: [...uncovered.map(k => ({ surface: k, kind: 'uncovered' })),
      ...partial.map(k => ({ surface: k, kind: 'partial' })),
      ...unknown.map(k => ({ surface: k, kind: 'unverified' })),
      ...candidates.map(c => ({ surface: c.id, kind: 'candidate-undeclared',
        type: c.type, confidence: c.confidence, label: c.label }))],
    candidateDependencies: candidates, candidateScan,
    semanticRecoveryDiff: validated?.semanticRecoveryDiff || null,
    audits: [cov.audit, drill.audit, depEv.audit].filter(Boolean), dependencyGraph: depGraph,
    reconciliation,
    answers: {
      backedUp: cov.ok ? covItems.filter(i => i.status === 'covered').map(i => i.surface) : [],
      leftBehind: [...uncovered, ...partial],
      missingDependencies: [...Object.entries(dep).filter(([, v]) => v !== 'ready').map(([k, v]) => `${k}:${v || 'unverified'}`),
        ...candidates.map(c => `${c.id}:unverified-undeclared`)],
      undeclaredCandidates: candidates.map(c => `${c.id} (${c.type}, ${c.confidence} confidence, ${c.occurrences} trace(s))`),
      restoreTested: drill.ok && contentsOk ? [`drill ${drillItem.completedAt} RTO ${drillItem.measuredRtoHours}h RPO ${drillItem.measuredRpoHours}h`] : [],
      unproven: failed.map(r => r.id),
    } };
}

export function buildReceipt(record, ctx, result, prevHash) {
  const body = { policyVersion: POLICY_VERSION, receiptId: ctx.receiptId || null,
    recordId: record?.id || null, tenantId: result.tenantId || ctx.tenantId || null,
    siteId: record?.siteId || null, checkedAt: ctx.checkedAt, source: ctx.source || 'live',
    scenario: ctx.scenario || null, coverage: result.coverage, recovery: result.recovery,
    overall: result.overall, proofLevel: result.proofLevel,
    passed: result.passed, total: result.total, failedRules: result.failedRules,
    fingerprint: result.fingerprint, blindspots: result.blindspots, audits: result.audits,
    candidateDependencies: (result.candidateDependencies || []).map(c =>
      ({ id: c.id, type: c.type, host: c.host, confidence: c.confidence, occurrences: c.occurrences })),
    candidateScanStatus: result.candidateScan?.status || 'not-run',
    semanticRecoveryDiff: result.semanticRecoveryDiff ? {
      score: result.semanticRecoveryDiff.score,
      complete: result.semanticRecoveryDiff.complete,
      targetKind: result.semanticRecoveryDiff.targetKind,
      unverifiedComponents: result.semanticRecoveryDiff.unverifiedComponents,
      missingComponents: result.semanticRecoveryDiff.missingComponents } : null,
    prevHash: prevHash || null };
  return { ...body, hash: sha256(canonical(body)) };
}
export function verifyReceipt(r) {
  if (!r?.hash) return false;
  const { hash, ...body } = r;
  return sha256(canonical(body)) === hash;
}
export function verifyChain(receipts) {
  if (!receipts?.length)
    return { ok: false, count: 0, head: null, error: 'empty chain: no receipts persisted yet' };
  let prev = null;
  for (const r of receipts) {
    if (!verifyReceipt(r) || (r.prevHash || null) !== prev) return { ok: false, at: r?.hash || null };
    prev = r.hash;
  }
  return { ok: true, count: receipts.length, head: prev };
}
