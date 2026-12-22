import type { ActiveChainId } from './chain';

export type CostBasisSource = 'manual' | 'onchain-import';

export interface CostBasisEntry {
  key: string; // Chain + token address, optionally scoped to a wallet.
  chain: ActiveChainId;
  tokenAddress: string;
  walletAddress?: string;
  avgBuyPriceUsd: number;
  source: CostBasisSource;
  updatedAt: number;
  txCount?: number;
}

export interface TokenPnlResult {
  avgBuyPriceUsd: number | null;
  costBasisUsd: number | null;
  currentValueUsd: number | null;
  unrealizedPnlUsd: number | null;
  roiPercent: number | null;
  source: CostBasisSource | null;
}

export interface PeriodPnlMetric {
  label: string;
  pnlUsd: number | null;
  pnlPercent: number | null;
  hasBaseline: boolean;
  note?: string;
}

export interface PortfolioPnlSummary {
  totalCostBasisUsd: number;
  totalTrackedValueUsd: number;
  unrealizedPnlUsd: number | null;
  roiPercent: number | null;
  trackedTokenCount: number;
  daily: PeriodPnlMetric;
  weekly: PeriodPnlMetric;
  monthly: PeriodPnlMetric;
}

export interface OnChainCostBasisResponse {
  chain: ActiveChainId;
  source: string;
  apiKeyMissing: boolean;
  apiKeyName: string | null;
  error?: string;
  avgBuyPriceUsd: number | null;
  transactionsAnalyzed?: number;
  transactionsPriced?: number;
  totalInboundAmount?: number | null;
  pricedInboundAmount?: number | null;
  amountCoveragePercent?: number | null;
  estimatedCostBasisUsd?: number | null;
  historyMayBeIncomplete?: boolean;
  historyLimit?: number;
  transactions?: Array<{
    hash: string;
    timestamp: number;
    amount: number;
    estimatedPriceUsd: number | null;
  }>;
}
