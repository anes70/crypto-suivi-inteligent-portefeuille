import type { TokenHolding } from '../../types/portfolio';
import type { OhlcvCandle } from '../../types/onchain';
import { classifyTokenMetrics } from '../onchain/marketMetrics';
import { getAssetFamily } from './assetFamily';

/** Plan long terme : la répartition visée décide quoi faire, la tendance journalière décide le rythme. */
export type Bucket = 'BTC' | 'ETH' | 'SOL' | 'OTHER';
export type Targets = Record<Bucket, number>;
export const BUCKETS: Bucket[] = ['BTC', 'ETH', 'SOL', 'OTHER'];
/** Point de départ choisi par l'utilisateur, modifiable dans l'application. */
export const DEFAULT_TARGETS: Targets = { BTC: 40, ETH: 15, SOL: 35, OTHER: 10 };
export const BUCKET_LABELS: Record<Bucket, string> = { BTC: 'BTC', ETH: 'ETH', SOL: 'SOL', OTHER: 'autres tokens' };

const TOLERANCE_PTS = 5;
const MIN_ORDER_USD = 5;
const STORAGE_KEY = 'meridian.targets.v1';

export function areValidTargets(value: unknown): value is Targets {
  const t = value as Targets | null;
  if (!t || !BUCKETS.every((b) => Number.isFinite(t[b]) && t[b] >= 0 && t[b] <= 100)) return false;
  return Math.abs(BUCKETS.reduce((sum, b) => sum + t[b], 0) - 100) < 0.01;
}

export function loadTargets(): Targets {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) || 'null');
    return areValidTargets(parsed) ? parsed : DEFAULT_TARGETS;
  } catch {
    return DEFAULT_TARGETS;
  }
}

export function saveTargets(targets: Targets): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(targets));
  } catch {
    // Stockage indisponible : la répartition ne sera pas conservée.
  }
}

const isStable = (h: TokenHolding) => classifyTokenMetrics(h).sector === 'Stablecoin';
const bucketOf = (h: TokenHolding): Bucket => getAssetFamily(h) ?? 'OTHER';
const value = (h: TokenHolding) => (Number.isFinite(h.valueUsd) && h.valueUsd > 0 ? h.valueUsd : 0);

/** Valeurs par groupe, stablecoins à part (c'est de l'argent disponible, pas un placement visé). */
export function bucketValues(holdings: TokenHolding[]) {
  const values: Targets = { BTC: 0, ETH: 0, SOL: 0, OTHER: 0 };
  let stableUsd = 0;
  for (const h of holdings) {
    if (isStable(h)) stableUsd += value(h);
    else values[bucketOf(h)] += value(h);
  }
  const totalUsd = BUCKETS.reduce((sum, b) => sum + values[b], 0);
  return { values, stableUsd, totalUsd };
}

export type Trend = 'haussière' | 'baissière' | 'neutre' | 'inconnue';

export function dailyTrend(candles: OhlcvCandle[]): Trend {
  const closes = [...candles].sort((a, b) => a.time - b.time).map((c) => c.close).filter((c) => c > 0);
  if (closes.length < 50) return 'inconnue';
  const average = (n: number) => closes.slice(-n).reduce((s, c) => s + c, 0) / n;
  const price = closes[closes.length - 1];
  const short = average(50);
  const long = closes.length >= 200 ? average(200) : average(closes.length);
  if (price > long && short >= long) return 'haussière';
  if (price < long && short <= long) return 'baissière';
  return 'neutre';
}

export interface LongTermPlan {
  action: 'RENFORCER' | 'ALLÉGER' | 'CONSERVER' | 'ATTENDRE';
  bucket: Bucket;
  currentPct: number;
  targetPct: number;
  /** Montant à faire maintenant (une tranche) et écart total à la cible. */
  trancheUsd: number;
  gapUsd: number;
  tranches: number;
  reasons: string[];
}

const usd = (n: number) => `${n.toFixed(2)} $`;

