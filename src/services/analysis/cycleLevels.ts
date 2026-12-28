/**
 * Paliers long terme propres à chaque crypto : on compare son prix à sa moyenne
 * sur environ 200 jours, puis on regarde ce que ce rapport a fait sur 4 ans.
 * Ce sont des fréquences passées, pas une prévision.
 */
export type ChartPoint = [timeSeconds: number, priceUsd: number];

export interface CycleLevels {
  computedAt: number;
  years: number;
  average: number;
  sell: { price: number; higherPct: number; sellPct: number }[];
  buy: number[];
}

export interface SafeBuyZone {
  minUsd: number;
  maxUsd: number;
  belowDanger: boolean;
}

/**
 * Keeps an indicative buy zone strictly above the danger threshold and below
 * spot. If spot is already at/below danger, no buy zone is shown.
 */
export function getSafeBuyZone(
  buyLevels: number[],
  dangerLevelUsd: number | null,
  currentPriceUsd: number
): SafeBuyZone | null {
  if (
    dangerLevelUsd === null ||
    !Number.isFinite(dangerLevelUsd) ||
    dangerLevelUsd <= 0 ||
    !Number.isFinite(currentPriceUsd) ||
    currentPriceUsd <= 0
  ) return null;

  if (currentPriceUsd <= dangerLevelUsd) {
    return { minUsd: dangerLevelUsd, maxUsd: dangerLevelUsd, belowDanger: true };
  }

  const validBuys = buyLevels.filter((value) => Number.isFinite(value) && value > dangerLevelUsd);
  if (validBuys.length === 0) return null;
  const minUsd = dangerLevelUsd * 1.02;
  const maxUsd = Math.min(Math.max(...validBuys), currentPriceUsd * 0.99);
  if (!(maxUsd > minUsd)) return null;
  return { minUsd, maxUsd, belowDanger: false };
}

const WEEK = 7 * 86_400;
const MA_WEEKS = 29;
export const SELL_STEPS = [
  { quantile: 0.8, sellPct: 10 },
  { quantile: 0.9, sellPct: 15 },
  { quantile: 0.97, sellPct: 25 },
];

export function areValidSellPcts(pcts: unknown): pcts is number[] {
  return Array.isArray(pcts) && pcts.length === SELL_STEPS.length
    && pcts.every((p) => Number.isFinite(p) && p >= 0) && pcts.reduce((sum: number, p: number) => sum + p, 0) <= 100;
}

export function loadSellPcts(): number[] {
  try {
    const saved = JSON.parse(localStorage.getItem('meridian.sellpct.v1') || 'null');
    if (areValidSellPcts(saved)) return saved;
  } catch { /* stockage illisible : valeurs par défaut */ }
  return SELL_STEPS.map((step) => step.sellPct);
}

export function saveSellPcts(pcts: number[]) {
  try { localStorage.setItem('meridian.sellpct.v1', JSON.stringify(pcts)); } catch { /* facultatif */ }
}

export function computeCycleLevels(points: ChartPoint[], now = Date.now()): CycleLevels | null {
  const weekly = new Map<number, number>();
  for (const [time, price] of [...points].sort((a, b) => a[0] - b[0])) {
    if (time > 0 && price > 0) weekly.set(Math.floor(time / WEEK), price);
  }
  const closes = [...weekly.values()];
  const ratios: number[] = [];
  let average = 0;
  for (let i = MA_WEEKS - 1; i < closes.length; i += 1) {
    average = closes.slice(i - MA_WEEKS + 1, i + 1).reduce((sum, v) => sum + v, 0) / MA_WEEKS;
    ratios.push(closes[i] / average);
  }
  const recent = ratios.slice(-208);
  if (recent.length < 52) return null;
  const sorted = [...recent].sort((a, b) => a - b);
  const at = (q: number) => sorted[Math.round(q * (sorted.length - 1))];
  return {
    computedAt: now,
    years: Math.round((recent.length / 52) * 10) / 10,
    average,
    sell: SELL_STEPS.map(({ quantile, sellPct }) => ({
      price: average * at(quantile),
      higherPct: Math.round((1 - quantile) * 100),
      sellPct,
    })),
    buy: [at(0.3), at(0.15)].map((ratio) => average * ratio),
  };
}

/** Convertit les paliers de BTC/ETH/SOL vers un token lié (cbBTC, jupSOL…). */
export function scaleLevels(levels: CycleLevels, factor: number): CycleLevels {
  return {
    ...levels,
    average: levels.average * factor,
    sell: levels.sell.map((s) => ({ ...s, price: s.price * factor })),
    buy: levels.buy.map((b) => b * factor),
  };
}

const MAX_AGE_MS = 30 * 86_400_000;
const storageKey = (tokenKey: string) => `meridian.cycle.v1.${tokenKey}`;

export async function loadCycleLevels(
  tokenKey: string,
  coinId: 'bitcoin' | 'ethereum' | 'solana',
  tokenPriceUsd: number,
  force = false,
): Promise<CycleLevels> {
  if (!force) {
    try {
      const saved = JSON.parse(localStorage.getItem(storageKey(tokenKey)) || 'null') as CycleLevels | null;
      if (saved && Date.now() - saved.computedAt < MAX_AGE_MS && saved.sell?.length) return saved;
    } catch { /* stockage illisible : on recalcule */ }
  }
  const response = await fetch('/api/market/coinstats/chart', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ coinId }),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.error || 'Historique CoinStats indisponible.');
  const points = (payload?.points ?? []) as ChartPoint[];
  const base = computeCycleLevels(points);
  const last = points[points.length - 1]?.[1];
  if (!base || !(last > 0) || !(tokenPriceUsd > 0)) throw new Error('Historique trop court pour calculer des paliers.');
  const levels = scaleLevels(base, tokenPriceUsd / last);
  try { localStorage.setItem(storageKey(tokenKey), JSON.stringify(levels)); } catch { /* facultatif */ }
  return levels;
}

/** Clôtures journalières sur un an (ouverture = haut = bas = clôture : pas d'ATR). */
export function toDailyCandles(points: ChartPoint[]) {
  const days = new Map<number, number>();
  for (const [time, price] of [...points].sort((a, b) => a[0] - b[0])) {
    if (time > 0 && price > 0) days.set(Math.floor(time / 86_400), price);
  }
  return [...days].map(([day, close]) => ({ time: day * 86_400, open: close, high: close, low: close, close, volume: 0 }));
}

export async function loadDailyCandles(coinId: 'bitcoin' | 'ethereum' | 'solana') {
  const response = await fetch('/api/market/coinstats/chart', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ coinId, period: '1y' }),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.error || 'Historique CoinStats indisponible.');
  return toDailyCandles((payload?.points ?? []) as ChartPoint[]);
}
