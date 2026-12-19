// BackupBlindspot deterministic engine. Two separate machines:
//  1) Backup Coverage Intelligence: COVERED / PARTIAL / UNCOVERED / UNVERIFIED
//  2) Recovery Readiness Verdict: RECOVERABLE / PARTIAL / BLOCKED /
//     UNVERIFIED / STALE-DRILL
// Coverage never automatically means recoverable. Metadata alone never
// produces RECOVERABLE: only a fresh, signed, content-validated restore
// drill whose scope fingerprint still matches today's live inventory does.
import { createHash, createPublicKey, verify as cryptoVerify, createHmac, timingSafeEqual } from 'node:crypto';

export const POLICY_VERSION = 'backupblindspot.policy/v1';
export const CRITICAL_SURFACES = ['jira', 'confluence', 'attachments', 'automation',
  'assets', 'marketplaceAppData', 'configuration', 'identityAdmin'];
export const DRILL_FRESH_MS = 90 * 24 * 3600 * 1000;
export const EVIDENCE_FRESH_MS = 7 * 24 * 3600 * 1000;

export const canonical = v => v === null || typeof v !== 'object' ? JSON.stringify(v)
  : Array.isArray(v) ? `[${v.map(canonical).join(',')}]`
  : `{${Object.keys(v).sort().map(k => `${JSON.stringify(k)}:${canonical(v[k])}`).join(',')}}`;
export const sha256 = s => createHash('sha256').update(s).digest('hex');
export const payloadDigest = p => sha256(canonical(p));
export const scopeFingerprint = inventory => sha256(canonical({
  projects: [...(inventory?.projects || [])].sort(),
  spaces: [...(inventory?.spaces || [])].sort(),
  surfaces: [...(inventory?.surfaces || [])].sort(),
}));

const SECRET_KEYS = /^(secret|password|token|apiKey|key|privateKey|credentialValue)$/i;
export function stripSecrets(v) {
  if (Array.isArray(v)) return v.map(stripSecrets);
  if (v && typeof v === 'object') return Object.fromEntries(Object.entries(v)
    .filter(([k]) => !SECRET_KEYS.test(k)).map(([k, x]) => [k, stripSecrets(x)]));
  return v;
}
export const evidenceEnvelope = e => canonical({ connectorId: e.connectorId, kind: e.kind,
  source: e.source, checkedAt: e.checkedAt, digest: e.digest, payload: e.payload });

