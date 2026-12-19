import { test } from 'node:test';
import assert from 'node:assert/strict';
import { paginate } from '../src/inventory.js';
import { buildRoute } from '../src/forge-route.js';
test('pagination walks all pages', async () => {
  const items = await paginate(async s => ({ total: 120, values: Array.from({ length: Math.min(50, 120 - s) }, (_, i) => s + i) }), j => j.values);
  assert.equal(items.length, 120);
});
test('pagination cap with remaining data throws incomplete', async () => {
  await assert.rejects(paginate(async () => ({ total: 99999, values: [1] }), j => j.values, 3), /incomplete/);
});
test('route keeps pathname static, query interpolated', () => {
  const route = (strings, ...v) => ({ strings, v });
  const r = buildRoute(route, '/rest/api/3/project/search?startAt=0&maxResults=50');
  assert.equal(r.strings[0], '/rest/api/3/project/search?startAt=');
  assert.deepEqual(r.v, ['0', '50']);
});
