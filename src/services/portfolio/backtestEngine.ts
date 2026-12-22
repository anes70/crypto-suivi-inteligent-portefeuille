import type { AiDecision } from '../../types/ai';

export interface BacktestCandle {
  /** UTC Unix timestamp in milliseconds for the beginning of this candle. */
  openTimeMs: number;
  /** UTC Unix timestamp in milliseconds for the end of this candle. */
  closeTimeMs: number;
  open: number;
  high: number;
  low: number;
  close: number;
  /** Signal is recorded only after this candle has closed. */
  signal?: BacktestSignal | null;
}

export interface BacktestSignal {
  decision: AiDecision;
  /** Must be at or after this candle's close and before the next candle opens. */
  generatedAtMs: number;
  /** Percentage of total portfolio equity, not of available cash. */
  suggestedBuyPortfolioPct: number;
  /** Percentage of the current asset position. */
  suggestedSellPositionPct: number;
}

export interface BacktestOptions {
  startingCapitalUsd: number;
  initialAssetWeightPct: number;
  feePct: number;
  slippagePct: number;
}

export interface BacktestPoint {
  timestampMs: number;
  strategyEquityUsd: number;
  buyHoldEquityUsd: number;
  assetPriceUsd: number;
}

export interface BacktestResult {
  startingCapitalUsd: number;
  finalEquityUsd: number;
  finalCashUsd: number;
  finalAssetValueUsd: number;
  totalReturnPct: number;
  buyHoldFinalEquityUsd: number;
  buyHoldReturnPct: number;
  excessReturnPct: number;
  maxDrawdownPct: number;
  buyHoldMaxDrawdownPct: number;
  buyCount: number;
  sellCount: number;
  executedSignalCount: number;
  ignoredLastCandleSignal: boolean;
  strategyFeesPaidUsd: number;
  buyHoldFeesPaidUsd: number;
  equityCurve: BacktestPoint[];
  assumptions: string[];
}

function finitePositive(value: number): boolean {
  return Number.isFinite(value) && value > 0;
}

function assertFinite(value: number, label: string): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`Backtest aborted: invalid ${label}.`);
  }
}

function validateInputs(candles: BacktestCandle[], options: BacktestOptions): void {
  if (!Array.isArray(candles) || candles.length < 2) {
    throw new Error('At least two chronological candles are required.');
  }
  if (!finitePositive(options.startingCapitalUsd)) {
    throw new Error('Starting capital must be a positive finite number.');
  }
  for (const [label, value] of [
    ['initial asset weight', options.initialAssetWeightPct],
    ['fee percentage', options.feePct],
    ['slippage percentage', options.slippagePct],
  ] as const) {
    if (!Number.isFinite(value) || value < 0 || value > 100) {
      throw new Error(`${label} must be between 0 and 100.`);
    }
  }
  if (options.feePct >= 100 || options.slippagePct >= 100) {
    throw new Error('Fee and slippage must each be below 100%.');
  }

  const allowedDecisions = new Set<AiDecision>([
    'CONSERVER', 'RENFORCER', 'VENDRE', 'PRENDRE PROFITS', 'ATTENDRE', 'ÉVITER',
  ]);
  let previousCloseTime = -Infinity;
  for (const [index, candle] of candles.entries()) {
    if (
      !Number.isFinite(candle.openTimeMs) ||
      !Number.isFinite(candle.closeTimeMs) ||
      candle.openTimeMs < 0 ||
      candle.closeTimeMs <= candle.openTimeMs ||
      candle.openTimeMs < previousCloseTime
    ) {
      throw new Error(`Candles must have valid, chronological, non-overlapping timestamps (index ${index}).`);
    }
    if (
      !finitePositive(candle.open) ||
      !finitePositive(candle.high) ||
      !finitePositive(candle.low) ||
      !finitePositive(candle.close) ||
      candle.high < Math.max(candle.open, candle.close, candle.low) ||
      candle.low > Math.min(candle.open, candle.close, candle.high)
    ) {
      throw new Error(`Candle prices are invalid (index ${index}).`);
    }
    previousCloseTime = candle.closeTimeMs;
  }

  for (let index = 0; index < candles.length - 1; index += 1) {
    const signal = candles[index].signal;
    if (!signal) continue;
    if (
      !allowedDecisions.has(signal.decision) ||
      !Number.isFinite(signal.generatedAtMs) ||
      signal.generatedAtMs < candles[index].closeTimeMs ||
      signal.generatedAtMs >= candles[index + 1].openTimeMs ||
      !Number.isFinite(signal.suggestedBuyPortfolioPct) ||
      signal.suggestedBuyPortfolioPct < 0 ||
      signal.suggestedBuyPortfolioPct > 100 ||
      !Number.isFinite(signal.suggestedSellPositionPct) ||
      signal.suggestedSellPositionPct < 0 ||
      signal.suggestedSellPositionPct > 100
    ) {
      throw new Error(`Signal is invalid or could not have been known before the next candle opened (index ${index}).`);
    }
  }
}

