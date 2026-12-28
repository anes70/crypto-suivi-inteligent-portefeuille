import { useEffect, useMemo, useRef, useState } from 'react';
import { Layers, RefreshCw } from 'lucide-react';
import { fetchCoinStatsDeFi, type CoinStatsDeFiResult } from '../services/portfolio/coinstatsDeFi';
import type { TrackedWallet } from '../types/wallet';
import { formatUsd } from '../utils/format';

interface Props {
  wallets: TrackedWallet[];
}

interface WalletDeFiRow {
  wallet: TrackedWallet;
  data?: CoinStatsDeFiResult;
  error?: string;
}

export function CoinStatsDeFiPanel({ wallets }: Props) {
  const activeWallets = useMemo(() => {
    const seen = new Set<string>();
    return wallets.filter((wallet) => {
      if (!wallet?.enabled || typeof wallet.address !== 'string' || !wallet.address.trim()) return false;
      const address = wallet.chain === 'solana' ? wallet.address.trim() : wallet.address.trim().toLowerCase();
      const key = `${wallet.chain}:${address}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    });
  }, [wallets]);
  const walletSignature = activeWallets.map((wallet) => `${wallet.chain}:${wallet.address}`).join('|');
  const [rows, setRows] = useState<WalletDeFiRow[]>([]);
  const [loading, setLoading] = useState(false);
  const [refreshNonce, setRefreshNonce] = useState(0);
  const forceRefreshRef = useRef(false);

  useEffect(() => {
    let cancelled = false;
    if (activeWallets.length === 0) {
      setRows([]);
      setLoading(false);
      return;
    }

    const forceRefresh = forceRefreshRef.current;
    forceRefreshRef.current = false;
    setLoading(true);
    Promise.all(activeWallets.map(async (wallet): Promise<WalletDeFiRow> => {
      try {
        const data = await fetchCoinStatsDeFi(wallet, { forceRefresh });
        return { wallet, data };
      } catch (error: any) {
        return { wallet, error: error?.message || 'Positions DeFi CoinStats indisponibles.' };
      }
    })).then((nextRows) => {
      if (!cancelled) setRows(nextRows);
    }).finally(() => {
      if (!cancelled) setLoading(false);
    });

    return () => { cancelled = true; };
  }, [walletSignature, refreshNonce]);

  if (activeWallets.length === 0) return null;

  const valuedRows = rows.filter((row) => typeof row.data?.totalAssets?.USD === 'number' && Number.isFinite(row.data.totalAssets.USD));
  const totalUsd = valuedRows.reduce((sum, row) => sum + (row.data?.totalAssets?.USD || 0), 0);
  const protocols = rows.flatMap((row) => (row.data?.protocols || []).map((protocol, index) => ({
    key: `${row.wallet.chain}:${row.wallet.address}:${protocol.id || protocol.name || index}`,
    walletLabel: row.wallet.label,
    chain: row.wallet.chain,
    protocol,
  })));
  const errors = rows.filter((row) => row.error);
  const allCached = rows.length > 0 && rows.every((row) => row.data?.cached);
  const anyLoaded = rows.some((row) => row.data);

  return (
    <section className="glass-panel rounded-xl p-4 sm:p-5 space-y-4">
      <div className="flex items-center justify-between gap-3">
        <div className="flex items-center gap-2 min-w-0">
          <span className="w-8 h-8 rounded-lg bg-violet-500/10 flex items-center justify-center shrink-0">
            <Layers className="w-4 h-4 text-violet-500" />
          </span>
          <div className="min-w-0">
            <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Positions DeFi · CoinStats</h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400">Détection automatique des expositions par portefeuille</p>
          </div>
        </div>
        <button type="button" onClick={() => { forceRefreshRef.current = true; setRefreshNonce((value) => value + 1); }} disabled={loading} className="inline-flex items-center gap-1.5 rounded-lg border border-slate-200 dark:border-slate-800 px-2.5 py-1.5 text-xs text-slate-600 dark:text-slate-300 disabled:opacity-50">
          <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> Actualiser
        </button>
        <span className="text-[10px] text-slate-500">Jusqu’à 400 crédits par wallet sans cache</span>
      </div>

      <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
        <div className="rounded-lg bg-violet-50/70 dark:bg-violet-950/20 border border-violet-200/70 dark:border-violet-900/50 p-3">
          <p className="text-[10px] text-slate-500 dark:text-slate-400">Valeur DeFi détectée</p>
          <p className="mt-1 text-lg font-semibold font-mono text-slate-900 dark:text-white tabular-nums">{anyLoaded ? formatUsd(totalUsd) : loading ? 'Chargement…' : '—'}</p>
          <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">{valuedRows.length}/{activeWallets.length} portefeuilles valorisés</p>
        </div>
        <div className="rounded-lg bg-slate-50/80 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800 p-3">
          <p className="text-[10px] text-slate-500 dark:text-slate-400">Protocoles détectés</p>
          <p className="mt-1 text-lg font-semibold font-mono text-slate-900 dark:text-white tabular-nums">{protocols.length}</p>
          <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">Sur les portefeuilles actifs</p>
        </div>
        <div className="rounded-lg bg-slate-50/80 dark:bg-slate-900/60 border border-slate-200/70 dark:border-slate-800 p-3">
          <p className="text-[10px] text-slate-500 dark:text-slate-400">Actualisation</p>
          <p className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">{loading ? 'En cours…' : allCached ? 'Cache local · 1 h' : anyLoaded ? 'Données CoinStats' : 'En attente'}</p>
          <details className="mt-1">
            <summary className="cursor-pointer text-[10px] text-slate-500 dark:text-slate-400">Statut des données</summary>
            <p className="pt-1 text-[10px] text-slate-500 dark:text-slate-400">400 crédits par portefeuille non mis en cache · {allCached ? 'résultats en cache (1 h)' : 'données actualisées à la demande'}.</p>
          </details>
        </div>
      </div>

      {errors.length > 0 && <div className="space-y-1">{errors.map((row) => <p key={row.wallet.id} className="text-xs text-amber-600 dark:text-amber-400">{row.wallet.label} : {row.error}</p>)}</div>}

      {protocols.length > 0 ? (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2">
          {protocols.slice(0, 6).map(({ key, walletLabel, chain, protocol }) => (
            <div key={key} className="rounded-lg border border-slate-200/70 dark:border-slate-800 p-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-semibold text-slate-800 dark:text-slate-100 truncate">{protocol.name || 'Protocole DeFi'}</span>
                <span className="text-[10px] text-slate-500 dark:text-slate-400">{chain}</span>
              </div>
              <p className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">{walletLabel}</p>
              <p className="mt-1 font-mono text-xs text-slate-800 dark:text-slate-200">{typeof protocol.totalValue?.USD === 'number' ? formatUsd(protocol.totalValue.USD) : 'Valeur non fournie'}</p>
              {(protocol.investments || []).slice(0, 2).map((investment, index) => (
                <p key={index} className="mt-1 text-[10px] text-slate-500 dark:text-slate-400">{investment.name || 'Position'} · {investment.symbols || (investment.assets || []).map((asset) => asset.symbol).filter(Boolean).join(' + ')}</p>
              ))}
            </div>
          ))}
        </div>
      ) : (
        <p className="text-xs text-slate-500 dark:text-slate-400">{loading ? 'Analyse des positions DeFi en cours…' : errors.length === activeWallets.length ? 'Aucune donnée DeFi disponible pour le moment.' : 'Aucune position DeFi détectée sur les portefeuilles interrogés.'}</p>
      )}

      <p className="text-[10px] text-slate-400">Source : CoinStats. Cette exposition est affichée séparément de la valeur totale du portefeuille afin d’éviter un double comptage avec les soldes on-chain. Cache local et serveur : 1 heure.</p>
    </section>
  );
}
