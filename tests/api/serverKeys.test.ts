import assert from 'node:assert/strict';
import test from 'node:test';
import { serverKeysAllowed } from '../../api/keys';

test('server environment keys require a session once a password is configured', () => {
  const previous = process.env.MERIDIAN_ACCESS_PASSWORD;
  try {
    delete process.env.MERIDIAN_ACCESS_PASSWORD;
    assert.equal(serverKeysAllowed({ headers: {} }), true);
    process.env.MERIDIAN_ACCESS_PASSWORD = 'test-password-1234567890';
    assert.equal(serverKeysAllowed({ headers: {} }), false);
    assert.equal(serverKeysAllowed({ headers: { cookie: 'meridian_access=9999999999.forged' } }), false);
  } finally {
    if (previous === undefined) delete process.env.MERIDIAN_ACCESS_PASSWORD;
    else process.env.MERIDIAN_ACCESS_PASSWORD = previous;
  }
});
