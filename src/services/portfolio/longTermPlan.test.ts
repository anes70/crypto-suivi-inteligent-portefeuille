import assert from 'node:assert/strict';
import test from 'node:test';
import type { TokenHolding } from '../../types/portfolio';
import { areValidTargets, buildLongTermPlan, dailyTrend, DEFAULT_TARGETS } from './longTermPlan';

const h = (address: string, valueUsd: number, symbol = 'X', isNative = false) =>
  ({ chain: 'solana', address, valueUsd, symbol, isNative, liquidityUsd: null, fdv: null }) as TokenHolding;
const CBBTC = 'cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij';
const holdings = [h(CBBTC, 200), h('native', 700, 'SOL', true), h('alt', 100)];
const run = (address: string, trend: 'haussière' | 'baissière' = 'haussière', list = holdings) =>
  buildLongTermPlan({ holding: { chain: 'solana', address }, holdings: list, targets: DEFAULT_TARGETS, trend })!;

test('under target: says how much to buy now, from the real portfolio', () => {
  const plan = run(CBBTC);
  assert.equal(plan.action, 'RENFORCER');
  assert.equal(Math.round(plan.gapUsd), 200);
  assert.equal(Math.round(plan.trancheUsd), 67);
  assert.equal(Math.round(run(CBBTC, 'baissière').trancheUsd), 50);
});

test('over target: says how much to sell, never more than the position', () => {
  const plan = run('native');
  assert.equal(plan.action, 'ALLÉGER');
  assert.equal(Math.round(plan.gapUsd), 350);
  assert.ok(plan.trancheUsd > 0 && plan.gapUsd <= 700);
});

test('inside the margin nothing is to be done, and a falling small token is not topped up', () => {
  assert.equal(run('alt').action, 'CONSERVER');
  const small = [h(CBBTC, 500), h('native', 480, 'SOL', true), h('alt', 20)];
  assert.equal(run('alt', 'baissière', small).action, 'ATTENDRE');
});

test('targets must add up to 100 and short history gives no trend', () => {
  assert.equal(areValidTargets({ BTC: 40, ETH: 15, SOL: 35, OTHER: 20 }), false);
  assert.equal(dailyTrend([]), 'inconnue');
});
