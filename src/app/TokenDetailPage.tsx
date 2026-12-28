import { useEffect, useMemo, useState } from 'react';
import {
  Activity,
  ArrowLeft,
  Check,
  Copy,
  ExternalLink,
  ShieldAlert,
  Star,
  TrendingDown,
  TrendingUp,
} from 'lucide-react';
import { AiQuantPanel } from '../components/AiQuantPanel';
import { CommunityPulsePanel } from '../components/CommunityPulsePanel';
import { TokenAlertsAndNotesPanel } from '../components/TokenAlertsAndNotesPanel';
import { TokenIcon } from '../components/TokenIcon';
import { TokenPnlPanel } from '../components/TokenPnlPanel';
import {
  TokenPriceChart,
  type ChartTimeframe,
} from '../components/TokenPriceChart';
import { makeTokenMetadataKey } from '../services/notes/tokenMetadataStorage';
import {
  classifyTokenMetrics,
  fetchGeckoTerminalOhlcv,
  fetchOnChainTokenMetrics,
} from '../services/onchain/marketMetrics';
import { makeCostBasisKey } from '../services/pnl/costBasisStorage';
import { fetchCoinMarketCapQuote, type CoinMarketCapQuote } from '../services/market/coinmarketcap';
import { fetchCoinStatsQuotes, type CoinStatsQuote } from '../services/market/coinstats';
import { fetchCoinGeckoMarketQuote, type CoinGeckoMarketQuote } from '../services/market/coingecko';
import { calculateProviderPriceDifferencePercent, detectMarketPriceAnomaly, resolveCoinStatsQuoteForAsset, resolveComparableCoinStatsQuote } from '../services/market/quoteComparison';
import { buildMarketQuoteSpreadSeries, clearMarketQuoteHistory, findClosestProviderDifference, loadMarketQuoteHistory, recordMarketQuoteHistory, type MarketQuoteHistoryEntry } from '../services/market/quoteHistory';
import {
  computePortfolioPnlSummary,
  computeTokenPnl,
} from '../services/pnl/pnlEngine';
import {
  fetchTokenSocialPulse,
  type TokenSocialPulseResult,
} from '../services/social/socialService';
import type { CreateAlertInput, TokenAlert } from '../types/alerts';
import type { ActiveChainId } from '../types/chain';
import type { ApiConfigStatus, ThemeMode } from '../types/config';
import type { TokenCustomMetadata } from '../types/metadata';
import type { OhlcvCandle, OnChainTokenMetrics } from '../types/onchain';
import type { CostBasisEntry } from '../types/pnl';
import type {
  PortfolioSnapshot,
  PortfolioSummary,
  TokenHolding,
} from '../types/portfolio';
import {
  formatPercent,
  formatTokenAmount,
  formatTokenPrice,
  formatUsd,
} from '../utils/format';
import { analyzeTechnicalIndicators } from '../utils/indicators';
import {
  getChainLabel,
  getExplorerName,
  getExplorerTokenUrl,
  shortenAddress,
} from '../utils/validators';

interface TokenDetailPageProps {
  holding: TokenHolding;
  allHoldings: TokenHolding[];
  portfolio: PortfolioSummary;
  snapshots: PortfolioSnapshot[];
  apiConfig: ApiConfigStatus | null;
  totalPortfolioUsd: number;
  theme: ThemeMode;
  costBasisMap: Record<string, CostBasisEntry>;
  alerts: TokenAlert[];
  metadataMap: Record<string, TokenCustomMetadata>;
  onSaveCostBasis: (
    chain: TokenHolding['chain'],
    tokenAddress: string,
    walletAddress: string,
    avgPriceUsd: number,
    source: 'manual' | 'onchain-import',
    txCount?: number
  ) => void;
  onDeleteCostBasis: (
    chain: TokenHolding['chain'],
    tokenAddress: string,
    walletAddress: string
  ) => void;
  onCreateAlert: (input: CreateAlertInput) => void;
  onToggleAlert: (id: string) => void;
  onRearmAlert: (id: string) => void;
  onDeleteAlert: (id: string) => void;
  onAcknowledgeAlert: (id: string) => void;
  onToggleFavorite: (chain: ActiveChainId, tokenAddress: string) => void;
  onSaveTags: (chain: ActiveChainId, tokenAddress: string, tags: string[]) => void;
  onSaveNote: (chain: ActiveChainId, tokenAddress: string, note: string) => void;
  onEvaluateTokenAlerts: (
    chain: ActiveChainId,
    tokenAddress: string,
    metrics: OnChainTokenMetrics | null,
    rsi14: number | null
  ) => void;
  onBack: () => void;
  onGoToConfig: () => void;
}

const TIMEFRAME_CONFIG: Record<
  ChartTimeframe,
  { timeframe: 'minute' | 'hour' | 'day'; aggregate: number; limit: number }
> = {
  '15m': { timeframe: 'minute', aggregate: 15, limit: 220 },
  '1H': { timeframe: 'hour', aggregate: 1, limit: 220 },
  '4H': { timeframe: 'hour', aggregate: 4, limit: 220 },
  '1D': { timeframe: 'day', aggregate: 1, limit: 220 },
};

const OHLCV_AUTO_REFRESH_INTERVAL_MS = 5 * 60_000;

