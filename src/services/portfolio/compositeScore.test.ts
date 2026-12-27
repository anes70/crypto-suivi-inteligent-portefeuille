import test from 'node:test';
import assert from 'node:assert/strict';
import { calculateCompositeScore, type CompositeScoreInput } from './compositeScore';

const complete: CompositeScoreInput = {
  technical: {
    trend: 'Haussier',
    rsi: 45,
    macdBias: 'Haussier',
    price: 110,
    ema20: 105,
    ema50: 100,
    ema200: 90,
  },
  market: {
    priceChange24hPct: 4,
    buyPressurePct: 60,
    volume24hUsd: 500_000,
    liquidityUsd: 1_000_000,
  },
  risk: { liquidityScore: 82, atrPercent: 3 },
  sentiment: { positivePct: 65, coingeckoVotesUpPct: 70 },
};

test('calculates four independent category scores and equal global weights', () => {
  const result = calculateCompositeScore(complete);
  assert.equal(result.availableCategories, 4);
  assert.equal(result.coveragePct, 100);
  assert.ok(result.globalScore !== null);
  assert.equal(result.weights.technical, 0.25);
  assert.equal(result.weights.market, 0.25);
  assert.equal(result.weights.risk, 0.25);
  assert.equal(result.weights.sentiment, 0.25);
});

test('does not invent a global score when fewer than two categories are available', () => {
  const result = calculateCompositeScore({
    technical: { trend: null, rsi: null, macdBias: null, price: null, ema20: null, ema50: null, ema200: null },
    market: { priceChange24hPct: null, buyPressurePct: null, volume24hUsd: null, liquidityUsd: null },
    risk: { liquidityScore: null, atrPercent: null },
    sentiment: { positivePct: 80, coingeckoVotesUpPct: null },
  });
  assert.equal(result.globalScore, null);
  assert.equal(result.availableCategories, 1);
  assert.equal(result.coveragePct, 25);
  assert.ok(result.warnings.some((warning) => warning.includes('au moins deux catégories')));
});

test('excludes incomplete categories rather than treating missing values as zero', () => {
  const result = calculateCompositeScore({
    ...complete,
    technical: { trend: 'Haussier', rsi: null, macdBias: null, price: null, ema20: null, ema50: null, ema200: null },
    market: { priceChange24hPct: null, buyPressurePct: null, volume24hUsd: null, liquidityUsd: null },
  });
  assert.equal(result.categories.technical, null);
  assert.equal(result.categories.market, null);
  assert.equal(result.availableCategories, 2);
  assert.equal(result.weights.risk, 0.5);
  assert.equal(result.weights.sentiment, 0.5);
});

test('ignores malformed percentages and negative liquidity scores', () => {
  const result = calculateCompositeScore({
    ...complete,
    risk: { liquidityScore: -1, atrPercent: null },
    sentiment: { positivePct: 120, coingeckoVotesUpPct: Number.NaN },
  });
  assert.equal(result.categories.risk, null);
  assert.equal(result.categories.sentiment, null);
});

test('RSI extremes are not scored as simple bullish momentum', () => {
  const oversold = calculateCompositeScore({
    ...complete,
    technical: { ...complete.technical, rsi: 20 },
  });
  const overbought = calculateCompositeScore({
    ...complete,
    technical: { ...complete.technical, rsi: 90 },
  });
  assert.ok((oversold.categories.technical ?? 0) > (overbought.categories.technical ?? 0));
});

test('does not treat high volume-to-liquidity turnover as a bullish signal by itself', () => {
  const result = calculateCompositeScore({
    ...complete,
    market: {
      priceChange24hPct: null,
      buyPressurePct: 60,
      volume24hUsd: 9_000_000,
      liquidityUsd: 100_000,
    },
  });
  assert.equal(result.categories.market, null);
});

test('neutral news count as 50, not 0', () => {
  const result = calculateCompositeScore({
    technical: { trend: null, rsi: null, macdBias: null, price: null, ema20: null, ema50: null, ema200: null },
    market: { priceChange24hPct: 0, buyPressurePct: 50, volume24hUsd: null, liquidityUsd: null },
    risk: { liquidityScore: 90, atrPercent: null },
    sentiment: { positivePct: 0, neutralPct: 100, coingeckoVotesUpPct: null },
  });
  assert.equal(result.categories.sentiment, 50);
});
