import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateDependencyGraph, coreDependencyNodes, coreDependencyEdges }
  from '../src/core/dependency-graph.js';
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
});
