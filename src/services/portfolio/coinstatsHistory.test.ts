import assert from 'node:assert/strict';
import test from 'node:test';
import { combineDailyPnl, fetchWalletDailyPnl } from './coinstatsHistory';

test('daily PnL is added across wallets and invalid points are ignored', () => {
  const result = combineDailyPnl([
    [{ date: '2026-12-25T00:00:00.000Z', profitLoss: 2 }, { date: '2026-12-24T00:00:00.000Z', profitLoss: -1 }],
    [{ date: '2026-12-25T00:00:00.000Z', profitLoss: 3 }, { date: 'bad', profitLoss: 9 }, { date: '2026-12-25', profitLoss: NaN }],
  ]);
  assert.deepEqual(result, [{ date: '2026-12-24', profitLoss: -1 }, { date: '2026-12-25', profitLoss: 5 }]);
});

test('an empty history triggers one sync, then is read again', async () => {
  const calls: string[] = [];
  const original = globalThis.fetch;
  globalThis.fetch = (async (path: string) => {
    calls.push(path);
    const body = path.endsWith('sync-status') ? { status: 'synced' }
      : path.endsWith('pnl-history')
        ? { result: calls.length === 1 ? [] : [{ date: '2026-12-25', profitLoss: 4 }] }
        : { status: 'syncing' };
    return new Response(JSON.stringify(body), { status: 200 });
  }) as typeof fetch;
  try {
    const wallet = { id: 'w', chain: 'base' as const, address: '0x1', label: 'W', enabled: true, mode: 'watch' as const, addedAt: 0 };
    const points = await fetchWalletDailyPnl(wallet, '1w', 0);
    assert.equal(points.length, 1);
    assert.equal(calls.filter((path) => path.endsWith('transactions/sync')).length, 1);
  } finally {
    globalThis.fetch = original;
  }
});
