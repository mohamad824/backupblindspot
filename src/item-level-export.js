// Item-level verification report export.
//
// The aggregate diff answers "how much changed"; judges and operators
// also need "exactly which items". This module turns a semantic
// recovery diff (built with fullItemLists so no list is capped) into a
// timestamped, copyable verification report naming every changed /
// missing / extra item per component — data, configuration, permission,
// workflow, user, dependency — with field-level diffs for changed
// items, structured names for permission residuals (scheme name, space
// + operation + principal hash), and the operator user registry merged
// in for the user component.
//
// Privacy: user items are account-id hashes. App/system users stay
// hash-only in the report (displayName redacted); human display names
// come only from the operator registry of the installation that ran
// the export (the test tenant), and email addresses are never carried.
// Score, credit, and verdict criteria are read from the diff, never
// recomputed or changed here. If the diff lists were capped below the
// exact counts, the report says itemListsComplete=false instead of
// pretending to be exhaustive.
import { residualGaps } from './gap-analysis.js';

export const VERIFICATION_REPORT_SCHEMA =
  'backupblindspot.item-level-verification-report/v1';

// Structured, readable name for one item id. Permission residuals are
// parsed so a scheme or space-permission row is named, not just hashed.
export function itemName(component, id) {
  const s = String(id);
  if (component === 'permission' && s.startsWith('permission-scheme:'))
    return { kind: 'permission-scheme',
      name: s.slice('permission-scheme:'.length) };
  if (component === 'permission' && s.startsWith('space-permission:')) {
    const [, spaceKey, operation, targetType, principalType,
      principalHash] = s.split(':');
    return { kind: 'space-permission', spaceKey, operation,
      targetType: targetType || null,
      principalType: principalType || null,
      principalHash: principalHash || null,
      name: `${spaceKey} ${operation}` +
        `${targetType ? ` (${targetType})` : ''} ` +
        `${principalType || ''} ${String(principalHash || '').slice(0, 12)}…` };
  }
  const kind = s.split(':')[0] || 'item';
  return { kind, name: s.slice(kind.length + 1) || s };
}

const named = (component, id) => ({ id, ...itemName(component, id) });

// Merge the operator user registry (this installation only) into the
// user residuals: each changed/missing/extra user hash is matched to
// its registry entry when present. App users stay hash-only.
function userRegistrySection(userResidual, userRegistry) {
  const byHash = new Map((userRegistry?.users || [])
    .map(u => [u.userHash, u]));
  const describe = id => {
    const hash = String(id).startsWith('user:')
      ? String(id).slice('user:'.length) : null;
    const entry = hash ? byHash.get(hash) : null;
    if (!entry) return { id, userHash: hash, registry: 'not-in-this-site-registry' };
    const isApp = entry.accountType === 'app';
    return { id, userHash: hash, accountType: entry.accountType ?? null,
      active: entry.active ?? null,
      displayName: isApp ? null : (entry.displayName ?? null),
      displayNameRedacted: isApp
        ? 'app/system user: hash only in exported report' : null,
      registry: 'matched' };
  };
  return {
    registrySite: userRegistry ? 'this-installation' : null,
    registryCount: userRegistry?.count ?? null,
    registryByType: userRegistry?.byType ?? null,
    changed: (userResidual?.items.changed || []).map(x => describe(x.id)),
    missing: (userResidual?.items.missing || []).map(describe),
    extra: (userResidual?.items.extra || []).map(describe),
    note: userRegistry
      ? 'User registry of the exporting installation merged in. ' +
        'App/system users are hash-only; human display names are from ' +
        'the operator test tenant registry; emails are never exported. ' +
        'Hashes not in this registry belong to the other tenant and ' +
        'are identified by exporting the registry there.'
      : 'No user registry merged (export ran without one); user items ' +
        'remain account-id hashes.',
  };
}

