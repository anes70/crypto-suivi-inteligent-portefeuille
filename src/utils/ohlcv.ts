import type { OhlcvCandle } from '../types/onchain';

/**
 * Convert GeckoTerminal-style OHLCV rows into a clean chronological series.
 * Invalid, impossible and duplicate candles are discarded before indicators
 * or charts can consume them.
 */
export function normalizeOhlcvRows(raw: unknown): OhlcvCandle[] {
  if (!Array.isArray(raw)) return [];

  const byTimestamp = new Map<number, OhlcvCandle>();
  for (const row of raw) {
    if (!Array.isArray(row) || row.length < 6) continue;

    const [rawTime, rawOpen, rawHigh, rawLow, rawClose, rawVolume] = row;
    const candle = {
      time: Number(rawTime),
      open: Number(rawOpen),
      high: Number(rawHigh),
      low: Number(rawLow),
      close: Number(rawClose),
      volume: Number(rawVolume),
    };

    if (
      !Number.isSafeInteger(candle.time) || candle.time <= 0 ||
      !Number.isFinite(candle.open) || candle.open <= 0 ||
      !Number.isFinite(candle.high) || candle.high <= 0 ||
      !Number.isFinite(candle.low) || candle.low <= 0 ||
      !Number.isFinite(candle.close) || candle.close <= 0 ||
      !Number.isFinite(candle.volume) || candle.volume < 0 ||
      candle.high < Math.max(candle.open, candle.close, candle.low) ||
      candle.low > Math.min(candle.open, candle.close, candle.high)
    ) {
      continue;
    }

    // GeckoTerminal sends newest-first: keep the first valid version of a timestamp.
    if (!byTimestamp.has(candle.time)) byTimestamp.set(candle.time, candle);
  }

  return [...byTimestamp.values()].sort((a, b) => a.time - b.time);
}
