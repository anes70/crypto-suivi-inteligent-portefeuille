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
