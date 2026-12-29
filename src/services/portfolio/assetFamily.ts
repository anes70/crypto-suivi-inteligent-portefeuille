import type { TokenHolding } from '../../types/portfolio';

export type AssetFamily = 'BTC' | 'ETH' | 'SOL';
export const ASSET_FAMILIES: AssetFamily[] = ['BTC', 'ETH', 'SOL'];

// Reconnaissance par adresse de contrat uniquement : une arnaque peut copier un symbole, pas une adresse.
const CONTRACT_FAMILIES: Record<TokenHolding['chain'], Record<string, AssetFamily>> = {
  base: {
    '0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf': 'BTC', // cbBTC
    '0x4200000000000000000000000000000000000006': 'ETH', // WETH
    '0x2ae3f1ec7f1f5012cfeab0185bfc7aa3cf0dec22': 'ETH', // cbETH
  },
  solana: {
    cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij: 'BTC', // cbBTC
    So11111111111111111111111111111111111111112: 'SOL', // wSOL
    jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v: 'SOL', // JupSOL
    J1toso1uCk3RLmjorhTtrVwY9HJ7X8V9yYac6Y7kGCPn: 'SOL', // JitoSOL
    mSoLzYCxHdYgdzU16g5QSh3i5K3z3KZK7ytfqcJm7So: 'SOL', // mSOL
  },
  robinhood: {},
};

const CBBTC_CONTRACTS: Record<'base' | 'solana', string> = {
  base: '0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf',
  solana: 'cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij',
};

export function isCbBtcHolding(holding: Pick<TokenHolding, 'chain' | 'address'>): boolean {
  if (holding.chain === 'base') return holding.address.trim().toLowerCase() === CBBTC_CONTRACTS.base;
  if (holding.chain === 'solana') return holding.address.trim() === CBBTC_CONTRACTS.solana;
  return false;
}

/** Returns every canonical cbBTC position, including when only one supported chain is held. */
export function getCrossChainCbBtcHoldings(holdings: TokenHolding[]): TokenHolding[] {
  return holdings.filter(isCbBtcHolding);
}

export interface CrossChainTokenGroup {
  key: string;
  symbol: string;
  holdings: TokenHolding[];
}

/** Groups well-matched token identities held on multiple chains. Ambiguous symbols alone never merge. */
export function getCrossChainTokenGroups(holdings: TokenHolding[]): CrossChainTokenGroup[] {
  const candidates = new Map<string, TokenHolding[]>();
  for (const holding of holdings) {
    if (isCbBtcHolding(holding)) {
      const group = candidates.get('canonical:cbbtc') ?? [];
      group.push(holding);
      candidates.set('canonical:cbbtc', group);
      continue;
    }
    if (holding.isNative || !holding.symbol.trim() || !holding.name.trim() || !Number.isFinite(holding.decimals)) continue;
    const identity = `${holding.symbol.trim().toLowerCase()}|${holding.name.trim().toLowerCase()}|${holding.decimals}`;
    const group = candidates.get(`metadata:${identity}`) ?? [];
    group.push(holding);
    candidates.set(`metadata:${identity}`, group);
  }

  return [...candidates.entries()].flatMap(([key, group]) => {
    const chains = new Set(group.map((holding) => holding.chain));
    if (key === 'canonical:cbbtc') return [{ key, symbol: group[0].symbol, holdings: group }];
    // Multiple wallets can hold one contract; distinct matching contracts on one chain are ambiguous.
    const hasAmbiguousChain = [...chains].some((chain) => new Set(
      group.filter((holding) => holding.chain === chain).map((holding) => holding.address.toLowerCase())
    ).size > 1);
    if (chains.size < 2 || hasAmbiguousChain) return [];
    return [{ key, symbol: group[0].symbol, holdings: group }];
  });
}

type FamilyHolding = Pick<TokenHolding, 'chain' | 'address' | 'isNative'>;

export function getAssetFamily(holding: Partial<FamilyHolding>): AssetFamily | null {
  const { chain, address, isNative } = holding;
  if (!chain) return null;
  if (isNative) return chain === 'solana' ? 'SOL' : 'ETH';
  if (!address) return null;
  return CONTRACT_FAMILIES[chain][chain === 'solana' ? address.trim() : address.trim().toLowerCase()] ?? null;
}

export function sumFamilyValueUsd(holdings: TokenHolding[], family: AssetFamily): number {
  return holdings.reduce(
    (total, h) => (getAssetFamily(h) === family && Number.isFinite(h.valueUsd) && h.valueUsd > 0 ? total + h.valueUsd : total),
    0
  );
}
