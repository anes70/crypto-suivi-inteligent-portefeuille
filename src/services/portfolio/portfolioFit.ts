import type { TokenHolding } from '../../types/portfolio';
import { getAssetFamily, sumFamilyValueUsd } from './assetFamily';

export interface PortfolioFitInput {
  holding: Pick<TokenHolding, 'chain' | 'address' | 'priceUsd' | 'valueUsd'>;
  allHoldings: TokenHolding[];
  totalPortfolioUsd: number;
  portfolioDataComplete: boolean;
  walletDataComplete: boolean;
  unpricedTokenCount: number;
  decision: string;
  potentialScore: number;
  riskScore: number;
  confidenceScore: number;
  compositeScore: number | null;
  compositeCoveragePct: number;
  technicalCompositeScore: number | null;
  marketCompositeScore: number | null;
  riskQualityCompositeScore: number | null;
  rsi14: number | null;
  roiPercent: number | null;
  analysisIsFresh: boolean;
  /** Distance to target divided by distance to stop-loss. */
  rewardRiskRatio?: number | null;
}

export interface PortfolioFitResult {
  status: 'unavailable' | 'blocked' | 'eligible';
  currentWeightPct: number | null;
  currentWeightIsUpperBound: boolean;
  suggestedBuyPct: number | null;
  suggestedAmountUsd: number | null;
  currentPositionUsd: number | null;
  suggestedSellPct: number;
  suggestedSellAmountUsd: number;
  maxAssetWeightPct: number;
  reason: string;
}

const MAX_ASSET_WEIGHT_PCT = 50;
const BASE_BUY_ALLOCATION_PCT = 1;
const MIN_COMPOSITE_SCORE_FOR_BUY = 60;
const MIN_COMPOSITE_COVERAGE_PCT_FOR_BUY = 75;

function normalizeAddress(chain: TokenHolding['chain'], address: string): string {
  const trimmed = address.trim();
  return chain === 'solana' ? trimmed : trimmed.toLowerCase();
}

function finiteScore(value: number): boolean {
  return Number.isFinite(value) && value >= 0 && value <= 100;
}

function validRsi(value: number | null): value is number {
  return value !== null && Number.isFinite(value) && value >= 0 && value <= 100;
}

/**
 * Converts an asset-level signal into a portfolio-aware position suggestion.
 * This is a conservative first-pass policy, not a statistically validated strategy.
 */
