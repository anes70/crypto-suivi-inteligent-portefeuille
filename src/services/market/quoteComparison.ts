import type { CoinMarketCapQuote } from './coinmarketcap';
import type { CoinStatsQuote } from './coinstats';

function normalizeAssetName(value: string | null | undefined): string {
  return value?.trim().toLowerCase().replace(/\s+/g, ' ') ?? '';
}

export function resolveComparableCoinStatsQuote(
  cmcQuote: CoinMarketCapQuote | null,
  coinStatsQuotes: CoinStatsQuote[],
  asset: { symbol: string; name: string; address: string; isNative: boolean },
): CoinStatsQuote | null {
  if (!cmcQuote || cmcQuote.symbol.trim().toUpperCase() !== asset.symbol.trim().toUpperCase()) return null;
  const expectedName = normalizeAssetName(cmcQuote.name);
  if (!expectedName || expectedName !== normalizeAssetName(asset.name)) return null;

  const matches = coinStatsQuotes.filter((quote) => {
    if (quote.symbol.trim().toUpperCase() !== cmcQuote.symbol.trim().toUpperCase()) return false;
    if (normalizeAssetName(quote.name) !== expectedName) return false;
    if (asset.isNative) return true;
    const expectedAddress = asset.address.trim().toLowerCase();
    return Boolean(expectedAddress) && quote.contractAddresses.some(
      (address) => address.trim().toLowerCase() === expectedAddress,
    );
  });

  return matches.length === 1 ? matches[0] : null;
}

export function calculateProviderPriceDifferencePercent(
  cmcPriceUsd: number | null | undefined,
  coinStatsPriceUsd: number | null | undefined,
): number | null {
  if (
    typeof cmcPriceUsd !== 'number' ||
    typeof coinStatsPriceUsd !== 'number' ||
    !Number.isFinite(cmcPriceUsd) ||
    !Number.isFinite(coinStatsPriceUsd) ||
    cmcPriceUsd <= 0 ||
    coinStatsPriceUsd <= 0
  ) return null;

  return ((cmcPriceUsd - coinStatsPriceUsd) / coinStatsPriceUsd) * 100;
}
