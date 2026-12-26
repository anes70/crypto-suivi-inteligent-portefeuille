export interface CoinStatsMarketOverview {
  source: 'coinstats';
  fetchedAt: number;
  cached?: boolean;
  market: {
    marketCap?: number;
    volume?: number;
    btcDominance?: number;
    marketCapChange?: number;
    volumeChange?: number;
    btcDominanceChange?: number;
  };
  coins: Array<{
    id: string | null;
    name: string;
    symbol: string;
    priceUsd: number | null;
    change24h: number | null;
    marketCapUsd: number | null;
    icon: string | null;
  }>;
}

export async function fetchCoinStatsMarketOverview(): Promise<CoinStatsMarketOverview> {
  const response = await fetch('/api/market/coinstats/overview', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.error || `CoinStats HTTP ${response.status}.`);
  if (!payload?.market || !Array.isArray(payload.coins)) throw new Error('Réponse marché CoinStats incomplète.');
  return payload as CoinStatsMarketOverview;
}

export interface CoinStatsFearGreed {
  value: number;
  yesterday: number | null;
  lastWeek: number | null;
}

export async function fetchCoinStatsFearGreed(): Promise<CoinStatsFearGreed> {
  const response = await fetch('/api/market/coinstats/fear-greed', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: '{}',
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok || typeof payload?.value !== 'number') throw new Error(payload?.error || `CoinStats HTTP ${response.status}.`);
  return payload as CoinStatsFearGreed;
}
