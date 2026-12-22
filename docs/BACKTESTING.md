# Backtesting Meridian

## Current scope

The first backtesting engine is deliberately a **replay engine**, not a claim that Meridian has already demonstrated profitable predictions.

It replays timestamped decisions that were recorded after a candle closed. A decision made on candle N can only execute at candle N+1's opening price. It cannot execute at candle N's close. This avoids the most common form of look-ahead bias in a candle-based simulation.

The engine is implemented in `src/services/portfolio/backtestEngine.ts`.

## Input contract

Each candle must provide:

- `openTimeMs` and `closeTimeMs`: UTC Unix timestamps in milliseconds.
- `open`, `high`, `low`, `close`: positive USD prices.
- Optional `signal`: a decision generated after this candle closes and no later than the next candle's open.

A signal includes:

- `decision`: Meridian decision label.
- `generatedAtMs`: when the decision became available. It must be at or after the signal candle's close and strictly before the next candle's open; a signal timestamp equal to the next open is rejected because it cannot be assumed available before that execution.
- `suggestedBuyPortfolioPct`: buy notional as a percentage of total portfolio equity.
- `suggestedSellPositionPct`: sale as a percentage of the current asset units.

Candles must be chronological, non-overlapping and have valid OHLC ranges. Signals that could not have been known before the next open are rejected.

## Costs and benchmark

The caller must explicitly supply:

- starting capital in USD;
- initial asset allocation percentage;
- transaction fee percentage;
- slippage percentage.

The benchmark invests 100% of the starting capital at the first candle's open and holds the asset. It uses the same initial fee and slippage assumptions. The strategy and benchmark therefore start from the same capital and use comparable execution assumptions.

The result includes final equity, total return, excess return versus buy-and-hold, close-to-close maximum drawdown for both the strategy and the benchmark, trade counts, separate strategy/benchmark fees and an equity curve.

## Important limitations

The current engine does **not**:

- generate past Groq/Gemini decisions;
- fetch or reconstruct historical social sentiment, liquidity, pool state, contract risk or wallet composition;
- prove that today's algorithm would have made the same decision using only data available at the time;
- model gas fees, taxes, variable spreads, funding, failed transactions, MEV or partial fills;
- model several assets, stablecoin yield, deposits or withdrawals;
- calculate Sharpe ratio or intrabar drawdown (the reported drawdown uses candle closes only).

The supplied signals must come from an auditable point-in-time archive. Reconstructing old signals from today's API responses would introduce survivorship and look-ahead bias.

## Validation plan before interpreting performance

1. Collect and preserve timestamped inputs and decisions prospectively.
2. Keep the strategy rules fixed before each test window.
3. Separate calibration data from out-of-sample evaluation data.
4. Include realistic chain-specific gas and execution costs before evaluating DEX strategies.
5. Compare against buy-and-hold and a cash-only baseline.
6. Report the number of trades, exposure, drawdown and data coverage alongside return.
7. Test multiple market regimes and avoid choosing parameters solely because they fit one historical period.

A positive backtest is not a guarantee of future performance. Until point-in-time historical inputs and a broader execution model exist, results are exploratory only.
