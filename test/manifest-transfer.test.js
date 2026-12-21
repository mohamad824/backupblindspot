import { test } from 'node:test';
import assert from 'node:assert/strict';
import { chunkManifestText, appendManifestChunk, parseImportedManifest,
  validateOperatorInventory, OPERATOR_INVENTORY_20261221,
  MANIFEST_CHUNK_SIZE } from '../src/core/manifest-transfer.js';

const compact = () => ({ v: 2, label: 'source manifest',
  capture: { cloudId: 'c1', role: 'source', complete: true },
  components: { data: { p: 1, i: Array.from({ length: 500 },
    (_, i) => [`issue:KAN-${i}`, 'a'.repeat(16)]) } } });

test('chunk export/import reassembles a ~50k compact manifest exactly', () => {
  const text = JSON.stringify(compact());
  assert.ok(text.length > 10000);
  const { chunks, total, bytes } = chunkManifestText(text);
  assert.equal(bytes, text.length);
  assert.equal(total, Math.ceil(text.length / MANIFEST_CHUNK_SIZE));
  assert.ok(chunks.every(c => c.length <= MANIFEST_CHUNK_SIZE));
  let acc = '';
  for (const c of chunks) acc = appendManifestChunk(acc, c);
  assert.equal(acc, text);
  assert.deepEqual(parseImportedManifest(acc), compact());
});

test('incomplete or wrong-version import is refused, never diffed', () => {
  const text = JSON.stringify(compact());
  assert.throws(() => parseImportedManifest(text.slice(0, 3000)),
    /not complete JSON/);
  assert.throws(() => parseImportedManifest('{"v":1,"components":{}}'),
    /compact manifest v2/);
  assert.throws(() => parseImportedManifest(''), /no manifest imported/);
  assert.throws(() => appendManifestChunk('', ''), /chunk required/);
});

test('operator inventory validation is fail-closed', () => {
  const ok = validateOperatorInventory(OPERATOR_INVENTORY_20261221);
  assert.equal(ok.items.length, 6);
  assert.deepEqual(ok.items.map(i => i.id), [
    'app:backupblindspot', 'app:freshmandate', 'app:lastdayproof',
    'app:rewind-backups-jira', 'automation:none-declared',
    'idp:atlassian-cloud']);
  assert.throws(() => validateOperatorInventory({ complete: false,
    method: 'x', items: ok.items }), /complete:true/);
  assert.throws(() => validateOperatorInventory({ complete: true,
    method: 'x', items: [...ok.items, ok.items[0]] }), /duplicate/);
  assert.throws(() => validateOperatorInventory({ complete: true,
    method: 'x', items: [{ id: 'app:x', fields: {} }] }), /fields\.kind/);
  assert.throws(() => validateOperatorInventory(null), /must be an object/);
});
