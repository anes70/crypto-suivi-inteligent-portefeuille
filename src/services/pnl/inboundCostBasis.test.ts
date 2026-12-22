import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { calculateInboundCostBasisEstimate } from './inboundCostBasis';

test('measures historical-price coverage by token quantity, not transaction count', () => {
  const estimate = calculateInboundCostBasisEstimate([
    { amount: 90, estimatedPriceUsd: 2 },
    { amount: 10, estimatedPriceUsd: null },
  ]);
  assert.equal(estimate.transactionsAnalyzed, 2);
  assert.equal(estimate.transactionsPriced, 1);
  assert.equal(estimate.totalInboundAmount, 100);
  assert.equal(estimate.pricedInboundAmount, 90);
  assert.equal(estimate.amountCoveragePercent, 90);
  assert.equal(estimate.estimatedCostBasisUsd, 180);
  assert.equal(estimate.avgBuyPriceUsd, 2);
});

test('uses quantity-weighted prices rather than averaging transaction prices', () => {
  const estimate = calculateInboundCostBasisEstimate([
    { amount: 1, estimatedPriceUsd: 10 },
    { amount: 9, estimatedPriceUsd: 20 },
  ]);
  assert.equal(estimate.amountCoveragePercent, 100);
  assert.equal(estimate.estimatedCostBasisUsd, 190);
  assert.equal(estimate.avgBuyPriceUsd, 19);
});

test('returns null coverage when there are no valid inbound quantities', () => {
  const estimate = calculateInboundCostBasisEstimate([
    { amount: 0, estimatedPriceUsd: 5 },
    { amount: Number.NaN, estimatedPriceUsd: 5 },
  ]);
  assert.equal(estimate.totalInboundAmount, null);
  assert.equal(estimate.amountCoveragePercent, null);
  assert.equal(estimate.avgBuyPriceUsd, null);
});

test('does not count invalid or overflowing historical prices as priced', () => {
  const estimate = calculateInboundCostBasisEstimate([
    { amount: 1, estimatedPriceUsd: Number.POSITIVE_INFINITY },
    { amount: 2, estimatedPriceUsd: Number.MAX_VALUE },
  ]);
  assert.equal(estimate.totalInboundAmount, 3);
  assert.equal(estimate.pricedInboundAmount, 0);
  assert.equal(estimate.amountCoveragePercent, 0);
  assert.equal(estimate.avgBuyPriceUsd, null);
});
