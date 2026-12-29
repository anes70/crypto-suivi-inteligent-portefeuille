import { useCallback, useEffect, useState } from 'react';
import { fetchOnChainTokenMetrics } from '../services/onchain/marketMetrics';
import { groupTodayHoldings, reachedProfitLevels, type TodayCandidate } from '../services/portfolio/todayPlan';
import { useLongTermPlan } from './LongTermPlanCard';
import type { TokenHolding } from '../types/portfolio';
import { formatTokenPrice, formatUsd } from '../utils/format';
import {
  clearActionProgress, clearSellProgress, loadPlanProgress, makeCycleSellStepId, makePlanStepId,
  savePlanProgress, togglePlanStep, type PlanProgress,
} from '../services/portfolio/planProgress';

export function TodayPlanCard({ holdings, totalUsd, walletDataComplete, unpricedTokenCount = 0 }: {
  holdings: TokenHolding[];
  totalUsd: number;
  walletDataComplete: boolean;
  unpricedTokenCount?: number;
}) {
  const [progress, setProgress] = useState<PlanProgress>(loadPlanProgress);
  const candidates = groupTodayHoldings(holdings);
  const onToggle = (id: string) => setProgress((current) => {
    const next = togglePlanStep(current, id);
    savePlanProgress(next);
    return next;
  });
  const onResetSells = useCallback((tokenKey: string) => setProgress((current) => {
    const next = clearSellProgress(current, tokenKey);
    if (next !== current) savePlanProgress(next);
    return next;
  }), []);
  const onResetBuys = useCallback((tokenKey: string) => setProgress((current) => {
    const next = clearActionProgress(current, tokenKey, 'RENFORCER');
    if (next !== current) savePlanProgress(next);
    return next;
  }), []);
  const unpriced = holdings.filter((h) => h.priceUsd === null && h.balance > 0);

  return <section className="glass-panel rounded-xl p-4 sm:p-5 space-y-3" aria-label="À faire aujourd'hui">
    <div>
      <h2 className="text-sm font-semibold text-slate-900 dark:text-white">À faire aujourd’hui</h2>
      <p className="text-xs text-slate-500 dark:text-slate-400">Même plan long terme que l’analyse. Aucun ordre n’est passé.</p>
    </div>
    {unpricedTokenCount > 0 && <p className="text-xs text-amber-700 dark:text-amber-300">{unpricedTokenCount} actif(s) sans cours fiable, dont {unpriced.slice(0, 3).map((h) => h.symbol).join(', ') || 'certains tokens'} : ignoré(s) dans les montants proposés.</p>}
    {!walletDataComplete ? <p className="text-xs text-amber-700 dark:text-amber-300">Un wallet n’a pas pu être lu : aucun montant proposé. Vérifie la lecture de tes wallets.</p>
      : candidates.length === 0 ? <p className="text-xs text-slate-600 dark:text-slate-300">Aucune position exploitable pour établir un plan.</p>
        : <div className="space-y-2">{candidates.map((candidate) => <TodayPlanRow key={candidate.key} candidate={candidate} totalUsd={totalUsd} walletDataComplete={walletDataComplete} progress={progress} onToggle={onToggle} onResetSells={onResetSells} onResetBuys={onResetBuys} />)}</div>}
  </section>;
}

