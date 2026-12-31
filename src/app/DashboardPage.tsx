import { lazy, Suspense, useMemo } from 'react';
import { TrendingDown, TrendingUp } from 'lucide-react';
import { AssetAllocationCard } from '../components/AssetAllocationCard';
import { ApiKeyRequiredCard } from '../components/ApiKeyRequiredCard';
import { ChainAllocationCard } from '../components/ChainAllocationCard';
import { PhoneFold } from '../components/PhoneFold';
import { CoinStatsMarketPanel } from '../components/CoinStatsMarketPanel';
import { CoinStatsDeFiPanel } from '../components/CoinStatsDeFiPanel';
import { CoinStatsHistoryPanel } from '../components/CoinStatsHistoryPanel';
const PortfolioValueChart = lazy(() => import('../components/PortfolioValueChart').then((module) => ({ default: module.PortfolioValueChart })));
const PortfolioHistoryChart = lazy(() => import('../components/PortfolioHistoryChart').then((module) => ({ default: module.PortfolioHistoryChart })));
import { TokenTable } from '../components/TokenTable';
import { TodayPlanCard } from '../components/TodayPlanCard';
import { classifyTokenMetrics } from '../services/onchain/marketMetrics';
import { ASSET_FAMILIES, sumFamilyValueUsd } from '../services/portfolio/assetFamily';
import { computePortfolioPnlSummary } from '../services/pnl/pnlEngine';
import { ignoreToken, restoreIgnoredTokens } from '../services/portfolio/ignoredTokens';
import type { TokenAlert } from '../types/alerts';
import type { ActiveChainId } from '../types/chain';
import type { ApiConfigStatus, ThemeMode } from '../types/config';
import type { TokenCustomMetadata } from '../types/metadata';
import type { RiskLevel } from '../types/onchain';
import type { CostBasisEntry } from '../types/pnl';
import type {
  PortfolioSnapshot,
  PortfolioSummary,
  TokenHolding,
} from '../types/portfolio';
import type { TrackedWallet } from '../types/wallet';
import { formatPercent, formatUsd } from '../utils/format';

interface DashboardPageProps {
  portfolio: PortfolioSummary;
  snapshots: PortfolioSnapshot[];
  wallets: TrackedWallet[];
  costBasisMap: Record<string, CostBasisEntry>;
  metadataMap: Record<string, TokenCustomMetadata>;
  alerts: TokenAlert[];
  apiConfig: ApiConfigStatus | null;
  theme: ThemeMode;
  selectedChain: 'all' | ActiveChainId;
  onSelectChain: (chain: 'all' | ActiveChainId) => void;
  searchQuery: string;
  onSearchChange: (q: string) => void;
  isLoading: boolean;
  onOpenAddWallet: () => void;
  onGoToConfig: () => void;
  onSelectToken: (token: TokenHolding) => void;
  onToggleFavorite: (chain: ActiveChainId, tokenAddress: string) => void;
  onIgnoredTokensChange: () => void;
}

