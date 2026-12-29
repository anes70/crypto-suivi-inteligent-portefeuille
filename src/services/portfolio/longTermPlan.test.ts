import assert from 'node:assert/strict';
import test from 'node:test';
import type { TokenHolding } from '../../types/portfolio';
import { areValidTargets, buildLongTermPlan, canCalculateLongTermPlan, dailyTrend, DEFAULT_TARGETS, planSteps, rebalanceSellPrice } from './longTermPlan';

const h = (address: string, valueUsd: number, symbol = 'X', isNative = false) =>
  ({ chain: 'solana', address, valueUsd, symbol, isNative, liquidityUsd: null, fdv: null }) as TokenHolding;
const CBBTC = 'cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij';
const holdings = [h(CBBTC, 200), h('native', 700, 'SOL', true), h('alt', 100)];
const run = (address: string, trend: 'haussière' | 'baissière' | 'neutre' | 'inconnue' = 'haussière', list = holdings) =>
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

test('an unknown trend never suggests a dollar amount', () => {
  const plan = run(CBBTC, 'inconnue');
  assert.equal(plan.action, 'ATTENDRE');
  assert.equal(plan.trancheUsd, 0);
  assert.match(plan.reasons.at(-1) || '', /Historique de tendance indisponible/);
});

test('only an unreadable wallet blocks the plan; unrelated unpriced assets do not enter this gate', () => {
  assert.equal(canCalculateLongTermPlan(true), true);
  assert.equal(canCalculateLongTermPlan(false), false);
});

test('buy steps go down in price, and the sell price is where the target is exceeded', () => {
  const candles = Array.from({ length: 160 }, (_, i) => {
    const close = 100 + 30 * Math.sin((i / 50) * Math.PI * 2);
    return { time: 1_750_000_000 + i * 86_400, open: close, high: close, low: close, close, volume: 1 };
  });
  const steps = planSteps(run(CBBTC), 100, candles);
  assert.equal(steps.length, 3);
  assert.equal(steps[0].priceUsd, null);
  assert.ok((steps[1].priceUsd ?? 100) < 100);
  const sell = rebalanceSellPrice(holdings, 'BTC', DEFAULT_TARGETS, 100)!;
  const newBtc = 200 * (sell / 100);
  assert.equal(Math.round((newBtc / (800 + newBtc)) * 100), 45);
});
