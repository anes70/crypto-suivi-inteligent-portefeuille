import type { TrackedWallet } from '../../types/wallet';

export type HistoryRange = '1w' | '1m' | '3m';

export interface DailyPnl {
  date: string;
  profitLoss: number;
}

/** Additionne, jour par jour, les PnL en USD renvoyés par CoinStats pour plusieurs wallets. */
export function combineDailyPnl(series: DailyPnl[][]): DailyPnl[] {
  const byDay = new Map<string, number>();
  for (const points of series) {
    for (const point of points) {
      const day = typeof point?.date === 'string' ? point.date.slice(0, 10) : '';
      if (!/^\d{4}-\d{2}-\d{2}$/.test(day) || !Number.isFinite(point.profitLoss)) continue;
      byDay.set(day, (byDay.get(day) ?? 0) + point.profitLoss);
    }
  }
  return [...byDay.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([date, profitLoss]) => ({ date, profitLoss }));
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

/**
 * Lit l'historique. CoinStats répond 409 ou une liste vide tant que le wallet n'a jamais été
 * synchronisé : dans les deux cas, on lance la synchronisation puis on relit.
 */
export async function fetchWalletDailyPnl(
  wallet: TrackedWallet,
  range: HistoryRange,
  pollMs = 4_000
): Promise<DailyPnl[]> {
  const context = { chain: wallet.chain, address: wallet.address };
  const read = async () => {
    const payload = await post('/api/coinstats/wallet/pnl-history', { ...context, range, interval: 'daily' });
    if (!Array.isArray(payload?.result)) throw new Error('Historique CoinStats incomplet.');
    return payload.result as DailyPnl[];
  };
  try {
    const points = await read();
    if (points.length > 0) return points;
  } catch (error: any) {
    if (error?.status !== 409) throw error;
  }
  await post('/api/coinstats/wallet/transactions/sync', context);
  for (let attempt = 0; attempt < 12; attempt += 1) {
    await wait(pollMs);
    const status = await post('/api/coinstats/wallet/sync-status', context);
    if (status?.status === 'error') throw new Error('La synchronisation CoinStats a échoué.');
    if (status?.status === 'synced') return read();
  }
  throw new Error('Synchronisation toujours en cours chez CoinStats. Réessaie dans une minute.');
}
