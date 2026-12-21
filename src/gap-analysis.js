// Gap analysis for the remaining full-tenant score gap (historical 87.2 base; current 90.3 -> ceiling 93.7).
// Pure module: takes a semantic diff (components with counts) and derives
// (a) the exact residual item ids per component, classified by kind, and
// (b) labelled score projections for each lawful operator rung. It never
// changes weights, credits, or verdict criteria; projections are arithmetic
// on the verified diff counts and are claimed only when a fresh capture +
// app diff verifies them. Verdict stays PARTIALLY PROVEN below 100/100
// IDENTICAL; page-id remaps stay CHANGED half credit (Atlassian mints new
// content ids on space import, no API sets a page id).
import { DIFF_COMPONENTS, DIFF_WEIGHTS } from './core/semantic-recovery-diff.js';

const round1 = n => Number(n.toFixed(1));
const round4 = n => Number(n.toFixed(4));

// Credit formula mirror of diffComponent: identical full, changed half,
// denominator max(source, restored). Used only for projections.
export function projectedCredit({ identical, changed, sourceCount, restoredCount }) {
  const denom = Math.max(sourceCount, restoredCount, 1);
  if (changed === 0 && identical === sourceCount && identical === restoredCount)
    return 1;
  return Math.min(0.99, round4((identical + 0.5 * changed) / denom));
}

function component(diff, name) {
  const c = (diff?.components || []).find(x => x.component === name);
  if (!c) throw new Error(`gap analysis: diff has no ${name} component`);
  return c;
}
const ids = list => (list || []).map(x => (typeof x === 'string' ? x : x.id));
const kindOf = id => String(id).split(':')[0] || 'unknown';
function byKind(list) {
  const out = {};
  for (const id of list) (out[kindOf(id)] ||= []).push(id);
  return out;
}

// Residual classification: which exact items block each component, grouped
// by id kind so the operator knows what to align (user hashes need the
// operator-only registry export to map hash -> display name/type; issue
// keys, scheme names and space-permission ids are readable as-is).
// Covers ALL six components and carries the full item entries
// (changed with field diffs, missing ids, extra ids) beside the by-kind
// grouping, so the item-level verification export names every difference,
// not only aggregates. listsCapped flags a diff whose lists were capped
// below the exact counts; such an export is incomplete and says so.
export function residualGaps(diff) {
  const out = {};
  for (const name of DIFF_COMPONENTS) {
    const c = (diff?.components || []).find(x => x.component === name);
    if (!c) continue;
    const changedItems = (c.changed || []).map(x => typeof x === 'string'
      ? { id: x, restoredId: x, diffs: [] }
      : { id: x.id, restoredId: x.restoredId ?? x.id,
          diffs: x.diffs || [] });
    out[name] = {
      status: c.status ?? null,
      credit: c.credit, weight: DIFF_WEIGHTS[name],
      counts: c.counts ?? null, sourceCount: c.sourceCount,
      restoredCount: c.restoredCount,
      changed: byKind(ids(c.changed)),
      missing: byKind(ids(c.missing)),
      extra: byKind(ids(c.extra)),
      items: { changed: changedItems,
        missing: ids(c.missing), extra: ids(c.extra) },
      // Lists in a default diff are capped at 50; counts are exact.
      // Flag when a list may be truncated so nobody treats it as
      // exhaustive. A fullItemLists diff is complete by construction.
      listsCapped: ['changed', 'missing', 'extra'].some(k =>
        (c[k] || []).length < (c.counts?.[k] ?? 0)),
    };
    out[name].itemListsComplete = !out[name].listsCapped;
  }
  return out;
}

