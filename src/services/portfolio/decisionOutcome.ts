import type { AiDecision, AiDecisionCheckpoint, AiTokenAnalysis } from '../../types/ai';
import type { OhlcvCandle } from '../../types/onchain';

export interface AiDecisionPriceObservation {
  observedAt: number;
  priceUsd: number;
  source?: 'manual' | 'ohlcv';
}

export type DecisionOutcomeStatus =
  | 'aligned'
  | 'opposed'
  | 'neutral'
  | 'not_directional'
  | 'invalid';

export interface DecisionOutcome {
  status: DecisionOutcomeStatus;
  returnPct: number;
  elapsedMs: number;
  explanation: string;
}

const MAX_OBSERVATIONS_PER_ANALYSIS = 20;
const DEDUPE_WINDOW_MS = 60_000;

export function recordDecisionPriceObservation(
  analysis: AiTokenAnalysis,
  priceUsd: number,
  observedAt = Date.now(),
  source: 'manual' | 'ohlcv' = 'manual'
): AiTokenAnalysis {
  if (!Number.isFinite(priceUsd) || priceUsd <= 0) {
    throw new Error('Le cours observé doit être un nombre positif valide.');
  }
  if (!Number.isFinite(observedAt) || observedAt < analysis.generatedAt) {
    throw new Error('La date d’observation doit être postérieure à l’analyse.');
  }

  const observations = Array.isArray(analysis.outcomeObservations)
    ? analysis.outcomeObservations.filter((item) =>
        Number.isFinite(item.observedAt) &&
        Number.isFinite(item.priceUsd) &&
        item.priceUsd > 0
      )
    : [];
  const minuteBucket = Math.floor(observedAt / DEDUPE_WINDOW_MS);
  const sameMinute = observations.filter(
    (item) => Math.floor(item.observedAt / DEDUPE_WINDOW_MS) === minuteBucket
  );
  // Switching chart timeframes can reload a candle close in the same minute as
  // a manually captured quote. Keep the more precise manual sample in that case.
  const existingManual = sameMinute.find((item) => item.source === 'manual');
  const incomingObservation =
    source === 'ohlcv' && existingManual
      ? existingManual
      : { observedAt, priceUsd, source };
  const next = [
    ...observations.filter(
      (item) => Math.floor(item.observedAt / DEDUPE_WINDOW_MS) !== minuteBucket
    ),
    incomingObservation,
  ]
    .sort((a, b) => a.observedAt - b.observedAt)
    .slice(-MAX_OBSERVATIONS_PER_ANALYSIS);

  return { ...analysis, outcomeObservations: next };
}

/**
 * Compares a later price with the price at analysis time.
 * This is a directional observation, not a portfolio PnL simulation or proof
 * that the AI caused a profitable trade.
 */
export function evaluateDecisionOutcome(
  analysis: AiTokenAnalysis,
  observation: AiDecisionPriceObservation,
  neutralBandPct = 1
): DecisionOutcome {
  const valid =
    Number.isFinite(analysis.priceAtAnalysisUsd) &&
    analysis.priceAtAnalysisUsd > 0 &&
    Number.isFinite(observation.priceUsd) &&
    observation.priceUsd > 0 &&
    Number.isFinite(analysis.generatedAt) &&
    Number.isFinite(observation.observedAt) &&
    observation.observedAt >= analysis.generatedAt &&
    Number.isFinite(neutralBandPct) &&
    neutralBandPct >= 0;

  if (!valid) {
    return {
      status: 'invalid',
      returnPct: 0,
      elapsedMs: 0,
      explanation: 'Observation invalide ou antérieure à la décision.',
    };
  }

  const returnPct =
    ((observation.priceUsd - analysis.priceAtAnalysisUsd) /
      analysis.priceAtAnalysisUsd) *
    100;
  const elapsedMs = observation.observedAt - analysis.generatedAt;

  if (Math.abs(returnPct) <= neutralBandPct) {
    return {
      status: 'neutral',
      returnPct,
      elapsedMs,
      explanation: 'Variation faible : aucun signal directionnel net.',
    };
  }

  let direction: 'buy' | 'sell' | null = null;
  const decision: AiDecision = analysis.decision;
  if (decision === 'RENFORCER') direction = 'buy';
  if (decision === 'VENDRE' || decision === 'PRENDRE PROFITS' || decision === 'ÉVITER') {
    direction = 'sell';
  }

  if (!direction) {
    return {
      status: 'not_directional',
      returnPct,
      elapsedMs,
      explanation: 'Cette décision n’est pas évaluée comme un signal directionnel.',
    };
  }

  const movedUp = returnPct > 0;
  const aligned = direction === 'buy' ? movedUp : !movedUp;
  return {
    status: aligned ? 'aligned' : 'opposed',
    returnPct,
    elapsedMs,
    explanation: aligned
      ? 'Le mouvement observé va dans le sens directionnel de la décision.'
      : 'Le mouvement observé va à l’encontre du sens directionnel de la décision.',
  };
}


