// Semantic Recovery Diff: the before/after surface a green restore hides.
//
// The semantic validator (semantic-validator.js) checks referential
// integrity INSIDE the restored bundle. It cannot answer "what changed
// versus before?" — a priority scheme mutated to "Low (migrated)", a Done
// issue whose Resolution came back Unresolved, a Confluence page whose id
// changed, an issue key remapped by a collision, a Created timestamp reset
// to restore time. This module diffs a source manifest (before) against a
// restored manifest (after) per component — data, configuration,
// permission, workflow, user, dependency — and classifies every component
// IDENTICAL / CHANGED / MISSING / UNVERIFIED with field-level semantic
// diffs, a weighted Recovery Completeness Score, and a hash-chained,
// signable Recovery Evidence Certificate.
//
// Fail-closed rules, same posture as the rest of the engine:
//   - A component registry absent on either side (the export files do not
//     carry permission schemes / workflows / users / dependencies) is
//     UNVERIFIED, never IDENTICAL and never silently dropped. An explicit
//     empty list on both sides is verified-empty and may be IDENTICAL.
//   - Items that cannot be keyed, or duplicate ids, make the component
//     UNVERIFIED: a diff that cannot identify its items proves nothing.
//   - The score can never reach 100 while any component is UNVERIFIED,
//     MISSING or CHANGED (weighted credit < 1 plus an explicit cap).
//   - An isolated-empty target can never be relabelled a clean-site /
//     tenant restore in the certificate: building or verifying such a
//     certificate is refused, mirroring the drill origin guard.
// Pure module: no IO, no clock reads (timestamps are inputs).
import { createHash, createPublicKey, createPrivateKey,
  sign as cryptoSign, verify as cryptoVerify } from 'node:crypto';
import { canonical, parseTimestamp } from './engine.js';

export const DIFF_COMPONENTS = ['data', 'configuration', 'permission',
  'workflow', 'user', 'dependency'];
// Weights sum to 100. Data and permission carry the most: losing records or
// silently changing who can see them is the worst restore outcome.
export const DIFF_WEIGHTS = { data: 30, configuration: 15, permission: 20,
  workflow: 15, user: 10, dependency: 10 };
export const DIFF_STATUSES = ['IDENTICAL', 'CHANGED', 'MISSING', 'UNVERIFIED'];
export const CERTIFICATE_SCHEMA = 'backupblindspot.recovery-evidence-certificate/v1';
export const CERTIFICATE_STATEMENT = 'This certificate binds one Semantic Recovery Diff (source manifest hash, restored manifest hash, per-component classification, Recovery Completeness Score) into a hash chain. It is evidence of that comparison at the stated time and target kind, not a guarantee that recovery will succeed, and an isolated-empty target is not an Atlassian tenant.';

const sha256 = s => createHash('sha256').update(s).digest('hex');
const isObj = v => !!v && typeof v === 'object' && !Array.isArray(v);
const clean = (v, n = 200) => String(v ?? '').replace(/[\u0000-\u001f\u007f]/g, ' ')
  .trim().slice(0, n);
const capList = (list, n = 50) => list.slice(0, n);

// A manifest is { label?, origin?, targetKind?, components: { <component>:
// { present: true, items: [{ id, fields: {...}, restoredFrom? }] } } }.
// A component key absent from `components`, or present:false, means the
// registry was not carried by that side's export — UNVERIFIED territory.
// Items may also be flat ({ id, priority: 'Low', ... }); non-id keys are
// treated as fields.
function componentOf(manifest, name) {
  const c = manifest?.components?.[name];
  if (!isObj(c) || c.present === false || !Array.isArray(c.items)) return null;
  return c.items;
}
function itemId(item) {
  const id = item?.id ?? item?.key;
  return typeof id === 'string' && id.trim() ? id.trim()
    : typeof id === 'number' && Number.isFinite(id) ? String(id) : null;
}
function itemFields(item) {
  if (isObj(item?.fields)) return item.fields;
  const { id, key, restoredFrom, pagePairKey, ...rest } = item || {};
  return rest;
}
const fieldEq = (a, b) => {
  try { return canonical(a ?? null) === canonical(b ?? null); }
  catch { return false; }
};