export function buildLongTermPlan(input: {
  holding: Pick<TokenHolding, 'chain' | 'address'>;
  holdings: TokenHolding[];
  targets: Targets;
  trend: Trend;
}): LongTermPlan | null {
  const same = (h: TokenHolding) => h.chain === input.holding.chain &&
    (h.chain === 'solana' ? h.address === input.holding.address : h.address.toLowerCase() === input.holding.address.toLowerCase());
  const mine = input.holdings.filter(same);
  if (mine.length === 0 || isStable(mine[0])) return null;
  const { values, stableUsd, totalUsd } = bucketValues(input.holdings);
  if (!(totalUsd > 0)) return null;

  const bucket = bucketOf(mine[0]);
  const positionUsd = mine.reduce((sum, h) => sum + value(h), 0);
  const currentPct = (values[bucket] / totalUsd) * 100;
  const targetPct = input.targets[bucket];
  const gapPct = targetPct - currentPct;
  const gap = Math.abs((gapPct / 100) * totalUsd);
  const tranches = input.trend === 'baissière' ? 4 : 3;
  const label = BUCKET_LABELS[bucket];
  const reasons = [`Ta part en ${label} : ${currentPct.toFixed(1)} % pour ${targetPct} % visés. Tendance sur plusieurs mois : ${input.trend}.`];
  const plan = (action: LongTermPlan['action'], trancheUsd = 0, gapUsd = 0, count = 0): LongTermPlan =>
    ({ action, bucket, currentPct, targetPct, trancheUsd, gapUsd, tranches: count, reasons });

  if (input.trend === 'inconnue') {
    reasons.push('Historique de tendance indisponible : aucun montant ne peut être proposé.');
    return plan('ATTENDRE');
  }

  if (Math.abs(gapPct) <= TOLERANCE_PTS) {
    reasons.push(`L’écart reste dans la marge de ${TOLERANCE_PTS} points : aucun ordre à passer.`);
    return plan('CONSERVER');
  }

  if (gapPct > 0) {
    if (bucket === 'OTHER' && input.trend !== 'haussière') {
      reasons.push('Sur un petit token, on ne renforce pas sans tendance haussière sur plusieurs mois.');
      return plan('ATTENDRE');
    }
    let tranche = gap / tranches;
    // Un seul petit token ne doit pas absorber toute la place des « autres ».
    if (bucket === 'OTHER') tranche = Math.min(tranche, totalUsd * 0.02);
    if (tranche < MIN_ORDER_USD) {
      reasons.push('Le montant serait trop petit pour valoir les frais.');
      return plan('CONSERVER');
    }
    const sources = BUCKETS.filter((b) => (values[b] / totalUsd) * 100 - input.targets[b] > TOLERANCE_PTS);
    reasons.push(stableUsd >= tranche
      ? `Tu as ${usd(stableUsd)} en stablecoins pour le financer.`
      : sources.length > 0
        ? `Pour le financer : de l’argent neuf, ou ce que tu as en trop en ${sources.map((b) => BUCKET_LABELS[b]).join(' et ')}.`
        : 'À financer avec de l’argent neuf.');
    return plan('RENFORCER', tranche, gap, tranches);
  }

  // Trop exposé : on allège, sans dépasser la part que ce token représente dans son groupe.
  const excess = bucket === 'OTHER' ? gap * (positionUsd / values.OTHER) : Math.min(gap, positionUsd);
  const tranche = excess / tranches;
  if (!(tranche >= MIN_ORDER_USD)) {
    reasons.push('Le montant à vendre sur ce token serait trop petit pour valoir les frais.');
    return plan('CONSERVER');
  }
  reasons.push(`Tu as ${usd(gap)} de trop en ${label}. En ${tranches} fois pour ne pas tout vendre au même prix.`);
  return plan('ALLÉGER', tranche, excess, tranches);
}

/** Grands niveaux : sommets et creux marquants sur plusieurs mois (10 jours de chaque côté). */
export function longTermLevels(candles: OhlcvCandle[], price: number) {
  const sorted = [...candles].filter((c) => c.low > 0 && c.high >= c.low).sort((a, b) => a.time - b.time);
  const pivots: number[] = [];
  for (let i = 10; i < sorted.length - 10; i += 1) {
    const around = sorted.slice(i - 10, i + 11);
    if (around.every((c) => c.high <= sorted[i].high)) pivots.push(sorted[i].high);
    if (around.every((c) => c.low >= sorted[i].low)) pivots.push(sorted[i].low);
  }
  // Deux niveaux à moins de 7 % l'un de l'autre n'en font qu'un.
  const spaced = (list: number[]) => list.reduce<number[]>(
    (kept, level) => (kept.every((other) => Math.abs(level / other - 1) >= 0.07) ? [...kept, level] : kept), []);
  return {
    supports: spaced(pivots.filter((p) => p <= price * 0.93).sort((a, b) => b - a)),
    resistances: spaced(pivots.filter((p) => p >= price * 1.07).sort((a, b) => a - b)),
  };
}

export interface PlanStep {
  amountUsd: number;
  /** null : maintenant, ou à la date de secours si aucun grand niveau n'est connu. */
  priceUsd: number | null;
  months: number;
}

/** Les achats descendent vers les supports, les ventes montent vers les résistances. */
export function planSteps(plan: LongTermPlan, price: number, candles: OhlcvCandle[]): PlanStep[] {
  if (!(plan.trancheUsd > 0) || !(price > 0)) return [];
  const { supports, resistances } = longTermLevels(candles, price);
  const levels = plan.action === 'RENFORCER' ? supports : resistances;
  const count = Math.min(plan.tranches, Math.max(1, Math.round(plan.gapUsd / plan.trancheUsd)));
  return Array.from({ length: count }, (_, i) => ({
    amountUsd: plan.trancheUsd,
    priceUsd: i === 0 ? null : levels[i - 1] ?? null,
    months: i,
  }));
}

/** Prix auquel ce groupe dépasserait sa cible de plus de 5 points, les autres prix inchangés. */
export function rebalanceSellPrice(holdings: TokenHolding[], bucket: Bucket, targets: Targets, price: number): number | null {
  if (bucket === 'OTHER' || !(price > 0)) return null;
  const { values, totalUsd } = bucketValues(holdings);
  const share = (targets[bucket] + TOLERANCE_PTS) / 100;
  const mine = values[bucket];
  const rest = totalUsd - mine;
  if (!(mine > 0) || !(rest > 0) || share >= 1) return null;
  const multiplier = (share * rest) / (mine * (1 - share));
  return multiplier > 1 && multiplier <= 10 ? price * multiplier : null;
}
