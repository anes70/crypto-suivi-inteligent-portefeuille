import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MAX_MARKET_QUOTE_HISTORY_PER_ASSET,
  findClosestProviderDifference,
  buildMarketQuoteSpreadSeries,
  sanitizeMarketQuoteHistory,
  upsertMarketQuoteHistory,
  recordMarketQuoteHistory,
  clearMarketQuoteHistory,
  loadMarketQuoteHistory,
} from './quoteHistory';
import type { MarketQuoteHistoryEntry } from './quoteHistory';

const entry = (overrides: Partial<MarketQuoteHistoryEntry> = {}): MarketQuoteHistoryEntry => ({
  assetKey: 'base:0xabc',
  provider: 'CoinGecko',
  priceUsd: 100,
  fetchedAt: 1_800_000_000_000,
  marketUpdatedAt: '2026-12-22T12:00:00.000Z',
  ...overrides,
});

test('sanitizes invalid history rows and sorts valid samples', () => {
  const result = sanitizeMarketQuoteHistory([
    entry({ fetchedAt: 1_800_000_060_000 }),
    entry({ priceUsd: -1 }),
    entry({ provider: 'Unknown' as MarketQuoteHistoryEntry['provider'] }),
    entry({ fetchedAt: 1_800_000_000_000 }),
  ]);
  assert.equal(result.length, 2);
  assert.ok(result[0].fetchedAt < result[1].fetchedAt);
});

test('keeps only the newest sample per provider and minute', () => {
  const first = entry({ fetchedAt: 1_800_000_000_100, priceUsd: 100 });
  const second = entry({ fetchedAt: 1_800_000_030_000, priceUsd: 101 });
  const result = upsertMarketQuoteHistory([first], second);
  assert.equal(result.length, 1);
  assert.equal(result[0].priceUsd, 101);
});

test('does not replace a newer same-minute sample with an older one', () => {
  const newer = entry({ fetchedAt: 1_800_000_030_000, priceUsd: 101 });
  const older = entry({ fetchedAt: 1_800_000_000_100, priceUsd: 100 });
  const result = upsertMarketQuoteHistory([newer], older);
  assert.equal(result.length, 1);
  assert.equal(result[0].priceUsd, 101);
});

test('retains a bounded history independently for each asset', () => {
  let result: MarketQuoteHistoryEntry[] = [];
  for (let i = 0; i < MAX_MARKET_QUOTE_HISTORY_PER_ASSET + 15; i++) {
    result = upsertMarketQuoteHistory(result, entry({
      fetchedAt: 1_800_000_000_000 + i * 60_000,
      priceUsd: 100 + i,
    }));
  }
  result = upsertMarketQuoteHistory(result, entry({
    assetKey: 'solana:token123',
    fetchedAt: 1_800_000_000_000,
    priceUsd: 2,
  }));
  assert.equal(result.filter((item) => item.assetKey === 'base:0xabc').length, MAX_MARKET_QUOTE_HISTORY_PER_ASSET);
  assert.equal(result.filter((item) => item.assetKey === 'solana:token123').length, 1);
  assert.equal(result.find((item) => item.assetKey === 'base:0xabc')?.priceUsd, 115);
});

test('keeps different providers as separate observations in the same minute', () => {
  const result = upsertMarketQuoteHistory(
    [entry({ provider: 'CoinMarketCap' })],
    entry({ provider: 'CoinGecko', priceUsd: 102 }),
  );
  assert.equal(result.length, 2);
});

test('calculates a provider difference only for a nearby observation from another source', () => {
  const current = entry({ provider: 'CoinGecko', priceUsd: 110, fetchedAt: 1_800_000_000_000 });
  const nearby = entry({ provider: 'CoinMarketCap', priceUsd: 100, fetchedAt: 1_800_000_120_000 });
  const distant = entry({ provider: 'CoinStats', priceUsd: 80, fetchedAt: 1_800_000_600_000 });
  const result = findClosestProviderDifference(current, [nearby, distant]);
  assert.equal(result?.provider, 'CoinMarketCap');
  assert.equal(result?.differencePercent, 10);
  assert.equal(findClosestProviderDifference(current, [distant]), null);
});

