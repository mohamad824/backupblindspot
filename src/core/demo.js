// Judge Demo Mode. Every scenario is labelled DEMO-SCENARIO; signed evidence
// comes from an ephemeral demo connector key and is never a real vendor/IdP.
import { CRITICAL_SURFACES, scopeFingerprint } from './engine.js';
import { generateConnectorKeyPair, buildSignedEvidence, completenessFor } from './signed-evidence.js';
import { semanticDemoValidation, validateSemanticRestore } from './semantic-validator.js';
import { coreDependencyNodes, coreDependencyEdges, dependencyCompletenessFor } from './dependency-graph.js';

export const DEMO_ID = 'BB-DEMO-JUDGE';
export const DEMO_INVENTORY = { status: 'ok', projects: ['KAN', 'OPS'], spaces: ['FIN', 'ENG'],
  note: 'DEMO-SCENARIO inventory' };
export const DEMO_GRAPH = { status: 'ok', teams: ['Platform Team'], goals: ['Recoverable Atlassian (DEMO-1)'],
  note: 'DEMO-SCENARIO graph' };
// Candidate-dependency scan per scenario (labelled demo signals). The
// undeclared-candidate scenario is otherwise proven-by-drill: signed graph
// ready, drill validated \u2014 but Forge-visible traces (non-native macro,
// Okta link, automation webhook target) reveal dependencies nobody
// declared, so recovery must drop to PARTIAL, never RECOVERABLE.
export function demoCandidateScan(scenario = 'covered-not-proven') {
  if (scenario === 'undeclared-dependency-candidate')
    return { status: 'ok', scanned: { issues: 12, remoteLinkIssues: 12, propertySets: 14, pages: 8 },
      note: 'DEMO-SCENARIO candidate scan (labelled demo signals)',
      signals: [
        { kind: 'macro', name: 'asset-register-macro', source: 'confluence-page' },
        { kind: 'external-url', url: 'https://acme.okta.com/admin', source: 'confluence-page' },
        { kind: 'automation-web-request', url: 'https://hooks.example-vendor.io/restore-hook?token=demo-secret', source: 'automation-export' },
        { kind: 'external-url', url: 'https://acme.atlassian.net/wiki/spaces/FIN', source: 'jira-issue' },
        { kind: 'macro', name: 'toc', source: 'confluence-page' },
      ] };
  return { status: 'ok', scanned: { issues: 12, remoteLinkIssues: 12, propertySets: 14, pages: 8 },
    note: 'DEMO-SCENARIO candidate scan (labelled demo signals, no undeclared traces)',
    signals: [
      { kind: 'external-url', url: 'https://acme.atlassian.net/wiki/spaces/FIN', source: 'jira-issue' },
      { kind: 'macro', name: 'toc', source: 'confluence-page' },
    ] };
}

