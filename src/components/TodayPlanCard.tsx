import { useEffect, useState } from 'react';
import { fetchOnChainTokenMetrics } from '../services/onchain/marketMetrics';
import { getAssetFamily } from '../services/portfolio/assetFamily';
import { useLongTermPlan } from './LongTermPlanCard';
import type { TokenHolding } from '../types/portfolio';
import { formatUsd } from '../utils/format';
import { loadPlanProgress, savePlanProgress, togglePlanStep, type PlanProgress } from '../services/portfolio/planProgress';

export function TodayPlanCard({ holdings, totalUsd, walletDataComplete }: { holdings: TokenHolding[]; totalUsd: number; walletDataComplete: boolean }) {
  const [progress, setProgress] = useState<PlanProgress>(loadPlanProgress);
  const candidates = holdings.filter((h) => h.valueUsd > 0 && !['USDC', 'USDBC', 'USDT', 'DAI', 'EURC', 'PYUSD', 'USDS'].includes(h.symbol.toUpperCase()))
    .filter((h, index, list) => {
      const family = getAssetFamily(h);
      if (!family) return true;
      return list.findIndex((other) => getAssetFamily(other) === family) === index;
    });
  const onToggle = (id: string) => setProgress((current) => {
    const next = togglePlanStep(current, id);
    savePlanProgress(next);
    return next;
  });

  return <section className="glass-panel rounded-xl p-4 sm:p-5 space-y-3" aria-label="À faire aujourd'hui">
    <div>
      <h2 className="text-sm font-semibold text-slate-900 dark:text-white">À faire aujourd’hui</h2>
      <p className="text-xs text-slate-500 dark:text-slate-400">Même plan long terme que l’analyse. Aucun ordre n’est passé.</p>
    </div>
    {!walletDataComplete ? <p className="text-xs text-amber-700 dark:text-amber-300">Données incomplètes : aucun montant proposé. Vérifie la lecture de tes wallets.</p>
      : candidates.length === 0 ? <p className="text-xs text-slate-600 dark:text-slate-300">Aucune position exploitable pour établir un plan.</p>
        : <div className="space-y-2">{candidates.map((holding) => <TodayPlanRow key={`${holding.chain}:${holding.address}`} holding={holding} holdings={holdings} totalUsd={totalUsd} walletDataComplete={walletDataComplete} progress={progress} onToggle={onToggle} />)}</div>}
  </section>;
}

function TodayPlanRow({ holding, holdings, totalUsd, walletDataComplete, progress, onToggle }: {
  holding: TokenHolding; holdings: TokenHolding[]; totalUsd: number; walletDataComplete: boolean; progress: PlanProgress; onToggle: (id: string) => void;
}) {
  const [pool, setPool] = useState<string | null>(null);
  const [poolResolved, setPoolResolved] = useState(false);
  useEffect(() => {
    let active = true;
    fetchOnChainTokenMetrics(holding.chain, holding.address)
      .then((metrics) => active && setPool(metrics.chartPoolAddress ?? metrics.poolAddress ?? null))
      .catch(() => active && setPool(null))
      .finally(() => active && setPoolResolved(true));
    return () => { active = false; };
  }, [holding.chain, holding.address]);
  const state = useLongTermPlan({ holding, allHoldings: holdings, poolAddress: pool, priceUsd: holding.priceUsd ?? 0, walletDataComplete });
  const plan = state.plan;
  const key = `${holding.chain}:${holding.address}`;
  if (!walletDataComplete) return null;
  if (!poolResolved || !state.trend) return <p className="text-xs text-slate-500">{holding.symbol} : historique en cours de lecture…</p>;
  if (state.trend === 'inconnue') return <p className="text-xs text-amber-700 dark:text-amber-300">{holding.symbol} : historique de tendance indisponible, aucun montant proposé.</p>;
  if (!plan) return <p className="text-xs text-slate-500">{holding.symbol} : plan indisponible.</p>;
  if (!['RENFORCER', 'ALLÉGER'].includes(plan.action) || plan.trancheUsd <= 0) return <p className="text-xs text-slate-600 dark:text-slate-300">{holding.symbol} : rien à faire aujourd’hui ({plan.action === 'ATTENDRE' ? 'conditions non réunies' : 'dans la marge cible'}).</p>;
  const label = plan.action === 'RENFORCER' ? 'Acheter' : 'Vendre';
  const steps = state.steps;
  const pending = steps.map((step) => step).filter((step) => !progress[`${key}:${plan.action}:${step.months}`]);
  return <div className="rounded-lg border border-slate-200/80 dark:border-slate-800 p-3 space-y-1.5">
    <p className="text-xs font-semibold text-slate-900 dark:text-white">{holding.symbol} · {pending.length ? label : 'Paliers cochés'}</p>
    {steps.length === 0 ? <p className="text-xs text-slate-500">Aucun palier chiffrable.</p> : steps.map((step) => {
      const id = `${key}:${plan.action}:${step.months}`;
      const done = progress[id];
      return <div key={id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
        <span className={done ? 'text-slate-500 line-through' : 'text-slate-700 dark:text-slate-200'}>
          {label} {formatUsd(step.amountUsd)} · {totalUsd > 0 ? `${(step.amountUsd / totalUsd * 100).toFixed(2)} % du portefeuille` : 'part indisponible'}
          {step.priceUsd === null ? ' · maintenant' : ` · au palier ${step.priceUsd.toFixed(2)} $`}
          {done ? ` · fait le ${new Date(done.completedAt).toLocaleDateString('fr-FR')}` : ''}
        </span>
        <button type="button" onClick={() => onToggle(id)} className="shrink-0 rounded border border-slate-300 dark:border-slate-700 px-2 py-1 underline cursor-pointer">{done ? 'Annuler' : 'C’est fait'}</button>
      </div>;
    })}
  </div>;
}
