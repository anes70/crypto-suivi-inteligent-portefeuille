import test from 'node:test';
import assert from 'node:assert/strict';
import { combineValueSeries, toValuePoints } from './walletChart';

test('milliseconds and seconds are both read as seconds', () => {
  assert.deepEqual(toValuePoints([[1735038000000, 10, 0, 0], [1735038060, 11, 0, 0]]), [
    { time: 1735038000, value: 10 }, { time: 1735038060, value: 11 },
  ]);
});

test('wallets are added using the last known value of each', () => {
  const total = combineValueSeries([
    [{ time: 1, value: 100 }, { time: 3, value: 120 }],
    [{ time: 2, value: 50 }, { time: 4, value: 60 }],
  ]);
  assert.deepEqual(total, [{ time: 2, value: 150 }, { time: 3, value: 170 }, { time: 4, value: 180 }]);
});
