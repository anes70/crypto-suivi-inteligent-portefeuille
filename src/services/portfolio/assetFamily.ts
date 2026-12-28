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

/** Returns the canonical cbBTC positions only when both supported chains are present. */
export function getCrossChainCbBtcHoldings(holdings: TokenHolding[]): TokenHolding[] {
  const matches = holdings.filter(isCbBtcHolding);
  const chains = new Set(matches.map((holding) => holding.chain));
  return chains.has('base') && chains.has('solana') ? matches : [];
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
