import type { TrackedWallet } from '../../types/wallet';

export interface CoinStatsDeFiPosition {
  id?: string;
  name?: string;
  logo?: string;
  chain?: string;
  totalValue?: { USD?: number };
  investments?: Array<{
    name?: string;
    symbols?: string;
    value?: { USD?: number };
    assets?: Array<{ title?: string; symbol?: string; amount?: number; price?: { USD?: number }; address?: string }>;
  }>;
}

export interface CoinStatsDeFiResult {
  totalAssets?: { USD?: number; ETH?: number; BTC?: number };
  protocols?: CoinStatsDeFiPosition[];
  failedChains?: string[];
  source?: string;
  cached?: boolean;
}

export async function fetchCoinStatsDeFi(wallet: TrackedWallet): Promise<CoinStatsDeFiResult> {
  const response = await fetch('/api/coinstats/wallet/defi', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chain: wallet.chain, address: wallet.address }),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.error || `Erreur CoinStats HTTP ${response.status}.`);
  return payload as CoinStatsDeFiResult;
}