export function TokenDetailPage({
  holding,
  allHoldings,
  portfolio,
  snapshots,
  apiConfig,
  totalPortfolioUsd,
  theme,
  costBasisMap,
  alerts,
  metadataMap,
  onSaveCostBasis,
  onDeleteCostBasis,
  onCreateAlert,
  onToggleAlert,
  onRearmAlert,
  onDeleteAlert,
  onAcknowledgeAlert,
  onToggleFavorite,
  onSaveTags,
  onSaveNote,
  onEvaluateTokenAlerts,
  onBack,
  onGoToConfig,
}: TokenDetailPageProps) {
  const [activeTab, setActiveTab] = useState<'overview' | 'ta' | 'social' | 'ai' | 'manage'>('overview');
  const [timeframe, setTimeframe] = useState<ChartTimeframe>('1H');
  const [showEma, setShowEma] = useState(true);
  const [showBollinger, setShowBollinger] = useState(false);
  const [showLevels, setShowLevels] = useState(true);

  const [metrics, setMetrics] = useState<OnChainTokenMetrics | null>(null);
  const [metricsLoading, setMetricsLoading] = useState(true);
  const [candles, setCandles] = useState<OhlcvCandle[]>([]);
  const [candlesLoading, setCandlesLoading] = useState(false);
  const [socialPulse, setSocialPulse] = useState<TokenSocialPulseResult | null>(null);
  const [socialLoading, setSocialLoading] = useState(false);
  const [socialError, setSocialError] = useState<string | null>(null);
  const [copiedAddr, setCopiedAddr] = useState(false);
  const [cmcQuote, setCmcQuote] = useState<CoinMarketCapQuote | null>(null);
  const [cmcLoading, setCmcLoading] = useState(false);
  const [cmcError, setCmcError] = useState<string | null>(null);
  const [coinStatsQuotes, setCoinStatsQuotes] = useState<CoinStatsQuote[]>([]);
  const [coinStatsLoading, setCoinStatsLoading] = useState(false);
  const [coinStatsError, setCoinStatsError] = useState<string | null>(null);
  const [coinStatsNotMapped, setCoinStatsNotMapped] = useState(false);
  const [coinGeckoQuote, setCoinGeckoQuote] = useState<CoinGeckoMarketQuote | null>(null);
  const [coinGeckoLoading, setCoinGeckoLoading] = useState(false);
  const [coinGeckoError, setCoinGeckoError] = useState<string | null>(null);
  const [marketQuoteHistory, setMarketQuoteHistory] = useState<MarketQuoteHistoryEntry[]>([]);
  const [marketHistoryError, setMarketHistoryError] = useState<string | null>(null);
  const marketHistoryAssetKey = `${holding.chain}:${holding.isNative ? 'native' : holding.address.trim().toLowerCase()}`;

  useEffect(() => {
    try {
      setMarketQuoteHistory(loadMarketQuoteHistory(marketHistoryAssetKey));
      setMarketHistoryError(null);
    } catch (error) {
      setMarketQuoteHistory([]);
      setMarketHistoryError(error instanceof Error ? error.message : 'Historique local indisponible.');
    }
  }, [marketHistoryAssetKey]);

  const saveMarketQuoteObservation = (entry: MarketQuoteHistoryEntry) => {
    try {
      setMarketQuoteHistory(recordMarketQuoteHistory(entry));
      setMarketHistoryError(null);
    } catch (error) {
      setMarketHistoryError(error instanceof Error ? error.message : 'Historique local indisponible.');
    }
  };

  // Fetch DexScreener + GeckoTerminal combined metrics
  useEffect(() => {
    let active = true;
    setMetricsLoading(true);
    fetchOnChainTokenMetrics(holding.chain, holding.address)
      .then((res) => {
        if (active) setMetrics(res);
      })
      .catch(() => {
        if (active) setMetrics(null);
      })
      .finally(() => {
        if (active) setMetricsLoading(false);
      });
    return () => {
      active = false;
    };
  }, [holding.chain, holding.address]);

  // Refresh OHLCV every five minutes while this token page is open.
  // Refreshes are paused in background tabs to reduce provider load.
  useEffect(() => {
    const poolAddr = metrics?.chartPoolAddress ?? metrics?.poolAddress;
    if (!poolAddr) {
      setCandles([]);
      setCandlesLoading(false);
      return;
    }

    let active = true;
    let inFlight = false;
    let hasLoaded = false;
    const cfg = TIMEFRAME_CONFIG[timeframe];

    const loadCandles = () => {
      if (!active || inFlight || document.visibilityState === 'hidden') return;
      inFlight = true;
      if (!hasLoaded) setCandlesLoading(true);

      fetchGeckoTerminalOhlcv({
        chain: holding.chain,
        poolAddress: poolAddr,
        tokenAddress: holding.address,
        timeframe: cfg.timeframe,
        aggregate: cfg.aggregate,
        limit: cfg.limit,
      })
        .then((list) => {
          if (active && (list.length > 0 || !hasLoaded)) setCandles(list);
        })
        .catch(() => {
          // Keep the last successful candle window during temporary provider failures.
          if (active && !hasLoaded) setCandles([]);
        })
        .finally(() => {
          inFlight = false;
          hasLoaded = true;
          if (active) setCandlesLoading(false);
        });
    };

    loadCandles();
    const intervalId = window.setInterval(
      loadCandles,
      OHLCV_AUTO_REFRESH_INTERVAL_MS
    );
    const handleVisibilityChange = () => {
      if (document.visibilityState === 'visible') loadCandles();
    };
    document.addEventListener('visibilitychange', handleVisibilityChange);

    return () => {
      active = false;
      window.clearInterval(intervalId);
      document.removeEventListener('visibilitychange', handleVisibilityChange);
    };
  }, [holding.chain, holding.address, metrics?.chartPoolAddress, metrics?.poolAddress, timeframe]);

  const loadSocialData = (force = false) => {
    setSocialLoading(true);
    setSocialError(null);
    fetchTokenSocialPulse({
      chain: holding.chain,
      address: holding.address,
      symbol: holding.symbol,
      name: holding.name,
      isNative: holding.isNative,
      force,
    })
      .then((res) => setSocialPulse(res))
      .catch((err: any) => setSocialError(err?.message || 'Erreur sociale.'))
      .finally(() => setSocialLoading(false));
  };

  useEffect(() => {
    let active = true;
    setSocialLoading(true);
    setSocialError(null);
    fetchTokenSocialPulse({
      chain: holding.chain,
      address: holding.address,
      symbol: holding.symbol,
      name: holding.name,
      isNative: holding.isNative,
    })
      .then((res) => {
        if (active) setSocialPulse(res);
      })
      .catch((err: any) => {
        if (active) setSocialError(err?.message || 'Erreur sociale.');
      })
      .finally(() => {
        if (active) setSocialLoading(false);
      });
    return () => {
      active = false;
    };
  }, [holding.chain, holding.address, holding.symbol, holding.name, holding.isNative]);

  const technicalAnalysis = useMemo(() => {
    if (candles.length === 0) return null;
    return analyzeTechnicalIndicators(candles);
  }, [candles]);

  useEffect(() => {
    onEvaluateTokenAlerts(
      holding.chain,
      holding.address,
      metrics,
      technicalAnalysis?.latestRsi14 ?? null
    );
  }, [
    holding.chain,
    holding.address,
    metrics,
    technicalAnalysis?.latestRsi14,
    onEvaluateTokenAlerts,
  ]);

  const classification = useMemo(
    () => classifyTokenMetrics(holding, metrics),
    [holding, metrics]
  );

  const pnl = useMemo(
    () => computeTokenPnl(holding, costBasisMap),
    [holding, costBasisMap]
  );

  const portfolioPnl = useMemo(
    () => computePortfolioPnlSummary(portfolio, snapshots, costBasisMap),
    [portfolio, snapshots, costBasisMap]
  );

  const costBasisEntry =
    costBasisMap[makeCostBasisKey(holding.chain, holding.address, holding.walletAddress)] ??
    costBasisMap[makeCostBasisKey(holding.chain, holding.address)];
  const metaKey = makeTokenMetadataKey(holding.chain, holding.address);
  const isFavorite = metadataMap[metaKey]?.isFavorite ?? false;
  const portfolioWeight =
    totalPortfolioUsd > 0 ? (holding.valueUsd / totalPortfolioUsd) * 100 : 0;

  const portfolioPrice = typeof holding.priceUsd === 'number' && Number.isFinite(holding.priceUsd) && holding.priceUsd > 0
    ? holding.priceUsd : null;
  const dexPrice = typeof metrics?.priceUsd === 'number' && Number.isFinite(metrics.priceUsd) && metrics.priceUsd > 0
    ? metrics.priceUsd : null;
  // The portfolio price is the source of truth when available (CoinStats first); DEX is a fallback.
  const livePrice = portfolioPrice ?? dexPrice;
  const livePriceSource = portfolioPrice !== null
    ? holding.priceSource === 'coinstats' ? 'CoinStats' : holding.priceSource === 'fallback' ? 'Source de secours du portefeuille' : 'Portefeuille'
    : dexPrice !== null ? 'DexScreener · secours' : 'Cours indisponible';
  const change24h = holding.priceChange24h ?? metrics?.priceChange24h ?? null;
  const isUp24h = (change24h ?? 0) >= 0;

  const handleLoadCoinStatsQuote = async () => {
    setCoinStatsLoading(true);
    setCoinStatsError(null);
    setCoinStatsNotMapped(false);
    try {
      const quotes = await fetchCoinStatsQuotes(holding.symbol, holding.chain, holding.isNative ? undefined : holding.address);
      const matchingQuote = resolveCoinStatsQuoteForAsset(quotes, {
        symbol: holding.symbol, name: holding.name, address: holding.address, isNative: holding.isNative,
      });
      setCoinStatsQuotes(matchingQuote ? [matchingQuote] : []);
      if (matchingQuote) {
        saveMarketQuoteObservation({
          assetKey: marketHistoryAssetKey,
          provider: 'CoinStats',
          priceUsd: matchingQuote.priceUsd,
          fetchedAt: Date.now(),
          marketUpdatedAt: null,
        });
      }
      if (!matchingQuote) {
        setCoinStatsNotMapped(true);
        setCoinStatsError(`CoinStats ne référence pas de contrat correspondant à ${holding.symbol} sur ${getChainLabel(holding.chain)}. Ce n’est pas une panne du prix on-chain : Meridian conserve le cours déjà validé par le portefeuille ou la source on-chain comme référence et désactive uniquement la comparaison CoinStats.`);
      }
    } catch (error: any) {
      setCoinStatsError(error?.message || 'Erreur CoinStats.');
      setCoinStatsNotMapped(false);
      setCoinStatsQuotes([]);
    } finally {
      setCoinStatsLoading(false);
    }
  };

  const handleLoadCoinMarketCapQuote = async () => {
    setCmcLoading(true);
    setCmcError(null);
    try {
      const quote = await fetchCoinMarketCapQuote(holding.symbol, holding.name, holding.isNative ? undefined : holding.address);
      setCmcQuote(quote);
      saveMarketQuoteObservation({
        assetKey: marketHistoryAssetKey,
        provider: 'CoinMarketCap',
        priceUsd: quote.priceUsd,
        fetchedAt: Date.now(),
        marketUpdatedAt: quote.lastUpdated,
      });
    } catch (error: any) {
      setCmcError(error?.message || 'Erreur CoinMarketCap.');
      setCmcQuote(null);
    } finally {
      setCmcLoading(false);
    }
  };

  const handleLoadCoinGeckoQuote = async () => {
    setCoinGeckoLoading(true);
    setCoinGeckoError(null);
    try {
      const quote = await fetchCoinGeckoMarketQuote({
        chain: holding.chain,
        symbol: holding.symbol,
        name: holding.name,
        contractAddress: holding.isNative ? undefined : holding.address,
        isNative: holding.isNative,
      });
      setCoinGeckoQuote(quote);
      saveMarketQuoteObservation({
        assetKey: marketHistoryAssetKey,
        provider: 'CoinGecko',
        priceUsd: quote.priceUsd,
        fetchedAt: Date.now(),
        marketUpdatedAt: quote.lastUpdated,
      });
    } catch (error: any) {
      setCoinGeckoError(error?.message || 'Erreur CoinGecko.');
      setCoinGeckoQuote(null);
    } finally {
      setCoinGeckoLoading(false);
    }
  };

  const handleCopyAddress = async () => {
    try {
      await navigator.clipboard.writeText(holding.address);
      setCopiedAddr(true);
      setTimeout(() => setCopiedAddr(false), 1500);
    } catch {
      // ignore
    }
  };

  const assetIdentity = {
    symbol: holding.symbol,
    name: holding.name,
    address: holding.address,
    isNative: holding.isNative,
  };
  const comparableCoinStatsQuote = resolveComparableCoinStatsQuote(cmcQuote, coinStatsQuotes, assetIdentity);
  const coinStatsQuoteForAnomaly = resolveCoinStatsQuoteForAsset(coinStatsQuotes, assetIdentity);
  const providerPriceDifferencePercent = calculateProviderPriceDifferencePercent(
    cmcQuote?.priceUsd,
    comparableCoinStatsQuote?.priceUsd,
  );

  const marketQuoteSpreadSeries = useMemo(
    () => buildMarketQuoteSpreadSeries(marketQuoteHistory),
    [marketQuoteHistory],
  );
  const marketQuoteSpreadChart = useMemo(() => {
    if (marketQuoteSpreadSeries.length === 0) return null;
    const pairCounts = new Map<string, number>();
    for (const point of marketQuoteSpreadSeries) {
      const pair = `${point.provider} / ${point.comparedWith}`;
      pairCounts.set(pair, (pairCounts.get(pair) ?? 0) + 1);
    }
    const selectedPair = [...pairCounts.entries()].sort((a, b) => b[1] - a[1])[0]?.[0];
    if (!selectedPair) return null;
    const points = marketQuoteSpreadSeries.filter(
      (point) => `${point.provider} / ${point.comparedWith}` === selectedPair,
    );
    const width = 640;
    const height = 190;
    const padding = 34;
    const minTime = points[0].fetchedAt;
    const maxTime = points[points.length - 1].fetchedAt;
    let minValue = Math.min(0, ...points.map((point) => point.differencePercent));
    let maxValue = Math.max(0, ...points.map((point) => point.differencePercent));
    if (maxValue - minValue < 0.01) {
      minValue -= 1;
      maxValue += 1;
    }
    const x = (time: number) => padding + ((time - minTime) / Math.max(1, maxTime - minTime)) * (width - padding * 2);
    const y = (value: number) => height - padding - ((value - minValue) / (maxValue - minValue)) * (height - padding * 2);
    const plotted = points.map((point) => ({ ...point, x: x(point.fetchedAt), y: y(point.differencePercent) }));
    return {
      pair: selectedPair,
      points: plotted,
      path: plotted.map((point, index) => `${index === 0 ? 'M' : 'L'} ${point.x.toFixed(1)} ${point.y.toFixed(1)}`).join(' '),
      zeroY: y(0),
      minValue,
      maxValue,
      firstTime: minTime,
      lastTime: maxTime,
      width,
      height,
    };
  }, [marketQuoteSpreadSeries]);

  const marketPriceAnomaly = detectMarketPriceAnomaly([
    ...(cmcQuote ? [{ provider: 'CoinMarketCap' as const, priceUsd: cmcQuote.priceUsd, updatedAt: cmcQuote.lastUpdated }] : []),
    ...(coinStatsQuoteForAnomaly ? [{ provider: 'CoinStats' as const, priceUsd: coinStatsQuoteForAnomaly.priceUsd }] : []),
    ...(coinGeckoQuote ? [{ provider: 'CoinGecko' as const, priceUsd: coinGeckoQuote.priceUsd, updatedAt: coinGeckoQuote.lastUpdated }] : []),
  ]);

  return (
    <div className="space-y-6">
      {/* Top Navigation & Token Identity Header */}
      <div className="flex flex-col lg:flex-row lg:items-center justify-between gap-4">
        <div className="space-y-2">
          <button
            type="button"
            onClick={onBack}
            className="inline-flex items-center gap-1.5 text-xs font-medium text-slate-500 hover:text-slate-900 dark:text-slate-400 dark:hover:text-white transition-colors cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span>Retour au portefeuille</span>
          </button>

          <div className="flex flex-wrap items-center gap-3">
            <TokenIcon
              logoUrl={holding.logoUrl}
              symbol={holding.symbol}
              chain={holding.chain}
            />
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-xl font-bold text-slate-900 dark:text-white">
                  {holding.name}
                </h1>
                <span className="font-mono text-sm text-slate-500 dark:text-slate-400">
                  {holding.symbol}
                </span>
                <button
                  type="button"
                  onClick={() => onToggleFavorite(holding.chain, holding.address)}
                  aria-label={isFavorite ? 'Retirer des favoris' : 'Ajouter aux favoris'}
                  title={isFavorite ? 'Retirer des favoris' : 'Ajouter aux favoris'}
                  className={`p-1 rounded-md transition-colors cursor-pointer ${
                    isFavorite
                      ? 'text-amber-500'
                      : 'text-slate-300 dark:text-slate-600 hover:text-amber-400'
                  }`}
                >
                  <Star className={`w-4 h-4 ${isFavorite ? 'fill-current' : ''}`} />
                </button>
              </div>

              <div className="flex flex-wrap items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                <span>{getChainLabel(holding.chain)}</span>
                <span aria-hidden="true">·</span>
                <button
                  type="button"
                  onClick={handleCopyAddress}
                  className="inline-flex items-center gap-1 font-mono hover:text-slate-900 dark:hover:text-white cursor-pointer"
                >
                  <span>{shortenAddress(holding.address, 6, 6)}</span>
                  {copiedAddr ? (
                    <Check className="w-3 h-3 text-emerald-500" />
                  ) : (
                    <Copy className="w-3 h-3" />
                  )}
                </button>
                <span aria-hidden="true">·</span>
                <span>{classification.sector}</span>
              </div>
            </div>
          </div>
        </div>

        {/* Live Price + Position + Direct Links */}
        <div className="flex flex-wrap items-center gap-4 sm:gap-6">
          <div>
            <span className="text-[11px] text-slate-500 dark:text-slate-400">Prix actuel</span>
            <div className="flex items-baseline gap-2">
              <span className="font-mono text-xl font-semibold text-slate-900 dark:text-white tabular-nums">
                {formatTokenPrice(livePrice)}
              </span>
              {change24h !== null && (
                <span
                  className={`inline-flex items-center gap-0.5 font-mono text-xs tabular-nums ${
                    isUp24h
                      ? 'text-emerald-600 dark:text-emerald-400'
                      : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {isUp24h ? (
                    <TrendingUp className="w-3 h-3" />
                  ) : (
                    <TrendingDown className="w-3 h-3" />
                  )}
                  <span>{formatPercent(change24h)}</span>
                </span>
              )}
            </div>
            <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">Source du cours : {livePriceSource}. Les cours CMC/CoinGecko sont des comparaisons, pas la référence de calcul.</p>
          </div>

          <div className="pl-4 border-l border-slate-200 dark:border-slate-800">
            <span className="text-[11px] text-slate-500 dark:text-slate-400">
              Position ({portfolioWeight.toFixed(1)}%)
            </span>
            <div className="font-mono text-base font-semibold text-slate-900 dark:text-white tabular-nums">
              {formatUsd(holding.valueUsd)}
            </div>
            <div className="font-mono text-[11px] text-slate-500 dark:text-slate-400 tabular-nums">
              {formatTokenAmount(holding.balance)} {holding.symbol}
            </div>
          </div>

          <div className="flex items-center gap-2">
            {(metrics?.dexScreenerUrl || holding.pairUrl) && (
              <a
                href={metrics?.dexScreenerUrl || holding.pairUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                <span>DexScreener</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
            {metrics?.geckoTerminalUrl && (
              <a
                href={metrics.geckoTerminalUrl}
                target="_blank"
                rel="noreferrer"
                className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
              >
                <span>GeckoTerminal</span>
                <ExternalLink className="w-3 h-3" />
              </a>
            )}
            <a
              href={getExplorerTokenUrl(holding.chain, holding.address)}
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg text-xs font-medium border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 transition-colors whitespace-nowrap"
            >
              <span>{getExplorerName(holding.chain)}</span>
              <ExternalLink className="w-3 h-3" />
            </a>
          </div>
        </div>
      </div>

      {apiConfig?.coinmarketcapConfigured && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Vérification du prix · CoinMarketCap</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Cours global recherché par symbole, indépendant du pool on-chain. Les tickers ne sont pas uniques : vérifiez le nom de l’actif retourné.
              </p>
            </div>
            <button
              type="button"
              onClick={handleLoadCoinMarketCapQuote}
              disabled={cmcLoading}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 disabled:cursor-wait"
            >
              {cmcLoading ? 'Chargement…' : cmcQuote ? 'Actualiser le cours CMC' : 'Comparer avec CMC'}
            </button>
          </div>
          {cmcError && <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">{cmcError}</p>}
          {cmcQuote && (
            <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{cmcQuote.name || cmcQuote.symbol} · USD</div>
                <div className="font-mono text-lg font-semibold text-slate-900 dark:text-white">{formatTokenPrice(cmcQuote.priceUsd)}</div>
              </div>
              {cmcQuote.percentChange24h !== null && (
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Variation 24 h · CMC</div>
                  <div className={`font-mono text-sm font-medium ${cmcQuote.percentChange24h >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                    {formatPercent(cmcQuote.percentChange24h)}
                  </div>
                </div>
              )}
              {livePrice !== null && livePrice > 0 && (
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Écart avec le prix affiché</div>
                  <div className="font-mono text-sm text-slate-700 dark:text-slate-200">
                    {formatPercent(((cmcQuote.priceUsd - livePrice) / livePrice) * 100)}
                  </div>
                </div>
              )}
              <div className="text-[10px] text-slate-400">
                {cmcQuote.lastUpdated ? `Mis à jour : ${new Date(cmcQuote.lastUpdated).toLocaleString()}` : 'Date de mise à jour indisponible'}
              </div>
            </div>
          )}
        </section>
      )}

      {apiConfig?.coinstatsConfigured && (
        <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Cours de marché · CoinStats</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Recherche ponctuelle par symbole et, pour les tokens, par adresse de contrat afin d'éviter les homonymes.
              </p>
            </div>
            <button
              type="button"
              onClick={handleLoadCoinStatsQuote}
              disabled={coinStatsLoading}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 disabled:cursor-wait"
            >
              {coinStatsLoading ? 'Chargement…' : coinStatsQuotes.length ? 'Actualiser CoinStats' : 'Comparer avec CoinStats'}
            </button>
          </div>
          {coinStatsError && <p role={coinStatsNotMapped ? 'status' : 'alert'} className={coinStatsNotMapped ? 'text-xs text-slate-600 dark:text-slate-300' : 'text-xs text-amber-700 dark:text-amber-300'}>{coinStatsError}</p>}
          {coinStatsQuotes.length > 0 && (
            <div className="space-y-2">
              {coinStatsQuotes.map((quote) => (
                <div key={quote.id || quote.name || quote.symbol} className="flex flex-wrap items-center justify-between gap-3 rounded-lg bg-slate-50 dark:bg-slate-800/60 px-3 py-2">
                  <div>
                    <div className="text-xs font-medium text-slate-900 dark:text-white">{quote.name || quote.symbol}</div>
                    <div className="text-[10px] text-slate-500 dark:text-slate-400">
                      {quote.symbol}{quote.rank !== null ? ` · Rang #${quote.rank}` : ''}{quote.id ? ` · ${quote.id}` : ''}
                    </div>
                  </div>
                  <div className="text-right">
                    <div className="font-mono text-sm font-semibold text-slate-900 dark:text-white">{formatTokenPrice(quote.priceUsd)}</div>
                    {quote.percentChange24h !== null && (
                      <div className={`font-mono text-[11px] ${quote.percentChange24h >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                        {formatPercent(quote.percentChange24h)}
                      </div>
                    )}
                  </div>
                </div>
              ))}
            </div>
          )}
          {providerPriceDifferencePercent !== null && cmcQuote && comparableCoinStatsQuote && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-700 p-3 space-y-2">
              <div className="text-xs font-semibold text-slate-900 dark:text-white">Comparaison CoinStats / CoinMarketCap</div>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">CoinStats</div>
                  <div className="font-mono text-sm font-semibold text-slate-900 dark:text-white">{formatTokenPrice(comparableCoinStatsQuote.priceUsd)}</div>
                </div>
                <div>
                  <div className="text-[10px] text-slate-500 dark:text-slate-400">CoinMarketCap</div>
                  <div className="font-mono text-sm font-semibold text-slate-900 dark:text-white">{formatTokenPrice(cmcQuote.priceUsd)}</div>
                </div>
              </div>
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <span className="text-slate-500 dark:text-slate-400">Écart CMC par rapport à CoinStats</span>
                <span className={`font-mono font-semibold ${Math.abs(providerPriceDifferencePercent) < 0.1 ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>
                  {formatPercent(providerPriceDifferencePercent)}
                </span>
              </div>
              <p className="text-[10px] text-slate-400">Comparaison indicative : les fournisseurs peuvent actualiser leurs prix à des instants différents. Les actifs sont rapprochés par symbole et nom ; aucune comparaison n'est affichée si l'identité reste ambiguë.</p>
            </div>
          )}
          <p className="text-[10px] text-slate-400">Chaque recherche déclenche un appel API CoinStats (2 crédits selon sa documentation).</p>
        </section>
      )}

      <section className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900/60 p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-3">
            <div>
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Cours de marché · CoinGecko</h2>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Cours global CoinGecko, identifié par adresse de contrat pour les tokens compatibles. Requête manuelle.
              </p>
            </div>
            <button
              type="button"
              onClick={handleLoadCoinGeckoQuote}
              disabled={coinGeckoLoading}
              className="inline-flex items-center gap-2 rounded-lg border border-slate-200 dark:border-slate-700 px-3 py-2 text-xs font-medium text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 disabled:opacity-50 disabled:cursor-wait"
            >
              {coinGeckoLoading ? 'Chargement…' : coinGeckoQuote ? 'Actualiser CoinGecko' : 'Comparer avec CoinGecko'}
            </button>
          </div>
          {coinGeckoError && <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">{coinGeckoError}</p>}
          {coinGeckoQuote && (
            <div className="flex flex-wrap items-end gap-x-6 gap-y-2">
              <div>
                <div className="text-[11px] text-slate-500 dark:text-slate-400">{coinGeckoQuote.name || coinGeckoQuote.symbol} · USD</div>
                <div className="font-mono text-lg font-semibold text-slate-900 dark:text-white">{formatTokenPrice(coinGeckoQuote.priceUsd)}</div>
              </div>
              {coinGeckoQuote.percentChange24h !== null && (
                <div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">Variation 24 h · CoinGecko</div>
                  <div className={`font-mono text-sm font-medium ${coinGeckoQuote.percentChange24h >= 0 ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
                    {formatPercent(coinGeckoQuote.percentChange24h)}
                  </div>
                </div>
              )}
              <div className="text-[10px] text-slate-400">
                {coinGeckoQuote.lastUpdated ? `Mis à jour : ${new Date(coinGeckoQuote.lastUpdated).toLocaleString()}` : 'Date de mise à jour indisponible'}
              </div>
            </div>
          )}
          <div className="rounded-lg border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-800/40 p-3 space-y-1">
            <div className="text-xs font-semibold text-slate-900 dark:text-white">
              {marketPriceAnomaly.status === 'agreement'
                ? 'Les cours horodatés sont cohérents'
                : marketPriceAnomaly.status === 'divergence'
                  ? 'Les cours horodatés divergent'
                  : 'Pas assez de données fiables pour conclure'}
            </div>
            {marketPriceAnomaly.status === 'agreement' && (
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Écart maximal de {formatPercent(marketPriceAnomaly.spreadPercent)} entre les sources dont l'horodatage est connu.
              </p>
            )}
            {marketPriceAnomaly.status === 'divergence' && (
              <p className="text-xs text-slate-600 dark:text-slate-300">
                Écart de {formatPercent(marketPriceAnomaly.spreadPercent)}. Avec les données actuelles, impossible de désigner une source fautive.
              </p>
            )}
            {marketPriceAnomaly.staleProviders.length > 0 && (
              <p className="text-[10px] text-amber-700 dark:text-amber-300">
                Données écartées car trop anciennes : {marketPriceAnomaly.staleProviders.join(', ')}.
              </p>
            )}
            {marketPriceAnomaly.unknownFreshnessProviders.length > 0 && (
              <p className="text-[10px] text-slate-500 dark:text-slate-400">
                Horodatage de marché absent ou incohérent : {marketPriceAnomaly.unknownFreshnessProviders.join(', ')}. Ces sources ne servent pas à conclure.
              </p>
            )}
            {marketPriceAnomaly.duplicateProviders.length > 0 && (
              <p className="text-[10px] text-amber-700 dark:text-amber-300">
                Sources dupliquées ignorées : {marketPriceAnomaly.duplicateProviders.join(', ')}.
              </p>
            )}
            <p className="text-[10px] text-slate-400">
              Seules les sources avec un horodatage valide et récent participent au contrôle de cohérence. Ce contrôle ne prouve jamais qu'un prix est exact.
            </p>
          </div>

          <div className="rounded-lg border border-slate-200 dark:border-slate-700 p-3 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <div className="text-xs font-semibold text-slate-900 dark:text-white">Historique local des vérifications</div>
                <p className="text-[10px] text-slate-500 dark:text-slate-400">
                  {marketQuoteHistory.length} observation(s) conservée(s) sur cet appareil, maximum 120 par actif.
                </p>
                {marketHistoryError && <p role="alert" className="mt-1 text-[10px] text-rose-600 dark:text-rose-400">{marketHistoryError}</p>}
              </div>
              <button
                type="button"
                onClick={() => {
                  try {
                    clearMarketQuoteHistory(marketHistoryAssetKey);
                    setMarketQuoteHistory([]);
                    setMarketHistoryError(null);
                  } catch (error) {
                    setMarketHistoryError(error instanceof Error ? error.message : 'Impossible d’effacer l’historique local.');
                  }
                }}
                disabled={marketQuoteHistory.length === 0}
                className="text-[10px] text-slate-500 hover:text-rose-600 disabled:opacity-40"
              >
                Effacer l'historique
              </button>
            </div>
            {marketQuoteHistory.length === 0 ? (
              <p className="text-xs text-slate-500 dark:text-slate-400">Aucune observation enregistrée. Lancez une comparaison manuelle pour commencer.</p>
            ) : (
              <>
                {marketQuoteSpreadChart ? (
                  <div className="rounded-md bg-slate-50 dark:bg-slate-900/50 p-2 space-y-1">
                    <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400">
                      <span>Évolution de l'écart · {marketQuoteSpreadChart.pair}</span>
                      <span>{marketQuoteSpreadChart.points.length} point(s)</span>
                    </div>
                    <svg viewBox={`0 0 ${marketQuoteSpreadChart.width} ${marketQuoteSpreadChart.height}`} role="img" aria-label={`Historique de l'écart de prix entre ${marketQuoteSpreadChart.pair}`} className="w-full h-auto">
                      {[0, 0.5, 1].map((ratio) => {
                        const y = 34 + ratio * 122;
                        return <line key={ratio} x1="34" x2="606" y1={y} y2={y} stroke="currentColor" opacity="0.12" strokeDasharray="3 4" />;
                      })}
                      <line x1="34" x2="606" y1={marketQuoteSpreadChart.zeroY} y2={marketQuoteSpreadChart.zeroY} stroke="currentColor" opacity="0.35" strokeDasharray="4 3" />
                      <path d={marketQuoteSpreadChart.path} fill="none" stroke="#0d9488" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round" />
                      {marketQuoteSpreadChart.points.map((point, index) => (
                        <circle key={`${point.fetchedAt}:${index}`} cx={point.x} cy={point.y} r="3.5" fill="#0d9488">
                          <title>{new Date(point.fetchedAt).toLocaleString()} · {formatPercent(point.differencePercent)}</title>
                        </circle>
                      ))}
                      <text x="34" y="18" fontSize="10" fill="currentColor" opacity="0.65">{formatPercent(marketQuoteSpreadChart.maxValue)}</text>
                      <text x="34" y="174" fontSize="10" fill="currentColor" opacity="0.65">{formatPercent(marketQuoteSpreadChart.minValue)}</text>
                    </svg>
                    <div className="flex justify-between text-[10px] text-slate-400">
                      <span>{new Date(marketQuoteSpreadChart.firstTime).toLocaleString()}</span>
                      <span>{new Date(marketQuoteSpreadChart.lastTime).toLocaleString()}</span>
                    </div>
                    <p className="text-[10px] text-slate-400">Écart signé entre les deux fournisseurs. Seules les mesures prises à moins de cinq minutes d'intervalle sont reliées.</p>
                  </div>
                ) : (
                  <p className="text-xs text-slate-500 dark:text-slate-400">Pas encore assez de vérifications rapprochées pour tracer une courbe. Comparez au moins deux fournisseurs dans une fenêtre de cinq minutes.</p>
                )}
                <div className="space-y-2">
                {marketQuoteHistory.slice(-8).reverse().map((entry) => (
                  <div key={`${entry.provider}:${entry.fetchedAt}`} className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <div>
                      <div className="font-medium text-slate-800 dark:text-slate-200">{entry.provider}</div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400">
                        Consulté le {new Date(entry.fetchedAt).toLocaleString()}
                        {entry.marketUpdatedAt ? ` · marché : ${new Date(entry.marketUpdatedAt).toLocaleString()}` : ' · horodatage fournisseur indisponible'}
                      </div>
                      {findClosestProviderDifference(entry, marketQuoteHistory) && (
                        <div className="text-[10px] text-slate-500 dark:text-slate-400">
                          Écart vs {findClosestProviderDifference(entry, marketQuoteHistory)!.provider} :
                          {' '}{formatPercent(findClosestProviderDifference(entry, marketQuoteHistory)!.differencePercent)}
                        </div>
                      )}
                    </div>
                    <div className="font-mono font-semibold text-slate-900 dark:text-white">{formatTokenPrice(entry.priceUsd)}</div>
                  </div>
                ))}
                </div>
              </>
            )}
            <p className="text-[10px] text-slate-400">Historique enregistré uniquement dans le stockage local du navigateur. Il ne contient aucune clé API et n'est pas synchronisé entre appareils.</p>
          </div>

          {coinGeckoQuote && (cmcQuote || comparableCoinStatsQuote) && (
            <div className="rounded-lg border border-slate-200 dark:border-slate-700 p-3 space-y-2">
              <div className="text-xs font-semibold text-slate-900 dark:text-white">Comparaison des fournisseurs</div>
              {cmcQuote && (
                <div className="flex items-center justify-between gap-3 text-xs">
                  <span className="text-slate-500 dark:text-slate-400">CoinGecko / CoinMarketCap</span>
                  <span className="font-mono text-slate-900 dark:text-white">
                    {calculateProviderPriceDifferencePercent(coinGeckoQuote.priceUsd, cmcQuote.priceUsd) !== null
                      ? formatPercent(calculateProviderPriceDifferencePercent(coinGeckoQuote.priceUsd, cmcQuote.priceUsd)!)
                      : 'Indisponible'}
                  </span>
                </div>
              )}
              {comparableCoinStatsQuote && (
                <div className="flex items-center justify-between gap-3 text-xs">
                  <span className="text-slate-500 dark:text-slate-400">CoinGecko / CoinStats</span>
                  <span className="font-mono text-slate-900 dark:text-white">
                    {calculateProviderPriceDifferencePercent(coinGeckoQuote.priceUsd, comparableCoinStatsQuote.priceUsd) !== null
                      ? formatPercent(calculateProviderPriceDifferencePercent(coinGeckoQuote.priceUsd, comparableCoinStatsQuote.priceUsd)!)
                      : 'Indisponible'}
                  </span>
                </div>
              )}
              <p className="text-[10px] text-slate-400">Écarts indicatifs calculés sur les cours retournés. Les heures de mise à jour et les marchés agrégés peuvent différer. La comparaison CoinStats exige une correspondance exacte du token.</p>
            </div>
          )}
      </section>

      {/* Mode Switch Tabs */}
      <div className="inline-flex flex-wrap items-center p-1 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
        <button
          type="button"
          onClick={() => setActiveTab('overview')}
          className={`px-4 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'overview'
              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          Aperçu, PnL &amp; Marché
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('ta')}
          className={`px-4 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'ta'
              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          Analyse Technique
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('social')}
          className={`px-4 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'social'
              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          Pouls Communautaire
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('ai')}
          className={`px-4 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'ai'
              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          Analyse IA Quantitative
        </button>
        <button
          type="button"
          onClick={() => setActiveTab('manage')}
          className={`px-4 py-1.5 rounded-md text-xs font-medium transition-colors cursor-pointer whitespace-nowrap ${
            activeTab === 'manage'
              ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
              : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
          }`}
        >
          Alertes, Notes &amp; Export
        </button>
      </div>

      {/* Interactive Chart Card (visible on Overview & TA tabs) */}
      {activeTab !== 'social' && activeTab !== 'ai' && activeTab !== 'manage' && (
      <section className="glass-panel rounded-xl p-5 space-y-4">
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3">
          <div className="flex flex-wrap items-center gap-2">
            <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
              {(['15m', '1H', '4H', '1D'] as ChartTimeframe[]).map((tf) => (
                <button
                  key={tf}
                  type="button"
                  onClick={() => setTimeframe(tf)}
                  className={`px-2.5 py-1 rounded-md text-xs font-mono font-medium transition-colors cursor-pointer ${
                    timeframe === tf
                      ? 'bg-white dark:bg-slate-800 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-500 dark:text-slate-400 hover:text-slate-900 dark:hover:text-slate-200'
                  }`}
                >
                  {tf}
                </button>
              ))}
            </div>

            {metrics?.dexId && (
              <span className="text-xs text-slate-500 dark:text-slate-400">
                {metrics.chartPoolAddress && metrics.chartPoolAddress !== metrics.poolAddress ? 'Cours du pool principal' : `Pool ${metrics.dexId} · Âge : ${classification.poolAgeLabel}`}
              </span>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setShowEma((v) => !v)}
              className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
                showEma
                  ? 'border-blue-500/60 bg-blue-500/10 text-blue-600 dark:text-blue-400'
                  : 'border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400'
              }`}
            >
              EMA 20 / 50 / 200
            </button>
            <button
              type="button"
              onClick={() => setShowBollinger((v) => !v)}
              className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
                showBollinger
                  ? 'border-slate-500 bg-slate-500/10 text-slate-900 dark:text-slate-100'
                  : 'border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400'
              }`}
            >
              Bollinger
            </button>
            <button
              type="button"
              onClick={() => setShowLevels((v) => !v)}
              className={`px-2.5 py-1 rounded-md text-xs font-medium border transition-colors cursor-pointer ${
                showLevels
                  ? 'border-emerald-500/60 bg-emerald-500/10 text-emerald-600 dark:text-emerald-400'
                  : 'border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400'
              }`}
            >
              Supports / Résistances
            </button>
          </div>
        </div>

        {candlesLoading || metricsLoading ? (
          <div className="h-[340px] rounded-lg bg-slate-100/70 dark:bg-slate-800/35 animate-pulse" />
        ) : (
          <TokenPriceChart
            candles={candles}
            analysis={technicalAnalysis}
            theme={theme}
            showEma={showEma}
            showBollinger={showBollinger}
            showLevels={showLevels}
            showOscillators={activeTab === 'ta'}
          />
        )}
      </section>
      )}

      {activeTab === 'manage' ? (
        <TokenAlertsAndNotesPanel
          holding={holding}
          allHoldings={allHoldings}
          livePriceUsd={livePrice ?? 0}
          metrics={metrics}
          latestRsi14={technicalAnalysis?.latestRsi14 ?? null}
          alerts={alerts}
          metadataMap={metadataMap}
          costBasisMap={costBasisMap}
          onCreateAlert={onCreateAlert}
          onToggleAlert={onToggleAlert}
          onRearmAlert={onRearmAlert}
          onDeleteAlert={onDeleteAlert}
          onAcknowledgeAlert={onAcknowledgeAlert}
          onToggleFavorite={() => onToggleFavorite(holding.chain, holding.address)}
          onSaveTags={(tags) => onSaveTags(holding.chain, holding.address, tags)}
          onSaveNote={(note) => onSaveNote(holding.chain, holding.address, note)}
        />
      ) : activeTab === 'ai' ? (
        <AiQuantPanel
          holding={holding}
          totalPortfolioUsd={totalPortfolioUsd}
          allHoldings={allHoldings}
          portfolioDataComplete={portfolio.portfolioDataComplete}
          walletDataComplete={portfolio.walletDataComplete}
          unpricedTokenCount={portfolio.unpricedTokenCount}
          livePriceUsd={livePrice ?? 0}
          metrics={metrics}
          classification={classification}
          pnl={pnl}
          portfolioPnl={portfolioPnl}
          technicalAnalysis={technicalAnalysis}
          timeframe={timeframe}
          technicalLastCandleAt={candles.length > 0 ? candles[candles.length - 1].time : null}
          ohlcvCandles={candles}
          isDataLoading={metricsLoading || candlesLoading || socialLoading}
          socialPayload={socialPulse?.payload ?? null}
          socialAnalysis={socialPulse?.analysis ?? null}
          apiConfig={apiConfig}
          onGoToConfig={onGoToConfig}
          onGoToPnl={() => setActiveTab('overview')}
        />
      ) : activeTab === 'social' ? (
        <CommunityPulsePanel
          payload={socialPulse?.payload ?? null}
          analysis={socialPulse?.analysis ?? null}
          isLoading={socialLoading}
          error={socialError}
          onRefresh={() => loadSocialData(true)}
        />
      ) : activeTab === 'overview' ? (
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* Left 7 cols: PnL + Market Metrics */}
          <div className="xl:col-span-7 space-y-5">
            <div id="token-pnl-panel">
            <TokenPnlPanel
              holding={holding}
              poolAddress={metrics?.chartPoolAddress ?? metrics?.poolAddress ?? null}
              pnl={pnl}
              costBasisEntry={costBasisEntry}
              onSaveCostBasis={(avg, src, txCount) =>
                onSaveCostBasis(holding.chain, holding.address, holding.walletAddress, avg, src, txCount)
              }
              onDeleteCostBasis={() =>
                onDeleteCostBasis(holding.chain, holding.address, holding.walletAddress)
              }
              onGoToConfig={onGoToConfig}
            />
            </div>

            {/* Variations 1h / 6h / 24h & Volumes */}
            <section className="glass-panel rounded-xl p-5">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-4">
                Métriques de marché (DexScreener &amp; GeckoTerminal)
              </h2>

              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800/80">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">Liquidité Pool</span>
                  <div className="mt-1 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                    {formatUsd(metrics?.liquidityUsd ?? holding.liquidityUsd, true)}
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800/80">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">Volume 24h</span>
                  <div className="mt-1 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                    {formatUsd(metrics?.volume24h, true)}
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800/80">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">Market Cap / FDV</span>
                  <div className="mt-1 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                    {formatUsd(metrics?.marketCap ?? metrics?.fdv ?? holding.fdv, true)}
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800/80">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">Variation 1h</span>
                  <div
                    className={`mt-1 font-mono text-sm font-semibold tabular-nums ${
                      (metrics?.priceChange1h ?? 0) >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {formatPercent(metrics?.priceChange1h)}
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800/80">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">Variation 6h</span>
                  <div
                    className={`mt-1 font-mono text-sm font-semibold tabular-nums ${
                      (metrics?.priceChange6h ?? 0) >= 0
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {formatPercent(metrics?.priceChange6h)}
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800/80">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">FDV Totale</span>
                  <div className="mt-1 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                    {formatUsd(metrics?.fdv ?? holding.fdv, true)}
                  </div>
                </div>
              </div>
            </section>
          </div>

          {/* Right 5 cols: Liquidity Gauge, Buy/Sell Pressure, Risk Profile */}
          <div className="xl:col-span-5 space-y-5">
            <section className="glass-panel rounded-xl p-5 space-y-5">
              <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                Pression On-Chain &amp; Liquidité
              </h2>

              {/* Buy vs Sell Pressure 24h */}
              <div>
                <div className="flex items-center justify-between text-xs mb-2">
                  <span className="text-slate-600 dark:text-slate-300 font-medium">
                    Transactions 24h (Achats vs Ventes)
                  </span>
                  {classification.buyPressurePercent !== null ? (
                    <span className="font-mono text-slate-900 dark:text-slate-100 tabular-nums">
                      {classification.buyPressurePercent.toFixed(1)}% achats
                    </span>
                  ) : (
                    <span className="font-mono text-slate-400">—</span>
                  )}
                </div>

                <div className="h-2.5 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden flex">
                  {classification.buyPressurePercent !== null ? (
                    <>
                      <div
                        className="h-full bg-emerald-500 transition-all"
                        style={{ width: `${classification.buyPressurePercent}%` }}
                      />
                      <div
                        className="h-full bg-rose-500 transition-all"
                        style={{ width: `${100 - classification.buyPressurePercent}%` }}
                      />
                    </>
                  ) : null}
                </div>

                {metrics?.txns24h && (
                  <div className="mt-2 flex items-center justify-between text-xs font-mono tabular-nums">
                    <span className="text-emerald-600 dark:text-emerald-400">
                      {metrics.txns24h.buys.toLocaleString('fr-FR')} achats
                    </span>
                    <span className="text-rose-600 dark:text-rose-400">
                      {metrics.txns24h.sells.toLocaleString('fr-FR')} ventes
                    </span>
                  </div>
                )}
              </div>

              {/* Liquidity Gauge */}
              <div className="pt-4 border-t border-slate-200/80 dark:border-slate-800/80">
                <div className="flex items-center justify-between text-xs mb-2">
                  <span className="text-slate-600 dark:text-slate-300 font-medium">
                    Jauge de liquidité
                  </span>
                  <span className="font-mono text-slate-900 dark:text-slate-100">
                    {classification.liquidityLabel}
                  </span>
                </div>
                <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <div
                    className={`h-full transition-all ${
                      classification.liquidityScore === null
                        ? 'bg-slate-400 dark:bg-slate-600'
                        : classification.liquidityScore >= 70
                          ? 'bg-emerald-500'
                          : classification.liquidityScore >= 40
                            ? 'bg-amber-500'
                            : 'bg-rose-500'
                    }`}
                    style={{ width: `${classification.liquidityScore ?? 0}%` }}
                  />
                </div>
                <div className="mt-2 flex items-center justify-between text-[11px] text-slate-500 dark:text-slate-400">
                  <span>Âge de la pool : {classification.poolAgeLabel}</span>
                  <span>{metrics?.poolCount ?? 0} pool(s) indexée(s)</span>
                </div>
              </div>

              {/* Sector & Risk Classification */}
              <div className="pt-4 border-t border-slate-200/80 dark:border-slate-800/80 space-y-2.5">
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500 dark:text-slate-400">Secteur</span>
                  <span className="font-medium text-slate-900 dark:text-slate-100">
                    {classification.sector}
                  </span>
                </div>
                <div className="flex items-center justify-between text-xs">
                  <span className="text-slate-500 dark:text-slate-400">Risque de liquidité</span>
                  <span
                    className={`inline-flex items-center gap-1 font-medium ${
                      classification.riskLevel === 'Faible'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : classification.riskLevel === 'Modéré'
                          ? 'text-amber-600 dark:text-amber-400'
                          : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    <ShieldAlert className="w-3.5 h-3.5" />
                    <span>{classification.riskLevel}</span>
                  </span>
                </div>
              </div>
            </section>
          </div>
        </div>
      ) : (
        /* Technical Analysis Tab */
        <div className="grid grid-cols-1 xl:grid-cols-12 gap-5">
          {/* Verdict & Trend Breakdown */}
          <section className="xl:col-span-5 glass-panel rounded-xl p-5 space-y-4">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Activity className="w-4 h-4 text-blue-500" />
                <h2 className="text-sm font-semibold text-slate-900 dark:text-white">
                  Tendance Globale ({timeframe})
                </h2>
              </div>

              {technicalAnalysis && (
                <span
                  className={`font-mono text-xs font-semibold px-2.5 py-1 rounded-md ${
                    technicalAnalysis.globalTrend === 'Haussier'
                      ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400'
                      : technicalAnalysis.globalTrend === 'Baissier'
                        ? 'bg-rose-500/15 text-rose-600 dark:text-rose-400'
                        : 'bg-slate-500/15 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  {technicalAnalysis.globalTrend}
                </span>
              )}
            </div>

            {technicalAnalysis ? (
              <>
                <ul className="space-y-1.5 text-xs text-slate-600 dark:text-slate-300">
                  {technicalAnalysis.trendReasons.map((reason) => (
                    <li key={reason} className="flex items-center gap-2">
                      <span className="w-1.5 h-1.5 rounded-full bg-blue-500 shrink-0" />
                      <span>{reason}</span>
                    </li>
                  ))}
                </ul>

                {/* Supports & Resistances */}
                <div className="pt-4 border-t border-slate-200/80 dark:border-slate-800/80 grid grid-cols-2 gap-3">
                  <div>
                    <span className="text-[11px] font-medium text-emerald-600 dark:text-emerald-400">
                      Supports clés
                    </span>
                    <div className="mt-1.5 space-y-1">
                      {technicalAnalysis.supports.length > 0 ? (
                        technicalAnalysis.supports.map((s, i) => (
                          <div
                            key={i}
                            className="flex items-center justify-between text-xs font-mono tabular-nums text-slate-800 dark:text-slate-200"
                          >
                            <span>{formatTokenPrice(s.price)}</span>
                            <span className="text-[10px] text-slate-400">×{s.touches}</span>
                          </div>
                        ))
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </div>
                  </div>

                  <div>
                    <span className="text-[11px] font-medium text-rose-600 dark:text-rose-400">
                      Résistances clés
                    </span>
                    <div className="mt-1.5 space-y-1">
                      {technicalAnalysis.resistances.length > 0 ? (
                        technicalAnalysis.resistances.map((r, i) => (
                          <div
                            key={i}
                            className="flex items-center justify-between text-xs font-mono tabular-nums text-slate-800 dark:text-slate-200"
                          >
                            <span>{formatTokenPrice(r.price)}</span>
                            <span className="text-[10px] text-slate-400">×{r.touches}</span>
                          </div>
                        ))
                      ) : (
                        <span className="text-xs text-slate-400">—</span>
                      )}
                    </div>
                  </div>
                </div>
              </>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Données OHLCV insuffisantes pour calculer la tendance technique.
              </p>
            )}
          </section>

          {/* Mathematical Indicator Readouts */}
          <section className="xl:col-span-7 glass-panel rounded-xl p-5">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white mb-4">
              Indicateurs calculés ({technicalAnalysis?.candleCount || 0} bougies GeckoTerminal)
            </h2>

            {technicalAnalysis ? (
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-3">
                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800/80">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">RSI (14)</span>
                  <div className="mt-1 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                    {technicalAnalysis.latestRsi14 !== null
                      ? technicalAnalysis.latestRsi14.toFixed(2)
                      : '—'}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    {technicalAnalysis.rsiSignal}
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800/80">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    MACD (12, 26, 9)
                  </span>
                  <div className="mt-1 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                    {technicalAnalysis.macd.latestHistogram !== null
                      ? technicalAnalysis.macd.latestHistogram.toExponential(2)
                      : '—'}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Biais : {technicalAnalysis.macd.bias}
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800/80">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">ATR (14)</span>
                  <div className="mt-1 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                    {technicalAnalysis.atrPercent !== null
                      ? `${technicalAnalysis.atrPercent.toFixed(2)}%`
                      : '—'}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Volatilité / bougie
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800/80">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    EMA 20 / SMA 20
                  </span>
                  <div className="mt-1 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                    {formatTokenPrice(
                      technicalAnalysis.ema20[technicalAnalysis.ema20.length - 1]
                    )}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    SMA:{' '}
                    {formatTokenPrice(
                      technicalAnalysis.sma20[technicalAnalysis.sma20.length - 1]
                    )}
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800/80">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    EMA 50 / EMA 200
                  </span>
                  <div className="mt-1 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                    {formatTokenPrice(
                      technicalAnalysis.ema50[technicalAnalysis.ema50.length - 1]
                    )}
                  </div>
                  <div className="text-[11px] font-mono text-slate-500 dark:text-slate-400">
                    200:{' '}
                    {formatTokenPrice(
                      technicalAnalysis.ema200[technicalAnalysis.ema200.length - 1]
                    )}
                  </div>
                </div>

                <div className="p-3 rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800/80">
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Largeur Bollinger (20, 2)
                  </span>
                  <div className="mt-1 font-mono text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                    {technicalAnalysis.bollinger.bandwidthPercent !== null
                      ? `${technicalAnalysis.bollinger.bandwidthPercent.toFixed(2)}%`
                      : '—'}
                  </div>
                  <div className="text-[11px] text-slate-500 dark:text-slate-400">
                    Compression / Expansion
                  </div>
                </div>
              </div>
            ) : (
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Sélectionnez un actif disposant d&apos;une pool active sur GeckoTerminal.
              </p>
            )}
          </section>
        </div>
      )}
    </div>
  );
}
