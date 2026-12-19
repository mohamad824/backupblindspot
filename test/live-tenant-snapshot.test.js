import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fetchLiveTenantInventory, normalizeInventory, runLiveTenantSnapshot, SNAPSHOT_SOURCE }
  from '../connector/live-tenant-snapshot.mjs';
import { validateBundleOrigin } from '../connector/restore-drill.mjs';
import { generateConnectorKeyPair } from '../src/core/signed-evidence.js';
import { createPublicKey, verify } from 'node:crypto';
import { evidenceEnvelope } from '../src/core/engine.js';

const dirs = () => { const d = mkdtempSync(join(tmpdir(), 'bb-snap-'));
  return { bundleDir: join(d, 'bundle'), targetDir: join(d, 'target'), archiveDir: join(d, 'archive') }; };

test('live-tenant snapshot: real keys restore into empty target, counts+hashes match', () => {
  const { publicKey, privateKey } = generateConnectorKeyPair();
  const ev = runLiveTenantSnapshot({ ...dirs(), siteId: 'tenant-1', privateKey,
    inventory: { site: 'example.atlassian.net', capturedAt: new Date().toISOString(),
      projects: ['KAN', 'OPS'], spaces: ['ENG'] } });
  const item = ev.payload.items[0];
  assert.equal(item.countsBefore.projects, 2);
  assert.equal(item.countsAfter.projects, 2);
  assert.equal(item.countsAfter.spaces, 1);
  assert.equal(item.validation.countsMatch, true);
  assert.equal(item.validation.samplesMatch, true);
  assert.equal(item.bundleProvenance.origin, 'live-tenant-snapshot');
  assert.equal(item.bundleProvenance.productionEvidence, false);
  assert.equal(item.bundleProvenance.keysCaptured, true);
  assert.match(ev.source, /NOT a vendor restore/);
  // Registries were not captured: semantic registry checks fail closed,
  // so this evidence can never prove recovery by itself.
  assert.equal(item.validation.semantic.ok, false);
  const reg = item.validation.semantic.checks.find(c => c.id === 'project_permission_refs');
  assert.equal(reg.checked, false);
  const pub = createPublicKey({ key: Buffer.from(publicKey, 'base64'), type: 'spki', format: 'der' });
  assert.equal(verify(null, Buffer.from(evidenceEnvelope(ev)), pub,
    Buffer.from(ev.signature.value, 'base64')), true);
});

test('counts-only inventory: keys are never invented, semantic metadata fails closed', () => {
  const d = dirs();
  const ev = runLiveTenantSnapshot({ ...d, siteId: 'tenant-1',
    inventory: { site: 'one-atlas-h3p9x.atlassian.net', projectCount: 25, spaceCount: 12 } });
  const item = ev.items[0];
  assert.equal(item.countsAfter.projects, 25);
  assert.equal(item.countsAfter.spaces, 12);
  assert.equal(item.bundleProvenance.keysCaptured, false);
  assert.equal(item.validation.semantic.ok, false);
  assert.ok(item.validation.semantic.violationCount >= 37);
  const projects = JSON.parse(readFileSync(join(d.targetDir, 'projects.json'), 'utf8'));
  assert.equal(projects.every(p => p.placeholder === true && !p.key), true);
});

test('snapshot origin cannot be relabelled vendor/Atlassian restore', () => {
  assert.throws(() => validateBundleOrigin(
    { origin: 'live-tenant-snapshot', source: 'vendor restore drill' }), /cannot be labelled/);
  assert.equal(validateBundleOrigin(
    { origin: 'live-tenant-snapshot', source: SNAPSHOT_SOURCE }).productionEvidence, false);
});

test('normalizeInventory rejects duplicates and missing counts', () => {
  assert.throws(() => normalizeInventory({ projects: ['A', 'A'], spaces: [] }), /duplicate/);
  assert.throws(() => normalizeInventory({}), /needs/);
});