export function buildVerificationReport({ diff, exportedAt,
    certificateHash = null, userRegistry = null, label = null }) {
  if (!diff || !Array.isArray(diff.components))
    throw new Error('verification report needs a semantic recovery diff');
  if (!exportedAt || Number.isNaN(Date.parse(exportedAt)))
    throw new Error('verification report needs a valid exportedAt timestamp');
  const residuals = residualGaps(diff);
  const components = diff.components.map(c => {
    const r = residuals[c.component] || {};
    return {
      component: c.component, status: c.status, weight: c.weight,
      credit: c.credit, sourceCount: c.sourceCount,
      restoredCount: c.restoredCount, counts: c.counts ?? null,
      reason: c.reason ?? null,
      itemListsComplete: r.itemListsComplete === true,
      changed: (r.items?.changed || []).map(x => ({
        ...named(c.component, x.id),
        restoredId: x.restoredId,
        diffs: (x.diffs || []).map(d => ({ field: d.field,
          kind: d.kind, before: d.before ?? null,
          after: d.after ?? null })),
      })),
      missing: (r.items?.missing || []).map(id => named(c.component, id)),
      extra: (r.items?.extra || []).map(id => named(c.component, id)),
    };
  });
  const itemListsComplete = components
    .every(c => c.itemListsComplete);
  return {
    schema: VERIFICATION_REPORT_SCHEMA,
    exportedAt,
    label: label || diff.restoredLabel || null,
    sourceLabel: diff.sourceLabel ?? null,
    restoredLabel: diff.restoredLabel ?? null,
    targetKind: diff.targetKind ?? null,
    score: diff.score, verdict: diff.verdict,
    verdictTier: diff.verdictTier ?? null,
    complete: diff.complete === true,
    certificateHash,
    itemListsComplete,
    components,
    userRegistry: userRegistrySection(residuals.user, userRegistry),
    note: 'Item-level verification export: every changed/missing/extra ' +
      'item named per component. ' +
      (itemListsComplete
        ? 'Item lists are complete (lengths match exact diff counts). '
        : 'WARNING: item lists were capped below exact counts; this ' +
          'export is NOT exhaustive. Re-run with full item lists. ') +
      'Score and verdict are read from the diff and unchanged by this ' +
      'export. PARTIALLY PROVEN is not RECOVERABLE.',
  };
}

// Copyable plain-text rendering (UI Kit has no file download; the
// operator copies this from a textarea). One line per item.
export function formatVerificationReportText(report) {
  const lines = [
    `BackupBlindspot item-level verification report`,
    `Exported: ${report.exportedAt}`,
    `Score: ${report.score}/100 — ${report.verdict}`,
    `Item lists complete: ${report.itemListsComplete}` +
      (report.certificateHash
        ? ` · certificate ${String(report.certificateHash).slice(0, 16)}…`
        : ''),
    '',
  ];
  for (const c of report.components) {
    const counts = c.counts
      ? `${c.counts.identical} identical, ${c.counts.changed} changed, ` +
        `${c.counts.missing} missing, ${c.counts.extra} extra`
      : 'counts unavailable (UNVERIFIED)';
    lines.push(`## ${c.component} [${c.status}, credit ${c.credit}] ${counts}` +
      (c.itemListsComplete ? '' : ' (item lists CAPPED — not exhaustive)'));
    for (const x of c.changed)
      lines.push(`  CHANGED ${x.id}` +
        (x.restoredId && x.restoredId !== x.id ? ` -> ${x.restoredId}` : '') +
        (x.diffs.length
          ? ` (${x.diffs.map(d =>
              `${d.field}: ${d.before ?? '∅'} -> ${d.after ?? '∅'} [${d.kind}]`)
              .join('; ')})`
          : ''));
    for (const x of c.missing) lines.push(`  MISSING ${x.id} (${x.name})`);
    for (const x of c.extra) lines.push(`  EXTRA ${x.id} (${x.name})`);
    if (!c.changed.length && !c.missing.length && !c.extra.length)
      lines.push('  (no changed/missing/extra items)');
    lines.push('');
  }
  const ur = report.userRegistry;
  lines.push(`## user registry (exporting installation)`);
  if (!ur.registrySite) lines.push(`  ${ur.note}`);
  else {
    lines.push(`  registry: ${ur.registryCount} user(s), ` +
      `by type ${JSON.stringify(ur.registryByType)}`);
    for (const [bucket, list] of [['changed', ur.changed],
        ['missing', ur.missing], ['extra', ur.extra]])
      for (const u of list)
        lines.push(`  ${bucket.toUpperCase()} ${u.id}` +
          (u.displayName ? ` ${u.displayName}` : '') +
          (u.accountType ? ` [${u.accountType}, active=${u.active}]` : '') +
          ` (${u.registry})`);
    lines.push(`  ${ur.note}`);
  }
  lines.push('', report.note);
  return lines.join('\n');
}
