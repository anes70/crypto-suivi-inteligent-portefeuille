import test from 'node:test';
import assert from 'node:assert/strict';
import { computeCycleLevels, getSafeBuyZone, scaleLevels, type ChartPoint } from './cycleLevels';

const points: ChartPoint[] = Array.from({ length: 1800 }, (_, i) => [
  1_600_000_000 + i * 86_400,
  100 + 40 * Math.sin(i / 90),
]);

test('levels are ordered and come from the token history', () => {
  const levels = computeCycleLevels(points, 0)!;
  assert.ok(levels.sell[0].price < levels.sell[1].price && levels.sell[1].price < levels.sell[2].price);
  assert.ok(levels.buy[1] < levels.buy[0] && levels.buy[0] < levels.sell[0].price);
  assert.equal(scaleLevels(levels, 2).sell[0].price, levels.sell[0].price * 2);
});

test('a short history gives no level', () => {
  assert.equal(computeCycleLevels(points.slice(0, 300)), null);
});

test('safe buy zone stays below spot and strictly above danger', () => {
  const zone = getSafeBuyZone([92, 85], 80, 100);
  assert.ok(zone);
  assert.equal(zone.belowDanger, false);
  assert.ok(zone.minUsd > 80);
  assert.ok(zone.maxUsd < 100);
  assert.ok(zone.minUsd < zone.maxUsd);
});

test('no buy zone is shown when spot is already below danger', () => {
  const zone = getSafeBuyZone([92, 85], 90, 85);
  assert.deepEqual(zone, { minUsd: 90, maxUsd: 90, belowDanger: true });
});

test('safe buy zone is absent when it would overlap danger or spot', () => {
  assert.equal(getSafeBuyZone([91], 90, 91.5), null);
  assert.equal(getSafeBuyZone([80], 90, 100), null);
});
