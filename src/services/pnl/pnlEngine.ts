import type { ActiveChainId } from '../../types/chain';
import type {
  CostBasisEntry,
  OnChainCostBasisResponse,
  PeriodPnlMetric,
  PortfolioPnlSummary,
  TokenPnlResult,
} from '../../types/pnl';
import type {
  PortfolioSnapshot,
  PortfolioSummary,
  TokenHolding,
} from '../../types/portfolio';
import { makeCostBasisKey } from './costBasisStorage';

export function computeTokenPnl(
  holding: TokenHolding,
  costBasisMap: Record<string, CostBasisEntry>
): TokenPnlResult {
  const walletKey = makeCostBasisKey(holding.chain, holding.address, holding.walletAddress);
  const legacyTokenKey = makeCostBasisKey(holding.chain, holding.address);
  const entry = costBasisMap[walletKey] ?? costBasisMap[legacyTokenKey];

  if (!entry || !Number.isFinite(entry.avgBuyPriceUsd) || entry.avgBuyPriceUsd <= 0) {
    return {
      avgBuyPriceUsd: null,
      costBasisUsd: null,
      currentValueUsd: holding.valueUsd,
      unrealizedPnlUsd: null,
      roiPercent: null,
      source: null,
    };
  }

  const validBalance = Number.isFinite(holding.balance) && holding.balance >= 0;
  const validCurrentValue = Number.isFinite(holding.valueUsd) && holding.valueUsd >= 0;
  const costBasisUsd = validBalance ? entry.avgBuyPriceUsd * holding.balance : Number.NaN;
  if (!Number.isFinite(costBasisUsd) || costBasisUsd < 0 || !validCurrentValue) {
    return {
      avgBuyPriceUsd: entry.avgBuyPriceUsd,
      costBasisUsd: null,
      currentValueUsd: validCurrentValue ? holding.valueUsd : null,
      unrealizedPnlUsd: null,
      roiPercent: null,
      source: entry.source,
    };
  }

  if (holding.priceUsd === null || !Number.isFinite(holding.priceUsd) || holding.priceUsd <= 0) {
    return {
      avgBuyPriceUsd: entry.avgBuyPriceUsd,
      costBasisUsd,
      currentValueUsd: holding.valueUsd,
      unrealizedPnlUsd: null,
      roiPercent: null,
      source: entry.source,
    };
  }

  const unrealizedPnlUsd = holding.valueUsd - costBasisUsd;
  const roiPercent = costBasisUsd > 0 ? (unrealizedPnlUsd / costBasisUsd) * 100 : null;
  if (!Number.isFinite(unrealizedPnlUsd) || (roiPercent !== null && !Number.isFinite(roiPercent))) {
    return {
      avgBuyPriceUsd: entry.avgBuyPriceUsd,
      costBasisUsd,
      currentValueUsd: holding.valueUsd,
      unrealizedPnlUsd: null,
      roiPercent: null,
      source: entry.source,
    };
  }

  return {
    avgBuyPriceUsd: entry.avgBuyPriceUsd,
    costBasisUsd,
    currentValueUsd: holding.valueUsd,
    unrealizedPnlUsd,
    roiPercent,
    source: entry.source,
  };
}

function findSnapshotBefore(
  snapshots: PortfolioSnapshot[],
  targetTimestampMs: number
): PortfolioSnapshot | null {
  if (snapshots.length === 0) return null;
  let candidate: PortfolioSnapshot | null = null;
  for (const snap of snapshots) {
    if (
      Number.isFinite(snap.timestamp) &&
      Number.isFinite(snap.totalValueUsd) &&
      snap.totalValueUsd > 0 &&
      snap.timestamp <= targetTimestampMs &&
      (!candidate || snap.timestamp > candidate.timestamp)
    ) {
      candidate = snap;
    }
  }
  return candidate;
}

function buildSnapshotPeriodMetric(
  label: string,
  currentTotalUsd: number,
  snapshots: PortfolioSnapshot[],
  windowMs: number,
  fallbackDaily?: { pnlUsd: number; pnlPct: number; coveragePercent: number },
  dataComplete = true,
  incompleteNote = 'Données portefeuille incomplètes — calcul suspendu'
): PeriodPnlMetric {
  if (!dataComplete) {
    return {
      label,
      pnlUsd: null,
      pnlPercent: null,
      hasBaseline: false,
      note: incompleteNote,
    };
  }

  if (!Number.isFinite(currentTotalUsd) || currentTotalUsd < 0) {
    return {
      label,
      pnlUsd: null,
      pnlPercent: null,
      hasBaseline: false,
      note: 'Valeur actuelle invalide — calcul suspendu',
    };
  }

  const now = Date.now();
  const baseline = findSnapshotBefore(snapshots, now - windowMs);

  if (baseline) {
    const pnlUsd = currentTotalUsd - baseline.totalValueUsd;
    const pnlPercent = (pnlUsd / baseline.totalValueUsd) * 100;
    if (Number.isFinite(pnlUsd) && Number.isFinite(pnlPercent)) {
      return {
        label,
        pnlUsd,
        pnlPercent,
        hasBaseline: true,
        note: 'Basé sur instantané IndexedDB',
      };
    }
  }

  const validFallback = fallbackDaily &&
    Number.isFinite(fallbackDaily.pnlUsd) &&
    Number.isFinite(fallbackDaily.pnlPct) &&
    Number.isFinite(fallbackDaily.coveragePercent) &&
    fallbackDaily.coveragePercent > 0 &&
    fallbackDaily.coveragePercent <= 100;

  if (validFallback && currentTotalUsd > 0) {
    return {
      label,
      pnlUsd: fallbackDaily.pnlUsd,
      pnlPercent: fallbackDaily.pnlPct,
      hasBaseline: true,
      note: fallbackDaily.coveragePercent >= 99.9
        ? 'Variation 24h des actifs couverts'
        : 'Variation 24h partielle (données disponibles)',
    };
  }

  return {
    label,
    pnlUsd: null,
    pnlPercent: null,
    hasBaseline: false,
    note: 'Historique local en cours de collecte',
  };
}

