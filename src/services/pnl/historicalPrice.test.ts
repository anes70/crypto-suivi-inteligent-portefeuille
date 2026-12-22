import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { findPreviousCompletedDailyClose } from './historicalPrice';

const DAY = 24 * 60 * 60;

test('uses the latest completed daily candle and never a same-day future close', () => {
  const price = findPreviousCompletedDailyClose(
    [
      { time: 0, close: 100 },
      { time: DAY, close: 250 },
      { time: DAY * 2, close: 300 },
    ],
    DAY + 60 * 60
  );

  assert.equal(price, 100);
});

test('selects the most recent completed candle when multiple are eligible', () => {
  const price = findPreviousCompletedDailyClose(
    [
      { time: 0, close: 100 },
      { time: DAY, close: 200 },
      { time: DAY * 2, close: 300 },
    ],
    DAY * 3 + 60
  );

  assert.equal(price, 300);
});

test('returns null when the previous completed close is too old', () => {
  const price = findPreviousCompletedDailyClose(
    [{ time: 0, close: 100 }],
    DAY * 3
  );

  assert.equal(price, null);
});

test('ignores malformed candles and invalid timestamps', () => {
  assert.equal(
    findPreviousCompletedDailyClose(
      [
        { time: 0, close: 0 },
        { time: Number.NaN, close: 100 },
        { time: 0, close: 100 },
      ],
      DAY + 1
    ),
    100
  );
  assert.equal(findPreviousCompletedDailyClose([{ time: 0, close: 100 }], Number.NaN), null);
  assert.equal(findPreviousCompletedDailyClose([{ time: 0, close: 100 }], DAY, -1), null);
});
