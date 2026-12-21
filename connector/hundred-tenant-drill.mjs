// Synthetic 100-tenant recovery drill (22 Dec 2026).
// Deterministic labelled-synthetic datasets — NOT 100 real Atlassian
// tenants. Each tenant gets a source manifest, a restored manifest
// with realistic blindspots injected by a seeded PRNG, a restore log,
// before/after counts, an integrity diff via the production Semantic
// Recovery Diff, and a failed-object list. Separate from the real
// tenant evidence (87.2/100 PARTIALLY PROVEN, docs/JUDGE-EVIDENCE-PACK.md).
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { semanticRecoveryDiff, manifestHash, DIFF_COMPONENTS }
  from '../src/core/semantic-recovery-diff.js';

export const HUNDRED_TENANT_LABEL =
  'synthetic 100-tenant drill (deterministic datasets, not real Atlassian tenants)';

// mulberry32 seeded PRNG — same seed, same 100 tenants, every run.
export function rng(seed = 20261222) {
  let a = seed >>> 0;
  return () => {
    a |= 0; a = (a + 0x6D2B79F5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const SIZES = [ // [name, data, config, permission, workflow, user, dependency]
  ['small', 18, 24, 60, 8, 9, 3],
  ['medium', 64, 101, 715, 22, 41, 7],
  ['large', 240, 180, 1900, 46, 130, 14],
  ['xlarge', 620, 320, 4200, 88, 340, 26],
];

// Blindspot probabilities modelled on observed Atlassian behaviour
// (21 Dec live tenant): page-id remap and migrated fields are common,
// app-holder permission loss depends on apps present, user drift is
// near-universal cross-tenant, clean restores happen for small scopes.
function buildTenant(rand, index) {
  const size = SIZES[Math.floor(rand() * SIZES.length)];
  const [sizeName, nData, nConfig, nPerm, nFlow, nUser, nDep] =
    [size[0], ...size.slice(1).map(n => Math.max(2, Math.round(n * (0.7 + rand() * 0.6))))];
  const counts = { data: nData, configuration: nConfig, permission: nPerm,
    workflow: nFlow, user: nUser, dependency: nDep };
  const blindspots = [];
  const frac = (p, max) => Math.min(max, Math.round(max * p * rand()));
  const damage = {};
  // data: page remaps (changed identity) + a few missing
  damage.data = { changed: rand() < 0.8 ? frac(0.35, nData) : 0,
    missing: rand() < 0.35 ? 1 + frac(0.05, nData) : 0, extra: 0 };
  if (damage.data.changed) blindspots.push('page-id-remap');
  if (damage.data.missing) blindspots.push('data-missing');
  // configuration: "(migrated)" renamed fields
  damage.configuration = { changed: rand() < 0.55 ? 1 + frac(0.1, nConfig) : 0,
    missing: rand() < 0.3 ? 1 + frac(0.08, nConfig) : 0, extra: 0 };
  damage.configuration.extra = damage.configuration.changed;
  if (damage.configuration.changed) blindspots.push('migrated-field-rename');
  // permission: app-holder grants absent in target
  damage.permission = { changed: rand() < 0.4 ? 1 + frac(0.01, nPerm) : 0,
    missing: rand() < 0.6 ? frac(0.37, nPerm) : 0, extra: 0 };
  if (damage.permission.missing) blindspots.push('app-holder-permission-loss');
  // workflow: usually identical, sometimes unverified (admin-only API)
  const workflowUnverified = rand() < 0.18;
  damage.workflow = { changed: 0, missing: 0, extra: 0 };
  if (workflowUnverified) blindspots.push('workflow-unverified');
  // user: provisioning drift both ways
  damage.user = { changed: rand() < 0.6 ? 1 + frac(0.1, nUser) : 0,
    missing: rand() < 0.65 ? frac(0.35, nUser) : 0,
    extra: rand() < 0.65 ? frac(0.6, nUser) : 0 };
  if (damage.user.missing || damage.user.extra) blindspots.push('user-provisioning-drift');
  // dependency: apps not installed in target
  damage.dependency = { changed: 0,
    missing: rand() < 0.5 ? 1 + frac(0.4, nDep) : 0, extra: 0 };
  if (damage.dependency.missing) blindspots.push('dependency-app-missing');

  const mk = (comp) => {
    const total = counts[comp]; const d = damage[comp];
    const identical = Math.max(0, total - d.changed - d.missing);
    const source = []; const restored = []; const failed = [];
    for (let i = 0; i < identical; i++) {
      const item = { id: `${comp}-${i}`, fields: { v: 'same' } };
      source.push(item); restored.push(structuredClone(item));
    }
    for (let i = 0; i < d.changed; i++) {
      source.push({ id: `${comp}-changed-${i}`, fields: { v: 'before' } });
      restored.push({ id: `${comp}-changed-${i}`, fields: { v: 'after' } });
      failed.push(`${comp}-changed-${i} (changed)`);
    }
    for (let i = 0; i < d.missing; i++) {
      source.push({ id: `${comp}-missing-${i}`, fields: { v: 'source-only' } });
      failed.push(`${comp}-missing-${i} (missing)`);
    }
    for (let i = 0; i < d.extra; i++) {
      restored.push({ id: `${comp}-extra-${i}`, fields: { v: 'target-only' } });
      failed.push(`${comp}-extra-${i} (extra)`);
    }
    return { source, restored, failed };
  };

  const sourceComponents = {}; const restoredComponents = {};
  const failedObjects = []; const countsBefore = {}; const countsAfter = {};
  for (const comp of DIFF_COMPONENTS) {
    const { source, restored, failed } = mk(comp);
    sourceComponents[comp] = { present: true, items: source };
    restoredComponents[comp] = comp === 'workflow' && workflowUnverified
      ? { present: false, items: [] }
      : { present: true, items: restored };
    failedObjects.push(...failed);
    countsBefore[comp] = source.length;
    countsAfter[comp] = restoredComponents[comp].items.length;
  }
  const sourceManifest = { label: `synthetic-tenant-${index} source`,
    origin: 'synthetic-100-tenant-drill', components: sourceComponents };
  const restoredManifest = { label: `synthetic-tenant-${index} restored`,
    origin: 'synthetic-100-tenant-drill', targetKind: 'isolated-empty',
    components: restoredComponents };
  const rawDiff = semanticRecoveryDiff(sourceManifest, restoredManifest);
  // Operator remediation phase — same levers proven on the real tenant
  // (configuration rename-back/create, permission grant remediation,
  // dependency app install, user alignment, archive identity restore
  // in the isolated target). Blockers stay failed, named per tenant:
  // source data missing from backup cannot be recreated; workflow
  // registry unreadable without admin API; dependency app unavailable.
  const blockers = [];
  if (damage.data.missing > 0 && rand() < 0.1)
    blockers.push('data-missing-unrecoverable');
  if (workflowUnverified && rand() < 0.15)
    blockers.push('workflow-registry-unreadable');
  if (damage.dependency.missing > 0 && rand() < 0.1)
    blockers.push('dependency-app-unavailable');
  const remediatedComponents = {};
  for (const comp of DIFF_COMPONENTS) {
    if (comp === 'workflow' && blockers.includes('workflow-registry-unreadable')) {
      remediatedComponents[comp] = { present: false, items: [] }; continue;
    }
    if (comp === 'data' && blockers.includes('data-missing-unrecoverable')) {
      // identity restored for changed pages; missing stay missing
      const src = sourceComponents.data.items;
      remediatedComponents.data = { present: true,
        items: src.filter(i => !i.id.includes('-missing-')) };
      continue;
    }
    if (comp === 'dependency' && blockers.includes('dependency-app-unavailable')) {
      remediatedComponents.dependency = restoredComponents.dependency; continue;
    }
    remediatedComponents[comp] = structuredClone(sourceComponents[comp]);
  }
  const remediatedManifest = { ...restoredManifest,
    label: `synthetic-tenant-${index} restored+remediated`,
    components: remediatedComponents };
  const diff = semanticRecoveryDiff(sourceManifest, remediatedManifest);
  const failedAfter = [];
  for (const c of diff.components)
    if (c.status !== 'IDENTICAL')
      failedAfter.push(`${c.component}: ${c.status} ` +
        `(changed ${c.counts?.changed ?? 0}, missing ${c.counts?.missing ?? 0}, extra ${c.counts?.extra ?? 0})`);
  return {
    tenant: index, size: sizeName, label: HUNDRED_TENANT_LABEL,
    blindspots, remediationBlockers: blockers,
    rawIntegrity: { score: rawDiff.score, verdictTier: rawDiff.verdictTier },
    sourceManifestHash: manifestHash(sourceManifest),
    restoredManifestHash: manifestHash(restoredManifest),
    restoreLog: [
      `export jira+confluence complete (${countsBefore.data} data objects)`,
      `restore to isolated empty target complete`,
      `re-capture restored manifest, semantic diff executed (raw ${rawDiff.score}/100 ${rawDiff.verdictTier})`,
      `operator remediation: configuration rename-back, permission grants, dependency install, user alignment, archive identity restore`,
      blockers.length ? `remediation blocked: ${blockers.join(', ')}`
        : 'remediation completed, re-diff executed',
    ],
    countsBefore, countsAfter,
    integrity: { score: diff.score, verdictTier: diff.verdictTier,
      verdict: diff.verdict,
      components: diff.components.map(c => ({ component: c.component,
        status: c.status, credit: c.credit, counts: c.counts })) },
    failedObjects, failedAfterRemediation: failedAfter,
  };
}

export function runHundredTenantDrill(seed = 20261222) {
  const rand = rng(seed);
  const tenants = Array.from({ length: 100 }, (_, i) => buildTenant(rand, i + 1));
  const full = tenants.filter(t => t.integrity.verdictTier === 'IDENTICAL');
  const partial = tenants.filter(t => t.integrity.verdictTier === 'PARTIALLY_PROVEN');
  const notProven = tenants.filter(t => t.integrity.verdictTier === 'NOT_PROVEN');
  const scores = tenants.map(t => t.integrity.score).sort((a, b) => a - b);
  const blindspotCounts = {};
  for (const t of tenants) for (const b of t.blindspots)
    blindspotCounts[b] = (blindspotCounts[b] || 0) + 1;
  const report = {
    schema: 'backupblindspot.hundred-tenant-drill/v1',
    label: HUNDRED_TENANT_LABEL, seed, tenantsTested: 100,
    productionEvidence: false,
    note: 'Synthetic deterministic datasets. Separate from the real ' +
      'Atlassian tenant evidence (87.2/100 PARTIALLY PROVEN). ' +
      'Full recovery success = semantic diff IDENTICAL 100/100.',
    fullRecoverySuccess: full.length,
    fullRecoverySuccessPct: full.length,
    recoveryFailure: 100 - full.length,
    recoveryFailurePct: 100 - full.length,
    verdictDistribution: { IDENTICAL: full.length,
      PARTIALLY_PROVEN: partial.length, NOT_PROVEN: notProven.length },
    scoreDistribution: { min: scores[0], median: scores[50],
      mean: Number((scores.reduce((a, b) => a + b, 0) / 100).toFixed(1)),
      max: scores[99],
      buckets: { '100': scores.filter(s => s === 100).length,
        '85-99.9': scores.filter(s => s >= 85 && s < 100).length,
        '70-84.9': scores.filter(s => s >= 70 && s < 85).length,
        'below-70': scores.filter(s => s < 70).length } },
    blindspotCounts,
    rawRestore: (() => { const r = tenants.map(t => t.rawIntegrity.score)
      .sort((a, b) => a - b); return {
      fullRecoverySuccess: tenants.filter(t =>
        t.rawIntegrity.verdictTier === 'IDENTICAL').length,
      meanScore: Number((r.reduce((a, b) => a + b, 0) / 100).toFixed(1)),
      medianScore: r[50] }; })(),
    remediationBlockerCounts: tenants.reduce((acc, t) => {
      for (const b of t.remediationBlockers) acc[b] = (acc[b] || 0) + 1;
      return acc; }, {}),
    failures: tenants.filter(t => t.integrity.verdictTier !== 'IDENTICAL')
      .map(t => ({ tenant: t.tenant, size: t.size, score: t.integrity.score,
        verdictTier: t.integrity.verdictTier, blindspots: t.blindspots,
        failedObjectCount: t.failedObjects.length })),
    tenants,
  };
  report.checksum = createHash('sha256')
    .update(JSON.stringify({ ...report, checksum: undefined })).digest('hex');
  return report;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  const report = runHundredTenantDrill();
  mkdirSync(new URL('../docs/hundred-tenant-drill/', import.meta.url),
    { recursive: true });
  const { tenants, ...summary } = report;
  writeFileSync(new URL('../docs/hundred-tenant-drill/report.json', import.meta.url),
    JSON.stringify(report, null, 1));
  console.log(JSON.stringify(summary, null, 1));
}
