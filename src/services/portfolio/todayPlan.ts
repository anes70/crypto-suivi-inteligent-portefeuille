import { getAssetFamily, sumFamilyValueUsd, type AssetFamily } from './assetFamily';
import type { CycleLevels } from '../analysis/cycleLevels';
import type { TokenHolding } from '../../types/portfolio';

export interface TodayCandidate {
  key: string;
  label: string;
  holding: TokenHolding;
  holdings: TokenHolding[];
  positionUsd: number;
}

const STABLES = new Set(['USDC', 'USDBC', 'USDT', 'DAI', 'EURC', 'PYUSD', 'USDS']);
const CHAIN_NAMES: Record<TokenHolding['chain'], string> = { base: 'Base', solana: 'Solana', robinhood: 'Robinhood' };

export function groupTodayHoldings(holdings: TokenHolding[]): TodayCandidate[] {
  const groups = new Map<string, TokenHolding[]>();
  for (const holding of holdings) {
    if (!(holding.valueUsd > 0) || STABLES.has(holding.symbol.toUpperCase())) continue;
    const family = getAssetFamily(holding);
    const key = family ? `family:${family}` : `token:${holding.chain}:${holding.address}`;
    groups.set(key, [...(groups.get(key) ?? []), holding]);
  }
  return [...groups.entries()].map(([key, group]) => {
    const family = getAssetFamily(group[0]);
    const representative = [...group].sort((a, b) => b.valueUsd - a.valueUsd)[0];
    const symbols = [...new Set(group.map((h) => h.symbol))];
    const chains = [...new Set(group.map((h) => CHAIN_NAMES[h.chain]))];
    const label = symbols.length === 1 && chains.length > 1
      ? `${symbols[0]} (${chains.join(' + ')})`
      : symbols.join(' · ');
    const positionUsd = family
      ? sumFamilyValueUsd(holdings, family as AssetFamily)
      : group.reduce((sum, h) => sum + h.valueUsd, 0);
    return { key, label, holding: representative, holdings, positionUsd };
  });
}

export function reachedProfitLevels(levels: CycleLevels | null, currentPriceUsd: number) {
  if (!levels || !Number.isFinite(currentPriceUsd) || currentPriceUsd <= 0) return [];
  return levels.sell.filter((level) => Number.isFinite(level.price) && level.price > 0 && currentPriceUsd >= level.price);
}
