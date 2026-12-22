export interface HistoricalDailyClose {
  /** Unix timestamp in seconds marking the start of the daily candle. */
  time: number;
  close: number;
}

const DAY_SECONDS = 24 * 60 * 60;
const DEFAULT_MAX_AGE_SECONDS = 36 * 60 * 60;

/**
 * Returns the latest completed daily candle close available at the transaction
 * timestamp. A candle is only eligible after its full 24-hour interval ended,
 * preventing a historical transaction from being priced with a future close.
 */
export function findPreviousCompletedDailyClose(
  candles: HistoricalDailyClose[],
  transactionTimestampSec: number,
  maxAgeSeconds = DEFAULT_MAX_AGE_SECONDS
): number | null {
  if (
    !Array.isArray(candles) ||
    !Number.isFinite(transactionTimestampSec) ||
    transactionTimestampSec < 0 ||
    !Number.isFinite(maxAgeSeconds) ||
    maxAgeSeconds < 0
  ) {
    return null;
  }

  let selected: HistoricalDailyClose | null = null;
  for (const candle of candles) {
    if (
      !candle ||
      !Number.isFinite(candle.time) ||
      !Number.isFinite(candle.close) ||
      candle.close <= 0 ||
      candle.time < 0
    ) {
      continue;
    }

    const candleEnd = candle.time + DAY_SECONDS;
    if (
      candleEnd <= transactionTimestampSec &&
      transactionTimestampSec - candleEnd <= maxAgeSeconds &&
      (!selected || candle.time > selected.time)
    ) {
      selected = candle;
    }
  }

  return selected?.close ?? null;
}
