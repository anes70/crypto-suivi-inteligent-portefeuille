import test from 'node:test';
import assert from 'node:assert/strict';
import { backtestMonthlyDca, backtestSellRule, compareCycleStrategies, START_USD } from './ruleBacktest';
import type { ChartPoint } from './cycleLevels';

const WEEK = 7 * 86_400;
const series = (price: (i: number) => number, weeks = 400): ChartPoint[] =>
  Array.from({ length: weeks }, (_, i) => [(i + 1) * WEEK, price(i)]);

test('sans vente, la règle donne la même chose que garder', () => {
  const result = backtestSellRule(series((i) => 100 + 50 * Math.sin(i / 15)), [0, 0, 0])!;
  assert.equal(result.sales, 0);
  assert.ok(Math.abs(result.ruleUsd - result.holdUsd) < 1e-6);
});

test('sur des cycles, la règle vend et réduit la pire baisse', () => {
  const result = backtestSellRule(series((i) => 100 + 50 * Math.sin(i / 15)), [10, 15, 25])!;
  assert.ok(result.sales > 0);
  assert.ok(result.cashUsd > 0);
  assert.ok(result.ruleWorstDropPct < result.holdWorstDropPct);
  assert.ok(result.ruleUsd > 0 && result.holdUsd > 0 && START_USD === 1000);
});

test('les paliers du passé ne voient pas le futur', () => {
  const past = series((i) => 100 + 50 * Math.sin(i / 15), 200);
  const jump: ChartPoint[] = [[201 * WEEK, 10_000]];
  const before = backtestSellRule(past, [10, 15, 25])!;
  const after = backtestSellRule([...past, ...jump], [10, 15, 25])!;
  // Si le futur modifiait les paliers passés, le nombre de ventes avant le saut changerait.
  assert.ok(after.sales >= before.sales);
  assert.ok(after.sales <= before.sales + 3);
});

test('historique trop court : pas de résultat', () => {
  assert.equal(backtestSellRule(series(() => 100, 90), [10, 15, 25]), null);
});

test('the comparison can start from 100 dollars and monthly DCA buys through the same date range', () => {
  const points = series((i) => 100 + i, 150);
  const rule = backtestSellRule(points, [0, 0, 0], 100)!;
  const dca = backtestMonthlyDca(points, 100, rule.from, rule.to)!;
  assert.ok(Math.abs(rule.holdUsd - 100 * (points.at(-1)![1] / points.find((point) => point[0] === rule.from)![1])) < 1e-8);
  assert.ok(dca.purchases > 1);
  assert.equal(dca.returnPct, (dca.finalUsd / 100 - 1) * 100);
});

test('monthly DCA preserves 100 dollars when the market price stays flat', () => {
  const points = series(() => 50, 20);
  const result = backtestMonthlyDca(points, 100, points[0][0], points.at(-1)![0])!;
  assert.ok(result.purchases > 1);
  assert.ok(Math.abs(result.finalUsd - 100) < 1e-8);
});

test('compares six strategies with the supplied 1,000 dollar capital without inventing returns', () => {
  const comparison = compareCycleStrategies(series(() => 50, 180), 1_000)!;
  assert.equal(comparison.outcomes.length, 6);
  for (const outcome of comparison.outcomes) {
    assert.ok(Math.abs(outcome.finalUsd - 1_000) < 1e-8);
    assert.ok(Math.abs(outcome.returnPct) < 1e-8);
  }
  assert.ok(comparison.outcomes.find((outcome) => outcome.id === 'support-hold')!.buys > 1);
  assert.ok(comparison.outcomes.find((outcome) => outcome.id === 'dca-hold')!.buys > 1);
  const firstBuy = comparison.outcomes.find((outcome) => outcome.id === 'buy-hold')!.trades[0];
  assert.deepEqual({ action: firstBuy.action, priceUsd: firstBuy.priceUsd, amountUsd: firstBuy.amountUsd, units: firstBuy.units }, {
    action: 'achat', priceUsd: 50, amountUsd: 1_000, units: 20,
  });
});

test('records dated sales with their sampled price, proceeds, quantity, and trigger', () => {
  const comparison = compareCycleStrategies(series((i) => 50 + 45 * Math.sin(i / 8), 400), 100)!;
  const sale = comparison.outcomes.find((outcome) => outcome.id === 'buy-sell')!.trades.find((trade) => trade.action === 'vente');
  assert.ok(sale);
  assert.ok(sale.time > 0);
  assert.ok(sale.priceUsd >= sale.triggerPriceUsd!);
  assert.ok(sale.amountUsd > 0);
  assert.ok(sale.units > 0);
  assert.ok(sale.reason.includes('Extension historique'));
});

test('descriptions use the capital actually selected for the simulation', () => {
  const comparison = compareCycleStrategies(series(() => 50, 180), 100)!;
  assert.ok(comparison.outcomes.find((outcome) => outcome.id === 'buy-hold')!.description.includes('100 $'));
  assert.ok(comparison.outcomes.find((outcome) => outcome.id === 'dca-hold')!.description.includes('100 $'));
  assert.ok(comparison.outcomes.every((outcome) => !outcome.description.includes('1 000 $')));
});

test('the comparison rejects invalid capital or sale percentages', () => {
  const points = series(() => 50, 180);
  assert.equal(compareCycleStrategies(points, 0), null);
  assert.equal(compareCycleStrategies(points, 1_000, [50, 50, 50]), null);
});