/**
 * Reconstructs only completed OHLCV candle closes strictly after an AI decision.
 * GeckoTerminal candle timestamps are Unix seconds marking candle open; the
 * close is considered observable only at open + timeframe duration.
 */
export function collectCompletedCandleObservations(
  analysis: AiTokenAnalysis,
  candles: OhlcvCandle[],
  timeframe: '15m' | '1H' | '4H' | '1D',
  now = Date.now()
): AiDecisionPriceObservation[] {
  const durationMs = {
    '15m': 15 * 60_000,
    '1H': 60 * 60_000,
    '4H': 4 * 60 * 60_000,
    '1D': 24 * 60 * 60_000,
  }[timeframe];

  if (!Number.isFinite(analysis.generatedAt) || !Number.isFinite(now)) return [];

  const observations = new Map<number, AiDecisionPriceObservation>();
  for (const candle of candles) {
    if (
      !Number.isFinite(candle.time) ||
      !Number.isFinite(candle.close) ||
      candle.close <= 0
    ) continue;

    const candleCloseAt = candle.time * 1000 + durationMs;
    if (
      !Number.isFinite(candleCloseAt) ||
      candleCloseAt <= analysis.generatedAt ||
      candleCloseAt > now
    ) continue;

    observations.set(candleCloseAt, {
      observedAt: candleCloseAt,
      priceUsd: candle.close,
      source: 'ohlcv',
    });
  }

  return Array.from(observations.values()).sort((a, b) => a.observedAt - b.observedAt);
}


export type DecisionCheckpointHorizon = '1h' | '24h' | '7d';

const CHECKPOINTS: Array<{ horizon: DecisionCheckpointHorizon; elapsedMs: number; toleranceMs: number }> = [
  { horizon: '1h', elapsedMs: 60 * 60_000, toleranceMs: 20 * 60_000 },
  { horizon: '24h', elapsedMs: 24 * 60 * 60_000, toleranceMs: 3 * 60 * 60_000 },
  { horizon: '7d', elapsedMs: 7 * 24 * 60 * 60_000, toleranceMs: 12 * 60 * 60_000 },
];

/**
 * Selects the closest completed candle close to fixed post-decision horizons.
 * A missing checkpoint stays null: it is not interpolated or fabricated.
 */
export function collectDecisionCheckpoints(
  analysis: AiTokenAnalysis,
  observations: AiDecisionPriceObservation[],
  now = Date.now()
): Array<{ horizon: DecisionCheckpointHorizon; targetAt: number; observation: AiDecisionPriceObservation | null }> {
  if (!Number.isFinite(analysis.generatedAt) || !Number.isFinite(now)) return [];

  return CHECKPOINTS.map(({ horizon, elapsedMs, toleranceMs }) => {
    const targetAt = analysis.generatedAt + elapsedMs;
    if (now < targetAt) return { horizon, targetAt, observation: null };

    const closest = observations
      .filter((item) =>
        Number.isFinite(item.observedAt) &&
        Number.isFinite(item.priceUsd) &&
        item.priceUsd > 0 &&
        item.observedAt >= analysis.generatedAt &&
        item.observedAt <= now
      )
      .reduce<AiDecisionPriceObservation | null>((best, item) => {
        if (Math.abs(item.observedAt - targetAt) > toleranceMs) return best;
        if (!best || Math.abs(item.observedAt - targetAt) < Math.abs(best.observedAt - targetAt)) return item;
        return best;
      }, null);

    return { horizon, targetAt, observation: closest };
  });
}


/** Keeps the best previously recorded checkpoint when a later chart window omits it. */
export function mergeDecisionCheckpoints(
  previous: AiDecisionCheckpoint[] | undefined,
  incoming: AiDecisionCheckpoint[]
): AiDecisionCheckpoint[] {
  return incoming.map((candidate) => {
    const saved = previous?.find((item) => item.horizon === candidate.horizon);
    if (!saved?.observation) return candidate;
    if (!candidate.observation) return saved;
    const savedDistance = Math.abs(saved.observation.observedAt - candidate.targetAt);
    const candidateDistance = Math.abs(candidate.observation.observedAt - candidate.targetAt);
    return savedDistance <= candidateDistance ? saved : candidate;
  });
}