function drawdownPct(equity: number, peak: number): number {
  return peak > 0 ? ((peak - equity) / peak) * 100 : 0;
}

/**
 * Replays already-generated decisions without future leakage:
 * a signal produced after candle N closes can only execute at candle N+1 open.
 * It does not generate historical AI decisions; callers must provide timestamped,
 * point-in-time signals and historical OHLC candles.
 */
export function runPortfolioBacktest(
  candles: BacktestCandle[],
  options: BacktestOptions
): BacktestResult {
  validateInputs(candles, options);

  const feeRate = options.feePct / 100;
  const slippageRate = options.slippagePct / 100;
  const startingCapital = options.startingCapitalUsd;
  let cash = startingCapital;
  let units = 0;
  let feesPaidUsd = 0;
  let buyCount = 0;
  let sellCount = 0;
  let executedSignalCount = 0;

  // Initial allocation is bought at the first available open, with costs included.
  const initialNotional = (startingCapital * options.initialAssetWeightPct) / 100;
  const firstBuyPrice = candles[0].open * (1 + slippageRate);
  const initialSpend = Math.min(initialNotional, cash / (1 + feeRate));
  if (initialSpend > 0) {
    const fee = initialSpend * feeRate;
    units += initialSpend / firstBuyPrice;
    cash -= initialSpend + fee;
    feesPaidUsd += fee;
    buyCount += 1;
  }

  // Buy & Hold invests all capital at the same first open and pays the same costs.
  const benchmarkBuyPrice = candles[0].open * (1 + slippageRate);
  const benchmarkNotional = startingCapital / (1 + feeRate);
  const benchmarkFee = benchmarkNotional * feeRate;
  const benchmarkUnits = benchmarkNotional / benchmarkBuyPrice;
  feesPaidUsd += 0; // Benchmark costs are reported separately in its net return.

  let peakEquity = startingCapital;
  let benchmarkPeakEquity = startingCapital;
  let maxDrawdownPct = 0;
  let buyHoldMaxDrawdownPct = 0;
  const equityCurve: BacktestPoint[] = [];

  const recordPoint = (candle: BacktestCandle) => {
    const assetValue = units * candle.close;
    const strategyEquity = cash + assetValue;
    const benchmarkEquity = benchmarkUnits * candle.close;
    assertFinite(assetValue, 'asset value');
    assertFinite(strategyEquity, 'strategy equity');
    assertFinite(benchmarkEquity, 'benchmark equity');
    peakEquity = Math.max(peakEquity, strategyEquity);
    benchmarkPeakEquity = Math.max(benchmarkPeakEquity, benchmarkEquity);
    maxDrawdownPct = Math.max(maxDrawdownPct, drawdownPct(strategyEquity, peakEquity));
    buyHoldMaxDrawdownPct = Math.max(
      buyHoldMaxDrawdownPct,
      drawdownPct(benchmarkEquity, benchmarkPeakEquity)
    );
    equityCurve.push({
      timestampMs: candle.closeTimeMs,
      strategyEquityUsd: strategyEquity,
      buyHoldEquityUsd: benchmarkEquity,
      assetPriceUsd: candle.close,
    });
  };

  recordPoint(candles[0]);

  for (let index = 1; index < candles.length; index += 1) {
    const previous = candles[index - 1];
    const current = candles[index];
    const signal = previous.signal;

    if (signal) {
      const executionPrice = current.open;
      const equityAtOpen = cash + units * executionPrice;
      assertFinite(equityAtOpen, 'equity at execution');

      if (signal.decision === 'RENFORCER' && signal.suggestedBuyPortfolioPct > 0) {
        const requestedNotional = equityAtOpen * (signal.suggestedBuyPortfolioPct / 100);
        const affordableNotional = cash / (1 + feeRate);
        const notional = Math.min(requestedNotional, affordableNotional);
        if (notional > 0) {
          const fee = notional * feeRate;
          const fillPrice = executionPrice * (1 + slippageRate);
          units += notional / fillPrice;
          cash -= notional + fee;
          feesPaidUsd += fee;
          buyCount += 1;
          executedSignalCount += 1;
        }
      } else if (
        (signal.decision === 'VENDRE' || signal.decision === 'PRENDRE PROFITS') &&
        signal.suggestedSellPositionPct > 0 &&
        units > 0
      ) {
        const unitsToSell = units * (signal.suggestedSellPositionPct / 100);
        const fillPrice = executionPrice * (1 - slippageRate);
        const grossProceeds = unitsToSell * fillPrice;
        const fee = grossProceeds * feeRate;
        units -= unitsToSell;
        cash += grossProceeds - fee;
        feesPaidUsd += fee;
        sellCount += 1;
        executedSignalCount += 1;
      }
    }

    assertFinite(cash, 'cash balance');
    assertFinite(units, 'asset units');
    assertFinite(feesPaidUsd, 'fees paid');
    recordPoint(current);
  }

  const last = candles[candles.length - 1];
  const finalAssetValueUsd = units * last.close;
  const finalEquityUsd = cash + finalAssetValueUsd;
  const buyHoldFinalEquityUsd = benchmarkUnits * last.close;
  const totalReturnPct = ((finalEquityUsd / startingCapital) - 1) * 100;
  const buyHoldReturnPct = ((buyHoldFinalEquityUsd / startingCapital) - 1) * 100;
  if (![totalReturnPct, buyHoldReturnPct, totalReturnPct - buyHoldReturnPct].every(Number.isFinite)) {
    throw new Error('Backtest aborted: return calculation overflowed.');
  }

  return {
    startingCapitalUsd: startingCapital,
    finalEquityUsd,
    finalCashUsd: cash,
    finalAssetValueUsd,
    totalReturnPct,
    buyHoldFinalEquityUsd,
    buyHoldReturnPct,
    excessReturnPct: totalReturnPct - buyHoldReturnPct,
    maxDrawdownPct,
    buyHoldMaxDrawdownPct,
    buyCount,
    sellCount,
    executedSignalCount,
    ignoredLastCandleSignal: Boolean(last.signal),
    strategyFeesPaidUsd: feesPaidUsd,
    buyHoldFeesPaidUsd: benchmarkFee,
    equityCurve,
    assumptions: [
      'Les signaux fournis sont supposés avoir été calculés uniquement avec les données disponibles à leur horodatage.',
      'Un signal à la clôture d’une bougie est exécuté au prix d’ouverture de la bougie suivante.',
      'Les frais et le slippage sont appliqués à chaque achat et vente ; les coûts réseau, impôts, spreads variables et financement ne sont pas inclus.',
      'Le benchmark investit 100 % du capital au premier prix d’ouverture et conserve l’actif.',
      'Ce moteur rejoue des signaux historiques fournis ; il ne régénère pas les réponses historiques de Groq/Gemini.',
    ],
  };
}
