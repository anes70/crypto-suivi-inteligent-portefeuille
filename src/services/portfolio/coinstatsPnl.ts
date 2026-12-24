import type { TrackedWallet } from '../../types/wallet';

interface UsdValue { USD?: number }
interface PnlBucket {
  allTime?: UsdValue;
  hour24?: UsdValue;
  unrealized?: UsdValue;
  realized?: UsdValue;
  lastTrade?: UsdValue;
}
export interface CoinStatsPnlHolding {
  count?: number;
  coin?: { symbol?: string; name?: string; icon?: string };
  price?: UsdValue;
  profit?: PnlBucket;
  profitPercent?: PnlBucket;
  totalCost?: UsdValue;
}
export interface CoinStatsWalletPnl {
  result?: CoinStatsPnlHolding[];
  summary?: {
    totalValue?: UsdValue;
    totalCost?: UsdValue;
    profit?: PnlBucket;
    profitPercent?: PnlBucket;
  };
  source?: string;
}

export async function fetchCoinStatsWalletPnl(wallet: TrackedWallet): Promise<CoinStatsWalletPnl> {
  const response = await fetch('/api/coinstats/wallet/pl', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chain: wallet.chain, address: wallet.address }),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.error || `Erreur CoinStats HTTP ${response.status}.`);
  return payload as CoinStatsWalletPnl;
}
