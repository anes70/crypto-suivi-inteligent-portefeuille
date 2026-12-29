export interface CoinStatsDiscoveryCoin {
  id: string | null;
  name: string;
  symbol: string;
  rank: number | null;
  priceUsd: number | null;
  marketCapUsd: number | null;
  volume24hUsd: number | null;
  percentChange24h: number | null;
  percentChange7d: number | null;
  percentChange1m: number | null;
  availableSupply: number | null;
  totalSupply: number | null;
  fullyDilutedValuationUsd: number | null;
  liquidityScore: number | null;
  volatilityScore: number | null;
  marketCapScore: number | null;
  riskScore: number | null;
  websiteUrl: string | null;
  redditUrl: string | null;
  twitterUrl: string | null;
  explorers: string[];
  icon: string | null;
  contractAddresses: string[];
}

export interface CoinStatsDiscoveryResponse {
  source: 'coinstats';
  fetchedAt: number;
  cached: boolean;
  coins: CoinStatsDiscoveryCoin[];
}

export async function fetchCoinStatsDiscovery(): Promise<CoinStatsDiscoveryResponse> {
  const response = await fetch('/api/market/coinstats/discovery', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.error || `CoinStats HTTP ${response.status}.`);
  if (payload?.source !== 'coinstats' || !Array.isArray(payload?.coins) || typeof payload?.fetchedAt !== 'number') {
    throw new Error('Réponse CoinStats de découverte incomplète.');
  }
  return payload as CoinStatsDiscoveryResponse;
}
