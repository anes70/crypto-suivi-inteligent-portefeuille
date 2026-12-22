export interface InboundCostBasisEvent {
  amount: number;
  estimatedPriceUsd: number | null;
}

export interface InboundCostBasisEstimate {
  transactionsAnalyzed: number;
  transactionsPriced: number;
  totalInboundAmount: number | null;
  pricedInboundAmount: number | null;
  amountCoveragePercent: number | null;
  estimatedCostBasisUsd: number | null;
  avgBuyPriceUsd: number | null;
}

/**
 * Estimates a weighted entry price from inbound movements with historical
 * prices. This does not classify an inbound movement as a purchase.
 * Coverage is measured by token quantity, not merely transaction count.
 */
export function calculateInboundCostBasisEstimate(
  events: InboundCostBasisEvent[]
): InboundCostBasisEstimate {
  const transactionsAnalyzed = Array.isArray(events) ? events.length : 0;
  let totalInboundAmount = 0;
  let pricedInboundAmount = 0;
  let estimatedCostBasisUsd = 0;
  let transactionsPriced = 0;
  let totalAmountValid = true;

  for (const event of Array.isArray(events) ? events : []) {
    if (!event || !Number.isFinite(event.amount) || event.amount <= 0) continue;

    const nextTotal = totalInboundAmount + event.amount;
    if (!Number.isFinite(nextTotal)) {
      totalAmountValid = false;
      continue;
    }
    totalInboundAmount = nextTotal;

    if (
      typeof event.estimatedPriceUsd !== 'number' ||
      !Number.isFinite(event.estimatedPriceUsd) ||
      event.estimatedPriceUsd <= 0
    ) continue;

    const eventCost = event.amount * event.estimatedPriceUsd;
    const nextPricedAmount = pricedInboundAmount + event.amount;
    const nextCost = estimatedCostBasisUsd + eventCost;
    if (!Number.isFinite(eventCost) || !Number.isFinite(nextPricedAmount) || !Number.isFinite(nextCost)) continue;

    pricedInboundAmount = nextPricedAmount;
    estimatedCostBasisUsd = nextCost;
    transactionsPriced += 1;
  }

  if (!totalAmountValid || totalInboundAmount <= 0) {
    return {
      transactionsAnalyzed, transactionsPriced, totalInboundAmount: null,
      pricedInboundAmount: null, amountCoveragePercent: null,
      estimatedCostBasisUsd: null, avgBuyPriceUsd: null,
    };
  }

  const coverage = Math.min(100, Math.max(0, (pricedInboundAmount / totalInboundAmount) * 100));
  return {
    transactionsAnalyzed,
    transactionsPriced,
    totalInboundAmount,
    pricedInboundAmount,
    amountCoveragePercent: Number.isFinite(coverage) ? coverage : null,
    estimatedCostBasisUsd: Number.isFinite(estimatedCostBasisUsd) ? estimatedCostBasisUsd : null,
    avgBuyPriceUsd: pricedInboundAmount > 0 && Number.isFinite(estimatedCostBasisUsd / pricedInboundAmount)
      ? estimatedCostBasisUsd / pricedInboundAmount
      : null,
  };
}
