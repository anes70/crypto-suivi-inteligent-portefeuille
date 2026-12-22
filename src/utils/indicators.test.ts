import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import {
  calculateATR,
  calculateEMA,
  calculateRSI,
  calculateSMA,
  findSupportResistance,
  analyzeTechnicalIndicators,
} from './indicators';
import type { OhlcvCandle } from '../types/onchain';

test('SMA uses a rolling window and leaves warm-up values empty', () => {
  assert.deepEqual(calculateSMA([1, 2, 3, 4], 3), [null, null, 2, 3]);
});

test('EMA seeds with the first-period SMA and then smooths', () => {
  assert.deepEqual(calculateEMA([1, 2, 3, 4], 3), [null, null, 2, 3]);
});

test('RSI returns 50 for a completely flat series', () => {
  const values = Array.from({ length: 15 }, () => 10);
  assert.equal(calculateRSI(values, 14)[14], 50);
});

test('RSI returns 100 for a strictly rising series with no losses', () => {
  const values = Array.from({ length: 15 }, (_, index) => index + 1);
  assert.equal(calculateRSI(values, 14)[14], 100);
});

test('ATR includes the first candle true range in its initial average', () => {
  const candles: OhlcvCandle[] = [
    { time: 1, open: 10, high: 12, low: 10, close: 11, volume: 1 },
    { time: 2, open: 11, high: 14, low: 10, close: 13, volume: 1 },
    { time: 3, open: 13, high: 16, low: 10, close: 15, volume: 1 },
  ];
  assert.equal(calculateATR(candles, 3)[2], 4);
});

test('ATR and support/resistance reject impossible OHLC candles', () => {
  const invalid: OhlcvCandle[] = [
    { time: 1, open: 10, high: 12, low: 10, close: 13, volume: 1 },
    { time: 2, open: 11, high: 14, low: 10, close: 13, volume: 1 },
    { time: 3, open: 13, high: 16, low: 10, close: 15, volume: 1 },
  ];
  assert.deepEqual(calculateATR(invalid, 3), [null, null, null]);
  assert.deepEqual(findSupportResistance(invalid, 1), { supports: [], resistances: [] });
});

test('invalid indicator periods return empty values instead of throwing', () => {
  assert.deepEqual(calculateSMA([1, 2, 3], 1.5), [null, null, null]);
  assert.deepEqual(calculateEMA([1, 2, 3], 0), [null, null, null]);
  assert.deepEqual(calculateRSI([1, 2, 3], -1), [null, null, null]);
});

test('a perfectly flat market is neutral, not falsely bearish', () => {
  const candles: OhlcvCandle[] = Array.from({ length: 220 }, (_, index) => ({
    time: index + 1,
    open: 100,
    high: 100,
    low: 100,
    close: 100,
    volume: 0,
  }));

  const result = analyzeTechnicalIndicators(candles);

  assert.equal(result.latestRsi14, 50);
  assert.equal(result.macd.bias, 'Neutre');
  assert.equal(result.globalTrend, 'Neutre');
  assert.deepEqual(result.trendReasons, []);
});
