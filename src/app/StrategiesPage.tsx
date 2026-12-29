import { useState } from 'react';
import { ArrowDownRight, ArrowUpRight, ChartNoAxesCombined, RotateCw } from 'lucide-react';
import type { ChartPoint } from '../services/analysis/cycleLevels';
import { backtestMonthlyDca, backtestSellRule, type DcaBacktestResult } from '../services/analysis/ruleBacktest';
import { loadSellPcts } from '../services/analysis/cycleLevels';
import { formatPercent, formatUsd } from '../utils/format';

const ASSETS = [
  { coinId: 'bitcoin', symbol: 'BTC', name: 'Bitcoin' },
  { coinId: 'ethereum', symbol: 'ETH', name: 'Ethereum' },
  { coinId: 'solana', symbol: 'SOL', name: 'Solana' },
] as const;
const STARTING_CAPITAL_USD = 100;

interface StrategyResult {
  symbol: string;
  name: string;
  from: number;
  to: number;
  holdUsd: number;
  dca: DcaBacktestResult;
  profitTakingUsd: number;
  sales: number;
  holdDrawdownPct: number;
  profitTakingDrawdownPct: number;
}

interface AssetRow {
  symbol: string;
  name: string;
  result: StrategyResult | null;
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
    const points = (payload?.points ?? []) as ChartPoint[];
    const rule = backtestSellRule(points, sellPcts, STARTING_CAPITAL_USD);
    if (!rule) return { symbol: asset.symbol, name: asset.name, result: null, error: 'Historique trop court pour comparer les trois stratégies.' };
    const dca = backtestMonthlyDca(points, STARTING_CAPITAL_USD, rule.from, rule.to);
    if (!dca) return { symbol: asset.symbol, name: asset.name, result: null, error: 'Historique insuffisant pour calculer le DCA.' };
    return {
      symbol: asset.symbol,
      name: asset.name,
      result: {
        symbol: asset.symbol,
        name: asset.name,
        from: rule.from,
        to: rule.to,
        holdUsd: rule.holdUsd,
        dca,
        profitTakingUsd: rule.ruleUsd,
        sales: rule.sales,
        holdDrawdownPct: rule.holdWorstDropPct,
        profitTakingDrawdownPct: rule.ruleWorstDropPct,
      },
    };
  } catch (error) {
    return {
      symbol: asset.symbol,
      name: asset.name,
      result: null,
      error: error instanceof Error ? error.message : 'Historique indisponible.',
    };
  }
}

function StrategyValue({ value, startingCapital }: { value: number; startingCapital: number }) {
  const isPositive = value >= startingCapital;
  const Icon = isPositive ? ArrowUpRight : ArrowDownRight;
  return <div className="flex items-center justify-between gap-3">
    <span className="font-mono font-semibold text-slate-900 dark:text-white">{formatUsd(value)}</span>
    <span className={`inline-flex items-center gap-0.5 font-mono text-[11px] ${isPositive ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
      <Icon className="h-3 w-3" /> {formatPercent((value / startingCapital - 1) * 100)}
    </span>
  </div>;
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
      <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">Sur le même historique, compare ce que seraient devenus 100 $ sur BTC, ETH et SOL.</p>
    </header>

    <section className="glass-panel rounded-xl p-4 sm:p-5 space-y-3">
      <div className="flex items-start gap-3">
        <div className="rounded-lg bg-blue-500/10 p-2.5 text-blue-600 dark:text-blue-400"><ChartNoAxesCombined className="h-4 w-4" /></div>
        <div>
          <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Trois méthodes, un même capital de départ</h2>
          <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">Achat unique puis conservation; achats mensuels répartis sur la période; ou vente d’une partie aux paliers historiques de prise de profit configurés dans Meridian ({sellPcts.join(' % / ')} %).</p>
        </div>
      </div>
      <button type="button" onClick={compare} disabled={busy} className="inline-flex items-center gap-2 rounded-lg bg-blue-600 px-4 py-2 text-xs font-semibold text-white hover:bg-blue-500 disabled:opacity-50 cursor-pointer">
        <RotateCw className={`h-3.5 w-3.5 ${busy ? 'animate-spin' : ''}`} />
        {busy ? 'Calcul des historiques…' : 'Comparer les stratégies'}
      </button>
    </section>

    {rows && <section className="grid grid-cols-1 gap-3 xl:grid-cols-3">
      {rows.map((row) => {
        const result = row.result;
        const best = result ? [
          { name: 'Achat unique · conserver', value: result.holdUsd },
          { name: 'DCA mensuel', value: result.dca.finalUsd },
          { name: 'Prises de profit', value: result.profitTakingUsd },
        ].sort((a, b) => b.value - a.value)[0] : null;
        return <article key={row.symbol} className="glass-panel rounded-xl p-4 space-y-3">
          <header className="flex items-start justify-between gap-2">
            <div>
              <h2 className="text-base font-semibold text-slate-900 dark:text-white">{row.symbol} <span className="text-xs font-normal text-slate-500">{row.name}</span></h2>
              {result && <p className="mt-0.5 text-[11px] text-slate-500">{month(result.from)} → {month(result.to)}</p>}
            </div>
            {best && <span className="rounded-full border border-emerald-500/30 bg-emerald-500/10 px-2 py-1 text-[10px] font-semibold text-emerald-700 dark:text-emerald-300">Meilleur résultat passé</span>}
          </header>
          {!result ? <p className="rounded-lg bg-amber-500/10 p-3 text-xs text-amber-700 dark:text-amber-300">{row.error}</p> : <>
            <div className="space-y-2">
              <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-900/60">
                <p className="mb-1 text-[11px] text-slate-500 dark:text-slate-400">Achat unique · conserver</p>
                <StrategyValue value={result.holdUsd} startingCapital={STARTING_CAPITAL_USD} />
              </div>
              <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-900/60">
                <p className="mb-1 text-[11px] text-slate-500 dark:text-slate-400">DCA mensuel · {result.dca.purchases} achats</p>
                <StrategyValue value={result.dca.finalUsd} startingCapital={STARTING_CAPITAL_USD} />
              </div>
              <div className="rounded-lg bg-slate-50 p-3 dark:bg-slate-900/60">
                <p className="mb-1 text-[11px] text-slate-500 dark:text-slate-400">Prises de profit · {result.sales} ventes</p>
                <StrategyValue value={result.profitTakingUsd} startingCapital={STARTING_CAPITAL_USD} />
              </div>
            </div>
            <p className="text-[11px] text-slate-600 dark:text-slate-300">Sur cette période, le montant final le plus élevé était <strong>{best?.name}</strong> ({formatUsd(best?.value)}).</p>
            <p className="text-[10px] text-slate-500">Pire baisse : {Math.round(result.holdDrawdownPct)} % en conservation; {Math.round(result.profitTakingDrawdownPct)} % avec prises de profit.</p>
          </>}
        </article>;
      })}
    </section>}

    <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">Simulation historique CoinStats, périodes propres à chaque actif. Les stratégies sont rejouées sur les mêmes dates pour chaque token. Frais, impôts et slippage exclus; les résultats passés ne garantissent pas ceux à venir. Ce comparatif ne passe aucun ordre.</p>
  </div>;
}
