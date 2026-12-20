// Scheduled trigger wiring + observability contract. These tests prove the
// manifest/handler wiring and the artefact shapes locally; they do NOT
// prove a scheduled execution happened on a live site. That counts only
// with a timestamped artefact (forge logs invocation of drift-monitor-fn,
// SCHEDULED-PRODUCTION receipt/usage day, or the alert issue created).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { scheduledDriftMonitor, tenantOf, validAlertProjectKey } from '../src/index.js';
import { classifyProvenance } from '../src/core/provenance.js';

const manifest = readFileSync(new URL('../manifest.yml', import.meta.url), 'utf8');

test('manifest wires daily scheduledTrigger to drift-monitor-fn handler', () => {
  assert.match(manifest, /scheduledTrigger:\s*\n\s*- key: evidence-drift-monitor\s*\n\s*function: drift-monitor-fn\s*\n\s*interval: day/);
  assert.match(manifest, /- key: drift-monitor-fn\s*\n\s*handler: index\.scheduledDriftMonitor\s*\n\s*(#[^\n]*\n\s*)*timeoutSeconds: 300/);
  assert.equal(typeof scheduledDriftMonitor, 'function');
});

test('tenantOf reads scheduled-trigger context shapes (no user principal)', () => {
  // Documented scheduled context: request.context.cloudId + moduleKey,
  // context.installContext ARI, principal undefined.
  assert.equal(tenantOf({ cloudId: 'cloud-1', moduleKey: 'evidence-drift-monitor',
    installContext: 'ari:cloud:jira::site/cloud-1', principal: undefined }), 'cloud-1');
  assert.equal(tenantOf({ installContext: 'ari:cloud:jira::site/cloud-2',
    principal: undefined }), 'cloud-2');
  assert.equal(tenantOf({ principal: undefined }), null);
});

test('scheduled source classifies as SCHEDULED-PRODUCTION, never demo', () => {
  const p = classifyProvenance({ record: { id: 'BB-LIVE-CHECK', environment: 'production' },
    ctx: { source: 'scheduled-drift-monitor' }, result: { audits: [] } });
  assert.equal(p.kind, 'SCHEDULED-PRODUCTION');
  assert.equal(p.isDemo, false);
});

test('alertProjectKey is settable only in strict Jira key shape', () => {
  assert.equal(validAlertProjectKey('KAN'), 'KAN');
  assert.equal(validAlertProjectKey('OPS_2'), 'OPS_2');
  for (const bad of ['', 'kan', 'K', 'TOOLONGKEY1', 'KAN-1', 'KAN;DROP', null, 42, {}])
    assert.equal(validAlertProjectKey(bad), null, String(bad));
});
