import type { ActiveChainId, ChainFetchResult, RawChainToken } from '../../types/chain';

type WalletBalanceResult = ChainFetchResult & {
  fallbackSource?: ChainFetchResult['source'];
  fallbackUsed?: boolean;
  fallbackTokenCount?: number;
  coinstatsTokenCount?: number;
  fallbackUnavailable?: boolean;
  cached?: boolean;
};

function tokenIdentity(chain: ActiveChainId, token: RawChainToken): string {
  const address = chain === 'solana' ? token.address : token.address.toLowerCase();
  return `${address}:${token.isNative ? 'native' : 'token'}`;
}

/** Keep CoinStats authoritative for duplicate assets; append only missing assets from fallback providers. */
export function mergeCoinStatsWalletBalances(
  coinStats: ChainFetchResult | null,
  fallback: ChainFetchResult
): WalletBalanceResult {
  if (!coinStats) return fallback;

  const primaryTokens = Array.isArray(coinStats.tokens) ? coinStats.tokens : [];
  const fallbackTokens = Array.isArray(fallback.tokens) ? fallback.tokens : [];
  const merged = new Map<string, RawChainToken>();

  for (const token of primaryTokens) {
    if (token && typeof token.address === 'string') merged.set(tokenIdentity(coinStats.chain, token), { ...token });
  }

  let addedFromFallback = 0;
  for (const token of fallbackTokens) {
    if (!token || typeof token.address !== 'string') continue;
    const key = tokenIdentity(fallback.chain, token);
    const existing = merged.get(key);
    if (!existing) {
      merged.set(key, { ...token });
      addedFromFallback += 1;
      continue;
    }
    merged.set(key, {
      ...existing,
      symbol: !existing.symbol || existing.symbol === 'TOKEN' ? token.symbol : existing.symbol,
      name: !existing.name || existing.name === 'Unknown Token' ? token.name : existing.name,
      logoUrl: existing.logoUrl || token.logoUrl,
      priceUsd: existing.priceUsd ?? token.priceUsd,
      priceChange24h: existing.priceChange24h ?? token.priceChange24h,
    });
  }

  const primaryHasTokens = primaryTokens.length > 0;
  const errors = [coinStats.error, fallback.error]
    .filter((value): value is string => typeof value === 'string' && value.trim().length > 0);
  return {
    ...fallback,
    ...coinStats,
    source: primaryHasTokens ? 'coinstats' : fallback.source,
    tokens: Array.from(merged.values()),
    apiKeyMissing: fallback.apiKeyMissing,
    apiKeyName: fallback.apiKeyName,
    ...(errors.length ? { error: [...new Set(errors)].join(' | ') } : {}),
    fallbackSource: fallback.source,
    fallbackUsed: addedFromFallback > 0,
    fallbackTokenCount: addedFromFallback,
    coinstatsTokenCount: primaryTokens.length,
    fallbackUnavailable: fallback.source === 'unavailable' || Boolean(fallback.error),
  };
}
