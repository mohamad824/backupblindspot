// Privacy-preserving sustained-use metrics: aggregate counts only.
// No account ids, issue keys, tenant ids, or evidence payloads are stored.
const KINDS = ['DEMO-SCENARIO', 'SIGNED-DEMO', 'LIVE-PRODUCTION', 'SCHEDULED-PRODUCTION'];
export function emptyUsageDay(date) {
  return { date, total: 0, production: 0, demo: 0, byKind: {}, byVerdict: {}, firstAt: null, lastAt: null };
}
export function recordUsage(day, { at, provenanceKind, coverage, recovery }) {
  const out = { ...emptyUsageDay(day?.date || String(at).slice(0, 10)), ...(day || {}) };
  out.byKind = { ...(day?.byKind || {}) }; out.byVerdict = { ...(day?.byVerdict || {}) };
  const kind = KINDS.includes(provenanceKind) ? provenanceKind : 'LIVE-PRODUCTION';
  out.total++; out.byKind[kind] = (out.byKind[kind] || 0) + 1;
  if (kind.includes('PRODUCTION')) out.production++; else out.demo++;
  const verdict = `${coverage}/${recovery}`;
  out.byVerdict[verdict] = (out.byVerdict[verdict] || 0) + 1;
  out.firstAt = !out.firstAt || at < out.firstAt ? at : out.firstAt;
  out.lastAt = !out.lastAt || at > out.lastAt ? at : out.lastAt;
  return out;
}
export function summarizeUsage(days = []) {
  const rows = [...days].filter(Boolean).sort((a, b) => a.date.localeCompare(b.date));
  const sum = k => rows.reduce((n, d) => n + (d[k] || 0), 0);
  const productionDays = rows.filter(d => d.production > 0);
  return { daysObserved: rows.length, productionDays: productionDays.length,
    totalChecks: sum('total'), productionChecks: sum('production'), demoChecks: sum('demo'),
    firstProductionAt: productionDays[0]?.firstAt || null,
    lastProductionAt: productionDays.at(-1)?.lastAt || null,
    byKind: Object.fromEntries(KINDS.map(k => [k, rows.reduce((n, d) => n + (d.byKind?.[k] || 0), 0)])),
    sustainedUseProven: productionDays.length >= 7,
    note: productionDays.length >= 7
      ? 'At least 7 distinct production-check days observed in app telemetry.'
      : 'Sustained operational use is NOT proven yet: fewer than 7 distinct production-check days in app telemetry. Demo checks never count.' };
}
