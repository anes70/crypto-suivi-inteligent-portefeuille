import type { TokenHolding } from '../../types/portfolio';

export interface PortfolioFitInput {
  holding: Pick<TokenHolding, 'chain' | 'address'>;
  allHoldings: TokenHolding[];
  totalPortfolioUsd: number;
  portfolioDataComplete: boolean;
  decision: string;
  potentialScore: number;
  riskScore: number;
  confidenceScore: number;
}

export interface PortfolioFitResult {
  status: 'unavailable' | 'blocked' | 'eligible';
  currentWeightPct: number | null;
  suggestedBuyPct: number;
  suggestedAmountUsd: number;
  currentPositionUsd: number;
  suggestedSellPct: number;
  suggestedSellAmountUsd: number;
  maxAssetWeightPct: number;
  reason: string;
}

const MAX_ASSET_WEIGHT_PCT = 50;
const BASE_BUY_ALLOCATION_PCT = 1;

function normalizeAddress(chain: TokenHolding['chain'], address: string): string {
  const trimmed = address.trim();
  return chain === 'solana' ? trimmed : trimmed.toLowerCase();
}

function finiteScore(value: number): boolean {
  return Number.isFinite(value) && value >= 0 && value <= 100;
}

/**
 * Converts an asset-level signal into a portfolio-aware position suggestion.
 * This is a conservative first-pass policy, not a statistically validated strategy.
 */
export function calculatePortfolioFit(input: PortfolioFitInput): PortfolioFitResult {
  const unavailable = (reason: string): PortfolioFitResult => ({
    status: 'unavailable',
    currentWeightPct: null,
    suggestedBuyPct: 0,
    suggestedAmountUsd: 0,
    currentPositionUsd: 0,
    suggestedSellPct: 0,
    suggestedSellAmountUsd: 0,
    maxAssetWeightPct: MAX_ASSET_WEIGHT_PCT,
    reason,
  });

  if (
    !Number.isFinite(input.totalPortfolioUsd) ||
    input.totalPortfolioUsd <= 0 ||
    !input.portfolioDataComplete
  ) {
    return unavailable('La valeur ou la composition du portefeuille est incomplète.');
  }

  if (
    !finiteScore(input.potentialScore) ||
    !finiteScore(input.riskScore) ||
    !finiteScore(input.confidenceScore)
  ) {
    return unavailable('Les scores nécessaires à la décision ne sont pas valides.');
  }

  const targetAddress = normalizeAddress(input.holding.chain, input.holding.address);
  const assetValueUsd = input.allHoldings.reduce((total, item) => {
    if (
      item.chain !== input.holding.chain ||
      normalizeAddress(item.chain, item.address) !== targetAddress ||
      !Number.isFinite(item.valueUsd) ||
      item.valueUsd <= 0
    ) {
      return total;
    }
    return total + item.valueUsd;
  }, 0);

  if (!Number.isFinite(assetValueUsd)) {
    return unavailable('La valeur cumulée de cet actif est invalide.');
  }

  const currentWeightPct = (assetValueUsd / input.totalPortfolioUsd) * 100;
  if (!Number.isFinite(currentWeightPct) || currentWeightPct < 0) {
    return unavailable('Impossible de calculer le poids actuel de cet actif.');
  }

  // Sell sizing is expressed as a percentage of the current position, not of the portfolio.
  // These conservative first-pass rules require a minimum confidence score.
  let suggestedSellPct = 0;
  if (currentWeightPct > 0 && input.confidenceScore >= 60) {
    if (input.decision === 'PRENDRE PROFITS') {
      suggestedSellPct = input.riskScore >= 75 ? 50 : 25;
    } else if (input.decision === 'VENDRE') {
      suggestedSellPct =
        input.riskScore >= 80 && input.confidenceScore >= 70 ? 100 : 50;
    }
  }
  const suggestedSellAmountUsd = assetValueUsd * (suggestedSellPct / 100);

  const blocked = (reason: string): PortfolioFitResult => ({
    status: 'blocked',
    currentWeightPct,
    suggestedBuyPct: 0,
    suggestedAmountUsd: 0,
    currentPositionUsd: assetValueUsd,
    suggestedSellPct: 0,
    suggestedSellAmountUsd: 0,
    maxAssetWeightPct: MAX_ASSET_WEIGHT_PCT,
    reason,
  });

  if (input.decision !== 'RENFORCER') {
    return blocked('Le signal sur cet actif ne justifie pas un renforcement.');
  }
  if (input.potentialScore < 65 || input.confidenceScore < 60) {
    return blocked('Le potentiel ou la confiance estimée est trop faible pour proposer un achat.');
  }
  if (input.riskScore > 65) {
    return blocked('Le risque estimé est trop élevé pour proposer un renforcement.');
  }
  if (currentWeightPct >= MAX_ASSET_WEIGHT_PCT) {
    return blocked('Cet actif représente déjà au moins 50 % du portefeuille : renforcer augmenterait trop sa concentration.');
  }

  // Risk between 45 and 65 progressively reduces the default 1% portfolio allocation.
  const riskFactor =
    input.riskScore <= 45 ? 1 : Math.max(0, (65 - input.riskScore) / 20);
  const remainingCapacityPct = MAX_ASSET_WEIGHT_PCT - currentWeightPct;
  const suggestedBuyPct = Math.max(
    0,
    Math.min(BASE_BUY_ALLOCATION_PCT * riskFactor, remainingCapacityPct)
  );
  const suggestedAmountUsd = (input.totalPortfolioUsd * suggestedBuyPct) / 100;

  if (suggestedBuyPct <= 0 || !Number.isFinite(suggestedAmountUsd)) {
    return blocked('La limite de concentration ne laisse pas de marge de renforcement.');
  }

  return {
    status: 'eligible',
    currentWeightPct,
    suggestedBuyPct,
    suggestedAmountUsd,
    currentPositionUsd: assetValueUsd,
    suggestedSellPct,
    suggestedSellAmountUsd,
    maxAssetWeightPct: MAX_ASSET_WEIGHT_PCT,
    reason:
      currentWeightPct >= 40
        ? 'Renforcement possible, mais la position approche déjà la limite de concentration.'
        : 'Le signal est favorable et le poids actuel laisse une marge de renforcement dans le portefeuille.',
  };
}
