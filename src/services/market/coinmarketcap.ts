export interface CoinMarketCapQuote {
  id: number | null;
  name: string | null;
  symbol: string;
  priceUsd: number;
  marketCapUsd: number | null;
  volume24hUsd: number | null;
  percentChange1h: number | null;
  percentChange24h: number | null;
  percentChange7d: number | null;
  lastUpdated: string | null;
}

export async function fetchCoinMarketCapQuote(symbol: string, name?: string, contractAddress?: string): Promise<CoinMarketCapQuote> {
  const normalizedSymbol = symbol.trim().toUpperCase();
  if (!/^[A-Z0-9]{2,15}$/.test(normalizedSymbol)) {
    throw new Error('Symbole crypto invalide.');
  }

  const response = await fetch('/api/market/coinmarketcap/quotes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ symbol: normalizedSymbol, ...(name ? { name } : {}), ...(contractAddress ? { contractAddress } : {}) }),
  });
  const payload = await response.json();
  if (!response.ok) {
    throw new Error(payload?.error || 'Impossible de récupérer le cours CoinMarketCap.');
  }

  const quote = Array.isArray(payload?.quotes)
    ? payload.quotes.find((item: CoinMarketCapQuote) => item?.symbol === normalizedSymbol)
    : null;
  if (!quote || typeof quote.priceUsd !== 'number' || !Number.isFinite(quote.priceUsd)) {
    throw new Error(`CoinMarketCap ne retourne aucun cours valide pour ${normalizedSymbol}.`);
  }
  return quote as CoinMarketCapQuote;
}
