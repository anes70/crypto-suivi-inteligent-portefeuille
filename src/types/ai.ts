import type { ActiveChainId } from './chain';

export type AiDecision =
  | 'CONSERVER'
  | 'RENFORCER'
  | 'VENDRE'
  | 'PRENDRE PROFITS'
  | 'ATTENDRE'
  | 'ÉVITER';

export type AiHorizon = 'Court terme' | 'Moyen terme' | 'Long terme';

export type AiProvider = 'groq';

export interface AiScores {
  confidence: number;
  risk: number;
  potential: number;
  reinforcementStrength: number;
  horizon: AiHorizon;
}

export interface AiPriceRange {
  minUsd: number;
  maxUsd: number;
}

export interface AiStrategicLevels {
  targetPriceUsd: number;
  takeProfitUsd: number;
  stopLossUsd: number;
  idealBuyZone: AiPriceRange;
  dangerZone: AiPriceRange;
}

export interface AiDataSourceFreshness {
  source: 'on-chain' | 'technique' | 'social';
  status: 'fresh' | 'stale' | 'unknown' | 'invalid';
  ageMs: number | null;
}

export interface AiDecisionAudit {
  status: 'corroborated' | 'mixed' | 'contradicted' | 'insufficient';
  title: string;
  explanation: string;
  evidence: string[];
}

export interface AiDecisionPriceObservation {
  observedAt: number;
  priceUsd: number;
  /** Distinguishes completed chart candles from user-triggered live quotes. */
  source?: 'manual' | 'ohlcv';
}

export interface AiDecisionCheckpoint {
  horizon: '1h' | '24h' | '7d';
  targetAt: number;
  observation: AiDecisionPriceObservation | null;
}

export interface AiLevelCalibration {
  atrPercent: number;
  timeframe: string;
  sector: string;
  riskLevel: string;
  horizon: AiHorizon;
  stopLossDistancePct: number;
  targetDistancePct: number;
  takeProfitDistancePct: number;
  adjusted: boolean;
  capped: boolean;
}

export interface StructureLevels {
  stopLossUsd: number;
  targetPriceUsd: number;
  takeProfitUsd: number;
  idealBuyZone: { minUsd: number; maxUsd: number };
  /** Explication de chaque niveau, en français. */
  basis: string[];
}

export interface AiTokenAnalysis {
  id: string;
  decision: AiDecision;
  summary: string;
  scores: AiScores;
  priceLevels: AiStrategicLevels;
  levelCalibration?: AiLevelCalibration | null;
  levelBasis?: string[];
  reasoning: string[];
  provider: AiProvider;
  model: string;
  generatedAt: number;
  priceAtAnalysisUsd: number;
  dataQualityWarnings?: string[];
  dataSourceFreshness?: AiDataSourceFreshness[];
  decisionAudit?: AiDecisionAudit;
  outcomeObservations?: AiDecisionPriceObservation[];
  outcomeCheckpoints?: AiDecisionCheckpoint[];
}

export interface AnalyzeDataFreshness {
  onchainFetchedAt: number | null;
  technicalLastCandleAt: number | null;
  socialFetchedAt: number | null;
}

export interface AnalyzeTokenPayload {
  preferredProvider?: 'auto' | AiProvider;
  marketDataSource?: 'coinstats' | 'fallback';
  dataFreshness?: AnalyzeDataFreshness;
  token: {
    chain: ActiveChainId;
    address: string;
    symbol: string;
    name: string;
    isNative: boolean;
    currentPriceUsd: number;
    balance: number;
    valueUsd: number;
    portfolioWeightPct: number;
  };
  pnl: {
    hasCostBasis: boolean;
    avgBuyPriceUsd: number | null;
    costBasisSource: string | null;
    unrealizedPnlUsd: number | null;
    roiPercent: number | null;
    portfolioDailyChangePct: number | null;
    portfolioWeeklyChangePct: number | null;
    portfolioMonthlyChangePct: number | null;
  };
  onchain: {
    liquidityUsd: number | null;
    volume24hUsd: number | null;
    fdvUsd: number | null;
    marketCapUsd: number | null;
    priceChange1hPct: number | null;
    priceChange6hPct: number | null;
    priceChange24hPct: number | null;
    buys24h: number | null;
    sells24h: number | null;
    buyPressurePct: number | null;
    poolAgeLabel: string;
    poolCount: number | null;
    dexId: string | null;
    sector: string;
    riskLevel: string;
    liquidityScore: number | null;
  };
  technical: {
    timeframe: string;
    candleCount: number;
    globalTrend: string | null;
    trendReasons: string[];
    rsi14: number | null;
    rsiSignal: string | null;
    macdHistogram: number | null;
    macdBias: string | null;
    ema20: number | null;
    ema50: number | null;
    ema200: number | null;
    sma20: number | null;
    bollingerUpper: number | null;
    bollingerLower: number | null;
    bollingerBandwidthPct: number | null;
    atrPercent: number | null;
    supportsUsd: number[];
    resistancesUsd: number[];
    structureLevels?: StructureLevels | null;
  };
  social: {
    sentimentLabel: string | null;
    positivePct: number | null;
    neutralPct: number | null;
    negativePct: number | null;
    cgVotesUpPct: number | null;
    cgVotesDownPct: number | null;
    watchlistUsers: number | null;
    buzzIndex: number | null;
    buzzLabel: string | null;
    dominantNarrative: string | null;
    githubStars: number | null;
    commits4Weeks: number | null;
    newsCount: number | null;
    redditCount: number | null;
    recentHeadlines: string[];
  };
}

export interface AiAnalyzeApiSuccess {
  apiKeyMissing: false;
  analysis: AiTokenAnalysis;
}

export interface AiAnalyzeApiMissingKey {
  apiKeyMissing: true;
  error: string;
}
