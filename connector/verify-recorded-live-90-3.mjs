#!/usr/bin/env node
// Independent verifier for the recorded live 90.3 export bundle
// (docs/recorded-live-90-3/bundle.json). Deliberately does NOT import the
// app engine: canonical JSON, the credit/score/ceiling arithmetic and the
// verdict rule are re-implemented here from the published formulas, and
// the recorded facts (counts, credits, permission residuals, certificate
// prefix, export timestamp, honest labels) are pinned in this file, so
// tampering is rejected even if the bundle checksum is recomputed.
// Usage: node connector/verify-recorded-live-90-3.mjs [bundle.json]
import { createHash } from 'node:crypto';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const WEIGHTS = { data: 30, configuration: 15, permission: 20,
  workflow: 15, user: 10, dependency: 10 };
const EXPECTED = {
  schema: 'backupblindspot.recorded-live-export-bundle/v1',
  sourceLabel: 'recorded-live-export',
  exportedAt: '2026-12-21T23:55:16.618Z',
  score: 90.3, verdict: 'RECOVERY PARTIALLY PROVEN',
  verdictTier: 'PARTIALLY_PROVEN', honestCeiling: 93.7,
  certificateHashPrefix: '437aca17',
  components: {
    data: { status: 'CHANGED', credit: 0.7813, sourceCount: 64,
      restoredCount: 64,
      counts: { identical: 37, changed: 26, missing: 1, extra: 1 } },
    configuration: { status: 'IDENTICAL', credit: 1, sourceCount: 101,
      restoredCount: 101,
      counts: { identical: 101, changed: 0, missing: 0, extra: 0 } },
    permission: { status: 'CHANGED', credit: 0.99, sourceCount: 715,
      restoredCount: 715,
      counts: { identical: 712, changed: 3, missing: 0, extra: 0 },
      changedResiduals: ['KAN Simplified Permission Scheme',
        'SAM1 Simplified Permission Scheme',
        'SRT2 Simplified Permission Scheme'] },
    workflow: { status: 'IDENTICAL', credit: 1, sourceCount: 22,
      restoredCount: 22,
      counts: { identical: 22, changed: 0, missing: 0, extra: 0 } },
    user: { status: 'CHANGED', credit: 0.7054, sourceCount: 43,
      restoredCount: 56,
      counts: { identical: 38, changed: 3, missing: 2, extra: 15 } },
    dependency: { status: 'IDENTICAL', credit: 1, sourceCount: 7,
      restoredCount: 7,
      counts: { identical: 7, changed: 0, missing: 0, extra: 0 } },
  },
};

export function canonicalJson(v) {
  if (v === null || v === undefined) return 'null';
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) throw new Error('canonical: non-finite number');
    return JSON.stringify(v);
  }
  if (typeof v === 'string' || typeof v === 'boolean')
    return JSON.stringify(v);
  if (Array.isArray(v))
    return `[${v.map(x => (x === undefined ? 'null' : canonicalJson(x))).join(',')}]`;
  if (typeof v === 'object')
    return `{${Object.keys(v).filter(k => v[k] !== undefined).sort()
      .map(k => `${canonicalJson(k)}:${canonicalJson(v[k])}`).join(',')}}`;
  throw new Error(`canonical: unsupported type ${typeof v}`);
}
const sha256 = s => createHash('sha256').update(s).digest('hex');
const round1 = n => Number(n.toFixed(1));
const round4 = n => Number(n.toFixed(4));

function derivedCredit(c) {
  if (c.status === 'IDENTICAL') return 1;
  const denom = Math.max(c.sourceCount, c.restoredCount, 1);
  return Math.min(0.99, round4(
    (c.counts.identical + 0.5 * c.counts.changed) / denom));
}

