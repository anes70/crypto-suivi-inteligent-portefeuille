import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, Eye, EyeOff, KeyRound, LoaderCircle, ShieldCheck, X } from 'lucide-react';

export function CoinStatsChatKeyPrompt() {
  const [apiKey, setApiKey] = useState('');
  const [showKey, setShowKey] = useState(false);
  const [configured, setConfigured] = useState<boolean | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [message, setMessage] = useState<string | null>(null);

  useEffect(() => {
    let active = true;
    fetch('/api/coinstats/session', { credentials: 'same-origin', cache: 'no-store' })
      .then(async (response) => response.ok ? response.json() : null)
      .then((data) => {
        if (active && data) setConfigured(Boolean(data.configured));
      })
      .catch(() => {
        if (active) setConfigured(false);
      });
    return () => { active = false; };
  }, []);

  const handleSubmit = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const cleanKey = apiKey.trim();
    if (!cleanKey) {
      setError('Colle ta clé API CoinStats pour continuer.');
      return;
    }
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch('/api/coinstats/session', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ apiKey: cleanKey }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'La clé n’a pas pu être enregistrée.');
      setConfigured(true);
      setMessage('Clé vérifiée et enregistrée de manière chiffrée pour ce navigateur. Les appels CoinStats de Meridian restent à intégrer.');
      setApiKey('');
      setShowKey(false);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Une erreur est survenue.');
    } finally {
      setBusy(false);
    }
  };

  const handleDisconnect = async () => {
    setBusy(true);
    setError(null);
    setMessage(null);
    try {
      const response = await fetch('/api/coinstats/session', {
        method: 'DELETE',
        credentials: 'same-origin',
      });
      if (!response.ok) throw new Error('Impossible de supprimer la connexion.');
      setConfigured(false);
      setApiKey('');
      setMessage('Clé supprimée de ce navigateur.');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Une erreur est survenue.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <section className="rounded-2xl border border-blue-500/20 bg-white dark:bg-slate-950/70 shadow-sm overflow-hidden">
      <div className="flex items-start gap-3 p-4 sm:p-5">
        <div className="rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 p-2.5 shrink-0">
          <KeyRound className="w-5 h-5" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] uppercase tracking-wider font-semibold text-blue-600 dark:text-blue-400">Meridian · Assistant</p>
          <h3 className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">Connecter CoinStats</h3>
          <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            Pour utiliser les données CoinStats, j’ai besoin de ta clé API. Colle-la dans le champ sécurisé ci-dessous.
          </p>
        </div>
      </div>

      <div className="px-4 sm:px-5 pb-4 sm:pb-5">
        {configured ? (
          <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/5 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div className="flex items-center gap-2 text-xs text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="w-4 h-4 shrink-0" />
              <span>Clé API CoinStats enregistrée sur ce navigateur.</span>
            </div>
            <button type="button" onClick={handleDisconnect} disabled={busy} className="text-xs font-medium text-slate-600 dark:text-slate-300 hover:underline disabled:opacity-50">
              Déconnecter
            </button>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-2.5">
            <label htmlFor="coinstats-api-key" className="block text-xs font-medium text-slate-700 dark:text-slate-200">Clé API CoinStats</label>
            <div className="flex items-center gap-2 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 focus-within:ring-2 focus-within:ring-blue-500/30 focus-within:border-blue-500">
              <input
                id="coinstats-api-key"
                type={showKey ? 'text' : 'password'}
                value={apiKey}
                onChange={(event) => setApiKey(event.target.value)}
                autoComplete="off"
                autoCapitalize="none"
                spellCheck={false}
                maxLength={512}
                placeholder="Colle ta clé API ici…"
                className="min-w-0 flex-1 bg-transparent py-3 text-sm text-slate-900 dark:text-white outline-none placeholder:text-slate-400"
                disabled={busy}
              />
              <button type="button" onClick={() => setShowKey((value) => !value)} aria-label={showKey ? 'Masquer la clé' : 'Afficher la clé'} className="p-1.5 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200">
                {showKey ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
              </button>
              {apiKey && <button type="button" onClick={() => setApiKey('')} aria-label="Effacer la clé" className="p-1.5 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"><X className="w-4 h-4" /></button>}
            </div>
            <button type="submit" disabled={busy || !apiKey.trim()} className="w-full inline-flex items-center justify-center gap-2 rounded-xl bg-slate-900 dark:bg-white px-4 py-2.5 text-xs font-semibold text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-50">
              {busy ? <LoaderCircle className="w-4 h-4 animate-spin" /> : <ShieldCheck className="w-4 h-4" />}
              {busy ? 'Vérification en cours…' : 'Vérifier et connecter'}
            </button>
          </form>
        )}
        {error && <p role="alert" className="mt-3 text-xs text-rose-600 dark:text-rose-400">{error}</p>}
        {message && <p role="status" className="mt-3 text-xs text-emerald-700 dark:text-emerald-300">{message}</p>}
        <p className="mt-3 text-[10px] leading-relaxed text-slate-500 dark:text-slate-400">
          La clé n’est jamais ajoutée aux messages ni au stockage local. Elle est envoyée au serveur en HTTPS, vérifiée, puis conservée dans un cookie chiffré inaccessible au JavaScript. Cette étape enregistre la clé ; les fonctionnalités Meridian qui consommeront l’API CoinStats devront être reliées séparément. Tu peux supprimer la clé à tout moment.
        </p>
      </div>
    </section>
  );
}
