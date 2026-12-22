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
  | { status: 'insufficient-data'; comparedProviders: MarketPriceProvider[]; staleProviders: MarketPriceProvider[]; unknownFreshnessProviders: MarketPriceProvider[] }
  | { status: 'agreement'; comparedProviders: MarketPriceProvider[]; staleProviders: MarketPriceProvider[]; unknownFreshnessProviders: MarketPriceProvider[]; spreadPercent: number }
  | { status: 'divergence'; comparedProviders: MarketPriceProvider[]; staleProviders: MarketPriceProvider[]; unknownFreshnessProviders: MarketPriceProvider[]; spreadPercent: number }
  | { status: 'outlier'; comparedProviders: MarketPriceProvider[]; staleProviders: MarketPriceProvider[]; unknownFreshnessProviders: MarketPriceProvider[]; outlierProvider: MarketPriceProvider; outlierDeviationPercent: number; consensusProviders: MarketPriceProvider[] };

function relativeDifferencePercent(a: number, b: number): number {
  return (Math.abs(a - b) / Math.min(a, b)) * 100;
}

export function detectMarketPriceAnomaly(
  observations: MarketPriceObservation[],
  options: { nowMs?: number; maxAgeMs?: number; agreementThresholdPercent?: number } = {},
): MarketPriceAnomaly {
  const nowMs = options.nowMs ?? Date.now();
  const maxAgeMs = options.maxAgeMs ?? 15 * 60 * 1000;
  const threshold = options.agreementThresholdPercent ?? 3;
  const staleProviders: MarketPriceProvider[] = [];
  const unknownFreshnessProviders: MarketPriceProvider[] = [];
  const fresh: MarketPriceObservation[] = [];

  for (const observation of observations) {
    if (!Number.isFinite(observation.priceUsd) || observation.priceUsd <= 0) continue;
    if (!observation.updatedAt) {
      unknownFreshnessProviders.push(observation.provider);
      fresh.push(observation);
      continue;
    }
    const timestamp = Date.parse(observation.updatedAt);
    if (!Number.isFinite(timestamp)) {
      unknownFreshnessProviders.push(observation.provider);
      fresh.push(observation);
    } else if (nowMs - timestamp > maxAgeMs) {
      staleProviders.push(observation.provider);
    } else {
      fresh.push(observation);
    }
  }

  const comparedProviders = fresh.map((item) => item.provider);
  const base = { comparedProviders, staleProviders, unknownFreshnessProviders };
  if (fresh.length < 2) return { status: 'insufficient-data', ...base };

  const sorted = [...fresh].sort((a, b) => a.priceUsd - b.priceUsd);
  const spreadPercent = relativeDifferencePercent(sorted[0].priceUsd, sorted[sorted.length - 1].priceUsd);
  if (fresh.length === 2) {
    return spreadPercent <= threshold
      ? { status: 'agreement', ...base, spreadPercent }
      : { status: 'divergence', ...base, spreadPercent };
  }

  const lowPairSpread = relativeDifferencePercent(sorted[0].priceUsd, sorted[1].priceUsd);
  const highPairSpread = relativeDifferencePercent(sorted[1].priceUsd, sorted[2].priceUsd);
  if (spreadPercent <= threshold) return { status: 'agreement', ...base, spreadPercent };

  if (lowPairSpread <= threshold && highPairSpread > threshold) {
    return {
      status: 'outlier',
      ...base,
      outlierProvider: sorted[2].provider,
      outlierDeviationPercent: relativeDifferencePercent(sorted[2].priceUsd, (sorted[0].priceUsd + sorted[1].priceUsd) / 2),
      consensusProviders: [sorted[0].provider, sorted[1].provider],
    };
  }
  if (highPairSpread <= threshold && lowPairSpread > threshold) {
    return {
      status: 'outlier',
      ...base,
      outlierProvider: sorted[0].provider,
      outlierDeviationPercent: relativeDifferencePercent(sorted[0].priceUsd, (sorted[1].priceUsd + sorted[2].priceUsd) / 2),
      consensusProviders: [sorted[1].provider, sorted[2].provider],
    };
  }

  return { status: 'divergence', ...base, spreadPercent };
}
