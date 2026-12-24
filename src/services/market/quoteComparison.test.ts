import test from 'node:test';
import assert from 'node:assert/strict';
import {
  calculateProviderPriceDifferencePercent,
  detectMarketPriceAnomaly,
  resolveCoinStatsQuoteForAsset,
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

test('matches an EVM token by exact contract even when the display name differs', () => {
  assert.equal(resolveComparableCoinStatsQuote(cmc, [quote()], {
    chain: 'base', symbol: 'EXT', name: 'Example Token', address: '0xAbC', isNative: false,
  })?.priceUsd, 10);
  assert.equal(resolveComparableCoinStatsQuote(cmc, [quote({ contractAddresses: ['0xdef'] })], {
    chain: 'base', symbol: 'EXT', name: 'Example Token', address: '0xabc', isNative: false,
  }), null);
});

test('does not guess when contract identity is absent or ambiguous', () => {
  const asset = { chain: 'base' as const, symbol: 'EXT', name: 'Example Token', address: '0xabc', isNative: false };
  assert.equal(resolveComparableCoinStatsQuote(cmc, [quote({ name: 'Other Token' })], asset)?.id, 'ext');
  assert.equal(resolveComparableCoinStatsQuote(cmc, [quote(), quote({ id: 'ext-2' })], asset), null);
  assert.equal(resolveComparableCoinStatsQuote(null, [quote()], asset), null);
});

test('allows a native asset match by exact symbol and normalized name', () => {
  assert.equal(resolveComparableCoinStatsQuote(cmc, [quote({ contractAddresses: [] })], {
    chain: 'base', symbol: 'EXT', name: 'Example Token', address: 'native', isNative: true,
  })?.id, 'ext');
});

test('calculates only finite positive provider prices', () => {
  assert.equal(calculateProviderPriceDifferencePercent(12, 10), 20);
  assert.equal(calculateProviderPriceDifferencePercent(0, 10), null);
  assert.equal(calculateProviderPriceDifferencePercent(12, Number.NaN), null);
});


test('requires timestamps before using three providers for anomaly detection', () => {
  const result = detectMarketPriceAnomaly([
    { provider: 'CoinMarketCap', priceUsd: 100, updatedAt: '2026-12-22T12:00:00.000Z' },
    { provider: 'CoinStats', priceUsd: 101 },
    { provider: 'CoinGecko', priceUsd: 120, updatedAt: '2026-12-22T12:01:00.000Z' },
  ], { nowMs: Date.parse('2026-12-22T12:02:00.000Z') });
  assert.equal(result.status, 'divergence');
  assert.deepEqual(result.comparedProviders, ['CoinMarketCap', 'CoinGecko']);
  assert.deepEqual(result.unknownFreshnessProviders, ['CoinStats']);
});

test('does not assign blame when two fresh providers disagree', () => {
  const result = detectMarketPriceAnomaly([
    { provider: 'CoinMarketCap', priceUsd: 100, updatedAt: '2026-12-22T12:00:00.000Z' },
    { provider: 'CoinGecko', priceUsd: 120, updatedAt: '2026-12-22T12:01:00.000Z' },
  ], { nowMs: Date.parse('2026-12-22T12:02:00.000Z') });
  assert.equal(result.status, 'divergence');
});

test('ignores stale and future observations', () => {
  const result = detectMarketPriceAnomaly([
    { provider: 'CoinMarketCap', priceUsd: 100, updatedAt: '2026-12-22T11:00:00.000Z' },
    { provider: 'CoinStats', priceUsd: 101, updatedAt: '2026-12-22T12:03:00.000Z' },
    { provider: 'CoinGecko', priceUsd: 120, updatedAt: '2026-12-22T12:01:00.000Z' },
  ], { nowMs: Date.parse('2026-12-22T12:02:00.000Z') });
  assert.equal(result.status, 'insufficient-data');
  assert.deepEqual(result.staleProviders, ['CoinMarketCap']);
  assert.deepEqual(result.unknownFreshnessProviders, ['CoinStats']);
  assert.deepEqual(result.comparedProviders, ['CoinGecko']);
});

test('rejects duplicate provider observations instead of counting them as consensus', () => {
  const result = detectMarketPriceAnomaly([
    { provider: 'CoinMarketCap', priceUsd: 100, updatedAt: '2026-12-22T12:00:00.000Z' },
    { provider: 'CoinMarketCap', priceUsd: 101, updatedAt: '2026-12-22T12:00:00.000Z' },
    { provider: 'CoinGecko', priceUsd: 102, updatedAt: '2026-12-22T12:00:00.000Z' },
  ], { nowMs: Date.parse('2026-12-22T12:02:00.000Z') });
  assert.equal(result.status, 'insufficient-data');
  assert.deepEqual(result.duplicateProviders, ['CoinMarketCap']);
});

test('does not use a future timestamp as fresh market data', () => {
  const result = detectMarketPriceAnomaly([
    { provider: 'CoinMarketCap', priceUsd: 100, updatedAt: '2026-12-22T12:03:00.000Z' },
    { provider: 'CoinGecko', priceUsd: 102, updatedAt: '2026-12-22T12:01:00.000Z' },
  ], { nowMs: Date.parse('2026-12-22T12:02:00.000Z') });
  assert.equal(result.status, 'insufficient-data');
  assert.deepEqual(result.unknownFreshnessProviders, ['CoinMarketCap']);
});

test('classifies agreement only from two fresh, timestamped providers', () => {
  const agreement = detectMarketPriceAnomaly([
    { provider: 'CoinMarketCap', priceUsd: 100, updatedAt: '2026-12-22T12:00:00.000Z' },
    { provider: 'CoinGecko', priceUsd: 102, updatedAt: '2026-12-22T12:01:00.000Z' },
  ], { nowMs: Date.parse('2026-12-22T12:02:00.000Z') });
  assert.equal(agreement.status, 'agreement');
  if (agreement.status === 'agreement') assert.ok(agreement.spreadPercent < 3);

  const insufficient = detectMarketPriceAnomaly([
    { provider: 'CoinMarketCap', priceUsd: Number.NaN, updatedAt: '2026-12-22T12:00:00.000Z' },
    { provider: 'CoinGecko', priceUsd: -2, updatedAt: '2026-12-22T12:00:00.000Z' },
  ]);
  assert.equal(insufficient.status, 'insufficient-data');
});

test('resolves a unique CoinStats asset without requiring a CMC quote', () => {
  const match = resolveCoinStatsQuoteForAsset([quote()], {
    chain: 'base', symbol: 'EXT', name: 'Example Token', address: '0xABC', isNative: false,
  });
  assert.equal(match?.id, 'ext');
  assert.equal(resolveCoinStatsQuoteForAsset([quote(), quote({ id: 'ext-2' })], {
    chain: 'base', symbol: 'EXT', name: 'Example Token', address: '0xabc', isNative: false,
  }), null);
});


test('keeps Solana mint addresses case-sensitive during CoinStats mapping', () => {
  const mint = 'So11111111111111111111111111111111111111112';
  const solQuote = quote({ symbol: 'JUPSOL', name: 'Jupiter Staked SOL', contractAddresses: [mint] });
  const asset = {
    chain: 'solana' as const,
    symbol: 'JUPSOL',
    name: 'Jupiter Staked SOL',
    address: mint,
    isNative: false,
  };
  assert.equal(resolveCoinStatsQuoteForAsset([solQuote], asset)?.symbol, 'JUPSOL');
  assert.equal(resolveCoinStatsQuoteForAsset([quote({ contractAddresses: [mint.toLowerCase()] })], asset), null);
});
