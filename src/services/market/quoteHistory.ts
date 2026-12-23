export type MarketHistoryProvider = 'CoinMarketCap' | 'CoinStats' | 'CoinGecko';

export interface MarketQuoteHistoryEntry {
  assetKey: string;
  provider: MarketHistoryProvider;
  priceUsd: number;
  fetchedAt: number;
  marketUpdatedAt: string | null;
}

export const MARKET_QUOTE_HISTORY_STORAGE_KEY = 'meridian.market_quote_history.v1';
export const MAX_MARKET_QUOTE_HISTORY_PER_ASSET = 120;

const PROVIDERS = new Set<MarketHistoryProvider>(['CoinMarketCap', 'CoinStats', 'CoinGecko']);

export function isValidMarketQuoteHistoryEntry(value: unknown): value is MarketQuoteHistoryEntry {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const entry = value as Partial<MarketQuoteHistoryEntry>;
  return typeof entry.assetKey === 'string' && entry.assetKey.trim().length > 0 &&
    PROVIDERS.has(entry.provider as MarketHistoryProvider) &&
    typeof entry.priceUsd === 'number' && Number.isFinite(entry.priceUsd) && entry.priceUsd > 0 &&
    typeof entry.fetchedAt === 'number' && Number.isFinite(entry.fetchedAt) && entry.fetchedAt > 0 &&
    (entry.marketUpdatedAt === null ||
      (typeof entry.marketUpdatedAt === 'string' && Number.isFinite(Date.parse(entry.marketUpdatedAt))));
}

export function sanitizeMarketQuoteHistory(value: unknown): MarketQuoteHistoryEntry[] {
  if (!Array.isArray(value)) return [];
  return value.filter(isValidMarketQuoteHistoryEntry)
    .map((entry) => ({ ...entry, assetKey: entry.assetKey.trim() }))
    .sort((a, b) => a.fetchedAt - b.fetchedAt);
}

/** Keep at most 120 observations per asset; replace same-provider samples in the same minute. */
export function upsertMarketQuoteHistory(
  existing: unknown,
  entry: MarketQuoteHistoryEntry,
): MarketQuoteHistoryEntry[] {
  if (!isValidMarketQuoteHistoryEntry(entry)) return sanitizeMarketQuoteHistory(existing);
  const items = sanitizeMarketQuoteHistory(existing);
  const minute = Math.floor(entry.fetchedAt / 60_000);
  const duplicate = items.filter((item) =>
    item.assetKey === entry.assetKey &&
    item.provider === entry.provider &&
    Math.floor(item.fetchedAt / 60_000) === minute
  );
  const latestDuplicate = duplicate.reduce<MarketQuoteHistoryEntry | undefined>(
    (latest, item) => !latest || item.fetchedAt > latest.fetchedAt ? item : latest,
    undefined,
  );
  const retained = items.filter((item) => !duplicate.includes(item));
  retained.push(latestDuplicate && latestDuplicate.fetchedAt > entry.fetchedAt ? latestDuplicate : entry);

  const forAsset = retained
    .filter((item) => item.assetKey === entry.assetKey)
    .sort((a, b) => a.fetchedAt - b.fetchedAt);
  const retainedEntries = new Set(forAsset.slice(-MAX_MARKET_QUOTE_HISTORY_PER_ASSET));
  return retained
    .filter((item) => item.assetKey !== entry.assetKey || retainedEntries.has(item))
    .sort((a, b) => a.fetchedAt - b.fetchedAt);
}

export function findClosestProviderDifference(
  entry: MarketQuoteHistoryEntry,
  history: MarketQuoteHistoryEntry[],
  maxTimeGapMs = 5 * 60_000,
): { provider: MarketHistoryProvider; differencePercent: number; sampledAt: number } | null {
  if (!Number.isFinite(maxTimeGapMs) || maxTimeGapMs < 0 || entry.priceUsd <= 0) return null;
  const candidate = sanitizeMarketQuoteHistory(history)
    .filter((item) => item.assetKey === entry.assetKey && item.provider !== entry.provider &&
      item.priceUsd > 0 && Math.abs(item.fetchedAt - entry.fetchedAt) <= maxTimeGapMs)
    .sort((a, b) => Math.abs(a.fetchedAt - entry.fetchedAt) - Math.abs(b.fetchedAt - entry.fetchedAt))[0];
  if (!candidate) return null;
  return {
    provider: candidate.provider,
    differencePercent: ((entry.priceUsd - candidate.priceUsd) / candidate.priceUsd) * 100,
    sampledAt: candidate.fetchedAt,
  };
}

