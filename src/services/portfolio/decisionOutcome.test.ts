import test from 'node:test';
import assert from 'node:assert/strict';
import type { AiTokenAnalysis } from '../../types/ai';
import {
  evaluateDecisionOutcome,
  recordDecisionPriceObservation,
} from './decisionOutcome';

function analysis(decision: AiTokenAnalysis['decision'] = 'RENFORCER'): AiTokenAnalysis {
  return {
    id: 'analysis-1',
    decision,
    summary: 'Test',
    scores: {
      confidence: 70,
      risk: 30,
      potential: 75,
      reinforcementStrength: 60,
      horizon: 'Moyen terme',
    },
    priceLevels: {
      targetPriceUsd: 120,
      takeProfitUsd: 130,
      stopLossUsd: 90,
      idealBuyZone: { minUsd: 95, maxUsd: 100 },
      dangerZone: { minUsd: 80, maxUsd: 90 },
    },
    reasoning: [],
    provider: 'groq',
    model: 'test',
    generatedAt: 1_000,
    priceAtAnalysisUsd: 100,
  };
}

test('records valid later observations and keeps only the newest sample per minute', () => {
  const first = recordDecisionPriceObservation(analysis(), 102, 61_000);
  const replaced = recordDecisionPriceObservation(first, 103, 62_000);
  assert.equal(replaced.outcomeObservations?.length, 1);
  assert.equal(replaced.outcomeObservations?.[0].priceUsd, 103);
  assert.equal(replaced.outcomeObservations?.[0].source, 'manual');
});

test('preserves a manual quote when a timeframe reload supplies an OHLCV close in the same minute', () => {
  const manual = recordDecisionPriceObservation(analysis(), 104.25, 61_500, 'manual');
  const afterTimeframeChange = recordDecisionPriceObservation(manual, 104.1, 61_900, 'ohlcv');

  assert.equal(afterTimeframeChange.outcomeObservations?.length, 1);
  assert.deepEqual(afterTimeframeChange.outcomeObservations?.[0], {
    observedAt: 61_500,
    priceUsd: 104.25,
    source: 'manual',
  });
});

test('rejects invalid prices and observations before analysis time', () => {
  assert.throws(() => recordDecisionPriceObservation(analysis(), 0, 2_000));
  assert.throws(() => recordDecisionPriceObservation(analysis(), 101, 999));
});

test('RENFORCER is aligned with a rise and opposed to a fall beyond the neutral band', () => {
  const item = analysis('RENFORCER');
  assert.equal(evaluateDecisionOutcome(item, { observedAt: 3_000, priceUsd: 105 }).status, 'aligned');
  assert.equal(evaluateDecisionOutcome(item, { observedAt: 3_000, priceUsd: 95 }).status, 'opposed');
});

test('sell-like decisions are aligned with a fall', () => {
  for (const decision of ['VENDRE', 'PRENDRE PROFITS', 'ÉVITER'] as const) {
    assert.equal(
      evaluateDecisionOutcome(analysis(decision), { observedAt: 3_000, priceUsd: 95 }).status,
      'aligned'
    );
  }
});

test('hold and wait decisions are not assigned a directional success score', () => {
  assert.equal(
    evaluateDecisionOutcome(analysis('CONSERVER'), { observedAt: 3_000, priceUsd: 110 }).status,
    'not_directional'
  );
  assert.equal(
    evaluateDecisionOutcome(analysis('ATTENDRE'), { observedAt: 3_000, priceUsd: 90 }).status,
    'not_directional'
  );
});

test('small moves are neutral and time elapsed is reported', () => {
  const result = evaluateDecisionOutcome(
    analysis(),
    { observedAt: 61_000, priceUsd: 100.5 }
  );
  assert.equal(result.status, 'neutral');
  assert.equal(result.elapsedMs, 60_000);
});

test('future-invalid observations cannot be used to grade a decision', () => {
  assert.equal(
    evaluateDecisionOutcome(analysis(), { observedAt: 999, priceUsd: 110 }).status,
    'invalid'
  );
});


