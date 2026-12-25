import type { ActiveChainId } from '../../types/chain';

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
}

export async function fetchCoinStatsQuotes(symbol: string, chain: ActiveChainId, contractAddress?: string): Promise<CoinStatsQuote[]> {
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
  return payload.quotes.filter((quote: CoinStatsQuote) =>
    quote?.symbol === normalizedSymbol &&
    typeof quote.priceUsd === 'number' &&
    Number.isFinite(quote.priceUsd)
  );
}