export interface MarketQuoteSpreadPoint {
  fetchedAt: number;
  provider: MarketHistoryProvider;
  comparedWith: MarketHistoryProvider;
  differencePercent: number;
}

/** Build deduplicated, time-aligned spread points for a lightweight history chart. */
export function buildMarketQuoteSpreadSeries(
  history: MarketQuoteHistoryEntry[],
  maxTimeGapMs = 5 * 60_000,
): MarketQuoteSpreadPoint[] {
  const entries = sanitizeMarketQuoteHistory(history);
  const points = new Map<string, MarketQuoteSpreadPoint>();
  for (const entry of entries) {
    const match = findClosestProviderDifference(entry, entries, maxTimeGapMs);
    if (!match) continue;
    const providerOrder = [entry.provider, match.provider].sort();
    const firstTime = Math.min(entry.fetchedAt, match.sampledAt);
    const secondTime = Math.max(entry.fetchedAt, match.sampledAt);
    const key = `${providerOrder[0]}:${providerOrder[1]}:${firstTime}:${secondTime}`;
    if (points.has(key)) continue;
    const canonicalEntryIsFirst = entry.provider === providerOrder[0];
    points.set(key, {
      fetchedAt: Math.round((entry.fetchedAt + match.sampledAt) / 2),
      provider: providerOrder[0],
      comparedWith: providerOrder[1],
      differencePercent: canonicalEntryIsFirst
        ? match.differencePercent
        : (-100 * match.differencePercent) / (100 + match.differencePercent),
    });
  }
  return [...points.values()].sort((a, b) => a.fetchedAt - b.fetchedAt);
}

function parseStoredMarketQuoteHistory(raw: string | null): MarketQuoteHistoryEntry[] {
  if (!raw) return [];
  const parsed: unknown = JSON.parse(raw);
  if (!Array.isArray(parsed)) {
    throw new Error('Format d’historique invalide.');
  }
  return sanitizeMarketQuoteHistory(parsed);
}

export function loadMarketQuoteHistory(assetKey: string): MarketQuoteHistoryEntry[] {
  try {
    const raw = localStorage.getItem(MARKET_QUOTE_HISTORY_STORAGE_KEY);
    return parseStoredMarketQuoteHistory(raw).filter((entry) => entry.assetKey === assetKey);
  } catch {
    throw new Error('Impossible de lire l’historique des cours sur cet appareil.');
  }
}

export function recordMarketQuoteHistory(entry: MarketQuoteHistoryEntry): MarketQuoteHistoryEntry[] {
  try {
    const raw = localStorage.getItem(MARKET_QUOTE_HISTORY_STORAGE_KEY);
    const next = upsertMarketQuoteHistory(parseStoredMarketQuoteHistory(raw), entry);
    localStorage.setItem(MARKET_QUOTE_HISTORY_STORAGE_KEY, JSON.stringify(next));
    return next.filter((item) => item.assetKey === entry.assetKey);
  } catch {
    throw new Error('Impossible d’enregistrer l’historique des cours sur cet appareil.');
  }
}

export function clearMarketQuoteHistory(assetKey: string): void {
  try {
    const raw = localStorage.getItem(MARKET_QUOTE_HISTORY_STORAGE_KEY);
    const next = parseStoredMarketQuoteHistory(raw)
      .filter((entry) => entry.assetKey !== assetKey);
    localStorage.setItem(MARKET_QUOTE_HISTORY_STORAGE_KEY, JSON.stringify(next));
  } catch {
    throw new Error('Impossible d’effacer l’historique des cours sur cet appareil.');
  }
}