// Semantic kind for one field change. Generic value changes stay generic;
// the named kinds are the restore mutations actually observed in real runs
// (scheme value migrated, identity remapped, created reset, resolution lost).
function fieldDiffKind(field, before, after) {
  const f = String(field).toLowerCase();
  if (f === 'id' || f === 'key' || f.endsWith('key') && f !== 'projectkey')
    return 'identity-remapped';
  if ((f === 'created' || f === 'createdat' || f === 'createddate') &&
      before != null && after != null && String(after) > String(before))
    return 'created-reset';
  if (typeof before === 'string' && typeof after === 'string' &&
      after === `${before} (migrated)`)
    return 'scheme-value-migrated';
  if (before != null && before !== '' && (after == null || after === '' ||
      (f === 'resolution' && /unresolved/i.test(String(after)) &&
       !/unresolved/i.test(String(before)))))
    return 'field-lost';
  if ((before == null || before === '') && after != null && after !== '')
    return 'field-added';
  return 'value-changed';
}

function diffComponent(name, sourceItems, restoredItems, identityMap, itemListCap = 50) {
  const base = { component: name, weight: DIFF_WEIGHTS[name] };
  if (sourceItems === null || restoredItems === null) {
    const missingSide = sourceItems === null && restoredItems === null
      ? 'source and restored manifests'
      : sourceItems === null ? 'source manifest' : 'restored manifest';
    return { ...base, status: 'UNVERIFIED', credit: 0,
      sourceCount: sourceItems?.length ?? null,
      restoredCount: restoredItems?.length ?? null,
      identical: [], changed: [], missing: [], extra: [],
      reason: `${name} registry absent from ${missingSide} (not carried by the export): recovery of this component is UNVERIFIED, never assumed identical` };
  }
  const index = items => {
    const map = new Map(); const problems = [];
    for (const item of items) {
      const id = itemId(item);
      if (!id) { problems.push('unkeyed item'); continue; }
      if (map.has(id)) problems.push(`duplicate id ${id}`);
      map.set(id, item);
    }
    return { map, problems };
  };
  const src = index(sourceItems); const dst = index(restoredItems);
  const problems = [...src.problems.map(p => `source: ${p}`),
    ...dst.problems.map(p => `restored: ${p}`)];
  if (problems.length)
    return { ...base, status: 'UNVERIFIED', credit: 0,
      sourceCount: sourceItems.length, restoredCount: restoredItems.length,
      identical: [], changed: [], missing: [], extra: [],
      reason: `${name} diff cannot identify its items (${problems.join('; ')}): UNVERIFIED fail-closed` };

  // Identity mapping: restored item declares restoredFrom, or the caller
  // supplies identityMap { sourceId: restoredId } (key collision remap,
  // page id change). A mapped pair is matched, and the id change itself is
  // recorded as a semantic diff — remapping is a change, not identity.
  const restoredBySource = new Map();
  for (const [rid, item] of dst.map) {
    const from = typeof item?.restoredFrom === 'string' ? item.restoredFrom : null;
    if (from && src.map.has(from) && !restoredBySource.has(from))
      restoredBySource.set(from, rid);
  }
  for (const [sid, rid] of Object.entries(identityMap || {}))
    if (src.map.has(sid) && dst.map.has(String(rid)) && !restoredBySource.has(sid))
      restoredBySource.set(sid, String(rid));

  const identical = []; const changed = []; const missing = [];
  const matchedRestored = new Set();
  for (const [sid, sItem] of src.map) {
    const rid = dst.map.has(sid) && !matchedRestored.has(sid) ? sid
      : restoredBySource.get(sid);
    if (!rid || matchedRestored.has(rid)) { missing.push(sid); continue; }
    matchedRestored.add(rid);
    const rItem = dst.map.get(rid);
    const sFields = itemFields(sItem); const rFields = itemFields(rItem);
    const diffs = [];
    if (rid !== sid)
      diffs.push({ field: 'id', kind: 'identity-remapped', before: sid, after: rid });
    for (const field of [...new Set([...Object.keys(sFields),
        ...Object.keys(rFields)])].sort()) {
      const before = sFields[field] ?? null; const after = rFields[field] ?? null;
      if (fieldEq(before, after)) continue;
      diffs.push({ field, kind: fieldDiffKind(field, before, after),
        before: clean(before, 200) || before, after: clean(after, 200) || after });
    }
    if (diffs.length) changed.push({ id: sid, restoredId: rid, diffs: capList(diffs, 20) });
    else identical.push(sid);
  }
  const extra = [...dst.map.keys()].filter(id => !matchedRestored.has(id));
  const status = missing.length && !identical.length && !changed.length
    ? 'MISSING'
    : missing.length || changed.length || extra.length ? 'CHANGED' : 'IDENTICAL';
  // Credit: identical items full, changed items half (present but mutated),
  // missing zero; extra restored items enlarge the denominator so a restore
  // that invents records cannot score as identical either.
  const denominator = Math.max(sourceItems.length, restoredItems.length, 1);
  const credit = status === 'IDENTICAL' ? 1
    : Math.min(0.99, (identical.length + 0.5 * changed.length) / denominator);
  return { ...base, status, credit: Number(credit.toFixed(4)),
    sourceCount: sourceItems.length, restoredCount: restoredItems.length,
    identical: capList(identical, itemListCap),
    changed: capList(changed, itemListCap),
    missing: capList(missing, itemListCap),
    extra: capList(extra, itemListCap),
    counts: { identical: identical.length, changed: changed.length,
      missing: missing.length, extra: extra.length },
    reason: status === 'IDENTICAL'
      ? `${name}: all ${sourceItems.length} item(s) identical before/after`
      : status === 'MISSING'
        ? `${name}: ${missing.length} source item(s) absent after restore, none matched`
        : `${name}: ${changed.length} changed, ${missing.length} missing, ${extra.length} extra, ${identical.length} identical` };
}

