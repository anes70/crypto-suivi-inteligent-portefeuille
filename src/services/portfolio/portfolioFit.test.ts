import test from 'node:test';
import assert from 'node:assert/strict';
import { calculatePortfolioFit, type PortfolioFitInput } from './portfolioFit';

const btc = {
  id: 'base:btc:wallet-1',
  chain: 'base' as const,
  address: '0x0000000000000000000000000000000000000001',
  symbol: 'BTC',
  name: 'Bitcoin',
  decimals: 8,
  balance: 1,
  priceUsd: 100,
  priceChange24h: -20,
  valueUsd: 300,
  liquidityUsd: 1_000_000,
  fdv: null,
  isNative: false,
  walletAddress: 'wallet-1',
};

function input(weightValue: number, overrides: Partial<PortfolioFitInput> = {}) {
  const holding = { ...btc, valueUsd: weightValue };
  return {
    holding,
    allHoldings: [holding],
    totalPortfolioUsd: 1_000,
    portfolioDataComplete: true,
    walletDataComplete: true,
    unpricedTokenCount: 0,
    decision: 'RENFORCER',
    potentialScore: 80,
    riskScore: 30,
    confidenceScore: 75,
    compositeScore: 80,
    compositeCoveragePct: 100,
    technicalCompositeScore: 80,
    marketCompositeScore: 80,
    riskQualityCompositeScore: 80,
    rsi14: 55,
    roiPercent: null,
    ...overrides,
    analysisIsFresh: overrides.analysisIsFresh ?? true,
  };
}

test('blocks a reinforcement when BTC already represents 80% of the portfolio', () => {
  const result = calculatePortfolioFit(input(800));
  assert.equal(result.status, 'blocked');
  assert.equal(result.currentWeightPct, 80);
  assert.equal(result.suggestedBuyPct, 0);
});

test('suggests 1% of the portfolio when BTC is 30% and signals are favorable', () => {
  const result = calculatePortfolioFit(input(300));
  assert.equal(result.status, 'eligible');
  assert.equal(result.currentWeightPct, 30);
  assert.equal(result.suggestedBuyPct, 1);
  assert.equal(result.suggestedAmountUsd, 10);
});

test('aggregates the same asset held in multiple wallets', () => {
  const first = { ...btc, valueUsd: 150 };
  const second = { ...btc, id: 'base:btc:wallet-2', walletAddress: 'wallet-2', valueUsd: 150 };
  const result = calculatePortfolioFit(input(0, { allHoldings: [first, second] }));
  assert.equal(result.currentWeightPct, 30);
  assert.equal(result.suggestedAmountUsd, 10);
});

test('does not suggest a purchase when the asset decision is not RENFORCER', () => {
  const result = calculatePortfolioFit(input(300, { decision: 'ATTENDRE' }));
  assert.equal(result.status, 'blocked');
  assert.equal(result.suggestedBuyPct, 0);
});

test('sizes a cautious buy when unrelated assets are unpriced', () => {
  const result = calculatePortfolioFit(input(300, { portfolioDataComplete: false, unpricedTokenCount: 2 }));
  assert.equal(result.status, 'eligible');
  assert.equal(result.currentWeightIsUpperBound, true);
  assert.equal(result.suggestedAmountUsd, 10);
  assert.match(result.reason, /borne haute/);
});

test('refuses to size a buy when the target is closer than the stop-loss', () => {
  const result = calculatePortfolioFit(input(300, { rewardRiskRatio: 0.55 }));
  assert.equal(result.status, 'blocked');
  assert.equal(result.suggestedAmountUsd, 0);
});

test('hides the portfolio weight when a wallet read is incomplete', () => {
  const result = calculatePortfolioFit(input(300, { walletDataComplete: false }));
  assert.equal(result.status, 'unavailable');
  assert.equal(result.currentWeightPct, null);
  assert.equal(result.suggestedBuyPct, null);
  assert.match(result.reason, /Lecture portefeuille incomplète/);
});