export function demoRecord(scenario = 'covered-not-proven', now = new Date()) {
  const checkedAt = now.toISOString();
  const { publicKey, privateKey } = generateConnectorKeyPair();
  const surfaces = CRITICAL_SURFACES.map(key => ({ key, label: key, critical: true }));
  const fingerprint = scopeFingerprint({ tenantId: 'demo-site', projects: DEMO_INVENTORY.projects,
    spaces: DEMO_INVENTORY.spaces, surfaces: CRITICAL_SURFACES });
  const items = CRITICAL_SURFACES.map(surface => ({ surface, status: 'covered' }));
  if (scenario === 'marketplace-uncovered')
    items.find(i => i.surface === 'marketplaceAppData').status = 'uncovered';
  if (scenario === 'partial-coverage') {
    items.find(i => i.surface === 'automation').status = 'partial';
    items.find(i => i.surface === 'assets').status = 'unverified';
  }
  const backup = { backupId: 'demo-backup-1', status: scenario === 'incomplete-backup' ? 'incomplete' : 'complete',
    createdAt: new Date(now - 3600e3).toISOString(),
    expiresAt: new Date(now.getTime() + (scenario === 'expired-backup' ? -3600e3 : 29 * 864e5)).toISOString() };
  const coverageEvidence = buildSignedEvidence({ connectorId: 'demo-connector', kind: 'coverage',
    source: 'demo-reference-connector (labelled demo, not a real backup vendor)', checkedAt,
    siteId: 'demo-site', recordId: DEMO_ID, items, backup,
    completeness: completenessFor(items, 'demo inventory', 'all critical surfaces', checkedAt, 'demo'),
    privateKey });
  if (scenario === 'forged-evidence') coverageEvidence.payload.items[0].status = 'covered-forged';
  if (scenario === 'metadata-only') delete coverageEvidence.signature;

  const drillAgeDays = scenario === 'stale-drill' ? 120 : 10;
  const drillAt = new Date(now - drillAgeDays * 864e5).toISOString();
  const drillItems = [{ restoreId: 'demo-restore-1', target: 'empty sandbox (demo)',
    completedAt: drillAt, measuredRtoHours: 3, measuredRpoHours: 12,
    scopeFingerprint: scenario === 'scope-drift' ? 'drifted-fingerprint' : fingerprint,
    countsAfter: { projects: DEMO_INVENTORY.projects.length, spaces: DEMO_INVENTORY.spaces.length, issues: 2, pages: 1, attachments: 1 },
    validation: { countsMatch: true, samplesMatch: true, attachmentsChecked: true,
      permissionsChecked: scenario !== 'unvalidated-restore',
      semantic: scenario === 'semantic-orphan'
        ? validateSemanticRestore({ projects: [{ key: 'KAN', permissionScheme: 'default', workflow: 'default' }],
            spaces: [{ key: 'FIN' }], issues: [{ key: 'KAN-1', projectKey: 'KAN', status: 'To Do' },
              { key: 'GONE-9', projectKey: 'GONE', status: 'To Do' }],
            pages: [{ id: '1', spaceKey: 'FIN' }], attachments: [{ id: 'a1', issueKey: 'KAN-1' }],
            permissionSchemes: [{ key: 'default' }], workflows: [{ key: 'default' }],
            statuses: [{ name: 'To Do' }] })
        : semanticDemoValidation() } }];
  const drillEvidence = ['proven-by-drill', 'scope-drift', 'stale-drill', 'unvalidated-restore', 'semantic-orphan',
    'restore-succeeds-dependency-missing', 'undeclared-dependency-candidate'].includes(scenario)
    ? buildSignedEvidence({ connectorId: 'demo-connector', kind: 'drill',
      source: 'demo-reference-connector (labelled demo, not a real restore)', checkedAt,
      siteId: 'demo-site', recordId: DEMO_ID, items: drillItems,
      completeness: completenessFor(drillItems, 'demo drill', 'restore drill', checkedAt, 'demo'),
      privateKey }) : null;

  const depNodes = coreDependencyNodes({ restoreTarget: scenario === 'dependency-blocked' ? 'blocked' : 'ready' });
  const depEdges = coreDependencyEdges();
  // The blindspot case an ordinary restore check cannot answer: the backup
  // is complete, every surface (incl. Marketplace app data) is covered, and
  // the signed drill restored + semantically validated the data inside
  // RTO/RPO with unchanged scope — yet the service does not come back,
  // because the Marketplace app itself (install + configuration), the
  // external IdP/SSO admin path, and the automation webhook/API
  // configuration were never restored. Only the signed dependency graph
  // sees it; verdict must be COVERED / BLOCKED, never RECOVERABLE.
  if (scenario === 'restore-succeeds-dependency-missing') {
    depNodes.push(
      { id: 'app-asset-register', type: 'marketplaceApp', status: 'blocked',
        label: 'Marketplace app install + configuration (data restored, app not reinstalled)' },
      { id: 'idp-sso', type: 'identity', status: 'blocked',
        label: 'External IdP/SSO admin recovery path (not restored)' },
      { id: 'automation-webhook-config', type: 'automation', status: 'unverified',
        label: 'Automation webhook/API configuration (restore unproven)' });
    depEdges.push(
      { from: 'appsAutomation', to: 'app-asset-register', relation: 'requires' },
      { from: 'identityAdmin', to: 'idp-sso', relation: 'requires' },
      { from: 'service', to: 'automation-webhook-config', relation: 'requires' });
  }
  const dependencyEvidence = buildSignedEvidence({ connectorId: 'demo-connector', kind: 'dependency',
    source: 'demo-reference-connector (labelled demo dependency graph, not auto-discovered)',
    checkedAt, siteId: 'demo-site', recordId: DEMO_ID, items: depNodes,
    extra: { edges: depEdges, scope: { projects: DEMO_INVENTORY.projects, spaces: DEMO_INVENTORY.spaces, surfaces: CRITICAL_SURFACES, declaredBy: 'demo CMDB (labelled)' } },
    completeness: dependencyCompletenessFor(depNodes, 'demo dependency graph inventory', 'core recovery dependencies + per-class inventory attestation (labelled demo)', checkedAt, 'demo'),
    privateKey });
  return { id: DEMO_ID, siteId: 'demo-site', surfaces, rpoHours: 24, rtoHours: 8,
    connectors: { 'demo-connector': { publicKey, kinds: ['coverage', 'drill', 'dependency'], trustLevel: 'demo', siteId: 'demo-site', status: 'approved' } },
    dependencies: { restoreTarget: scenario === 'dependency-blocked' ? 'blocked' : 'ready',
      identityAdmin: 'ready', appsAutomation: 'ready', runbookOwner: 'ready' },
    coverageEvidence, drillEvidence, dependencyEvidence, demo: true, environment: 'demo' };
}
export const DEMO_SCENARIOS = ['covered-not-proven', 'marketplace-uncovered', 'partial-coverage',
  'dependency-blocked', 'proven-by-drill', 'scope-drift', 'stale-drill', 'forged-evidence',
  'metadata-only', 'incomplete-backup', 'expired-backup', 'unvalidated-restore', 'semantic-orphan',
  'restore-succeeds-dependency-missing', 'undeclared-dependency-candidate'];
