import assert from 'node:assert/strict';
import test from 'node:test';
import { isValidPlanProgress, togglePlanStep } from './planProgress';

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