test('fetchLiveTenantInventory paginates exhaustively and fails closed', async () => {
  const pages = {
    '/rest/api/3/project/search?startAt=0&maxResults=50':
      { values: [{ key: 'A' }, { key: 'B' }], total: 3 },
    '/rest/api/3/project/search?startAt=2&maxResults=50':
      { values: [{ key: 'C' }], total: 3 },
    '/wiki/api/v2/spaces?limit=50':
      { results: [{ key: 'ENG' }], _links: { next: '/wiki/api/v2/spaces?cursor=abc' } },
    '/wiki/api/v2/spaces?limit=50&cursor=abc': { results: [{ key: 'OPS' }], _links: {} },
  };
  const fetchFn = async url => { const path = url.replace('https://x.atlassian.net', '');
    return pages[path] ? { ok: true, json: async () => pages[path] }
      : { ok: false, status: 404, json: async () => ({}) }; };
  const inv = await fetchLiveTenantInventory({ baseUrl: 'https://x.atlassian.net',
    email: 'a@b.c', token: 't', fetchFn });
  assert.deepEqual(inv.projects, ['A', 'B', 'C']);
  assert.deepEqual(inv.spaces, ['ENG', 'OPS']);
  await assert.rejects(fetchLiveTenantInventory({ baseUrl: 'https://x.atlassian.net',
    email: '', token: '', fetchFn }), /operator-supplied/);
});

test('keys + captured registries: semantic scope checks pass, still not production evidence', () => {
  const ev = runLiveTenantSnapshot({ ...dirs(), siteId: 'tenant-1',
    inventory: { site: 'example.atlassian.net', capturedAt: new Date().toISOString(),
      projects: ['KAN', 'OPS'], spaces: ['ENG'],
      projectRecords: [
        { key: 'KAN', permissionScheme: '10000', workflow: 'Software Simplified' },
        { key: 'OPS', permissionScheme: '10000', workflow: 'Software Simplified' }],
      registries: {
        permissionSchemes: [{ key: '10000', name: 'Default' }],
        workflows: [{ key: 'wf-1', name: 'Software Simplified' }],
        statuses: [{ key: '1', name: 'To Do' }] } } });
  const item = ev.items[0];
  // Scope/configuration referential integrity is genuinely checked and passes;
  // contents are empty collections, stated as such. Origin guard still keeps
  // productionEvidence=false: scope proof is never recovery proof.
  assert.equal(item.validation.semantic.ok, true);
  assert.equal(item.bundleProvenance.productionEvidence, false);
  assert.deepEqual(item.bundleProvenance.registriesCaptured,
    { permissionSchemes: true, workflows: true, statuses: true });
});

test('registry capture failure stays absent and fails closed, named in provenance', async () => {
  const pages = {
    '/rest/api/3/project/search?startAt=0&maxResults=50': { values: [{ key: 'KAN' }], total: 1 },
    '/wiki/api/v2/spaces?limit=50': { results: [{ key: 'ENG' }], _links: {} },
    '/rest/api/3/permissionscheme': { permissionSchemes: [{ id: 10000, name: 'Default' }] },
    '/rest/api/3/project/KAN/permissionscheme': { id: 10000, name: 'Default' },
  };
  const fetchFn = async url => { const path = url.replace('https://x.atlassian.net', '');
    return pages[path] ? { ok: true, json: async () => pages[path] }
      : { ok: false, status: 403, json: async () => ({}) }; };
  const inv = await fetchLiveTenantInventory({ baseUrl: 'https://x.atlassian.net',
    email: 'a@b.c', token: 't', fetchFn });
  assert.equal(inv.registries.permissionSchemes.length, 1);
  assert.equal(inv.registries.statuses, null);
  assert.equal(inv.registries.workflows, null);
  assert.ok(inv.registryFailures.some(f => f.startsWith('statuses:')));
  assert.equal(inv.projectRecords[0].permissionScheme, '10000');
  const ev = runLiveTenantSnapshot({ ...dirs(), siteId: 'tenant-1', inventory: inv });
  const item = ev.items[0];
  assert.equal(item.validation.semantic.ok, false);
  const wf = item.validation.semantic.checks.find(c => c.id === 'project_workflow_refs');
  assert.equal(wf.checked, false);
  assert.ok(item.bundleProvenance.registryFailures.length >= 2);
});

test('normalizeInventory rejects mismatched projectRecords and empty registries', () => {
  assert.throws(() => normalizeInventory({ projects: ['A'], spaces: [],
    projectRecords: [{ key: 'B' }] }), /match project keys/);
  assert.throws(() => normalizeInventory({ projects: ['A'], spaces: [],
    registries: { statuses: [] } }), /non-empty/);
});
