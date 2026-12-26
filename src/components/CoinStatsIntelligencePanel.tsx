import { useCallback, useEffect, useMemo, useState } from 'react';
import { Activity, ArrowUpRight, BarChart3, Clock3, Newspaper, RefreshCw, ShieldCheck, Sparkles } from 'lucide-react';
import { queryCoinStatsLab, type CoinStatsLabAction, type CoinStatsLabResponse } from '../services/market/coinstatsLab';

type FeedKey = 'coins' | 'news' | 'rwa' | 'nft' | 'prediction' | 'exchanges' | 'usage';
type FeedState = { data: unknown; fetchedAt: number; cached: boolean; error?: string };
type FeedConfig = { key: FeedKey; title: string; subtitle: string; action: CoinStatsLabAction; params?: Record<string, string | number | boolean>; icon: typeof Activity; cost: string };

const FEEDS: FeedConfig[] = [
  { key: 'coins', title: 'Marché crypto', subtitle: 'Actifs classés par capitalisation', action: 'coins', params: { limit: 12, sortBy: 'marketCap', sortDir: 'desc', currency: 'USD' }, icon: BarChart3, cost: 'Variable' },
  { key: 'news', title: 'Actualités crypto', subtitle: 'Flux d’actualité CoinStats', action: 'news', params: { limit: 8 }, icon: Newspaper, cost: '5 crédits' },
  { key: 'rwa', title: 'Actifs tokenisés · RWA', subtitle: 'Actions, matières premières et actifs réels', action: 'rwa-assets', params: { limit: 8, sortBy: 'tokenizedMarketCap' }, icon: ShieldCheck, cost: '2 crédits' },
  { key: 'nft', title: 'Collections NFT tendance', subtitle: 'Collections suivies par CoinStats', action: 'nft-trending', params: { page: 1, limit: 6 }, icon: Sparkles, cost: '2 crédits' },
  { key: 'prediction', title: 'Prediction markets', subtitle: 'Marchés et événements suivis', action: 'prediction-markets', params: { limit: 8 }, icon: Activity, cost: '2 crédits' },
  { key: 'exchanges', title: 'Exchanges', subtitle: 'Plateformes prises en charge', action: 'exchange-support', icon: BarChart3, cost: '1 crédit' },
  { key: 'usage', title: 'Consommation API', subtitle: 'Crédits CoinStats du compte', action: 'usage', icon: Clock3, cost: '0 crédit' },
];

function asRecord(value: unknown): Record<string, unknown> | null {
  return value && typeof value === 'object' && !Array.isArray(value) ? value as Record<string, unknown> : null;
}
function findArray(value: unknown, keys: string[], depth = 0): unknown[] {
  if (Array.isArray(value)) return value;
  if (depth > 2) return [];
  const record = asRecord(value);
  if (!record) return [];
  for (const key of keys) if (Array.isArray(record[key])) return record[key] as unknown[];
  for (const key of ['data', 'result', 'results', 'payload']) {
    const found = findArray(record[key], keys, depth + 1);
    if (found.length) return found;
  }
  return [];
}
function firstText(record: Record<string, unknown>, keys: string[]): string {
  for (const key of keys) {
    const value = record[key];
    if (typeof value === 'string' && value.trim()) return value.trim();
    if (typeof value === 'number' && Number.isFinite(value)) return new Intl.NumberFormat('fr-FR', { maximumFractionDigits: 2 }).format(value);
  }
  return '';
}
function safeDate(value: unknown): string {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? '' : date.toLocaleDateString('fr-FR');
}
function compactData(value: unknown): string {
  const record = asRecord(value);
  if (!record) return Array.isArray(value) ? value.length + ' éléments reçus' : String(value ?? 'Donnée reçue');
  const keys = Object.keys(record).filter(key => !['data', 'result', 'results'].includes(key));
  return keys.slice(0, 4).map(key => {
    const item = record[key];
    if (typeof item === 'number' || typeof item === 'string' || typeof item === 'boolean') return key + ' : ' + item;
    if (Array.isArray(item)) return key + ' : ' + item.length;
    return '';
  }).filter(Boolean).join(' · ') || 'Réponse CoinStats reçue';
}

