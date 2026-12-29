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
type Asset = (typeof ASSETS)[number];

interface AssetResult {
  asset: Asset;
  result: StrategyComparison | null;
  error?: string;
}

function month(seconds: number): string {
  return new Date(seconds * 1000).toLocaleDateString('fr-FR', { month: 'short', year: 'numeric' });
}

async function compareAsset(asset: Asset, sellPcts: number[]): Promise<AssetResult> {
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
      ? { asset, result }
      : { asset, result: null, error: 'Historique trop court pour calculer ces stratégies.' };
  } catch (error) {
    return {
      asset,
      result: null,
      error: error instanceof Error ? error.message : 'Historique indisponible.',
    };
  }
}

function OutcomeValue({ value }: { value: number }) {
  const isPositive = value >= COMPARISON_START_USD;
  const Icon = isPositive ? ArrowUpRight : ArrowDownRight;
  return <span className={`inline-flex items-center gap-1 font-mono text-sm font-semibold ${isPositive ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
    <Icon className="h-4 w-4" /> {formatUsd(value)} <span className="text-xs font-medium">({formatPercent((value / COMPARISON_START_USD - 1) * 100)})</span>
  </span>;
}

export function StrategiesPage() {
  const [selectedAsset, setSelectedAsset] = useState<Asset | null>(null);
  const [assetResult, setAssetResult] = useState<AssetResult | null>(null);
  const [busy, setBusy] = useState(false);
  const sellPcts = loadSellPcts();

  const compare = async () => {
    if (!selectedAsset) return;
    setBusy(true);
    setAssetResult(null);
    setAssetResult(await compareAsset(selectedAsset, sellPcts));
    setBusy(false);
  };

  const result = assetResult?.result ?? null;
  const bestValue = result ? Math.max(...result.outcomes.map((outcome) => outcome.finalUsd)) : 0;
  const best = result?.outcomes.find((outcome) => outcome.finalUsd === bestValue);

  return <div className="mx-auto w-full max-w-5xl space-y-5">
    <header>
      <h1 className="text-xl font-semibold text-slate-900 dark:text-white">Comparatif de stratégies</h1>
      <p className="mt-1 text-sm leading-relaxed text-slate-600 dark:text-slate-300">Choisis un seul actif. Le comparatif affichera uniquement cet actif, avec 100 $ de départ et les détails de chaque achat et vente.</p>
    </header>

    <section className="glass-panel rounded-xl p-4 sm:p-5">
      <h2 className="text-sm font-semibold text-slate-900 dark:text-white">1. Quel actif veux-tu comparer ?</h2>
      <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">Sélectionne BTC, ETH ou SOL avant de lancer le calcul. Un seul historique est chargé à la fois.</p>
      <div className="mt-4 grid grid-cols-1 gap-2 sm:grid-cols-3">
        {ASSETS.map((asset) => {
          const isSelected = selectedAsset?.coinId === asset.coinId;
          return <button
            key={asset.coinId}
            type="button"
            aria-pressed={isSelected}
            onClick={() => {
              setSelectedAsset(asset);
              setAssetResult(null);
            }}
            className={`rounded-xl border px-4 py-3 text-left transition-colors cursor-pointer ${isSelected ? 'border-blue-500 bg-blue-500/10 ring-1 ring-blue-500/40' : 'border-slate-200 bg-slate-50 hover:border-blue-400 dark:border-slate-800 dark:bg-slate-900/70 dark:hover:border-blue-500'}`}
          >
            <span className="block text-sm font-semibold text-slate-900 dark:text-white">{asset.symbol}</span>
            <span className="mt-0.5 block text-xs text-slate-500 dark:text-slate-400">{asset.name}</span>
            {isSelected && <span className="mt-2 block text-xs font-semibold text-blue-600 dark:text-blue-400">Actif choisi</span>}
          </button>;
        })}
      </div>

      <div className="mt-4 rounded-lg border border-slate-200 bg-slate-50 px-3 py-3 dark:border-slate-800 dark:bg-slate-900/70">
        <p className="text-sm font-semibold text-slate-900 dark:text-white">2. Lance le comparatif de {selectedAsset?.symbol ?? 'l’actif choisi'}</p>
        <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">Capital simulé : {formatUsd(COMPARISON_START_USD)}. Six règles seront comparées sur la même période historique.</p>
        <button type="button" onClick={compare} disabled={busy || !selectedAsset} className="mt-3 inline-flex min-h-10 items-center justify-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-sm font-semibold text-white hover:bg-blue-500 disabled:cursor-not-allowed disabled:opacity-50">
          <RotateCw className={`h-4 w-4 ${busy ? 'animate-spin' : ''}`} />
          {busy ? 'Calcul en cours…' : `Comparer ${selectedAsset?.symbol ?? 'cet actif'}`}
        </button>
      </div>
    </section>

    {!selectedAsset && <p className="rounded-xl border border-blue-500/20 bg-blue-500/5 p-4 text-sm text-slate-600 dark:text-slate-300">Aucun actif sélectionné. Choisis BTC, ETH ou SOL ci-dessus pour commencer.</p>}

    {assetResult && <section className="space-y-3" aria-live="polite">
      {!assetResult.result ? <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-800 dark:text-amber-200"><strong>{assetResult.asset.symbol} — calcul impossible</strong><p className="mt-1">{assetResult.error}</p></div> : <>
        <article className="glass-panel min-w-0 rounded-xl p-4 sm:p-5">
          <header className="flex flex-wrap items-start justify-between gap-3 border-b border-slate-200/70 pb-3 dark:border-slate-800">
            <div>
              <p className="text-xs font-medium text-blue-600 dark:text-blue-400">Actif sélectionné</p>
              <h2 className="mt-0.5 text-lg font-semibold text-slate-900 dark:text-white">{assetResult.asset.symbol} <span className="text-sm font-normal text-slate-500">{assetResult.asset.name}</span></h2>
              <p className="mt-1 text-xs text-slate-500">Période commune : {month(assetResult.result.from)} → {month(assetResult.result.to)}</p>
            </div>
            {best && <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-3 py-1.5 text-xs font-semibold text-emerald-700 dark:text-emerald-300">Meilleur résultat historique</span>}
          </header>

          <div className="mt-4 rounded-lg border border-blue-500/20 bg-blue-500/5 p-3 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            <div className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white"><ChartNoAxesCombined className="h-4 w-4 text-blue-500" /> Comment lire ce résultat</div>
            <p className="mt-1">Chaque variante commence avec {formatUsd(COMPARISON_START_USD)}. Les ventes partielles suivent tes réglages : {sellPcts.join(' % / ')} %. Les achats bas utilisent les 30e et 15e percentiles historiques du ratio cours/moyenne glissante; les prises de profit s’appuient sur les extensions historiques des 80e, 90e et 97e percentiles.</p>
            <p className="mt-1">Ouvre « Détail des opérations » pour voir la date, le prix hebdomadaire retenu, la quantité, le montant et, s’il y en a un, le seuil déclencheur.</p>
          </div>

          <div className="mt-4 space-y-3">
            {[...assetResult.result.outcomes].sort((a, b) => b.finalUsd - a.finalUsd).map((outcome) => {
              const isBest = outcome.id === best?.id;
              const barWidth = bestValue > 0 ? Math.max(2, outcome.finalUsd / bestValue * 100) : 0;
              return <div key={outcome.id} className={`min-w-0 rounded-xl border p-4 ${isBest ? 'border-emerald-500/30 bg-emerald-500/5' : 'border-slate-200/70 bg-slate-50 dark:border-slate-800 dark:bg-slate-900/60'}`}>
                <div className="flex flex-wrap items-start justify-between gap-x-3 gap-y-1">
                  <p className="text-sm font-semibold text-slate-900 dark:text-white">{outcome.label}</p>
                  <OutcomeValue value={outcome.finalUsd} />
                </div>
                <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">{outcome.description}</p>
                <div className="mt-3 h-2 overflow-hidden rounded-full bg-slate-200 dark:bg-slate-800" aria-label={`Résultat relatif : ${Math.round(barWidth)} % du meilleur`}>
                  <div className={`h-full rounded-full ${isBest ? 'bg-emerald-500' : 'bg-blue-500'}`} style={{ width: `${barWidth}%` }} />
                </div>
                <p className="mt-2 text-xs leading-relaxed text-slate-500">{outcome.buys} achat{outcome.buys > 1 ? 's' : ''} · {outcome.sells} vente{outcome.sells > 1 ? 's' : ''} · {formatUsd(outcome.cashUsd)} en espèces · baisse max {Math.round(outcome.maxDrawdownPct)} %</p>
                <details className="mt-3 border-t border-slate-200/70 pt-3 dark:border-slate-800">
                  <summary className="cursor-pointer list-none text-sm font-semibold text-blue-600 marker:hidden dark:text-blue-400">Détail des opérations <span className="ml-1 font-normal text-slate-500">({outcome.trades.length})</span></summary>
                  {outcome.trades.length === 0 ? <p className="mt-3 rounded-lg bg-slate-100 p-3 text-sm text-slate-500 dark:bg-slate-950/70">Aucune opération déclenchée sur cette période.</p> : <ol className="mt-3 max-h-96 space-y-2 overflow-y-auto pr-1">
                    {outcome.trades.map((trade, index) => <li key={`${trade.time}-${trade.action}-${index}`} className="rounded-lg border border-slate-200 bg-white/70 p-3 dark:border-slate-800 dark:bg-slate-950/70">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <time className="text-sm font-medium text-slate-700 dark:text-slate-200">{new Date(trade.time * 1000).toLocaleDateString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric' })}</time>
                        <span className={`rounded-full px-2.5 py-1 text-[11px] font-semibold ${trade.action === 'achat' ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300' : 'bg-amber-500/10 text-amber-700 dark:text-amber-300'}`}>{trade.action === 'achat' ? 'ACHAT' : 'VENTE'}</span>
                      </div>
                      <div className="mt-2 grid grid-cols-2 gap-2">
                        <div className="min-w-0 rounded-md bg-slate-100/80 px-3 py-2 dark:bg-slate-900"><span className="block text-[11px] text-slate-500">Prix simulé</span><span className="mt-0.5 block truncate font-mono text-sm font-semibold text-slate-800 dark:text-slate-100">{formatTokenPrice(trade.priceUsd)}</span></div>
                        <div className="min-w-0 rounded-md bg-slate-100/80 px-3 py-2 dark:bg-slate-900"><span className="block text-[11px] text-slate-500">{trade.action === 'achat' ? 'Montant investi' : 'Montant encaissé'}</span><span className="mt-0.5 block truncate font-mono text-sm font-semibold text-slate-800 dark:text-slate-100">{formatUsd(trade.amountUsd)}</span></div>
                      </div>
                      <p className="mt-2 text-xs leading-relaxed text-slate-600 dark:text-slate-300">Quantité : <span className="font-mono font-medium">{formatTokenAmount(trade.units)}</span> unités{trade.triggerPriceUsd !== null && <> · Seuil : <span className="font-mono font-medium">{formatTokenPrice(trade.triggerPriceUsd)}</span></>}</p>
                      <p className="mt-1 text-xs leading-relaxed text-slate-500">{trade.reason}</p>
                    </li>)}
                  </ol>}
                </details>
              </div>;
            })}
          </div>
          <p className="mt-4 rounded-lg bg-slate-100 p-3 text-xs text-slate-600 dark:bg-slate-900 dark:text-slate-300">Meilleur résultat historique : <strong>{best?.label}</strong> ({formatUsd(best?.finalUsd)}). Cela décrit seulement la période affichée; cela ne prédit pas la suite.</p>
        </article>
      </>}
    </section>}

    <p className="text-xs leading-relaxed text-slate-500 dark:text-slate-400">Les prix détaillés sont les clôtures hebdomadaires retenues par la simulation, pas des exécutions intrajournalières. Frais, impôts, spreads et slippage exclus. Résultats passés non prédictifs. Simulation uniquement : aucun ordre n’est passé.</p>
  </div>;
}
