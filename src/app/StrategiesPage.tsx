import { useState } from 'react';
import { ArrowDownRight, ArrowUpRight, ChartNoAxesCombined, RotateCw } from 'lucide-react';
import type { ChartPoint } from '../services/analysis/cycleLevels';
import { loadSellPcts } from '../services/analysis/cycleLevels';
import { compareCycleStrategies, type StrategyComparison } from '../services/analysis/ruleBacktest';
import { formatPercent, formatTokenAmount, formatTokenPrice, formatUsd } from '../utils/format';

const ASSETS = [
  { coinId: 'bitcoin', symbol: 'BTC', name: 'Bitcoin' },
  { coinId: 'ethereum', symbol: 'ETH', name: 'Ethereum' },
  { coinId: 'solana', symbol: 'SOL', name: 'Solana' },
] as const;
const COMPARISON_START_USD = 100;

interface AssetRow {
  symbol: string;
  name: string;
  result: StrategyComparison | null;
  error?: string;
}

function month(seconds: number): string {
  return new Date(seconds * 1000).toLocaleDateString('fr-FR', { month: 'short', year: 'numeric' });
}

async function compareAsset(asset: (typeof ASSETS)[number], sellPcts: number[]): Promise<AssetRow> {
  try {
    const response = await fetch('/api/market/coinstats/chart', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ coinId: asset.coinId }),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) throw new Error(payload?.error || 'Historique CoinStats indisponible.');
    const result = compareCycleStrategies((payload?.points ?? []) as ChartPoint[], COMPARISON_START_USD, sellPcts);
    return result
      ? { symbol: asset.symbol, name: asset.name, result }
      : { symbol: asset.symbol, name: asset.name, result: null, error: 'Historique trop court pour calculer ces stratégies.' };
  } catch (error) {
    return {
      symbol: asset.symbol,
      name: asset.name,
      result: null,
      error: error instanceof Error ? error.message : 'Historique indisponible.',
    };
  }
}

