import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { stripSecrets } from '../src/core/engine.js';
test('stripSecrets removes secret values recursively', () => {
  const out = stripSecrets({ a: { apiKey: 'x', token: 'y', keep: 1 }, list: [{ password: 'z' }] });
  assert.equal(JSON.stringify(out).includes('"x"'), false);
  assert.equal(out.a.keep, 1);
});
test('no hardcoded personal email/account in src', () => {
  const walk = d => readdirSync(d).flatMap(f => statSync(`${d}/${f}`).isDirectory() ? walk(`${d}/${f}`) : [`${d}/${f}`]);
  for (const f of walk('src')) {
    const s = readFileSync(f, 'utf8');
    assert.ok(!/@gmail\.com|712020:/.test(s), f);
  }
});
