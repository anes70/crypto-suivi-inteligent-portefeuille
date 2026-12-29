import { useMemo, useState } from 'react';
import { CheckCircle2, Clock, Search, ShieldAlert } from 'lucide-react';
import { ALL_CHAINS } from '../services/chains/registry';
import { rankPortfolioResearchCandidates } from '../services/portfolio/tokenResearch';
import type { ApiConfigStatus } from '../types/config';
import type { PortfolioSummary, TokenHolding } from '../types/portfolio';
import { formatPercent, formatUsd } from '../utils/format';
import { getChainLabel } from '../utils/validators';

interface ChainsPageProps {
  apiConfig: ApiConfigStatus | null;
  portfolio: PortfolioSummary;
  onGoToConfig: () => void;
  onOpenToken: (token: TokenHolding) => void;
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

export function ChainsPage({ apiConfig, portfolio, onGoToConfig, onOpenToken }: ChainsPageProps) {
  const research = useMemo(() => rankPortfolioResearchCandidates({
    holdings: portfolio.holdings,
    totalPortfolioUsd: portfolio.totalValueUsd,
    walletDataComplete: portfolio.walletDataComplete,
    portfolioDataComplete: portfolio.portfolioDataComplete,
  }), [portfolio]);
  const [selectedKeys, setSelectedKeys] = useState<string[]>([]);
  const selectedValidKeys = selectedKeys.filter((key) => research.candidates.some((candidate) => candidate.key === key));

  const toggleCandidate = (key: string) => {
    setSelectedKeys((current) => current.includes(key)
      ? current.filter((candidateKey) => candidateKey !== key)
      : current.length < 5 ? [...current, key] : current);
  };

  return <div className="mx-auto w-full max-w-5xl space-y-5">
    <header>
      <h1 className="text-xl font-semibold text-slate-900 dark:text-white">Actifs à approfondir</h1>
      <p className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-slate-300">Cette page part des soldes de tes portefeuilles. Elle repère au plus cinq positions qui méritent une vérification plus attentive; elle ne choisit pas à ta place quoi acheter.</p>
    </header>

    <section className="glass-panel rounded-xl p-4 sm:p-5">
      <div className="flex items-start gap-3">
        <div className="rounded-lg bg-blue-500/10 p-2.5 text-blue-600 dark:text-blue-400"><Search className="h-4 w-4" /></div>
        <div className="min-w-0 flex-1">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Priorités calculées depuis ton portefeuille</h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">Une position apparaît si elle représente au moins 5 % du portefeuille ou si sa variation sur 24 h atteint ±5 %. Les raisons affichées reprennent ces données. La liste peut contenir zéro actif et ne dépasse jamais cinq.</p>
          <div className="mt-3 flex flex-wrap items-center gap-2 text-xs">
            <span className="rounded-full border border-slate-200 px-2.5 py-1 font-medium text-slate-700 dark:border-slate-700 dark:text-slate-200">{research.candidates.length} priorité{research.candidates.length === 1 ? '' : 's'} trouvée{research.candidates.length === 1 ? '' : 's'} · limite 5</span>
            <span className="rounded-full border border-blue-500/20 bg-blue-500/5 px-2.5 py-1 text-slate-600 dark:text-slate-300">{selectedValidKeys.length} sélectionnée{selectedValidKeys.length === 1 ? '' : 's'} pour étude</span>
          </div>
        </div>
      </div>

      {research.message ? <div className="mt-4 flex gap-2 rounded-lg border border-slate-200 bg-slate-50 p-3 text-sm leading-relaxed text-slate-600 dark:border-slate-800 dark:bg-slate-900/70 dark:text-slate-300"><ShieldAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-500" /><p>{research.message}</p></div> : <div className="mt-4 grid grid-cols-1 gap-3 md:grid-cols-2">
        {research.candidates.map((candidate, index) => {
          const isSelected = selectedValidKeys.includes(candidate.key);
          const chainLabels = [...new Set(candidate.holdings.map((holding) => getChainLabel(holding.chain)))];
          return <article key={candidate.key} className={`min-w-0 rounded-xl border p-4 ${isSelected ? 'border-blue-500/50 bg-blue-500/5' : 'border-slate-200 bg-slate-50 dark:border-slate-800 dark:bg-slate-900/70'}`}>
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0">
                <p className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">Priorité {index + 1}</p>
                <h3 className="mt-0.5 break-words text-base font-semibold text-slate-900 dark:text-white">{candidate.symbol} <span className="text-xs font-normal text-slate-500">{candidate.name}</span></h3>
                <p className="mt-1 text-xs text-slate-500">{chainLabels.join(' + ')} · {candidate.holdings.length} position{candidate.holdings.length === 1 ? '' : 's'}</p>
              </div>
              <button type="button" aria-pressed={isSelected} onClick={() => toggleCandidate(candidate.key)} disabled={!isSelected && selectedValidKeys.length >= 5} className={`shrink-0 rounded-lg border px-3 py-2 text-xs font-semibold transition-colors ${isSelected ? 'border-blue-500 bg-blue-600 text-white' : 'border-slate-300 bg-white text-slate-700 hover:border-blue-500 disabled:cursor-not-allowed disabled:opacity-40 dark:border-slate-700 dark:bg-slate-950 dark:text-slate-200'}`}>
                {isSelected ? 'Sélectionné' : 'Étudier'}
              </button>
            </div>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <div className="rounded-lg bg-white/80 px-3 py-2 dark:bg-slate-950/70"><span className="block text-[11px] text-slate-500">Valeur détenue</span><span className="mt-0.5 block font-mono text-sm font-semibold text-slate-900 dark:text-white">{formatUsd(candidate.valueUsd)}</span></div>
              <div className="rounded-lg bg-white/80 px-3 py-2 dark:bg-slate-950/70"><span className="block text-[11px] text-slate-500">Part du portefeuille</span><span className="mt-0.5 block font-mono text-sm font-semibold text-slate-900 dark:text-white">{candidate.portfolioSharePct.toFixed(1)} %</span></div>
            </div>
            <div className="mt-3">
              <p className="text-xs font-semibold text-slate-700 dark:text-slate-200">Pourquoi cette priorité ?</p>
              <ul className="mt-1.5 list-disc space-y-1 pl-4 text-xs leading-relaxed text-slate-600 dark:text-slate-300">{candidate.reasons.map((reason) => <li key={reason}>{reason}</li>)}</ul>
            </div>
            {candidate.priceChange24hPct !== null && <p className="mt-2 text-xs text-slate-500">Variation 24 h observée : <span className={candidate.priceChange24hPct >= 0 ? 'font-mono text-emerald-600 dark:text-emerald-400' : 'font-mono text-rose-600 dark:text-rose-400'}>{formatPercent(candidate.priceChange24hPct)}</span></p>}
            <button type="button" onClick={() => onOpenToken(candidate.holdings[0])} className="mt-4 min-h-10 w-full rounded-lg bg-blue-600 px-3 py-2 text-sm font-semibold text-white hover:bg-blue-500">Ouvrir l’analyse de {candidate.symbol}</button>
          </article>;
        })}
      </div>}

      <p className="mt-4 border-t border-slate-200 pt-3 text-xs leading-relaxed text-slate-500 dark:border-slate-800">« Étudier » sert à garder jusqu’à cinq priorités visibles pendant cette visite. « Ouvrir l’analyse » affiche les données disponibles sur l’actif. Ni l’une ni l’autre action ne passe d’ordre. Une priorité n’est pas une recommandation d’achat.</p>
    </section>

    <details className="group">
      <summary className="cursor-pointer list-none rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-semibold text-slate-800 hover:border-blue-400 dark:border-slate-800 dark:bg-slate-950 dark:text-slate-200">Voir les détails techniques des blockchains</summary>
      <div className="mt-3"><NetworkStatus apiConfig={apiConfig} onGoToConfig={onGoToConfig} /></div>
    </details>

    <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">Le classement utilise uniquement les valeurs du portefeuille et les variations 24 h fournies. Il ne prédit pas la performance future et ne tient pas lieu de conseil financier.</p>
  </div>;
}
