// Candidate (undeclared) dependency inference from Forge-visible traces.
import test from 'node:test';
import assert from 'node:assert/strict';
import { inferCandidateDependencies, hostOf, urlsFromText,
  macrosFromStorage } from '../src/core/candidate-dependencies.js';
import { signalsFromJiraSearch, signalsFromRemoteLinks,
  signalsFromPropertyKeys, signalsFromConfluenceSearch,
  fetchCandidateScan } from '../src/candidate-scan.js';
import { evaluate, buildReceipt, verifyReceipt } from '../src/core/engine.js';
import { demoRecord, demoCandidateScan, DEMO_INVENTORY, DEMO_GRAPH } from '../src/core/demo.js';
import { buildModules } from '../src/core/modules.js';

const ctx = scenario => ({ checkedAt: new Date().toISOString(),
  inventory: DEMO_INVENTORY, graph: DEMO_GRAPH, tenantId: 'demo-site',
  candidateScan: demoCandidateScan(scenario), source: 'demo-scenario', scenario });

test('inference: macro, IdP link, webhook target become undeclared candidates; native/Atlassian ignored', () => {
  const r = inferCandidateDependencies(demoCandidateScan('undeclared-dependency-candidate').signals, []);
  assert.equal(r.candidates.length, 3);
  const byType = Object.fromEntries(r.candidates.map(c => [c.type, c]));
  assert.ok(byType.marketplaceApp.label.includes('asset-register-macro'));
  assert.equal(byType.identity.host, 'acme.okta.com');
  assert.equal(byType.identity.confidence, 'high');
  assert.equal(byType.automation.host, 'hooks.example-vendor.io');
  assert.equal(byType.automation.confidence, 'high');
  for (const c of r.candidates) {
    assert.equal(c.status, 'unverified');
    assert.equal(c.declared, false);
    assert.ok(!JSON.stringify(c).includes('demo-secret'), 'webhook token never retained');
    assert.ok(!JSON.stringify(c).includes('restore-hook'), 'URL path never retained');
  }
});

test('inference: declared specific node matches; generic core node does not erase candidate', () => {
  const signals = [{ kind: 'external-url', url: 'https://acme.okta.com/admin', source: 'jira-issue' }];
  const coreOnly = [{ id: 'identityAdmin', type: 'identity', label: 'Identity/admin recovery path', status: 'ready' }];
  assert.equal(inferCandidateDependencies(signals, coreOnly).candidates.length, 1);
  const declared = [...coreOnly,
    { id: 'idp-sso', type: 'identity', label: 'Okta SSO admin path', status: 'ready' }];
  const r = inferCandidateDependencies(signals, declared);
  assert.equal(r.candidates.length, 0);
  assert.equal(r.matchedDeclared, 1);
});

test('inference: remote link, entity property, database and identity hints; dedupe + confidence raise', () => {
  const r = inferCandidateDependencies([
    { kind: 'remote-link', name: 'Salesforce', url: 'https://acme.salesforce.com/x?y=1', source: 'jira-remote-link' },
    { kind: 'entity-property', name: 'com.vendor.assets.config', source: 'jira-project-property' },
    { kind: 'entity-property', name: 'jira.workflow', source: 'jira-issue-property' },
    { kind: 'database-hint', name: 'postgres', host: 'db.internal-vendor.io', source: 'confluence-page' },
    { kind: 'identity-hint', name: 'SAML IdP', source: 'confluence-page' },
    { kind: 'external-url', url: 'https://hooks.slack.com/services/T000/B000/SECRET', source: 'jira-issue' },
    { kind: 'webhook-url', url: 'https://hooks.slack.com/services/T000/B000/SECRET', source: 'automation-export' },
    { kind: 'macro', name: 'info', source: 'confluence-page' },
    { kind: 'external-url', url: 'https://example.com/docs', source: 'jira-issue' },
  ], []);
  const types = r.candidates.map(c => c.type).sort();
  assert.deepEqual(types, ['application', 'automation', 'database', 'identity', 'marketplaceApp']);
  const slack = r.candidates.find(c => c.host === 'hooks.slack.com');
  assert.equal(slack.occurrences, 2);
  assert.equal(slack.confidence, 'high');
  assert.ok(!JSON.stringify(r).includes('SECRET'));
});

