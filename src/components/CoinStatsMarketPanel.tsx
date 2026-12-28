import { useEffect, useState } from 'react';
import { Activity, RefreshCw, TrendingDown, TrendingUp } from 'lucide-react';
import { fetchCoinStatsFearGreed, fetchCoinStatsMarketOverview, type CoinStatsFearGreed, type CoinStatsMarketOverview } from '../services/market/coinstatsOverview';

function money(value: number | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return new Intl.NumberFormat('fr-FR', { style: 'currency', currency: 'USD', notation: 'compact', maximumFractionDigits: 2 }).format(value);
}
function pct(value: number | undefined): string {
  if (typeof value !== 'number' || !Number.isFinite(value)) return '—';
  return `${value > 0 ? '+' : ''}${value.toFixed(2)}%`;
}

function fearGreedLabel(value: number): string {
  if (value < 25) return 'Peur extrême';
  if (value < 45) return 'Peur';
  if (value <= 55) return 'Neutre';
  if (value <= 75) return 'Avidité';
  return 'Avidité extrême';
}

export function CoinStatsMarketPanel() {
  const [data, setData] = useState<CoinStatsMarketOverview | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);

  const [mood, setMood] = useState<CoinStatsFearGreed | null>(null);

  const refresh = async () => {
    setLoading(true);
    setError(null);
    void fetchCoinStatsFearGreed().then(setMood).catch(() => setMood(null));
    try {
      setData(await fetchCoinStatsMarketOverview());
    } catch (e: any) {
      setError(e?.message || 'Données CoinStats indisponibles.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => { void refresh(); }, []);

  return (
    <section className="glass-panel rounded-xl p-4 sm:p-5 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2">
          <span className="w-8 h-8 rounded-lg bg-blue-500/10 flex items-center justify-center">
            <Activity className="w-4 h-4 text-blue-500" />
          </span>
          <div>
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Marché global · CoinStats</h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Données de marché directement issues de CoinStats</p>
          </div>
        </div>
        <button type="button" onClick={() => void refresh()} disabled={loading} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 px-2.5 py-1.5 text-xs text-slate-600 dark:text-slate-300 disabled:opacity-50">
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Actualiser
        </button>
        <span className="text-[10px] text-slate-500">Actualiser : crédits possibles</span>
      </div>
      {error ? (
        <p className="text-xs text-amber-600 dark:text-amber-400">{error}</p>
      ) : (
        <>
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {[
              { label: 'Capitalisation totale', value: money(data?.market.marketCap), change: data?.market.marketCapChange },
              { label: 'Volume 24 h', value: money(data?.market.volume), change: data?.market.volumeChange },
              { label: 'Dominance BTC', value: typeof data?.market.btcDominance === 'number' ? `${data.market.btcDominance.toFixed(2)}%` : '—', change: data?.market.btcDominanceChange },
              { label: 'Top actifs', value: loading ? 'Chargement…' : `${data?.coins.length ?? 0} cotations`, change: undefined },
            ].map((item) => (
              <div key={item.label} className="rounded-lg bg-slate-50/80 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800 p-3">
                <p className="text-[10px] text-slate-500 dark:text-slate-400">{item.label}</p>
                <p className="mt-1 text-sm font-semibold font-mono text-slate-900 dark:text-white tabular-nums">{item.value}</p>
                {typeof item.change === 'number' && <p className={`mt-1 text-[10px] font-mono ${item.change >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>{pct(item.change)} · 24 h</p>}
              </div>
            ))}
          </div>
          {mood && (
            <div className="rounded-lg border border-slate-200/70 dark:border-slate-800 p-3">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="text-slate-500 dark:text-slate-400">Peur &amp; avidité du marché</span>
                <span className="font-mono font-semibold text-slate-900 dark:text-white">{mood.value} / 100 · {fearGreedLabel(mood.value)}</span>
              </div>
              <div className="mt-2 h-2 rounded-full bg-slate-200 dark:bg-slate-800 overflow-hidden">
                <div className="h-full bg-blue-500" style={{ width: `${mood.value}%` }} />
              </div>
              <p className="mt-1.5 text-[11px] text-slate-500 dark:text-slate-400">
                Hier {mood.yesterday ?? '—'} · il y a une semaine {mood.lastWeek ?? '—'}. Un repère sur l’humeur du marché, pas un signal de vente à lui seul.
              </p>
            </div>
          )}
          <div className="grid grid-cols-1 sm:grid-cols-5 gap-2">
            {(data?.coins || []).map((coin) => (
              <div key={coin.id || coin.symbol} className="flex items-center gap-2 min-w-0 rounded-lg border border-slate-200/70 dark:border-slate-800 px-2.5 py-2">
                {coin.icon ? <img src={coin.icon} alt="" className="w-5 h-5 rounded-full" loading="lazy" /> : <span className="w-5 h-5 rounded-full bg-slate-200 dark:bg-slate-700" />}
                <div className="min-w-0 flex-1">
                  <p className="text-[11px] font-semibold text-slate-800 dark:text-slate-100 truncate">{coin.symbol}</p>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 font-mono">{money(coin.priceUsd ?? undefined)}</p>
                </div>
                {typeof coin.change24h === 'number' && <span className={`text-[10px] font-mono inline-flex items-center ${coin.change24h >= 0 ? 'text-emerald-500' : 'text-rose-500'}`}>{coin.change24h >= 0 ? <TrendingUp className="w-3 h-3" /> : <TrendingDown className="w-3 h-3" />}{pct(coin.change24h)}</span>}
              </div>
            ))}
          </div>
          <details className="pt-1">
            <summary className="cursor-pointer text-[10px] text-slate-400">Statut des données</summary>
            <p className="pt-1 text-[10px] text-slate-400">Source : CoinStats · actualisé {data?.cached ? 'depuis le cache (60 s)' : 'à la demande'} · coût : 3 crédits lorsque le cache est expiré.</p>
          </details>
        </>
      )}
    </section>
  );
}
