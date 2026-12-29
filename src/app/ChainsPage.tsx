import { useMemo, useState } from 'react';
import { CheckCircle2, Clock, RotateCw, Search, ShieldAlert } from 'lucide-react';
import { fetchCoinStatsDiscovery, type CoinStatsDiscoveryResponse } from '../services/market/coinstatsDiscovery';
import { ALL_CHAINS } from '../services/chains/registry';
import { rankUnheldTokenCandidates } from '../services/portfolio/unheldTokenDiscovery';
import type { ApiConfigStatus } from '../types/config';
import type { PortfolioSummary } from '../types/portfolio';
import { formatPercent, formatTokenPrice, formatUsd } from '../utils/format';

interface ChainsPageProps {
  apiConfig: ApiConfigStatus | null;
  portfolio: PortfolioSummary;
  onGoToConfig: () => void;
}

function NetworkStatus({ apiConfig, onGoToConfig }: Pick<ChainsPageProps, 'apiConfig' | 'onGoToConfig'>) {
  const chains = Object.values(ALL_CHAINS);
  return <section className="glass-panel rounded-xl p-4 sm:p-5">
    <h2 className="text-sm font-semibold text-slate-900 dark:text-white">État des réseaux et des accès</h2>
    <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">Détails techniques conservés ici : réseaux actifs, accès RPC et clés API facultatives.</p>
    <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2 xl:grid-cols-3">
      {chains.map((chain) => {
        const isActive = chain.status === 'active';
        const needsOptionalKey = (chain.id === 'base' && apiConfig && !apiConfig.alchemyConfigured) ||
          (chain.id === 'robinhood' && apiConfig && !apiConfig.robinhoodAlchemyConfigured) ||
          (chain.id === 'solana' && apiConfig && !apiConfig.heliusConfigured);
        return <article key={chain.id} className="rounded-lg border border-slate-200 bg-slate-50 p-3 dark:border-slate-800 dark:bg-slate-900/70">
          <div className="flex items-center justify-between gap-2">
            <h3 className="flex items-center gap-2 text-sm font-semibold text-slate-900 dark:text-white"><span className="h-2.5 w-2.5 rounded-full" style={{ backgroundColor: chain.accentColor }} />{chain.name}</h3>
            <span className={`inline-flex items-center gap-1 text-xs ${isActive ? 'text-emerald-600 dark:text-emerald-400' : 'text-slate-500'}`}>{isActive ? <><CheckCircle2 className="h-3.5 w-3.5" /> Actif</> : <><Clock className="h-3.5 w-3.5" /> Étape suivante</>}</span>
          </div>
          <dl className="mt-3 space-y-1.5 text-xs">
            <div className="flex justify-between gap-2"><dt className="text-slate-500">Actif natif</dt><dd className="font-mono text-slate-800 dark:text-slate-200">{chain.nativeSymbol}</dd></div>
            <div className="flex justify-between gap-2"><dt className="text-slate-500">Architecture</dt><dd className="font-mono uppercase text-slate-800 dark:text-slate-200">{chain.family}</dd></div>
            <div className="flex justify-between gap-2"><dt className="shrink-0 text-slate-500">Endpoint</dt><dd className="truncate font-mono text-[11px] text-slate-700 dark:text-slate-300">{chain.rpcLabel}</dd></div>
          </dl>
          <div className="mt-3 border-t border-slate-200 pt-2.5 text-xs dark:border-slate-800">
            {isActive && needsOptionalKey ? <div className="flex items-center justify-between gap-2"><span className="text-slate-500">Clé API facultative recommandée</span><button type="button" onClick={onGoToConfig} className="font-medium text-blue-600 hover:underline dark:text-blue-400">Configurer</button></div> : <span className="text-slate-500">{isActive ? 'Synchronisation complète prête' : 'Adaptateur enregistré dans registry.ts'}</span>}
          </div>
        </article>;
      })}
    </div>
  </section>;
}

