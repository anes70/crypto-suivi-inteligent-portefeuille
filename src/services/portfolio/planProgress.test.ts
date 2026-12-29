import assert from 'node:assert/strict';
import test from 'node:test';
import { clearSellProgress, isValidPlanProgress, makeCycleSellStepId, makePlanStepId, progressTokenKey, togglePlanStep } from './planProgress';

test('un palier coché reçoit une date et peut être annulé', () => {
  const date = new Date('2026-12-29T12:00:00.000Z');
  const done = togglePlanStep({}, 'solana:mint:RENFORCER:0', date);
  assert.equal(done['solana:mint:RENFORCER:0'].completedAt, date.toISOString());
  assert.equal(isValidPlanProgress(done), true);
  assert.deepEqual(togglePlanStep(done, 'solana:mint:RENFORCER:0'), {});
});

test('les dates mal formées sont rejetées', () => {
  assert.equal(isValidPlanProgress({ x: { completedAt: 'demain' } }), false);
});

test('une coche tient quand les prix bougent, mais pas au mois suivant ni si la répartition visée change', () => {
  const plan = { tokenKey: 'solana:mint', action: 'RENFORCER', bucket: 'BTC', targetPct: 40, step: 0 };
  const first = makePlanStepId({ ...plan, now: new Date('2026-12-29T12:00:00Z') });
  assert.notEqual(first, makePlanStepId({ ...plan, now: new Date('2027-01-01T12:00:00Z') }));
  assert.equal(first, makePlanStepId({ ...plan, now: new Date('2026-12-30T12:00:00Z') }));
  assert.notEqual(first, makePlanStepId({ ...plan, targetPct: 50, now: new Date('2026-12-29T12:00:00Z') }));
});

test('un cycle de vente neuf a de nouvelles coches et le retour sous moyenne efface les anciennes ventes', () => {
  const oldId = makeCycleSellStepId('solana:mint', 100, 20);
  const nextId = makeCycleSellStepId('solana:mint', 200, 20);
  const progress = { [oldId]: { completedAt: '2026-12-29T12:00:00.000Z' }, 'solana:mint:RENFORCER:other': { completedAt: '2026-12-29T12:00:00.000Z' } };
  assert.notEqual(oldId, nextId);
  assert.deepEqual(clearSellProgress(progress, 'solana:mint'), { 'solana:mint:RENFORCER:other': progress['solana:mint:RENFORCER:other'] });
});

test('les positions d’une même famille partagent une seule clé de coche entre chaînes', () => {
  assert.equal(progressTokenKey({ chain: 'base', address: '0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf', isNative: false }), 'family:BTC');
  assert.equal(progressTokenKey({ chain: 'solana', address: 'cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij', isNative: false }), 'family:BTC');
});
