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
  fetchedAt?: number;
}

const DEFI_CLIENT_CACHE_TTL_MS = 60 * 60_000;

function defiCacheKey(wallet: TrackedWallet): string {
  const address = wallet.chain === 'solana' ? wallet.address.trim() : wallet.address.trim().toLowerCase();
  return `meridian:coinstats:defi:v1:${wallet.chain}:${address}`;
}

function readCachedDeFi(wallet: TrackedWallet): CoinStatsDeFiResult | null {
  try {
    if (typeof window === 'undefined') return null;
    const raw = window.localStorage.getItem(defiCacheKey(wallet));
    if (!raw) return null;
    const cached = JSON.parse(raw);
    const fetchedAt = Number(cached?.fetchedAt);
    if (!Number.isFinite(fetchedAt) || Date.now() - fetchedAt >= DEFI_CLIENT_CACHE_TTL_MS || !cached?.data) {
      window.localStorage.removeItem(defiCacheKey(wallet));
      return null;
    }
    return { ...cached.data, fetchedAt, cached: true } as CoinStatsDeFiResult;
  } catch {
    return null;
  }
}

function saveCachedDeFi(wallet: TrackedWallet, data: CoinStatsDeFiResult): void {
  try {
    if (typeof window === 'undefined') return;
    window.localStorage.setItem(defiCacheKey(wallet), JSON.stringify({
      fetchedAt: data.fetchedAt || Date.now(),
      data,
    }));
  } catch {
    // The server cache remains available if browser storage is disabled or full.
  }
}

export async function fetchCoinStatsDeFi(
  wallet: TrackedWallet,
  options: { forceRefresh?: boolean } = {}
): Promise<CoinStatsDeFiResult> {
  if (!options.forceRefresh) {
    const cached = readCachedDeFi(wallet);
    if (cached) return cached;
  }

  const response = await fetch('/api/coinstats/wallet/defi', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ chain: wallet.chain, address: wallet.address, forceRefresh: options.forceRefresh === true }),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.error || `Erreur CoinStats HTTP ${response.status}.`);
  const result = { ...payload, fetchedAt: Number(payload?.fetchedAt) || Date.now() } as CoinStatsDeFiResult;
  saveCachedDeFi(wallet, result);
  return result;
}
