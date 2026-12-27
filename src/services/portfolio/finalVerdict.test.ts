import assert from 'node:assert/strict';
import test from 'node:test';
import { getFinalVerdict } from './finalVerdict';

test('a buy refused by the portfolio rules is never shown as a buy', () => {
  assert.deepEqual(getFinalVerdict('RENFORCER', { status: 'blocked', suggestedSellPct: 0 }), { decision: 'ATTENDRE', overridden: true });
  assert.deepEqual(getFinalVerdict('RENFORCER', { status: 'unavailable', suggestedSellPct: 0 }), { decision: 'ATTENDRE', overridden: true });
  assert.equal(getFinalVerdict('RENFORCER', { status: 'eligible', suggestedSellPct: 0 }).decision, 'RENFORCER');
});

test('a sale is shown only when a percentage to sell is confirmed', () => {
  assert.equal(getFinalVerdict('VENDRE', { status: 'blocked', suggestedSellPct: 0 }).decision, 'ATTENDRE');
  assert.equal(getFinalVerdict('PRENDRE PROFITS', { status: 'blocked', suggestedSellPct: 25 }).decision, 'PRENDRE PROFITS');
  assert.equal(getFinalVerdict('CONSERVER', { status: 'blocked', suggestedSellPct: 0 }).overridden, false);
});