// Weighted Recovery Completeness Score. Never 100 unless every component is
// IDENTICAL; any UNVERIFIED/MISSING/CHANGED caps below 100 explicitly so
// rounding can never launder an incomplete diff into a perfect score.
export function completenessScore(components) {
  const list = Array.isArray(components) ? components : [];
  const byName = Object.fromEntries(list.map(c => [c?.component, c]));
  let score = 0; let complete = true;
  for (const name of DIFF_COMPONENTS) {
    const c = byName[name];
    const credit = c && DIFF_STATUSES.includes(c.status) &&
      typeof c.credit === 'number' && Number.isFinite(c.credit)
      ? Math.max(0, Math.min(1, c.credit)) : 0;
    if (!c || c.status !== 'IDENTICAL' || credit !== 1) complete = false;
    score += DIFF_WEIGHTS[name] * credit;
  }
  score = Number(score.toFixed(1));
  if (!complete) score = Math.min(score, 99.9);
  return { score, complete,
    capReason: complete ? null
      : 'score capped below 100: at least one component is CHANGED, MISSING or UNVERIFIED' };
}

// Verdict tiers for a semantic diff. IDENTICAL (100/100) is the only
// tier that can feed RECOVERABLE, and even then only via the engine's
// signed-drill gate. PARTIALLY PROVEN is an explicit middle tier: every
// component was verified (zero UNVERIFIED) and the completeness score
// is at least 70, with changed/missing components still named — it is
// NOT RECOVERABLE and never replaces PROVEN BY DRILL. Anything else,
// including any UNVERIFIED component or a score below 70, stays
// NOT PROVEN. The tier is re-derived in diffSummaryOk so a forged
// summary cannot claim it.
export const PARTIALLY_PROVEN_MIN_SCORE = 70;
export function verdictTierFor({ score, complete, unverifiedCount }) {
  if (complete) return 'IDENTICAL';
  if (unverifiedCount === 0 && score >= PARTIALLY_PROVEN_MIN_SCORE)
    return 'PARTIALLY_PROVEN';
  return 'NOT_PROVEN';
}

