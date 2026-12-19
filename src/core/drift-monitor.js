// Evidence Drift Monitor (logic + alert). A safe verdict does not stay safe
// forever: evidence expires, drills go stale, scope drifts, connectors lose
// access. This module detects verdict transitions between the previous
// receipt and a fresh check, forecasts evidence expiry, and produces a
// deduplicated alert decision. Scheduling: the Forge scheduledTrigger
// module IS deployed (daily, production v3.4.0 minor — no new scopes);
// the same transition logic also runs on demand (UI/Rovo). First scheduled
// execution is not claimed until observed.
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

// Alert events, separated by kind with severity. Alerting is NOT limited
// to verdict-rank downgrades: scope drift, expired evidence, evidence
// expiring within 7d, and new critical failures each alert on their own,
// even when the verdict ranking did not move.
export const DRIFT_EVENT_SEVERITY = {
  'verdict-downgrade': 'critical', 'evidence-expired': 'critical',
  'new-critical-failure': 'high', 'scope-drift': 'high',
  'evidence-expiring': 'warning',
};
const SEVERITY_RANK = { critical: 3, high: 2, warning: 1 };
export function driftAlertEvents({ downgraded, from, to, newFailures, scopeDrifted, scopeFrom, scopeTo, expired, expiringSoon }) {
  const events = [];
  const add = (kind, detail, identity) => events.push(
    { kind, severity: DRIFT_EVENT_SEVERITY[kind], detail, identity });
  if (downgraded) add('verdict-downgrade', `verdict downgraded ${from} -> ${to}`,
    { from, to });
  if (expired?.length) add('evidence-expired',
    `expired: ${expired.map(f => f.label).join(', ')}`,
    { kinds: expired.map(f => f.kind).sort() });
  if (newFailures?.length) add('new-critical-failure',
    `new failing rules: ${newFailures.join(', ')}`,
    { rules: [...newFailures].sort() });
  if (scopeDrifted) add('scope-drift', `scope fingerprint changed ${scopeFrom} -> ${scopeTo}`, { from: scopeFrom, to: scopeTo });
  if (expiringSoon?.length) add('evidence-expiring',
    `expiring within 7d: ${expiringSoon.map(f => `${f.label} (${f.daysLeft}d)`).join(', ')}`,
    { kinds: expiringSoon.map(f => f.kind).sort() });
  return events;
}

// prev: previous receipt {coverage,recovery,failedRules,fingerprint} or null
// result: fresh evaluate() result. Improvements are reported, not alerted;
// every other event kind above alerts with its own severity + dedupe key.
export function detectDrift(prev, result, record, now) {
  const forecast = evidenceExpiryForecast(record, now);
  const expiringSoon = forecast.filter(f => !f.expired && f.daysLeft <= 7);
  const expired = forecast.filter(f => f.expired);
  const to = `${result.coverage} / ${result.recovery}`;
  if (!prev) {
    // Baseline: expired evidence still alerts (it is a present fact, not a
    // transition); expiring-soon is forecast-only until a baseline exists.
    const events = driftAlertEvents({ downgraded: false, from: null, to,
      newFailures: [], scopeDrifted: false, expired, expiringSoon: [] });
    return { transition: 'baseline', downgraded: false, alert: events.length > 0,
      alertEvents: events, severity: maxSeverity(events),
      from: null, to, forecast, expiringSoon, expired,
      reasons: ['no previous receipt: baseline established', ...events.map(e => e.detail)] };
  }
  const from = `${prev.coverage} / ${prev.recovery}`;
  const delta = verdictRank(result.coverage, result.recovery) - verdictRank(prev.coverage, prev.recovery);
  const newFailures = (result.failedRules || []).filter(r => !(prev.failedRules || []).includes(r));
  const scopeDrifted = !!(prev.fingerprint && result.fingerprint && prev.fingerprint !== result.fingerprint);
  const downgraded = delta < 0;
  const events = driftAlertEvents({ downgraded, from, to, newFailures,
    scopeDrifted, scopeFrom: prev.fingerprint, scopeTo: result.fingerprint, expired, expiringSoon });
  return { transition: downgraded ? 'downgrade' : delta > 0 ? 'improvement' : 'unchanged',
    downgraded, alert: events.length > 0, alertEvents: events,
    severity: maxSeverity(events), from, to, newFailures, scopeDrifted,
    forecast, expiringSoon, expired, reasons: events.map(e => e.detail) };
}
const maxSeverity = events => events.length
  ? events.reduce((m, e) => SEVERITY_RANK[e.severity] > SEVERITY_RANK[m] ? e.severity : m, 'warning')
  : null;

// Dedupe per event kind: same record + same event kind + same event
// identity alerts once, however often the monitor runs. A different kind
// (or a different identity within the kind) alerts again — an expiring
// warning never suppresses a later expiry critical, and vice versa.
export const alertEventDedupeKey = (recordId, event) => 'drift-alert:' + createHash('sha256')
  .update(canonical({ recordId, kind: event.kind, identity: event.identity || {} }))
  .digest('hex').slice(0, 32);
export const alertDedupeKeys = (recordId, drift) =>
  (drift.alertEvents || []).map(e => ({ kind: e.kind, severity: e.severity,
    key: alertEventDedupeKey(recordId, e) }));
// Back-compat single key over the whole event set (older callers/tests).
export const alertDedupeKey = (recordId, drift) => 'drift-alert:' + createHash('sha256')
  .update(canonical({ recordId, from: drift.from, to: drift.to,
    events: (drift.alertEvents || []).map(e => [e.kind, e.identity]),
    newFailures: [...(drift.newFailures || [])].sort() })).digest('hex').slice(0, 32);
