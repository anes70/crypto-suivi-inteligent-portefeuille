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

export interface StrategyOutcome {
  id: 'buy-hold' | 'dca-hold' | 'support-hold' | 'buy-sell' | 'dca-sell' | 'support-sell';
  label: string;
  description: string;
  finalUsd: number;
  returnPct: number;
  buys: number;
  sells: number;
  cashUsd: number;
  maxDrawdownPct: number;
  trades: StrategyTrade[];
}

export interface StrategyTrade {
  action: 'achat' | 'vente';
  time: number;
  priceUsd: number;
  amountUsd: number;
  units: number;
  triggerPriceUsd: number | null;
  reason: string;
}

export interface StrategyComparison {
  from: number;
  to: number;
  outcomes: StrategyOutcome[];
}

const STRATEGIES = [
  { id: 'buy-hold', label: 'Achat unique · conserver', description: (capital: number) => `${capitalLabel(capital)} investis au départ puis conservés.`, mode: 'once', takeProfits: false },
  { id: 'dca-hold', label: 'DCA mensuel · conserver', description: (capital: number) => `${capitalLabel(capital)} répartis en parts égales, un achat au début de chaque mois.`, mode: 'monthly', takeProfits: false },
  { id: 'support-hold', label: 'Achats par paliers bas · conserver', description: () => '20 % investis au départ, puis 40 % sur chacun des deux replis statistiques.', mode: 'support', takeProfits: false },
  { id: 'buy-sell', label: 'Achat unique · prises de profit', description: () => 'Achat complet au départ; ventes partielles aux extensions historiques.', mode: 'once', takeProfits: true },
  { id: 'dca-sell', label: 'DCA mensuel · prises de profit', description: () => 'Achats mensuels, puis ventes partielles aux extensions historiques.', mode: 'monthly', takeProfits: true },
  { id: 'support-sell', label: 'Achats par paliers · prises de profit', description: () => 'Achats aux replis statistiques et ventes partielles aux extensions historiques.', mode: 'support', takeProfits: true },
] as const;

function capitalLabel(amount: number): string {
  return `${new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(amount)} $`;
}

/** Compares six point-in-time rules over one shared weekly window without using future candles. */
export function compareCycleStrategies(
  points: ChartPoint[],
  startingCapitalUsd = START_USD,
  sellPcts: number[] = [10, 15, 25],
): StrategyComparison | null {
  if (!Number.isFinite(startingCapitalUsd) || startingCapitalUsd <= 0 || sellPcts.length !== 3 || sellPcts.some((pct) => !Number.isFinite(pct) || pct < 0) || sellPcts.reduce((sum, pct) => sum + pct, 0) > 100) return null;
  const weekly = new Map<number, ChartPoint>();
  for (const point of [...points].sort((a, b) => a[0] - b[0])) {
    if (point[0] > 0 && point[1] > 0) weekly.set(Math.floor(point[0] / WEEK), point);
  }
  const closes = [...weekly.values()];
  let start = Math.max(0, closes.length - TEST_WEEKS);
  while (start < closes.length && !computeCycleLevels(closes.slice(0, start))) start += 1;
  if (closes.length - start < 26) return null;

  const window = closes.slice(start);
  const monthKeys = window.map(([time]) => {
    const date = new Date(time * 1000);
    return date.getUTCFullYear() * 12 + date.getUTCMonth();
  });
  const monthCount = new Set(monthKeys).size;
  const outcomes = STRATEGIES.map((strategy): StrategyOutcome => {
    let cash = startingCapitalUsd;
    let units = 0;
    let buys = 0;
    let sells = 0;
    let levels: CycleLevels | null = null;
    let previousMonth = -1;
    let sold = new Set<number>();
    let bought = new Set<number>();
    let peakEquity = startingCapitalUsd;
    let maxDrawdownPct = 0;
    const trades: StrategyTrade[] = [];
    const buy = (amount: number, price: number, time: number, reason: string, triggerPriceUsd: number | null = null) => {
      const spend = Math.min(Math.max(0, amount), cash);
      if (!(spend > 0) || !(price > 0)) return 0;
      const purchasedUnits = spend / price;
      units += purchasedUnits;
      cash -= spend;
      buys += 1;
      trades.push({ action: 'achat', time, priceUsd: price, amountUsd: spend, units: purchasedUnits, triggerPriceUsd, reason });
      return spend;
    };

    for (let i = 0; i < window.length; i += 1) {
      const price = window[i][1];
      const time = window[i][0];
      if (i === 0) {
        if (strategy.mode === 'once') buy(startingCapitalUsd, price, time, 'Achat initial complet');
        else if (strategy.mode === 'support') buy(startingCapitalUsd * 0.2, price, time, 'Tranche initiale de 20 %');
      }

      if (strategy.mode === 'monthly' && monthKeys[i] !== previousMonth) {
        buy(startingCapitalUsd / monthCount, price, time, 'Achat mensuel DCA');
        previousMonth = monthKeys[i];
      }

      if (i % RECOMPUTE_WEEKS === 0) levels = computeCycleLevels(closes.slice(0, start + i));
      if (levels) {
        const average = levels.average;
        if (price < levels.average) sold.clear();
        if (price > levels.average) bought.clear();
        if (strategy.mode === 'support') {
          levels.buy.forEach((level, index) => {
            if (bought.has(index) || price > level) return;
            if (buy(startingCapitalUsd * 0.4, price, time, `Repli statistique · ${index === 0 ? '30e' : '15e'} percentile`, level) > 0) bought.add(index);
          });
        }
        if (strategy.takeProfits) {
          levels.sell.forEach((level, index) => {
            const pct = sellPcts[index];
            if (sold.has(index) || price < level.price || !(pct > 0) || !(units > 0)) return;
            const amount = units * pct / 100;
            const proceeds = amount * price;
            cash += proceeds;
            units -= amount;
            sells += 1;
            sold.add(index);
            trades.push({
              action: 'vente',
              time,
              priceUsd: price,
              amountUsd: proceeds,
              units: amount,
              triggerPriceUsd: level.price,
              reason: `Extension historique · ${Math.round(level.price / average * 100)} % de la moyenne (${level.higherPct}e percentile) · vente ${pct} % de la position`,
            });
          });
        }
      }

      const equity = cash + units * price;
      peakEquity = Math.max(peakEquity, equity);
      maxDrawdownPct = Math.max(maxDrawdownPct, peakEquity > 0 ? (1 - equity / peakEquity) * 100 : 0);
    }
    const finalUsd = cash + units * window[window.length - 1][1];
    return {
      id: strategy.id,
      label: strategy.label,
      description: strategy.description(startingCapitalUsd),
      finalUsd,
      returnPct: (finalUsd / startingCapitalUsd - 1) * 100,
      buys,
      sells,
      cashUsd: cash,
      maxDrawdownPct,
      trades,
    };
  });
  return { from: window[0][0], to: window[window.length - 1][0], outcomes };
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
