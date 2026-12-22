import assert from 'node:assert/strict';
import test from 'node:test';
import { formatTokenPrice } from './format';

test('formats sub-micro token prices without rounding them to zero', () => {
  assert.equal(formatTokenPrice(0.0000004), '$0.0000004');
  assert.equal(formatTokenPrice(0.000000012345678), '$0.000000012345678');
  assert.equal(formatTokenPrice(1e-12), '$0.000000000001');
});

test('formats tiny token prices with bounded significant digits', () => {
  assert.equal(formatTokenPrice(0.000099999), '$0.000099999');
  assert.equal(formatTokenPrice(0.000001234567891), '$0.0000012345679');
});

test('keeps existing formatting for zero, ordinary and larger token prices', () => {
  assert.equal(formatTokenPrice(0), '$0.00');
  assert.equal(formatTokenPrice(0.42), '$0.4200');
  assert.equal(formatTokenPrice(12.345), '$12.35');
});

test('handles unavailable token prices', () => {
  assert.equal(formatTokenPrice(null), 'Non coté');
  assert.equal(formatTokenPrice(Number.NaN), 'Non coté');
});