export function semanticRecoveryDiff(sourceManifest, restoredManifest, opts = {}) {
  // Item lists are capped at 50 by default (UI/receipt payloads); the
  // item-level verification export passes fullItemLists so every
  // changed/missing/extra item is named. Score/credit/verdict are
  // computed from exact counts either way and never change.
  const itemListCap = opts.fullItemLists ? Infinity
    : (opts.itemListCap ?? 50);
  const components = DIFF_COMPONENTS.map(name => diffComponent(name,
    componentOf(sourceManifest, name), componentOf(restoredManifest, name),
    opts.identityMap?.[name] || opts.identityMap, itemListCap));
  const { score, complete, capReason } = completenessScore(components);
  const unverified = components.filter(c => c.status === 'UNVERIFIED')
    .map(c => c.component);
  const missing = components.filter(c => c.status === 'MISSING' ||
    (c.counts?.missing > 0)).map(c => c.component);
  const changed = components.filter(c => c.status === 'CHANGED' ||
    c.status === 'MISSING').map(c => c.component);
  const verdictTier = verdictTierFor({ score, complete,
    unverifiedCount: unverified.length });
  return {
    schema: 'backupblindspot.semantic-recovery-diff/v1',
    sourceLabel: clean(sourceManifest?.label || 'source manifest'),
    restoredLabel: clean(restoredManifest?.label || 'restored manifest'),
    targetKind: clean(restoredManifest?.targetKind || opts.targetKind || 'undeclared', 60),
    origin: clean(restoredManifest?.origin || opts.origin || 'undeclared', 80),
    components,
    score, complete, capReason, verdictTier,
    verdict: verdictTier === 'IDENTICAL'
      ? 'SEMANTIC DIFF IDENTICAL — every component verified identical before/after'
      : verdictTier === 'PARTIALLY_PROVEN'
        ? `RECOVERY PARTIALLY PROVEN — semantic diff complete (all ` +
          `components verified, none UNVERIFIED) at ${score}/100; ` +
          `changed/missing components named: ${changed.join(', ') || 'none'}; ` +
          'not RECOVERABLE'
        : 'RECOVERY NOT PROVEN — semantic diff incomplete (changed, missing or unverified components named)',
    unverifiedComponents: unverified,
    missingComponents: missing,
    note: 'A component absent from an export is UNVERIFIED, not identical. '
      + 'This diff compares manifests; it does not by itself prove a clean '
      + 'Atlassian tenant restore.',
  };
}

// Adapter: backupblindspot-export/v1 bundle (drill harness shape) -> manifest.
// Registries the bundle does not carry stay absent => UNVERIFIED, mirroring
// the semantic validator. Users/groups/automation/app-data become user /
// dependency items only when the bundle actually carries them.
export function manifestFromBundle(bundle = {}, meta = {}) {
  const items = (list, idKeys, fields) => (Array.isArray(list) ? list : [])
    .map(x => ({ id: String(idKeys.map(k => x?.[k]).find(v => v != null) ?? ''),
      fields: Object.fromEntries(fields.filter(f => x?.[f] !== undefined)
        .map(f => [f, x[f]])) }));
  const has = k => Array.isArray(bundle[k]);
  const components = {};
  if (has('projects') || has('issues') || has('spaces') || has('pages') ||
      has('attachments'))
    components.data = { present: true, items: [
      ...items(bundle.projects, ['key', 'id'], ['name', 'permissionScheme', 'workflow']),
      ...items(bundle.issues, ['key', 'id'],
        ['summary', 'status', 'priority', 'resolution', 'projectKey', 'created']),
      ...items(bundle.spaces, ['key', 'id'], ['name']),
      ...items(bundle.pages, ['id', 'key'], ['title', 'spaceKey']),
      ...items(bundle.attachments, ['id', 'key', 'path'], ['issueKey', 'pageId', 'spaceKey', 'sha256']),
    ] };
  if (has('permissionSchemes'))
    components.permission = { present: true,
      items: items(bundle.permissionSchemes, ['key', 'id', 'name'], ['name']) };
  if (has('workflows') || has('statuses'))
    components.workflow = { present: true, items: [
      ...items(bundle.workflows, ['key', 'id', 'name'], ['name']),
      ...items(bundle.statuses, ['key', 'id', 'name'], ['name'])] };
  if (has('users') || has('groups'))
    components.user = { present: true, items: [
      ...items(bundle.users, ['id', 'key', 'accountId'], ['displayName', 'email']),
      ...items(bundle.groups, ['id', 'key', 'name'], ['name'])] };
  if (has('automation') || has('automationRules') || has('appData') ||
      has('appDataRecords') || has('dependencies'))
    components.dependency = { present: true, items: [
      ...items(bundle.automation || bundle.automationRules, ['id', 'key', 'name'], ['name', 'enabled']),
      ...items(bundle.appData || bundle.appDataRecords, ['id', 'key', 'name'], ['name']),
      ...items(bundle.dependencies, ['id', 'key', 'name'], ['name', 'status', 'type'])] };
  if (has('configuration'))
    components.configuration = { present: true,
      items: items(bundle.configuration, ['id', 'key', 'name'], ['name', 'value']) };
  return { label: meta.label || 'bundle manifest', origin: meta.origin || null,
    targetKind: meta.targetKind || null, components };
}

