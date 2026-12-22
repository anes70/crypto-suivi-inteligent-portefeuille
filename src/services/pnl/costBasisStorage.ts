import type { ActiveChainId } from '../../types/chain';
import type { CostBasisEntry, CostBasisSource } from '../../types/pnl';

const COST_BASIS_KEY = 'meridian.cost_basis.v1';
const VALID_CHAINS = new Set<ActiveChainId>(['base', 'solana', 'robinhood']);
const VALID_SOURCES = new Set<CostBasisSource>(['manual', 'onchain-import']);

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

/** Keep only well-formed entries from persisted browser data. */
export function sanitizeCostBasisMap(value: unknown): Record<string, CostBasisEntry> {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return {};

  const safeMap: Record<string, CostBasisEntry> = Object.create(null);
  for (const [storedKey, candidate] of Object.entries(value)) {
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) continue;
    const entry = candidate as Partial<CostBasisEntry>;
    if (
      typeof entry.chain !== 'string' ||
      !VALID_CHAINS.has(entry.chain as ActiveChainId) ||
      typeof entry.tokenAddress !== 'string' ||
      entry.tokenAddress.trim().length === 0 ||
      (entry.walletAddress !== undefined &&
        (typeof entry.walletAddress !== 'string' || entry.walletAddress.trim().length === 0)) ||
      typeof entry.avgBuyPriceUsd !== 'number' ||
      !Number.isFinite(entry.avgBuyPriceUsd) ||
      entry.avgBuyPriceUsd <= 0 ||
      typeof entry.source !== 'string' ||
      !VALID_SOURCES.has(entry.source as CostBasisSource) ||
      typeof entry.updatedAt !== 'number' ||
      !Number.isFinite(entry.updatedAt) ||
      entry.updatedAt < 0 ||
      (entry.txCount !== undefined &&
        (!Number.isInteger(entry.txCount) || entry.txCount < 0))
    ) {
      continue;
    }

    const expectedKey = makeCostBasisKey(
      entry.chain as ActiveChainId,
      entry.tokenAddress,
      entry.walletAddress
    );
    if (storedKey !== expectedKey || entry.key !== expectedKey) continue;

    safeMap[expectedKey] = {
      key: expectedKey,
      chain: entry.chain as ActiveChainId,
      tokenAddress: entry.tokenAddress,
      ...(entry.walletAddress ? { walletAddress: entry.walletAddress } : {}),
      avgBuyPriceUsd: entry.avgBuyPriceUsd,
      source: entry.source as CostBasisSource,
      updatedAt: entry.updatedAt,
      ...(entry.txCount !== undefined ? { txCount: entry.txCount } : {}),
    };
  }
  return safeMap;
}

export function loadCostBasisMap(): Record<string, CostBasisEntry> {
  try {
    const raw = localStorage.getItem(COST_BASIS_KEY);
    if (!raw) return {};
    return sanitizeCostBasisMap(JSON.parse(raw));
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

export function deleteCostBasisEntryFromMap(
  source: Record<string, CostBasisEntry>,
  chain: ActiveChainId,
  tokenAddress: string,
  walletAddress?: string,
  preserveWalletAddresses: string[] = []
): Record<string, CostBasisEntry> {
  const map = { ...source };
  const scopedKey = makeCostBasisKey(chain, tokenAddress, walletAddress);
  delete map[scopedKey];

  // Migrate a legacy shared entry to the other known wallets before removing it.
  // This prevents deleting one wallet's PMA from silently erasing it for every wallet.
  if (walletAddress) {
    const legacyKey = makeCostBasisKey(chain, tokenAddress);
    const legacyEntry = map[legacyKey];
    if (legacyEntry) {
      for (const otherWallet of preserveWalletAddresses) {
        if (!otherWallet || makeCostBasisKey(chain, tokenAddress, otherWallet) === scopedKey) continue;
        const otherKey = makeCostBasisKey(chain, tokenAddress, otherWallet);
        if (!map[otherKey]) {
          map[otherKey] = {
            ...legacyEntry,
            key: otherKey,
            walletAddress: otherWallet,
          };
        }
      }
      if (preserveWalletAddresses.length > 0) delete map[legacyKey];
    }
  }
  return map;
}

export function deleteCostBasisEntry(
  chain: ActiveChainId,
  tokenAddress: string,
  walletAddress?: string,
  preserveWalletAddresses: string[] = []
): Record<string, CostBasisEntry> {
  const map = deleteCostBasisEntryFromMap(
    loadCostBasisMap(),
    chain,
    tokenAddress,
    walletAddress,
    preserveWalletAddresses
  );
  try {
    localStorage.setItem(COST_BASIS_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
  return map;
}
