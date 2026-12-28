import test from 'node:test';
import assert from 'node:assert/strict';
import { auditAiDecision } from './decisionAudit';

const complete = {
  globalScore: 75,
  coveragePct: 100,
  technicalScore: 80,
  marketScore: 70,
  riskQualityScore: 75,
  rsi14: 55,
  roiPercent: 10,
};

test('corroborates reinforcement only when core quantitative categories pass', () => {
  assert.equal(auditAiDecision({ ...complete, decision: 'RENFORCER' }).status, 'corroborated');
  assert.equal(
    auditAiDecision({ ...complete, decision: 'RENFORCER', technicalScore: 40 }).status,
    'contradicted'
  );
});

test('marks reinforcement as insufficient when essential data coverage is missing', () => {
  const result = auditAiDecision({
    ...complete,
    decision: 'RENFORCER',
    coveragePct: 50,
    technicalScore: null,
  });
  assert.equal(result.status, 'insufficient');
});

test('corroborates a sell only when at least one independent category is weak', () => {
  assert.equal(
    auditAiDecision({ ...complete, decision: 'VENDRE', technicalScore: 30 }).status,
    'corroborated'
  );
  assert.equal(
    auditAiDecision({ ...complete, decision: 'VENDRE' }).status,
    'contradicted'
  );
});

test('treats a sub-40 technical score as a marked weakness for a sell audit', () => {
  assert.equal(
    auditAiDecision({
      ...complete,
      decision: 'VENDRE',
      technicalScore: 37,
      marketScore: 48,
      riskQualityScore: 96,
      globalScore: 60,
      coveragePct: 75,
    }).status,
    'corroborated'
  );
  assert.equal(
    auditAiDecision({ ...complete, decision: 'VENDRE', technicalScore: 40 }).status,
    'contradicted'
  );
});

test('corroborates profit-taking from ROI or overbought RSI, not from the AI label alone', () => {
  assert.equal(
    auditAiDecision({ ...complete, decision: 'PRENDRE PROFITS', roiPercent: 25 }).status,
    'corroborated'
  );
  assert.equal(
    auditAiDecision({ ...complete, decision: 'PRENDRE PROFITS', roiPercent: 5, rsi14: 55 }).status,
    'contradicted'
  );
  assert.equal(
    auditAiDecision({ ...complete, decision: 'PRENDRE PROFITS', roiPercent: null, rsi14: null }).status,
    'insufficient'
  );
});

test('corroborates avoid when risk quality or the composite score is very weak', () => {
  assert.equal(
    auditAiDecision({ ...complete, decision: 'ÉVITER', riskQualityScore: 20 }).status,
    'corroborated'
  );
  assert.equal(
    auditAiDecision({ ...complete, decision: 'ÉVITER' }).status,
    'contradicted'
  );
});

test('evaluates wait and hold labels conservatively', () => {
  assert.equal(
    auditAiDecision({ ...complete, decision: 'ATTENDRE', globalScore: 50 }).status,
    'corroborated'
  );
  assert.equal(
    auditAiDecision({ ...complete, decision: 'CONSERVER', globalScore: 20 }).status,
    'contradicted'
  );
});

test('requires a positive return before RSI alone can corroborate profit-taking', () => {
  assert.equal(
    auditAiDecision({ ...complete, decision: 'PRENDRE PROFITS', roiPercent: 10, rsi14: 75 }).status,
    'corroborated'
  );
  assert.equal(
    auditAiDecision({ ...complete, decision: 'PRENDRE PROFITS', roiPercent: -5, rsi14: 75 }).status,
    'contradicted'
  );
});


test('does not corroborate coverage-dependent decisions with invalid coverage values', () => {
  for (const coveragePct of [Number.POSITIVE_INFINITY, 150, -1, Number.NaN]) {
    assert.equal(
      auditAiDecision({ ...complete, decision: 'RENFORCER', coveragePct }).status,
      'insufficient'
    );
    assert.equal(
      auditAiDecision({ ...complete, decision: 'VENDRE', coveragePct }).status,
      'insufficient'
    );
    assert.equal(
      auditAiDecision({ ...complete, decision: 'ÉVITER', coveragePct }).status,
      'insufficient'
    );
    assert.equal(
      auditAiDecision({ ...complete, decision: 'ATTENDRE', coveragePct }).status,
      'insufficient'
    );
  }
});


test('does not corroborate profit-taking from an out-of-range RSI', () => {
  assert.equal(
    auditAiDecision({ ...complete, decision: 'PRENDRE PROFITS', roiPercent: 10, rsi14: 150 }).status,
    'contradicted'
  );
});
