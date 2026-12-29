/**
 * Rejoue les prises de profit sur le passé. À chaque date, les paliers sont
 * calculés uniquement avec les prix connus à cette date.
 * Seules les ventes sont testées : pas de rachat, pas de frais, pas d'impôts.
 */
import { computeCycleLevels, type ChartPoint, type CycleLevels } from './cycleLevels';

const WEEK = 7 * 86_400;
const TEST_WEEKS = 208;
const RECOMPUTE_WEEKS = 4;
export const START_USD = 1000;

export interface BacktestResult {
  from: number;
  to: number;
  sales: number;
  holdUsd: number;
  ruleUsd: number;
  cashUsd: number;
  holdWorstDropPct: number;
  ruleWorstDropPct: number;
}

export function backtestSellRule(points: ChartPoint[], sellPcts: number[], startingCapitalUsd = START_USD): BacktestResult | null {
  if (!Number.isFinite(startingCapitalUsd) || startingCapitalUsd <= 0) return null;
  const weekly = new Map<number, ChartPoint>();
  for (const point of [...points].sort((a, b) => a[0] - b[0])) {
    if (point[0] > 0 && point[1] > 0) weekly.set(Math.floor(point[0] / WEEK), point);
  }
  const closes = [...weekly.values()];

  // Première semaine où la règle a assez d'historique pour donner des paliers.
  let start = Math.max(0, closes.length - TEST_WEEKS);
  while (start < closes.length && !computeCycleLevels(closes.slice(0, start))) start += 1;
  if (closes.length - start < 26) return null;

  let coins = startingCapitalUsd / closes[start][1];
  const holdCoins = coins;
  let cash = 0;
  let sales = 0;
  let levels: CycleLevels | null = null;
  const done = new Set<number>();
  const peak = { hold: 0, rule: 0 };
  const drop = { hold: 0, rule: 0 };
  const track = (name: 'hold' | 'rule', value: number) => {
    peak[name] = Math.max(peak[name], value);
    drop[name] = Math.max(drop[name], (1 - value / peak[name]) * 100);
  };

  for (let i = start; i < closes.length; i += 1) {
    const price = closes[i][1];
    if ((i - start) % RECOMPUTE_WEEKS === 0) levels = computeCycleLevels(closes.slice(0, i));
    if (levels) {
      // Sous la moyenne, le cycle est terminé : les paliers peuvent resservir.
      if (price < levels.average) done.clear();
      levels.sell.forEach((level, k) => {
        if (done.has(k) || price < level.price || !(sellPcts[k] > 0)) return;
        const sold = coins * (sellPcts[k] / 100);
        coins -= sold;
        cash += sold * price;
        sales += 1;
        done.add(k);
      });
    }
    track('hold', holdCoins * price);
    track('rule', coins * price + cash);
  }

  const last = closes[closes.length - 1];
  return {
    from: closes[start][0],
    to: last[0],
    sales,
    holdUsd: holdCoins * last[1],
    ruleUsd: coins * last[1] + cash,
    cashUsd: cash,
    holdWorstDropPct: drop.hold,
    ruleWorstDropPct: drop.rule,
  };
}

export interface DcaBacktestResult {
  from: number;
  to: number;
  purchases: number;
  finalUsd: number;
  returnPct: number;
}

/** Invests the same starting capital once per available calendar month in the selected window. */
export function backtestMonthlyDca(
  points: ChartPoint[],
  startingCapitalUsd: number,
  from: number,
  to: number,
): DcaBacktestResult | null {
  if (!Number.isFinite(startingCapitalUsd) || startingCapitalUsd <= 0 || !(to >= from)) return null;
  const weekly = new Map<number, ChartPoint>();
  for (const point of [...points].sort((a, b) => a[0] - b[0])) {
    if (point[0] > 0 && point[1] > 0 && point[0] >= from && point[0] <= to) {
      weekly.set(Math.floor(point[0] / WEEK), point);
    }
  }
  const closes = [...weekly.values()];
  if (!closes.length) return null;
  const monthly = new Map<number, ChartPoint>();
  for (const point of closes) {
    const date = new Date(point[0] * 1000);
    const monthKey = date.getUTCFullYear() * 12 + date.getUTCMonth();
    if (!monthly.has(monthKey)) monthly.set(monthKey, point);
  }
  const contributions = [...monthly.values()];
  const installment = startingCapitalUsd / contributions.length;
  const units = contributions.reduce((sum, point) => sum + installment / point[1], 0);
  const finalUsd = units * closes[closes.length - 1][1];
  return {
    from: closes[0][0],
    to: closes[closes.length - 1][0],
    purchases: contributions.length,
    finalUsd,
    returnPct: (finalUsd / startingCapitalUsd - 1) * 100,
  };
}