test('builds a deduplicated chronological spread series with stable provider orientation', () => {
  const history = [
    entry({ provider: 'CoinMarketCap', priceUsd: 100, fetchedAt: 1_800_000_000_000 }),
    entry({ provider: 'CoinGecko', priceUsd: 110, fetchedAt: 1_800_000_060_000 }),
    entry({ provider: 'CoinStats', priceUsd: 105, fetchedAt: 1_800_000_120_000 }),
  ];
  const series = buildMarketQuoteSpreadSeries(history, 180_000);
  assert.ok(series.length > 0);
  assert.deepEqual(series, [...series].sort((a, b) => a.fetchedAt - b.fetchedAt));
  assert.ok(series.every((point) => point.provider < point.comparedWith));
  assert.ok(series.every((point) => Number.isFinite(point.differencePercent)));
  assert.ok(series.length <= 3);
});

test('does not chart comparisons outside the permitted time window', () => {
  const history = [
    entry({ provider: 'CoinMarketCap', priceUsd: 100, fetchedAt: 1_800_000_000_000 }),
    entry({ provider: 'CoinGecko', priceUsd: 110, fetchedAt: 1_800_000_600_000 }),
  ];
  assert.deepEqual(buildMarketQuoteSpreadSeries(history, 60_000), []);
});


test('surfaces local storage write failures instead of silently losing quote history', () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: () => null,
      setItem: () => { throw new Error('quota exceeded'); },
    },
  });
  try {
    assert.throws(
      () => recordMarketQuoteHistory(entry()),
      /Impossible d’enregistrer l’historique des cours/,
    );
    assert.throws(
      () => clearMarketQuoteHistory('base:0xabc'),
      /Impossible d’effacer l’historique des cours/,
    );
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: undefined });
  }
});

test('refuses to overwrite malformed local quote history', () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const malformed = '{broken-json';
  let stored = malformed;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: () => stored,
      setItem: (_key: string, value: string) => { stored = value; },
    },
  });
  try {
    assert.throws(() => recordMarketQuoteHistory(entry()));
    assert.equal(stored, malformed);
    assert.throws(() => clearMarketQuoteHistory('base:0xabc'));
    assert.equal(stored, malformed);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: undefined });
  }
});


test('surfaces local quote history read failures instead of presenting an empty history', () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  try {
    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: { getItem: () => { throw new Error('storage unavailable'); } },
    });
    assert.throws(
      () => loadMarketQuoteHistory('base:0xabc'),
      /Impossible de lire l’historique des cours/,
    );

    Object.defineProperty(globalThis, 'localStorage', {
      configurable: true,
      value: { getItem: () => '{broken-json' },
    });
    assert.throws(
      () => loadMarketQuoteHistory('base:0xabc'),
      /Impossible de lire l’historique des cours/,
    );
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: undefined });
  }
});

test('refuses to overwrite a valid JSON value with an invalid history shape', () => {
  const descriptor = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
  const malformedShape = JSON.stringify({ unexpected: 'object' });
  let stored = malformedShape;
  Object.defineProperty(globalThis, 'localStorage', {
    configurable: true,
    value: {
      getItem: () => stored,
      setItem: (_key: string, value: string) => { stored = value; },
    },
  });
  try {
    assert.throws(() => recordMarketQuoteHistory(entry()));
    assert.equal(stored, malformedShape);
    assert.throws(() => clearMarketQuoteHistory('base:0xabc'));
    assert.equal(stored, malformedShape);
    assert.throws(() => loadMarketQuoteHistory('base:0xabc'));
    assert.equal(stored, malformedShape);
  } finally {
    if (descriptor) Object.defineProperty(globalThis, 'localStorage', descriptor);
    else Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: undefined });
  }
});
