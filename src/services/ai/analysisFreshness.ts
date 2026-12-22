import type { AiTokenAnalysis } from '../../types/ai';

export interface AiAnalysisFreshness {
  fresh: boolean;
  ageMs: number | null;
  priceDriftPct: number | null;
  reason: string | null;
}

const DEFAULT_MAX_AGE_MS = 30 * 60 * 1000;
const DEFAULT_MAX_PRICE_DRIFT_PCT = 5;
const MAX_FUTURE_CLOCK_SKEW_MS = 60 * 1000;

/**
 * Prevents an old AI verdict from driving a current position-size suggestion.
 * This is a conservative freshness guard, not a guarantee that the analysis is accurate.
 */
export function assessAiAnalysisFreshness(
  analysis: Pick<AiTokenAnalysis, 'generatedAt' | 'priceAtAnalysisUsd'>,
  livePriceUsd: number,
  now = Date.now(),
  maxAgeMs = DEFAULT_MAX_AGE_MS,
  maxPriceDriftPct = DEFAULT_MAX_PRICE_DRIFT_PCT
): AiAnalysisFreshness {
  if (
    !Number.isFinite(analysis.generatedAt) ||
    !Number.isFinite(now) ||
    analysis.generatedAt <= 0 ||
    analysis.generatedAt > now + MAX_FUTURE_CLOCK_SKEW_MS
  ) {
    return { fresh: false, ageMs: null, priceDriftPct: null, reason: 'Horodatage de l’analyse invalide.' };
  }

  const ageMs = Math.max(0, now - analysis.generatedAt);
  if (!Number.isFinite(maxAgeMs) || maxAgeMs < 0 || ageMs > maxAgeMs) {
    return { fresh: false, ageMs, priceDriftPct: null, reason: 'L’analyse IA date de plus de 30 minutes. Relance-la avant d’utiliser ses propositions de positionnement.' };
  }

  if (
    !Number.isFinite(analysis.priceAtAnalysisUsd) ||
    analysis.priceAtAnalysisUsd <= 0 ||
    !Number.isFinite(livePriceUsd) ||
    livePriceUsd <= 0
  ) {
    return { fresh: false, ageMs, priceDriftPct: null, reason: 'Prix de référence indisponible : impossible de vérifier si l’analyse est encore pertinente.' };
  }

  const priceDriftPct = Math.abs(
    ((livePriceUsd - analysis.priceAtAnalysisUsd) / analysis.priceAtAnalysisUsd) * 100
  );
  if (!Number.isFinite(priceDriftPct) || priceDriftPct > maxPriceDriftPct) {
    return { fresh: false, ageMs, priceDriftPct, reason: 'Le prix a trop évolué depuis l’analyse. Relance-la avant d’utiliser ses propositions de positionnement.' };
  }

  return { fresh: true, ageMs, priceDriftPct, reason: null };
}
