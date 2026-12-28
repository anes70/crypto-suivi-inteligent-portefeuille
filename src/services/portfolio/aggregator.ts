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
import { fetchCoinStatsPrices } from './coinstatsPrices';
import { sanitizeChainFetchResult } from './chainDataValidation';
import { filterZeroAndDustTokens } from './dustFilter';
import { loadIgnoredTokens, removeIgnoredTokens } from './ignoredTokens';

const ACTIVE_CHAIN_ORDER: ActiveChainId[] = ['base', 'solana', 'robinhood'];

export function areWalletReadsComplete(
  results: Pick<ChainFetchResult, 'source' | 'error' | 'apiKeyMissing'>[]
): boolean {
  return results.every((result) => result.source !== 'unavailable' && !result.error && !result.apiKeyMissing);
}

export function isPortfolioDataComplete(
  results: Pick<ChainFetchResult, 'source' | 'error' | 'apiKeyMissing'>[],
  unpricedTokenCount: number
): boolean {
  return unpricedTokenCount === 0 && areWalletReadsComplete(results);
}

export function calculatePortfolio24hChange(
  holdings: Pick<TokenHolding, 'priceUsd' | 'priceChange24h' | 'valueUsd'>[]
): { change24hUsd: number; change24hPercent: number; coveragePercent: number } {
  let totalPricedValueUsd = 0;
  let coveredCurrentValueUsd = 0;
  let coveredPreviousValueUsd = 0;

  for (const holding of holdings) {
    if (Number.isFinite(holding.valueUsd) && holding.valueUsd > 0) {
      const nextTotal = totalPricedValueUsd + holding.valueUsd;
      if (Number.isFinite(nextTotal)) totalPricedValueUsd = nextTotal;
    }
    if (
      holding.priceUsd === null ||
      !Number.isFinite(holding.priceUsd) ||
      holding.priceUsd <= 0 ||
      holding.priceChange24h === null ||
      !Number.isFinite(holding.priceChange24h) ||
      holding.priceChange24h <= -99.9 ||
      !Number.isFinite(holding.valueUsd) ||
      holding.valueUsd < 0
    ) {
      continue;
    }

    const previousValue = holding.valueUsd / (1 + holding.priceChange24h / 100);
    const nextCurrent = coveredCurrentValueUsd + holding.valueUsd;
    const nextPrevious = coveredPreviousValueUsd + previousValue;
    if (
      !Number.isFinite(previousValue) ||
      !Number.isFinite(nextCurrent) ||
      !Number.isFinite(nextPrevious)
    ) {
      continue;
    }
    coveredCurrentValueUsd = nextCurrent;
    coveredPreviousValueUsd = nextPrevious;
  }

  const rawChange24hUsd = coveredCurrentValueUsd - coveredPreviousValueUsd;
  const rawChange24hPercent =
    coveredPreviousValueUsd > 0 ? (rawChange24hUsd / coveredPreviousValueUsd) * 100 : 0;
  const change24hUsd = Number.isFinite(rawChange24hUsd) ? rawChange24hUsd : 0;
  return {
    change24hUsd,
    change24hPercent: Number.isFinite(rawChange24hPercent) ? rawChange24hPercent : 0,
    coveragePercent:
      totalPricedValueUsd > 0 ? (coveredCurrentValueUsd / totalPricedValueUsd) * 100 : 0,
  };
}

function walletIdentity(wallet: Pick<TrackedWallet, 'chain' | 'address'>): string {
  const address = wallet.chain === 'solana' ? wallet.address.trim() : wallet.address.trim().toLowerCase();
  return `${wallet.chain}:${address}`;
}

/**
 * A wallet can accidentally be saved twice with different IDs or labels.
 * It must only be fetched and counted once per chain/address pair.
 */
