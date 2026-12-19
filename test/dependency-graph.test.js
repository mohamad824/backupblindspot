import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateDependencyGraph, coreDependencyNodes, coreDependencyEdges,
  validateDependencyInventory, dependencyCompletenessFor,
  REQUIRED_DEPENDENCY_INVENTORY_CLASSES } from '../src/core/dependency-graph.js';
import { generateConnectorKeyPair, buildSignedEvidence, completenessFor }
  from '../src/core/signed-evidence.js';
import { verifyEvidenceIndependent } from '../connector/verify-evidence.mjs';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { evaluate } from '../src/core/engine.js';
import { demoRecord, DEMO_INVENTORY, DEMO_GRAPH } from '../src/core/demo.js';
const ctx = () => ({ checkedAt: new Date().toISOString(), inventory: DEMO_INVENTORY,
  graph: DEMO_GRAPH, tenantId: 'demo-site' });

test('dependency graph: typed nodes, recovery order dependencies first', () => {
  const g = validateDependencyGraph(coreDependencyNodes(), coreDependencyEdges());
  assert.ok(g.ok); assert.equal(g.serviceStatus, 'ready');
  assert.ok(g.recoveryOrder.indexOf('identityAdmin') < g.recoveryOrder.indexOf('restoreTarget'));
  assert.ok(g.recoveryOrder.indexOf('restoreTarget') < g.recoveryOrder.indexOf('service'));
  assert.equal(g.recoveryOrder[g.recoveryOrder.length - 1], 'service');
});
test('dependency graph adversarial: blocked/unverified propagate transitively', () => {
  const nodes = [...coreDependencyNodes(),
    { id: 'idp', type: 'identity', label: 'External IdP', status: 'blocked' },
    { id: 'db', type: 'database', label: 'App database', status: 'unverified' }];
  const edges = [...coreDependencyEdges(),
    { from: 'identityAdmin', to: 'idp' }, { from: 'appsAutomation', to: 'db' }];
  const g = validateDependencyGraph(nodes, edges);
  assert.ok(g.ok); assert.equal(g.effective.identityAdmin, 'blocked');
  assert.equal(g.effective.restoreTarget, 'blocked'); // via identityAdmin
  assert.equal(g.effective.appsAutomation, 'unverified');
  assert.equal(g.serviceStatus, 'blocked');
  assert.ok(g.blockers.includes('service'));
});
test('dependency graph adversarial: cycle, duplicate, unknown, orphan core rejected', () => {
  const cyc = validateDependencyGraph(coreDependencyNodes(),
    [...coreDependencyEdges(), { from: 'identityAdmin', to: 'service' }]);
  assert.ok(!cyc.ok && /cycle/.test(cyc.reason));
  const dup = validateDependencyGraph([...coreDependencyNodes(), coreDependencyNodes()[0]],
    coreDependencyEdges());
  assert.ok(!dup.ok && /duplicate/.test(dup.reason));
  const unknown = validateDependencyGraph(
    coreDependencyNodes().map(n => n.id === 'backup' ? { ...n, type: 'magic' } : n),
    coreDependencyEdges());
  assert.ok(!unknown.ok && /unknown dependency node type/.test(unknown.reason));
  const orphan = validateDependencyGraph(coreDependencyNodes(),
    coreDependencyEdges().filter(e => e.to !== 'runbookOwner'));
  assert.ok(!orphan.ok && /not required by service/.test(orphan.reason));
  const badStatus = validateDependencyGraph(
    coreDependencyNodes().map(n => n.id === 'backup' ? { ...n, status: 'yes' } : n),
    coreDependencyEdges());
  assert.ok(!badStatus.ok && /unknown dependency status/.test(badStatus.reason));
});
test('engine: signed dependency graph gates RECOVERABLE; tamper fails closed', () => {
  const ok = evaluate(demoRecord('proven-by-drill'), ctx());
  assert.equal(ok.recovery, 'RECOVERABLE');
  assert.ok(ok.rules.find(r => r.id === 'dependency_evidence_signed').pass);
  assert.ok(ok.dependencyGraph.recoveryOrder.length >= 6);
  const tampered = demoRecord('proven-by-drill');
  tampered.dependencyEvidence.payload.items[0].status = 'blocked';
  assert.notEqual(evaluate(tampered, ctx()).recovery, 'RECOVERABLE');
  const blocked = evaluate(demoRecord('dependency-blocked'), ctx());
  assert.equal(blocked.recovery, 'BLOCKED');
  // Controls unchanged by the inventory gate: proven-by-drill RECOVERABLE
  // 23/23, restore-succeeds-dependency-missing COVERED/BLOCKED 19/23.
  assert.equal(ok.passed, 23); assert.equal(ok.total, 23);
  const blind = evaluate(demoRecord('restore-succeeds-dependency-missing'), ctx());
  assert.equal(blind.overall, 'COVERED / BLOCKED');
  assert.equal(blind.passed, 19); assert.equal(blind.total, 23);

  // Per-class inventory attestation: re-sign dependency evidence under a
  // fresh demo connector so only the completeness shape varies.
  const { publicKey, privateKey } = generateConnectorKeyPair();
  const nodes = coreDependencyNodes(); const edges = coreDependencyEdges();
  const checkedAt = new Date().toISOString();
  const withCompleteness = completeness => {
    const record = demoRecord('proven-by-drill');
    record.connectors['dep-connector'] = { publicKey, trustLevel: 'demo',
      kinds: ['dependency'], siteId: 'demo-site', status: 'approved' };
    record.dependencyEvidence = buildSignedEvidence({ connectorId: 'dep-connector',
      kind: 'dependency', source: 'test CMDB', checkedAt, siteId: 'demo-site',
      recordId: record.id, items: nodes, privateKey,
      extra: { edges, scope: { projects: ['KAN', 'OPS'], spaces: ['FIN', 'ENG'] } },
      completeness });
    return record;
  };
  const depRule = r => r.rules.find(x => x.id === 'dependency_evidence_signed');
  const good = dependencyCompletenessFor(nodes, 'cmdb inventory',
    'core + per-class inventory', checkedAt, 'cmdb',
    { marketplaceApp: 'Marketplace app inventory export: none installed',
      database: 'CMDB database inventory: none declared',
      api: 'API gateway inventory: none declared',
      application: 'application inventory: none declared' });
  // (d) zero-count classes with stated methods are accepted.
  assert.deepEqual(REQUIRED_DEPENDENCY_INVENTORY_CLASSES,
    ['marketplaceApp', 'identity', 'automation', 'api', 'database', 'application']);
  assert.equal(validateDependencyInventory(nodes, good).ok, true);
  const goodResult = evaluate(withCompleteness(good), ctx());
  assert.equal(depRule(goodResult).pass, true, depRule(goodResult).detail);
  assert.equal(goodResult.recovery, 'RECOVERABLE');
  assert.equal(goodResult.passed, 23); assert.equal(goodResult.total, 23);
  // (a) core-only graph + old free-text completeness: silent omission of
  // whole classes is rejected and cannot reach RECOVERABLE.
  const oldStyle = completenessFor(nodes, 'cmdb', 'core recovery dependencies',
    checkedAt, 'cmdb');
  const oldResult = evaluate(withCompleteness(oldStyle), ctx());
  assert.equal(depRule(oldResult).pass, false);
  assert.match(depRule(oldResult).detail,
    /missing inventorySources for classes: marketplaceApp, identity, automation, api, database, application/);
  assert.notEqual(oldResult.recovery, 'RECOVERABLE');
  assert.equal(oldResult.total, 23); // folded into existing rule, no new rule
  // (b) missing one class is named.
  const missingDb = { ...good, inventorySources:
    good.inventorySources.filter(e => e.class !== 'database') };
  const missingResult = evaluate(withCompleteness(missingDb), ctx());
  assert.equal(depRule(missingResult).pass, false);
  assert.match(depRule(missingResult).detail, /missing class database/);
  assert.notEqual(missingResult.recovery, 'RECOVERABLE');
  // (c) itemCount lie for a class is rejected, class named.
  const lying = { ...good, inventorySources: good.inventorySources.map(e =>
    e.class === 'marketplaceApp' ? { ...e, itemCount: 3 } : e) };
  const lyingResult = evaluate(withCompleteness(lying), ctx());
  assert.equal(depRule(lyingResult).pass, false);
  assert.match(depRule(lyingResult).detail,
    /marketplaceApp itemCount 3 != 0 graph node/);
  assert.notEqual(lyingResult.recovery, 'RECOVERABLE');
  // Duplicate / unknown / methodless / not-complete entries name the class.
  const mutate = fn => ({ ...good, inventorySources: fn(good.inventorySources.map(e => ({ ...e }))) });
  assert.match(validateDependencyInventory(nodes, mutate(es =>
    [...es, es[0]])).reason, /duplicate dependency inventory class marketplaceApp/);
  assert.match(validateDependencyInventory(nodes, mutate(es =>
    es.map(e => e.class === 'api' ? { ...e, class: 'webhook' } : e))).reason,
    /unknown dependency inventory class webhook/);
  assert.match(validateDependencyInventory(nodes, mutate(es =>
    es.map(e => e.class === 'database' ? { ...e, method: '  ' } : e))).reason,
    /database has no inventory method/);
  assert.match(validateDependencyInventory(nodes, mutate(es =>
    es.map(e => e.class === 'identity' ? { ...e, complete: false } : e))).reason,
    /identity is not attested complete/);
  // Independent verifiers enforce the same gate (Node + Python).
  const oldEv = withCompleteness(oldStyle).dependencyEvidence;
  const nodeRejected = verifyEvidenceIndependent(oldEv, publicKey);
  assert.equal(nodeRejected.ok, false);
  assert.match(nodeRejected.reason, /missing inventorySources/);
  assert.equal(verifyEvidenceIndependent(
    withCompleteness(good).dependencyEvidence, publicKey).ok, true);
  const dir = mkdtempSync(join(tmpdir(), 'bb-inv-'));
  const f = join(dir, 'ev.json'); writeFileSync(f, JSON.stringify(oldEv));
  let pyOut;
  try { pyOut = execFileSync('python3',
    ['connector/verify-evidence.py', f, publicKey], { encoding: 'utf8' }); }
  catch (e) { pyOut = e.stdout; }
  const pyRejected = JSON.parse(pyOut);
  assert.equal(pyRejected.ok, false);
  assert.match(pyRejected.reason, /missing inventorySources/);
});
