import test from 'node:test';
import assert from 'node:assert/strict';
import { rankRevenueTokens } from './revenueTokens';

const protocols = [
  { id: '1', name: 'Aave V2', symbol: 'AAVE', slug: 'aave-v2', parentProtocol: 'parent#aave' },
  { id: '2', name: 'Aave V3', symbol: 'AAVE', slug: 'aave-v3', parentProtocol: 'parent#aave' },
  { id: '3', name: 'Small', symbol: 'SML', slug: 'small' },
  { id: '4', name: 'Raydium AMM', symbol: 'RAY', slug: 'raydium-amm', parentProtocol: 'parent#raydium' },
];
const revenues = [
  { defillamaId: '1', total1y: 6_000_000, total30d: 500_000 },
  { defillamaId: '2', total1y: 80_000_000, total30d: 6_000_000 },
  { defillamaId: '3', total1y: 2_000_000, total30d: 100_000 },
  { defillamaId: '4', total1y: 30_000_000, total30d: 2_000_000 },
];
const coins = [
  { name: 'Aave', symbol: 'AAVE', marketCap: 860_000_000, price: 57 },
  { name: 'Small', symbol: 'SML', marketCap: 500_000_000 },
  { name: 'Unrelated Ray', symbol: 'RAY', marketCap: 900_000_000 },
];

test('additionne les versions, classe par revenus et vérifie le nom du token', () => {
  const result = rankRevenueTokens(revenues, protocols, coins);
  assert.deepEqual(result.map((t) => t.symbol), ['AAVE']);
  assert.equal(result[0].revenue1yUsd, 86_000_000);
  assert.equal(Math.round(result[0].yearsOfRevenue), 10);
  assert.equal(result[0].url, 'https://defillama.com/protocol/aave');
});

test('sans données, aucune suggestion', () => {
  assert.deepEqual(rankRevenueTokens([], protocols, coins), []);
  assert.deepEqual(rankRevenueTokens(revenues, protocols, []), []);
});
