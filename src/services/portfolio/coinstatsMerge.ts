import type { ActiveChainId, ChainFetchResult, RawChainToken } from '../../types/chain';

type WalletBalanceResult = ChainFetchResult & {
  fallbackSource?: ChainFetchResult['source'];
  fallbackUsed?: boolean;
  fallbackTokenCount?: number;
  coinstatsTokenCount?: number;
  fallbackUnavailable?: boolean;
  filteredSpamCandidateCount?: number;
  cached?: boolean;
  coinstatsStatus?: 'ok' | 'partial' | 'rate-limited' | 'unauthorized' | 'unavailable';
  coinstatsWarning?: string;
};

function tokenIdentity(chain: ActiveChainId, token: RawChainToken): string {
  const address = chain === 'solana' ? token.address : token.address.toLowerCase();
  return `${address}:${token.isNative ? 'native' : 'token'}`;
}

/**
 * CoinStats is authoritative when it returns holdings. RPC/indexer fallbacks may
 * enrich those holdings, but must not append unpriced discovery noise (commonly
 * unsolicited spam tokens) to an already-populated CoinStats wallet.
 *
 * When CoinStats is empty, retain the fallback as the only available source;
 * this avoids hiding a wallet merely because the primary indexer has no result.
 */
export function mergeCoinStatsWalletBalances(
  coinStats: ChainFetchResult | null,
  fallback: ChainFetchResult
): WalletBalanceResult {
  if (!coinStats) return fallback;

  const primaryTokens = Array.isArray(coinStats.tokens) ? coinStats.tokens : [];
  const fallbackTokens = Array.isArray(fallback.tokens) ? fallback.tokens : [];
  const merged = new Map<string, RawChainToken>();

  for (const token of primaryTokens) {
    if (token && typeof token.address === 'string') merged.set(tokenIdentity(coinStats.chain, token), {
      ...token,
      ...(typeof token.priceUsd === 'number' && Number.isFinite(token.priceUsd) && token.priceUsd > 0 ? { priceSource: 'coinstats' as const } : {}),
    });
  }

  let addedFromFallback = 0;
  let skippedUnpricedFallback = 0;
  for (const token of fallbackTokens) {
    if (!token || typeof token.address !== 'string') continue;
    const key = tokenIdentity(fallback.chain, token);
    const existing = merged.get(key);
    if (!existing) {
      if (primaryTokens.length > 0 && !(typeof token.priceUsd === 'number' && Number.isFinite(token.priceUsd) && token.priceUsd > 0)) {
        skippedUnpricedFallback += 1;
        continue;
      }
      merged.set(key, {
        ...token,
        ...(typeof token.priceUsd === 'number' && Number.isFinite(token.priceUsd) && token.priceUsd > 0 ? { priceSource: 'fallback' as const } : {}),
      });
      addedFromFallback += 1;
      continue;
    }
    merged.set(key, {
      ...existing,
      symbol: !existing.symbol || existing.symbol === 'TOKEN' ? token.symbol : existing.symbol,
      name: !existing.name || existing.name === 'Unknown Token' ? token.name : existing.name,
      logoUrl: existing.logoUrl || token.logoUrl,
      priceUsd: typeof existing.priceUsd === 'number' && Number.isFinite(existing.priceUsd) && existing.priceUsd > 0
        ? existing.priceUsd
        : typeof token.priceUsd === 'number' && Number.isFinite(token.priceUsd) && token.priceUsd > 0
          ? token.priceUsd : existing.priceUsd ?? token.priceUsd,
      priceSource: typeof existing.priceUsd === 'number' && Number.isFinite(existing.priceUsd) && existing.priceUsd > 0
        ? existing.priceSource ?? 'coinstats'
        : typeof token.priceUsd === 'number' && Number.isFinite(token.priceUsd) && token.priceUsd > 0
          ? 'fallback' : existing.priceSource ?? token.priceSource,
      priceChange24h: existing.priceChange24h ?? token.priceChange24h,
    });
  }

  const primaryHasTokens = primaryTokens.length > 0;
  // A populated CoinStats result is sufficient for a successful wallet read.
  // Missing optional RPC credentials or a failed fallback must not invalidate it.
  const errors = [coinStats.error, ...(primaryHasTokens ? [] : [fallback.error])]
    .filter((value): value is string => typeof value === 'string' && value.trim().length > 0);
  return {
    ...fallback,
    ...coinStats,
    source: primaryHasTokens ? 'coinstats' : fallback.source,
    tokens: Array.from(merged.values()),
    apiKeyMissing: primaryHasTokens ? false : fallback.apiKeyMissing,
    apiKeyName: primaryHasTokens ? null : fallback.apiKeyName,
    ...(errors.length ? { error: [...new Set(errors)].join(' | ') } : {}),
    fallbackSource: fallback.source,
    fallbackUsed: addedFromFallback > 0,
    fallbackTokenCount: addedFromFallback,
    coinstatsTokenCount: primaryTokens.length,
    fallbackUnavailable: fallback.source === 'unavailable' || Boolean(fallback.error),
    ...(skippedUnpricedFallback > 0
      ? { filteredSpamCandidateCount: skippedUnpricedFallback }
      : {}),
  };
}