function TodayPlanRow({ candidate, totalUsd, walletDataComplete, progress, onToggle, onResetSells, onResetBuys }: {
  candidate: TodayCandidate;
  totalUsd: number;
  walletDataComplete: boolean;
  progress: PlanProgress;
  onToggle: (id: string) => void;
  onResetSells: (tokenKey: string) => void;
  onResetBuys: (tokenKey: string) => void;
}) {
  const { holding, holdings, positionUsd, label } = candidate;
  const [pool, setPool] = useState<string | null>(null);
  const [poolFallbackAddresses, setPoolFallbackAddresses] = useState<string[]>([]);
  const [poolResolved, setPoolResolved] = useState(false);
  useEffect(() => {
    let active = true;
    fetchOnChainTokenMetrics(holding.chain, holding.address)
      .then((metrics) => {
        if (!active) return;
        const primary = metrics.chartPoolAddress ?? metrics.poolAddress ?? null;
        setPool(primary);
        setPoolFallbackAddresses((metrics.chartPoolCandidates ?? []).filter((address) => address !== primary));
      })
      .catch(() => {
        if (!active) return;
        setPool(null);
        setPoolFallbackAddresses([]);
      })
      .finally(() => active && setPoolResolved(true));
    return () => { active = false; };
  }, [holding.chain, holding.address]);

  const state = useLongTermPlan({ holding, allHoldings: holdings, poolAddress: pool, poolFallbackAddresses, priceUsd: holding.priceUsd ?? 0, walletDataComplete });
  const progressKey = state.progressKey;
  useEffect(() => {
    const price = holding.priceUsd ?? 0;
    if (!state.levels || !(price > 0)) return;
    if (price < state.levels.average) onResetSells(progressKey);
    else if (price >= state.levels.sell[0].price) onResetBuys(progressKey);
  }, [holding.priceUsd, onResetBuys, onResetSells, state.levels?.average, state.levels?.computedAt, state.levels?.sell[0]?.price, progressKey]);

  if (!walletDataComplete) return null;
  if (!poolResolved || !state.trend) return <p className="text-xs text-slate-500">{label} : historique en cours de lecture…</p>;
  if (state.trend === 'inconnue') return <p className="text-xs text-amber-700 dark:text-amber-300">{label} : historique de tendance indisponible, aucun montant proposé.</p>;

  const reached = reachedProfitLevels(state.levels, holding.priceUsd ?? 0);
  if (reached.length > 0 && state.levels) {
    return <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-3 space-y-1.5">
      <p className="text-xs font-semibold text-slate-900 dark:text-white">{label} · palier(s) de prise de profit atteint(s)</p>
      <p className="text-[11px] text-slate-600 dark:text-slate-300">Un palier de vente atteint passe avant un achat de rééquilibrage; les deux actions ne sont jamais proposées ensemble.</p>
      {reached.map((level) => {
        const id = makeCycleSellStepId(progressKey, state.levels!.computedAt, level.higherPct);
        const done = progress[id];
        const amountUsd = positionUsd * level.sellPct / 100;
        return <div key={id} className="flex flex-wrap items-center justify-between gap-2 text-xs">
          <span className={done ? 'text-slate-500 line-through' : 'text-slate-700 dark:text-slate-200'}>
            Vendre {level.sellPct} % · {formatUsd(amountUsd)} · {totalUsd > 0 ? `${(amountUsd / totalUsd * 100).toFixed(2)} % du portefeuille` : 'part du portefeuille indisponible'} · seuil {formatTokenPrice(level.price)}
            {done ? ` · fait le ${new Date(done.completedAt).toLocaleDateString('fr-FR')}` : ''}
          </span>
          <button type="button" onClick={() => onToggle(id)} className="shrink-0 rounded border border-slate-300 dark:border-slate-700 px-2 py-1 underline cursor-pointer">{done ? 'Annuler' : 'C’est fait'}</button>
        </div>;
      })}
    </div>;
  }

  const plan = state.plan;
  if (!plan || !['RENFORCER', 'ALLÉGER'].includes(plan.action) || plan.trancheUsd <= 0) {
    return <p className="text-xs text-slate-600 dark:text-slate-300">{label} : rien à faire aujourd’hui ({plan?.action === 'ATTENDRE' ? 'conditions non réunies' : 'dans la marge cible'}).</p>;
  }
  const step = state.steps[0];
  if (!step || step.months !== 0 || step.priceUsd !== null) return <p className="text-xs text-slate-600 dark:text-slate-300">{label} : aucun palier prévu maintenant.</p>;
  const id = makePlanStepId({ tokenKey: progressKey, action: plan.action, bucket: plan.bucket, targetPct: plan.targetPct, trancheUsd: plan.trancheUsd, gapUsd: plan.gapUsd, step: step.months });
  const done = progress[id];
  const action = plan.action === 'RENFORCER' ? 'Acheter' : 'Vendre';
  return <div className="rounded-lg border border-slate-200/80 dark:border-slate-800 p-3 flex flex-wrap items-center justify-between gap-2 text-xs">
    <span className={done ? 'text-slate-500 line-through' : 'text-slate-700 dark:text-slate-200'}>
      {label} · {action} {formatUsd(step.amountUsd)} · {totalUsd > 0 ? `${(step.amountUsd / totalUsd * 100).toFixed(2)} % du portefeuille` : 'part du portefeuille indisponible'}
      {done ? ` · fait le ${new Date(done.completedAt).toLocaleDateString('fr-FR')}` : ''}
    </span>
    <button type="button" onClick={() => onToggle(id)} className="shrink-0 rounded border border-slate-300 dark:border-slate-700 px-2 py-1 underline cursor-pointer">{done ? 'Annuler' : 'C’est fait'}</button>
  </div>;
}
