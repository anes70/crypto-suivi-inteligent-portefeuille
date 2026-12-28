import type { TokenHolding } from '../../types/portfolio';
import { classifyTokenMetrics } from '../onchain/marketMetrics';
import { ASSET_FAMILIES, getAssetFamily, type AssetFamily } from './assetFamily';

export interface AllocationSlice {
  label: string;
  valueUsd: number;
  pct: number;
  logoUrl?: string;
  family: AssetFamily | null;
  chains: string[];
}

export interface Allocation {
  slices: AllocationSlice[];
  /** Totaux BTC / ETH / SOL, tokens liés compris (JupSOL compte dans SOL). */
  families: { family: AssetFamily; pct: number }[];
}

const MAX_SLICES = 12;

/**
 * Une ligne par token, le même token sur deux réseaux étant additionné (cbBTC Base + Solana).
 * Seuls les contrats reconnus et les actifs natifs sont fusionnés : un faux « cbBTC » reste à part.
 */
export function buildAssetAllocation(holdings: TokenHolding[]): Allocation {
  const groups = new Map<string, Omit<AllocationSlice, 'pct'>>();
  for (const h of holdings) {
    if (!Number.isFinite(h.valueUsd) || h.valueUsd <= 0) continue;
    const family = getAssetFamily(h);
    const symbol = h.symbol.slice(0, 12).toUpperCase();
    const stable = !family && classifyTokenMetrics(h).sector === 'Stablecoin';
    // SOL emballé (wSOL) et WETH sont la même chose que l'actif natif.
    const name = symbol === 'WSOL' && family === 'SOL' ? 'SOL' : symbol === 'WETH' && family === 'ETH' ? 'ETH' : symbol;
    const key = family || stable ? name : `${h.chain}:${h.address}`;
    const group = groups.get(key) ?? { label: name, valueUsd: 0, family, chains: [] };
    group.valueUsd += h.valueUsd;
    group.logoUrl ??= h.logoUrl;
    if (!group.chains.includes(h.chain)) group.chains.push(h.chain);
    groups.set(key, group);
  }
  const all = [...groups.values()].sort((a, b) => b.valueUsd - a.valueUsd);
  const total = all.reduce((sum, g) => sum + g.valueUsd, 0);
  if (!(total > 0)) return { slices: [], families: [] };
  const rest = all.slice(MAX_SLICES - 1);
  const shown = all.length <= MAX_SLICES ? all : [
    ...all.slice(0, MAX_SLICES - 1),
    { label: 'Autres', valueUsd: rest.reduce((sum, g) => sum + g.valueUsd, 0), family: null, chains: [] },
  ];
  return {
    slices: shown.map((g) => ({ ...g, pct: (g.valueUsd / total) * 100 })),
    families: ASSET_FAMILIES
      .map((family) => ({ family, pct: (all.filter((g) => g.family === family).reduce((sum, g) => sum + g.valueUsd, 0) / total) * 100 }))
      .filter((f) => f.pct > 0),
  };
}
