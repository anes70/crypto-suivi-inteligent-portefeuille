import type { TokenHolding } from '../../types/portfolio';
import { classifyTokenMetrics } from '../onchain/marketMetrics';
import { getAssetFamily } from './assetFamily';

export interface AllocationSlice {
  label: string;
  valueUsd: number;
  pct: number;
  /** Détail par token et par réseau. */
  parts: { symbol: string; chain: string; valueUsd: number }[];
}

const FAMILY_LABELS = { BTC: 'Bitcoin', ETH: 'Ethereum', SOL: 'Solana' };
const MAX_SLICES = 7;

/** Regroupe par crypto : BTC, ETH et SOL toutes chaînes confondues (reconnus par contrat), puis les stablecoins. */
export function buildAssetAllocation(holdings: TokenHolding[]): AllocationSlice[] {
  const groups = new Map<string, { label: string; parts: AllocationSlice['parts'] }>();
  for (const h of holdings) {
    if (!Number.isFinite(h.valueUsd) || h.valueUsd <= 0) continue;
    const family = getAssetFamily(h);
    const stable = !family && classifyTokenMetrics(h).sector === 'Stablecoin';
    const key = family ?? (stable ? 'stable' : `${h.chain}:${h.address}`);
    const label = family ? FAMILY_LABELS[family] : stable ? 'Stablecoins' : h.symbol.slice(0, 12);
    const group = groups.get(key) ?? { label, parts: [] };
    group.parts.push({ symbol: h.symbol.slice(0, 12), chain: h.chain, valueUsd: h.valueUsd });
    groups.set(key, group);
  }
  const total = [...groups.values()].flatMap((g) => g.parts).reduce((sum, p) => sum + p.valueUsd, 0);
  if (!(total > 0)) return [];
  const slice = (label: string, parts: AllocationSlice['parts']): AllocationSlice => {
    const valueUsd = parts.reduce((sum, p) => sum + p.valueUsd, 0);
    return { label, valueUsd, pct: (valueUsd / total) * 100, parts: [...parts].sort((a, b) => b.valueUsd - a.valueUsd) };
  };
  const slices = [...groups.values()].map((g) => slice(g.label, g.parts)).sort((a, b) => b.valueUsd - a.valueUsd);
  if (slices.length <= MAX_SLICES) return slices;
  return [...slices.slice(0, MAX_SLICES - 1), slice('Autres', slices.slice(MAX_SLICES - 1).flatMap((s) => s.parts))];
}
