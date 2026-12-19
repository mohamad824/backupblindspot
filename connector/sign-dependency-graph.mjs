// Sign a recovery dependency graph as BackupBlindspot dependency evidence.
// Run by the org admin / CMDB / IdP owner who actually knows the graph:
// Forge cannot auto-discover external databases, IdPs, APIs or installed
// Marketplace apps, and BackupBlindspot never claims it can.
//
// Input JSON: { "nodes": [...], "edges": [...], "scope": { "projects": [...], "spaces": [...] } }
// Scope declaration is required: the engine reconciles it against live
// Jira/Confluence inventory; undeclared scope fails closed.
// Core nodes required: backup, restoreTarget, identityAdmin, appsAutomation,
// runbookOwner, service (see src/core/dependency-graph.js).
//
// Usage: BB_PRIVATE_KEY="$(cat connector-key.pem)" \
//   node connector/sign-dependency-graph.mjs --graph graph.json \
//   --site-id <tenantCloudId> --record-id BB-LIVE-CHECK \
//   --connector-id cmdb-connector --source "CMDB export 2026-12-19"
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { buildSignedEvidence, completenessFor } from '../src/core/signed-evidence.js';
import { validateDependencyGraph } from '../src/core/dependency-graph.js';

const arg = (name, fallback) => { const i = process.argv.indexOf(`--${name}`);
  return i >= 0 ? process.argv[i + 1] : fallback; };
if (process.argv[1] && resolve(process.argv[1]) === resolve(new URL(import.meta.url).pathname)) {
  const graphFile = arg('graph'); const siteId = arg('site-id');
  if (!graphFile || !siteId || !process.env.BB_PRIVATE_KEY)
    throw new Error('--graph, --site-id and BB_PRIVATE_KEY are required');
  const { nodes, edges, scope } = JSON.parse(readFileSync(graphFile, 'utf8'));
  if (!scope || !Array.isArray(scope.projects) || !Array.isArray(scope.spaces))
    throw new Error('graph scope declaration required: {scope:{projects:[...],spaces:[...]}} reconciled against live inventory');
  const checked = validateDependencyGraph(nodes, edges);
  if (!checked.ok) throw new Error(`invalid dependency graph: ${checked.reason}`);
  const checkedAt = new Date().toISOString();
  console.log(JSON.stringify(buildSignedEvidence({
    connectorId: arg('connector-id', 'dependency-connector'), kind: 'dependency',
    source: arg('source', 'admin/CMDB dependency graph export (signed, not auto-discovered)'),
    checkedAt, siteId, recordId: arg('record-id', 'BB-LIVE-CHECK'), items: nodes,
    extra: { edges, scope },
    completeness: completenessFor(nodes, 'dependency graph inventory',
      'core recovery dependencies + declared external dependencies', checkedAt,
      arg('attestor', 'graph operator')),
    privateKey: process.env.BB_PRIVATE_KEY }), null, 2));
}
