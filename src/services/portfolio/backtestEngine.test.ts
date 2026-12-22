import test from 'node:test';
import assert from 'node:assert/strict';
import { runPortfolioBacktest, type BacktestCandle } from './backtestEngine';

const zeroCosts = {
  startingCapitalUsd: 1_000,
  initialAssetWeightPct: 0,
  feePct: 0,
  slippagePct: 0,
};

function candle(
  openTimeMs: number,
  closeTimeMs: number,
  open: number,
  close: number,
  signal?: BacktestCandle['signal']
): BacktestCandle {
  return {
    openTimeMs,
    closeTimeMs,
    open,
    high: Math.max(open, close) * 1.01,
    low: Math.min(open, close) * 0.99,
    close,
    signal,
  };
}

test('buy-and-hold strategy matches the benchmark when initially fully invested', () => {
  const result = runPortfolioBacktest(
    [candle(0, 1_000, 100, 110), candle(1_000, 2_000, 110, 120)],
    { ...zeroCosts, initialAssetWeightPct: 100 }
  );
  assert.equal(result.finalEquityUsd, 1_200);
  assert.equal(result.buyHoldFinalEquityUsd, 1_200);
  assert.equal(result.totalReturnPct, result.buyHoldReturnPct);
  assert.equal(result.excessReturnPct, 0);
});

test('executes a close-time buy signal at the next candle open, never the prior close', () => {
  const result = runPortfolioBacktest(
    [
      candle(0, 1_000, 100, 100, {
        decision: 'RENFORCER',
        generatedAtMs: 1_000,
        suggestedBuyPortfolioPct: 50,
        suggestedSellPositionPct: 0,
      }),
      candle(1_001, 2_000, 200, 200),
      candle(2_001, 3_000, 200, 200),
    ],
    zeroCosts
  );
  assert.equal(result.buyCount, 1);
  assert.equal(result.executedSignalCount, 1);
  assert.equal(result.finalEquityUsd, 1_000);
  assert.equal(result.finalCashUsd, 500);
  assert.equal(result.finalAssetValueUsd, 500);
});

test('sell percentage is applied to the current asset position, not total portfolio equity', () => {
  const result = runPortfolioBacktest(
    [
      candle(0, 1_000, 100, 100),
      candle(1_000, 2_000, 200, 200, {
        decision: 'VENDRE',
        generatedAtMs: 2_000,
        suggestedBuyPortfolioPct: 0,
        suggestedSellPositionPct: 50,
      }),
      candle(2_000, 3_000, 200, 200),
    ],
    { ...zeroCosts, initialAssetWeightPct: 50 }
  );
  assert.equal(result.sellCount, 1);
  assert.equal(result.finalCashUsd, 1_000);
  assert.equal(result.finalAssetValueUsd, 500);
  assert.equal(result.finalEquityUsd, 1_500);
});

test('fees and slippage reduce strategy and benchmark returns', () => {
  const result = runPortfolioBacktest(
    [candle(0, 1_000, 100, 100), candle(1_000, 2_000, 100, 100)],
    {
      startingCapitalUsd: 1_000,
      initialAssetWeightPct: 100,
      feePct: 1,
      slippagePct: 1,
    }
  );
  assert.ok(result.finalEquityUsd < 1_000);
  assert.ok(result.buyHoldFinalEquityUsd < 1_000);
  assert.ok(result.strategyFeesPaidUsd > 0);
  assert.ok(result.buyHoldFeesPaidUsd > 0);
});


test('fully invested strategy and buy-and-hold use identical initial fee and slippage math', () => {
  const result = runPortfolioBacktest(
    [candle(0, 1_000, 100, 100), candle(1_000, 2_000, 100, 100)],
    {
      startingCapitalUsd: 1_000,
      initialAssetWeightPct: 100,
      feePct: 1,
      slippagePct: 1,
    }
  );

  assert.ok(Math.abs(result.finalEquityUsd - result.buyHoldFinalEquityUsd) < 1e-10);
  assert.ok(Math.abs(result.strategyFeesPaidUsd - result.buyHoldFeesPaidUsd) < 1e-10);
});

test('rejects signals generated after the next candle has already opened', () => {
  assert.throws(
    () => runPortfolioBacktest(
      [
        candle(0, 1_000, 100, 100, {
          decision: 'RENFORCER',
          generatedAtMs: 1_001,
          suggestedBuyPortfolioPct: 10,
          suggestedSellPositionPct: 0,
        }),
        candle(1_000, 2_000, 100, 100),
      ],
      zeroCosts
    ),
    /could not have been known/
  );
});


test('rejects a signal generated exactly at the next candle open', () => {
  assert.throws(
    () => runPortfolioBacktest(
      [
        candle(0, 1_000, 100, 100, {
          decision: 'RENFORCER',
          generatedAtMs: 1_000,
          suggestedBuyPortfolioPct: 10,
          suggestedSellPositionPct: 0,
        }),
        candle(1_000, 2_000, 100, 100),
      ],
      zeroCosts
    ),
    /could not have been known/
  );
});

test('rejects unordered or malformed candle prices', () => {
  assert.throws(
    () => runPortfolioBacktest(
      [candle(1_000, 2_000, 100, 100), candle(0, 1_000, 100, 100)],
      zeroCosts
    ),
    /chronological/
  );
  const invalid = candle(0, 1_000, 100, 100);
  invalid.high = 90;
  assert.throws(
    () => runPortfolioBacktest([invalid, candle(1_000, 2_000, 100, 100)], zeroCosts),
    /prices are invalid/
  );
});

test('reports a signal on the final candle as ignored because no next open exists', () => {
  const result = runPortfolioBacktest(
    [
      candle(0, 1_000, 100, 100),
      candle(1_000, 2_000, 100, 100, {
        decision: 'RENFORCER',
        generatedAtMs: 2_000,
        suggestedBuyPortfolioPct: 10,
        suggestedSellPositionPct: 0,
      }),
    ],
    zeroCosts
  );
  assert.equal(result.ignoredLastCandleSignal, true);
  assert.equal(result.buyCount, 0);
  assert.equal(result.executedSignalCount, 0);
});

test('rejects unknown decision labels instead of silently replaying them', () => {
  const malformed = {
    decision: 'BUY_NOW',
    generatedAtMs: 1_000,
    suggestedBuyPortfolioPct: 10,
    suggestedSellPositionPct: 0,
  } as unknown as NonNullable<BacktestCandle['signal']>;
  assert.throws(
    () => runPortfolioBacktest(
      [candle(0, 1_000, 100, 100, malformed), candle(1_001, 2_000, 100, 100)],
      zeroCosts
    ),
    /could not have been known/
  );
});

test('reports strategy and buy-and-hold maximum drawdown on close-to-close equity', () => {
  const result = runPortfolioBacktest(
    [
      candle(0, 1_000, 100, 100),
      candle(1_000, 2_000, 200, 200),
      candle(2_000, 3_000, 100, 100),
    ],
    { ...zeroCosts, initialAssetWeightPct: 100 }
  );
  assert.equal(result.maxDrawdownPct, 50);
  assert.equal(result.buyHoldMaxDrawdownPct, 50);
});
