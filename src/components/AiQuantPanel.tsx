import { computeStructureLevels } from '../services/analysis/structureLevels';
import { fetchGeckoTerminalOhlcv } from '../services/onchain/marketMetrics';
import { useEffect, useRef, useState } from 'react';
import type { ChangeEvent } from 'react';
import {
  AlertTriangle,
  BrainCircuit,
  Clock,
  Crosshair,
  Download,
  History,
  RefreshCw,
  ShieldAlert,
  Sparkles,
  Target,
  Trash2,
  TrendingUp,
  Upload,
} from 'lucide-react';
import {
  MissingAiKeyError,
  runQuantitativeAiAnalysis,
} from '../services/ai/aiAnalyzeService';
import {
  clearTokenAiHistory,
  createTokenAiHistoryBackup,
  loadTokenAiHistory,
  restoreTokenAiHistoryBackup,
  saveTokenAiAnalysis,
} from '../services/ai/aiHistoryStorage';
import type {
  AiDecision,
  AiProvider,
  AiTokenAnalysis,
  AnalyzeTokenPayload,
} from '../types/ai';
import type { ApiConfigStatus } from '../types/config';
import type {
  OhlcvCandle,
  OnChainTokenMetrics,
  TechnicalAnalysisResult,
  TokenClassification,
} from '../types/onchain';
import type { PortfolioPnlSummary, TokenPnlResult } from '../types/pnl';
import type { TokenHolding } from '../types/portfolio';
import type { SocialPulseAnalysis, SocialPulsePayload } from '../types/social';
import { formatRelativeTime, formatTokenPrice } from '../utils/format';
import { getFinalVerdict } from '../services/portfolio/finalVerdict';
import { calculatePortfolioFit } from '../services/portfolio/portfolioFit';
import { assessAiAnalysisFreshness } from '../services/ai/analysisFreshness';
import { calculateCompositeScore } from '../services/portfolio/compositeScore';
import { auditAiDecision } from '../services/portfolio/decisionAudit';
import { collectCompletedCandleObservations, collectDecisionCheckpoints, evaluateDecisionOutcome, mergeDecisionCheckpoints, recordDecisionPriceObservation } from '../services/portfolio/decisionOutcome';
import { ApiKeyRequiredCard } from './ApiKeyRequiredCard';
import { CoinStatsChatKeyPrompt } from './CoinStatsChatKeyPrompt';

interface AiQuantPanelProps {
  holding: TokenHolding;
  totalPortfolioUsd: number;
  allHoldings: TokenHolding[];
  portfolioDataComplete: boolean;
  walletDataComplete: boolean;
  unpricedTokenCount: number;
  livePriceUsd: number;
  metrics: OnChainTokenMetrics | null;
  classification: TokenClassification;
  pnl: TokenPnlResult;
  portfolioPnl: PortfolioPnlSummary;
  technicalAnalysis: TechnicalAnalysisResult | null;
  timeframe: string;
  technicalLastCandleAt: number | null;
  ohlcvCandles: OhlcvCandle[];
  isDataLoading: boolean;
  socialPayload: SocialPulsePayload | null;
  socialAnalysis: SocialPulseAnalysis | null;
  apiConfig: ApiConfigStatus | null;
  onGoToConfig: () => void;
  onGoToPnl: () => void;
}

function getDecisionStyle(decision: AiDecision): {
  accentClass: string;
  bgClass: string;
  borderClass: string;
} {
  switch (decision) {
    case 'RENFORCER':
      return {
        accentClass: 'text-emerald-600 dark:text-emerald-400',
        bgClass: 'bg-emerald-500/10',
        borderClass: 'border-emerald-500/30',
      };
    case 'CONSERVER':
      return {
        accentClass: 'text-blue-600 dark:text-blue-400',
        bgClass: 'bg-blue-500/10',
        borderClass: 'border-blue-500/30',
      };
    case 'PRENDRE PROFITS':
      return {
        accentClass: 'text-amber-600 dark:text-amber-400',
        bgClass: 'bg-amber-500/10',
        borderClass: 'border-amber-500/30',
      };
    case 'ATTENDRE':
      return {
        accentClass: 'text-slate-700 dark:text-slate-200',
        bgClass: 'bg-slate-500/10',
        borderClass: 'border-slate-500/30',
      };
    case 'VENDRE':
    case 'ÉVITER':
      return {
        accentClass: 'text-rose-600 dark:text-rose-400',
        bgClass: 'bg-rose-500/10',
        borderClass: 'border-rose-500/30',
      };
  }
}

function formatDeltaPct(targetPrice: number, referencePrice: number): string {
  if (!Number.isFinite(targetPrice) || !Number.isFinite(referencePrice) || referencePrice <= 0) {
    return '—';
  }
  const pct = ((targetPrice - referencePrice) / referencePrice) * 100;
  const sign = pct >= 0 ? '+' : '';
  return `${sign}${pct.toFixed(1)}%`;
}

function ScoreGauge({
  label,
  value,
  inverseRisk = false,
}: {
  label: string;
  value: number;
  inverseRisk?: boolean;
}) {
  const clamped = Math.max(0, Math.min(100, Math.round(value)));
  const barColor = inverseRisk
    ? clamped >= 70
      ? 'bg-rose-500'
      : clamped >= 40
        ? 'bg-amber-500'
        : 'bg-emerald-500'
    : clamped >= 70
      ? 'bg-emerald-500'
      : clamped >= 45
        ? 'bg-blue-500'
        : 'bg-slate-400 dark:bg-slate-500';

  return (
    <div className="p-3.5 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800/80 space-y-2">
      <div className="flex items-center justify-between text-xs">
        <span className="text-slate-600 dark:text-slate-300 font-medium">{label}</span>
        <span className="font-mono font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
          {clamped} / 100
        </span>
      </div>
      <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
        <div
          className={`h-full transition-all ${barColor}`}
          style={{ width: `${clamped}%` }}
        />
      </div>
    </div>
  );
}