// Verify signed connector evidence. Signature proves origin+integrity only,
// never that the source told the truth; content validation is separate.
export function verifySignedEvidence(ev, record, kind, now, hmacConnectors = {}) {
  const fail = reason => ({ ok: false, reason });
  if (!ev || typeof ev !== 'object') return fail('no evidence supplied');
  if (ev.kind !== kind) return fail(`evidence kind ${ev.kind} != ${kind}`);
  const reg = record?.connectors?.[ev.connectorId];
  const hmacSecret = hmacConnectors[ev.connectorId];
  if (!reg && !hmacSecret) return fail(`connector ${ev.connectorId} is not registered`);
  if (reg && !(reg.kinds || []).includes(kind)) return fail(`connector not authorized for ${kind}`);
  if (!ev.payload || ev.digest !== payloadDigest(ev.payload)) return fail('digest does not match payload');
  if (ev.payload.siteId !== record.siteId) return fail('evidence subject site mismatch (replay?)');
  const checked = Date.parse(ev.checkedAt);
  if (!Number.isFinite(checked) || checked > now + 5 * 60 * 1000) return fail('checkedAt invalid or in the future');
  if (now - checked > EVIDENCE_FRESH_MS) return fail('evidence stale (>7d)');
  if (!ev.nonce || !ev.expiresAt || Date.parse(ev.expiresAt) < now) return fail('nonce/expiry missing or expired');
  const sig = ev.signature;
  if (!sig?.value) return fail('unsigned evidence (digest-only is not proof)');
  const envelope = evidenceEnvelope(ev);
  try {
    if (sig.alg === 'ed25519') {
      if (!reg?.publicKey) return fail('no registered Ed25519 public key');
      const key = createPublicKey({ key: Buffer.from(reg.publicKey, 'base64'), format: 'der', type: 'spki' });
      if (!cryptoVerify(null, Buffer.from(envelope), key, Buffer.from(sig.value, 'base64')))
        return fail('Ed25519 signature invalid');
    } else if (sig.alg === 'hmac-sha256') {
      if (!hmacSecret) return fail('HMAC connector secret not configured in env');
      const expected = createHmac('sha256', hmacSecret).update(envelope).digest();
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
  if (now - Date.parse(c.attestedAt) > EVIDENCE_FRESH_MS) return fail('completeness attestation stale');
  return { ok: true, audit: { connectorId: ev.connectorId, alg: sig.alg, keyId: sig.keyId || null,
    digestVerified: true, signatureVerified: true, source: ev.source, checkedAt: ev.checkedAt } };
}

// record: { id, siteId, ownerAccountId, authorizedAccountIds, connectors,
//   surfaces:[{key,label,critical}], dependencies:{restoreTarget,identityAdmin,
//   appsAutomation,runbookOwner}, rpoHours, rtoHours, coverageEvidence,
//   drillEvidence, baselineFingerprint }
// ctx: { checkedAt, inventory:{status,projects,spaces}, graph:{status,teams,goals},
//   source, scenario, hmacConnectors }
export function evaluate(record, ctx = {}) {
  const rules = [];
  const add = (id, axis, pass, detail) => rules.push({ id, axis, pass: !!pass, detail });
  const now = Date.parse(ctx.checkedAt);
  const timeOk = Number.isFinite(now);
  add('check_time_supplied', 'coverage', timeOk,
    timeOk ? `check time ${ctx.checkedAt}` : 'no valid check time supplied; never falls back to local clock');
  const t = timeOk ? now : 0;

  const inv = ctx.inventory || {};
  const invOk = inv.status === 'ok';
  add('live_inventory_readable', 'coverage', invOk, invOk
    ? `live inventory: ${inv.projects?.length || 0} Jira projects, ${inv.spaces?.length || 0} Confluence spaces`
    : `live inventory unreadable (${inv.status || 'missing'}): ${inv.note || 'no source'} — fail-closed`);
  const surfaces = record?.surfaces || [];
  const surfaceKeys = surfaces.map(s => s.key);
  const fingerprint = invOk ? scopeFingerprint({ projects: inv.projects, spaces: inv.spaces, surfaces: surfaceKeys }) : null;
  add('scope_fingerprint_current', 'coverage', !!fingerprint,
    fingerprint ? `scope fingerprint ${fingerprint.slice(0, 16)}…` : 'no fingerprint without live inventory');

  const missingCritical = CRITICAL_SURFACES.filter(k => !surfaceKeys.includes(k));
  add('critical_baseline_in_scope', 'coverage', missingCritical.length === 0,
    missingCritical.length ? `critical surfaces scoped out: ${missingCritical.join(', ')} — cannot claim COVERED`
      : 'all 8 critical surfaces in scope (incl. Marketplace app data)');

  const cov = verifySignedEvidence(record?.coverageEvidence, record, 'coverage', t, ctx.hmacConnectors);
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
  const backupFresh = !!backup && backup.status === 'complete' &&
    Date.parse(backup.expiresAt) > t && t - Date.parse(backup.createdAt) <= EVIDENCE_FRESH_MS;
  add('backup_complete_and_unexpired', 'coverage', backupFresh,
    !backup ? 'no backup metadata in signed evidence'
      : backup.status !== 'complete' ? `backup status ${backup.status} (incomplete/failed cannot prove coverage)`
      : Date.parse(backup.expiresAt) <= t ? 'backup expired (Atlassian backups expire after 30 days)'
      : 'latest backup complete and unexpired');

  // --- Recovery readiness machine (separate; coverage != recoverable) ---
  const dep = record?.dependencies || {};
  const depRule = (id, v, label) => add(id, 'recovery', v === 'ready',
    v === 'ready' ? `${label} ready` : v === 'blocked' ? `${label} BLOCKED` : `${label} unverified`);
  depRule('dependency_restore_target', dep.restoreTarget, 'empty restore target/sandbox');
  depRule('dependency_identity_admin', dep.identityAdmin, 'identity/admin recovery path');
  depRule('dependency_apps_automation', dep.appsAutomation, 'Marketplace apps + automation dependencies');
  depRule('dependency_runbook_owner', dep.runbookOwner, 'runbook + accountable owner');
  const graph = ctx.graph || {};
  add('graph_owner_linked', 'recovery', graph.status === 'ok' || graph.status === 'empty',
    graph.status === 'ok' ? `Teamwork Graph owner context: ${(graph.teams || []).join(', ') || 'no team'} / ${(graph.goals || []).join(', ') || 'no goal'}`
      : graph.status === 'empty' ? 'Teamwork Graph readable, no team/goal linked (verified empty)'
      : `Teamwork Graph unreadable (${graph.status || 'missing'}) — owner linkage unverified`);

  const drill = verifySignedEvidence(record?.drillEvidence, record, 'drill', t, ctx.hmacConnectors);
  const drillPayload = drill.ok ? record.drillEvidence.payload : null;
  const drillItem = drillPayload?.items?.[0] || null;
  add('drill_evidence_signed', 'recovery', drill.ok,
    drill.ok ? `signed drill evidence from ${drill.audit.connectorId}`
      : `no valid signed drill evidence: ${drill.reason} — backup success is not recovery proof`);
  const drillAt = drillItem ? Date.parse(drillItem.completedAt) : NaN;
  const drillFresh = drill.ok && Number.isFinite(drillAt) && t - drillAt <= DRILL_FRESH_MS && drillAt <= t;
  add('drill_fresh', 'recovery', drillFresh,
    !drill.ok ? 'no drill to age' : drillFresh ? `restore drill ${Math.floor((t - drillAt) / 86400000)}d old (fresh ≤90d)`
      : 'restore drill stale (>90d) or future-dated');
  const validated = drillItem?.validation;
  const contentsOk = drill.ok && validated?.countsMatch && validated?.samplesMatch &&
    validated?.attachmentsChecked && validated?.permissionsChecked;
  add('drill_contents_validated', 'recovery', contentsOk,
    contentsOk ? 'restored contents validated: counts, samples, attachments, permissions'
      : 'restore finished is not enough: contents not fully validated');
  const rtoOk = drill.ok && drillItem.measuredRtoHours <= (record?.rtoHours ?? Infinity) &&
    drillItem.measuredRpoHours <= (record?.rpoHours ?? Infinity);
  add('drill_rto_rpo_met', 'recovery', rtoOk,
    drill.ok ? `measured RTO ${drillItem.measuredRtoHours}h (target ${record?.rtoHours}h), RPO ${drillItem.measuredRpoHours}h (target ${record?.rpoHours}h)`
      : 'RTO/RPO unmeasured without a drill');
  const scopeSame = drill.ok && !!fingerprint && drillItem.scopeFingerprint === fingerprint;
  add('scope_unchanged_since_drill', 'recovery', scopeSame,
    !drill.ok ? 'no drill scope to compare'
      : !fingerprint ? 'live fingerprint unavailable — drift cannot be ruled out'
      : scopeSame ? 'live scope fingerprint matches drill scope'
      : 'SCOPE DRIFT: projects/spaces/surfaces changed since the drill — old proof no longer covers today');

  // Coverage verdict
  let coverage;
  if (!timeOk || !invOk || !cov.ok || missingCritical.length) coverage = 'UNVERIFIED';
  else if (uncovered.length) coverage = partial.length || CRITICAL_SURFACES.some(k => byKey[k]?.status === 'covered') ? 'PARTIAL' : 'UNCOVERED';
  else if (partial.length || unknown.length || !backupFresh) coverage = 'PARTIAL';
  else coverage = 'COVERED';

  // Recovery verdict — independent machine
  const depBlocked = [dep.restoreTarget, dep.identityAdmin, dep.appsAutomation, dep.runbookOwner].includes('blocked');
  const depUnknown = [dep.restoreTarget, dep.identityAdmin, dep.appsAutomation, dep.runbookOwner].some(v => v !== 'ready' && v !== 'blocked')
    || !(graph.status === 'ok' || graph.status === 'empty');
  let recovery;
  if (!timeOk || !invOk) recovery = 'UNVERIFIED';
  else if (depBlocked) recovery = 'BLOCKED';
  else if (drill.ok && !drillFresh) recovery = 'STALE-DRILL';
  else if (!drill.ok || depUnknown || !contentsOk || !rtoOk || !scopeSame) recovery = drill.ok || coverage === 'COVERED' ? 'PARTIAL' : 'UNVERIFIED';
  else if (coverage !== 'COVERED') recovery = 'PARTIAL';
  else recovery = 'RECOVERABLE';

  const proofLevel = !cov.ok ? (record?.coverageEvidence ? 1 : 0)
    : !drill.ok ? 2 : !contentsOk ? 3 : recovery === 'RECOVERABLE' ? 5 : 4;
  const overall = recovery === 'RECOVERABLE' ? 'RECOVERABLE — PROVEN BY DRILL'
    : coverage === 'COVERED' && recovery !== 'BLOCKED' ? `COVERED — RECOVERY ${recovery === 'STALE-DRILL' ? 'STALE-DRILL' : 'NOT PROVEN'}`
    : `${coverage} / ${recovery}`;
  const failed = rules.filter(r => !r.pass);
  return { coverage, recovery, overall, proofLevel, rules,
    passed: rules.length - failed.length, total: rules.length,
    failedRules: failed.map(r => r.id), fingerprint,
    blindspots: [...uncovered.map(k => ({ surface: k, kind: 'uncovered' })),
      ...partial.map(k => ({ surface: k, kind: 'partial' })),
      ...unknown.map(k => ({ surface: k, kind: 'unverified' }))],
    audits: [cov.audit, drill.audit].filter(Boolean),
    answers: {
      backedUp: cov.ok ? covItems.filter(i => i.status === 'covered').map(i => i.surface) : [],
      leftBehind: [...uncovered, ...partial],
      missingDependencies: Object.entries(dep).filter(([, v]) => v !== 'ready').map(([k, v]) => `${k}:${v || 'unverified'}`),
      restoreTested: drill.ok && contentsOk ? [`drill ${drillItem.completedAt} RTO ${drillItem.measuredRtoHours}h RPO ${drillItem.measuredRpoHours}h`] : [],
      unproven: failed.map(r => r.id),
    } };
}

export function buildReceipt(record, ctx, result, prevHash) {
  const body = { policyVersion: POLICY_VERSION, recordId: record?.id || null,
    siteId: record?.siteId || null, checkedAt: ctx.checkedAt, source: ctx.source || 'live',
    scenario: ctx.scenario || null, coverage: result.coverage, recovery: result.recovery,
    overall: result.overall, proofLevel: result.proofLevel,
    passed: result.passed, total: result.total, failedRules: result.failedRules,
    fingerprint: result.fingerprint, blindspots: result.blindspots, audits: result.audits,
    prevHash: prevHash || null };
  return { ...body, hash: sha256(canonical(body)) };
}
export function verifyReceipt(r) {
  if (!r?.hash) return false;
  const { hash, ...body } = r;
  return sha256(canonical(body)) === hash;
}
export function verifyChain(receipts) {
  let prev = null;
  for (const r of receipts) {
    if (!verifyReceipt(r) || (r.prevHash || null) !== prev) return { ok: false, at: r?.hash || null };
    prev = r.hash;
  }
  return { ok: true, count: receipts.length, head: prev };
}
