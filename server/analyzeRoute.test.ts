import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { AnalyzeTokenPayload } from '../src/types/ai';
import { assessAnalysisDataQuality, assessAnalysisSourceFreshness, calibrateSpotPriceLevels, coherentZones, sanitizeAiReasoningText, validateSpotPriceLevels } from './analyzeRoute';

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

test('widens tight strategic levels when ATR and asset risk require more room', () => {
  const result = calibrateSpotPriceLevels(100, {
    targetPriceUsd: 101.7,
    takeProfitUsd: 102.7,
    stopLossUsd: 97.6,
  }, {
    atrPercent: 1.5,
    timeframe: '1H',
    sector: 'DeFi / DEX',
    riskLevel: 'Élevé',
    horizon: 'Moyen terme',
  });
  assert.ok(result.levels.stopLossUsd < 97.6);
  assert.ok(result.levels.targetPriceUsd > 101.7);
  assert.ok(result.levels.takeProfitUsd > result.levels.targetPriceUsd);
  assert.equal(result.calibration?.adjusted, true);
  assert.equal(result.calibration?.timeframe, '1H');
});

test('keeps the model levels unchanged when ATR is unavailable', () => {
  const levels = { targetPriceUsd: 102, takeProfitUsd: 105, stopLossUsd: 97 };
  const result = calibrateSpotPriceLevels(100, levels, {
    atrPercent: null,
    timeframe: '1H',
    sector: 'Actif Majeur / L1-L2',
    riskLevel: 'Faible',
    horizon: 'Court terme',
  });
  assert.deepEqual(result.levels, levels);
  assert.equal(result.calibration, null);
});

test('uses a smaller volatility floor for stablecoins than volatile micro-caps', () => {
  const levels = { targetPriceUsd: 100.1, takeProfitUsd: 100.2, stopLossUsd: 99.9 };
  const stable = calibrateSpotPriceLevels(100, levels, {
    atrPercent: 0.1, timeframe: '1H', sector: 'Stablecoin', riskLevel: 'Faible', horizon: 'Court terme',
  });
  const micro = calibrateSpotPriceLevels(100, levels, {
    atrPercent: 0.1, timeframe: '1H', sector: 'Micro-Cap / Volatil', riskLevel: 'Élevé', horizon: 'Court terme',
  });
  assert.ok((micro.calibration?.stopLossDistancePct ?? 0) > (stable.calibration?.stopLossDistancePct ?? 0));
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

test('keeps a mid-cap daily stop proportionate and places the zones around it', () => {
  const { levels } = calibrateSpotPriceLevels(100, { targetPriceUsd: 103, takeProfitUsd: 105, stopLossUsd: 97 }, {
    atrPercent: 11.57, timeframe: '1D', sector: 'Écosystème / Mid-Cap', riskLevel: 'Faible', horizon: 'Moyen terme',
  });
  assert.ok(levels.stopLossUsd > 80 && levels.stopLossUsd < 85);
  assert.ok((levels.targetPriceUsd - 100) >= 1.49 * (100 - levels.stopLossUsd));
  const zones = coherentZones(100, levels.stopLossUsd, { minUsd: 98, maxUsd: 100 });
  assert.equal(zones.dangerZone.minUsd, levels.stopLossUsd);
  assert.ok(zones.dangerZone.maxUsd < zones.idealBuyZone.minUsd);
});


test('clamps a model buy zone that sits entirely above the current price', () => {
  const zones = coherentZones(100, 90, { minUsd: 110, maxUsd: 130 });
  assert.ok(zones.idealBuyZone.maxUsd <= 100, 'the stored buy zone must never exceed the reference price');
  assert.ok(zones.idealBuyZone.minUsd <= zones.idealBuyZone.maxUsd);
  assert.ok(zones.dangerZone.maxUsd < zones.idealBuyZone.minUsd);
});

test('bounds a partially overlapping buy zone under the current price', () => {
  const zones = coherentZones(100, 90, { minUsd: 80, maxUsd: 130 });
  assert.ok(zones.idealBuyZone.maxUsd <= 100);
  assert.ok(zones.idealBuyZone.minUsd >= 90 * 1.03);
  assert.ok(zones.dangerZone.maxUsd < zones.idealBuyZone.minUsd);
});

test('keeps a coherent model buy zone unchanged under the current price', () => {
  const zones = coherentZones(100, 90, { minUsd: 80, maxUsd: 95 });
  assert.ok(Math.abs(zones.idealBuyZone.minUsd - 90 * 1.03) < 1e-9);
  assert.equal(zones.idealBuyZone.maxUsd, 95);
  assert.ok(zones.dangerZone.maxUsd < zones.idealBuyZone.minUsd);
});

test('keeps zones coherent when the stop sits very close to the price', () => {
  const zones = coherentZones(100, 99.4, { minUsd: 97, maxUsd: 99 });
  assert.ok(zones.idealBuyZone.maxUsd <= 100);
  assert.ok(zones.idealBuyZone.minUsd <= zones.idealBuyZone.maxUsd);
  assert.ok(zones.dangerZone.maxUsd < zones.idealBuyZone.minUsd);
});

test('rewrites internal field names into readable French reasoning', () => {
  const result = sanitizeAiReasoningText(
    'globalTrend baissière ; unrealizedPnlUsd de -12 ; avgBuyPriceUsd de 10.'
  );
  assert.match(result, /tendance générale/);
  assert.match(result, /plus-value ou perte latente en dollars/);
  assert.match(result, /prix moyen d’achat en dollars/);
  assert.doesNotMatch(result, /globalTrend|unrealizedPnlUsd|avgBuyPriceUsd/);
});