// Labelled projection ladder from the verified diff. Each rung states the
// operator action and the arithmetic; none is claimed until re-diffed.
// Data ceiling: recreated missing issues score CHANGED (created reset),
// page remaps stay CHANGED half credit, so data credit caps below 1 and
// the honest full-tenant ceiling is below 100 even if user + permission
// reach IDENTICAL.
export function projectionLadder(diff) {
  const data = component(diff, 'data');
  const perm = component(diff, 'permission');
  const user = component(diff, 'user');
  const base = diff.score;
  const pts = (name, credit, from) =>
    DIFF_WEIGHTS[name] * (credit - from);

  const rungs = [];
  // Permission residual -> IDENTICAL (fix changed schemes, missing/extra
  // space-permission rows exactly; no hash normalization).
  rungs.push({ rung: 'permission-identical',
    action: 'Fix residual permission items exactly (changed schemes, ' +
      'missing/extra space-permission rows) until permission IDENTICAL',
    deltaPoints: round1(pts('permission', 1, perm.credit)),
    projectedTotal: round1(base + pts('permission', 1, perm.credit)) });

  // User: remove target-only extra, provision missing same accounts,
  // fix changed drift. Sub-rungs show partial alignment value.
  const u = user.counts;
  const removeExtraCredit = projectedCredit({
    identical: u.identical, changed: u.changed,
    sourceCount: user.sourceCount,
    restoredCount: user.restoredCount - u.extra });
  const addMissingCredit = projectedCredit({
    identical: u.identical + u.missing, changed: u.changed,
    sourceCount: user.sourceCount,
    restoredCount: user.restoredCount + u.missing });
  const alignCredit = projectedCredit({
    identical: u.identical + u.missing, changed: u.changed,
    sourceCount: user.sourceCount,
    restoredCount: user.restoredCount - u.extra + u.missing });
  rungs.push({ rung: 'user-remove-extra-only',
    action: 'Deactivate/remove target-only provisioned users (extra) ' +
      'that should not exist; app users of installed apps stay',
    deltaPoints: round1(pts('user', removeExtraCredit, user.credit)),
    projectedTotal: round1(base + pts('user', removeExtraCredit, user.credit)) });
  rungs.push({ rung: 'user-provision-missing-only',
    action: 'Provision missing source users as the SAME Atlassian ' +
      'accounts (same accountId; a new account is a different hash)',
    deltaPoints: round1(pts('user', addMissingCredit, user.credit)),
    projectedTotal: round1(base + pts('user', addMissingCredit, user.credit)) });
  rungs.push({ rung: 'user-aligned-changed-remain',
    action: 'Remove extra + provision missing; changed drift remains',
    deltaPoints: round1(pts('user', alignCredit, user.credit)),
    projectedTotal: round1(base + pts('user', alignCredit, user.credit)) });
  rungs.push({ rung: 'user-identical',
    action: 'User registry aligned exactly incl. changed drift fixed ' +
      '(app set identical both tenants, same environment)',
    deltaPoints: round1(pts('user', 1, user.credit)),
    projectedTotal: round1(base + pts('user', 1, user.credit)) });

  // Data: recreate missing (CHANGED half credit, created reset) and
  // remove extra; page remaps remain CHANGED. Ceiling arithmetic.
  const d = data.counts;
  const dataCeilingCredit = projectedCredit({
    identical: d.identical,
    changed: d.changed + d.missing,
    sourceCount: data.sourceCount,
    restoredCount: data.restoredCount - d.extra + d.missing });
  rungs.push({ rung: 'data-missing-recreated-extra-removed',
    action: 'Freeze source, recreate missing data items on target ' +
      '(CHANGED half credit: created/identity reset), remove extra; ' +
      'page-id remaps stay CHANGED',
    deltaPoints: round1(pts('data', dataCeilingCredit, data.credit)),
    projectedTotal: round1(base + pts('data', dataCeilingCredit, data.credit)) });

  const ceiling = round1(base
    + pts('permission', 1, perm.credit)
    + pts('user', 1, user.credit)
    + pts('data', dataCeilingCredit, data.credit));
  return { baseScore: base, verdict: diff.verdictTier || null,
    rungs, honestCeiling: ceiling,
    ceilingNote: 'Ceiling assumes permission + user IDENTICAL and data ' +
      'missing recreated as CHANGED with extra removed; page-id remaps ' +
      'stay CHANGED half credit, so 100/100 IDENTICAL cross-tenant ' +
      'remains unreachable today and verdict stays PARTIALLY PROVEN.' };
}

export function gapAnalysis(diff) {
  const needed = ['data', 'permission', 'user'].map(n => component(diff, n));
  if (needed.some(c => !c.counts || c.status === 'UNVERIFIED'))
    return { residuals: residualGaps(diff), ladder: null,
      note: 'Gap analysis unavailable: data/permission/user component ' +
        'UNVERIFIED in this diff; projections need verified counts.' };
  return { residuals: residualGaps(diff),
    ladder: projectionLadder(diff),
    note: 'Operator gap analysis only: ids/hashes as captured, no ' +
      'normalization, no criteria change. User hashes map to names via ' +
      'the operator-only user registry export in each installation.' };
}