export function calculatePortfolioFit(input: PortfolioFitInput): PortfolioFitResult {
  const unavailable = (
    reason: string,
    currentWeightPct: number | null = null,
    currentPositionUsd: number | null = null,
    currentWeightIsUpperBound = false,
  ): PortfolioFitResult => ({
    status: 'unavailable',
    currentWeightPct,
    currentWeightIsUpperBound,
    suggestedBuyPct: null,
    suggestedAmountUsd: null,
    currentPositionUsd,
    suggestedSellPct: 0,
    suggestedSellAmountUsd: 0,
    maxAssetWeightPct: MAX_ASSET_WEIGHT_PCT,
    reason,
  });

  if (!input.analysisIsFresh) {
    return unavailable('L’analyse IA est trop ancienne ou le prix a trop évolué. Relance l’analyse avant d’utiliser une proposition de positionnement.');
  }

  if (!input.walletDataComplete) {
    return unavailable('Lecture portefeuille incomplète : au moins un portefeuille n’a pas pu être vérifié. Le poids et le dimensionnement sont masqués pour éviter une estimation trompeuse.');
  }
  if (!Number.isFinite(input.totalPortfolioUsd) || input.totalPortfolioUsd <= 0) {
    return unavailable('Aucune valeur de portefeuille fiable n’est disponible pour calculer un poids.');
  }
  if (input.holding.priceUsd === null || !Number.isFinite(input.holding.priceUsd) || input.holding.priceUsd <= 0) {
    return unavailable('Le cours de cet actif n’est pas fiable : sa valeur de position et son poids ne peuvent pas être calculés.');
  }

  if (
    !finiteScore(input.potentialScore) ||
    !finiteScore(input.riskScore) ||
    !finiteScore(input.confidenceScore)
  ) {
    return unavailable('Les scores nécessaires à la décision ne sont pas valides.');
  }

  if (!Number.isFinite(input.compositeCoveragePct) || input.compositeCoveragePct < 0 || input.compositeCoveragePct > 100) {
    return unavailable('Le pourcentage de couverture des données quantitatives est invalide.');
  }

  const targetAddress = normalizeAddress(input.holding.chain, input.holding.address);
  const assetHoldings = input.allHoldings.filter((item) =>
    item.chain === input.holding.chain &&
    normalizeAddress(item.chain, item.address) === targetAddress
  );
  const assetValueUsd = assetHoldings.reduce((total, item) => {
    if (!Number.isFinite(item.valueUsd) || item.valueUsd <= 0) return total;
    return total + item.valueUsd;
  }, 0);
  const assetPositionHasUnpricedHolding = assetHoldings.some((item) =>
    item.priceUsd === null || !Number.isFinite(item.priceUsd) || item.priceUsd <= 0
  );

  if (!Number.isFinite(assetValueUsd)) {
    return unavailable('La valeur cumulée de cet actif est invalide.');
  }

  if (assetPositionHasUnpricedHolding) {
    return unavailable('Une partie de cette position n’a pas de cours fiable. La valeur connue ne suffit pas à calculer son poids total.', null, assetValueUsd, true);
  }

  const currentWeightPct = (assetValueUsd / input.totalPortfolioUsd) * 100;
  if (!Number.isFinite(currentWeightPct) || currentWeightPct < 0) {
    return unavailable('Impossible de calculer le poids actuel de cet actif.');
  }

  // When unrelated holdings are unpriced (spam, airdrops...), the denominator is a priced
  // subtotal: the weight is an upper bound and 1 % of that subtotal is never more than 1 %
  // of the real total. Both errors are on the cautious side, so sizing stays available.
  const isPartial = !input.portfolioDataComplete || input.unpricedTokenCount > 0;
  const unpricedCount = Math.max(0, Math.floor(input.unpricedTokenCount || 0));
  const partialNote = isPartial
    ? ` Estimation partielle : ${unpricedCount || 'au moins un'} actif(s) sans cours fiable sont exclus du total ; le poids est une borne haute (≤) et le montant d’achat est prudent.`
    : '';

  // Sell sizing is expressed as a percentage of the current position, not of the portfolio.
  // The model's label alone is insufficient: require an independent measurable exit trigger.
  const categoryScores = [
    input.technicalCompositeScore,
    input.marketCompositeScore,
    input.riskQualityCompositeScore,
  ].filter((value): value is number => value !== null && finiteScore(value));
  const weakCategoryCount = categoryScores.filter((value) => value <= 35).length;
  const hasExitCoverage =
    input.compositeCoveragePct >= 50 && categoryScores.length >= 1;
  const hasProfitTakingTrigger =
    (input.roiPercent !== null && Number.isFinite(input.roiPercent) && input.roiPercent >= 20) ||
    (input.roiPercent !== null && Number.isFinite(input.roiPercent) && input.roiPercent > 0 &&
      validRsi(input.rsi14) && input.rsi14 >= 70);

  let suggestedSellPct = 0;
  if (currentWeightPct > 0 && input.confidenceScore >= 60) {
    if (input.decision === 'PRENDRE PROFITS' && hasExitCoverage && hasProfitTakingTrigger) {
      const strongProfitSignal =
        (input.roiPercent !== null && Number.isFinite(input.roiPercent) && input.roiPercent >= 50) ||
        (input.roiPercent !== null && Number.isFinite(input.roiPercent) && input.roiPercent > 0 &&
          validRsi(input.rsi14) && input.rsi14 >= 80);
      suggestedSellPct = strongProfitSignal ? 50 : 25;
    } else if (input.decision === 'VENDRE' && hasExitCoverage && weakCategoryCount >= 1) {
      // A full exit requires at least two independent weak categories and high model confidence.
      suggestedSellPct = weakCategoryCount >= 2 && input.confidenceScore >= 70 ? 100 : 50;
    }
  }
  const suggestedSellAmountUsd = assetValueUsd * (suggestedSellPct / 100);

  // La concentration se juge sur l'exposition totale : SOL + JupSOL = même risque.
  const family = getAssetFamily(
    assetHoldings[0] ?? { chain: input.holding.chain, address: input.holding.address }
  );
  const familyWeightPct = family
    ? (sumFamilyValueUsd(input.allHoldings, family) / input.totalPortfolioUsd) * 100
    : 0;
  const concentrationPct = Math.max(currentWeightPct, familyWeightPct);
  const familyNote = family && familyWeightPct > currentWeightPct + 0.05
    ? ` Exposition totale au ${family} (actifs liés inclus) : ${familyWeightPct.toFixed(1)} %.`
    : '';

  const blocked = (reason: string): PortfolioFitResult => ({
    status: 'blocked',
    currentWeightPct,
    currentWeightIsUpperBound: isPartial,
    suggestedBuyPct: 0,
    suggestedAmountUsd: 0,
    currentPositionUsd: assetValueUsd,
    suggestedSellPct,
    suggestedSellAmountUsd,
    maxAssetWeightPct: MAX_ASSET_WEIGHT_PCT,
    reason: reason + familyNote + partialNote,
  });

  if (input.decision !== 'RENFORCER') {
    if (input.decision === 'PRENDRE PROFITS' && suggestedSellPct === 0) {
      return blocked('La prise de profits proposée par le modèle ne dispose pas d’un déclencheur mesuré suffisant (ROI ≥ 20 % ou RSI ≥ 70 avec un ROI positif). Aucun pourcentage de vente n’est affiché.');
    }
    if (input.decision === 'PRENDRE PROFITS') {
      return blocked('La prise de profits est corroborée par le ROI ou le RSI. Le pourcentage affiché reste une estimation, pas un ordre.');
    }
    if (input.decision === 'VENDRE' && suggestedSellPct === 0) {
      return blocked('Le signal de vente du modèle n’est pas confirmé par les catégories quantitatives disponibles. Aucun pourcentage de vente n’est affiché.');
    }
    if (input.decision === 'VENDRE') {
      return blocked('Le signal de vente est corroboré par au moins un indicateur quantitatif faible. Une sortie totale exige deux catégories faibles et une confiance élevée.');
    }
    if (input.decision === 'CONSERVER' || input.decision === 'ATTENDRE') {
      return blocked('À faire maintenant : ni achat ni vente. Une vente ne serait chiffrée que si une nouvelle analyse conclut à « prendre profits » (avec un gain d’au moins 20 %, ou un RSI ≥ 70 en gain) ou à « vendre » avec des indicateurs faibles.');
    }
    return blocked('Le signal sur cet actif ne justifie pas un renforcement.');
  }
  if (input.potentialScore < 65 || input.confidenceScore < 60) {
    return blocked('Le potentiel ou la confiance estimée est trop faible pour proposer un achat.');
  }
  if (
    input.compositeScore === null ||
    !finiteScore(input.compositeScore) ||
    !Number.isFinite(input.compositeCoveragePct) ||
    input.compositeCoveragePct < MIN_COMPOSITE_COVERAGE_PCT_FOR_BUY
  ) {
    return blocked('Le score quantitatif global ou sa couverture de données est insuffisant pour proposer un renforcement.');
  }
  if (
    input.technicalCompositeScore === null ||
    !finiteScore(input.technicalCompositeScore) ||
    input.technicalCompositeScore < 55 ||
    input.marketCompositeScore === null ||
    !finiteScore(input.marketCompositeScore) ||
    input.marketCompositeScore < 55 ||
    input.riskQualityCompositeScore === null ||
    !finiteScore(input.riskQualityCompositeScore) ||
    input.riskQualityCompositeScore < 45
  ) {
    return blocked('Les signaux techniques, de marché et de qualité du risque ne sont pas tous suffisamment favorables pour renforcer.');
  }
  if (input.compositeScore < MIN_COMPOSITE_SCORE_FOR_BUY) {
    return blocked('Le score quantitatif multi-facteurs est trop faible pour proposer un renforcement.');
  }
  if (input.riskScore > 65) {
    return blocked('Le risque estimé est trop élevé pour proposer un renforcement.');
  }
  if (input.rewardRiskRatio !== undefined && input.rewardRiskRatio !== null && input.rewardRiskRatio < 1) {
    return blocked('La cible est plus proche que le stop-loss : le risque dépasse le gain visé. Aucun achat n’est proposé.');
  }
  if (concentrationPct >= MAX_ASSET_WEIGHT_PCT) {
    return blocked('Cet actif (actifs liés inclus) représente déjà au moins 50 % du portefeuille : renforcer augmenterait trop sa concentration.');
  }

  // Risk between 45 and 65 progressively reduces the default 1% portfolio allocation.
  const riskFactor =
    input.riskScore <= 45 ? 1 : Math.max(0, (65 - input.riskScore) / 20);
  const remainingCapacityPct = MAX_ASSET_WEIGHT_PCT - concentrationPct;
  const compositeFactor = input.compositeScore < 70 ? 0.5 : 1;
  const suggestedBuyPct = Math.max(
    0,
    Math.min(BASE_BUY_ALLOCATION_PCT * riskFactor * compositeFactor, remainingCapacityPct)
  );
  const suggestedAmountUsd = (input.totalPortfolioUsd * suggestedBuyPct) / 100;

  if (suggestedBuyPct <= 0 || !Number.isFinite(suggestedAmountUsd)) {
    return blocked('La limite de concentration ne laisse pas de marge de renforcement.');
  }

  return {
    status: 'eligible',
    currentWeightPct,
    currentWeightIsUpperBound: isPartial,
    suggestedBuyPct,
    suggestedAmountUsd,
    currentPositionUsd: assetValueUsd,
    suggestedSellPct,
    suggestedSellAmountUsd,
    maxAssetWeightPct: MAX_ASSET_WEIGHT_PCT,
    reason:
      (concentrationPct >= 40
        ? 'Les signaux sont favorables, mais la position approche déjà la limite de concentration.'
        : input.compositeScore < 70
          ? 'Les signaux sont suffisamment favorables, mais le score composite modéré réduit la taille indicative du renforcement.'
          : 'Les signaux IA et le score quantitatif multi-facteurs sont favorables ; le poids actuel laisse une marge de renforcement.') + familyNote + partialNote,
  };
}
