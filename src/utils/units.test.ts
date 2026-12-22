import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { formatUnits, parseRawTokenAmount } from './units';

test('formatUnits preserves small fractional balances beyond twelve decimal places', () => {
  assert.equal(formatUnits(500n, 15), 5e-13);
});

test('formatUnits handles zero decimals and zero balances', () => {
  assert.equal(formatUnits(123n, 0), 123);
  assert.equal(formatUnits(0n, 18), 0);
});

test('formatUnits retains the full fractional string before numeric conversion', () => {
  assert.equal(formatUnits(123456789012345678n, 18), 0.12345678901234568);
});

test('formatUnits rejects invalid decimal counts and negative raw balances', () => {
  assert.throws(() => formatUnits(1n, -1), RangeError);
  assert.throws(() => formatUnits(1n, 256), RangeError);
  assert.throws(() => formatUnits(1n, 1.5), RangeError);
  assert.throws(() => formatUnits(-1n, 18), RangeError);
});

test('parseRawTokenAmount uses supplied decimals and preserves large integer precision', () => {
  assert.equal(parseRawTokenAmount('123456789012345678901', '18'), 123.45678901234568);
  assert.equal(parseRawTokenAmount('123', 0), 123);
});

test('parseRawTokenAmount rejects missing or malformed raw values and decimals', () => {
  assert.equal(parseRawTokenAmount('1000', undefined), null);
  assert.equal(parseRawTokenAmount('1.5', 18), null);
  assert.equal(parseRawTokenAmount('-1', 18), null);
  assert.equal(parseRawTokenAmount('1000', '18.5'), null);
  assert.equal(parseRawTokenAmount('1000', 256), null);
  assert.equal(parseRawTokenAmount(Number.MAX_SAFE_INTEGER + 1, 18), null);
});