test('does not calculate a weight when the selected asset itself has no reliable price', () => {
  const unpriced = { ...btc, valueUsd: 0, priceUsd: null };
  const result = calculatePortfolioFit(input(0, { holding: unpriced, allHoldings: [unpriced] }));
  assert.equal(result.status, 'unavailable');
  assert.equal(result.currentWeightPct, null);
  assert.match(result.reason, /cours de cet actif n’est pas fiable/);
});

test('reduces the suggested allocation as risk approaches the rejection threshold', () => {
  const result = calculatePortfolioFit(input(300, { riskScore: 55 }));
  assert.equal(result.status, 'eligible');
  assert.equal(result.suggestedBuyPct, 0.5);
  assert.equal(result.suggestedAmountUsd, 5);
});

test('does not mix same-address assets across different chains', () => {
  const otherChain = { ...btc, chain: 'robinhood' as const, valueUsd: 500 };
  const result = calculatePortfolioFit(input(300, { allHoldings: [otherChain] }));
  assert.equal(result.currentWeightPct, 0);
});


test('suggests taking 25% of the current position when taking profits', () => {
  const result = calculatePortfolioFit(input(300, { decision: 'PRENDRE PROFITS', roiPercent: 20 }));
  assert.equal(result.suggestedSellPct, 25);
  assert.equal(result.currentPositionUsd, 300);
  assert.equal(result.suggestedSellAmountUsd, 75);
  assert.equal(result.suggestedBuyPct, 0);
});

test('suggests a larger partial exit when profit-taking risk is high', () => {
  const result = calculatePortfolioFit(input(300, {
    decision: 'PRENDRE PROFITS',
    roiPercent: 55,
    riskScore: 80,
  }));
  assert.equal(result.suggestedSellPct, 50);
  assert.equal(result.suggestedSellAmountUsd, 150);
});

test('suggests a full exit only for a high-risk sell signal with strong confidence', () => {
  const result = calculatePortfolioFit(input(300, {
    decision: 'VENDRE',
    technicalCompositeScore: 25,
    marketCompositeScore: 30,
    riskScore: 85,
    confidenceScore: 80,
  }));
  assert.equal(result.suggestedSellPct, 100);
  assert.equal(result.suggestedSellAmountUsd, 300);
});

test('keeps a sell suggestion partial when confidence or risk is below the full-exit threshold', () => {
  const result = calculatePortfolioFit(input(300, {
    decision: 'VENDRE',
    technicalCompositeScore: 25,
    riskScore: 70,
    confidenceScore: 65,
  }));
  assert.equal(result.suggestedSellPct, 50);
  assert.equal(result.suggestedSellAmountUsd, 150);
});

test('does not suggest selling when confidence is too low', () => {
  const result = calculatePortfolioFit(input(300, {
    decision: 'VENDRE',
    technicalCompositeScore: 25,
    riskScore: 95,
    confidenceScore: 55,
  }));
  assert.equal(result.suggestedSellPct, 0);
  assert.equal(result.suggestedSellAmountUsd, 0);
});

test('blocks a reinforcement when composite data coverage is below three categories', () => {
  const result = calculatePortfolioFit(input(300, { compositeCoveragePct: 50 }));
  assert.equal(result.status, 'blocked');
  assert.equal(result.suggestedBuyPct, 0);
});

test('blocks a reinforcement when the composite score is below 60', () => {
  const result = calculatePortfolioFit(input(300, { compositeScore: 59 }));
  assert.equal(result.status, 'blocked');
  assert.equal(result.suggestedBuyPct, 0);
});

test('reduces buy sizing by half for a composite score between 60 and 69', () => {
  const result = calculatePortfolioFit(input(300, { compositeScore: 65 }));
  assert.equal(result.status, 'eligible');
  assert.equal(result.suggestedBuyPct, 0.5);
  assert.equal(result.suggestedAmountUsd, 5);
});

