#!/usr/bin/env node
// Verifier for the proven narrow-scope operator drill evidence bundle.
//
// Re-derives everything from the bundle instead of trusting its claims:
// canonical SHA-256 checksum, honest labels + productionEvidence=false,
// exact narrow scope (PRV1/PRV), full-tenant boundary (69.5/100,
// RECOVERY NOT PROVEN), measured RTO/RPO within target and matching
// the signed drill item, semantic diff identical/complete, dataset
// file hashes on disk (source + restored), receipt hash, and a full
// engine re-evaluation of the bundled record+ctx at the bundle's
// checkedAt (evidence freshness is judged at check time, so this
// verifier stays valid after the 7-day evidence window). Tampering
// with the verdict — with or without fixing the checksum — fails:
// the checksum catches the first, re-evaluation catches the second.
//
// Usage: node connector/verify-proven-scope-drill.mjs [evidence-bundle.json]
import { createHash } from 'node:crypto';
import { existsSync, readFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { canonical, evaluate, sha256, verifyReceipt }
  from '../src/core/engine.js';
import { DRILL_LABEL, DRILL_PROJECTS, DRILL_SPACES }
  from './proven-scope-drill.mjs';

const sha256Bytes = b => createHash('sha256').update(b).digest('hex');
const eq = (a, b) => canonical(a ?? null) === canonical(b ?? null);

export function verifyProvenScopeDrill(bundlePath) {
  const problems = [];
  let bundle;
  try { bundle = JSON.parse(readFileSync(bundlePath, 'utf8')); }
  catch (e) { return { ok: false, problems: [`bundle unreadable: ${e.message}`] }; }
  const { checksum, ...body } = bundle;
  if (!checksum || sha256(canonical(body)) !== checksum)
    problems.push('checksum mismatch (tampered)');
  if (bundle.schema !== 'backupblindspot.proven-scope-drill/v1')
    problems.push(`unknown schema ${bundle.schema}`);
  if (bundle.label !== DRILL_LABEL)
    problems.push('honest operator-drill label missing or relabelled');
  if (bundle.productionEvidence !== false)
    problems.push('productionEvidence must be false');
  if (!eq(bundle.scope?.projects, DRILL_PROJECTS) ||
      !eq(bundle.scope?.spaces, DRILL_SPACES))
    problems.push('scope is not exactly PRV1/PRV');
  if (bundle.fullTenant?.score !== 69.5 ||
      bundle.fullTenant?.verdict !== 'RECOVERY NOT PROVEN')
    problems.push('full-tenant boundary (69.5/100 RECOVERY NOT PROVEN) missing');
  if (bundle.record?.demo || bundle.record?.environment === 'demo')
    problems.push('record is labelled demo (operator drill must not be a demo-scenario)');
  const trust = bundle.ctx?.trustedConnectors?.['operator-drill-connector'];
  if (trust?.trustLevel !== 'operator-drill' || !trust?.publicKey ||
      trust.publicKey !== bundle.publicKey)
    problems.push('operator-drill trust enrollment / public key mismatch');
  if (JSON.stringify(bundle).includes('PRIVATE KEY'))
    problems.push('private key material present in bundle (must never be stored)');

  const v = bundle.verdict || {};
  if (v.coverage !== 'COVERED' || v.recovery !== 'RECOVERABLE' ||
      v.overall !== 'RECOVERABLE — PROVEN BY DRILL' ||
      v.proofLevel !== 5 || v.passed !== 23 || v.total !== 23 ||
      (v.failedRules || []).length !== 0)
    problems.push(`verdict claim is not COVERED/RECOVERABLE 23/23 proof 5: ${JSON.stringify({ coverage: v.coverage, recovery: v.recovery, passed: v.passed, total: v.total })}`);
  if (!Array.isArray(v.rules) || v.rules.length !== 23 ||
      v.rules.some(r => r.pass !== true))
    problems.push('rule list is not 23 passing rules');

  const m = bundle.measured || {}; const t = bundle.targets || {};
  if (!(m.rtoHours >= 0 && m.rtoHours <= t.rtoHours))
    problems.push(`measured RTO ${m.rtoHours}h exceeds target ${t.rtoHours}h`);
  if (!(m.rpoHours >= 0 && m.rpoHours <= t.rpoHours))
    problems.push(`measured RPO ${m.rpoHours}h exceeds target ${t.rpoHours}h`);
  const drillItem = bundle.record?.drillEvidence?.payload?.items?.[0];
  if (drillItem?.measuredRtoHours !== m.rtoHours ||
      drillItem?.measuredRpoHours !== m.rpoHours)
    problems.push('measured RTO/RPO do not match the signed drill item');
  if (drillItem?.scopeFingerprint !== bundle.fingerprint)
    problems.push('drill scope fingerprint does not match bundle fingerprint');
  if (drillItem?.bundleProvenance?.productionEvidence !== false ||
      drillItem?.bundleProvenance?.targetKind !== 'isolated-empty')
    problems.push('drill provenance is not isolated-empty / productionEvidence=false');
  const diff = bundle.semanticDiff || {};
  if (diff.score !== 100 || diff.complete !== true ||
      (diff.unverifiedComponents || []).length ||
      (diff.missingComponents || []).length ||
      !(diff.components || []).every(c => c.status === 'IDENTICAL'))
    problems.push('semantic diff is not identical/complete (score 100)');
  if (!eq(bundle.counts?.before, bundle.counts?.after))
    problems.push('counts before/after differ');
  const ts = bundle.timestamps || {};
  if (!(ts.exportedAt <= ts.drillStartedAt &&
        ts.drillStartedAt <= ts.drillCompletedAt &&
        ts.drillCompletedAt <= ts.checkedAt))
    problems.push('timestamp order exportedAt <= drill start <= completed <= checkedAt violated');

  // Dataset files on disk must hash to the bundled manifest, source and
  // restored alike (when the bundle sits beside its dataset dirs).
  const base = dirname(resolve(bundlePath));
  for (const [dirKey, listKey] of [['sourceDir', 'sourceFiles'],
      ['restoredDir', 'restoredFiles']]) {
    const dir = bundle.dataset?.[dirKey];
    const list = bundle.dataset?.[listKey];
    if (!dir || !Array.isArray(list) || !list.length) {
      problems.push(`dataset ${listKey} manifest missing`); continue;
    }
    if (!existsSync(join(base, dir))) {
      problems.push(`dataset directory ${dir} missing beside bundle`); continue;
    }
    for (const f of list) {
      const p = join(base, dir, f.path);
      if (!existsSync(p)) { problems.push(`${dir}/${f.path} missing`); continue; }
      const bytes = readFileSync(p);
      if (sha256Bytes(bytes) !== f.sha256 || bytes.length !== f.bytes)
        problems.push(`${dir}/${f.path} hash/size mismatch (tampered dataset)`);
    }
  }
  if (!eq(bundle.dataset?.sourceFiles, bundle.dataset?.restoredFiles))
    problems.push('source and restored file manifests differ');

  if (!verifyReceipt(bundle.receipt))
    problems.push('receipt hash invalid');
  if (bundle.receipt?.overall !== v.overall ||
      bundle.receipt?.passed !== v.passed ||
      bundle.receipt?.fingerprint !== bundle.fingerprint)
    problems.push('receipt does not match verdict/fingerprint');

  // Full engine re-evaluation from the bundled record+ctx. This is the
  // check a checksum-fixing tamper cannot pass: signatures, trust,
  // freshness at checkedAt, reconciliation and all 23 rules re-derive.
  let result = null;
  try { result = evaluate(bundle.record, bundle.ctx); }
  catch (e) { problems.push(`engine re-evaluation threw: ${e.message}`); }
  if (result) {
    if (result.coverage !== v.coverage || result.recovery !== v.recovery ||
        result.overall !== v.overall || result.proofLevel !== v.proofLevel ||
        result.passed !== v.passed || result.total !== v.total ||
        result.fingerprint !== bundle.fingerprint)
      problems.push(`engine re-evaluation disagrees: ${result.coverage}/${result.recovery} ${result.passed}/${result.total} proof ${result.proofLevel} failed [${result.failedRules.join(', ')}]`);
    if ((result.audits || []).some(a => a.trustLevel !== 'operator-drill'))
      problems.push('evidence audit trustLevel is not operator-drill');
  }
  return { ok: problems.length === 0, problems,
    verdict: v.overall || null, passed: v.passed ?? null,
    total: v.total ?? null, fingerprint: bundle.fingerprint || null,
    receiptHash: bundle.receipt?.hash || null, checksum: checksum || null,
    measured: bundle.measured || null };
}

if (process.argv[1] &&
    resolve(process.argv[1]) === resolve(fileURLToPath(import.meta.url))) {
  const path = process.argv[2] ||
    'docs/proven-scope-drill/evidence-bundle.json';
  const r = verifyProvenScopeDrill(path);
  console.log(JSON.stringify(r, null, 2));
  if (!r.ok) process.exit(1);
}
