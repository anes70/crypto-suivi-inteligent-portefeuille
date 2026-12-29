import { getCrossChainTokenGroups } from './assetFamily';
import type { TokenHolding } from '../../types/portfolio';

export interface PortfolioResearchInput {
  holdings: TokenHolding[];
  totalPortfolioUsd: number;
  walletDataComplete: boolean;
  portfolioDataComplete: boolean;
}

export interface PortfolioResearchCandidate {
  key: string;
  symbol: string;
  name: string;
  holdings: TokenHolding[];
  valueUsd: number;
  portfolioSharePct: number;
  priceChange24hPct: number | null;
  reasons: string[];
  score: number;
}

export interface PortfolioResearchResult {
  candidates: PortfolioResearchCandidate[];
  message: string | null;
}

function uniqueReasonableHoldings(holdings: TokenHolding[]): Array<{ key: string; holdings: TokenHolding[] }> {
  const grouped = getCrossChainTokenGroups(holdings).filter((group) => group.holdings.length > 1);
  const groupedIds = new Set(grouped.flatMap((group) => group.holdings.map((holding) => holding.id)));
  return [
    ...grouped.map((group) => ({ key: group.key, holdings: group.holdings })),
    ...holdings.filter((holding) => !groupedIds.has(holding.id)).map((holding) => ({ key: holding.id, holdings: [holding] })),
  ];
}

/** Builds up to five explainable review priorities from wallet data; never makes an order recommendation. */
export function rankPortfolioResearchCandidates(
  input: PortfolioResearchInput,
  maximum = 5,
): PortfolioResearchResult {
  const limit = Number.isFinite(maximum) ? Math.max(0, Math.min(5, Math.floor(maximum))) : 5;
  if (limit === 0) return { candidates: [], message: null };
  if (!input.walletDataComplete) {
    return { candidates: [], message: 'Une ou plusieurs lectures de portefeuille sont incomplètes. Aucune priorité n’est proposée avant une actualisation complète.' };
  }
  if (!input.portfolioDataComplete) {
    return { candidates: [], message: 'Au moins un actif est sans prix ou une donnée portefeuille est partielle. Les parts seraient trompeuses; aucune priorité n’est proposée.' };
  }
  if (!(input.totalPortfolioUsd > 0) || input.holdings.length === 0) {
    return { candidates: [], message: 'Aucun solde valorisé disponible pour établir une priorité.' };
  }

  const candidates = uniqueReasonableHoldings(input.holdings).flatMap(({ key, holdings }) => {
    if (holdings.some((holding) => holding.priceUsd === null || !Number.isFinite(holding.priceUsd) || holding.priceUsd <= 0)) return [];
    const valueUsd = holdings.reduce((sum, holding) => sum + holding.valueUsd, 0);
    if (!(valueUsd > 0) || !Number.isFinite(valueUsd)) return [];
    const portfolioSharePct = valueUsd / input.totalPortfolioUsd * 100;
    const hasEveryChange = holdings.every((holding) => holding.priceChange24h !== null && Number.isFinite(holding.priceChange24h));
    const priceChange24hPct = hasEveryChange
      ? holdings.reduce((sum, holding) => sum + (holding.priceChange24h ?? 0) * holding.valueUsd, 0) / valueUsd
      : null;
    const reasons: string[] = [];
    if (portfolioSharePct >= 5) reasons.push(`Position importante : ${portfolioSharePct.toFixed(1)} % du portefeuille.`);
    if (priceChange24hPct !== null && Math.abs(priceChange24hPct) >= 5) {
      reasons.push(`Variation marquée sur 24 h : ${priceChange24hPct > 0 ? '+' : ''}${priceChange24hPct.toFixed(1)} % à examiner.`);
    }
    if (reasons.length === 0) return [];
    const score = Math.max(0, portfolioSharePct - 5) + Math.min(Math.abs(priceChange24hPct ?? 0), 30) / 3;
    return [{
      key,
      symbol: holdings[0].symbol,
      name: holdings[0].name,
      holdings,
      valueUsd,
      portfolioSharePct,
      priceChange24hPct,
      reasons,
      score,
    }];
  }).sort((a, b) => b.score - a.score || b.valueUsd - a.valueUsd).slice(0, limit);

  return {
    candidates,
    message: candidates.length === 0
      ? 'Aucun actif ne franchit les seuils de revue retenus. La liste reste vide plutôt que de proposer des tokens sans signal clair.'
      : null,
  };
}
