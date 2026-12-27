import assert from 'node:assert/strict';
import test from 'node:test';
import { computeStructureLevels } from './structureLevels';

/** Prix qui oscille entre un support vers 80 et une résistance vers 120. */
const wave = Array.from({ length: 120 }, (_, i) => {
  const close = 100 + 20 * Math.sin((i / 20) * Math.PI * 2);
  return { time: 1_750_000_000 + i * 86_400, open: close, high: close + 1, low: close - 1, close, volume: 1 };
});
const price = wave[wave.length - 1].close;

test('stop sits under the traded support and take-profit under the traded resistance', () => {
  const levels = computeStructureLevels(wave, price)!;
  assert.ok(levels.stopLossUsd > 70 && levels.stopLossUsd < 80, String(levels.stopLossUsd));
  assert.ok(levels.targetPriceUsd > 110 && levels.targetPriceUsd < 121, String(levels.targetPriceUsd));
  assert.ok(levels.takeProfitUsd > levels.targetPriceUsd);
  assert.ok(levels.basis.some((line) => line.includes('support')));
});

test('the same history always gives the same levels', () => {
  assert.deepEqual(computeStructureLevels(wave, price), computeStructureLevels(wave, price));
});

test('short or unrelated history gives no level instead of a guess', () => {
  assert.equal(computeStructureLevels(wave.slice(0, 20), price), null);
  assert.equal(computeStructureLevels(wave, price * 3), null);
});