test('reconstructs only completed candles whose close is after the decision', async () => {
  const { collectCompletedCandleObservations } = await import('./decisionOutcome');
  const item = analysis();
  const result = collectCompletedCandleObservations(item, [
    { time: 0, open: 100, high: 110, low: 90, close: 101, volume: 1 },
    { time: 60, open: 100, high: 110, low: 90, close: 103, volume: 1 },
    { time: 120, open: 100, high: 110, low: 90, close: 0, volume: 1 },
  ], '15m', 1_000_000);
  assert.deepEqual(result, [
    { observedAt: 900_000, priceUsd: 101, source: 'ohlcv' },
    { observedAt: 960_000, priceUsd: 103, source: 'ohlcv' },
  ]);
});

test('does not use a candle close that has not happened yet or invalid timestamps', async () => {
  const { collectCompletedCandleObservations } = await import('./decisionOutcome');
  const result = collectCompletedCandleObservations(analysis(), [
    { time: 100, open: 1, high: 2, low: 1, close: 1.5, volume: 1 },
    { time: Number.NaN, open: 1, high: 2, low: 1, close: 1.5, volume: 1 },
  ], '1H', 200_000);
  assert.equal(result.length, 0);
});


test('selects fixed 1h, 24h and 7d checkpoints only within their tolerance windows', async () => {
  const { collectDecisionCheckpoints } = await import('./decisionOutcome');
  const item = analysis();
  const checkpoints = collectDecisionCheckpoints(item, [
    { observedAt: item.generatedAt + 60 * 60_000 + 5 * 60_000, priceUsd: 101 },
    { observedAt: item.generatedAt + 24 * 60 * 60_000 + 60 * 60_000, priceUsd: 102 },
    { observedAt: item.generatedAt + 7 * 24 * 60 * 60_000 + 13 * 60 * 60_000, priceUsd: 103 },
  ], item.generatedAt + 8 * 24 * 60 * 60_000);
  assert.deepEqual(checkpoints.map((item) => item.observation?.priceUsd ?? null), [101, 102, null]);
});

test('checkpoint selection chooses the closest observation and rejects samples outside tolerance', async () => {
  const { collectDecisionCheckpoints } = await import('./decisionOutcome');
  const item = analysis();
  const target = item.generatedAt + 60 * 60_000;
  const checkpoints = collectDecisionCheckpoints(item, [
    { observedAt: target - 20 * 60_000, priceUsd: 90 },
    { observedAt: target + 8 * 60_000, priceUsd: 100.5, source: 'manual' },
    { observedAt: target + 9 * 60_000, priceUsd: 101, source: 'ohlcv' },
    { observedAt: target + 25 * 60_000, priceUsd: 102 },
  ], target + 30 * 60_000);
  assert.equal(checkpoints[0].observation?.priceUsd, 100.5);
  assert.equal(checkpoints[0].observation?.observedAt, target + 8 * 60_000);
  assert.equal(checkpoints[0].observation?.source, 'manual');
});

test('future fixed checkpoints remain pending and missing past checkpoints stay empty', async () => {
  const { collectDecisionCheckpoints } = await import('./decisionOutcome');
  const item = analysis();
  const checkpoints = collectDecisionCheckpoints(item, [], item.generatedAt + 2 * 60 * 60_000);
  assert.deepEqual(checkpoints.map((item) => item.observation), [null, null, null]);
  assert.equal(checkpoints[0].targetAt, item.generatedAt + 60 * 60_000);
  assert.equal(checkpoints[2].horizon, '7d');
});


test('keeps an existing checkpoint when the newly loaded chart window has no matching candle', async () => {
  const { collectDecisionCheckpoints, mergeDecisionCheckpoints } = await import('./decisionOutcome');
  const item = analysis();
  const previous = collectDecisionCheckpoints(item, [
    { observedAt: item.generatedAt + 60 * 60_000 + 2 * 60_000, priceUsd: 111 },
  ], item.generatedAt + 2 * 60 * 60_000);
  const next = collectDecisionCheckpoints(item, [], item.generatedAt + 2 * 60 * 60_000);
  const merged = mergeDecisionCheckpoints(previous, next);
  assert.equal(merged[0].observation?.priceUsd, 111);
});
