import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateProviderPriceDifferencePercent,
  resolveComparableCoinStatsQuote,
} from './quoteComparison';
import type { CoinMarketCapQuote } from './coinmarketcap';
import type { CoinStatsQuote } from './coinstats';

const cmc: CoinMarketCapQuote = {
  id: 1, name: 'Example Token', symbol: 'EXT', priceUsd: 12,
  marketCapUsd: null, volume24hUsd: null, percentChange1h: null,
  percentChange24h: null, percentChange7d: null, lastUpdated: null,
};
const quote = (overrides: Partial<CoinStatsQuote> = {}): CoinStatsQuote => ({
  id: 'ext', name: ' Example   Token ', symbol: 'EXT', contractAddresses: ['0xabc'],
  priceUsd: 10, marketCapUsd: null, volume24hUsd: null, percentChange1h: null,
  percentChange24h: null, percentChange7d: null, rank: null, ...overrides,
});

test('matches an EVM token only when its contract and exact name match', () => {
  assert.equal(resolveComparableCoinStatsQuote(cmc, [quote()], {
    symbol: 'EXT', name: 'Example Token', address: '0xAbC', isNative: false,
  })?.priceUsd, 10);
  assert.equal(resolveComparableCoinStatsQuote(cmc, [quote({ contractAddresses: ['0xdef'] })], {
    symbol: 'EXT', name: 'Example Token', address: '0xabc', isNative: false,
  }), null);
});

test('does not guess when no exact or unique match exists', () => {
  const asset = { symbol: 'EXT', name: 'Example Token', address: '0xabc', isNative: false };
  assert.equal(resolveComparableCoinStatsQuote(cmc, [quote({ name: 'Other Token' })], asset), null);
  assert.equal(resolveComparableCoinStatsQuote(cmc, [quote(), quote({ id: 'ext-2' })], asset), null);
  assert.equal(resolveComparableCoinStatsQuote(null, [quote()], asset), null);
});

test('allows a native asset match by exact symbol and normalized name', () => {
  assert.equal(resolveComparableCoinStatsQuote(cmc, [quote({ contractAddresses: [] })], {
    symbol: 'EXT', name: 'Example Token', address: 'native', isNative: true,
  })?.id, 'ext');
});

test('calculates only finite positive provider prices', () => {
  assert.equal(calculateProviderPriceDifferencePercent(12, 10), 20);
  assert.equal(calculateProviderPriceDifferencePercent(0, 10), null);
  assert.equal(calculateProviderPriceDifferencePercent(12, Number.NaN), null);
});
