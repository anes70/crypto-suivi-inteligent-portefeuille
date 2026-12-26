import { useCallback, useEffect, useState } from 'react';
import { combineDailyPnl, fetchWalletDailyPnl, type DailyPnl, type HistoryRange } from '../services/portfolio/coinstatsHistory';
import type { TrackedWallet } from '../types/wallet';
import { formatUsd } from '../utils/format';

export function CoinStatsHistoryPanel({ wallets }: { wallets: TrackedWallet[] }) {
  const [range, setRange] = useState<HistoryRange>('1w');
  const [days, setDays] = useState<DailyPnl[] | null>(null);
  const [problems, setProblems] = useState<string[]>([]);
  const [included, setIncluded] = useState(0);
  const [loading, setLoading] = useState(false);
  const active = wallets.filter((wallet) => wallet.enabled);
  const activeSignature = active.map((wallet) => wallet.id + ':' + wallet.address).join('|');

  const load = useCallback(async (nextRange: HistoryRange) => {
    setRange(nextRange);
    setLoading(true);
    setDays(null);
    setProblems([]);
    const results = await Promise.allSettled(active.map((wallet) => fetchWalletDailyPnl(wallet, nextRange)));
    const ok = results.flatMap((r) => (r.status === 'fulfilled' && r.value.length > 0 ? [r.value] : []));
    setProblems(results.flatMap((r, i) => {
      const label = active[i].label || `${active[i].address.slice(0, 6)}…`;
      if (r.status === 'rejected') return [`${label} : ${r.reason?.message || 'indisponible'}`];
      return r.value.length === 0 ? [`${label} : aucun historique renvoyé`] : [];
    }));
    setIncluded(ok.length);
    setDays(combineDailyPnl(ok));
    setLoading(false);
  }, [activeSignature]);

  useEffect(() => {
    if (active.length > 0) void load('1w');
  }, [load, active.length]);

  if (active.length === 0) return null;

  const max = Math.max(0, ...(days ?? []).map((d) => Math.abs(d.profitLoss)));
  const total = (days ?? []).reduce((sum, d) => sum + d.profitLoss, 0);

  return (
    <section className="glass-panel rounded-xl p-4 sm:p-5 space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Gains et pertes par jour · CoinStats</h2>
        <div className="flex gap-2">
          {(['1w', '1m'] as HistoryRange[]).map((value) => (
            <button
              key={value}
              type="button"
              disabled={loading}
              onClick={() => void load(value)}
              className={`rounded-lg border px-3 py-1.5 text-xs cursor-pointer disabled:opacity-50 ${days && range === value ? 'border-blue-500 text-blue-500' : 'border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'}`}
            >
              {value === '1w' ? '7 jours' : '30 jours'}
            </button>
          ))}
        </div>
      </div>
      {loading && <p role="status" className="text-xs text-slate-500">Lecture chez CoinStats… la première fois peut prendre une minute.</p>}
      {!loading && !days && <p className="text-xs text-slate-500 dark:text-slate-400">Choisis une période pour lire l’historique de tes wallets.</p>}
      {days && days.length > 0 && (
        <>
          <p className={`text-lg font-mono font-semibold ${total >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>
            {total >= 0 ? '+' : ''}{formatUsd(total)}
            <span className="ml-2 text-[11px] font-sans font-normal text-slate-500">somme des jours affichés · {included}/{active.length} wallet(s)</span>
          </p>
          <ul className="space-y-1 max-h-72 overflow-y-auto">
            {[...days].reverse().map((day) => (
              <li key={day.date} className="grid grid-cols-[3.5rem_1fr_5.5rem] items-center gap-2 text-[11px] font-mono">
                <span className="text-slate-500">{day.date.slice(8)}/{day.date.slice(5, 7)}</span>
                <span className="h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                  <span className={`block h-full ${day.profitLoss >= 0 ? 'bg-emerald-500' : 'bg-rose-500'}`} style={{ width: `${max > 0 ? (Math.abs(day.profitLoss) / max) * 100 : 0}%` }} />
                </span>
                <span className={`text-right ${day.profitLoss >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>{day.profitLoss >= 0 ? '+' : ''}{formatUsd(day.profitLoss)}</span>
              </li>
            ))}
          </ul>
          <p className="text-[10px] text-slate-400">Calcul CoinStats, entrées et sorties de fonds neutralisées. Les tokens masqués dans Meridian peuvent y être inclus.</p>
        </>
      )}
      {problems.map((problem) => <p key={problem} className="text-xs text-amber-600 dark:text-amber-400">{problem}</p>)}
    </section>
  );
}
