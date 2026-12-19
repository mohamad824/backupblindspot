// The blindspot case an ordinary restore check cannot answer
// (DEMO-SCENARIO, signed demo evidence — NOT a vendor/Atlassian restore):
// backup complete + every surface covered + signed drill restored and
// semantically validated the data inside RTO/RPO with unchanged scope,
// yet the Marketplace app install/configuration, the external IdP/SSO
// admin path, and the automation webhook/API configuration never came
// back. Ordinary checks all pass; only the signed dependency graph sees
// it, and the verdict must be COVERED / BLOCKED, never RECOVERABLE.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { evaluate, buildReceipt, verifyReceipt } from '../src/core/engine.js';
import { demoRecord, DEMO_INVENTORY, DEMO_GRAPH } from '../src/core/demo.js';
import { validateDependencyGraph, coreDependencyNodes, coreDependencyEdges }
  from '../src/core/dependency-graph.js';

const SCENARIO = 'restore-succeeds-dependency-missing';
const ctxFor = (now, scenario = SCENARIO) => ({ checkedAt: now.toISOString(),
  inventory: DEMO_INVENTORY, graph: DEMO_GRAPH, source: 'demo-scenario', scenario });

test('blindspot case: restore succeeds, app/SSO/config missing -> COVERED / BLOCKED', () => {
  const now = new Date();
  const record = demoRecord(SCENARIO, now);
  // Self-declared dependencies claim everything is ready; they must not
  // override the signed graph.
  record.dependencies = { restoreTarget: 'ready', identityAdmin: 'ready',
    appsAutomation: 'ready', runbookOwner: 'ready' };
  const r = evaluate(record, ctxFor(now));
  // Everything an ordinary backup/restore check looks at passes:
  const byId = Object.fromEntries(r.rules.map(x => [x.id, x.pass]));
  for (const id of ['coverage_evidence_signed', 'all_critical_covered',
    'marketplace_app_data_covered', 'backup_complete_and_unexpired',
    'drill_evidence_signed', 'drill_fresh', 'drill_contents_validated',
    'drill_rto_rpo_met', 'scope_unchanged_since_drill',
    'dependency_scope_reconciled', 'evidence_reconciled'])
    assert.equal(byId[id], true, `${id} must pass in this case`);
  assert.equal(r.coverage, 'COVERED');
  assert.deepEqual(r.answers.leftBehind, []); // coverage left nothing behind
  assert.equal(r.answers.restoreTested.length, 1); // restore really was tested
  assert.equal(r.reconciliation.status, 'reconciled');
  // ...and recovery is still BLOCKED, with the missing pieces named.
  assert.equal(r.recovery, 'BLOCKED');
  assert.equal(r.overall, 'COVERED / BLOCKED');
  assert.equal(r.passed, 19); assert.equal(r.total, 23);
  assert.deepEqual(r.failedRules, ['dependency_graph_ready',
    'dependency_restore_target', 'dependency_identity_admin',
    'dependency_apps_automation']);
  for (const blocker of ['app-asset-register', 'idp-sso', 'identityAdmin',
    'appsAutomation', 'service'])
    assert.ok(r.dependencyGraph.blockers.includes(blocker), blocker);
  assert.deepEqual(r.dependencyGraph.unverified, ['automation-webhook-config']);
  assert.ok(r.answers.missingDependencies.includes('identityAdmin:blocked'));
  assert.ok(r.answers.missingDependencies.includes('appsAutomation:blocked'));
  // restoreTarget is blocked only transitively (target requires the
  // identity/admin path, which requires the missing IdP) — propagation,
  // not a missing target.
  const target = r.dependencyGraph.nodes.find(n => n.id === 'restoreTarget');
  assert.equal(target.status, 'ready');
  assert.equal(target.effectiveStatus, 'blocked');
  assert.deepEqual(target.blockedBy, ['identityAdmin']);
  // Evidence is honestly labelled demo trust, never production/vendor.
  assert.ok(r.audits.length === 3 && r.audits.every(a => a.trustLevel === 'demo'));
});

test('control: same backup + drill with dependencies ready -> RECOVERABLE 23/23', () => {
  const now = new Date();
  const r = evaluate(demoRecord('proven-by-drill', now), ctxFor(now, 'proven-by-drill'));
  assert.equal(r.coverage, 'COVERED');
  assert.equal(r.recovery, 'RECOVERABLE');
  assert.equal(r.passed, 23); assert.equal(r.total, 23);
  assert.deepEqual(r.failedRules, []);
});

test('adversarial: flipping blocked nodes to ready without re-signing is rejected', () => {
  const now = new Date();
  const record = demoRecord(SCENARIO, now);
  for (const node of record.dependencyEvidence.payload.items)
    if (node.status !== 'ready') node.status = 'ready'; // forgery, no re-sign
  const r = evaluate(record, ctxFor(now));
  assert.equal(r.coverage, 'COVERED'); // coverage evidence untouched
  assert.notEqual(r.recovery, 'RECOVERABLE');
  assert.ok(r.failedRules.includes('dependency_evidence_signed'));
});

test('adversarial: hiding a blocked app by omitting its edge still downgrades the graph', () => {
  const nodes = [...coreDependencyNodes(),
    { id: 'app-asset-register', type: 'marketplaceApp', status: 'blocked',
      label: 'Marketplace app install + configuration' }];
  const hidden = validateDependencyGraph(nodes, coreDependencyEdges()); // no edge to the app
  assert.equal(hidden.ok, true);
  assert.equal(hidden.serviceStatus, 'blocked');
  assert.ok(hidden.blockers.includes('app-asset-register'));
  const unverifiedOnly = validateDependencyGraph(
    nodes.map(n => n.id === 'app-asset-register' ? { ...n, status: 'unverified' } : n),
    coreDependencyEdges());
  assert.equal(unverifiedOnly.serviceStatus, 'unverified');
});

test('blindspot verdict is receipt-verifiable and tamper-evident, labelled demo', () => {
  const now = new Date();
  const record = demoRecord(SCENARIO, now);
  const ctx = ctxFor(now);
  const receipt = buildReceipt(record, ctx, evaluate(record, ctx), null);
  assert.equal(receipt.scenario, SCENARIO);
  assert.equal(receipt.source, 'demo-scenario');
  assert.equal(receipt.coverage, 'COVERED');
  assert.equal(receipt.recovery, 'BLOCKED');
  assert.equal(verifyReceipt(receipt), true);
  assert.equal(verifyReceipt({ ...receipt, recovery: 'RECOVERABLE' }), false);
});
