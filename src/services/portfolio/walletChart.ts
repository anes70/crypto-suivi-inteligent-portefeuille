import type { TrackedWallet } from '../../types/wallet';

export const CHART_RANGES = [
  ['24h', '24H'], ['1w', '1S'], ['1m', '1M'], ['3m', '3M'], ['6m', '6M'], ['1y', '1A'], ['all', 'Tout'],
] as const;
export type ChartRange = (typeof CHART_RANGES)[number][0];
export interface ValuePoint { time: number; value: number }

export function toValuePoints(result: unknown): ValuePoint[] {
  if (!Array.isArray(result)) return [];
  const byTime = new Map<number, number>();
  for (const row of result) {
    const time = Number(row?.[0]);
    const value = Number(row?.[1]);
    if (!(time > 0) || !Number.isFinite(value) || value < 0) continue;
    byTime.set(Math.floor(time > 1e12 ? time / 1000 : time), value);
  }
  return [...byTime].sort(([a], [b]) => a - b).map(([time, value]) => ({ time, value }));
}

/**
 * Additionne plusieurs wallets. Leurs dates ne tombent pas pile ensemble : on garde la dernière
 * valeur connue de chacun, et la courbe commence quand tous ont une valeur.
 */
export function combineValueSeries(series: ValuePoint[][]): ValuePoint[] {
  const filled = series.filter((points) => points.length > 0);
  if (!filled.length) return [];
  const start = Math.max(...filled.map((points) => points[0].time));
  const times = [...new Set(filled.flatMap((points) => points.map((p) => p.time)))].filter((t) => t >= start).sort((a, b) => a - b);
  const index = filled.map(() => 0);
  const total = times.map((time) => ({
    time,
    value: filled.reduce((sum, points, i) => {
      while (index[i] + 1 < points.length && points[index[i] + 1].time <= time) index[i] += 1;
      return sum + points[index[i]].value;
    }, 0),
  }));
  const firstNonZero = total.findIndex((p) => p.value > 0);
  return firstNonZero < 0 ? [] : total.slice(firstNonZero);
}

async function post(path: string, body: Record<string, unknown>) {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) {
    throw Object.assign(new Error(payload?.error || `CoinStats HTTP ${response.status}.`), { status: response.status });
  }
  return payload;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function fetchWalletValueHistory(wallet: TrackedWallet, range: ChartRange, pollMs = 4_000): Promise<ValuePoint[]> {
  const context = { chain: wallet.chain, address: wallet.address };
  const read = async () => toValuePoints((await post('/api/coinstats/wallet/chart', { ...context, range }))?.result);
  try {
    const points = await read();
    if (points.length > 0) return points;
  } catch (error: any) {
    if (error?.status !== 409) throw error;
  }
  // Wallet jamais synchronisé chez CoinStats : on lance la synchronisation puis on relit.
  await post('/api/coinstats/wallet/transactions/sync', context);
  for (let attempt = 0; attempt < 12; attempt += 1) {
    await wait(pollMs);
    const status = await post('/api/coinstats/wallet/sync-status', context);
    if (status?.status === 'error') throw new Error('La synchronisation CoinStats a échoué.');
    if (status?.status === 'synced') return read();
  }
  throw new Error('Synchronisation toujours en cours chez CoinStats. Réessaie dans une minute.');
}
