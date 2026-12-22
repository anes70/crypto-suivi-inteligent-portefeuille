export interface CompositeScoreInput {
  technical: {
    trend: 'Haussier' | 'Baissier' | 'Neutre' | null;
    rsi: number | null;
    macdBias: 'Haussier' | 'Baissier' | 'Neutre' | null;
    price: number | null;
    ema20: number | null;
    ema50: number | null;
    ema200: number | null;
  };
  market: {
    priceChange24hPct: number | null;
    buyPressurePct: number | null;
    volume24hUsd: number | null;
    liquidityUsd: number | null;
  };
  risk: {
    liquidityScore: number | null;
    atrPercent: number | null;
  };
  sentiment: {
    positivePct: number | null;
    coingeckoVotesUpPct: number | null;
  };
}

export interface CompositeScoreResult {
  globalScore: number | null;
  coveragePct: number;
  categories: {
    technical: number | null;
    market: number | null;
    risk: number | null;
    sentiment: number | null;
  };
  availableCategories: number;
  weights: {
    technical: number;
    market: number;
    risk: number;
    sentiment: number;
  };
  warnings: string[];
}

function validPct(value: number | null): value is number {
  return value !== null && Number.isFinite(value) && value >= 0 && value <= 100;
}

function average(values: number[]): number | null {
  const valid = values.filter(Number.isFinite);
  return valid.length ? valid.reduce((sum, value) => sum + value, 0) / valid.length : null;
}

function clamp(value: number, min = 0, max = 100): number {
  return Math.max(min, Math.min(max, value));
}

function trendScore(trend: CompositeScoreInput['technical']['trend']): number | null {
  if (trend === 'Haussier') return 80;
  if (trend === 'Baissier') return 20;
  if (trend === 'Neutre') return 50;
  return null;
}

function rsiScore(rsi: number | null): number | null {
  if (rsi === null || !Number.isFinite(rsi) || rsi < 0 || rsi > 100) return null;
  if (rsi < 30) return 70 + ((30 - rsi) / 30) * 10;
  if (rsi > 70) return 30 - ((rsi - 70) / 30) * 10;
  return 50 + ((50 - rsi) / 20) * 10;
}

function macdScore(bias: CompositeScoreInput['technical']['macdBias']): number | null {
  if (bias === 'Haussier') return 75;
  if (bias === 'Baissier') return 25;
  if (bias === 'Neutre') return 50;
  return null;
}

function emaAlignmentScore(input: CompositeScoreInput['technical']): number | null {
  const { price, ema20, ema50, ema200 } = input;
  if (![price, ema20, ema50, ema200].every((v) => v !== null && Number.isFinite(v) && v > 0)) {
    return null;
  }
  let points = 0;
  if (price! > ema20!) points += 1;
  if (ema20! > ema50!) points += 1;
  if (ema50! > ema200!) points += 1;
  return (points / 3) * 100;
}

/**
 * Transparent first-pass score. Each category is normalized independently;
 * available categories share equal weight. It is a heuristic, not a forecast.
 */
export function calculateCompositeScore(input: CompositeScoreInput): CompositeScoreResult {
  const technicalSignals = [
    trendScore(input.technical.trend),
    rsiScore(input.technical.rsi),
    macdScore(input.technical.macdBias),
    emaAlignmentScore(input.technical),
  ].filter((value): value is number => value !== null);

  const technical = technicalSignals.length >= 2 ? average(technicalSignals) : null;

  const marketSignals: number[] = [];
  if (input.market.priceChange24hPct !== null && Number.isFinite(input.market.priceChange24hPct)) {
    marketSignals.push(clamp(50 + input.market.priceChange24hPct * 1.25));
  }
  if (validPct(input.market.buyPressurePct)) marketSignals.push(input.market.buyPressurePct);
  if (
    input.market.volume24hUsd !== null &&
    Number.isFinite(input.market.volume24hUsd) &&
    input.market.volume24hUsd >= 0 &&
    input.market.liquidityUsd !== null &&
    Number.isFinite(input.market.liquidityUsd) &&
    input.market.liquidityUsd > 0
  ) {
    const turnover = input.market.volume24hUsd / input.market.liquidityUsd;
    if (Number.isFinite(turnover)) marketSignals.push(clamp(50 + Math.log1p(turnover) * 15));
  }
  const market = marketSignals.length >= 2 ? average(marketSignals) : null;

  const riskSignals: number[] = [];
  if (validPct(input.risk.liquidityScore)) riskSignals.push(input.risk.liquidityScore);
  if (input.risk.atrPercent !== null && Number.isFinite(input.risk.atrPercent) && input.risk.atrPercent >= 0) {
    riskSignals.push(clamp(100 - input.risk.atrPercent * 4));
  }
  const risk = riskSignals.length >= 1 ? average(riskSignals) : null;

  const sentimentSignals: number[] = [];
  if (validPct(input.sentiment.positivePct)) sentimentSignals.push(input.sentiment.positivePct);
  if (validPct(input.sentiment.coingeckoVotesUpPct)) sentimentSignals.push(input.sentiment.coingeckoVotesUpPct);
  const sentiment = sentimentSignals.length >= 1 ? average(sentimentSignals) : null;

  const categories = { technical, market, risk, sentiment };
  const available = Object.values(categories).filter((value) => value !== null);
  const globalScore = available.length >= 2
    ? Math.round(available.reduce((sum, value) => sum + value!, 0) / available.length)
    : null;
  const count = available.length;
  const weights = {
    technical: technical === null ? 0 : 1 / count,
    market: market === null ? 0 : 1 / count,
    risk: risk === null ? 0 : 1 / count,
    sentiment: sentiment === null ? 0 : 1 / count,
  };
  const warnings: string[] = [];
  if (technical === null) warnings.push('Analyse technique insuffisante : au moins deux signaux valides sont nécessaires.');
  if (market === null) warnings.push('Données de marché insuffisantes pour évaluer la dynamique.');
  if (risk === null) warnings.push('Données de risque insuffisantes ; la sécurité du contrat n’est pas évaluée par ce score.');
  if (sentiment === null) warnings.push('Données de sentiment indisponibles.');
  if (count < 2) warnings.push('Score global indisponible : au moins deux catégories sont nécessaires.');

  return {
    globalScore,
    coveragePct: (count / 4) * 100,
    categories,
    availableCategories: count,
    weights,
    warnings,
  };
}