export const manifestHash = manifest => sha256(canonical(manifest ?? null));
export const diffHash = diff => sha256(canonical(diff ?? null));

// Compact summary safe to embed in signed drill evidence / receipts. The
// engine gate re-derives the score from these component credits, so a
// summary claiming 100 over an UNVERIFIED component is rejected there.
export function diffSummary(diff) {
  return { schema: diff.schema, score: diff.score, complete: diff.complete,
    verdict: diff.verdict, verdictTier: diff.verdictTier ?? null,
    targetKind: diff.targetKind, origin: diff.origin,
    unverifiedComponents: diff.unverifiedComponents,
    missingComponents: diff.missingComponents,
    components: diff.components.map(c => ({ component: c.component,
      status: c.status, credit: c.credit, weight: c.weight,
      sourceCount: c.sourceCount, restoredCount: c.restoredCount,
      counts: c.counts || null })) };
}

// Engine-side gate over a diff summary carried in signed drill evidence.
// Absent summary = not checked here (legacy drills); present-but-lying
// summary (score not re-derivable, 100 over unverified, unknown component
// set, isolated target claiming production) fails closed.
export function diffSummaryOk(summary) {
  if (summary === undefined || summary === null) return { checked: false, ok: true };
  const fail = reason => ({ checked: true, ok: false, reason });
  if (!isObj(summary) || summary.schema !== 'backupblindspot.semantic-recovery-diff/v1')
    return fail('semantic recovery diff summary schema unknown');
  if (!Array.isArray(summary.components) ||
      summary.components.length !== DIFF_COMPONENTS.length ||
      !DIFF_COMPONENTS.every(n => summary.components.some(c => c?.component === n)))
    return fail('semantic recovery diff must classify all 6 components');
  for (const c of summary.components) {
    if (!DIFF_STATUSES.includes(c.status) || c.weight !== DIFF_WEIGHTS[c.component] ||
        typeof c.credit !== 'number' || !(c.credit >= 0 && c.credit <= 1))
      return fail(`semantic recovery diff component ${c.component} malformed`);
    if (c.status === 'UNVERIFIED' && c.credit !== 0)
      return fail(`UNVERIFIED component ${c.component} must carry zero credit`);
    if (c.status === 'IDENTICAL' && c.credit !== 1)
      return fail(`IDENTICAL component ${c.component} must carry full credit`);
    if (c.status !== 'IDENTICAL' && c.credit >= 1)
      return fail(`non-identical component ${c.component} cannot carry full credit`);
  }
  const derived = completenessScore(summary.components);
  if (summary.score !== derived.score || summary.complete !== derived.complete)
    return fail(`semantic recovery diff score ${summary.score} not re-derivable (derived ${derived.score})`);
  if (summary.score >= 100 && !derived.complete)
    return fail('semantic recovery diff claims 100 over an incomplete diff');
  // Verdict tier is re-derived, never trusted: PARTIALLY PROVEN requires
  // zero UNVERIFIED components and score >= 70; a summary claiming it
  // below that, or carrying a tier inconsistent with its components,
  // fails closed. Legacy summaries without a tier are checked by their
  // verdict text the same way.
  const derivedTier = verdictTierFor({ score: derived.score,
    complete: derived.complete,
    unverifiedCount: summary.components
      .filter(c => c.status === 'UNVERIFIED').length });
  if (summary.verdictTier != null && summary.verdictTier !== derivedTier)
    return fail(`semantic recovery diff verdictTier ${summary.verdictTier} ` +
      `inconsistent with components (derived ${derivedTier})`);
  const verdictText = String(summary.verdict || '');
  if (/PARTIALLY PROVEN/.test(verdictText) && derivedTier !== 'PARTIALLY_PROVEN')
    return fail('semantic recovery diff claims PARTIALLY PROVEN without ' +
      'a complete diff at score >= 70 and zero UNVERIFIED components');
  if (derivedTier === 'PARTIALLY_PROVEN' &&
      !/RECOVERY PARTIALLY PROVEN/.test(verdictText))
    return fail('semantic recovery diff verdict inconsistent with ' +
      'PARTIALLY PROVEN tier');
  if (summary.targetKind === 'isolated-empty' &&
      /clean-site restore proven|tenant restore proven/i.test(String(summary.verdict || '')))
    return fail('isolated-empty diff relabelled as clean-site/tenant restore proven');
  const hasMissing = summary.components.some(c => c.status === 'MISSING' ||
    (c.counts?.missing > 0));
  const hasChangedCritical = summary.components.some(c =>
    ['data', 'permission'].includes(c.component) &&
    (c.status === 'CHANGED' || c.status === 'MISSING'));
  return { checked: true, ok: true, complete: derived.complete,
    score: derived.score, hasMissing, hasChangedCritical };
}

