export interface CoinGeckoMarketQuote {
  id: string;
  name: string | null;
  symbol: string;
  contractAddress: string | null;
  priceUsd: number;
  marketCapUsd: number | null;
  volume24hUsd: number | null;
  percentChange24h: number | null;
  lastUpdated: string | null;
}

export async function fetchCoinGeckoMarketQuote(input: {
  chain: 'base' | 'solana' | 'robinhood';
  symbol: string;
  name?: string;
  contractAddress?: string;
  isNative: boolean;
}): Promise<CoinGeckoMarketQuote> {
  const symbol = input.symbol.trim().toUpperCase();
  if (!/^[A-Z0-9]{2,15}$/.test(symbol)) throw new Error('Symbole crypto invalide.');
  if (!input.isNative && !input.contractAddress) {
    throw new Error('Adresse de contrat requise pour identifier ce token.');
  }

  const response = await fetch('/api/market/coingecko/quotes', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      chain: input.chain,
      symbol,
      ...(input.name ? { name: input.name } : {}),
      ...(input.contractAddress ? { contractAddress: input.contractAddress } : {}),
      isNative: input.isNative,
    }),
  });
  const payload = await response.json();
  if (!response.ok) throw new Error(payload?.error || 'Impossible de récupérer le cours CoinGecko.');
  const quote = payload?.quote as CoinGeckoMarketQuote | undefined;
  if (!quote || typeof quote.priceUsd !== 'number' || !Number.isFinite(quote.priceUsd) || quote.priceUsd <= 0) {
    throw new Error('Réponse CoinGecko invalide.');
  }
  if (quote.symbol !== symbol) throw new Error('Le symbole CoinGecko ne correspond pas au token demandé.');
  return quote;
}
