import { useEffect, useState } from 'react';
import { fetchGeckoTerminalOhlcv } from '../services/onchain/marketMetrics';
import {
  areValidTargets, bucketValues, buildLongTermPlan, BUCKETS, BUCKET_LABELS,
  dailyTrend, loadTargets, saveTargets, type Targets, type Trend,
} from '../services/portfolio/longTermPlan';
import type { TokenHolding } from '../types/portfolio';
import { formatUsd } from '../utils/format';

interface Props {
  holding: TokenHolding;
  allHoldings: TokenHolding[];
  poolAddress: string | null;
  walletDataComplete: boolean;
  unpricedTokenCount: number;
}

const COLORS = {
  RENFORCER: 'border-emerald-500/40 text-emerald-600 dark:text-emerald-400',
  'ALLÉGER': 'border-rose-500/40 text-rose-600 dark:text-rose-400',
  CONSERVER: 'border-blue-500/40 text-blue-600 dark:text-blue-400',
  ATTENDRE: 'border-amber-500/40 text-amber-600 dark:text-amber-400',
};

export function LongTermPlanCard({ holding, allHoldings, poolAddress, walletDataComplete, unpricedTokenCount }: Props) {
  const [targets, setTargets] = useState<Targets>(loadTargets);
  const [draft, setDraft] = useState<Targets>(targets);
  const [trend, setTrend] = useState<Trend | null>(null);

  useEffect(() => {
    let active = true;
    setTrend(null);
    if (!poolAddress) {
      setTrend('inconnue');
      return;
    }
    fetchGeckoTerminalOhlcv({ chain: holding.chain, poolAddress, timeframe: 'day', aggregate: 1, limit: 220 })
      .then((candles) => active && setTrend(dailyTrend(candles)))
      .catch(() => active && setTrend('inconnue'));
    return () => { active = false; };
  }, [holding.chain, poolAddress]);

  const { values, totalUsd } = bucketValues(allHoldings);
  const plan = walletDataComplete && trend
    ? buildLongTermPlan({ holding, holdings: allHoldings, targets, trend })
    : null;
  const draftTotal = BUCKETS.reduce((sum, b) => sum + (draft[b] || 0), 0);

  const apply = (next: Targets) => {
    setDraft(next);
    if (!areValidTargets(next)) return;
    setTargets(next);
    saveTargets(next);
  };
  const useCurrent = () => {
    if (!(totalUsd > 0)) return;
    const btc = Math.round((values.BTC / totalUsd) * 100);
    const eth = Math.round((values.ETH / totalUsd) * 100);
    const sol = Math.round((values.SOL / totalUsd) * 100);
    apply({ BTC: btc, ETH: eth, SOL: sol, OTHER: Math.max(0, 100 - btc - eth - sol) });
  };

  return (
    <section className="glass-panel rounded-xl p-5 space-y-3">
      <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Ton plan long terme</h3>
      {!walletDataComplete ? (
        <p className="text-xs text-amber-600 dark:text-amber-400">Un wallet n’a pas pu être lu : aucun montant n’est calculé. Actualise ton portefeuille.</p>
      ) : !trend ? (
        <p role="status" className="text-xs text-slate-500">Lecture de la tendance sur plusieurs mois…</p>
      ) : !plan ? (
        <p className="text-xs text-slate-500 dark:text-slate-400">Pas de plan pour cet actif (stablecoin ou position introuvable).</p>
      ) : (
        <>
          <div className={`rounded-lg border px-4 py-3 ${COLORS[plan.action]}`}>
            <p className="font-mono text-2xl font-bold">{plan.action}</p>
            {plan.trancheUsd > 0 && (
              <p className="mt-1 text-sm text-slate-800 dark:text-slate-100">
                <strong className="font-mono">{formatUsd(plan.trancheUsd)}</strong> maintenant
                <span className="text-slate-500 dark:text-slate-400"> · {formatUsd(plan.gapUsd)} au total en {plan.tranches} fois</span>
              </p>
            )}
          </div>
          {plan.reasons.map((reason) => (
            <p key={reason} className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">{reason}</p>
          ))}
          {unpricedTokenCount > 0 && (
            <p className="text-[11px] text-amber-600 dark:text-amber-400">{unpricedTokenCount} actif(s) sans prix ne sont pas comptés dans ce calcul.</p>
          )}
        </>
      )}
      <details className="text-xs text-slate-600 dark:text-slate-300">
        <summary className="cursor-pointer font-medium">Ma répartition visée : {BUCKETS.map((b) => `${BUCKET_LABELS[b]} ${targets[b]} %`).join(' · ')}</summary>
        <div className="mt-3 grid grid-cols-4 gap-2">
          {BUCKETS.map((b) => (
            <label key={b} className="space-y-1">
              <span className="block truncate text-[11px] text-slate-500">{b === 'OTHER' ? 'Autres' : b} %</span>
              <input
                type="number"
                inputMode="numeric"
                min={0}
                max={100}
                value={draft[b]}
                onChange={(event) => apply({ ...draft, [b]: Number(event.target.value) })}
                className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-transparent px-2 py-1.5 font-mono"
              />
            </label>
          ))}
        </div>
        {Math.abs(draftTotal - 100) >= 0.01 && (
          <p className="mt-2 text-amber-600 dark:text-amber-400">Total : {draftTotal} %. Il doit faire 100 % pour être pris en compte.</p>
        )}
        <button type="button" onClick={useCurrent} className="mt-2 underline cursor-pointer">Partir de ma répartition actuelle</button>
      </details>
      <p className="text-[10px] leading-relaxed text-slate-400">Calcul à valeur de portefeuille constante, hors stablecoins. Aide à la décision, pas un conseil financier ; aucun ordre n’est passé.</p>
    </section>
  );
}
