import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { filterZeroAndDustTokens } from './dustFilter';
import type { TokenHolding } from '../../types/portfolio';

function holding(overrides: Partial<TokenHolding> = {}): TokenHolding {
  return {
    id: 'base:token:wallet:token',
    chain: 'base',
    address: '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd',
    symbol: 'TOK',
    name: 'Token',
    decimals: 18,
    balance: 1,
    priceUsd: 1,
    priceChange24h: 0,
    valueUsd: 1,
    liquidityUsd: 1000,
    fdv: 10000,
    isNative: false,
    walletAddress: '0x1234567890123456789012345678901234567890',
    ...overrides,
  };
}

test('dust filter removes zero balances and priced positions below the threshold', () => {
  const result = filterZeroAndDustTokens([
    holding({ id: 'zero', balance: 0, valueUsd: 0 }),
    holding({ id: 'dust', valueUsd: 0.005 }),
    holding({ id: 'visible', valueUsd: 0.02 }),
  ]);
  assert.deepEqual(result.visible.map((item) => item.id), ['visible']);
  assert.equal(result.stats.totalRawCount, 3);
  assert.equal(result.stats.filteredZeroOrDustCount, 2);
});

test('dust filter preserves unpriced positive balances instead of hiding unknown assets', () => {
  const unknown = holding({ id: 'unknown', priceUsd: null, valueUsd: 0 });
  const result = filterZeroAndDustTokens([unknown]);
  assert.equal(result.visible.length, 1);
  assert.equal(result.visible[0].id, 'unknown');
});

test('dust filter removes non-finite and negative balances', () => {
  const result = filterZeroAndDustTokens([
    holding({ id: 'nan', balance: Number.NaN }),
    holding({ id: 'infinite', balance: Number.POSITIVE_INFINITY }),
    holding({ id: 'negative', balance: -1 }),
  ]);
  assert.equal(result.visible.length, 0);
});

test('invalid thresholds fall back to the default and thresholds cannot go below one cent', () => {
  assert.equal(filterZeroAndDustTokens([], Number.NaN).stats.thresholdUsd, 0.01);
  assert.equal(filterZeroAndDustTokens([], -5).stats.thresholdUsd, 0.01);
  assert.equal(filterZeroAndDustTokens([], 0).stats.thresholdUsd, 0.01);
});
