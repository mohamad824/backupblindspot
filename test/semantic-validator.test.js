import { test } from 'node:test';
import assert from 'node:assert/strict';
import { validateSemanticRestore, semanticValidationOk, semanticDemoValidation } from '../src/core/semantic-validator.js';
import { evaluate } from '../src/core/engine.js';
import { demoRecord, DEMO_INVENTORY, DEMO_GRAPH } from '../src/core/demo.js';

const good = () => ({
  projects: [{ key: 'KAN', permissionScheme: 'default', workflow: 'wf' }],
  spaces: [{ key: 'FIN' }],
  issues: [{ key: 'KAN-1', projectKey: 'KAN', status: 'To Do' }],
  pages: [{ id: '1', spaceKey: 'FIN' }],
  attachments: [{ id: 'a1', issueKey: 'KAN-1' }],
  permissionSchemes: [{ key: 'default' }], workflows: [{ key: 'wf' }],
  statuses: [{ name: 'To Do' }],
});

test('semantic: consistent bundle passes every check', () => {
  const r = validateSemanticRestore(good());
  assert.equal(r.ok, true);
  assert.equal(r.violationCount, 0);
  assert.equal(semanticValidationOk({ semantic: r }), true);
  assert.equal(semanticDemoValidation().ok, true);
});

test('semantic adversarial: orphan issue/page/attachment each fail closed', () => {
  for (const mutate of [
    b => b.issues.push({ key: 'GONE-1', projectKey: 'GONE', status: 'To Do' }),
    b => b.pages.push({ id: '2', spaceKey: 'GONE' }),
    b => b.attachments.push({ id: 'a2', issueKey: 'KAN-99' }),
    b => { b.projects[0].permissionScheme = 'deleted-scheme'; },
    b => { b.projects[0].workflow = 'deleted-workflow'; },
    b => { b.issues[0].status = 'Deleted Status'; },
    b => b.issues.push({ key: 'KAN-1', projectKey: 'KAN', status: 'To Do' }),
    b => b.projects.push({ name: 'no key' }),
  ]) {
    const b = good(); mutate(b);
    const r = validateSemanticRestore(b);
    assert.equal(r.ok, false);
    assert.ok(r.violationCount >= 1);
    assert.equal(semanticValidationOk({ semantic: r }), false);
  }
});

test('semantic adversarial: absent registry is not checked, never passes', () => {
  const b = good(); delete b.permissionSchemes; delete b.workflows; delete b.statuses;
  const r = validateSemanticRestore(b);
  assert.equal(r.ok, false);
  assert.equal(r.permissionsChecked, false);
  assert.equal(r.checks.find(c => c.id === 'project_permission_refs').checked, false);
});

test('semantic adversarial: lying ok=true over failed/skipped check rejected by engine gate', () => {
  const r = validateSemanticRestore(good());
  const lie1 = structuredClone(r); lie1.checks[0].pass = false;
  assert.equal(semanticValidationOk({ semantic: lie1 }), false);
  const lie2 = structuredClone(r); lie2.checks = lie2.checks.slice(1);
  assert.equal(semanticValidationOk({ semantic: lie2 }), false);
  const lie3 = structuredClone(r); lie3.violationCount = 3;
  assert.equal(semanticValidationOk({ semantic: lie3 }), false);
  assert.equal(semanticValidationOk({ countsMatch: true }), false);
  assert.equal(semanticValidationOk(null), false);
});

test('engine: proven-by-drill still RECOVERABLE; semantic-orphan demo drops verdict', () => {
  const ctx = { checkedAt: new Date().toISOString(), inventory: DEMO_INVENTORY,
    graph: DEMO_GRAPH, tenantId: 'demo-site' };
  assert.equal(evaluate(demoRecord('proven-by-drill'), ctx).recovery, 'RECOVERABLE');
  const orphan = evaluate(demoRecord('semantic-orphan'), ctx);
  assert.notEqual(orphan.recovery, 'RECOVERABLE');
  assert.ok(orphan.failedRules.includes('drill_contents_validated'));
});

test('semantic adversarial: vacuous checkedCount below restored counts rejected', () => {
  const r = validateSemanticRestore(good());
  // Claims restored content but checked nothing: pass=true is a lie.
  const vacuous = structuredClone(r);
  for (const c of vacuous.checks) c.checkedCount = 0;
  assert.equal(semanticValidationOk({ semantic: vacuous }), false);
  // One under-checked relation is enough to fail closed.
  const under = structuredClone(r);
  under.checks.find(c => c.id === 'issue_project_refs').checkedCount = 0;
  assert.equal(semanticValidationOk({ semantic: under }), false);
  // Inflated counts with honest small checkedCounts also fail.
  const inflated = structuredClone(r);
  inflated.counts.issues = 120;
  assert.equal(semanticValidationOk({ semantic: inflated }), false);
  // Incomplete counts (missing collections) never validate.
  const partial = structuredClone(r);
  delete partial.counts.attachments;
  assert.equal(semanticValidationOk({ semantic: partial }), false);
  assert.equal(semanticValidationOk({ semantic: r }), true);
});