const TENANT_TARGET_KINDS = ['atlassian-tenant', 'vendor-tenant'];
// Recovery Evidence Certificate: hash-chained (prevCertificateHash) binding
// of one diff + both manifest hashes + score + target kind. Signing is
// Ed25519 by the examiner/connector outside Forge (same pattern as the
// attestation record); the certificate never upgrades the target kind.
export function buildRecoveryCertificate({ diff, sourceManifest, restoredManifest,
    prevCertificateHash = null, issuedAt, issuer = 'unidentified examiner',
    claimCleanSite = false, productionEvidence = null }) {
  const issued = parseTimestamp(issuedAt);
  if (!Number.isFinite(issued))
    throw new Error('certificate issuedAt must be a valid ISO timestamp');
  const targetKind = diff?.targetKind || restoredManifest?.targetKind || 'undeclared';
  const isTenant = TENANT_TARGET_KINDS.includes(targetKind);
  if ((claimCleanSite || productionEvidence === true) && !isTenant)
    throw new Error(`refusing to certify ${targetKind} target as clean-site/tenant production evidence: relabelling an isolated or undeclared target is not proof`);
  const summary = diffSummary(diff);
  const gate = diffSummaryOk(summary);
  if (!gate.ok) throw new Error(`refusing to certify invalid diff: ${gate.reason}`);
  const body = {
    schema: CERTIFICATE_SCHEMA,
    issuedAt, expiresAt: new Date(issued + 90 * 864e5).toISOString(),
    issuer: clean(issuer), targetKind, origin: diff.origin,
    productionEvidence: isTenant && productionEvidence === true,
    sourceManifestHash: manifestHash(sourceManifest),
    restoredManifestHash: manifestHash(restoredManifest),
    diffHash: diffHash(diff),
    score: diff.score, complete: diff.complete, verdict: diff.verdict,
    verdictTier: diff.verdictTier ?? null,
    components: summary.components,
    unverifiedComponents: diff.unverifiedComponents,
    missingComponents: diff.missingComponents,
    prevCertificateHash: prevCertificateHash || null,
    notProven: [
      ...(isTenant ? [] : ['pure clean/empty Atlassian tenant restore']),
      ...(diff.complete ? [] : ['complete semantic recovery (diff incomplete)']),
      ...(diff.verdictTier === 'PARTIALLY_PROVEN'
        ? ['RECOVERABLE (partially proven above 70 is not recoverable)'] : []),
      'other-organization validation',
    ],
    statement: CERTIFICATE_STATEMENT,
  };
  return { ...body, certificateHash: sha256(canonical(body)) };
}