export function AiQuantPanel({
  holding,
  totalPortfolioUsd,
  allHoldings,
  portfolioDataComplete,
  walletDataComplete,
  unpricedTokenCount,
  livePriceUsd,
  metrics,
  classification,
  pnl,
  portfolioPnl,
  technicalAnalysis,
  timeframe,
  technicalLastCandleAt,
  ohlcvCandles,
  isDataLoading,
  socialPayload,
  socialAnalysis,
  apiConfig,
  onGoToConfig,
  onGoToPnl,
}: AiQuantPanelProps) {
  const [history, setHistory] = useState<AiTokenAnalysis[]>(() =>
    loadTokenAiHistory(holding.chain, holding.address)
  );
  const [activeAnalysis, setActiveAnalysis] = useState<AiTokenAnalysis | null>(() => {
    const loaded = loadTokenAiHistory(holding.chain, holding.address);
    return loaded[0] ?? null;
  });
  const [preferredProvider, setPreferredProvider] = useState<'auto' | AiProvider>('auto');
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [apiKeyMissing, setApiKeyMissing] = useState(false);
  const historyImportInputRef = useRef<HTMLInputElement>(null);

  // Sync history when switching tokens
  useEffect(() => {
    const loaded = loadTokenAiHistory(holding.chain, holding.address);
    setHistory(loaded);
    setActiveAnalysis(loaded[0] ?? null);
    setError(null);
    setApiKeyMissing(false);
  }, [holding.chain, holding.address]);

  const noServerKeyConfigured =
    apiConfig !== null && !apiConfig.groqConfigured;

  const buildPayload = (): AnalyzeTokenPayload => {
    const portfolioWeightPct =
      totalPortfolioUsd > 0 ? (holding.valueUsd / totalPortfolioUsd) * 100 : 0;

    return {
      preferredProvider,
      dataFreshness: {
        onchainFetchedAt: metrics?.fetchedAt ?? null,
        technicalLastCandleAt,
        socialFetchedAt: socialPayload?.fetchedAt ?? null,
      },
      token: {
        chain: holding.chain,
        address: holding.address,
        symbol: holding.symbol,
        name: holding.name,
        isNative: holding.isNative,
        currentPriceUsd: livePriceUsd,
        balance: holding.balance,
        valueUsd: holding.valueUsd,
        portfolioWeightPct,
      },
      pnl: {
        hasCostBasis: pnl.avgBuyPriceUsd !== null,
        avgBuyPriceUsd: pnl.avgBuyPriceUsd,
        costBasisSource: pnl.source,
        unrealizedPnlUsd: pnl.unrealizedPnlUsd,
        roiPercent: pnl.roiPercent,
        portfolioDailyChangePct: portfolioPnl.daily.pnlPercent,
        portfolioWeeklyChangePct: portfolioPnl.weekly.pnlPercent,
        portfolioMonthlyChangePct: portfolioPnl.monthly.pnlPercent,
      },
      onchain: {
        liquidityUsd: metrics?.liquidityUsd ?? holding.liquidityUsd ?? null,
        volume24hUsd: metrics?.volume24h ?? null,
        fdvUsd: metrics?.fdv ?? holding.fdv ?? null,
        marketCapUsd: metrics?.marketCap ?? null,
        priceChange1hPct: metrics?.priceChange1h ?? null,
        priceChange6hPct: metrics?.priceChange6h ?? null,
        priceChange24hPct: metrics?.priceChange24h ?? holding.priceChange24h ?? null,
        buys24h: metrics?.txns24h?.buys ?? null,
        sells24h: metrics?.txns24h?.sells ?? null,
        buyPressurePct: classification.buyPressurePercent,
        poolAgeLabel: classification.poolAgeLabel,
        poolCount: metrics ? metrics.poolCount : null,
        dexId: metrics?.dexId ?? holding.dexId ?? null,
        sector: classification.sector,
        riskLevel: classification.riskLevel,
        liquidityScore: classification.liquidityScore,
      },
      technical: {
        timeframe,
        candleCount: technicalAnalysis?.candleCount ?? 0,
        globalTrend: technicalAnalysis?.globalTrend ?? null,
        trendReasons: technicalAnalysis?.trendReasons ?? [],
        rsi14: technicalAnalysis?.latestRsi14 ?? null,
        rsiSignal: technicalAnalysis?.rsiSignal ?? null,
        macdHistogram: technicalAnalysis?.macd.latestHistogram ?? null,
        macdBias: technicalAnalysis?.macd.bias ?? null,
        ema20:
          technicalAnalysis && technicalAnalysis.ema20.length > 0
            ? technicalAnalysis.ema20[technicalAnalysis.ema20.length - 1]
            : null,
        ema50:
          technicalAnalysis && technicalAnalysis.ema50.length > 0
            ? technicalAnalysis.ema50[technicalAnalysis.ema50.length - 1]
            : null,
        ema200:
          technicalAnalysis && technicalAnalysis.ema200.length > 0
            ? technicalAnalysis.ema200[technicalAnalysis.ema200.length - 1]
            : null,
        sma20:
          technicalAnalysis && technicalAnalysis.sma20.length > 0
            ? technicalAnalysis.sma20[technicalAnalysis.sma20.length - 1]
            : null,
        bollingerUpper:
          technicalAnalysis && technicalAnalysis.bollinger.upper.length > 0
            ? technicalAnalysis.bollinger.upper[
                technicalAnalysis.bollinger.upper.length - 1
              ]
            : null,
        bollingerLower:
          technicalAnalysis && technicalAnalysis.bollinger.lower.length > 0
            ? technicalAnalysis.bollinger.lower[
                technicalAnalysis.bollinger.lower.length - 1
              ]
            : null,
        bollingerBandwidthPct: technicalAnalysis?.bollinger.bandwidthPercent ?? null,
        atrPercent: technicalAnalysis?.atrPercent ?? null,
        supportsUsd: technicalAnalysis?.supports.map((s) => s.price) ?? [],
        resistancesUsd: technicalAnalysis?.resistances.map((r) => r.price) ?? [],
      },
      social: {
        sentimentLabel: socialAnalysis?.sentimentLabel ?? null,
        positivePct: socialAnalysis?.positivePct ?? null,
        neutralPct: socialAnalysis?.neutralPct ?? null,
        negativePct: socialAnalysis?.negativePct ?? null,
        cgVotesUpPct: socialPayload?.coingeckoSentiment.votesUpPercent ?? null,
        cgVotesDownPct: socialPayload?.coingeckoSentiment.votesDownPercent ?? null,
        watchlistUsers: socialPayload?.coingeckoSentiment.watchlistUsers ?? null,
        buzzIndex: socialAnalysis?.feed.length ? socialAnalysis.buzzIndex : null,
        buzzLabel: socialAnalysis?.feed.length ? socialAnalysis.buzzLabel : null,
        dominantNarrative: socialAnalysis?.dominantNarrative ?? null,
        githubStars: socialPayload?.developerActivity.githubStars ?? null,
        commits4Weeks: socialPayload?.developerActivity.commits4Weeks ?? null,
        newsCount: socialPayload ? socialPayload.news.length : null,
        redditCount: socialPayload ? socialPayload.redditPosts.length : null,
        recentHeadlines:
          socialAnalysis?.feed.slice(0, 5).map((item) => item.title) ?? [],
      },
    };
  };

  const handleAnalyze = async () => {
    setIsAnalyzing(true);
    setError(null);
    setApiKeyMissing(false);
    try {
      const payload = buildPayload();
      // Toujours en bougies journalières, quel que soit le graphique affiché.
      if (metrics?.poolAddress && livePriceUsd > 0) {
        const daily = await fetchGeckoTerminalOhlcv({
          chain: holding.chain,
          poolAddress: metrics.poolAddress,
          timeframe: 'day',
          aggregate: 1,
          limit: 180,
        }).catch(() => []);
        payload.technical.structureLevels = computeStructureLevels(daily, livePriceUsd);
      }
      const result = await runQuantitativeAiAnalysis(payload);
      // Freeze the independent audit beside the AI result. Historical decisions
      // must never be re-audited against today's live indicators.
      const auditedResult: AiTokenAnalysis = {
        ...result,
        decisionAudit: auditAiDecision({
          decision: result.decision,
          globalScore: compositeScore.globalScore,
          coveragePct: compositeScore.coveragePct,
          technicalScore: compositeScore.categories.technical,
          marketScore: compositeScore.categories.market,
          riskQualityScore: compositeScore.categories.risk,
          rsi14: technicalAnalysis?.latestRsi14 ?? null,
          roiPercent: pnl.roiPercent,
        }),
      };
      const nextHistory = saveTokenAiAnalysis(
        holding.chain,
        holding.address,
        auditedResult
      );
      setHistory(nextHistory);
      setActiveAnalysis(auditedResult);
    } catch (err: any) {
      if (err instanceof MissingAiKeyError) {
        setApiKeyMissing(true);
      } else {
        setError(
          err?.message || "Impossible de générer l'analyse quantitative IA."
        );
      }
    } finally {
      setIsAnalyzing(false);
    }
  };

  // Recover completed candle closes and fixed-horizon checkpoints without interpolation.
  useEffect(() => {
    if (!activeAnalysis) return;
    const supportedTimeframes = ['15m', '1H', '4H', '1D'] as const;
    const supportedTimeframe = supportedTimeframes.find((item) => item === timeframe);

    // Manual observations can fill a checkpoint even when no chart candles are loaded.
    const recovered = supportedTimeframe
      ? collectCompletedCandleObservations(activeAnalysis, ohlcvCandles, supportedTimeframe)
      : [];
    const knownTimes = new Set((activeAnalysis.outcomeObservations ?? []).map((item) => item.observedAt));
    const missing = recovered.filter((item) => !knownTimes.has(item.observedAt));
    let updated = activeAnalysis;
    for (const item of missing) {
      updated = recordDecisionPriceObservation(updated, item.priceUsd, item.observedAt, item.source);
    }

    const checkpoints = mergeDecisionCheckpoints(
      activeAnalysis.outcomeCheckpoints,
      // Include recovered candles and user-triggered observations. The selector
      // enforces each horizon tolerance and never interpolates prices.
      collectDecisionCheckpoints(updated, updated.outcomeObservations ?? [])
    );
    const checkpointsChanged = JSON.stringify(checkpoints) !== JSON.stringify(activeAnalysis.outcomeCheckpoints ?? []);
    if (missing.length === 0 && !checkpointsChanged) return;

    updated = { ...updated, outcomeCheckpoints: checkpoints };
    try {
      const nextHistory = saveTokenAiAnalysis(holding.chain, holding.address, updated);
      setHistory(nextHistory);
      setActiveAnalysis(updated);
      setError(null);
    } catch (err: any) {
      setError(err?.message || 'Impossible de sauvegarder le suivi de cette décision.');
    }
  }, [activeAnalysis?.id, activeAnalysis?.generatedAt, activeAnalysis?.outcomeObservations, activeAnalysis?.outcomeCheckpoints, ohlcvCandles, timeframe, holding.chain, holding.address]);

  const handleClearHistory = () => {
    try {
      const next = clearTokenAiHistory(holding.chain, holding.address);
      setHistory(next);
      setActiveAnalysis(null);
      setError(null);
    } catch (err: any) {
      setError(err?.message || 'Impossible de supprimer cet historique.');
    }
  };
  const handleExportHistory = () => {
    try {
      const backup = createTokenAiHistoryBackup(holding.chain, holding.address);
      const blob = new Blob([backup], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `meridian-${holding.chain}-${holding.symbol.toLowerCase()}-ai-history.json`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setError(null);
    } catch (err: any) {
      setError(err?.message || 'Impossible d’exporter cet historique.');
    }
  };

  const handleImportHistory = async (event: ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;
    try {
      const backup = await file.text();
      const restored = restoreTokenAiHistoryBackup(
        holding.chain,
        holding.address,
        backup
      );
      setHistory(restored);
      setActiveAnalysis(restored[0] ?? null);
      setError(null);
    } catch (importError) {
      setError(
        importError instanceof Error
          ? importError.message
          : 'Impossible de restaurer cette sauvegarde.'
      );
    } finally {
      event.target.value = '';
    }
  };

  const handleRecordOutcomeObservation = () => {
    if (!activeAnalysis || !Number.isFinite(livePriceUsd) || livePriceUsd <= 0) {
      setError('Cours actuel indisponible : impossible d’enregistrer une observation.');
      return;
    }
    try {
      const updated = recordDecisionPriceObservation(activeAnalysis, livePriceUsd, Date.now());
      const nextHistory = saveTokenAiAnalysis(holding.chain, holding.address, updated);
      setHistory(nextHistory);
      setActiveAnalysis(updated);
      setError(null);
    } catch (err: any) {
      setError(err?.message || 'Impossible d’enregistrer cette observation.');
    }
  };

  const compositeScore = calculateCompositeScore({
    technical: {
      trend: technicalAnalysis?.globalTrend ?? null,
      rsi: technicalAnalysis?.latestRsi14 ?? null,
      macdBias: technicalAnalysis?.macd.bias ?? null,
      price: livePriceUsd > 0 ? livePriceUsd : null,
      ema20: technicalAnalysis?.ema20.at(-1) ?? null,
      ema50: technicalAnalysis?.ema50.at(-1) ?? null,
      ema200: technicalAnalysis?.ema200.at(-1) ?? null,
    },
    market: {
      priceChange24hPct: metrics?.priceChange24h ?? holding.priceChange24h,
      buyPressurePct: classification.buyPressurePercent,
      volume24hUsd: metrics?.volume24h ?? null,
      liquidityUsd: metrics?.liquidityUsd ?? holding.liquidityUsd,
    },
    risk: {
      liquidityScore: classification.liquidityScore,
      atrPercent: technicalAnalysis?.atrPercent ?? null,
    },
    sentiment: {
      positivePct: socialAnalysis?.positivePct ?? null,
      coingeckoVotesUpPct: socialPayload?.coingeckoSentiment.votesUpPercent ?? null,
    },
  });

  const analysisFreshness = activeAnalysis
    ? assessAiAnalysisFreshness(activeAnalysis, livePriceUsd)
    : null;

  // Stored with the analysis at generation time; never recompute from live data.
  const decisionAudit = activeAnalysis?.decisionAudit ?? null;

  const portfolioFit = activeAnalysis
    ? calculatePortfolioFit({
        holding,
        allHoldings,
        totalPortfolioUsd,
        portfolioDataComplete,
        walletDataComplete,
        unpricedTokenCount,
        decision: activeAnalysis.decision,
        potentialScore: activeAnalysis.scores.potential,
        riskScore: activeAnalysis.scores.risk,
        confidenceScore: activeAnalysis.scores.confidence,
        compositeScore: compositeScore.globalScore,
        compositeCoveragePct: compositeScore.coveragePct,
        technicalCompositeScore: compositeScore.categories.technical,
        marketCompositeScore: compositeScore.categories.market,
        riskQualityCompositeScore: compositeScore.categories.risk,
        rsi14: technicalAnalysis?.latestRsi14 ?? null,
        roiPercent: pnl.roiPercent,
        analysisIsFresh: analysisFreshness?.fresh ?? false,
        rewardRiskRatio:
          (activeAnalysis.priceLevels.targetPriceUsd - activeAnalysis.priceAtAnalysisUsd) /
          (activeAnalysis.priceAtAnalysisUsd - activeAnalysis.priceLevels.stopLossUsd),
      })
    : null;

  const verdict = activeAnalysis && portfolioFit
    ? getFinalVerdict(activeAnalysis.decision, portfolioFit)
    : null;
  const decisionStyle = verdict ? getDecisionStyle(verdict.decision) : null;

  const formatSuggestedUsd = (value: number) =>
    new Intl.NumberFormat('fr-FR', {
      style: 'currency',
      currency: 'USD',
      maximumFractionDigits: 2,
    }).format(value);

  return (
    <div className="space-y-5">
      <CoinStatsChatKeyPrompt />
      {/* Header & Action Bar */}
      <section className="glass-panel rounded-xl p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div className="flex items-start gap-3">
          <div className="p-2.5 rounded-lg bg-blue-500/10 text-blue-600 dark:text-blue-400 shrink-0">
            <BrainCircuit className="w-5 h-5" />
          </div>
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
              Moteur d&apos;Analyse Quantitative IA
            </h2>
            <p className="mt-0.5 text-xs text-slate-500 dark:text-slate-400">
              Synthèse multi-facteurs (On-Chain, Technique {timeframe}, PnL &amp; Pouls Social) en sortie JSON structurée.
            </p>
          </div>
        </div>

        <div className="flex flex-wrap items-center gap-2.5 shrink-0">
          {isDataLoading && (
            <span className="text-[11px] text-slate-500 dark:text-slate-400">Chargement des données…</span>
          )}
          <button
            type="button"
            onClick={handleAnalyze}
            disabled={isAnalyzing || isDataLoading}
            className="inline-flex items-center gap-2 px-4 py-2 rounded-lg text-xs font-medium bg-slate-900 text-white hover:bg-slate-800 dark:bg-slate-100 dark:text-slate-900 dark:hover:bg-white disabled:opacity-60 transition-colors cursor-pointer"
          >
            {isAnalyzing ? (
              <RefreshCw className="w-3.5 h-3.5 animate-spin" />
            ) : activeAnalysis ? (
              <RefreshCw className="w-3.5 h-3.5" />
            ) : (
              <Sparkles className="w-3.5 h-3.5" />
            )}
            <span>
              {isAnalyzing
                ? 'Analyse en cours…'
                : activeAnalysis
                  ? "Régénérer l'analyse"
                  : "Lancer l'analyse IA"}
            </span>
          </button>
        </div>
      </section>

      {/* Missing API Key Banner */}
      {(apiKeyMissing || noServerKeyConfigured) && (
        <ApiKeyRequiredCard
          title="Clé API requise (Moteur IA)"
          description="Configurez votre clé Groq dans les paramètres Meridian. Les données de marché sont interrogées en priorité chez CoinStats."
          envKeyNames={['GROQ_API_KEY']}
          onGoToConfig={onGoToConfig}
        />
      )}

      {/* Error State */}
      {error && (
        <div className="rounded-xl border border-rose-500/30 bg-rose-50/70 dark:bg-rose-950/20 p-4 flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 text-xs text-rose-700 dark:text-rose-300">
            <AlertTriangle className="w-4 h-4 shrink-0" />
            <span>{error}</span>
          </div>
          <button
            type="button"
            onClick={handleAnalyze}
            disabled={isAnalyzing || isDataLoading}
            className="px-3 py-1.5 rounded-lg text-xs font-medium bg-rose-600 text-white hover:bg-rose-700 cursor-pointer shrink-0"
          >
            Réessayer
          </button>
        </div>
      )}

      {/* Deterministic multi-signal score, independent from the AI provider */}
      <section className="glass-panel rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <div>
            <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
              Score quantitatif Meridian
            </h3>
            <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
              Calcul déterministe à partir des données disponibles ; indépendant de la réponse IA. Plus le score est élevé, plus les signaux mesurés sont favorables : ce n’est pas un score de danger.
            </p>
          </div>
          <div className="text-right">
            <p className="font-mono text-2xl font-bold text-slate-900 dark:text-white tabular-nums">
              {compositeScore.globalScore === null ? '—' : `${compositeScore.globalScore}/100`}
            </p>
            <p className="text-[10px] text-slate-500 dark:text-slate-400">
              Couverture {compositeScore.coveragePct}% · {compositeScore.availableCategories}/4 catégories
            </p>
          </div>
        </div>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
          {([
            ['Technique', compositeScore.categories.technical],
            ['Marché / activité', compositeScore.categories.market],
            ['Qualité liquidité / volatilité', compositeScore.categories.risk],
            ['Sentiment', compositeScore.categories.sentiment],
          ] as const).map(([label, value]) => (
            <div key={label} className="rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800/80 p-3 flex items-center justify-between gap-3">
              <span className="text-xs text-slate-600 dark:text-slate-300">{label}</span>
              <span className="font-mono text-sm font-semibold text-slate-900 dark:text-white tabular-nums">
                {value === null ? 'Indisponible' : `${Math.round(value)}/100`}
              </span>
            </div>
          ))}
        </div>
        {compositeScore.warnings.length > 0 && (
          <ul className="list-disc pl-4 space-y-1 text-[11px] text-amber-700 dark:text-amber-300">
            {compositeScore.warnings.map((warning) => <li key={warning}>{warning}</li>)}
          </ul>
        )}
        <p className="text-[10px] leading-relaxed text-slate-400 dark:text-slate-500">
          Les catégories disponibles ont le même poids ; les catégories absentes sont exclues, jamais remplacées par zéro. Le score reste heuristique et n’évalue pas la sécurité du contrat faute de données dédiées. Pour proposer un renforcement, Meridian exige au moins 3 catégories sur 4 et un score d’au moins 60/100 ; entre 60 et 69, le montant indicatif est réduit de moitié. Ces seuils sont provisoires et non validés par backtest. Pour proposer un renforcement, Meridian exige au moins 3 catégories sur 4 et un score d’au moins 60/100 ; entre 60 et 69, le montant indicatif est réduit de moitié. Ces seuils sont provisoires et non validés par backtest.
        </p>
      </section>

      {/* Empty State before first run */}
      {!activeAnalysis && !isAnalyzing && !apiKeyMissing && !noServerKeyConfigured && (
        <section className="glass-panel rounded-xl p-8 text-center space-y-3">
          <p className="text-sm font-medium text-slate-900 dark:text-slate-100">
            Aucune analyse générée pour {holding.symbol}
          </p>
          <p className="text-xs text-slate-500 dark:text-slate-400 max-w-lg mx-auto leading-relaxed">
            Cliquez sur &laquo;&nbsp;Lancer l&apos;analyse IA&nbsp;&raquo; pour transmettre les métriques on-chain, bougies techniques, données PnL et signaux sociaux réels au moteur quantitatif.
          </p>
        </section>
      )}

      {/* Loading Skeleton */}
      {isAnalyzing && !activeAnalysis && (
        <div className="space-y-4">
          <div className="h-36 rounded-xl bg-slate-100/70 dark:bg-slate-800/40 animate-pulse" />
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            <div className="xl:col-span-5 h-56 rounded-xl bg-slate-100/70 dark:bg-slate-800/40 animate-pulse" />
            <div className="xl:col-span-7 h-56 rounded-xl bg-slate-100/70 dark:bg-slate-800/40 animate-pulse" />
          </div>
        </div>
      )}

      {activeAnalysis && !decisionAudit && (
        <section className="rounded-xl border border-amber-500/30 bg-amber-500/5 p-4 space-y-1">
          <h3 className="text-xs font-semibold text-slate-900 dark:text-white">Audit historique indisponible</h3>
          <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            Cette ancienne analyse ne contient pas de copie des indicateurs utilisés pour vérifier son verdict.
            Meridian ne la recalcule pas avec les données actuelles afin de ne pas réécrire son historique.
          </p>
        </section>
      )}

      {/* Independent consistency audit of the model's label */}
      {activeAnalysis && decisionAudit && !verdict?.overridden && (
        <section className={`rounded-xl border p-4 space-y-3 ${
          decisionAudit.status === 'corroborated'
            ? 'border-emerald-500/30 bg-emerald-500/5'
            : decisionAudit.status === 'contradicted'
              ? 'border-rose-500/30 bg-rose-500/5'
              : 'border-amber-500/30 bg-amber-500/5'
        }`}>
          <div className="flex items-center justify-between gap-3">
            <h3 className="text-xs font-semibold text-slate-900 dark:text-white">
              Vérification indépendante du verdict IA
            </h3>
            <span className={`text-[10px] font-semibold uppercase tracking-wide ${
              decisionAudit.status === 'corroborated'
                ? 'text-emerald-700 dark:text-emerald-300'
                : decisionAudit.status === 'contradicted'
                  ? 'text-rose-700 dark:text-rose-300'
                  : 'text-amber-700 dark:text-amber-300'
            }`}>
              {decisionAudit.title}
            </span>
          </div>
          <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-200">
            {decisionAudit.explanation}
          </p>
          {decisionAudit.evidence.length > 0 && (
            <div className="flex flex-wrap gap-2">
              {decisionAudit.evidence.map((item) => (
                <span key={item} className="rounded-md bg-white/70 dark:bg-slate-950/40 border border-slate-200/70 dark:border-slate-700/70 px-2 py-1 text-[10px] text-slate-600 dark:text-slate-300">
                  {item}
                </span>
              ))}
            </div>
          )}
          <p className="text-[10px] leading-relaxed text-slate-500 dark:text-slate-400">
            Ce contrôle compare le verdict du modèle à des métriques calculées séparément. Une concordance n’est pas une preuve de performance prédictive ; un désaccord doit inciter à vérifier les données et le contexte.
          </p>
        </section>
      )}

      {/* Point-in-time outcome tracking: manual observations, no synthetic backfill */}
      {activeAnalysis && (
        <section className="glass-panel rounded-xl p-4 sm:p-5 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div className="space-y-1">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Suivi du cours après la décision</h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Prix de référence : {formatTokenPrice(activeAnalysis.priceAtAnalysisUsd)} · clôtures OHLCV historiques disponibles et relevés manuels.
                Mise à jour automatique toutes les 5 minutes lorsque cette page reste ouverte.
              </p>
            </div>
            <button
              type="button"
              onClick={handleRecordOutcomeObservation}
              disabled={!Number.isFinite(livePriceUsd) || livePriceUsd <= 0}
              className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-3 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-40 disabled:cursor-not-allowed"
            >
              <TrendingUp className="w-3.5 h-3.5" />
              Enregistrer le cours actuel
            </button>
          </div>
          {activeAnalysis.outcomeCheckpoints && (
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {activeAnalysis.outcomeCheckpoints.map((checkpoint) => {
                const outcome = checkpoint.observation
                  ? evaluateDecisionOutcome(activeAnalysis, checkpoint.observation)
                  : null;
                const label = checkpoint.horizon === '1h' ? 'Après 1 heure'
                  : checkpoint.horizon === '24h' ? 'Après 24 heures' : 'Après 7 jours';
                const offsetMs = checkpoint.observation
                  ? checkpoint.observation.observedAt - checkpoint.targetAt
                  : null;
                const offsetMinutes = offsetMs === null ? null : Math.round(Math.abs(offsetMs) / 60_000);
                const offsetLabel = offsetMs === null ? null
                  : offsetMinutes === 0 ? 'à l’échéance'
                  : offsetMs < 0 ? offsetMinutes + ' min avant l’échéance'
                  : offsetMinutes + ' min après l’échéance';
                return (
                  <div key={checkpoint.horizon} className="rounded-lg border border-slate-200/70 dark:border-slate-700/70 px-3 py-2">
                    <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400">{label}</p>
                    {checkpoint.observation && outcome ? (
                      <>
                        <p className="mt-1 text-sm font-mono font-semibold text-slate-900 dark:text-white">
                          {formatTokenPrice(checkpoint.observation.priceUsd)} · {outcome.returnPct >= 0 ? '+' : ''}{outcome.returnPct.toFixed(2)}%
                        </p>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400">
                          {checkpoint.observation.source === 'ohlcv' ? 'Clôture OHLCV' : 'Relevé manuel'} · {offsetLabel} · {outcome.status === 'aligned' ? 'Direction cohérente'
                            : outcome.status === 'opposed' ? 'Direction opposée'
                            : outcome.status === 'neutral' ? 'Variation neutre'
                            : outcome.status === 'not_directional' ? 'Non directionnel' : 'Non évaluable'}
                        </p>
                      </>
                    ) : (
                      <p className="mt-1 text-xs text-slate-400 dark:text-slate-500">
                        {checkpoint.targetAt > Date.now() ? 'Échéance à venir' : 'Données historiques indisponibles à proximité de cette échéance'}
                      </p>
                    )}
                  </div>
                );
              })}
            </div>
          )}
          {activeAnalysis.outcomeObservations && activeAnalysis.outcomeObservations.length > 0 ? (
            <div className="space-y-2">
              {activeAnalysis.outcomeObservations.slice().reverse().map((observation) => {
                const outcome = evaluateDecisionOutcome(activeAnalysis, observation);
                const date = new Date(observation.observedAt).toLocaleString('fr-FR');
                const delta = outcome.returnPct >= 0 ? '+' : '';
                const statusLabel =
                  outcome.status === 'aligned' ? 'Direction cohérente'
                  : outcome.status === 'opposed' ? 'Direction opposée'
                  : outcome.status === 'neutral' ? 'Variation neutre'
                  : outcome.status === 'not_directional' ? 'Non directionnel'
                  : 'Non évaluable';
                const statusClass =
                  outcome.status === 'aligned' ? 'text-emerald-600 dark:text-emerald-400'
                  : outcome.status === 'opposed' ? 'text-rose-600 dark:text-rose-400'
                  : 'text-slate-500 dark:text-slate-400';
                return (
                  <div key={observation.observedAt} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200/70 dark:border-slate-700/70 px-3 py-2">
                    <div className="space-y-0.5">
                      <p className="text-xs font-mono text-slate-800 dark:text-slate-100">{formatTokenPrice(observation.priceUsd)} · {delta}{outcome.returnPct.toFixed(2)}%</p>
                      <p className="text-[10px] text-slate-500 dark:text-slate-400">{observation.source === 'ohlcv' ? 'Clôture OHLCV' : 'Relevé manuel'} · {date} · {Math.floor(outcome.elapsedMs / 3_600_000)} h après l’analyse</p>
                    </div>
                    <span className={`text-[10px] font-semibold ${statusClass}`}>{statusLabel}</span>
                  </div>
                );
              })}
            </div>
          ) : (
            <p className="text-xs text-slate-500 dark:text-slate-400">
              Aucune clôture postérieure disponible dans les bougies chargées. Meridian n’invente pas les cours manquants.
            </p>
          )}
          <p className="text-[10px] leading-relaxed text-slate-500 dark:text-slate-400">
            Ce suivi mesure uniquement l’évolution du prix depuis l’analyse. Il ne simule ni taille de position, ni frais, ni exécution réelle. Les décisions CONSERVER et ATTENDRE ne reçoivent pas de note directionnelle.
          </p>
        </section>
      )}

      {/* Active Analysis Results */}
      {activeAnalysis && analysisFreshness && !analysisFreshness.fresh && (
        <div className="rounded-xl border border-amber-500/40 bg-amber-500/10 p-4 flex items-start gap-3">
          <AlertTriangle className="w-4 h-4 shrink-0 text-amber-600 dark:text-amber-300 mt-0.5" />
          <div className="space-y-1">
            <p className="text-xs font-semibold text-amber-800 dark:text-amber-200">Analyse historique — propositions de positionnement désactivées</p>
            <p className="text-xs leading-relaxed text-amber-800/90 dark:text-amber-100/90">{analysisFreshness.reason}</p>
            <p className="text-[11px] text-amber-700 dark:text-amber-300">L’ancien verdict reste consultable dans l’historique, mais aucun montant indicatif d’achat ou de vente ne sera calculé à partir de cette analyse.</p>
          </div>
        </div>
      )}
      {activeAnalysis && decisionStyle && (
        <div className="space-y-5">
          {/* Verdict + 4 Quantitative Scores */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            {/* Verdict Card */}
            <section className="xl:col-span-5 glass-panel rounded-xl p-5 flex flex-col justify-between space-y-4">
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                    Décision principale
                  </span>
                  <span className="inline-flex items-center gap-1 text-xs font-medium text-slate-600 dark:text-slate-300">
                    <Clock className="w-3.5 h-3.5 text-slate-400" />
                    <span>Horizon : {activeAnalysis.scores.horizon}</span>
                  </span>
                </div>

                <div
                  className={`rounded-lg border px-4 py-3 ${decisionStyle.bgClass} ${decisionStyle.borderClass}`}
                >
                  <div
                    className={`font-mono text-2xl font-bold tracking-tight ${decisionStyle.accentClass}`}
                  >
                    {verdict?.decision}
                  </div>
                </div>

                {verdict?.overridden && portfolioFit && (
                  <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs leading-relaxed text-slate-700 dark:text-slate-200">
                    L’IA suggérait « {activeAnalysis.decision} », mais ce n’est pas retenu. {portfolioFit.reason}
                  </p>
                )}

                {activeAnalysis.summary && (
                  <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-200">
                    {verdict?.overridden && <strong>Ce que l’IA observait : </strong>}
                    {activeAnalysis.summary}
                  </p>
                )}
              </div>

              <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                <span className="font-mono">
                  Groq ·{' '}
                  {activeAnalysis.model}
                </span>
                <span>
                  Prix référence :{' '}
                  <strong className="font-mono text-slate-700 dark:text-slate-200 tabular-nums">
                    {formatTokenPrice(activeAnalysis.priceAtAnalysisUsd)}
                  </strong>{' '}
                  · {formatRelativeTime(activeAnalysis.generatedAt)}
                </span>
              </div>
            </section>

            {/* Scores Matrix (0-100) */}
            <section className="xl:col-span-7 glass-panel rounded-xl p-5 space-y-4">
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Estimations du modèle IA (/ 100)
              </h3>
              <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">Les scores de confiance et de potentiel sont des estimations générées par le modèle IA, pas des probabilités validées statistiquement. Les niveaux de prix doivent être vérifiés avant toute décision.</p>
              {activeAnalysis.dataQualityWarnings && activeAnalysis.dataQualityWarnings.length > 0 && (
                <div className="rounded-lg border border-amber-500/30 bg-amber-500/5 p-3 space-y-1.5">
                  <p className="text-xs font-semibold text-amber-700 dark:text-amber-300">
                    Analyse réalisée avec des données partielles
                  </p>
                  <ul className="list-disc pl-4 space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                    {activeAnalysis.dataQualityWarnings.map((warning) => (
                      <li key={warning}>{warning}</li>
                    ))}
                  </ul>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Le score de confiance a été plafonné automatiquement selon les données disponibles.
                  </p>
                </div>
              )}
              {activeAnalysis.dataSourceFreshness && activeAnalysis.dataSourceFreshness.length > 0 && (
                <div className="rounded-lg border border-slate-200 dark:border-slate-700 p-3 space-y-2">
                  <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">Traçabilité des sources à la génération</p>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {activeAnalysis.dataSourceFreshness.map((source) => (
                      <div key={source.source} className="rounded-md bg-slate-50 dark:bg-slate-900/60 p-2">
                        <p className="text-[10px] text-slate-500 dark:text-slate-400 capitalize">{source.source === 'on-chain' ? 'On-chain' : source.source === 'technique' ? 'Bougies techniques' : 'Social'}</p>
                        <p className={`text-xs font-semibold ${source.status === 'fresh' ? 'text-emerald-600 dark:text-emerald-400' : source.status === 'stale' || source.status === 'invalid' ? 'text-rose-600 dark:text-rose-400' : 'text-amber-600 dark:text-amber-400'}`}>
                          {source.status === 'fresh' ? 'Récente' : source.status === 'stale' ? 'Ancienne' : source.status === 'invalid' ? 'Horodatage invalide' : 'Âge inconnu'}
                        </p>
                        <p className="text-[10px] text-slate-500 dark:text-slate-400">
                          {source.ageMs === null ? 'Âge non vérifiable' : source.ageMs < 60_000 ? 'Moins d’une minute' : `Âge : ${Math.round(source.ageMs / 60_000)} min`}
                        </p>
                      </div>
                    ))}
                  </div>
                  <p className="text-[10px] text-slate-400 dark:text-slate-500">Âge calculé au moment où le serveur a reçu la demande. Les horodatages absents ne sont pas considérés comme récents.</p>
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3.5">
                <ScoreGauge
                  label="Confiance estimée par l’IA"
                  value={activeAnalysis.scores.confidence}
                />
                <ScoreGauge
                  label="Score de Risque"
                  value={activeAnalysis.scores.risk}
                  inverseRisk
                />
                <ScoreGauge
                  label="Potentiel de Hausse"
                  value={activeAnalysis.scores.potential}
                />
                {portfolioFit?.status === 'eligible' && (
                  <ScoreGauge
                    label="Force de Renforcement"
                    value={activeAnalysis.scores.reinforcementStrength}
                  />
                )}
              </div>
            </section>
          </div>

          {/* Portfolio-aware position sizing */}
          {portfolioFit && (
            <section className="glass-panel rounded-xl p-5 space-y-3">
              <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                <div>
                  <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                    Compatibilité avec ton portefeuille
                  </h3>
                  <p className="mt-1 text-[11px] text-slate-500 dark:text-slate-400">
                    La proposition tient compte de tes positions sur cet actif, du score multi-facteurs et de la couverture des données.
                  </p>
                </div>
                <span className={`text-xs font-semibold ${portfolioFit.status === 'eligible' ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                  {portfolioFit.status === 'eligible'
                    ? portfolioFit.currentWeightIsUpperBound ? 'RENFORCEMENT POSSIBLE (ESTIMATION PARTIELLE)' : 'RENFORCEMENT POSSIBLE'
                    : portfolioFit.status === 'blocked'
                      ? 'PAS DE RENFORCEMENT'
                      : 'DONNÉES INSUFFISANTES'}
                </span>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800/80 p-3">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">{portfolioFit.currentWeightIsUpperBound ? 'Poids maximal estimé' : 'Poids actuel'}</p>
                  <p className="mt-1 font-mono text-lg font-semibold text-slate-900 dark:text-white tabular-nums">
                    {portfolioFit.currentWeightPct === null ? '—' : `${portfolioFit.currentWeightIsUpperBound ? '≤ ' : ''}${portfolioFit.currentWeightPct.toFixed(1)} %`}
                  </p>
                </div>
                <div className="rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800/80 p-3">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Achat suggéré</p>
                  <p className="mt-1 font-mono text-lg font-semibold text-slate-900 dark:text-white tabular-nums">
                    {portfolioFit.suggestedBuyPct === null ? '—' : `${portfolioFit.suggestedBuyPct.toFixed(2)} % du portefeuille`}
                  </p>
                </div>
                <div className="rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800/80 p-3">
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">Équivalent indicatif</p>
                  <p className="mt-1 font-mono text-lg font-semibold text-slate-900 dark:text-white tabular-nums">
                    {portfolioFit.suggestedAmountUsd === null ? '—' : formatSuggestedUsd(portfolioFit.suggestedAmountUsd)}
                  </p>
                </div>
              </div>
              {portfolioFit.suggestedSellPct > 0 && (
                <div className="rounded-lg border border-rose-500/25 bg-rose-500/5 p-4 space-y-2">
                  <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                    <div>
                      <p className="text-xs font-semibold text-rose-700 dark:text-rose-300">
                        Sortie conseillée de la position
                      </p>
                      <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">
                        Pourcentage de ta position actuelle à vendre, pas du portefeuille total.
                      </p>
                    </div>
                    <p className="font-mono text-2xl font-bold text-rose-700 dark:text-rose-300 tabular-nums">
                      {portfolioFit.suggestedSellPct} %
                    </p>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                    <div className="rounded-lg bg-white/70 dark:bg-slate-950/40 p-3">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">Valeur actuelle de la position</p>
                      <p className="mt-1 font-mono text-sm font-semibold text-slate-900 dark:text-white tabular-nums">
                        {formatSuggestedUsd(portfolioFit.currentPositionUsd ?? 0)}
                      </p>
                    </div>
                    <div className="rounded-lg bg-white/70 dark:bg-slate-950/40 p-3">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">Montant indicatif à sortir</p>
                      <p className="mt-1 font-mono text-sm font-semibold text-rose-700 dark:text-rose-300 tabular-nums">
                        {formatSuggestedUsd(portfolioFit.suggestedSellAmountUsd)}
                      </p>
                    </div>
                    <div className="rounded-lg bg-white/70 dark:bg-slate-950/40 p-3">
                      <p className="text-[11px] text-slate-500 dark:text-slate-400">Position restante estimée</p>
                      <p className="mt-1 font-mono text-sm font-semibold text-slate-900 dark:text-white tabular-nums">
                        {formatSuggestedUsd(Math.max(0, (portfolioFit.currentPositionUsd ?? 0) - portfolioFit.suggestedSellAmountUsd))}
                      </p>
                    </div>
                  </div>
                </div>
              )}
              <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">{portfolioFit.reason}</p>
              {pnl.avgBuyPriceUsd === null && (
                <div className="rounded-lg border border-amber-500/25 bg-amber-500/5 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
                  <p className="text-xs text-slate-700 dark:text-slate-200">PMA manquant : le PnL et le ROI de ta position ne sont pas calculables. Les déclencheurs de prise de profits basés sur le rendement restent donc indisponibles.</p>
                  <button type="button" onClick={onGoToPnl} className="text-xs font-semibold text-amber-700 dark:text-amber-300 underline underline-offset-2 whitespace-nowrap">Compléter le PMA</button>
                </div>
              )}
              <p className="text-[10px] leading-relaxed text-slate-400 dark:text-slate-500">
                Règles provisoires : renforcement uniquement si les scores technique, marché et qualité du risque sont tous suffisants, avec au moins 75 % de couverture ; prise de profits seulement si le ROI atteint 20 % ou si le RSI atteint 70 avec un ROI positif ; vente seulement si au moins une catégorie quantitative confirme une faiblesse. Une sortie totale exige deux catégories faibles et une confiance élevée. Plafond de concentration : 50 % par actif ; proposition de base : 1 % du portefeuille. Seuils non validés par backtest ; aucun ordre n'est exécuté automatiquement.
              </p>
            </section>
          )}

          {/* Strategic Price Levels + Factual Reasoning */}
          <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
            {/* Strategic Price Levels */}
            <section className="xl:col-span-5 glass-panel rounded-xl p-5 space-y-3.5">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Niveaux de prix stratégiques
                </h3>
                <div className="text-right">
                  <span className="block font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
                    Actuel : {formatTokenPrice(livePriceUsd)}
                  </span>
                  <span className="block text-[10px] text-slate-400 dark:text-slate-500">
                    Variations calculées depuis le prix de référence de l’analyse
                  </span>
                </div>
              </div>

              {activeAnalysis.levelBasis ? (
                <div className="rounded-lg border border-blue-500/20 bg-blue-500/5 px-3 py-2 text-[11px] text-slate-600 dark:text-slate-300 space-y-1">
                  <p className="font-semibold text-blue-700 dark:text-blue-300">Niveaux tirés de l’historique du token</p>
                  {activeAnalysis.levelBasis.map((line) => <p key={line}>{line}</p>)}
                  {pnl.avgBuyPriceUsd !== null && pnl.avgBuyPriceUsd > 0 && (
                    <p className="font-medium">
                      Par rapport à ton prix d’achat moyen ({formatTokenPrice(pnl.avgBuyPriceUsd)}) : stop {formatDeltaPct(activeAnalysis.priceLevels.stopLossUsd, pnl.avgBuyPriceUsd)}, première prise {formatDeltaPct(activeAnalysis.priceLevels.targetPriceUsd, pnl.avgBuyPriceUsd)}, seconde {formatDeltaPct(activeAnalysis.priceLevels.takeProfitUsd, pnl.avgBuyPriceUsd)}.
                    </p>
                  )}
                </div>
              ) : activeAnalysis.levelCalibration ? (
                <div className="rounded-lg border border-blue-500/20 bg-blue-500/5 px-3 py-2 text-[11px] text-slate-600 dark:text-slate-300">
                  <p className="font-semibold text-blue-700 dark:text-blue-300">Estimation sans historique suffisant · volatilité seule</p>
                  <p className="mt-1">ATR {activeAnalysis.levelCalibration.atrPercent.toFixed(2)} % · {activeAnalysis.levelCalibration.timeframe} · {activeAnalysis.levelCalibration.sector} · risque {activeAnalysis.levelCalibration.riskLevel} · {activeAnalysis.levelCalibration.horizon.toLowerCase()}.</p>
                  <p className="mt-1">Distances finales retenues : stop −{activeAnalysis.levelCalibration.stopLossDistancePct.toFixed(2)} % · cible +{activeAnalysis.levelCalibration.targetDistancePct.toFixed(2)} % · take-profit +{activeAnalysis.levelCalibration.takeProfitDistancePct.toFixed(2)} %.</p>
                  <p className="mt-1">{activeAnalysis.levelCalibration.adjusted ? 'Les niveaux trop proches ont été élargis automatiquement.' : 'Les niveaux proposés respectaient déjà les seuils de volatilité.'}{activeAnalysis.levelCalibration.capped ? ' Une limite de sécurité a plafonné une distance extrême : prudence renforcée.' : ''}</p>
                </div>
              ) : (
                <p className="text-[11px] text-amber-700 dark:text-amber-300">Historique insuffisant pour ce token : ces niveaux sont des estimations de l’IA, à ne pas utiliser pour vendre.</p>
              )}

              <div className="space-y-2.5">
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                    <Target className="w-3.5 h-3.5 text-blue-500 shrink-0" />
                    <span>Objectif de prix (Cible)</span>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div className="text-xs font-semibold text-slate-900 dark:text-slate-100">
                      {formatTokenPrice(activeAnalysis.priceLevels.targetPriceUsd)}
                    </div>
                    <div className="text-[11px] text-blue-600 dark:text-blue-400">
                      {formatDeltaPct(
                        activeAnalysis.priceLevels.targetPriceUsd,
                        activeAnalysis.priceAtAnalysisUsd
                      )}
                    </div>
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                    <TrendingUp className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    <span>Take Profit conseillé</span>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div className="text-xs font-semibold text-emerald-600 dark:text-emerald-400">
                      {formatTokenPrice(activeAnalysis.priceLevels.takeProfitUsd)}
                    </div>
                    <div className="text-[11px] text-emerald-600 dark:text-emerald-400">
                      {formatDeltaPct(
                        activeAnalysis.priceLevels.takeProfitUsd,
                        activeAnalysis.priceAtAnalysisUsd
                      )}
                    </div>
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs text-slate-600 dark:text-slate-300">
                    <ShieldAlert className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                    <span>Stop Loss conseillé</span>
                  </div>
                  <div className="text-right font-mono tabular-nums">
                    <div className="text-xs font-semibold text-rose-600 dark:text-rose-400">
                      {formatTokenPrice(activeAnalysis.priceLevels.stopLossUsd)}
                    </div>
                    <div className="text-[11px] text-rose-600 dark:text-rose-400">
                      {formatDeltaPct(
                        activeAnalysis.priceLevels.stopLossUsd,
                        activeAnalysis.priceAtAnalysisUsd
                      )}
                    </div>
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-emerald-500/5 border border-emerald-500/20 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200">
                    <Crosshair className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    <span>Zone idéale d&apos;achat</span>
                  </div>
                  <div className="text-right font-mono text-xs font-semibold text-emerald-700 dark:text-emerald-300 tabular-nums">
                    {formatTokenPrice(activeAnalysis.priceLevels.idealBuyZone.minUsd)}{' '}
                    –{' '}
                    {formatTokenPrice(activeAnalysis.priceLevels.idealBuyZone.maxUsd)}
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-rose-500/5 border border-rose-500/20 flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2 text-xs text-slate-700 dark:text-slate-200">
                    <AlertTriangle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                    <span>Zone de danger</span>
                  </div>
                  <div className="text-right font-mono text-xs font-semibold text-rose-700 dark:text-rose-300 tabular-nums">
                    {formatTokenPrice(activeAnalysis.priceLevels.dangerZone.minUsd)}{' '}
                    –{' '}
                    {formatTokenPrice(activeAnalysis.priceLevels.dangerZone.maxUsd)}
                  </div>
                </div>
              </div>
            </section>

            {/* Structured Factual Reasoning */}
            <section className="xl:col-span-7 glass-panel rounded-xl p-5 space-y-4">
              <div className="flex items-center justify-between">
                <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Éléments de raisonnement du modèle
                </h3>
                <span className="font-mono text-xs text-slate-500 dark:text-slate-400">
                  {activeAnalysis.reasoning.length} points clés
                </span>
              </div>

              <ol className="space-y-3">
                {activeAnalysis.reasoning.map((point, idx) => (
                  <li
                    key={idx}
                    className="flex items-start gap-3 p-3.5 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800/80"
                  >
                    <span className="font-mono text-xs font-semibold text-blue-600 dark:text-blue-400 mt-0.5 shrink-0 tabular-nums">
                      0{idx + 1}
                    </span>
                    <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-200">
                      {point}
                    </p>
                  </li>
                ))}
              </ol>
            </section>
          </div>
        </div>
      )}

      {/* Saved AI Decision History */}
      {
        <section className="glass-panel rounded-xl overflow-hidden">
          <div className="p-4 sm:px-5 border-b border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <History className="w-4 h-4 text-slate-400" />
              <h3 className="text-sm font-semibold text-slate-900 dark:text-white">
                Historique des décisions IA ({holding.symbol})
              </h3>
            </div>
            <div className="flex items-center gap-3">
              <input
                ref={historyImportInputRef}
                type="file"
                accept="application/json,.json"
                onChange={handleImportHistory}
                className="hidden"
                aria-label="Importer une sauvegarde de décisions IA"
              />
              <button type="button" onClick={() => historyImportInputRef.current?.click()} className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer">
                <Upload className="w-3.5 h-3.5" /><span>Importer</span>
              </button>
              <button type="button" onClick={handleExportHistory} disabled={history.length === 0} className="inline-flex items-center gap-1 text-xs font-medium text-blue-600 dark:text-blue-400 hover:underline cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed">
                <Download className="w-3.5 h-3.5" /><span>Exporter</span>
              </button>
              <button type="button" onClick={handleClearHistory} disabled={history.length === 0} className="inline-flex items-center gap-1 text-xs font-medium text-rose-600 dark:text-rose-400 hover:underline cursor-pointer disabled:opacity-40 disabled:cursor-not-allowed">
                <Trash2 className="w-3.5 h-3.5" /><span>Effacer</span>
              </button>
            </div>
          </div>

          <div className="divide-y divide-slate-200/70 dark:divide-slate-800/70">
            {history.length === 0 && (
              <p className="p-4 text-xs text-slate-500 dark:text-slate-400">
                Aucune décision sauvegardée pour ce token. Tu peux restaurer un fichier JSON créé depuis Meridian.
              </p>
            )}
            {history.map((item) => {
              const isSelected = activeAnalysis?.id === item.id;
              const style = getDecisionStyle(item.decision);
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => setActiveAnalysis(item)}
                  className={`w-full text-left p-4 sm:px-5 flex flex-col sm:flex-row sm:items-center justify-between gap-3 transition-colors cursor-pointer ${
                    isSelected
                      ? 'bg-blue-50/70 dark:bg-blue-950/20'
                      : 'hover:bg-slate-50/80 dark:hover:bg-slate-800/35'
                  }`}
                >
                  <div className="flex flex-wrap items-center gap-3">
                    <span
                      className={`font-mono text-xs font-bold ${style.accentClass}`}
                    >
                      {item.decision}
                    </span>
                    <span className="text-xs text-slate-500 dark:text-slate-400">
                      {item.scores.horizon}
                    </span>
                    <span className="text-xs font-mono text-slate-600 dark:text-slate-300 tabular-nums">
                      Conf. {item.scores.confidence}% · Risque {item.scores.risk}% · Potentiel {item.scores.potential}%
                    </span>
                  </div>

                  <div className="flex flex-wrap items-center gap-3 text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                    <span>
                      Prix : {formatTokenPrice(item.priceAtAnalysisUsd)} → Cible{' '}
                      {formatTokenPrice(item.priceLevels.targetPriceUsd)}
                    </span>
                    <span className="text-[11px] font-sans">
                      {formatRelativeTime(item.generatedAt)}
                    </span>
                  </div>
                </button>
              );
            })}
          </div>
        </section>
      }
    </div>
  );
}
