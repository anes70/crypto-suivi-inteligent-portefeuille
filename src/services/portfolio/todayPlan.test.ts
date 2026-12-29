import assert from 'node:assert/strict';
import test from 'node:test';
import { groupTodayHoldings, reachedProfitLevels } from './todayPlan';
import type { TokenHolding } from '../../types/portfolio';

const baseCbBtc = '0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf';
const solanaCbBtc = 'cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij';
function holding(chain: TokenHolding['chain'], address: string, valueUsd: number, symbol = 'cbBTC'): TokenHolding {
  return { id: `${chain}:${address}`, chain, address, symbol, name: symbol, decimals: 8, balance: valueUsd, priceUsd: 1, priceChange24h: 0, valueUsd, liquidityUsd: 1_000_000, fdv: null, isNative: false, walletAddress: 'wallet' };
}

test('regroupe cbBTC Base et Solana dans une position dont la valeur inclut les deux chaînes', () => {
  const grouped = groupTodayHoldings([holding('base', baseCbBtc, 80), holding('solana', solanaCbBtc, 120)]);
  assert.equal(grouped.length, 1);
  assert.equal(grouped[0].label, 'cbBTC (Base + Solana)');
  assert.equal(grouped[0].positionUsd, 200);
});

test('une position d’un autre actif reste indépendante', () => {
  const grouped = groupTodayHoldings([holding('base', baseCbBtc, 80), holding('base', '0xdead', 20, 'SPCX')]);
  assert.equal(grouped.length, 2);
});

test('seuls les paliers de vente déjà atteints apparaissent dans la carte du jour', () => {
  const levels = { computedAt: 1, years: 4, average: 100, sell: [
    { price: 110, higherPct: 20, sellPct: 10 },
    { price: 120, higherPct: 10, sellPct: 15 },
    { price: 140, higherPct: 3, sellPct: 25 },
  ], buy: [90, 80] };
  assert.deepEqual(reachedProfitLevels(levels, 121).map((level) => level.higherPct), [20, 10]);
  assert.deepEqual(reachedProfitLevels(levels, 105), []);
});
