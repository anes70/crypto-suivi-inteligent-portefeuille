import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { AnalyzeTokenPayload } from '../src/types/ai';
import { AiProviderHttpError, assessAnalysisDataQuality, assessAnalysisSourceFreshness, sanitizeGeminiError, shouldFallbackFromGroq, validateSpotPriceLevels } from './analyzeRoute';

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



test('sanitizes Gemini authentication, quota and upstream errors without echoing provider bodies', () => {
  const authError = sanitizeGeminiError({ status: 401, message: 'secret provider response body' });
  assert.match(authError.message, /Clé Gemini refusée/);
  assert.doesNotMatch(authError.message, /secret provider response body/);

  const quotaError = sanitizeGeminiError({ status: 429, message: 'private quota details' });
  assert.match(quotaError.message, /quota Gemini atteint/);
  assert.doesNotMatch(quotaError.message, /private quota details/);

  const upstreamError = sanitizeGeminiError({ status: 503, message: 'internal stack trace' });
  assert.match(upstreamError.message, /indisponibilité temporaire/);
  assert.doesNotMatch(upstreamError.message, /internal stack trace/);
});

test('does not retry Groq authentication or request errors through Gemini', () => {
  assert.equal(shouldFallbackFromGroq(new AiProviderHttpError('Groq', 401, 'clé refusée')), false);
  assert.equal(shouldFallbackFromGroq(new AiProviderHttpError('Groq', 403, 'accès refusé')), false);
  assert.equal(shouldFallbackFromGroq(new AiProviderHttpError('Groq', 400, 'requête invalide')), false);
});

test('allows Groq fallback for throttling, temporary upstream failures and network errors', () => {
  assert.equal(shouldFallbackFromGroq(new AiProviderHttpError('Groq', 408, 'timeout')), true);
  assert.equal(shouldFallbackFromGroq(new AiProviderHttpError('Groq', 429, 'rate limited')), true);
  assert.equal(shouldFallbackFromGroq(new AiProviderHttpError('Groq', 503, 'unavailable')), true);
  assert.equal(shouldFallbackFromGroq(new TypeError('network failure')), true);
});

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

test('classifies on-chain, technical candle and social timestamps independently', () => {
  const input = payload();
  const now = 1_800_000_000_000;
  input.dataFreshness = {
    onchainFetchedAt: now - 60_000,
    technicalLastCandleAt: (now - 3_600_000) / 1000,
    socialFetchedAt: now - 2 * 60 * 60_000,
  };
  const freshness = assessAnalysisSourceFreshness(input, now);
  assert.deepEqual(freshness.map((item) => item.status), ['fresh', 'fresh', 'fresh']);
});

test('excludes stale source sections and lowers the confidence ceiling', () => {
  const input = payload();
  const now = 1_800_000_000_000;
  input.onchain.liquidityUsd = 125000;
  input.onchain.volume24hUsd = 25000;
  input.technical.candleCount = 50;
  input.technical.rsi14 = 55;
  input.technical.macdHistogram = 0.02;
  input.technical.ema20 = 1.02;
  input.social.sentimentLabel = 'Neutre';
  input.dataFreshness = {
    onchainFetchedAt: now - 20 * 60_000,
    technicalLastCandleAt: (now - 60_000) / 1000,
    socialFetchedAt: now - 60_000,
  };
  const quality = assessAnalysisDataQuality(input, now);
  assert.equal(quality.availableSections, 2);
  assert.equal(quality.confidenceCeiling, 45);
  assert.ok(quality.warnings.some((warning) => warning.includes('Source trop ancienne')));
});

test('caps confidence when source timestamps are missing or invalid', () => {
  const input = payload();
  const now = 1_800_000_000_000;
  input.onchain.liquidityUsd = 125000;
  input.onchain.volume24hUsd = 25000;
  input.technical.candleCount = 50;
  input.technical.rsi14 = 55;
  input.technical.macdHistogram = 0.02;
  input.technical.ema20 = 1.02;
  input.social.sentimentLabel = 'Neutre';
  input.dataFreshness = {
    onchainFetchedAt: null,
    technicalLastCandleAt: now + 5 * 60_000,
    socialFetchedAt: null,
  };
  const quality = assessAnalysisDataQuality(input, now);
  assert.equal(quality.confidenceCeiling, 45);
  assert.ok(quality.warnings.some((warning) => warning.includes('Fraîcheur inconnue')));
  assert.ok(quality.warnings.some((warning) => warning.includes('Horodatage invalide')));
});
