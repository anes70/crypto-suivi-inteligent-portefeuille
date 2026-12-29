import { useEffect, useState } from 'react';
import { fetchGeckoTerminalOhlcv } from '../services/onchain/marketMetrics';
import {
  areValidTargets, bucketValues, buildLongTermPlan, canCalculateLongTermPlan, BUCKETS, BUCKET_LABELS,
  dailyTrend, loadTargets, longTermLevels, planSteps, saveTargets, type Targets, type Trend,
} from '../services/portfolio/longTermPlan';
import { areValidSellPcts, getSafeBuyZone, loadCycleLevels, loadSellPcts, saveSellPcts, type CycleLevels } from '../services/analysis/cycleLevels';
import { RuleBacktestCard } from './RuleBacktestCard';
import { getAssetFamily, sumFamilyValueUsd } from '../services/portfolio/assetFamily';
import type { OhlcvCandle } from '../types/onchain';
import type { TokenHolding } from '../types/portfolio';
import { formatTokenPrice, formatUsd } from '../utils/format';
import { clearActionProgress, clearSellProgress, loadPlanProgress, makeCycleSellStepId, makePlanStepId, progressTokenKey as getProgressTokenKey, savePlanProgress, togglePlanStep } from '../services/portfolio/planProgress';

interface Input {
  holding: TokenHolding;
  allHoldings: TokenHolding[];
  poolAddress: string | null;
  poolFallbackAddresses?: string[];
  priceUsd: number;
  walletDataComplete: boolean;
}

const COLORS = {
  RENFORCER: 'border-emerald-500/40 text-emerald-600 dark:text-emerald-400',
  'ALLÉGER': 'border-rose-500/40 text-rose-600 dark:text-rose-400',
  CONSERVER: 'border-blue-500/40 text-blue-600 dark:text-blue-400',
  ATTENDRE: 'border-amber-500/40 text-amber-600 dark:text-amber-400',
};
const EMPTY_POOL_ADDRESSES: string[] = [];

