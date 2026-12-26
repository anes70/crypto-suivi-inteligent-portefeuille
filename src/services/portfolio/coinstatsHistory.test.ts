import assert from 'node:assert/strict';
import test from 'node:test';
import { combineDailyPnl } from './coinstatsHistory';

test('daily PnL is added across wallets and invalid points are ignored', () => {
  const result = combineDailyPnl([
    [{ date: '2026-12-25T00:00:00.000Z', profitLoss: 2 }, { date: '2026-12-24T00:00:00.000Z', profitLoss: -1 }],
    [{ date: '2026-12-25T00:00:00.000Z', profitLoss: 3 }, { date: 'bad', profitLoss: 9 }, { date: '2026-12-25', profitLoss: NaN }],
  ]);
  assert.deepEqual(result, [{ date: '2026-12-24', profitLoss: -1 }, { date: '2026-12-25', profitLoss: 5 }]);
});