test('hostOf strips credentials/query; urls/macros extraction bounded', () => {
  assert.equal(hostOf('https://user:pass@api.vendor.io:8443/path?token=x#y'), 'api.vendor.io');
  assert.equal(hostOf('not a url ::'), null);
  assert.deepEqual(urlsFromText('see https://a.vendor.io/x, and https://b.vendor.io/y.'),
    ['https://a.vendor.io/x', 'https://b.vendor.io/y']);
  assert.deepEqual(macrosFromStorage('<ac:structured-macro ac:name="toc"/><ac:structured-macro ac:name="vendor-widget"/>'),
    ['toc', 'vendor-widget']);
});

test('extractors: Jira search, remote links, property keys, Confluence storage', () => {
  const jira = signalsFromJiraSearch({ issues: [{ key: 'KAN-1', fields: {
    summary: 'SSO via Okta', description: { content: [{ text: 'https://acme.okta.com/admin' }] } } }] });
  assert.deepEqual(jira.keys, ['KAN-1']);
  assert.ok(jira.signals.some(s => s.kind === 'external-url'));
  assert.ok(jira.signals.some(s => s.kind === 'identity-hint'));
  assert.equal(signalsFromRemoteLinks([{ application: { name: 'GitHub' },
    object: { url: 'https://github.com/acme/repo' } }])[0].name, 'GitHub');
  assert.equal(signalsFromPropertyKeys({ keys: [{ key: 'vendor.app' }] }, 'x')[0].name, 'vendor.app');
  const conf = signalsFromConfluenceSearch({ results: [{ body: { storage: {
    value: '<ac:structured-macro ac:name="vendor-widget"/><a href="https://api.vendor.io/v1">api</a>' } } }] });
  assert.equal(conf.count, 1);
  assert.ok(conf.signals.some(s => s.kind === 'macro' && s.name === 'vendor-widget'));
  assert.ok(conf.signals.some(s => s.kind === 'external-url'));
});

test('fetchCandidateScan: partial failure is explicit, never silent none', async () => {
  const route = (strings, ...vals) => strings.reduce((a, s, i) => a + s + (vals[i] ?? ''), '');
  const scan = await fetchCandidateScan({
    requestJira: async () => ({ ok: true, json: async () => ({ issues: [] }) }),
    requestConfluence: async () => ({ ok: false, status: 403, json: async () => ({}) }),
    route, projects: [] });
  assert.equal(scan.status, 'partial');
  assert.match(scan.note, /fail-closed/);
});

test('engine: undeclared candidates downgrade proven drill to PARTIAL; clean scan stays RECOVERABLE', () => {
  const clean = evaluate(demoRecord('proven-by-drill'), ctx('proven-by-drill'));
  assert.equal(clean.recovery, 'RECOVERABLE');
  assert.equal(clean.candidateDependencies.length, 0);
  const r = evaluate(demoRecord('undeclared-dependency-candidate'),
    ctx('undeclared-dependency-candidate'));
  assert.equal(r.coverage, 'COVERED');
  assert.equal(r.recovery, 'PARTIAL');
  assert.equal(r.candidateDependencies.length, 3);
  assert.ok(r.failedRules.includes('dependency_graph_ready'));
  assert.equal(r.passed, r.total - 1);
  assert.ok(r.blindspots.some(b => b.kind === 'candidate-undeclared'));
  assert.equal(r.answers.undeclaredCandidates.length, 3);
  const receipt = buildReceipt(demoRecord('undeclared-dependency-candidate'),
    ctx('undeclared-dependency-candidate'), r, null);
  assert.equal(verifyReceipt(receipt), true);
  assert.equal(receipt.candidateDependencies.length, 3);
  assert.ok(!JSON.stringify(receipt).includes('demo-secret'));
  const modules = buildModules(demoRecord('undeclared-dependency-candidate'),
    ctx('undeclared-dependency-candidate'), r);
  assert.equal(modules.dependencyGraph.candidates.length, 3);
  assert.ok(modules.remediationPlanner.some(x => /Declare inferred candidate/.test(x.action)));
});

test('engine: partial candidate scan cannot prove absence (fail-closed)', () => {
  const c = ctx('proven-by-drill');
  c.candidateScan = { status: 'partial', signals: [], note: 'confluence search HTTP 403' };
  const r = evaluate(demoRecord('proven-by-drill'), c);
  assert.equal(r.recovery, 'PARTIAL');
  assert.ok(r.failedRules.includes('dependency_graph_ready'));
});
