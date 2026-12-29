import test from 'node:test';
import assert from 'node:assert/strict';
import { backtestMonthlyDca, backtestSellRule, START_USD } from './ruleBacktest';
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