export function verifyRecordedLive(bundle) {
  const problems = [];
  const fail = m => problems.push(m);
  if (!bundle || typeof bundle !== 'object')
    return { ok: false, problems: ['bundle is not an object'] };
  // Checksum over the bundle without canonicalSha256.
  const { canonicalSha256, ...body } = bundle;
  let derivedHash = null;
  try { derivedHash = sha256(canonicalJson(body)); } catch { /* below */ }
  if (!derivedHash || derivedHash !== canonicalSha256)
    fail('canonicalSha256 mismatch (tampered)');
  // Pinned recorded facts.
  for (const k of ['schema', 'sourceLabel', 'exportedAt', 'score',
      'verdict', 'verdictTier', 'honestCeiling'])
    if (bundle[k] !== EXPECTED[k])
      fail(`${k} ${JSON.stringify(bundle[k])} != recorded ${JSON.stringify(EXPECTED[k])}`);
  if (bundle.certificate?.hashPrefix !== EXPECTED.certificateHashPrefix)
    fail('certificate hashPrefix != recorded 437aca17');
  if (bundle.certificate?.fullHashIncluded !== false)
    fail('certificate.fullHashIncluded must stay false (prefix only shipped)');
  if (bundle.itemLevelExport?.exportedAt !== EXPECTED.exportedAt ||
      bundle.itemLevelExport?.itemListsComplete !== true)
    fail('itemLevelExport must record the live export timestamp with itemListsComplete=true');
  if (bundle.rawManifests?.included !== false ||
      bundle.rawManifests?.fabricated !== false)
    fail('rawManifests must stay included=false, fabricated=false (not shipped, never invented)');
  if (bundle.screenshot90_3?.status !== 'pending-browser-video' ||
      bundle.screenshot90_3?.included !== false)
    fail('screenshot90_3 must stay pending-browser-video, included=false');
  if (bundle.captureComplete !== true ||
      !Array.isArray(bundle.unverifiedComponents) ||
      bundle.unverifiedComponents.length !== 0)
    fail('capture must be complete with zero UNVERIFIED components');
  // Components: exact recorded counts, arithmetic, derived credits.
  const comps = Array.isArray(bundle.components) ? bundle.components : [];
  const byName = Object.fromEntries(comps.map(c => [c?.component, c]));
  const credits = {};
  let derivedScore = 0; let allIdentical = true;
  for (const name of Object.keys(WEIGHTS)) {
    const c = byName[name]; const e = EXPECTED.components[name];
    if (!c) { fail(`component ${name} missing`); continue; }
    if (c.weight !== WEIGHTS[name]) fail(`${name} weight != ${WEIGHTS[name]}`);
    for (const k of ['status', 'credit', 'sourceCount', 'restoredCount'])
      if (c[k] !== e[k]) fail(`${name} ${k} ${c[k]} != recorded ${e[k]}`);
    for (const k of ['identical', 'changed', 'missing', 'extra'])
      if (c.counts?.[k] !== e.counts[k])
        fail(`${name} counts.${k} ${c.counts?.[k]} != recorded ${e.counts[k]}`);
    if (e.changedResiduals &&
        JSON.stringify(c.changedResiduals) !== JSON.stringify(e.changedResiduals))
      fail(`${name} changedResiduals != recorded KAN/SAM1/SRT2 Simplified Permission Scheme`);
    if (c.counts &&
        c.counts.identical + c.counts.changed + c.counts.missing !== c.sourceCount)
      fail(`${name} sourceCount != identical+changed+missing`);
    if (c.counts &&
        c.counts.identical + c.counts.changed + c.counts.extra !== c.restoredCount)
      fail(`${name} restoredCount != identical+changed+extra`);
    const derived = c.counts ? derivedCredit(c) : null;
    credits[name] = derived;
    if (derived !== c.credit)
      fail(`${name} credit ${c.credit} not re-derivable from counts (derived ${derived})`);
    if (c.status !== 'IDENTICAL') allIdentical = false;
    derivedScore += WEIGHTS[name] * (derived ?? 0);
    // Manifest counts must agree with the component counts.
    if (bundle.manifestCounts?.source?.[name] !== c.sourceCount ||
        bundle.manifestCounts?.restored?.[name] !== c.restoredCount)
      fail(`manifestCounts disagree with ${name} component counts`);
  }
  derivedScore = round1(derivedScore);
  if (!allIdentical) derivedScore = Math.min(derivedScore, 99.9);
  if (bundle.score !== derivedScore)
    fail(`score ${bundle.score} not re-derivable (derived ${derivedScore})`);
  const derivedTier = allIdentical ? 'IDENTICAL'
    : derivedScore >= 70 ? 'PARTIALLY_PROVEN' : 'NOT_PROVEN';
  if (bundle.verdictTier !== derivedTier)
    fail(`verdictTier ${bundle.verdictTier} != derived ${derivedTier}`);
  // Honest ceiling re-derived from the recorded counts (gap-analysis rule:
  // permission + user IDENTICAL, data missing recreated as CHANGED with
  // extra removed, page remaps stay CHANGED half credit).
  const d = byName.data; const p = byName.permission; const u = byName.user;
  let derivedCeiling = null;
  if (d?.counts && p && u) {
    const dataCeilingCredit = Math.min(0.99, round4(
      (d.counts.identical + 0.5 * (d.counts.changed + d.counts.missing)) /
      Math.max(d.sourceCount, d.restoredCount - d.counts.extra + d.counts.missing, 1)));
    derivedCeiling = round1(derivedScore
      + WEIGHTS.permission * (1 - credits.permission)
      + WEIGHTS.user * (1 - credits.user)
      + WEIGHTS.data * (dataCeilingCredit - credits.data));
    if (bundle.honestCeiling !== derivedCeiling)
      fail(`honestCeiling ${bundle.honestCeiling} not re-derivable (derived ${derivedCeiling})`);
  }
  return { ok: problems.length === 0, problems,
    score: bundle.score, derivedScore, verdict: bundle.verdict,
    verdictTier: bundle.verdictTier, honestCeiling: bundle.honestCeiling,
    derivedCeiling, credits,
    certificateHashPrefix: bundle.certificate?.hashPrefix ?? null,
    canonicalSha256: derivedHash, sourceLabel: bundle.sourceLabel,
    verifier: 'node-independent' };
}

if (process.argv[1] && resolve(process.argv[1]) ===
    resolve(new URL(import.meta.url).pathname)) {
  const path = process.argv[2] || 'docs/recorded-live-90-3/bundle.json';
  const result = verifyRecordedLive(JSON.parse(readFileSync(path, 'utf8')));
  console.log(JSON.stringify(result, null, 2));
  process.exit(result.ok ? 0 : 1);
}