test('keeps sell sizing available even when composite buy coverage is insufficient', () => {
  const result = calculatePortfolioFit(input(300, {
    decision: 'PRENDRE PROFITS',
    roiPercent: 20,
    compositeScore: null,
    compositeCoveragePct: 50,
  }));
  assert.equal(result.suggestedSellPct, 25);
  assert.equal(result.suggestedSellAmountUsd, 75);
});

test('does not use a stale AI analysis to suggest buying or selling sizes', () => {
  const buy = calculatePortfolioFit(input(300, { analysisIsFresh: false }));
  assert.equal(buy.status, 'unavailable');
  assert.equal(buy.suggestedBuyPct, null);

  const sell = calculatePortfolioFit(input(300, {
    decision: 'PRENDRE PROFITS',
    analysisIsFresh: false,
  }));
  assert.equal(sell.suggestedSellPct, 0);
});

test('does not size a profit-taking exit without measured ROI or overbought RSI', () => {
  const result = calculatePortfolioFit(input(300, { decision: 'PRENDRE PROFITS' }));
  assert.equal(result.suggestedSellPct, 0);
  assert.match(result.reason, /déclencheur mesuré/);
});

test('does not size a sell when no quantitative category confirms weakness', () => {
  const result = calculatePortfolioFit(input(300, {
    decision: 'VENDRE',
    technicalCompositeScore: 65,
    marketCompositeScore: 70,
    riskQualityCompositeScore: 75,
  }));
  assert.equal(result.suggestedSellPct, 0);
  assert.match(result.reason, /pas confirmé/);
});

test('requires technical, market and risk-quality categories before suggesting a buy', () => {
  const result = calculatePortfolioFit(input(300, { technicalCompositeScore: null }));
  assert.equal(result.status, 'blocked');
  assert.equal(result.suggestedBuyPct, 0);
});

test('full exit requires two weak quantitative categories', () => {
  const oneWeak = calculatePortfolioFit(input(300, {
    decision: 'VENDRE',
    technicalCompositeScore: 25,
    marketCompositeScore: 70,
    confidenceScore: 90,
  }));
  assert.equal(oneWeak.suggestedSellPct, 50);

  const twoWeak = calculatePortfolioFit(input(300, {
    decision: 'VENDRE',
    technicalCompositeScore: 25,
    marketCompositeScore: 30,
    confidenceScore: 90,
  }));
  assert.equal(twoWeak.suggestedSellPct, 100);
});

test('uses RSI for profit-taking only when the position has a positive return', () => {
  const positive = calculatePortfolioFit(input(300, {
    decision: 'PRENDRE PROFITS',
    roiPercent: 10,
    rsi14: 75,
  }));
  assert.equal(positive.suggestedSellPct, 25);

  const negative = calculatePortfolioFit(input(300, {
    decision: 'PRENDRE PROFITS',
    roiPercent: -10,
    rsi14: 85,
  }));
  assert.equal(negative.suggestedSellPct, 0);
});


test('does not size a buy or sell when quantitative coverage is outside 0-100%', () => {
  const invalidHigh = calculatePortfolioFit(input(300, { compositeCoveragePct: 150 }));
  assert.equal(invalidHigh.status, 'unavailable');
  assert.equal(invalidHigh.suggestedBuyPct, null);
  assert.equal(invalidHigh.suggestedSellPct, 0);

  const invalidInfinite = calculatePortfolioFit(input(300, {
    decision: 'VENDRE',
    technicalCompositeScore: 25,
    compositeCoveragePct: Number.POSITIVE_INFINITY,
  }));
  assert.equal(invalidInfinite.status, 'unavailable');
  assert.equal(invalidInfinite.suggestedSellPct, 0);

  const invalidNegative = calculatePortfolioFit(input(300, { compositeCoveragePct: -1 }));
  assert.equal(invalidNegative.status, 'unavailable');
});


test('does not use an out-of-range RSI to trigger profit taking', () => {
  const result = calculatePortfolioFit(input(300, {
    decision: 'PRENDRE PROFITS',
    roiPercent: 10,
    rsi14: 150,
  }));
  assert.equal(result.suggestedSellPct, 0);
  assert.match(result.reason, /déclencheur mesuré/);
});
