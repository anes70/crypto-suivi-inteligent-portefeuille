import { useState } from 'react';
import type { RevenueToken } from '../services/portfolio/revenueTokens';
import { getAssetFamily } from '../services/portfolio/assetFamily';
import type { TokenHolding } from '../types/portfolio';
import { formatTokenPrice, formatUsd } from '../utils/format';

export function RevenueTokensCard({ holdings, walletDataComplete }: { holdings: TokenHolding[]; walletDataComplete: boolean }) {
  const [tokens, setTokens] = useState<RevenueToken[] | null>(null);
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);

  const search = async () => {
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/market/revenue-tokens', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: '{}' });
      const payload = await response.json().catch(() => null);
      if (!response.ok) throw new Error(payload?.error || 'Recherche indisponible.');
      setTokens(payload.tokens as RevenueToken[]);
    } catch (reason) {
      setTokens(null);
      setError(reason instanceof Error ? reason.message : 'Recherche indisponible.');
    } finally {
      setBusy(false);
    }
  };

  const held = new Set(holdings.filter((h) => !getAssetFamily(h)).map((h) => h.symbol.toUpperCase()));
  const suggestions = tokens?.filter((t) => !held.has(t.symbol)).slice(0, 5);

  return (
    <section className="glass-panel rounded-xl p-5 space-y-3 text-xs text-slate-600 dark:text-slate-300">
      <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Tokens à étudier : des projets qui gagnent de l’argent</h2>
      <p>Projets que tu ne détiens pas, classés par revenus réels sur un an (source DefiLlama), avec au moins 10 M$ de revenus et 100 M$ de capitalisation. Ce n’est pas un conseil d’achat : des revenus élevés ne garantissent pas la hausse du token.</p>
      <button type="button" onClick={search} disabled={busy} className="rounded-lg bg-blue-600 px-4 py-2.5 font-semibold text-white disabled:opacity-50 cursor-pointer">
        {busy ? 'Recherche…' : 'Chercher'}
      </button>
      {error && <p role="alert" className="text-rose-600 dark:text-rose-400">{error}</p>}
      {suggestions && !walletDataComplete && <p className="text-amber-700 dark:text-amber-300">Un wallet n’a pas pu être lu : tu détiens peut-être déjà l’un de ces tokens.</p>}
      {suggestions?.length === 0 && <p>Aucun projet ne remplit ces critères pour le moment.</p>}
      {suggestions?.map((token) => (
        <article key={token.symbol} className="rounded-lg border border-slate-200/80 dark:border-slate-800/80 bg-slate-50 dark:bg-slate-900/60 p-3 space-y-1">
          <p className="text-sm font-semibold text-slate-900 dark:text-white">{token.symbol} <span className="text-xs font-normal text-slate-500">{token.name}{token.priceUsd !== null && ` · ${formatTokenPrice(token.priceUsd)}`}</span></p>
          <p>Gagne <span className="font-mono font-semibold">{formatUsd(token.revenue1yUsd, true)}</span> sur un an, dont {formatUsd(token.revenue30dUsd, true)} sur 30 jours.</p>
          <p>Vaut {formatUsd(token.marketCapUsd, true)} en bourse, soit <span className="font-mono font-semibold">{token.yearsOfRevenue < 10 ? token.yearsOfRevenue.toFixed(1) : Math.round(token.yearsOfRevenue)}</span> années de revenus.</p>
          {token.revenue30dUsd * 12 < token.revenue1yUsd * 0.6 && <p className="text-amber-700 dark:text-amber-300">Attention : ses revenus baissent nettement depuis un mois.</p>}
          <a href={token.url} target="_blank" rel="noreferrer" className="inline-block text-blue-600 dark:text-blue-400 underline">Vérifier les chiffres</a>
        </article>
      ))}
      {suggestions && suggestions.length > 0 && <p className="text-[11px] text-slate-500">« Gagne » désigne les revenus du projet, qui ne sont pas forcément reversés aux détenteurs du token.</p>}
    </section>
  );
}