export function deduplicateActiveWallets(wallets: TrackedWallet[]): TrackedWallet[] {
  const seen = new Set<string>();
  const unique: TrackedWallet[] = [];

  for (const wallet of wallets) {
    // localStorage is untrusted: ignore malformed entries rather than crashing refresh.
    if (
      !wallet ||
      typeof wallet !== 'object' ||
      wallet.enabled !== true ||
      !ACTIVE_CHAIN_ORDER.includes(wallet.chain) ||
      typeof wallet.address !== 'string' ||
      wallet.address.trim().length === 0
    ) {
      continue;
    }
    const identity = walletIdentity(wallet);
    if (seen.has(identity)) continue;
    seen.add(identity);
    unique.push(wallet);
  }

  return unique;
}

export function buildHoldingId(
  chain: ActiveChainId,
  tokenAddress: string,
  walletAddress: string,
  isNative: boolean
): string {
  const tokenKey = isEvmChain(chain) ? tokenAddress.toLowerCase() : tokenAddress;
  const walletKey = chain === 'solana' ? walletAddress : walletAddress.toLowerCase();
  // Native SOL and wrapped SOL can share a mint-like address but are distinct holdings.
  return `${chain}:${tokenKey}:${walletKey}:${isNative ? 'native' : 'token'}`;
}

export function buildWalletSignature(wallets: TrackedWallet[]): string {
  return deduplicateActiveWallets(wallets)
    .map(walletIdentity)
    .sort()
    .join('|');
}