export function DashboardPage({
  portfolio,
  snapshots,
  wallets,
  costBasisMap,
  metadataMap,
  alerts,
  apiConfig,
  theme,
  selectedChain,
  onSelectChain,
  searchQuery,
  onSearchChange,
  isLoading,
  onOpenAddWallet,
  onGoToConfig,
  onSelectToken,
  onToggleFavorite,
  onIgnoredTokensChange,
}: DashboardPageProps) {
  const activeWalletCount = wallets.filter((w) => w.enabled).length;
  const isUp = portfolio.change24hUsd >= 0;

  const missingEnvKeys: string[] = [];
  if (apiConfig && !apiConfig.coinstatsConfigured && !apiConfig.alchemyConfigured) {
    missingEnvKeys.push('Alchemy · Base');
  }
  if (apiConfig && !apiConfig.coinstatsConfigured && !apiConfig.heliusConfigured) {
    missingEnvKeys.push('Helius · Solana');
  }

  const pnlSummary = useMemo(
    () => computePortfolioPnlSummary(portfolio, snapshots, costBasisMap),
    [portfolio, snapshots, costBasisMap]
  );

  const riskBreakdown = useMemo(() => {
    const totals: Record<RiskLevel, number> = {
      Faible: 0,
      Modéré: 0,
      Élevé: 0,
    };
    for (const h of portfolio.holdings) {
      const cls = classifyTokenMetrics(h);
      totals[cls.riskLevel] += h.valueUsd;
    }
    const total = portfolio.totalValueUsd;
    return {
      lowPct: total > 0 ? (totals.Faible / total) * 100 : 0,
      medPct: total > 0 ? (totals.Modéré / total) * 100 : 0,
      highPct: total > 0 ? (totals.Élevé / total) * 100 : 0,
    };
  }, [portfolio.holdings, portfolio.totalValueUsd]);

  const isLatentUp = (pnlSummary.unrealizedPnlUsd ?? 0) >= 0;

  // Les poussières ne comptent pas, sinon le bandeau resterait affiché en permanence.
  const significantCount = portfolio.holdings.filter((h) => h.valueUsd >= 1).length;

  return (
    <div className="flex flex-col gap-4 sm:gap-6">
      {/* Sur téléphone : valeur, actions du jour, puis actifs. L'ordre ordinateur est inchangé. */}
      <div className="max-sm:order-2">
        <TodayPlanCard holdings={portfolio.holdings} totalUsd={portfolio.totalValueUsd} walletDataComplete={portfolio.walletDataComplete} unpricedTokenCount={portfolio.unpricedTokenCount} />
      </div>
      {(!portfolio.walletDataComplete || !portfolio.portfolioDataComplete || (portfolio.change24hCoveragePercent > 0 && portfolio.change24hCoveragePercent < 99.9) ||
        (pnlSummary.trackedTokenCount > 0 && pnlSummary.trackedTokenCount < significantCount)) && (
        <div role="status" className="max-sm:order-3 rounded-lg border border-amber-500/30 bg-amber-500/5 px-4 py-3 space-y-1">
          {!portfolio.walletDataComplete && (
            <p className="text-xs leading-relaxed text-amber-700 dark:text-amber-300">
              Total portefeuille partiel : {portfolio.availableWalletCount ?? '—'}/{portfolio.activeWalletCount ?? activeWalletCount} wallets ont fourni une lecture exploitable.
            </p>
          )}
          {!portfolio.portfolioDataComplete && portfolio.unpricedTokenCount > 0 && (
            <p className="text-xs leading-relaxed text-amber-700 dark:text-amber-300">
              Valorisation partielle : {portfolio.unpricedTokenCount} actif(s) détenu(s) n’ont pas de cours fiable et ne sont pas inclus dans le total USD.
            </p>
          )}
          {portfolio.change24hCoveragePercent > 0 && portfolio.change24hCoveragePercent < 99.9 && (
            <p className="text-xs leading-relaxed text-amber-700 dark:text-amber-300">
              Variation 24 h partielle : {portfolio.change24hCoveragePercent.toFixed(1)} % de la valeur du portefeuille est couverte.
            </p>
          )}
          {pnlSummary.trackedTokenCount > 0 && pnlSummary.trackedTokenCount < significantCount && (
            <p className="text-xs leading-relaxed text-amber-700 dark:text-amber-300">
              PnL latent partiel : {pnlSummary.trackedTokenCount}/{significantCount} positions de plus de 1 $ disposent d’un prix moyen d’achat enregistré.
            </p>
          )}
        </div>
      )}
      {/* Clean API Key Required State when .env keys are missing */}
      {missingEnvKeys.length > 0 && (
        <div className="max-sm:order-3"><ApiKeyRequiredCard
          title="Clé API requise"
          description={
            !apiConfig?.alchemyConfigured && !apiConfig?.heliusConfigured
              ? 'CoinStats est la source principale recommandée. Sans sa clé, configurez Alchemy pour Base et Helius pour Solana afin d’obtenir une découverte de tokens plus complète.'
              : !apiConfig?.alchemyConfigured
                ? 'CoinStats n’est pas configuré et Alchemy manque : Base utilise le RPC public, avec une découverte ERC-20 limitée.'
                : 'CoinStats n’est pas configuré et Helius manque : la découverte SPL repose sur le RPC public, avec des limites possibles.'
          }
          envKeyNames={missingEnvKeys}
          onGoToConfig={onGoToConfig}
        /></div>
      )}

      {/* Optional Robinhood fallback; no alert because CoinStats remains primary. */}
      {apiConfig && !apiConfig.coinstatsConfigured && !apiConfig.robinhoodAlchemyConfigured && (
        <div className="max-sm:order-8 flex flex-wrap items-center justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
          <span>Secours Alchemy Robinhood Chain facultatif.</span>
          <button type="button" onClick={onGoToConfig} className="underline underline-offset-2 cursor-pointer">Configurer</button>
        </div>
      )}

      {apiConfig?.coinstatsConfigured && (
        <div className="max-sm:order-9"><PhoneFold title="Marché"><CoinStatsMarketPanel /></PhoneFold></div>
      )}
      {apiConfig?.coinstatsConfigured && (
        <div className="max-sm:order-9"><PhoneFold title="DeFi"><CoinStatsDeFiPanel wallets={wallets} /></PhoneFold></div>
      )}
      {apiConfig?.coinstatsConfigured && (
        <div className="max-sm:order-9"><PhoneFold title="Historique des transactions"><CoinStatsHistoryPanel wallets={wallets} /></PhoneFold></div>
      )}

      {/* Top Row: Portfolio Value + History Chart (7 cols) & Chain Allocation (5 cols) */}
      <div className="max-sm:contents grid grid-cols-1 xl:grid-cols-12 gap-5 items-stretch">
        <section className="max-sm:order-1 xl:col-span-7 glass-panel rounded-xl p-5 sm:p-6 flex flex-col justify-between">
          <div>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-medium text-slate-500 dark:text-slate-400">
                Valeur totale du portefeuille
              </span>
              <span className="text-xs text-slate-500 dark:text-slate-400 font-mono">
                {activeWalletCount} {activeWalletCount > 1 ? 'wallets actifs' : 'wallet actif'} ·{' '}
                {portfolio.holdings.length}{' '}
                {portfolio.holdings.length > 1 ? 'tokens' : 'token'}
              </span>
            </div>

            <div className="mt-2 flex flex-wrap items-baseline gap-x-4 gap-y-2">
              {isLoading && portfolio.holdings.length === 0 ? (
                <div className="h-10 w-48 rounded-lg bg-slate-200 dark:bg-slate-800 animate-pulse" />
              ) : (
                <h1 className="font-mono text-3xl sm:text-4xl font-semibold tracking-tight text-slate-900 dark:text-white tabular-nums">
                  {formatUsd(portfolio.totalValueUsd)}
                </h1>
              )}
              {portfolio.totalValueUsd > 0 && (
                <p className="w-full text-xs font-mono text-slate-500 dark:text-slate-400">
                  Exposition (actifs liés inclus) :{' '}
                  {ASSET_FAMILIES.map((family) => ({ family, value: sumFamilyValueUsd(portfolio.holdings, family) }))
                    .filter(({ value }) => value > 0)
                    .map(({ family, value }) => `${family} ${((value / portfolio.totalValueUsd) * 100).toFixed(1)} %`)
                    .join(' · ') || 'aucun BTC, ETH ou SOL'}
                </p>
              )}

              {portfolio.unpricedTokenCount > 0 && (
                <details className="mt-2 w-full text-xs leading-relaxed text-amber-600 dark:text-amber-400">
                  <summary className="cursor-pointer">
                    {portfolio.unpricedTokenCount} actif(s) sans prix : non comptés, et le PnL sur la période est suspendu. Si c’est une arnaque ou un airdrop inconnu, masque-le.
                  </summary>
                  <ul className="mt-1 space-y-1">
                    {portfolio.holdings.filter((h) => h.priceUsd === null && !h.isNative).map((h) => (
                      <li key={h.id} className="flex items-center justify-between gap-3">
                        <span className="min-w-0 truncate">
                          {h.symbol.slice(0, 12)} · {h.chain} · {h.address.slice(0, 6)}…{h.address.slice(-4)}
                        </span>
                        <button
                          type="button"
                          onClick={() => {
                            ignoreToken(h.chain, h.address);
                            onIgnoredTokensChange();
                          }}
                          disabled={isLoading}
                          className="shrink-0 rounded-md border border-amber-500/40 px-2.5 py-1 font-medium cursor-pointer disabled:opacity-50"
                        >
                          Masquer
                        </button>
                      </li>
                    ))}
                  </ul>
                </details>
              )}

              {(portfolio.ignoredTokenCount ?? 0) > 0 && (
                <p className="mt-2 w-full text-xs text-slate-500 dark:text-slate-400">
                  {portfolio.ignoredTokenCount} token(s) masqué(s) par toi ·{' '}
                  <button
                    type="button"
                    onClick={() => {
                      restoreIgnoredTokens();
                      onIgnoredTokensChange();
                    }}
                    className="underline cursor-pointer"
                  >
                    Tout réafficher
                  </button>
                </p>
              )}

              {!portfolio.walletDataComplete && (
                <p className="mt-2 text-xs leading-relaxed text-amber-600 dark:text-amber-400">
                  Lecture de portefeuille incomplète : au moins un réseau ou portefeuille n’a pas pu être vérifié. Les nouveaux points historiques restent suspendus pour éviter une courbe trompeuse.
                </p>
              )}
              {portfolio.warnings?.map((warning) => (
                <p key={warning} role="status" className="mt-2 text-xs leading-relaxed text-amber-700 dark:text-amber-300">
                  CoinStats : {warning}
                </p>
              ))}

              {portfolio.totalValueUsd > 0 && (
                <div
                  className={`inline-flex items-center gap-1.5 text-xs font-mono font-medium tabular-nums ${
                    portfolio.change24hCoveragePercent <= 0
                      ? 'text-slate-500 dark:text-slate-400'
                      : isUp
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                  }`}
                >
                  {portfolio.change24hCoveragePercent > 0 ? (
                    <>
                      {isUp ? (
                        <TrendingUp className="w-3.5 h-3.5" />
                      ) : (
                        <TrendingDown className="w-3.5 h-3.5" />
                      )}
                      <span>
                        {isUp ? '+' : ''}
                        {formatUsd(portfolio.change24hUsd)} ({formatPercent(portfolio.change24hPercent)})
                      </span>
                      <span className="text-slate-400 dark:text-slate-500 font-sans">
                        24h{portfolio.change24hCoveragePercent < 99.9
                          ? ` · ${portfolio.change24hCoveragePercent.toFixed(0)}% valeur couverte`
                          : ''}
                      </span>
                    </>
                  ) : (
                    <span>Variation 24h indisponible</span>
                  )}
                </div>
              )}
            </div>
          </div>

          <div className="mt-5">
            <Suspense fallback={<div className="h-[170px] rounded-lg border border-dashed border-slate-200 dark:border-slate-800" aria-label="Chargement du graphique historique" />}>
              {apiConfig?.coinstatsConfigured && activeWalletCount > 0 ? (
                <PortfolioValueChart
                  wallets={wallets.filter((w) => selectedChain === 'all' || w.chain === selectedChain)}
                  snapshots={snapshots}
                  theme={theme}
                />
              ) : (
                <PortfolioHistoryChart snapshots={snapshots} theme={theme} />
              )}
            </Suspense>
            {portfolio.unpricedTokenCount === 0 && snapshots.some((snapshot) => snapshot.isPartial) && (
              <p className="mt-2 text-[11px] text-amber-600 dark:text-amber-400">
                Certains points de la courbe sont partiels : ils représentent uniquement les actifs dont le cours était vérifiable.
              </p>
            )}
          </div>
        </section>

        <div className="max-sm:order-7 xl:col-span-5">
          <ChainAllocationCard
            allocations={portfolio.allocations}
            selectedChain={selectedChain}
            onSelectChain={onSelectChain}
            onGoToConfig={onGoToConfig}
            isLoading={isLoading && portfolio.holdings.length === 0}
          />
        </div>
      </div>

      <div className="max-sm:order-5"><AssetAllocationCard holdings={portfolio.holdings} /></div>

      {/* Portfolio PnL & Risk Strip */}
      <div className="max-sm:order-6 grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-4">
        <div className="glass-panel rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>PnL Latent (PMA)</span>
            <span className="font-mono">
              {pnlSummary.trackedTokenCount} actif(s)
            </span>
          </div>
          {pnlSummary.unrealizedPnlUsd !== null ? (
            <div className="mt-1.5 flex items-baseline gap-2">
              <span
                className={`font-mono text-lg font-semibold tabular-nums ${
                  isLatentUp
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {isLatentUp ? '+' : ''}
                {formatUsd(pnlSummary.unrealizedPnlUsd)}
              </span>
              <span
                className={`font-mono text-xs tabular-nums ${
                  isLatentUp
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                ({formatPercent(pnlSummary.roiPercent)})
              </span>
            </div>
          ) : (
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              Cliquez sur un token pour saisir ou importer son PMA.
            </p>
          )}
        </div>

        <div className="glass-panel rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>PnL 24h</span>
            <span className="text-[11px]">{pnlSummary.daily.note}</span>
          </div>
          {pnlSummary.daily.pnlUsd !== null ? (
            <div className="mt-1.5 flex items-baseline gap-2">
              <span
                className={`font-mono text-lg font-semibold tabular-nums ${
                  pnlSummary.daily.pnlUsd >= 0
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'text-rose-600 dark:text-rose-400'
                }`}
              >
                {pnlSummary.daily.pnlUsd >= 0 ? '+' : ''}
                {formatUsd(pnlSummary.daily.pnlUsd)}
              </span>
              <span className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
                ({formatPercent(pnlSummary.daily.pnlPercent)})
              </span>
            </div>
          ) : (
            <p className="mt-1.5 text-xs font-mono text-slate-400">—</p>
          )}
        </div>

        <div className="glass-panel rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400">
            <span>PnL 7j / 30j</span>
            <span className="text-[11px]">Instantanés locaux</span>
          </div>
          {pnlSummary.weekly.hasBaseline || pnlSummary.monthly.hasBaseline ? (
            <div className="mt-1.5 flex items-center gap-3 font-mono text-xs tabular-nums">
              <span>
                7j:{' '}
                {pnlSummary.weekly.pnlPercent !== null
                  ? formatPercent(pnlSummary.weekly.pnlPercent)
                  : '—'}
              </span>
              <span>·</span>
              <span>
                30j:{' '}
                {pnlSummary.monthly.pnlPercent !== null
                  ? formatPercent(pnlSummary.monthly.pnlPercent)
                  : '—'}
              </span>
            </div>
          ) : (
            <p className="mt-1.5 text-xs text-slate-500 dark:text-slate-400">
              Collecte en cours (historique réel IndexedDB &lt; 7j).
            </p>
          )}
        </div>

        <div className="glass-panel rounded-xl p-4">
          <div className="flex items-center justify-between text-xs text-slate-500 dark:text-slate-400 mb-2">
            <span>Répartition par risque</span>
            <span className="font-mono text-[11px]">On-Chain</span>
          </div>
          <div className="h-2 w-full rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden flex">
            {portfolio.totalValueUsd > 0 && (
              <>
                <div
                  className="h-full bg-emerald-500"
                  style={{ width: `${riskBreakdown.lowPct}%` }}
                  title={`Faible: ${riskBreakdown.lowPct.toFixed(1)}%`}
                />
                <div
                  className="h-full bg-amber-500"
                  style={{ width: `${riskBreakdown.medPct}%` }}
                  title={`Modéré: ${riskBreakdown.medPct.toFixed(1)}%`}
                />
                <div
                  className="h-full bg-rose-500"
                  style={{ width: `${riskBreakdown.highPct}%` }}
                  title={`Élevé: ${riskBreakdown.highPct.toFixed(1)}%`}
                />
              </>
            )}
          </div>
          <div className="mt-2 flex items-center justify-between text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
            <span>Faible {riskBreakdown.lowPct.toFixed(0)}%</span>
            <span>Modéré {riskBreakdown.medPct.toFixed(0)}%</span>
            <span>Élevé {riskBreakdown.highPct.toFixed(0)}%</span>
          </div>
        </div>
      </div>

      {/* Dynamic Holdings Grid */}
      <div className="max-sm:order-4">
      <TokenTable
        holdings={portfolio.holdings}
        totalPortfolioUsd={portfolio.totalValueUsd}
        costBasisMap={costBasisMap}
        metadataMap={metadataMap}
        alerts={alerts}
        selectedChain={selectedChain}
        onSelectChain={onSelectChain}
        searchQuery={searchQuery}
        onSearchChange={onSearchChange}
        dustStats={portfolio.dustStats}
        isLoading={isLoading}
        hasWallets={activeWalletCount > 0}
        onOpenAddWallet={onOpenAddWallet}
        onSelectToken={onSelectToken}
        onToggleFavorite={onToggleFavorite}
      />
      </div>
    </div>
  );
}
