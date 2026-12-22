import type { ActiveChainId } from '../../types/chain';
import type { CostBasisEntry, CostBasisSource } from '../../types/pnl';

const COST_BASIS_KEY = 'meridian.cost_basis.v1';

export function makeCostBasisKey(
  chain: ActiveChainId,
  tokenAddress: string,
  walletAddress?: string
): string {
  const normalizedToken = chain !== 'solana' ? tokenAddress.toLowerCase() : tokenAddress.trim();
  if (!walletAddress) return `${chain}:${normalizedToken}`;
  const normalizedWallet = chain !== 'solana' ? walletAddress.toLowerCase() : walletAddress.trim();
  return `${chain}:${normalizedToken}:${normalizedWallet}`;
}

export function loadCostBasisMap(): Record<string, CostBasisEntry> {
  try {
    const raw = localStorage.getItem(COST_BASIS_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
  }
}

export function saveCostBasisEntry(
  chain: ActiveChainId,
  tokenAddress: string,
  avgBuyPriceUsd: number,
  source: CostBasisSource,
  txCount?: number,
  walletAddress?: string
): Record<string, CostBasisEntry> {
  const map = loadCostBasisMap();
  const key = makeCostBasisKey(chain, tokenAddress, walletAddress);
  map[key] = {
    key,
    chain,
    tokenAddress,
    ...(walletAddress ? { walletAddress } : {}),
    avgBuyPriceUsd,
    source,
    updatedAt: Date.now(),
    txCount,
  };
  try {
    localStorage.setItem(COST_BASIS_KEY, JSON.stringify(map));
  } catch {
    // ignore storage errors
  }
  return map;
}

export function deleteCostBasisEntry(
  chain: ActiveChainId,
  tokenAddress: string,
  walletAddress?: string
): Record<string, CostBasisEntry> {
  const map = loadCostBasisMap();
  delete map[makeCostBasisKey(chain, tokenAddress, walletAddress)];
  // Remove the legacy token-wide entry too so it cannot reappear as a fallback.
  if (walletAddress) delete map[makeCostBasisKey(chain, tokenAddress)];
  try {
    localStorage.setItem(COST_BASIS_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
  return map;
}
