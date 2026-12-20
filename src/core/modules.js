// The 13 BackupBlindspot modules, computed from the same deterministic
// check — real derivations over inventory/evidence, not static text.
import { CRITICAL_SURFACES, POLICY_VERSION, parseTimestamp } from './engine.js';

export function buildModules(record, ctx, result) {
  // Modules render only VERIFIED evidence. Unverified/forged evidence must
  // display as unverified with no mechanism — never as covered surfaces.
  const covVerified = (result.audits || []).some(a => a.digestVerified && a.signatureVerified) &&
    result.rules?.find(r => r.id === 'coverage_evidence_signed')?.pass;
  const drillVerified = result.rules?.find(r => r.id === 'drill_evidence_signed')?.pass;
  const covItems = covVerified ? (record?.coverageEvidence?.payload?.items || []) : [];
  const byKey = Object.fromEntries(covItems.map(i => [i.surface, i]));
  const backup = covVerified ? (record?.coverageEvidence?.payload?.backup || null) : null;
  const drill = drillVerified ? (record?.drillEvidence?.payload?.items?.[0] || null) : null;
  const dep = record?.dependencies || {};
  const signedNodes = result.dependencyGraph?.nodes || [];
  const runbookNode = signedNodes.find(n => n.type === 'runbook' || n.id === 'runbookOwner');
  const ownerLabel = runbookNode?.effectiveStatus === 'ready' ? 'runbook owner (signed dependency graph)' : 'UNASSIGNED — assign owner first';
  const parsedNow = parseTimestamp(ctx.checkedAt); const now = Number.isFinite(parsedNow) ? parsedNow : 0;
  const matrix = CRITICAL_SURFACES.map(surface => ({ surface,
    status: byKey[surface]?.status || 'unverified',
    mechanism: byKey[surface]?.mechanism || null,
    evidence: byKey[surface] ? 'verified signed connector evidence'
      : covVerified ? 'none' : 'unverified evidence rejected — not shown as coverage' }));
  const gaps = matrix.filter(m => m.status !== 'covered');
  const remediation = gaps.map((g, i) => ({ priority: i + 1, surface: g.surface,
    action: g.surface === 'marketplaceAppData'
      ? 'Enable vendor backup/export for Marketplace app data and sign coverage evidence'
      : `Close ${g.status} coverage for ${g.surface} and re-sign evidence`,
    owner: ownerLabel }));
  for (const c of (result.candidateDependencies || []).slice(0, 10))
    remediation.push({ priority: remediation.length + 1, surface: c.id,
      action: `Declare inferred candidate dependency ${c.label} (${c.type}, ${c.confidence} confidence) in signed dependency evidence with its restore status, or adjudicate it as a non-dependency`,
      owner: ownerLabel });
  if (result.recovery !== 'RECOVERABLE') remediation.push({ priority: remediation.length + 1,
    surface: 'restore-drill', action: 'Run restore drill to empty sandbox, validate contents, sign drill evidence',
    owner: ownerLabel });
  const riskScore = Math.min(100, gaps.length * 12 +
    (result.recovery === 'BLOCKED' ? 30 : result.recovery === 'RECOVERABLE' ? 0 : 15) +
    (result.coverage === 'UNVERIFIED' ? 20 : 0));
  return {
    inventory: { projects: ctx.inventory?.projects || [], spaces: ctx.inventory?.spaces || [],
      status: ctx.inventory?.status || 'missing', fingerprint: result.fingerprint },
    coverageMatrix: matrix,
    marketplaceScanner: { surface: 'marketplaceAppData',
      status: byKey.marketplaceAppData?.status || 'unverified',
      note: 'Atlassian Backup and Restore does not support Marketplace app data; Forge cannot list installed apps, so vendor signed evidence is required. Non-native macros and app property namespaces in visible content are inferred as undeclared candidate dependencies.' },
    automationConfigGap: matrix.filter(m => ['automation', 'configuration', 'assets'].includes(m.surface)),
    dependencyGraph: result.dependencyGraph ? {
      signed: true, source: 'signed connector evidence (admin-enrolled trust; not auto-discovered)',
      nodes: result.dependencyGraph.nodes.map(n => ({ id: n.id, type: n.type, label: n.label,
        state: n.effectiveStatus, declaredStatus: n.status, blockedBy: n.blockedBy })),
      edges: result.dependencyGraph.edges.map(e => [e.from, e.to]),
      recoveryOrder: result.dependencyGraph.recoveryOrder,
      blockers: result.dependencyGraph.blockers, unverified: result.dependencyGraph.unverified,
      candidates: result.candidateDependencies || [], candidateScan: result.candidateScan || null,
      states: dep } : {
      signed: false, source: 'no valid signed dependency graph — self-declared dependencies are not proof',
      nodes: [
        { id: 'backup', label: 'Signed backup', state: result.coverage },
        { id: 'restoreTarget', label: 'Empty restore target', state: 'unverified' },
        { id: 'identityAdmin', label: 'Identity/admin path', state: 'unverified' },
        { id: 'appsAutomation', label: 'Apps + automation', state: 'unverified' },
        { id: 'runbookOwner', label: 'Runbook + owner', state: 'unverified' },
        { id: 'service', label: 'Recovered service', state: result.recovery },
      ],
      edges: [['service', 'backup'], ['service', 'restoreTarget'], ['service', 'identityAdmin'],
        ['service', 'appsAutomation'], ['service', 'runbookOwner']],
      recoveryOrder: [], blockers: [], unverified: ['restoreTarget', 'identityAdmin', 'appsAutomation', 'runbookOwner'],
      candidates: result.candidateDependencies || [], candidateScan: result.candidateScan || null,
      states: dep },
    recoveryFeasibility: { verdict: result.recovery, proofLevel: result.proofLevel,
      blockers: result.failedRules.filter(r => r.startsWith('dependency') || r.startsWith('drill') || r.startsWith('scope')) },
    drillVerification: drill ? { restoreId: drill.restoreId, completedAt: drill.completedAt,
      ageDays: Number.isFinite(parseTimestamp(drill.completedAt)) ? Math.floor((now - parseTimestamp(drill.completedAt)) / 864e5) : null,
      measuredRtoHours: drill.measuredRtoHours, measuredRpoHours: drill.measuredRpoHours,
      validation: drill.validation,
      semanticRecoveryDiff: drill.validation?.semanticRecoveryDiff || null }
      : { status: 'no signed drill evidence', semanticRecoveryDiff: null },
    retentionExpiry: backup ? { backupId: backup.backupId, status: backup.status,
      createdAt: backup.createdAt, expiresAt: backup.expiresAt,
      daysLeft: Number.isFinite(parseTimestamp(backup.expiresAt)) ? Math.floor((parseTimestamp(backup.expiresAt) - now) / 864e5) : null }
      : { status: 'no signed backup metadata' },
    businessImpact: { riskScore, blindspotCount: result.blindspots.length,
      statement: riskScore >= 50 ? 'High data-loss risk before incident'
        : riskScore >= 20 ? 'Material blindspots remain' : 'Low residual risk, proof current' },
    evidenceReconciliation: result.reconciliation ? {
      status: result.reconciliation.status,
      checks: result.reconciliation.checks,
      discrepancies: result.reconciliation.discrepancies,
      unverified: result.reconciliation.unverified.map(u => u.id),
      dependencyScope: result.reconciliation.dependencyScope?.reason || null,
      note: 'Live inventory vs signed coverage/dependency evidence vs drill result must agree; discrepancies are named, missing sources stay unverified.' }
      : { status: 'unverified', checks: [], discrepancies: [], unverified: [] },
    auditReceipt: { policyVersion: POLICY_VERSION, audits: result.audits,
      note: 'Hash-chained receipt proves integrity/order, not source truth.' },
    remediationPlanner: remediation,
    executiveDashboard: { coverage: result.coverage, recovery: result.recovery,
      overall: result.overall, proofLevel: result.proofLevel, riskScore,
      passed: result.passed, total: result.total, answers: result.answers,
      tenantId: result.tenantId || null, fingerprint: result.fingerprint,
      matrixCounts: Object.fromEntries(['covered', 'partial', 'uncovered', 'unverified']
        .map(st => [st, matrix.filter(m => m.status === st).length])) },
  };
}
export const MODULE_NAMES = ['inventory', 'coverageMatrix', 'marketplaceScanner',
  'automationConfigGap', 'dependencyGraph', 'recoveryFeasibility', 'drillVerification',
  'retentionExpiry', 'businessImpact', 'evidenceReconciliation', 'auditReceipt', 'remediationPlanner', 'executiveDashboard'];