export function useLongTermPlan({ holding, allHoldings, poolAddress, poolFallbackAddresses = EMPTY_POOL_ADDRESSES, priceUsd, walletDataComplete }: Input) {
  const [targets, setTargets] = useState<Targets>(loadTargets);
  const [draft, setDraft] = useState<Targets>(targets);
  const [trend, setTrend] = useState<Trend | null>(null);
  const [candles, setCandles] = useState<OhlcvCandle[]>([]);

  useEffect(() => {
    let active = true;
    setTrend(null);
    setCandles([]);
    const candidates = [...new Set([poolAddress, ...poolFallbackAddresses].filter((address): address is string => Boolean(address)))];
    if (candidates.length === 0) {
      setTrend('inconnue');
      return;
    }
    const loadHistory = async () => {
      let bestHistory: OhlcvCandle[] = [];
      for (const candidate of candidates) {
        try {
          const list = await fetchGeckoTerminalOhlcv({ chain: holding.chain, poolAddress: candidate, tokenAddress: holding.address, timeframe: 'day', aggregate: 1, limit: 220 });
          if (!active) return;
          if (list.length > bestHistory.length) bestHistory = list;
          if (dailyTrend(list) !== 'inconnue') {
            setCandles(list);
            setTrend(dailyTrend(list));
            return;
          }
        } catch {
          // A different pool for the same token may have usable history.
        }
      }
      if (active) {
        setCandles(bestHistory);
        setTrend('inconnue');
      }
    };
    void loadHistory();
    return () => { active = false; };
  }, [holding.chain, holding.address, poolAddress, poolFallbackAddresses]);

  const { values, totalUsd } = bucketValues(allHoldings);
  const rawPlan = canCalculateLongTermPlan(walletDataComplete) && trend
    ? buildLongTermPlan({ holding, holdings: allHoldings, targets, trend })
    : null;

  const coinId = rawPlan ? ({ BTC: 'bitcoin', ETH: 'ethereum', SOL: 'solana', OTHER: null } as const)[rawPlan.bucket] : null;
  const tokenKey = `${holding.chain}:${holding.address}`;
  const progressKey = getProgressTokenKey(holding);
  const [cycle, setCycle] = useState<{ key: string; levels: CycleLevels | null; error: string | null } | null>(null);
  const [refresh, setRefresh] = useState(0);
  const hasPrice = priceUsd > 0;
  const [sellPcts, setSellPcts] = useState<number[]>(loadSellPcts);
  const applySellPct = (index: number, value: number) => {
    const next = sellPcts.map((pct, i) => (i === index ? value : pct));
    setSellPcts(next);
    if (areValidSellPcts(next)) saveSellPcts(next);
  };
  useEffect(() => {
    if (!coinId || !hasPrice) return;
    let active = true;
    setCycle(null);
    loadCycleLevels(tokenKey, coinId, priceUsd, refresh > 0)
      .then((levels) => active && setCycle({ key: tokenKey, levels, error: null }))
      .catch((e: Error) => active && setCycle({ key: tokenKey, levels: null, error: e.message }));
    return () => { active = false; };
    // Le prix n'est pas une dépendance : les paliers restent figés.
  }, [tokenKey, coinId, hasPrice, refresh]);
  const current = coinId && cycle?.key === tokenKey ? cycle : null;
  const loaded = current?.levels ?? null;
  // Les prix viennent de l'historique ; les pourcentages à vendre sont les tiens.
  const levels = loaded && areValidSellPcts(sellPcts)
    ? { ...loaded, sell: loaded.sell.map((level, i) => ({ ...level, sellPct: sellPcts[i] })) }
    : loaded;

  const safeBuyZone = levels ? getSafeBuyZone(levels.buy, levels.buy[1] ?? null, priceUsd) : null;
  // Ne jamais proposer d'acheter à un prix où le plan prend déjà des profits.
  // Un prix très bas ne bloque pas les achats : le plan long terme achète par paliers pendant les baisses.
  const plan = rawPlan && rawPlan.action === 'RENFORCER' && levels && priceUsd >= levels.sell[0].price
    ? { ...rawPlan, action: 'ATTENDRE' as const, trancheUsd: 0, gapUsd: 0, tranches: 0, reasons: ['Le prix est dans la zone de prise de profit : on n’achète pas ici.'] }
    : rawPlan;
  const baseSteps = plan ? planSteps(plan, priceUsd, candles) : [];
  const buyBelow = levels?.buy.filter((price) => price < priceUsd) ?? [];
  const steps = plan?.action === 'RENFORCER' && levels
    ? baseSteps.map((step, i) => ({ ...step, priceUsd: i === 0 ? null : buyBelow[i - 1] ?? null }))
    : baseSteps;
  const { supports, resistances } = longTermLevels(candles, priceUsd);
  const exitLevel = plan && plan.bucket === 'OTHER' ? supports[0] : undefined;
  const family = getAssetFamily(holding);
  const positionUsd = family
    ? sumFamilyValueUsd(allHoldings, family)
    : allHoldings.filter((h) => h.chain === holding.chain && h.address === holding.address)
      .reduce((sum, h) => sum + (h.valueUsd || 0), 0);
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

  return {
    tokenKey, progressKey, targets, draft, apply, useCurrent, draftTotal, trend, plan, steps, levels,
    levelsError: current?.error ?? null, levelsLoading: Boolean(coinId) && !current, recalculate: () => setRefresh((n) => n + 1), sellPcts, applySellPct,
    exitLevel, supports, resistances, totalUsd, positionUsd, safeBuyZone,
  };
}

interface Props {
  state: ReturnType<typeof useLongTermPlan>;
  priceUsd: number;
  walletDataComplete: boolean;
  unpricedTokenCount: number;
  missingAvgPrice: boolean;
  onGoToPnl: () => void;
}

