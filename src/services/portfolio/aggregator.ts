import type { ActiveChainId, ChainFetchResult } from '../../types/chain';
import type {
  ChainAllocation,
  PortfolioSnapshot,
  PortfolioSummary,
  TokenHolding,
} from '../../types/portfolio';
import type { TrackedWallet } from '../../types/wallet';
import { savePortfolioSnapshot } from '../../utils/storage';
import { isEvmChain } from '../../utils/validators';
import { ACTIVE_ADAPTERS, ALL_CHAINS } from '../chains/registry';
import { fetchDexScreenerPrices } from './dexscreener';
import { filterZeroAndDustTokens } from './dustFilter';

const ACTIVE_CHAIN_ORDER: ActiveChainId[] = ['base', 'solana', 'robinhood'];

export function calculatePortfolio24hChange(
  holdings: Pick<TokenHolding, 'priceUsd' | 'priceChange24h' | 'valueUsd'>[]
): { change24hUsd: number; change24hPercent: number; coveragePercent: number } {
  const totalPricedValueUsd = holdings.reduce(
    (sum, holding) => sum + (Number.isFinite(holding.valueUsd) && holding.valueUsd > 0 ? holding.valueUsd : 0),
    0
  );
  const performance24h = calculatePortfolio24hChange(holdings);
  const change24hUsd = performance24h.change24hUsd;
  const change24hPercent = performance24h.change24hPercent;
  const change24hCoveragePercent = performance24h.coveragePercent;

  const allocations: ChainAllocation[] = ACTIVE_CHAIN_ORDER.map((chain) => {
    const val = valueByChain[chain];
    const tracker = chainStatusTracker[chain];
    return {
      chain,
      name: ALL_CHAINS[chain].name,
      valueUsd: val,
      percentage: totalValueUsd > 0 ? (val / totalValueUsd) * 100 : 0,
      tokenCount: countByChain[chain],
      source: tracker.source,
      apiKeyMissing: tracker.apiKeyMissing,
      apiKeyName: tracker.apiKeyName,
      error: tracker.error,
    };
  });

  const now = Date.now();
  const signature = buildWalletSignature(activeWallets);
  if (signature && totalValueUsd > 0) {
    const snapshot: PortfolioSnapshot = {
      timestamp: now,
      totalValueUsd,
      baseValueUsd: valueByChain.base,
      solanaValueUsd: valueByChain.solana,
      robinhoodValueUsd: valueByChain.robinhood,
      walletSignature: signature,
    };
    await savePortfolioSnapshot(snapshot);
  }

  return {
    totalValueUsd,
    change24hUsd,
    change24hPercent,
    change24hCoveragePercent,
    holdings,
    unpricedTokenCount,
    allocations,
    dustStats,
    lastUpdatedAt: now,
  };
}
