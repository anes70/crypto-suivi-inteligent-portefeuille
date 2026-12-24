import type { ActiveChainId } from '../../types/chain';
import type { CoinMarketCapQuote } from './coinmarketcap';
import type { CoinStatsQuote } from './coinstats';

function normalizeAssetName(value: string | null | undefined): string {
  return value?.trim().toLowerCase().replace(/\s+/g, ' ') ?? '';
}

type AssetIdentity = {
  chain: ActiveChainId;
  symbol: string;
  name: string;
  address: string;
  isNative: boolean;
};

function normalizeContractAddress(chain: ActiveChainId, address: string): string {
  const trimmed = address.trim();
  // Solana mint addresses are base58 and case-sensitive. EVM addresses are not.
  return chain === 'solana' ? trimmed : trimmed.toLowerCase();
}

export function resolveComparableCoinStatsQuote(
  cmcQuote: CoinMarketCapQuote | null,
  coinStatsQuotes: CoinStatsQuote[],
  asset: AssetIdentity,
): CoinStatsQuote | null {
  if (!cmcQuote || cmcQuote.symbol.trim().toUpperCase() !== asset.symbol.trim().toUpperCase()) return null;
  const match = resolveCoinStatsQuoteForAsset(coinStatsQuotes, asset);
  if (!match) return null;
  // Contract identity is stronger than display-name spelling for non-native assets.
  if (asset.isNative && normalizeAssetName(match.name) !== normalizeAssetName(cmcQuote.name)) return null;
  return match;
}

export function resolveCoinStatsQuoteForAsset(
  coinStatsQuotes: CoinStatsQuote[],
  asset: AssetIdentity,
): CoinStatsQuote | null {
  const expectedSymbol = asset.symbol.trim().toUpperCase();
  const expectedName = normalizeAssetName(asset.name);
  if (!expectedSymbol || !expectedName) return null;

  if (!asset.isNative) {
    const expectedAddress = normalizeContractAddress(asset.chain, asset.address);
    if (!expectedAddress) return null;
    const contractMatches = coinStatsQuotes.filter((quote) =>
      Array.isArray(quote.contractAddresses) &&
      quote.contractAddresses.some((address) =>
        normalizeContractAddress(asset.chain, address) === expectedAddress
      )
    );
    if (contractMatches.length === 1) return contractMatches[0];
    if (contractMatches.length > 1) {
      const disambiguated = contractMatches.filter((quote) =>
        quote.symbol.trim().toUpperCase() === expectedSymbol &&
        normalizeAssetName(quote.name) === expectedName
      );
      return disambiguated.length === 1 ? disambiguated[0] : null;
    }
    return null;
  }

  const matches = coinStatsQuotes.filter((quote) =>
    quote.symbol.trim().toUpperCase() === expectedSymbol &&
    normalizeAssetName(quote.name) === expectedName
  );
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
