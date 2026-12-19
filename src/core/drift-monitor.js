// Evidence Drift Monitor (logic + alert). A safe verdict does not stay safe
// forever: evidence expires, drills go stale, scope drifts, connectors lose
// access. This module detects verdict transitions between the previous
// receipt and a fresh check, forecasts evidence expiry, and produces a
// deduplicated alert decision. Scheduling note: the Forge scheduledTrigger
// module is deliberately NOT added before submission (manifest module
// changes risk a major version + installation-link invalidation); the
// monitor runs on demand (UI/Rovo) with identical transition logic, and the
// trigger can be wired post-submission without changing this module.
import { createHash } from 'node:crypto';
import { canonical, parseTimestamp, DRILL_FRESH_MS } from './engine.js';

const COVERAGE_RANK = { COVERED: 3, PARTIAL: 2, UNCOVERED: 1, UNVERIFIED: 0 };
const RECOVERY_RANK = { RECOVERABLE: 4, PARTIAL: 3, 'STALE-DRILL': 2, BLOCKED: 1, UNVERIFIED: 0 };
export const verdictRank = (coverage, recovery) =>
  (COVERAGE_RANK[coverage] ?? 0) * 10 + (RECOVERY_RANK[recovery] ?? 0);

export function evidenceExpiryForecast(record, now) {
  const out = [];
  const push = (kind, at, label) => {
    const t = parseTimestamp(at);
    if (Number.isFinite(t)) out.push({ kind, label, expiresAt: at,
      daysLeft: Math.floor((t - now) / 864e5), expired: t <= now });
  };
  push('coverage-evidence', record?.coverageEvidence?.expiresAt, 'signed coverage evidence');
  push('drill-evidence', record?.drillEvidence?.expiresAt, 'signed drill evidence');
  push('dependency-evidence', record?.dependencyEvidence?.expiresAt, 'signed dependency graph evidence');
  push('backup', record?.coverageEvidence?.payload?.backup?.expiresAt, 'latest backup');
  const drillAt = parseTimestamp(record?.drillEvidence?.payload?.items?.[0]?.completedAt);
  if (Number.isFinite(drillAt))
    push('drill-freshness', new Date(drillAt + DRILL_FRESH_MS).toISOString(), 'restore drill freshness (90d)');
  return out.sort((a, b) => a.daysLeft - b.daysLeft);
}

// prev: previous receipt {coverage,recovery,failedRules,fingerprint} or null
// result: fresh evaluate() result. Alert only on downgrade (or first
// non-proven state after a proven one); improvements are reported, not alerted.
export function detectDrift(prev, result, record, now) {
  const forecast = evidenceExpiryForecast(record, now);
  const expiringSoon = forecast.filter(f => !f.expired && f.daysLeft <= 7);
  const expired = forecast.filter(f => f.expired);
  if (!prev) return { transition: 'baseline', downgraded: false, alert: false,
    from: null, to: `${result.coverage} / ${result.recovery}`, forecast, expiringSoon, expired,
    reasons: ['no previous receipt: baseline established'] };
  const from = `${prev.coverage} / ${prev.recovery}`;
  const to = `${result.coverage} / ${result.recovery}`;
  const delta = verdictRank(result.coverage, result.recovery) - verdictRank(prev.coverage, prev.recovery);
  const newFailures = (result.failedRules || []).filter(r => !(prev.failedRules || []).includes(r));
  const scopeDrifted = !!(prev.fingerprint && result.fingerprint && prev.fingerprint !== result.fingerprint);
  const reasons = [];
  if (delta < 0) reasons.push(`verdict downgraded ${from} -> ${to}`);
  if (newFailures.length) reasons.push(`new failing rules: ${newFailures.join(', ')}`);
  if (scopeDrifted) reasons.push('scope fingerprint changed since previous check');
  if (expired.length) reasons.push(`expired: ${expired.map(f => f.label).join(', ')}`);
  if (expiringSoon.length) reasons.push(`expiring within 7d: ${expiringSoon.map(f => `${f.label} (${f.daysLeft}d)`).join(', ')}`);
  const downgraded = delta < 0;
  return { transition: downgraded ? 'downgrade' : delta > 0 ? 'improvement' : 'unchanged',
    downgraded, alert: downgraded, from, to, newFailures, scopeDrifted,
    forecast, expiringSoon, expired, reasons };
}

// Dedupe key: same record + same transition + same new failures alerts once,
// however often the monitor runs. A different downgrade alerts again.
export const alertDedupeKey = (recordId, drift) => 'drift-alert:' + createHash('sha256')
  .update(canonical({ recordId, from: drift.from, to: drift.to,
    newFailures: [...(drift.newFailures || [])].sort() })).digest('hex').slice(0, 32);
