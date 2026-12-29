import assert from 'node:assert/strict';
import test from 'node:test';
import type { TokenHolding } from '../../types/portfolio';
import { classifyTokenMetrics } from '../onchain/marketMetrics';
import { getAssetFamily, getCrossChainCbBtcHoldings, getCrossChainTokenGroups, sumFamilyValueUsd } from './assetFamily';

const h = (chain: TokenHolding['chain'], address: string, valueUsd: number, isNative = false) =>
  ({ chain, address, valueUsd, isNative, symbol: 'X', liquidityUsd: null, fdv: null }) as TokenHolding;

test('cbBTC and JupSOL join the BTC and SOL exposure', () => {
  const holdings = [
    h('base', '0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf', 10),
    h('solana', 'cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij', 5),
    h('solana', 'jupSoLaHXQiZZTSfEWMTRRgpnyFm8f6sZdosWBjx93v', 20),
    h('solana', 'native', 30, true),
  ];
  assert.equal(sumFamilyValueUsd(holdings, 'BTC'), 15);
  assert.equal(sumFamilyValueUsd(holdings, 'SOL'), 50);
  assert.equal(classifyTokenMetrics(holdings[2]).sector, 'Actif Majeur / L1-L2');
});

test('a copied symbol on another contract is not recognised', () => {
  assert.equal(getAssetFamily({ chain: 'solana', address: 'FakeCbBtc111' }), null);
});


test('cbBTC positions remain accessible on one or both supported chains', () => {
  const base = h('base', '0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf', 12);
  const solana = h('solana', 'cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij', 8);
  const spoof = h('solana', 'FakeCbBtc111', 99);
  assert.deepEqual(getCrossChainCbBtcHoldings([base, solana, spoof]), [base, solana]);
  assert.deepEqual(getCrossChainCbBtcHoldings([base]), [base]);
  assert.deepEqual(getCrossChainCbBtcHoldings([solana]), [solana]);
  assert.equal(getCrossChainCbBtcHoldings([base, solana]).reduce((sum, item) => sum + item.valueUsd, 0), 20);
});

test('groups matching token metadata across chains, but not symbol collisions or ambiguous same-chain contracts', () => {
  const baseToken = { ...h('base', '0xbase-usdc', 10), symbol: 'USDC', name: 'USD Coin', decimals: 6, id: 'base-usdc' };
  const solanaToken = { ...h('solana', 'sol-usdc', 12), symbol: 'USDC', name: 'USD Coin', decimals: 6, id: 'sol-usdc' };
  const spoof = { ...h('solana', 'sol-fake', 99), symbol: 'USDC', name: 'Fake USD', decimals: 6, id: 'sol-fake' };
  const ambiguous = { ...baseToken, address: '0xother-usdc', id: 'base-other-usdc' };
  const groups = getCrossChainTokenGroups([baseToken, solanaToken, spoof]);
  assert.equal(groups.length, 1);
  assert.deepEqual(groups[0].holdings, [baseToken, solanaToken]);
  assert.equal(getCrossChainTokenGroups([baseToken, solanaToken, ambiguous]).length, 0);
});
