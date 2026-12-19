// Independent evidence verifier. Deliberately does NOT import the app engine:
// it re-implements canonical JSON, payload digest, the signature envelope
// AND the engine policy gate (kind allowlist, strict/fresh timestamps, expiry
// window, completeness attestation, coverage shape, dependency graph
// structure + declared scope, drill semantic detail) from the published spec
// (docs/CONNECTORS.md), ported 1:1 from connector/verify-evidence.py
// policy_check, so a third party can check a signed evidence file with only
// the enrolled public key. Signature-valid but policy-invalid evidence is
// rejected here exactly as the engine and the Python verifier reject it. If
// this verifier and the engine ever disagree, that is a bug worth failing
// closed on.
//
// Usage: node connector/verify-evidence.mjs evidence.json <publicKeyBase64Der>
import { createHash, createPublicKey, verify } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

// Canonical JSON spec (shared with engine + Python verifier): keys sorted by
// UTF-16 code unit, JSON undefined semantics, unsafe/non-finite numbers and
// lone surrogates rejected.
function canonical(v) {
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
const canonicalB64 = v => typeof v === 'string' && /^[A-Za-z0-9+/]+={0,2}$/.test(v) &&
  v.length % 4 === 0 && Buffer.from(v, 'base64').toString('base64') === v;
const sha256 = s => createHash('sha256').update(s).digest('hex'); // string or Buffer

// --- Engine policy gate (policy v5), ported 1:1 from verify-evidence.py ---
const CRITICAL_SURFACES = ['jira', 'confluence', 'attachments', 'automation',
  'assets', 'marketplaceAppData', 'configuration', 'identityAdmin'];
const COVERAGE_STATUSES = ['covered', 'partial', 'uncovered', 'unverified'];
const BACKUP_STATUSES = ['complete', 'incomplete', 'failed', 'expired'];
const EVIDENCE_KINDS = ['coverage', 'drill', 'dependency'];
const SEMANTIC_CHECK_IDS = ['issue_project_refs', 'page_space_refs', 'attachment_issue_refs',
  'project_permission_refs', 'project_workflow_refs', 'issue_status_refs',
  'metadata_completeness', 'duplicate_keys'];
const CORE_NODES = { backup: 'backup', restoreTarget: 'restoreTarget',
  identityAdmin: 'identity', appsAutomation: 'automation',
  runbookOwner: 'runbook', service: 'service' };
const NODE_TYPES = ['application', 'database', 'identity', 'api', 'service',
  'restoreTarget', 'runbook', 'owner', 'automation', 'marketplaceApp', 'backup'];
const NODE_STATUSES = ['ready', 'blocked', 'unverified'];
const REQUIRED_INVENTORY_CLASSES = ['marketplaceApp', 'identity', 'automation',
  'api', 'database', 'application'];
const EVIDENCE_FRESH_MS = 7 * 24 * 3600 * 1000;
const CLOCK_SKEW_MS = 5 * 60 * 1000;
const TS_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?(Z|[+-]\d{2}:\d{2})$/;

// Python truthiness for JSON values: [] and {} are falsy there, truthy in JS.
const pyTruthy = v => Array.isArray(v) ? v.length > 0
  : v && typeof v === 'object' ? Object.keys(v).length > 0 : Boolean(v);
const isDict = v => v !== null && typeof v === 'object' && !Array.isArray(v);
// Python numeric equality: True == 1 and False == 0, but "1" != 1.
const pyNumEq = (v, n) => (typeof v === 'number' && v === n)
  || (typeof v === 'boolean' && (v ? 1 : 0) === n);
// Python str() for reason strings: None/True/False, list/dict reprs.
const pyRepr = v => typeof v !== 'string' ? pyStr(v)
  : v.includes("'") && !v.includes('"')
    ? `"${v.replace(/\\/g, '\\\\').replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t')}"`
    : `'${v.replace(/\\/g, '\\\\').replace(/'/g, "\\'").replace(/\n/g, '\\n').replace(/\r/g, '\\r').replace(/\t/g, '\\t')}'`;
const pyStr = v => v === null || v === undefined ? 'None'
  : v === true ? 'True' : v === false ? 'False'
  : Array.isArray(v) ? `[${v.map(pyRepr).join(', ')}]`
  : isDict(v) ? `{${Object.entries(v).map(([k, val]) => `${pyRepr(k)}: ${pyRepr(val)}`).join(', ')}}`
  : String(v);

// Strict ISO timestamp, matching Python parse_ts: same regex, then real
// calendar/clock/offset validation (Date.parse would normalize 2026-02-30
// and T24:00 instead of rejecting them; Python also accepts offsets like
// +00:60 as long as the total stays strictly under 24h).
function parseTs(v) {
  if (typeof v !== 'string') return null;
  const m = TS_RE.exec(v);
  if (!m) return null;
  const [year, month, day, hour, minute, second] = m.slice(1, 7).map(Number);
  const ms = m[7] ? Number(m[7].padEnd(3, '0')) : 0;
  if (year < 1 || month < 1 || month > 12 || hour > 23 || minute > 59 || second > 59)
    return null;
  const leap = year % 4 === 0 && (year % 100 !== 0 || year % 400 === 0);
  const daysInMonth = [31, leap ? 29 : 28, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31][month - 1];
  if (day < 1 || day > daysInMonth) return null;
  let offsetMinutes = 0;
  if (m[8] !== 'Z') {
    offsetMinutes = (m[8][0] === '-' ? -1 : 1)
      * (Number(m[8].slice(1, 3)) * 60 + Number(m[8].slice(4, 6)));
    if (Math.abs(offsetMinutes) >= 24 * 60) return null;
  }
  const d = new Date(0);
  d.setUTCFullYear(year, month - 1, day);
  d.setUTCHours(hour, minute, second, ms);
  return d.getTime() - offsetMinutes * 60000;
}

// Returns reason string if policy-invalid, else null. Same checks, same
// order, same reason strings as policy_check in verify-evidence.py; where
// Python would crash on a non-object where an object is required, this
// fails closed with the corresponding policy reason instead.
export function policyCheck(ev, nowMs) {
  if (!EVIDENCE_KINDS.includes(ev.kind)) return `unknown evidence kind ${pyStr(ev.kind)}`;
  if (!pyTruthy(ev.connectorId) || typeof ev.connectorId !== 'string')
    return 'connectorId missing';
  if (!pyTruthy(ev.recordId)) return 'recordId missing';
  const payload = isDict(ev.payload) ? ev.payload : {};
  if (!pyTruthy(payload.siteId)) return 'payload siteId missing (tenant binding)';
  const checked = parseTs(ev.checkedAt);
  if (checked === null) return 'checkedAt is not a valid ISO timestamp';
  if (checked > nowMs + CLOCK_SKEW_MS) return 'checkedAt future-dated';
  if (nowMs - checked > EVIDENCE_FRESH_MS) return 'evidence stale (>7d)';
  const expires = parseTs(ev.expiresAt);
  if (expires === null) return 'expiresAt is not a valid ISO timestamp';
  if (expires <= nowMs) return 'evidence expired';
  if (expires <= checked || expires - checked > EVIDENCE_FRESH_MS + CLOCK_SKEW_MS)
    return 'evidence expiry window invalid (>7d from checkedAt)';
  const items = payload.items;
  if (!Array.isArray(items)) return 'payload items missing';
  const c = isDict(payload.completeness) ? payload.completeness : {};
  if (!pyTruthy(c.complete) || !pyNumEq(c.itemCount, items.length)
      || !pyTruthy(c.method) || !pyTruthy(c.inventoryScope))
    return 'inventory completeness attestation missing or itemCount lies';
  const attested = parseTs(c.attestedAt);
  if (attested === null) return 'completeness attestedAt is not a valid ISO timestamp';
  if (attested > nowMs + CLOCK_SKEW_MS) return 'completeness attestation future-dated';
  if (nowMs - attested > EVIDENCE_FRESH_MS) return 'completeness attestation stale';
  const kind = ev.kind;
  if (kind === 'coverage') {
    const seen = new Set();
    for (const item of items) {
      if (!isDict(item)) return 'coverage item is not an object';
      if (!CRITICAL_SURFACES.includes(item.surface))
        return `unknown coverage surface ${pyStr(item.surface)}`;
      if (seen.has(item.surface)) return `duplicate coverage surface ${pyStr(item.surface)}`;
      seen.add(item.surface);
      if (!COVERAGE_STATUSES.includes(item.status))
        return `unknown coverage status ${pyStr(item.status)} for ${pyStr(item.surface)}`;
    }
    const missing = CRITICAL_SURFACES.filter(k => !seen.has(k));
    if (missing.length)
      return `coverage evidence missing critical surfaces: ${missing.join(', ')}`;
    if (items.length !== CRITICAL_SURFACES.length)
      return 'coverage evidence must contain exactly one item per critical surface';
    const backup = payload.backup;
    if (backup !== null && backup !== undefined) {
      const b = isDict(backup) ? backup : {};
      if (!BACKUP_STATUSES.includes(b.status)) return `unknown backup status ${pyStr(b.status)}`;
      const created = parseTs(b.createdAt); const bexp = parseTs(b.expiresAt);
      if (created === null || bexp === null)
        return 'backup timestamps are not valid ISO timestamps';
      if (created > nowMs + CLOCK_SKEW_MS) return 'backup createdAt future-dated';
      if (created > checked + CLOCK_SKEW_MS)
        return 'backup created after the evidence claiming it was checked';
      if (bexp <= created) return 'backup expiry precedes creation';
      if (bexp - created > 5 * 365 * 24 * 3600 * 1000)
        return 'backup retention claim exceeds 5 years (implausible expiry)';
    }
  } else if (kind === 'dependency') {
    const scope = payload.scope;
    if (!isDict(scope) || !Array.isArray(scope.projects) || !Array.isArray(scope.spaces))
      return 'dependency graph declares no scope (projects/spaces) to reconcile';
    if (items.length > 200) return 'dependency graph too large';
    const nodes = new Map();
    for (const item of items) {
      if (!isDict(item) || typeof item.id !== 'string' ||
          !/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/.test(item.id)) return 'dependency node invalid';
      if (nodes.has(item.id)) return `duplicate dependency node ${pyStr(item.id)}`;
      if (!NODE_TYPES.includes(item.type))
        return `unknown dependency node type ${pyStr(item.type)}`;
      if (!NODE_STATUSES.includes(item.status))
        return `unknown dependency status ${pyStr(item.status)}`;
      nodes.set(item.id, item);
    }
    for (const [coreId, coreType] of Object.entries(CORE_NODES)) {
      if (!nodes.has(coreId)) return `dependency graph missing core node ${coreId}`;
      if (nodes.get(coreId).type !== coreType)
        return `core dependency ${coreId} must be type ${coreType}`;
    }
    const edges = payload.edges;
    if (!Array.isArray(edges)) return 'dependency graph edges missing';
    if (edges.length > 1000) return 'dependency graph too large';
    const requires = new Map([...nodes.keys()].map(id => [id, []]));
    const seenEdges = new Set();
    for (const e of edges) {
      if (!isDict(e) || !nodes.has(e.from) || !nodes.has(e.to))
        return 'dependency edge endpoint unknown';
      if (e.from === e.to) return 'dependency self-loop';
      if (e.relation !== null && e.relation !== undefined && e.relation !== 'requires')
        return `unknown dependency relation ${pyStr(e.relation)}`;
      const key = JSON.stringify([e.from, e.to]);
      if (seenEdges.has(key)) return 'duplicate dependency edge';
      seenEdges.add(key);
      requires.get(e.from).push(e.to);
    }
    const reachable = new Set(); const stack = ['service'];
    while (stack.length) {
      const cur = stack.pop();
      for (const dep of requires.get(cur) || []) {
        if (!reachable.has(dep)) { reachable.add(dep); stack.push(dep); }
      }
    }
    const orphan = Object.keys(CORE_NODES).filter(i => i !== 'service' && !reachable.has(i));
    if (orphan.length)
      return `core dependencies not required by service: ${orphan.join(', ')}`;
    const state = new Map();
    const visit = nid => {
      if (state.get(nid) === 'done') return false;
      if (state.get(nid) === 'visiting') return true;
      state.set(nid, 'visiting');
      for (const dep of requires.get(nid) || []) if (visit(dep)) return true;
      state.set(nid, 'done');
      return false;
    };
    for (const id of nodes.keys())
      if (visit(id)) return 'dependency cycle: no valid recovery order';
    // Per-class inventory attestation (mirrors engine): omitting a whole
    // dependency class, or a count that lies, fails closed.
    const sources = c.inventorySources;
    if (!Array.isArray(sources))
      return 'dependency inventory attestation missing inventorySources for classes: '
        + REQUIRED_INVENTORY_CLASSES.join(', ')
        + ' (free-text inventoryScope cannot prove a dependency class was inventoried; '
        + 'silent omission of a whole class fails closed)';
    const problems = []; const seenClasses = new Set();
    for (const entry of sources) {
      const cls = isDict(entry) ? entry.class : undefined;
      if (!REQUIRED_INVENTORY_CLASSES.includes(cls)) {
        problems.push(`unknown dependency inventory class ${pyStr(cls)}`); continue;
      }
      if (seenClasses.has(cls)) {
        problems.push(`duplicate dependency inventory class ${cls}`); continue;
      }
      seenClasses.add(cls);
      const actual = items.filter(n => isDict(n) && n.type === cls).length;
      if (typeof entry.method !== 'string' || !entry.method.trim())
        problems.push(`dependency inventory class ${cls} has no inventory method`
          + (actual === 0 ? ' (a zero count must state how the class was checked, e.g. "inventory export: none installed")' : ''));
      if (entry.complete !== true)
        problems.push(`dependency inventory class ${cls} is not attested complete (complete !== true)`);
      if (!Number.isSafeInteger(entry.itemCount) || entry.itemCount !== actual)
        problems.push(`dependency inventory class ${cls} itemCount ${pyStr(entry.itemCount)} != ${actual} graph node(s) of that type`);
    }
    for (const cls of REQUIRED_INVENTORY_CLASSES)
      if (!seenClasses.has(cls))
        problems.push(`dependency inventory attestation missing class ${cls}`);
    if (problems.length) return problems.join('; ');
  } else if (kind === 'drill') {
    if (items.length !== 1) return 'drill evidence must contain exactly one drill';
    const first = isDict(items[0]) ? items[0] : {};
    const completed = parseTs(first.completedAt);
    if (completed === null) return 'drill completedAt is not a valid ISO timestamp';
    if (completed > nowMs + CLOCK_SKEW_MS) return 'drill completedAt future-dated';
    if (completed > checked + CLOCK_SKEW_MS)
      return 'drill completed after the evidence claiming it was checked';
    const validation = first.validation;
    const sem = isDict(validation) ? validation.semantic
      : pyTruthy(validation) ? {} : undefined;
    if (sem === null || sem === undefined) return 'semantic restore validation not ok';
    if (sem !== null && sem !== undefined) {
      const s = isDict(sem) ? sem : {};
      if (s.ok !== true || !pyNumEq(s.violationCount, 0))
        return 'semantic restore validation not ok';
      const checks = Array.isArray(s.checks) ? s.checks : [];
      const byId = new Map();
      for (const chk of checks) if (isDict(chk)) byId.set(chk.id, chk);
      if (checks.length !== SEMANTIC_CHECK_IDS.length)
        return 'semantic check set incomplete';
      for (const cid of SEMANTIC_CHECK_IDS) {
        const chk = byId.get(cid);
        if (!pyTruthy(chk) || chk.checked !== true || chk.pass !== true
            || !pyNumEq(chk.violationCount, 0) || pyTruthy(chk.violations) ||
            !Number.isSafeInteger(chk.checkedCount) || chk.checkedCount < 0)
          return `semantic check ${cid} failed/skipped`;
      }
      const sc = isDict(s.counts) ? s.counts : {};
      const ca = isDict(first.countsAfter) ? first.countsAfter : {};
      if (!['projects', 'spaces', 'issues', 'pages', 'attachments'].every(k =>
          Number.isSafeInteger(sc[k]) && sc[k] >= 0 &&
          (ca[k] === undefined || (typeof ca[k] === 'number' && sc[k] >= ca[k]))) ||
          sc.projects + sc.spaces <= 0)
        return 'semantic counts do not reconcile with drill counts';
      // Anti-vacuous-pass: checkedCount must cover the restored counts the
      // check claims to have validated (120 restored issues checked 0 times
      // proves nothing). Same floors as the engine gate.
      const floors = { issue_project_refs: sc.issues, page_space_refs: sc.pages,
        attachment_issue_refs: sc.attachments, project_permission_refs: sc.projects,
        project_workflow_refs: sc.projects, issue_status_refs: sc.issues,
        metadata_completeness: sc.projects + sc.spaces + sc.issues + sc.pages,
        duplicate_keys: sc.projects + sc.spaces + sc.issues + sc.pages };
      for (const cid of SEMANTIC_CHECK_IDS)
        if (byId.get(cid).checkedCount < floors[cid])
          return `semantic check ${cid} checkedCount below restored counts (vacuous pass)`;
    }
    const hours = v => typeof v === 'number' && Number.isFinite(v) && v >= 0;
    if (!hours(first.measuredRtoHours) || !hours(first.measuredRpoHours))
      return 'drill RTO/RPO measurement invalid';
    if (isDict(validation) && (validation.attachmentsMatch === false ||
        validation.countsMatch === false || validation.samplesMatch === false ||
        (Array.isArray(validation.attachmentFailures) && validation.attachmentFailures.length) ||
        (Array.isArray(validation.mismatches) && validation.mismatches.length) ||
        (Array.isArray(validation.missing) && validation.missing.length) ||
        validation.filesChecked === 0))
      return 'drill harness reported restore failures';
  }
  return null;
}

export function verifyEvidenceIndependent(ev, publicKeyBase64Der, now = Date.now()) {
  const fail = reason => ({ ok: false, reason });
  if (!ev || typeof ev !== 'object' || Array.isArray(ev)) return fail('not an evidence object');
  let digestOk = false;
  try { digestOk = ev.digest === sha256(canonical(ev.payload)); }
  catch { return fail('payload cannot be canonically digested (unsafe number/string)'); }
  if (!digestOk) return fail('digest does not match payload');
  if (typeof ev.nonce !== 'string' || ev.nonce.length < 8) return fail('nonce missing/short');
  const reason = policyCheck(ev, now);
  if (reason) return fail(reason);
  if (ev.signature?.alg !== 'ed25519') return fail('only ed25519 independently verifiable here');
  if (!canonicalB64(ev.signature.value)) return fail('non-canonical base64 signature');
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
  let hashOk = false;
  try { hashOk = !!attestationHash && sha256(canonical(body)) === attestationHash; } catch { hashOk = false; }
  if (!hashOk) return fail('attestation hash mismatch (tampered)');
  const expires = parseTs(rec.expiresAt); const issued = parseTs(rec.issuedAt);
  if (expires === null || issued === null) return fail('attestation timestamps invalid');
  if (issued > now + 5 * 60 * 1000) return fail('attestation future-dated');
  if (expires <= now) return fail('attestation expired');
  if (expires - issued > 90 * 864e5) return fail('attestation validity window exceeds 90 days');
  if (!Number.isSafeInteger(rec.passed) || !Number.isSafeInteger(rec.total) ||
      rec.passed < 0 || rec.total <= 0 || rec.passed > rec.total ||
      !Array.isArray(rec.failedRules) || rec.failedRules.length !== rec.total - rec.passed)
    return fail('attestation rule counts inconsistent with failedRules');
  if (rec.recovery === 'RECOVERABLE' && (rec.coverage !== 'COVERED' ||
      rec.passed !== rec.total || rec.failedRules.length !== 0 || rec.proofLevel !== 5))
    return fail('attestation claims RECOVERABLE without full rule pass / proof level 5');
  if (!signature?.value || signature.alg !== 'ed25519') return fail('unsigned attestation record');
  if (!canonicalB64(signature.value)) return fail('non-canonical base64 signature');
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