export async function aggregatePortfolio(
  wallets: TrackedWallet[],
  options?: {
    customBaseTokens?: string[];
    dustThresholdUsd?: number;
    forceRefresh?: boolean;
  }
): Promise<PortfolioSummary> {
  const activeWallets = deduplicateActiveWallets(wallets);

  if (activeWallets.length === 0) {
    return {
      totalValueUsd: 0,
      change24hUsd: 0,
      change24hPercent: 0,
      change24hCoveragePercent: 0,
      holdings: [],
      unpricedTokenCount: 0,
      portfolioDataComplete: true,
      walletDataComplete: true,
      availableWalletCount: 0,
      activeWalletCount: 0,
      allocations: ACTIVE_CHAIN_ORDER.map((chain) => ({
        chain,
        name: ALL_CHAINS[chain].name,
        valueUsd: 0,
        percentage: 0,
        tokenCount: 0,
        source: 'idle',
        apiKeyMissing: false,
        apiKeyName: null,
      })),
      dustStats: {
        totalRawCount: 0,
        filteredZeroOrDustCount: 0,
        thresholdUsd: options?.dustThresholdUsd ?? 0.01,
      },
      lastUpdatedAt: Date.now(),
    };
  }

  // Fetch balances independently: a single wallet failure must not discard the others.
  const fetchJobs = activeWallets.map(async (wallet) => {
    const adapter = ACTIVE_ADAPTERS[wallet.chain];
    try {
      const rawResult = await adapter.fetchBalances(wallet.address, {
        customTokens: isEvmChain(wallet.chain) ? options?.customBaseTokens : undefined,
      });
      const result = sanitizeChainFetchResult(wallet.chain, wallet.address, rawResult);
      return { wallet, result };
    } catch (error) {
      const result: ChainFetchResult = {
        chain: wallet.chain,
        address: wallet.address,
        source: 'unavailable',
        apiKeyMissing: false,
        apiKeyName: null,
        error: error instanceof Error ? error.message : 'Erreur réseau inconnue.',
        tokens: [],
      };
      return { wallet, result };
    }
  });

  const chainResults = await Promise.all(fetchJobs);

  const addressesByChain: Record<ActiveChainId, Set<string>> = {
    base: new Set<string>(),
    solana: new Set<string>(),
    robinhood: new Set<string>(),
  };

  for (const { result } of chainResults) {
    for (const token of result.tokens) {
      if (token.balance > 0) addressesByChain[result.chain].add(token.address);
    }
  }

  const [baseCoinStatsPrices, solanaCoinStatsPrices, robinhoodCoinStatsPrices] = await Promise.all([
    fetchCoinStatsPrices('base', Array.from(addressesByChain.base)),
    fetchCoinStatsPrices('solana', Array.from(addressesByChain.solana)),
    fetchCoinStatsPrices('robinhood', Array.from(addressesByChain.robinhood)),
  ]);
  const [baseDexPrices, solanaDexPrices, robinhoodDexPrices] = await Promise.all([
    fetchDexScreenerPrices('base', Array.from(addressesByChain.base), options?.forceRefresh),
    fetchDexScreenerPrices('solana', Array.from(addressesByChain.solana), options?.forceRefresh),
    fetchDexScreenerPrices('robinhood', Array.from(addressesByChain.robinhood), options?.forceRefresh),
  ]);

  const pricesByChain = {
    base: { coinstats: baseCoinStatsPrices, dex: baseDexPrices },
    solana: { coinstats: solanaCoinStatsPrices, dex: solanaDexPrices },
    robinhood: { coinstats: robinhoodCoinStatsPrices, dex: robinhoodDexPrices },
  };

  const rawHoldings: TokenHolding[] = [];
  const chainStatusTracker: Record<
    ActiveChainId,
    {
      hasWallet: boolean;
      source: ChainFetchResult['source'] | 'idle';
      apiKeyMissing: boolean;
      apiKeyName: string | null;
      error?: string;
      coinstatsWarning?: string;
    }
  > = {
    base: { hasWallet: false, source: 'idle', apiKeyMissing: false, apiKeyName: null },
    solana: { hasWallet: false, source: 'idle', apiKeyMissing: false, apiKeyName: null },
    robinhood: { hasWallet: false, source: 'idle', apiKeyMissing: false, apiKeyName: null },
  };

  for (const { wallet, result } of chainResults) {
    const chain = result.chain;
    const tracker = chainStatusTracker[chain];
    tracker.hasWallet = true;
    if (tracker.source === 'idle' || result.source === 'unavailable') {
      tracker.source = result.source;
    } else if (tracker.source !== 'unavailable' && result.source === 'public-rpc') {
      tracker.source = 'public-rpc';
    }
    tracker.apiKeyMissing = tracker.apiKeyMissing || result.apiKeyMissing;
    tracker.apiKeyName = tracker.apiKeyName || result.apiKeyName;
    if (result.error) {
      const existingErrors = tracker.error ? tracker.error.split(' | ') : [];
      if (!existingErrors.includes(result.error)) {
        tracker.error = [...existingErrors, result.error].filter(Boolean).join(' | ');
      }
    }
    if (result.coinstatsWarning) tracker.coinstatsWarning = result.coinstatsWarning;

    const chainPriceMap = pricesByChain[chain];
    for (const token of result.tokens) {
      const lookupKey = isEvmChain(chain) ? token.address.toLowerCase() : token.address;
      const coinStatsPrice = chainPriceMap.coinstats[lookupKey];
      const dex = chainPriceMap.dex[lookupKey];
      const validTokenPrice = typeof token.priceUsd === 'number' && Number.isFinite(token.priceUsd) && token.priceUsd > 0
        ? token.priceUsd : null;
      const validCoinStatsPrice = typeof coinStatsPrice?.priceUsd === 'number' && Number.isFinite(coinStatsPrice.priceUsd) && coinStatsPrice.priceUsd > 0
        ? coinStatsPrice.priceUsd : null;
      const validDexPrice = typeof dex?.priceUsd === 'number' && Number.isFinite(dex.priceUsd) && dex.priceUsd > 0
        ? dex.priceUsd : null;
      const candidatePriceUsd = validTokenPrice ?? validCoinStatsPrice ?? validDexPrice;
      const priceSource: TokenHolding['priceSource'] = validTokenPrice !== null
        ? token.priceSource ?? (result.source === 'coinstats' ? 'coinstats' : 'fallback')
        : validCoinStatsPrice !== null ? 'coinstats'
          : validDexPrice !== null ? 'dexscreener' : 'unknown';
      const candidateValueUsd =
        candidatePriceUsd !== null ? token.balance * candidatePriceUsd : 0;
      const valuationValid =
        candidatePriceUsd !== null &&
        Number.isFinite(candidatePriceUsd) && candidatePriceUsd > 0 &&
        Number.isFinite(candidateValueUsd) &&
        candidateValueUsd >= 0;
      const priceUsd = valuationValid ? candidatePriceUsd : null;
      const priceChange24h = priceUsd !== null ? token.priceChange24h ?? coinStatsPrice?.priceChange24h ?? dex?.priceChange24h ?? null : null;
      const valueUsd = valuationValid ? candidateValueUsd : 0;

      const resolvedSymbol = token.isNative
        ? token.symbol
        : dex?.symbol && (!token.symbol || token.symbol.includes('…'))
          ? dex.symbol
          : token.symbol;
      const resolvedName = token.isNative
        ? token.name
        : dex?.name && (!token.name || token.name.startsWith('SPL '))
          ? dex.name
          : token.name;

      rawHoldings.push({
        id: buildHoldingId(chain, token.address, wallet.address, token.isNative),
        chain,
        address: token.address,
        symbol: resolvedSymbol,
        name: resolvedName,
        decimals: token.decimals,
        balance: token.balance,
        priceUsd,
        priceSource,
        priceChange24h,
        valueUsd,
        liquidityUsd: dex?.liquidityUsd ?? null,
        fdv: dex?.fdv ?? null,
        isNative: token.isNative,
        logoUrl: token.logoUrl || dex?.imageUrl,
        pairUrl: dex?.pairUrl,
        dexId: dex?.dexId,
        walletAddress: wallet.address,
        walletLabel: wallet.label,
      });
    }
  }

  const ignored = loadIgnoredTokens();
  const keptHoldings = removeIgnoredTokens(rawHoldings, ignored);
  const ignoredTokenCount = rawHoldings.length - keptHoldings.length;
  const { visible: holdings, stats: dustStats } = filterZeroAndDustTokens(
    keptHoldings,
    options?.dustThresholdUsd
  );
  let unpricedTokenCount = holdings.filter((holding) => holding.priceUsd === null).length;
  const walletDataComplete = areWalletReadsComplete(chainResults.map(({ result }) => result));
  let portfolioDataComplete = walletDataComplete && unpricedTokenCount === 0;

  let totalValueUsd = 0;
  const valueByChain: Record<ActiveChainId, number> = {
    base: 0,
    solana: 0,
    robinhood: 0,
  };
  const countByChain: Record<ActiveChainId, number> = {
    base: 0,
    solana: 0,
    robinhood: 0,
  };

  for (const holding of holdings) {
    const nextTotal = totalValueUsd + holding.valueUsd;
    const nextChainTotal = valueByChain[holding.chain] + holding.valueUsd;
    if (!Number.isFinite(nextTotal) || !Number.isFinite(nextChainTotal)) {
      // Never let one extreme or corrupted valuation poison the entire portfolio total.
      holding.priceUsd = null;
      holding.priceChange24h = null;
      holding.valueUsd = 0;
      unpricedTokenCount += 1;
      portfolioDataComplete = false;
      continue;
    }
    totalValueUsd = nextTotal;
    valueByChain[holding.chain] = nextChainTotal;
    countByChain[holding.chain] += 1;
  }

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
      coinstatsWarning: tracker.coinstatsWarning,
    };
  });

  const now = Date.now();
  const signature = buildWalletSignature(activeWallets);
  // A missing price should not stop the history curve: save the verified subtotal
  // as a clearly marked partial point. A failed wallet read still blocks snapshots.
  if (signature && walletDataComplete) {
    const snapshot: PortfolioSnapshot = {
      timestamp: now,
      totalValueUsd,
      baseValueUsd: valueByChain.base,
      solanaValueUsd: valueByChain.solana,
      robinhoodValueUsd: valueByChain.robinhood,
      walletSignature: signature,
      isPartial: unpricedTokenCount > 0,
      unpricedTokenCount,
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
    ignoredTokenCount,
    portfolioDataComplete,
    walletDataComplete,
    availableWalletCount: chainResults.filter(({ result }) =>
      result.source !== 'unavailable' && !result.error && !result.apiKeyMissing
    ).length,
    activeWalletCount: activeWallets.length,
    warnings: [...new Set(chainResults.map(({ result }) => result.coinstatsWarning).filter((warning): warning is string => Boolean(warning)))],
    allocations,
    dustStats,
    lastUpdatedAt: now,
  };
}
