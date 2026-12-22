import test from 'node:test';
import assert from 'node:assert/strict';
import { assessAiAnalysisFreshness } from './analysisFreshness';

const now = 1_800_000_000_000;
const analysis = { generatedAt: now - 60_000, priceAtAnalysisUsd: 100 };

test('accepts a recent analysis when price drift is within the allowed range', () => {
  const result = assessAiAnalysisFreshness(analysis, 104, now);
  assert.equal(result.fresh, true);
  assert.equal(result.priceDriftPct, 4);
});

test('rejects an analysis older than thirty minutes', () => {
  const result = assessAiAnalysisFreshness(
    { ...analysis, generatedAt: now - 31 * 60 * 1000 },
    100,
    now
  );
  assert.equal(result.fresh, false);
  assert.match(result.reason ?? '', /30 minutes/);
});

test('rejects an analysis when live price has moved more than five percent', () => {
  const result = assessAiAnalysisFreshness(analysis, 106, now);
  assert.equal(result.fresh, false);
  assert.equal(result.priceDriftPct, 6);
});

test('rejects invalid prices and future timestamps', () => {
  assert.equal(assessAiAnalysisFreshness(analysis, 0, now).fresh, false);
  assert.equal(
    assessAiAnalysisFreshness({ ...analysis, generatedAt: now + 120_000 }, 100, now).fresh,
    false
  );
});
