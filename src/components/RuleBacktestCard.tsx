import { useState } from 'react';
import type { ChartPoint } from '../services/analysis/cycleLevels';
import { backtestSellRule, START_USD, type BacktestResult } from '../services/analysis/ruleBacktest';
import { formatUsd } from '../utils/format';

const COINS = [['bitcoin', 'BTC'], ['ethereum', 'ETH'], ['solana', 'SOL']] as const;
type Row = { symbol: string; result: BacktestResult | null; error?: string };

const month = (seconds: number) => new Date(seconds * 1000).toLocaleDateString('fr-FR', { month: 'short', year: 'numeric' });

async function run(coinId: string, symbol: string, sellPcts: number[]): Promise<Row> {
  try {
    const response = await fetch('/api/market/coinstats/chart', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ coinId }),
    });
    const payload = await response.json().catch(() => null);
    if (!response.ok) throw new Error(payload?.error || 'Historique CoinStats indisponible.');
    return { symbol, result: backtestSellRule((payload?.points ?? []) as ChartPoint[], sellPcts) };
  } catch (error) {
    return { symbol, result: null, error: error instanceof Error ? error.message : 'Historique indisponible.' };
  }
}

export function RuleBacktestCard({ sellPcts }: { sellPcts: number[] }) {
  const [state, setState] = useState<{ pcts: string; rows: Row[] } | null>(null);
  const [busy, setBusy] = useState(false);
  const key = sellPcts.join('/');
  // Un résultat calculé avec d'autres pourcentages n'est plus affiché.
  const rows = state?.pcts === key ? state.rows : null;

  const start = async () => {
    setBusy(true);
    const next = await Promise.all(COINS.map(([id, symbol]) => run(id, symbol, sellPcts)));
    setState({ pcts: key, rows: next });
    setBusy(false);
  };

  return (
    <div className="rounded-lg border border-slate-200/80 dark:border-slate-800/80 p-3 space-y-2 text-xs text-slate-600 dark:text-slate-300">
      <p className="font-semibold text-slate-900 dark:text-white">Tester la règle sur le passé</p>
      <p>Si tu avais placé {formatUsd(START_USD)} il y a quelques années et vendu {key} % à chaque palier atteint.</p>
      <button type="button" onClick={start} disabled={busy} className="rounded-lg bg-slate-900 dark:bg-white px-4 py-2 font-semibold text-white dark:text-slate-900 disabled:opacity-50 cursor-pointer">
        {busy ? 'Calcul…' : 'Lancer le test'}
      </button>
      {rows?.map(({ symbol, result, error }) => (
        <div key={symbol} className="rounded-lg bg-slate-50 dark:bg-slate-900/60 p-3 space-y-1">
          <p className="font-semibold text-slate-900 dark:text-white">
            {symbol}{result && <span className="font-normal text-slate-500"> · {month(result.from)} → {month(result.to)}</span>}
          </p>
          {!result ? (
            <p className="text-amber-600 dark:text-amber-400">{error ?? 'Historique trop court pour ce test.'}</p>
          ) : (
            <>
              <p>Avec la règle : <span className="font-mono font-semibold">{formatUsd(result.ruleUsd)}</span> (dont {formatUsd(result.cashUsd)} déjà encaissés, {result.sales} vente{result.sales > 1 ? 's' : ''})</p>
              <p>Sans rien vendre : <span className="font-mono font-semibold">{formatUsd(result.holdUsd)}</span></p>
              <p>Pire baisse traversée : {Math.round(result.ruleWorstDropPct)} % avec la règle, {Math.round(result.holdWorstDropPct)} % sans.</p>
            </>
          )}
        </div>
      ))}
      {rows && (
        <p className="text-[11px] text-slate-500 dark:text-slate-400">
          Seules les ventes sont testées (pas de rachat, ni frais, ni impôts). Le passé ne garantit rien pour la suite.
        </p>
      )}
    </div>
  );
}