export function LongTermPlanCard({ state, priceUsd, walletDataComplete, unpricedTokenCount, missingAvgPrice, onGoToPnl }: Props) {
  const [progress, setProgress] = useState(loadPlanProgress);
  const toggleStep = (id: string) => setProgress((current) => {
    const next = togglePlanStep(current, id);
    savePlanProgress(next);
    return next;
  });
  const { tokenKey, progressKey, targets, draft, apply, useCurrent, draftTotal, trend, plan, steps, levels, levelsError, levelsLoading, recalculate, sellPcts, applySellPct, exitLevel, totalUsd, positionUsd, safeBuyZone } = state;
  useEffect(() => {
    if (!levels || !(priceUsd > 0) || priceUsd >= levels.average) return;
    setProgress((current) => {
      const next = clearSellProgress(current, progressKey);
      if (next !== current) savePlanProgress(next);
      return next;
    });
  }, [levels?.computedAt, levels?.average, priceUsd, progressKey]);
  useEffect(() => {
    if (!levels || !(priceUsd > 0) || priceUsd < levels.sell[0].price) return;
    setProgress((current) => {
      const next = clearActionProgress(current, progressKey, 'RENFORCER');
      if (next !== current) savePlanProgress(next);
      return next;
    });
  }, [levels?.computedAt, levels?.sell[0]?.price, priceUsd, progressKey]);
  const selling = plan?.action === 'ALLÉGER';
  const status = !plan
    ? 'DONNÉES INSUFFISANTES'
    : selling ? 'ALLÉGEMENT CONSEILLÉ' : plan.action === 'RENFORCER' ? 'RENFORCEMENT POSSIBLE' : 'PAS DE RENFORCEMENT';
  const tiles = plan ? [
    ['Poids actuel', `${plan.currentPct.toFixed(1)} %`, `visé : ${plan.targetPct} %`],
    [selling ? 'Vente suggérée' : 'Achat suggéré', totalUsd > 0 ? `${((plan.trancheUsd / totalUsd) * 100).toFixed(2)} % du portefeuille` : '—', 'maintenant'],
    ['Équivalent indicatif', formatUsd(plan.trancheUsd), 'maintenant'],
    ['Total à terme', formatUsd(plan.gapUsd), plan.tranches ? `en ${steps.length} fois` : 'aucun ordre'],
  ] : [];

  return (
    <section className="glass-panel rounded-xl p-5 space-y-3">
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <h3 className="text-sm font-semibold text-slate-900 dark:text-white">Compatibilité avec ton portefeuille · long terme</h3>
        <span className={`text-xs font-semibold ${plan?.action === 'RENFORCER' ? 'text-emerald-600 dark:text-emerald-400' : 'text-amber-600 dark:text-amber-400'}`}>{status}</span>
      </div>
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
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 xl:grid-cols-4 gap-2">
            {tiles.map(([label, main, detail]) => (
              <div key={label} className="rounded-lg bg-slate-50 dark:bg-slate-900/60 border border-slate-200/80 dark:border-slate-800/80 p-3">
                <p className="text-[11px] text-slate-500 dark:text-slate-400">{label}</p>
                <p className="mt-1 font-mono text-lg font-semibold text-slate-900 dark:text-white tabular-nums">{main}</p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">{detail}</p>
              </div>
            ))}
          </div>
          {selling && (
            <div className="rounded-lg border border-rose-500/25 bg-rose-500/5 p-4 space-y-2">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <p className="text-xs font-semibold text-rose-700 dark:text-rose-300">Sortie conseillée de la position</p>
                  <p className="mt-1 text-[11px] text-slate-600 dark:text-slate-300">Pourcentage de ta position actuelle à vendre maintenant, pas du portefeuille total.</p>
                </div>
                <p className="font-mono text-2xl font-bold text-rose-700 dark:text-rose-300 tabular-nums">
                  {positionUsd > 0 ? `${Math.round((plan.trancheUsd / positionUsd) * 100)} %` : '—'}
                </p>
              </div>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                {[
                  ['Valeur actuelle de la position', positionUsd],
                  ['Montant indicatif à sortir', plan.trancheUsd],
                  ['Position restante estimée', Math.max(0, positionUsd - plan.trancheUsd)],
                ].map(([label, value]) => (
                  <div key={label} className="rounded-lg bg-white/70 dark:bg-slate-950/40 p-3">
                    <p className="text-[11px] text-slate-500 dark:text-slate-400">{label}</p>
                    <p className="mt-1 font-mono text-sm font-semibold text-slate-900 dark:text-white tabular-nums">{formatUsd(value as number)}</p>
                  </div>
                ))}
              </div>
            </div>
          )}
          {safeBuyZone?.belowDanger && plan.action === 'RENFORCER' && (
            <p className="rounded-lg border border-amber-500/30 bg-amber-500/5 px-3 py-2 text-xs text-amber-700 dark:text-amber-300">
              Le prix est sous sa zone basse habituelle. Le plan continue d’acheter par paliers, mais le prix peut encore baisser.
            </p>
          )}
          {steps.length > 0 && (
            <div className="space-y-1">
              <p className="text-xs font-semibold text-slate-900 dark:text-white">{plan.action === 'RENFORCER' ? 'Quand acheter' : 'Quand vendre'}</p>
              {steps.map((step) => (
                <div key={step.months} className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-600 dark:text-slate-300">
                  {(() => {
                    const id = makePlanStepId({ tokenKey: progressKey, action: plan.action, bucket: plan.bucket, targetPct: plan.targetPct, trancheUsd: plan.trancheUsd, gapUsd: plan.gapUsd, step: step.months });
                    const done = progress[id];
                    return <>
                  <span className={done ? 'font-mono line-through opacity-60' : 'font-mono font-semibold'}>{formatUsd(step.amountUsd)}{' '}
                  {step.months === 0
                    ? `maintenant (prix ${formatTokenPrice(priceUsd)})`
                    : step.priceUsd !== null
                      ? `si le prix ${plan.action === 'RENFORCER' ? 'descend' : 'monte'} à ${formatTokenPrice(step.priceUsd)}, sinon dans ${step.months} mois`
                      : `dans ${step.months} mois`}{done ? ` · fait le ${new Date(done.completedAt).toLocaleDateString('fr-FR')}` : ''}</span>
                  <button type="button" onClick={() => toggleStep(id)} className="shrink-0 rounded border border-slate-300 dark:border-slate-700 px-2 py-1 underline cursor-pointer">{done ? 'Annuler' : 'C’est fait'}</button>
                    </>;
                  })()}
                </div>
              ))}
            </div>
          )}
          {levelsLoading && <p role="status" className="text-xs text-slate-500">Calcul des paliers sur l’historique complet…</p>}
          {levelsError && <p className="text-xs text-amber-600 dark:text-amber-400">Paliers de prise de profit indisponibles : {levelsError}</p>}
          {levels && (
            <div className="rounded-lg border border-emerald-500/25 bg-emerald-500/5 p-3 space-y-1.5">
              <p className="text-xs font-semibold text-slate-900 dark:text-white">Prises de profit sur cette position</p>
              {levels.sell.map((level) => (
                <div key={level.higherPct} className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-700 dark:text-slate-200">
                  {(() => {
                    const id = makeCycleSellStepId(progressKey, levels.computedAt, level.higherPct);
                    const done = progress[id];
                    return <>
                  <span className={done ? 'line-through opacity-60' : ''}>À <span className="font-mono font-semibold">{formatTokenPrice(level.price)}</span> : vendre {level.sellPct} % (environ {formatUsd(positionUsd * level.sellPct / 100)}){priceUsd >= level.price ? ' · atteint' : ''}{done ? ` · fait le ${new Date(done.completedAt).toLocaleDateString('fr-FR')}` : ''}
                  <span className="block text-[11px] text-slate-500 dark:text-slate-400">Sur {levels.years} ans, le prix n’a été plus haut, comparé à sa moyenne, qu’environ {level.higherPct} % du temps.</span>
                  </span>
                  <button type="button" onClick={() => toggleStep(id)} className="shrink-0 rounded border border-slate-300 dark:border-slate-700 px-2 py-1 underline cursor-pointer">{done ? 'Annuler' : 'C’est fait'}</button>
                    </>;
                  })()}
                </div>
              ))}
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Moyenne 200 jours : {formatTokenPrice(levels.average)}. Paliers figés depuis le {new Date(levels.computedAt).toLocaleDateString('fr-FR')}, pour 30 jours.{' '}
                <button type="button" onClick={recalculate} className="underline cursor-pointer">Recalculer</button>
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">Ce sont des fréquences passées, pas une prévision : ces prix peuvent ne jamais être atteints.</p>
            </div>
          )}
          {levels && <RuleBacktestCard sellPcts={sellPcts.every(Number.isFinite) && areValidSellPcts(sellPcts) ? sellPcts : levels.sell.map((level) => level.sellPct)} />}
          {plan.bucket !== 'OTHER' ? (
            <p className="text-xs text-slate-600 dark:text-slate-300">
              <strong>Pas de stop-loss dans ce plan :</strong> sur {BUCKET_LABELS[plan.bucket]}, une baisse sert à acheter par paliers. La perte peut s’aggraver : n’investis que ce que tu peux garder des années.
            </p>
          ) : exitLevel !== undefined && (
            <p className="text-xs text-slate-600 dark:text-slate-300">
              <strong>Seuil de sortie :</strong> si le prix passe sous <span className="font-mono">{formatTokenPrice(exitLevel)}</span>, un grand support est cassé : n’achète plus et réévalue la position.
            </p>
          )}
          {plan.reasons.map((reason) => (
            <p key={reason} className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">{reason}</p>
          ))}
          {unpricedTokenCount > 0 && (
            <p className="text-[11px] text-amber-600 dark:text-amber-400">{unpricedTokenCount} actif(s) sans prix ne sont pas comptés dans ce calcul.</p>
          )}
        </>
      )}
      {missingAvgPrice && (
        <div className="rounded-lg border border-amber-500/25 bg-amber-500/5 p-3 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
          <p className="text-xs text-slate-700 dark:text-slate-200">PMA manquant : le PnL et le ROI de ta position ne sont pas calculables.</p>
          <button type="button" onClick={onGoToPnl} className="text-xs font-semibold text-amber-700 dark:text-amber-300 underline underline-offset-2 whitespace-nowrap cursor-pointer">Compléter le PMA</button>
        </div>
      )}
      <div className="rounded-lg border border-blue-500/25 bg-blue-500/5 p-3 space-y-3 text-xs text-slate-600 dark:text-slate-300">
        <p className="font-semibold text-slate-900 dark:text-white">Mes pourcentages (modifiables)</p>
        <div>
          <p className="mb-1.5">Répartition visée de mon portefeuille</p>
          <div className="grid grid-cols-4 gap-2">
            {BUCKETS.map((b) => (
              <label key={b} className="space-y-1">
                <span className="block truncate text-[11px] text-slate-500">{b === 'OTHER' ? 'Autres' : b} %</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={100}
                  placeholder="0"
                  value={draft[b] || ''}
                  onChange={(event) => apply({ ...draft, [b]: Number(event.target.value) })}
                  className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-2 font-mono text-sm"
                />
              </label>
            ))}
          </div>
          <p className={`mt-1.5 ${Math.abs(draftTotal - 100) >= 0.01 ? 'text-amber-600 dark:text-amber-400' : 'text-emerald-600 dark:text-emerald-400'}`}>
            {Math.abs(draftTotal - 100) >= 0.01 ? `Total : ${draftTotal} %. Il doit faire 100 % pour être enregistré.` : 'Total : 100 %, enregistré.'}
          </p>
          <button type="button" onClick={useCurrent} className="mt-1 underline cursor-pointer">Partir de ma répartition actuelle</button>
        </div>
        <div>
          <p className="mb-1.5">Part de la position à vendre à chaque palier (BTC, ETH, SOL)</p>
          <div className="grid grid-cols-3 gap-2">
            {sellPcts.map((pct, index) => (
              <label key={index} className="space-y-1">
                <span className="block text-[11px] text-slate-500">Palier {index + 1} %</span>
                <input
                  type="number"
                  inputMode="numeric"
                  min={0}
                  max={100}
                  placeholder="0"
                  value={pct || ''}
                  onChange={(event) => applySellPct(index, Number(event.target.value))}
                  className="w-full rounded-md border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-950 px-2 py-2 font-mono text-sm"
                />
              </label>
            ))}
          </div>
          {!areValidSellPcts(sellPcts) && (
            <p className="mt-1.5 text-amber-600 dark:text-amber-400">Les trois paliers ne doivent pas dépasser 100 % au total.</p>
          )}
        </div>
      </div>
      <p className="text-[10px] leading-relaxed text-slate-400">Calcul à valeur de portefeuille constante, hors stablecoins. Aide à la décision, pas un conseil financier ; aucun ordre n’est passé.</p>
    </section>
  );
}