export function computePortfolioPnlSummary(
  portfolio: PortfolioSummary,
  snapshots: PortfolioSnapshot[],
  costBasisMap: Record<string, CostBasisEntry>
): PortfolioPnlSummary {
  let totalCostBasisUsd = 0;
  let totalTrackedValueUsd = 0;
  let trackedTokenCount = 0;
  let aggregationValid = true;

  for (const holding of portfolio.holdings) {
    const res = computeTokenPnl(holding, costBasisMap);
    if (
      res.costBasisUsd !== null &&
      res.unrealizedPnlUsd !== null &&
      res.currentValueUsd !== null
    ) {
      const nextCostBasis = totalCostBasisUsd + res.costBasisUsd;
      const nextTrackedValue = totalTrackedValueUsd + res.currentValueUsd;
      if (!Number.isFinite(nextCostBasis) || !Number.isFinite(nextTrackedValue)) {
        aggregationValid = false;
        continue;
      }
      totalCostBasisUsd = nextCostBasis;
      totalTrackedValueUsd = nextTrackedValue;
      trackedTokenCount += 1;
    }
  }

  const calculatedUnrealizedPnl = totalTrackedValueUsd - totalCostBasisUsd;
  const unrealizedPnlUsd =
    aggregationValid && trackedTokenCount > 0 && Number.isFinite(calculatedUnrealizedPnl)
      ? calculatedUnrealizedPnl
      : null;
  const calculatedRoi =
    totalCostBasisUsd > 0 && unrealizedPnlUsd !== null
      ? (unrealizedPnlUsd / totalCostBasisUsd) * 100
      : null;
  const roiPercent = calculatedRoi !== null && Number.isFinite(calculatedRoi)
    ? calculatedRoi
    : null;

  const DAY_MS = 24 * 60 * 60 * 1000;
  const WEEK_MS = 7 * DAY_MS;
  const MONTH_MS = 30 * DAY_MS;
  const incompleteNote = !portfolio.walletDataComplete
    ? 'Lecture de portefeuille incomplète : PnL global suspendu pour éviter un total trompeur.'
    : portfolio.unpricedTokenCount > 0
      ? `${portfolio.unpricedTokenCount} actif(s) sans cours fiable : PnL global suspendu. Les points historiques partiels restent conservés.`
      : 'Données portefeuille incomplètes — calcul suspendu';

  return {
    totalCostBasisUsd,
    totalTrackedValueUsd,
    unrealizedPnlUsd,
    roiPercent,
    trackedTokenCount,
    daily: buildSnapshotPeriodMetric(
      'PnL 24h',
      portfolio.totalValueUsd,
      snapshots,
      DAY_MS,
      portfolio.change24hCoveragePercent > 0
        ? {
            pnlUsd: portfolio.change24hUsd,
            pnlPct: portfolio.change24hPercent,
            coveragePercent: portfolio.change24hCoveragePercent,
          }
        : undefined,
      portfolio.portfolioDataComplete,
      incompleteNote
    ),
    weekly: buildSnapshotPeriodMetric(
      'PnL 7j',
      portfolio.totalValueUsd,
      snapshots,
      WEEK_MS,
      undefined,
      portfolio.portfolioDataComplete,
      incompleteNote
    ),
    monthly: buildSnapshotPeriodMetric(
      'PnL 30j',
      portfolio.totalValueUsd,
      snapshots,
      MONTH_MS,
      undefined,
      portfolio.portfolioDataComplete,
      incompleteNote
    ),
  };
}

export async function importOnChainCostBasis(params: {
  chain: ActiveChainId;
  walletAddress: string;
  tokenAddress: string;
  poolAddress?: string | null;
  isNative: boolean;
}): Promise<OnChainCostBasisResponse> {
  const res = await fetch('/api/pnl/cost-basis', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(params),
  });

  const data = await res.json();
  if (!res.ok) {
    throw new Error(data?.error || 'Impossible d’importer l’historique on-chain.');
  }
  return data as OnChainCostBasisResponse;
}