export const publicKeyFingerprint = publicKeyBase64Der =>
  createHash('sha256').update(Buffer.from(publicKeyBase64Der, 'base64')).digest('hex');

export function signRecoveryCertificate(certificate, privateKeyPem) {
  const { certificateHash, ...body } = certificate || {};
  if (!certificateHash || sha256(canonical(body)) !== certificateHash)
    throw new Error('certificate hash mismatch: refusing to sign tampered certificate');
  const pubDer = createPublicKey(createPrivateKey(privateKeyPem))
    .export({ format: 'der', type: 'spki' }).toString('base64');
  return { ...certificate, signature: { alg: 'ed25519',
    keyFingerprint: publicKeyFingerprint(pubDer),
    value: cryptoSign(null, Buffer.from(canonical(certificate)),
      privateKeyPem).toString('base64') } };
}

export function verifyRecoveryCertificate(cert, publicKeyBase64Der,
    { expectedPrevHash, now = Date.now() } = {}) {
  const fail = reason => ({ ok: false, reason });
  if (!isObj(cert) || cert.schema !== CERTIFICATE_SCHEMA)
    return fail('not a Recovery Evidence Certificate');
  const { signature, certificateHash, ...body } = cert;
  if (!certificateHash || sha256(canonical(body)) !== certificateHash)
    return fail('certificate hash mismatch (tampered)');
  const issued = parseTimestamp(cert.issuedAt);
  const expires = parseTimestamp(cert.expiresAt);
  if (!Number.isFinite(issued) || !Number.isFinite(expires))
    return fail('certificate timestamps invalid');
  if (issued > now + 5 * 60 * 1000) return fail('certificate future-dated');
  if (expires <= now) return fail('certificate expired');
  if (expectedPrevHash !== undefined &&
      (cert.prevCertificateHash || null) !== (expectedPrevHash || null))
    return fail('certificate hash-chain link mismatch (prevCertificateHash)');
  // Honest-boundary policy, re-derived from the certificate itself.
  if (!TENANT_TARGET_KINDS.includes(cert.targetKind)) {
    if (cert.productionEvidence !== false)
      return fail('non-tenant target certificate must carry productionEvidence=false');
    if (!(cert.notProven || []).includes('pure clean/empty Atlassian tenant restore'))
      return fail('non-tenant certificate must state pure clean/empty Atlassian tenant restore as not proven');
    if (/clean-site restore proven|tenant restore proven/i.test(String(cert.verdict || '')))
      return fail('isolated/undeclared target relabelled as clean-site/tenant restore proven');
  }
  const gate = diffSummaryOk({ schema: 'backupblindspot.semantic-recovery-diff/v1',
    score: cert.score, complete: cert.complete, verdict: cert.verdict,
    targetKind: cert.targetKind, components: cert.components });
  if (!gate.ok) return fail(gate.reason);
  if (!signature?.value || signature.alg !== 'ed25519')
    return fail('unsigned certificate (hash alone is not proof of examiner)');
  if (signature.keyFingerprint !== publicKeyFingerprint(publicKeyBase64Der))
    return fail('signature keyFingerprint does not match supplied public key');
  try {
    const key = createPublicKey({ key: Buffer.from(publicKeyBase64Der, 'base64'),
      format: 'der', type: 'spki' });
    const { signature: _s, ...unsigned } = cert;
    if (!cryptoVerify(null, Buffer.from(canonical(unsigned)), key,
        Buffer.from(signature.value, 'base64')))
      return fail('Ed25519 signature invalid');
  } catch (e) { return fail(`verification error: ${e.message}`); }
  return { ok: true, score: cert.score, complete: cert.complete,
    targetKind: cert.targetKind, productionEvidence: cert.productionEvidence,
    certificateHash, verifier: 'node-certificate' };
}
