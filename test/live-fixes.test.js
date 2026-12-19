import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fetchLiveInventory, fetchSpaces } from '../src/inventory.js';

const route = (strings, ...v) => strings.reduce((a, s, i) => a + s + (v[i] ?? ''), '');
const okJson = body => ({ ok: true, status: 200, json: async () => body });
const errRes = status => ({ ok: false, status, json: async () => ({}) });

test('confluence spaces read via v2 cursor pagination', async () => {
  const seen = [];
  const requestConfluence = async path => {
    seen.push(path);
    if (!path.includes('cursor=')) return okJson({ results: [{ key: 'FIN' }],
      _links: { next: '/wiki/api/v2/spaces?limit=50&cursor=abc%3D' } });
    return okJson({ results: [{ key: 'ENG' }], _links: {} });
  };
  const spaces = await fetchSpaces({ requestConfluence, route });
  assert.deepEqual(spaces.map(s => s.key), ['FIN', 'ENG']);
  assert.match(seen[0], /\/wiki\/api\/v2\/spaces/);
  assert.match(seen[1], /cursor=abc=/); // forge route encodes the value live
});

test('confluence v2 401 falls back to v1; both failing reports both statuses', async () => {
  const fallback = await fetchSpaces({ route, requestConfluence: async path =>
    path.includes('/api/v2/') ? errRes(401) : okJson({ results: [{ key: 'OPS' }], size: 1 }) });
  assert.deepEqual(fallback.map(s => s.key), ['OPS']);
  await assert.rejects(fetchSpaces({ route, requestConfluence: async () => errRes(401) }),
    /v2 HTTP 401; Confluence space list HTTP 401/);
});

test('one source failing yields partial inventory, never ok, other source kept', async () => {
  const inv = await fetchLiveInventory({ route,
    requestJira: async () => okJson({ values: [{ key: 'KAN' }, { key: 'KAN' }], total: 2 }),
    requestConfluence: async () => errRes(401) });
  assert.equal(inv.status, 'partial');
  assert.deepEqual(inv.projects, ['KAN']);
  assert.deepEqual(inv.spaces, []);
  assert.match(inv.note, /401/);
  const both = await fetchLiveInventory({ route,
    requestJira: async () => errRes(500), requestConfluence: async () => errRes(401) });
  assert.equal(both.status, 'unavailable');
});

test('rovo/mcp default check: no recordId/issueKey defaults to BB-LIVE-CHECK', async () => {
  const m = await import('../src/index.js');
  assert.equal(m.DEFAULT_RECORD_ID, 'BB-LIVE-CHECK');
  assert.equal(m.isDefaultCheck({}), true);
  assert.equal(m.isDefaultCheck(undefined), true);
  assert.equal(m.isDefaultCheck({ recordId: 'BB-1' }), false);
  assert.equal(m.isDefaultCheck({ issueKey: 'KAN-1' }), false);
  const manifest = readFileSync(new URL('../manifest.yml', import.meta.url), 'utf8');
  assert.match(manifest, /defaults to the live site check \(BB-LIVE-CHECK\)/);
  assert.match(manifest, /read:space:confluence/);
});

test('frontend chips/buttons wrap instead of truncating', () => {
  const ui = readFileSync(new URL('../src/frontend/index.jsx', import.meta.url), 'utf8');
  assert.ok((ui.match(/shouldWrap/g) || []).length >= 3);
  for (const line of ui.split('\n'))
    if (line.includes('<Lozenge')) {
      const text = line.slice(line.indexOf('>') + 1, line.lastIndexOf('<')).trim();
      assert.ok(text.length < 40, line);
    }
  assert.doesNotMatch(ui, /RECOVERY NOT PROVEN'\]/);
  assert.match(ui, /shortList\(result\.modules\.inventory\.projects\)/);
});
