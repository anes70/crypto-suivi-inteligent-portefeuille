import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { AnalyzeTokenPayload } from '../src/types/ai';
import { assessAnalysisDataQuality, validateSpotPriceLevels } from './analyzeRoute';

function payload(): AnalyzeTokenPayload {
  return {
    token: {
      chain: 'base',
      address: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
      symbol: 'TEST',
      name: 'Test Token',
      isNative: false,
      currentPriceUsd: 1,
      balance: 10,
      valueUsd: 10,
      portfolioWeightPct: 1,
    },
    pnl: {
      hasCostBasis: false,
      avgBuyPriceUsd: null,
      costBasisSource: null,
      unrealizedPnlUsd: null,
      roiPercent: null,
      portfolioDailyChangePct: null,
      portfolioWeeklyChangePct: null,
      portfolioMonthlyChangePct: null,
    },
    onchain: {
      liquidityUsd: null,
      volume24hUsd: null,
      fdvUsd: null,
      marketCapUsd: null,
      priceChange1hPct: null,
      priceChange6hPct: null,
      priceChange24hPct: null,
      buys24h: null,
      sells24h: null,
      buyPressurePct: null,
      poolAgeLabel: 'Inconnu',
      poolCount: null,
      dexId: null,
      sector: 'Inconnu',
      riskLevel: 'Inconnu',
      liquidityScore: null,
    },
    technical: {
      timeframe: '1h',
      candleCount: 0,
      globalTrend: null,
      trendReasons: [],
      rsi14: null,
      rsiSignal: null,
      macdHistogram: null,
      macdBias: null,
      ema20: null,
      ema50: null,
      ema200: null,
      sma20: null,
      bollingerUpper: null,
      bollingerLower: null,
      bollingerBandwidthPct: null,
      atrPercent: null,
      supportsUsd: [],
      resistancesUsd: [],
    },
    social: {
      sentimentLabel: null,
      positivePct: null,
      neutralPct: null,
      negativePct: null,
      cgVotesUpPct: null,
      cgVotesDownPct: null,
      watchlistUsers: null,
      buzzIndex: null,
      buzzLabel: null,
      dominantNarrative: null,
      githubStars: null,
      commits4Weeks: null,
      newsCount: null,
      redditCount: null,
      recentHeadlines: [],
    },
  };
}

test('caps model confidence at 25 when all contextual data sections are unavailable', () => {
  const quality = assessAnalysisDataQuality(payload());
  assert.equal(quality.availableSections, 0);
  assert.equal(quality.confidenceCeiling, 25);
  assert.equal(quality.warnings.length, 3);
});

test('caps model confidence at 65 when two of three data sections are available', () => {
  const input = payload();
  input.onchain.liquidityUsd = 125000;
  input.onchain.volume24hUsd = 25000;
  input.technical.candleCount = 50;
  input.technical.rsi14 = 55;
  input.technical.macdHistogram = 0.02;
  input.technical.ema20 = 1.02;

  const quality = assessAnalysisDataQuality(input);
  assert.equal(quality.availableSections, 2);
  assert.equal(quality.confidenceCeiling, 65);
  assert.deepEqual(quality.warnings, ['Données insuffisantes pour la section données sociales.']);
});

test('does not cap confidence when on-chain, technical and social sections are present', () => {
  const input = payload();
  input.onchain.liquidityUsd = 125000;
  input.onchain.volume24hUsd = 25000;
  input.technical.candleCount = 50;
  input.technical.rsi14 = 55;
  input.technical.macdHistogram = 0.02;
  input.technical.ema20 = 1.02;
  input.social.sentimentLabel = 'Neutre';

  const quality = assessAnalysisDataQuality(input);
  assert.equal(quality.availableSections, 3);
  assert.equal(quality.confidenceCeiling, 100);
  assert.deepEqual(quality.warnings, []);
});


test('accepts coherent price levels for a spot position', () => {
  assert.doesNotThrow(() => validateSpotPriceLevels(100, {
    targetPriceUsd: 125,
    takeProfitUsd: 120,
    stopLossUsd: 90,
  }));
});

test('rejects a target or take-profit at or below the reference price', () => {
  assert.throws(() => validateSpotPriceLevels(100, {
    targetPriceUsd: 100,
    takeProfitUsd: 120,
    stopLossUsd: 90,
  }), /cible doit être supérieure/);
  assert.throws(() => validateSpotPriceLevels(100, {
    targetPriceUsd: 125,
    takeProfitUsd: 95,
    stopLossUsd: 90,
  }), /take-profit doit être supérieur/);
});

test('rejects a stop-loss at or above the reference price', () => {
  assert.throws(() => validateSpotPriceLevels(100, {
    targetPriceUsd: 125,
    takeProfitUsd: 120,
    stopLossUsd: 100,
  }), /stop-loss doit être inférieur/);
});


test('does not count buy/sell counts alone as useful on-chain coverage', () => {
  const input = payload();
  input.onchain.buys24h = 0;
  input.onchain.sells24h = 0;
  const quality = assessAnalysisDataQuality(input);
  assert.equal(quality.availableSections, 0);
  assert.equal(quality.confidenceCeiling, 25);
  assert.match(quality.warnings[0], /métriques on-chain/);
});

test('rejects invalid technical and social values when assessing data coverage', () => {
  const input = payload();
  input.onchain.liquidityUsd = 1000;
  input.onchain.volume24hUsd = 500;
  input.technical.candleCount = 50;
  input.technical.rsi14 = 150;
  input.technical.ema20 = -1;
  input.technical.ema50 = -1;
  input.technical.ema200 = -1;
  input.technical.macdHistogram = 0.1;
  input.social.sentimentLabel = '   ';
  input.social.watchlistUsers = -5;

  const quality = assessAnalysisDataQuality(input);
  assert.equal(quality.availableSections, 1);
  assert.equal(quality.confidenceCeiling, 45);
  assert.equal(quality.warnings.length, 2);
});


test('rejects non-finite or non-positive strategic price levels', () => {
  assert.throws(() => validateSpotPriceLevels(100, {
    targetPriceUsd: Number.NaN,
    takeProfitUsd: 120,
    stopLossUsd: 90,
  }), /doit être un nombre positif et fini/);
  assert.throws(() => validateSpotPriceLevels(100, {
    targetPriceUsd: 125,
    takeProfitUsd: Number.POSITIVE_INFINITY,
    stopLossUsd: 90,
  }), /doit être un nombre positif et fini/);
  assert.throws(() => validateSpotPriceLevels(100, {
    targetPriceUsd: 125,
    takeProfitUsd: 120,
    stopLossUsd: 0,
  }), /doit être un nombre positif et fini/);
});
