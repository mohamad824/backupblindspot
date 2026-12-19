import { test } from 'node:test';
import assert from 'node:assert/strict';
test('index imports and exports actions', async () => {
  const m = await import('../src/index.js');
  for (const k of ['checkBackupCoverage', 'explainBlindspot', 'listUncoveredSurfaces', 'requestRestoreDrill', 'handler'])
    assert.ok(m[k], k);
  assert.match(m.DRILL_DISCLAIMER, /does NOT run/);
});
