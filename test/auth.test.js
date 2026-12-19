import { test } from 'node:test';
import assert from 'node:assert/strict';
import { authorizeRecord, authorizeRegistration } from '../src/core/auth.js';
test('owner and authorized only', () => {
  const r = { id: 'BB-1', ownerAccountId: 'a', authorizedAccountIds: ['b'] };
  assert.ok(authorizeRecord(r, 'a').ok); assert.ok(authorizeRecord(r, 'b').ok);
  assert.ok(!authorizeRecord(r, 'c').ok); assert.ok(!authorizeRecord(r, null).ok);
});
test('registration claims ownership, stranger cannot overwrite', () => {
  assert.equal(authorizeRegistration(null, 'a', 'BB-1').ownerAccountId, 'a');
  assert.ok(!authorizeRegistration({ ownerAccountId: 'a' }, 'c', 'BB-1').ok);
  assert.ok(!authorizeRegistration(null, null, 'BB-1').ok);
});
