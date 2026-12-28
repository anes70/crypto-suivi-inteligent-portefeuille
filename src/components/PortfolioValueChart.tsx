import { useEffect, useRef, useState } from 'react';
import { AreaSeries, ColorType, createChart, type UTCTimestamp } from 'lightweight-charts';
import {
  CHART_RANGES, combineValueSeries, fetchWalletValueHistory, type ChartRange, type ValuePoint,
} from '../services/portfolio/walletChart';
import type { ThemeMode } from '../types/config';
import type { PortfolioSnapshot } from '../types/portfolio';
import type { TrackedWallet } from '../types/wallet';
import { formatUsd } from '../utils/format';
import { PortfolioHistoryChart } from './PortfolioHistoryChart';

interface Props {
  wallets: TrackedWallet[];
  snapshots: PortfolioSnapshot[];
  theme: ThemeMode;
}

interface Loaded { points: ValuePoint[]; missing: number; error: string | null }

const cache = new Map<string, { at: number; data: Loaded }>();

const formatDate = (time: number) =>
  new Date(time * 1000).toLocaleString('fr-FR', { day: 'numeric', month: 'short', year: 'numeric', hour: '2-digit', minute: '2-digit' });

export function PortfolioValueChart({ wallets, snapshots, theme }: Props) {
  const [range, setRange] = useState<ChartRange>('1m');
  const [data, setData] = useState<Loaded | null>(null);
  const [hover, setHover] = useState<ValuePoint | null>(null);
  const containerRef = useRef<HTMLDivElement>(null);
  const active = wallets.filter((w) => w.enabled);
  const key = `${range}|${active.map((w) => `${w.chain}:${w.address}`).sort().join(',')}`;

  useEffect(() => {
    let alive = true;
    setHover(null);
    const cached = cache.get(key);
    if (cached && Date.now() - cached.at < 15 * 60_000) {
      setData(cached.data);
      return;
    }
    setData(null);
    Promise.allSettled(active.map((wallet) => fetchWalletValueHistory(wallet, range))).then((results) => {
      const series = results.flatMap((r) => (r.status === 'fulfilled' && r.value.length ? [r.value] : []));
      const failure = results.find((r) => r.status === 'rejected') as PromiseRejectedResult | undefined;
      const loaded = {
        points: combineValueSeries(series),
        missing: results.length - series.length,
        error: failure ? String(failure.reason?.message || failure.reason) : null,
      };
      if (!failure) cache.set(key, { at: Date.now(), data: loaded });
      if (alive) setData(loaded);
    });
    return () => { alive = false; };
    // `key` résume la période et les wallets.
  }, [key]);

  const points = data?.points ?? [];
  const first = points[0];
  const last = points[points.length - 1];
  const shown = hover ?? last;
  const delta = first && shown ? shown.value - first.value : 0;
  const up = delta >= 0;

  useEffect(() => {
    const el = containerRef.current;
    if (!el || points.length < 2) return;
    const color = points[points.length - 1].value >= points[0].value ? '16,185,129' : '244,63,94';
    const chart = createChart(el, {
      width: el.clientWidth,
      height: 250,
      layout: { background: { type: ColorType.Solid, color: 'transparent' }, textColor: theme === 'dark' ? '#94A3B8' : '#64748B', fontSize: 11 },
      grid: { vertLines: { visible: false }, horzLines: { visible: false } },
      rightPriceScale: { borderVisible: false, scaleMargins: { top: 0.1, bottom: 0.05 } },
      timeScale: { borderVisible: false, timeVisible: range === '24h' || range === '1w', secondsVisible: false },
      // Le doigt doit pouvoir faire défiler la page par-dessus le graphique.
      handleScroll: false,
      handleScale: false,
    });
    const series = chart.addSeries(AreaSeries, {
      lineColor: `rgb(${color})`,
      topColor: `rgba(${color},0.35)`,
      bottomColor: `rgba(${color},0)`,
      lineWidth: 2,
      priceLineVisible: false,
      lastValueVisible: false,
    });
    series.setData(points.map((p) => ({ time: p.time as UTCTimestamp, value: p.value })));
    chart.timeScale().fitContent();
    chart.subscribeCrosshairMove((event) => {
      setHover(points.find((p) => p.time === event.time) ?? null);
    });
    const observer = new ResizeObserver(([entry]) => {
      if (entry.contentRect.width > 0) chart.applyOptions({ width: entry.contentRect.width });
    });
    observer.observe(el);
    return () => { observer.disconnect(); chart.remove(); };
  }, [data, theme]);

  return (
    <div className="space-y-2">
      {first && shown && (
        <div className="flex flex-wrap items-baseline justify-between gap-x-3">
          <p className={`font-mono text-sm font-semibold tabular-nums ${up ? 'text-emerald-600 dark:text-emerald-400' : 'text-rose-600 dark:text-rose-400'}`}>
            {up ? '+' : '−'}{formatUsd(Math.abs(delta))}
            {first.value > 0 && ` (${up ? '+' : '−'}${Math.abs((delta / first.value) * 100).toFixed(2)} %)`}
          </p>
          <p className="font-mono text-xs text-slate-500 dark:text-slate-400 tabular-nums">
            {formatUsd(shown.value)} · {formatDate(shown.time)}
          </p>
        </div>
      )}
      {!data ? (
        <div role="status" className="h-[250px] flex items-center justify-center text-xs text-slate-500">Chargement de l’historique…</div>
      ) : points.length >= 2 ? (
        <div ref={containerRef} className="w-full h-[250px]" />
      ) : (
        <>
          <p className="text-xs text-amber-600 dark:text-amber-400">{data.error || 'CoinStats n’a pas renvoyé d’historique pour ces wallets.'} Voici les points enregistrés par Meridian.</p>
          <PortfolioHistoryChart snapshots={snapshots} theme={theme} />
        </>
      )}
      <div className="grid grid-cols-7 gap-1">
        {CHART_RANGES.map(([value, label]) => (
          <button
            key={value}
            type="button"
            aria-pressed={range === value}
            onClick={() => setRange(value)}
            className={`rounded-md py-1.5 text-xs font-medium cursor-pointer ${range === value ? 'bg-blue-600 text-white' : 'text-slate-500 dark:text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'}`}
          >
            {label}
          </button>
        ))}
      </div>
      {data && points.length >= 2 && (
        <p className="text-[11px] text-slate-400">
          Historique CoinStats. La variation inclut les dépôts et les retraits.
          {data.missing > 0 && ` ${data.missing} wallet(s) sans historique ne sont pas comptés.`}
        </p>
      )}
    </div>
  );
}