function FeedCard({ config, state }: { config: FeedConfig; state?: FeedState }) {
  const Icon = config.icon;
  const rows = useMemo(() => {
    if (!state?.data) return [];
    const candidates: Record<FeedKey, string[]> = {
      coins: ['coins', 'items', 'assets'], news: ['news', 'articles', 'items'],
      rwa: ['assets', 'items', 'rwaAssets'], nft: ['collections', 'items', 'nfts'],
      prediction: ['markets', 'items', 'events'], exchanges: ['exchanges', 'items', 'data'], usage: [],
    };
    return findArray(state.data, candidates[config.key]).slice(0, config.key === 'coins' ? 8 : 6);
  }, [state?.data, config.key]);
  return (
    <section className="glass-panel rounded-xl p-4 sm:p-5 min-w-0 space-y-3">
      <div className="flex items-start gap-2.5">
        <span className="w-8 h-8 rounded-lg bg-blue-500/10 flex items-center justify-center shrink-0"><Icon className="w-4 h-4 text-blue-500" /></span>
        <div className="min-w-0 flex-1"><h3 className="text-sm font-semibold text-slate-900 dark:text-white">{config.title}</h3><p className="text-[11px] text-slate-500 dark:text-slate-400">{config.subtitle}</p></div>
        {state?.cached && <span className="text-[9px] text-slate-400">Cache</span>}
      </div>
      {state?.error ? <p className="text-xs text-amber-600 dark:text-amber-400">{state.error}</p> : !state ? (
        <div className="space-y-2"><div className="h-8 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" /><div className="h-8 rounded bg-slate-100 dark:bg-slate-800 animate-pulse" /></div>
      ) : config.key === 'usage' ? (
        <div className="rounded-lg bg-slate-50 dark:bg-slate-900/70 border border-slate-200/70 dark:border-slate-800 p-3"><p className="text-xs text-slate-700 dark:text-slate-200">{compactData(state.data)}</p><pre className="mt-2 max-h-28 overflow-auto whitespace-pre-wrap break-all text-[10px] text-slate-500">{JSON.stringify(state.data, null, 2)}</pre></div>
      ) : rows.length ? (
        <div className="space-y-1.5">
          {rows.map((item, index) => {
            const record = asRecord(item) || {};
            const name = firstText(record, ['name', 'title', 'symbol', 'coinName', 'collectionName', 'question', 'eventTitle']) || 'Élément ' + (index + 1);
            const detail = firstText(record, ['symbol', 'description', 'category', 'venue', 'chain', 'source']);
            const value = firstText(record, ['price', 'priceUsd', 'marketCap', 'volume', 'floorPrice', 'tokenizedMarketCap', 'volume24h']);
            const date = safeDate(record.publishedAt ?? record.createdAt ?? record.date);
            const url = firstText(record, ['url', 'link', 'articleUrl']);
            return <div key={String(record.id ?? record.slug ?? record.address ?? index)} className="flex items-start gap-2 rounded-lg border border-slate-200/70 dark:border-slate-800 px-2.5 py-2">
              <div className="min-w-0 flex-1"><p className="text-xs font-medium text-slate-800 dark:text-slate-100 line-clamp-2">{name}</p>{(detail || date) && <p className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400 line-clamp-1">{[detail, date].filter(Boolean).join(' · ')}</p>}</div>
              {value && <span className="shrink-0 text-[10px] font-mono text-slate-600 dark:text-slate-300">{value}</span>}
              {url.startsWith('http') && <a href={url} target="_blank" rel="noreferrer" aria-label="Ouvrir la source" className="shrink-0 text-slate-400 hover:text-blue-500"><ArrowUpRight className="w-3.5 h-3.5" /></a>}
            </div>;
          })}
        </div>
      ) : <div className="rounded-lg bg-slate-50 dark:bg-slate-900/70 p-3"><p className="text-xs text-slate-600 dark:text-slate-300">{compactData(state.data)}</p><p className="mt-1 text-[10px] text-slate-400">Réponse disponible ; format détaillé conservé par CoinStats.</p></div>}
      <p className="text-[10px] text-slate-400">Coût annoncé : {config.cost}{state?.fetchedAt ? ' · ' + new Date(state.fetchedAt).toLocaleTimeString('fr-FR', { hour: '2-digit', minute: '2-digit' }) : ''}</p>
    </section>
  );
}

export function CoinStatsIntelligencePanel() {
  const [feeds, setFeeds] = useState<Partial<Record<FeedKey, FeedState>>>({});
  const [loading, setLoading] = useState(false);
  const [lastRefresh, setLastRefresh] = useState<number | null>(null);
  const refresh = useCallback(async () => {
    setLoading(true);
    const results = await Promise.all(FEEDS.map(async config => {
      try {
        const response: CoinStatsLabResponse = await queryCoinStatsLab(config.action, config.params || {});
        return [config.key, { data: response.data, fetchedAt: response.fetchedAt, cached: response.cached }] as const;
      } catch (error: unknown) {
        return [config.key, { data: null, fetchedAt: Date.now(), cached: false, error: error instanceof Error ? error.message : 'Données CoinStats indisponibles.' }] as const;
      }
    }));
    setFeeds(Object.fromEntries(results) as Record<FeedKey, FeedState>);
    setLastRefresh(Date.now());
    setLoading(false);
  }, []);
  useEffect(() => { void refresh(); }, [refresh]);
  return (
    <section className="space-y-3">
      <div className="flex flex-wrap items-center justify-between gap-2"><div><h2 className="text-base font-semibold text-slate-900 dark:text-white">CoinStats Intelligence</h2><p className="text-[11px] text-slate-500 dark:text-slate-400">Données de marché, actualités et marchés spécialisés intégrés automatiquement.</p></div>
        <button type="button" onClick={() => void refresh()} disabled={loading} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 px-2.5 py-1.5 text-xs text-slate-600 dark:text-slate-300 disabled:opacity-50"><RefreshCw className={'w-3.5 h-3.5 ' + (loading ? 'animate-spin' : '')} /> {loading ? 'Actualisation…' : 'Actualiser les données'}</button>
      </div>
      <div className="grid grid-cols-1 xl:grid-cols-2 gap-3">{FEEDS.map(config => <FeedCard key={config.key} config={config} state={feeds[config.key]} />)}</div>
      {lastRefresh && <p className="text-[10px] text-slate-400">Dernier passage : {new Date(lastRefresh).toLocaleString('fr-FR')} · les réponses publiques réutilisent le cache serveur CoinStats.</p>}
    </section>
  );
}