export function ChainsPage({ apiConfig, portfolio, onGoToConfig }: ChainsPageProps) {
  const [discoveryData, setDiscoveryData] = useState<CoinStatsDiscoveryResponse | null>(null);
  const [discoveryError, setDiscoveryError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const research = useMemo(() => discoveryData ? rankUnheldTokenCandidates({
    holdings: portfolio.holdings,
    walletDataComplete: portfolio.walletDataComplete,
    portfolioDataComplete: portfolio.portfolioDataComplete,
    marketCoins: discoveryData.coins,
  }) : null, [discoveryData, portfolio.holdings, portfolio.walletDataComplete, portfolio.portfolioDataComplete]);
  const selectedValidKeys = selectedKeys.filter((key) => research?.candidates.some((candidate) => candidate.key === key));

  const findCandidates = async () => {
    setLoading(true);
    setDiscoveryError(null);
    setDiscoveryData(null);
    setSelectedKeys([]);
    try {
      setDiscoveryData(await fetchCoinStatsDiscovery());
    } catch (error) {
      setDiscoveryError(error instanceof Error ? error.message : 'Recherche CoinStats indisponible.');
    } finally {
      setLoading(false);
    }
  };

  const toggleCandidate = (key: string) => {
    setSelectedKeys((current) => current.includes(key)
      ? current.filter((candidateKey) => candidateKey !== key)
      : current.length < 5 ? [...current, key] : current);
  };
  const canSearch = portfolio.walletDataComplete && portfolio.portfolioDataComplete;

  return <div className="mx-auto w-full max-w-5xl space-y-5">
    <header>
      <h1 className="text-xl font-semibold text-slate-900 dark:text-white">Découvrir des tokens absents du portefeuille</h1>
      <p className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-slate-300">La recherche part du marché CoinStats puis retire les actifs que tu détiens déjà. Elle affiche jusqu’à cinq pistes à étudier, ou zéro si les critères ne sont pas réunis.</p>
    </header>

    <section className="glass-panel rounded-xl p-4 sm:p-5">
      <div className="flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
        <div className="flex items-start gap-3">
          <div className="rounded-lg bg-blue-500/10 p-2.5 text-blue-600 dark:text-blue-400"><Search className="h-4 w-4" /></div>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Recherche parmi les 100 premières capitalisations CoinStats</h2>
            <p className="mt-1 max-w-2xl text-xs leading-relaxed text-slate-500 dark:text-slate-400">Pour être affiché, un token doit être absent des positions connues, avoir un rang ≤ 100, un cours, une capitalisation et un volume 24 h disponibles, et une variation 7 jours positive. Le classement favorise le momentum 7 jours. Ce filtre sert à trouver des actifs à examiner; il ne prédit pas leur performance.</p>
          </div>
        </div>
        <button type="button" onClick={() => void findCandidates()} disabled={loading || !canSearch} className="inline-flex min-h-10 shrink-0 items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50">
          <RotateCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
          {loading ? 'Recherche en cours…' : discoveryData ? 'Relancer la recherche' : 'Rechercher des tokens'}
        </button>
      </div>

      {!canSearch && <div className="mt-4 flex gap-2 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-xs leading-relaxed text-amber-800 dark:text-amber-200"><ShieldAlert className="mt-0.5 h-4 w-4 shrink-0" /><p>{!portfolio.walletDataComplete ? 'Une lecture de portefeuille est incomplète. Actualise les portefeuilles avant de chercher des actifs que tu ne détiens pas.' : 'Un ou plusieurs actifs sont sans prix. Actualise le portefeuille avant de chercher, pour éviter de présenter un actif déjà détenu comme nouveau.'}</p></div>}
      {discoveryError && <p role="alert" className="mt-4 rounded-lg border border-amber-500/30 bg-amber-500/10 p-3 text-sm leading-relaxed text-amber-800 dark:text-amber-200">Recherche indisponible : {discoveryError}</p>}
      {!discoveryData && !discoveryError && canSearch && <p className="mt-4 rounded-lg bg-slate-50 p-3 text-xs leading-relaxed text-slate-600 dark:bg-slate-900/70 dark:text-slate-300">Aucun candidat n’a encore été chargé. Lance la recherche pour obtenir des données CoinStats. Une requête peut consommer des crédits CoinStats.</p>}

      {research && <div className="mt-4 border-t border-slate-200 pt-4 dark:border-slate-800">
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div><h3 className="text-sm font-semibold text-slate-900 dark:text-white">Tokens à étudier, non détenus</h3><p className="mt-0.5 text-xs text-slate-500">Données CoinStats · relevé {new Date(discoveryData!.fetchedAt).toLocaleString('fr-FR')}{discoveryData!.cached ? ' · cache récent' : ''}</p></div>
          <span className="rounded-full border border-blue-500/20 bg-blue-500/5 px-2.5 py-1 text-xs font-medium text-slate-600 dark:text-slate-300">{research.candidates.length} trouvé{research.candidates.length === 1 ? '' : 's'} · {selectedValidKeys.length} sélectionné{selectedValidKeys.length === 1 ? '' : 's'} / 5</span>
        </div>
        {research.message ? <div className="mt-3 flex gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-300"><ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" /><p>{research.message}</p></div> : <div className="mt-3 grid grid-cols-1 gap-3 md:grid-cols-2">
          {research.candidates.map((candidate, index) => {
            const isSelected = selectedValidKeys.includes(candidate.key);
            return <article key={candidate.key} className={`min-w-0 rounded-xl border p-4 ${isSelected ? 'border-blue-500/50 bg-blue-500/5' : 'border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900/70'}`}>
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0"><p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Piste {index + 1} · rang #{candidate.rank}</p><h4 className="mt-0.5 break-words text-base font-semibold text-slate-900 dark:text-white">{candidate.symbol} <span className="text-xs font-normal text-slate-500">{candidate.name}</span></h4></div>
                <button type="button" aria-pressed={isSelected} onClick={() => toggleCandidate(candidate.key)} disabled={!isSelected && selectedValidKeys.length >= 5} className={`shrink-0 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${isSelected ? 'border-blue-500 bg-blue-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:border-blue-500 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200'}`}>
                  {isSelected ? 'À étudier' : 'Ajouter à l’étude'}
                </button>
              </div>
              <div className="mt-3 grid grid-cols-2 gap-2">
                <div className="rounded-lg bg-white/80 px-3 py-2 dark:bg-slate-950/70"><span className="block text-[11px] text-slate-500">Cours CoinStats</span><span className="mt-0.5 block truncate font-mono text-sm font-semibold text-slate-900 dark:text-white">{formatTokenPrice(candidate.priceUsd)}</span></div>
                <div className="rounded-lg bg-white/80 px-3 py-2 dark:bg-slate-950/70"><span className="block text-[11px] text-slate-500">Variation 7 jours</span><span className="mt-0.5 block truncate font-mono text-sm font-semibold text-emerald-600 dark:text-emerald-400">{formatPercent(candidate.percentChange7d)}</span></div>
                <div className="rounded-lg bg-white/80 px-3 py-2 dark:bg-slate-950/70"><span className="block text-[11px] text-slate-500">Capitalisation</span><span className="mt-0.5 block truncate font-mono text-sm font-semibold text-slate-900 dark:text-white">{formatUsd(candidate.marketCapUsd, true)}</span></div>
                <div className="rounded-lg bg-white/80 px-3 py-2 dark:bg-slate-950/70"><span className="block text-[11px] text-slate-500">Volume 24 h</span><span className="mt-0.5 block truncate font-mono text-sm font-semibold text-slate-900 dark:text-white">{formatUsd(candidate.volume24hUsd, true)}</span></div>
              </div>
              <p className="mt-3 text-xs font-semibold text-slate-700 dark:text-slate-200">Pourquoi cette piste ?</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs leading-relaxed text-slate-600 dark:text-slate-300">{candidate.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
              {candidate.percentChange24h !== null && <p className="mt-2 text-xs text-slate-500">Variation 24 h : <span className={candidate.percentChange24h >= 0 ? 'font-mono text-emerald-600 dark:text-emerald-400' : 'font-mono text-rose-600 dark:text-rose-400'}>{formatPercent(candidate.percentChange24h)}</span></p>}
            </article>;
          })}
        </div>}
        <p className="mt-3 text-xs leading-relaxed text-slate-500">La liste exclut les symboles et noms déjà détenus, les stablecoins courants et les expositions BTC/ETH/SOL déjà présentes sous forme reconnue. Le volume 24 h est un repère d’activité, pas une mesure de liquidité. Une piste n’est pas un conseil ni un signal d’achat; aucun ordre n’est passé.</p>
      </div>}
    </section>

    <details className="group">
      <summary className="cursor-pointer list-none rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-800 hover:border-blue-400 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">Voir les détails techniques des blockchains</summary>
      <div className="mt-3"><NetworkStatus apiConfig={apiConfig} onGoToConfig={onGoToConfig} /></div>
    </details>
  </div>;
}
