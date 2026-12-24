export interface CoinStatsQuote {
  id: string | null;
  name: string | null;
  symbol: string;
  contractAddresses: string[];
  priceUsd: number;
  marketCapUsd: number | null;
  volume24hUsd: number | null;
  percentChange1h: number | null;
  percentChange24h: number | null;
  percentChange7d: number | null;
  rank: number | null;
  cached?: boolean;
  stale?: boolean;
}

export async function fetchCoinStatsQuotes(symbol: string, contractAddress?: string, chain: 'base' | 'solana' | 'robinhood' = 'base'): Promise<CoinStatsQuote[]> {
  const normalizedSymbol = symbol.trim().toUpperCase();
  if (!/^[A-Z0-9]{2,15}$/.test(normalizedSymbol)) {
    throw new Error('Symbole crypto invalide.');
  }

  const response = await fetch('/api/market/coinstats/quotes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ symbol: normalizedSymbol, chain, ...(contractAddress ? { contractAddress } : {}) }),
  });
  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload?.error || 'Impossible de récupérer les cours CoinStats.');
  }

  if (!Array.isArray(payload?.quotes)) {
    throw new Error('Réponse CoinStats invalide.');
  }
  return payload.quotes.filter((quote: CoinStatsQuote) => {
    if (typeof quote?.priceUsd !== 'number' || !Number.isFinite(quote.priceUsd) || quote.priceUsd <= 0) return false;
    if (!contractAddress) return quote.symbol === normalizedSymbol;
    const normalize = (value: string) => chain === 'solana' ? value.trim() : value.trim().toLowerCase();
    return Array.isArray(quote.contractAddresses) &&
      quote.contractAddresses.some((address) => normalize(address) === normalize(contractAddress));
  }).map((quote: CoinStatsQuote) => ({
    ...quote,
    cached: payload.cached === true,
    stale: payload.stale === true,
  }));
}
