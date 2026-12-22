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

export function resolveCoinStatsQuoteForAsset(
  coinStatsQuotes: CoinStatsQuote[],
  asset: { symbol: string; name: string; address: string; isNative: boolean },
): CoinStatsQuote | null {
  const expectedSymbol = asset.symbol.trim().toUpperCase();
  const expectedName = normalizeAssetName(asset.name);
  if (!expectedSymbol || !expectedName) return null;
  const matches = coinStatsQuotes.filter((quote) => {
    if (quote.symbol.trim().toUpperCase() !== expectedSymbol) return false;
    if (normalizeAssetName(quote.name) !== expectedName) return false;
    if (asset.isNative) return true;
    const expectedAddress = asset.address.trim().toLowerCase();
    return Boolean(expectedAddress) && Array.isArray(quote.contractAddresses) &&
      quote.contractAddresses.some((address) => address.trim().toLowerCase() === expectedAddress);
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


export type MarketPriceProvider = 'CoinMarketCap' | 'CoinStats' | 'CoinGecko';

export interface MarketPriceObservation {
  provider: MarketPriceProvider;
  priceUsd: number;
  updatedAt?: string | null;
}

export type MarketPriceAnomaly =
  | { status: 'insufficient-data'; comparedProviders: MarketPriceProvider[]; staleProviders: MarketPriceProvider[]; unknownFreshnessProviders: MarketPriceProvider[]; duplicateProviders: MarketPriceProvider[] }
  | { status: 'agreement'; comparedProviders: MarketPriceProvider[]; staleProviders: MarketPriceProvider[]; unknownFreshnessProviders: MarketPriceProvider[]; duplicateProviders: MarketPriceProvider[]; spreadPercent: number }
  | { status: 'divergence'; comparedProviders: MarketPriceProvider[]; staleProviders: MarketPriceProvider[]; unknownFreshnessProviders: MarketPriceProvider[]; duplicateProviders: MarketPriceProvider[]; spreadPercent: number };

export function detectMarketPriceAnomaly(
  observations: MarketPriceObservation[],
  options: { nowMs?: number; maxAgeMs?: number; agreementThresholdPercent?: number } = {},
): MarketPriceAnomaly {
  const nowMs = Number.isFinite(options.nowMs) ? options.nowMs! : Date.now();
  const maxAgeMs = Number.isFinite(options.maxAgeMs) && options.maxAgeMs! > 0
    ? options.maxAgeMs!
    : 15 * 60 * 1000;
  const threshold = Number.isFinite(options.agreementThresholdPercent) && options.agreementThresholdPercent! > 0
    ? options.agreementThresholdPercent!
    : 3;
  const staleProviders: MarketPriceProvider[] = [];
  const unknownFreshnessProviders: MarketPriceProvider[] = [];
  const duplicateProviders: MarketPriceProvider[] = [];
  const counts = new Map<MarketPriceProvider, number>();
  for (const observation of observations) {
    counts.set(observation.provider, (counts.get(observation.provider) ?? 0) + 1);
  }
  for (const [provider, count] of counts) {
    if (count > 1) duplicateProviders.push(provider);
  }

  const fresh: MarketPriceObservation[] = [];
  for (const observation of observations) {
    if (counts.get(observation.provider) !== 1) continue;
    if (!Number.isFinite(observation.priceUsd) || observation.priceUsd <= 0) continue;
    if (!observation.updatedAt) {
      unknownFreshnessProviders.push(observation.provider);
      continue;
    }
    const timestamp = Date.parse(observation.updatedAt);
    if (!Number.isFinite(timestamp) || timestamp > nowMs) {
      unknownFreshnessProviders.push(observation.provider);
      continue;
    }
    if (nowMs - timestamp > maxAgeMs) {
      staleProviders.push(observation.provider);
      continue;
    }
    fresh.push(observation);
  }

  const comparedProviders = fresh.map((item) => item.provider);
  const base = { comparedProviders, staleProviders, unknownFreshnessProviders, duplicateProviders };
  if (fresh.length < 2) return { status: 'insufficient-data', ...base };

  const sorted = [...fresh].sort((a, b) => a.priceUsd - b.priceUsd);
  const minimum = sorted[0].priceUsd;
  const maximum = sorted[sorted.length - 1].priceUsd;
  const median = sorted.length === 2
    ? (minimum + maximum) / 2
    : sorted[1].priceUsd;
  const spreadPercent = ((maximum - minimum) / median) * 100;
  return spreadPercent <= threshold
    ? { status: 'agreement', ...base, spreadPercent }
    : { status: 'divergence', ...base, spreadPercent };
}
