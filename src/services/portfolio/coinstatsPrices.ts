import type { ActiveChainId } from '../../types/chain';

interface CoinStatsPrice {
  address: string;
  priceUsd: number | null;
  priceChange24h: number | null;
  symbol?: string;
  name?: string;
}

export async function fetchCoinStatsPrices(
  chain: ActiveChainId,
  addresses: string[]
): Promise<Record<string, CoinStatsPrice>> {
  const unique = Array.from(new Set(addresses.filter(Boolean)));
  if (unique.length === 0) return {};
  try {
    const response = await fetch('/api/chains/coinstats/prices', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      credentials: 'same-origin',
      body: JSON.stringify({ chain, addresses: unique }),
    });
    if (!response.ok) return {};
    const payload = await response.json();
    if (!payload || payload.chain !== chain || !payload.prices || typeof payload.prices !== 'object') return {};
    const safe: Record<string, CoinStatsPrice> = Object.create(null);
    for (const [rawKey, value] of Object.entries(payload.prices as Record<string, any>)) {
      if (!value || typeof value !== 'object' || typeof value.address !== 'string') continue;
      const key = chain === 'solana' ? rawKey.trim() : rawKey.toLowerCase();
      const address = chain === 'solana' ? value.address.trim() : value.address.toLowerCase();
      const priceUsd = typeof value.priceUsd === 'number' && Number.isFinite(value.priceUsd) && value.priceUsd > 0 ? value.priceUsd : null;
      const priceChange24h = typeof value.priceChange24h === 'number' && Number.isFinite(value.priceChange24h) && value.priceChange24h > -100 ? value.priceChange24h : null;
      if (key !== address || !unique.some((item) => (chain === 'solana' ? item.trim() : item.toLowerCase()) === key) || priceUsd === null) continue;
      safe[key] = { address, priceUsd, priceChange24h,
        ...(typeof value.symbol === 'string' ? { symbol: value.symbol.slice(0, 40) } : {}),
        ...(typeof value.name === 'string' ? { name: value.name.slice(0, 100) } : {}),
      };
    }
    return safe;
  } catch {
    return {};
  }
}