function OutcomeValue({ value }: { value: number }) {
  const isPositive = value >= COMPARISON_START_USD;
  const Icon = isPositive ? ArrowUpRight : ArrowDownRight;
  return <span className={`inline-flex items-center gap-0.5 font-mono text-xs font-semibold ${isPositive ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
    <Icon className="h-3.5 w-3.5" /> {formatUsd(value)} <span className="text-[10px] font-medium">({formatPercent((value / COMPARISON_START_USD - 1) * 100)})</span>
  </span>;
}

export function StrategiesPage() {
  const [rows, setRows] = useState<AssetRow[] | null>(null);
  const [busy, setBusy] = useState(false);
  const sellPcts = loadSellPcts();

  const compare = async () => {
    setBusy(true);
    const results = await Promise.all(ASSETS.map((asset) => compareAsset(asset, sellPcts)));
    setRows(results);
    setBusy(false);
  };

  return <div className="space-y-5">
    <header>
      <h1 className="text-lg font-semibold text-slate-900 dark:text-white">Comparatif de stratégies</h1>
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Que seraient devenus {formatUsd(COMPARISON_START_USD)} sur BTC, ETH ou SOL avec différentes règles d’achat et de vente ?</p>
    </header>

    <section className="glass-panel rounded-xl p-4 sm:p-5 space-y-3">
      <div className="flex items-start gap-3">
        <div className="rounded-lg bg-blue-500/10 p-2.5 text-blue-600 dark:text-blue-400"><ChartNoAxesCombined className="h-4 w-4" /></div>
        <div className="min-w-0">
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Six façons d’utiliser le même capital de départ</h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">Achat unique, DCA mensuel ou achats étagés dans des zones basses historiques; chacun peut être comparé avec ou sans prises de profit.</p>
          <p className="mt-1 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">Les zones basses et hautes sont des seuils statistiques calculés uniquement avec les cours déjà connus : 30e et 15e percentiles du ratio cours/moyenne glissante pour les achats; 80e, 90e et 97e percentiles pour les ventes. Les achats étagés investissent 20 % au départ puis 40 % à chaque seuil bas. Les ventes utilisent tes pourcentages configurés ({sellPcts.join(' % / ')} %).</p>
        </div>
      </div>
      <button type="button" onClick={compare} disabled={busy} className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50 cursor-pointer">
        <RotateCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
        {busy ? 'Calcul des historiques…' : 'Comparer sur l’historique'}
      </button>
    </section>

    {rows && <section className="grid grid-cols-1 gap-3 xl:grid-cols-3">
      {rows.map((row) => {
        const result = row.result;
        const bestValue = result ? Math.max(...result.outcomes.map((outcome) => outcome.finalUsd)) : 0;
        const best = result?.outcomes.find((outcome) => outcome.finalUsd === bestValue);
        return <article key={row.symbol} className="glass-panel min-w-0 rounded-xl p-4 space-y-3">
          <header className="flex items-start justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">{row.symbol} <span className="text-xs font-normal text-slate-500">{row.name}</span></h2>
              {result && <p className="mt-0.5 text-[11px] text-slate-500">Période commune : {month(result.from)} → {month(result.to)}</p>}
            </div>
            {best && <span className="shrink-0 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">Meilleur passé</span>}
          </header>
          {!result ? <p className="rounded-lg bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">{row.error}</p> : <>
            <div className="space-y-2">
              {[...result.outcomes].sort((a, b) => b.finalUsd - a.finalUsd).map((outcome) => {
                const isBest = outcome.id === best?.id;
                const barWidth = bestValue > 0 ? Math.max(2, outcome.finalUsd / bestValue * 100) : 0;
                return <div key={outcome.id} className={`min-w-0 rounded-lg border p-3 ${isBest ? 'border-emerald-500/30 bg-emerald-500/5' : 'border-slate-200/70 bg-slate-50 dark:border-slate-800 dark:bg-slate-900/60'}`}>
                  <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                    <p className="text-xs font-semibold text-slate-900 dark:text-white">{outcome.label}</p>
                    <OutcomeValue value={outcome.finalUsd} />
                  </div>
                  <p className="mt-1 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">{outcome.description}</p>
                  <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800" aria-label={`Résultat relatif : ${Math.round(barWidth)} % du meilleur`}>
                    <div className={`h-full rounded-full ${isBest ? 'bg-emerald-500' : 'bg-blue-500'}`} style={{ width: `${barWidth}%` }} />
                  </div>
                  <p className="mt-2 text-[11px] leading-relaxed text-slate-500">{outcome.buys} achat{outcome.buys > 1 ? 's' : ''} · {outcome.sells} vente{outcome.sells > 1 ? 's' : ''} · {formatUsd(outcome.cashUsd)} en espèces · baisse max {Math.round(outcome.maxDrawdownPct)} %</p>
                  <details className="mt-3 border-t border-slate-200/70 pt-2.5 dark:border-slate-800">
                    <summary className="cursor-pointer list-none text-xs font-semibold text-blue-600 marker:hidden dark:text-blue-400">Détail des opérations <span className="ml-1 font-normal text-slate-500">({outcome.trades.length})</span></summary>
                    {outcome.trades.length === 0 ? <p className="mt-3 rounded-lg bg-slate-100 p-3 text-xs text-slate-500 dark:bg-slate-950/70">Aucune opération déclenchée sur cette période.</p> : <ol className="mt-3 max-h-80 space-y-2 overflow-y-auto pr-1">
                      {outcome.trades.map((trade, index) => <li key={`${trade.time}-${trade.action}-${index}`} className="rounded-lg border border-slate-200 bg-white/70 p-3 dark:border-slate-800 dark:bg-slate-950/70">
                        <div className="flex flex-wrap items-center justify-between gap-2">
                          <time className="text-xs font-medium text-slate-700 dark:text-slate-200">{new Date(trade.time * 1000).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })}</time>
                          <span className={`rounded-full px-2 py-0.5 text-[11px] font-semibold ${trade.action === 'achat' ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'bg-amber-500/10 text-amber-700 dark:text-amber-300'}`}>{trade.action === 'achat' ? 'ACHAT' : 'VENTE'}</span>
                        </div>
                        <div className="mt-2 grid grid-cols-2 gap-2">
                          <div className="min-w-0 rounded-md bg-slate-100/80 px-2.5 py-2 dark:bg-slate-900">
                            <span className="block text-[10px] text-slate-500">Prix simulé</span>
                            <span className="mt-0.5 block truncate font-mono text-xs font-semibold text-slate-800 dark:text-slate-100">{formatTokenPrice(trade.priceUsd)}</span>
                          </div>
                          <div className="min-w-0 rounded-md bg-slate-100/80 px-2.5 py-2 dark:bg-slate-900">
                            <span className="block text-[10px] text-slate-500">{trade.action === 'achat' ? 'Investi' : 'Encaissé'}</span>
                            <span className="mt-0.5 block truncate font-mono text-xs font-semibold text-slate-800 dark:text-slate-100">{formatUsd(trade.amountUsd)}</span>
                          </div>
                        </div>
                        <p className="mt-2 text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">Quantité : <span className="font-mono font-medium">{formatTokenAmount(trade.units)}</span> unités{trade.triggerPriceUsd !== null && <> · Seuil : <span className="font-mono font-medium">{formatTokenPrice(trade.triggerPriceUsd)}</span></>}</p>
                        <p className="mt-1 text-[11px] leading-relaxed text-slate-500">{trade.reason}</p>
                      </li>)}
                    </ol>}
                  </details>
                </div>;
              })}
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-300">Montant final le plus élevé : <strong>{best?.label}</strong> ({formatUsd(best?.finalUsd)}).</p>
          </>}
        </article>;
      })}
    </section>}

    <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">Les règles sont rejouées sur les clôtures hebdomadaires et sur la même période pour les six variantes d’un actif. Les prix et dates détaillés sont les points hebdomadaires retenus par la simulation, pas des exécutions intrajournalières. Aucune règle ne peut savoir à l’avance où sera le vrai sommet. Frais, impôts, spreads et slippage exclus; les résultats passés ne garantissent pas ceux à venir. Simulation uniquement, aucun ordre n’est passé.</p>
  </div>;
}
