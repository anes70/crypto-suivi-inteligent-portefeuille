import { useEffect, useState, type FormEvent } from 'react';
import { CheckCircle2, Eye, EyeOff, KeyRound, LoaderCircle, ShieldCheck, Trash2, LockKeyhole, LogOut } from 'lucide-react';

const PROVIDERS = [
  { id: 'coinstats', name: 'CoinStats', detail: 'Comparaison manuelle des cours dans la fiche token' },
  { id: 'groq', name: 'Groq', detail: 'Inférence IA rapide' },
  { id: 'coinmarketcap', name: 'CoinMarketCap', detail: 'Comparaison manuelle des cours dans la fiche token' },
  { id: 'coingecko', name: 'CoinGecko', detail: 'Cours, métadonnées et données communautaires' },
  { id: 'alchemy', name: 'Alchemy · Base', detail: 'RPC et données blockchain Base' },
  { id: 'robinhood_alchemy', name: 'Alchemy · Robinhood Chain', detail: 'RPC et données blockchain Robinhood Chain' },
  { id: 'helius', name: 'Helius', detail: 'Soldes, actifs et historique des transactions Solana' },
  { id: 'basescan', name: 'Basescan', detail: 'Historique des transferts de tokens Base · repli Blockscout' },
] as const;

type ProviderId = (typeof PROVIDERS)[number]['id'];

function ApiKeyManager() {
  const [configured, setConfigured] = useState<Partial<Record<ProviderId, boolean>>>({});
  const [values, setValues] = useState<Partial<Record<ProviderId, string>>>({});
  const [visible, setVisible] = useState<Partial<Record<ProviderId, boolean>>>({});
  const [busy, setBusy] = useState<ProviderId | null>(null);
  const [errors, setErrors] = useState<Partial<Record<ProviderId, string>>>({});
  const [messages, setMessages] = useState<Partial<Record<ProviderId, string>>>({});
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    let active = true;
    fetch('/api/keys', { credentials: 'same-origin', cache: 'no-store' })
      .then(async (response) => {
        if (!response.ok) throw new Error('Statut indisponible');
        return response.json();
      })
      .then((data) => {
        if (active) {
          setConfigured(data.configured ?? {});
          // The app-level API status may have been fetched before the secure
          // session was established. Recheck it now that key status is known.
          window.dispatchEvent(new Event('meridian:api-keys-updated'));
        }
      })
      .catch(() => {
        if (active) setErrors({ coinstats: 'Impossible de joindre le serveur de stockage sécurisé.' });
      })
      .finally(() => { if (active) setLoading(false); });
    return () => { active = false; };
  }, []);

  const saveKey = async (provider: ProviderId, event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    const apiKey = (values[provider] ?? '').trim();
    if (!apiKey) return;
    setBusy(provider);
    setErrors((current) => ({ ...current, [provider]: undefined }));
    setMessages((current) => ({ ...current, [provider]: undefined }));
    try {
      const response = await fetch('/api/keys', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider, apiKey }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Enregistrement impossible.');
      setConfigured((current) => ({ ...current, [provider]: true }));
      setValues((current) => ({ ...current, [provider]: '' }));
      setVisible((current) => ({ ...current, [provider]: false }));
      setMessages((current) => ({ ...current, [provider]: 'Clé enregistrée de manière chiffrée pour ce navigateur.' }));
      window.dispatchEvent(new Event('meridian:api-keys-updated'));
    } catch (error) {
      setErrors((current) => ({ ...current, [provider]: error instanceof Error ? error.message : 'Une erreur est survenue.' }));
    } finally {
      setBusy(null);
    }
  };

  const removeKey = async (provider: ProviderId) => {
    setBusy(provider);
    setErrors((current) => ({ ...current, [provider]: undefined }));
    setMessages((current) => ({ ...current, [provider]: undefined }));
    try {
      const response = await fetch('/api/keys', {
        method: 'DELETE',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ provider }),
      });
      if (!response.ok) throw new Error('Suppression impossible.');
      setConfigured((current) => ({ ...current, [provider]: false }));
      setValues((current) => ({ ...current, [provider]: '' }));
      setMessages((current) => ({ ...current, [provider]: 'Clé supprimée de ce navigateur.' }));
      window.dispatchEvent(new Event('meridian:api-keys-updated'));
    } catch (error) {
      setErrors((current) => ({ ...current, [provider]: error instanceof Error ? error.message : 'Une erreur est survenue.' }));
    } finally {
      setBusy(null);
    }
  };

  return (
    <section className="rounded-2xl border border-blue-500/20 bg-white dark:bg-slate-950/70 shadow-sm overflow-hidden">
      <div className="flex items-start gap-3 p-4 sm:p-5 border-b border-slate-200/70 dark:border-slate-800/70">
        <div className="rounded-xl bg-blue-500/10 text-blue-600 dark:text-blue-400 p-2.5 shrink-0">
          <KeyRound className="w-5 h-5" />
        </div>
        <div className="min-w-0 flex-1">
          <p className="text-[11px] uppercase tracking-wider font-semibold text-blue-600 dark:text-blue-400">Meridian · Assistant</p>
          <h3 className="mt-1 text-sm font-semibold text-slate-900 dark:text-white">Clés API et connexions</h3>
          <p className="mt-1 text-xs leading-relaxed text-slate-600 dark:text-slate-300">
            Ajoute ici les clés des services utilisés par Meridian. Chaque clé est saisie séparément et masquée par défaut.
          </p>
        </div>
        <span className="text-[10px] text-slate-500 shrink-0">{loading ? 'Chargement…' : Object.values(configured).filter(Boolean).length + ' / ' + PROVIDERS.length + ' configurées'}</span>
      </div>

      <div className="p-4 sm:p-5 space-y-3">
        {PROVIDERS.map((provider) => {
          const isConfigured = Boolean(configured[provider.id]);
          const isBusy = busy === provider.id;
          return (
            <div key={provider.id} className="rounded-xl border border-slate-200 dark:border-slate-800 p-3.5 sm:p-4">
              <div className="flex items-start justify-between gap-3">
                <div className="min-w-0">
                  <div className="flex flex-wrap items-center gap-2">
                    <h4 className="text-xs font-semibold text-slate-900 dark:text-white">{provider.name}</h4>
                    {isConfigured && <span className="inline-flex items-center gap-1 text-[10px] text-emerald-700 dark:text-emerald-300"><CheckCircle2 className="w-3 h-3" /> Enregistrée</span>}
                  </div>
                  <p className="mt-0.5 text-[10px] text-slate-500 dark:text-slate-400">{provider.detail}</p>
                </div>
                {isConfigured && (
                  <button type="button" onClick={() => removeKey(provider.id)} disabled={Boolean(busy)} className="inline-flex items-center gap-1 text-[10px] text-rose-600 dark:text-rose-400 hover:underline disabled:opacity-50">
                    <Trash2 className="w-3 h-3" /> Supprimer
                  </button>
                )}
              </div>

              {!isConfigured && (
                <form onSubmit={(event) => saveKey(provider.id, event)} className="mt-3 flex flex-col sm:flex-row gap-2">
                  <div className="flex min-w-0 flex-1 items-center gap-2 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 focus-within:ring-2 focus-within:ring-blue-500/30">
                    <input
                      type={visible[provider.id] ? 'text' : 'password'}
                      value={values[provider.id] ?? ''}
                      onChange={(event) => setValues((current) => ({ ...current, [provider.id]: event.target.value }))}
                      autoComplete="off"
                      autoCapitalize="none"
                      spellCheck={false}
                      maxLength={256}
                      placeholder={'Clé API ' + provider.name}
                      aria-label={'Clé API ' + provider.name}
                      className="min-w-0 flex-1 bg-transparent py-2.5 text-xs text-slate-900 dark:text-white outline-none placeholder:text-slate-400"
                      disabled={Boolean(busy)}
                    />
                    <button type="button" onClick={() => setVisible((current) => ({ ...current, [provider.id]: !current[provider.id] }))} aria-label={visible[provider.id] ? 'Masquer la clé' : 'Afficher la clé'} className="p-1 text-slate-500 hover:text-slate-800 dark:hover:text-slate-200">
                      {visible[provider.id] ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                  <button type="submit" disabled={Boolean(busy) || !(values[provider.id] ?? '').trim()} className="inline-flex items-center justify-center gap-2 rounded-lg bg-slate-900 dark:bg-white px-3 py-2.5 text-[11px] font-semibold text-white dark:text-slate-900 hover:opacity-90 disabled:opacity-50">
                    {isBusy ? <LoaderCircle className="w-3.5 h-3.5 animate-spin" /> : <ShieldCheck className="w-3.5 h-3.5" />}
                    Enregistrer
                  </button>
                </form>
              )}
              {errors[provider.id] && <p role="alert" className="mt-2 text-[10px] text-rose-600 dark:text-rose-400">{errors[provider.id]}</p>}
              {messages[provider.id] && <p role="status" className="mt-2 text-[10px] text-emerald-700 dark:text-emerald-300">{messages[provider.id]}</p>}
            </div>
          );
        })}
      </div>
      <p className="px-4 sm:px-5 pb-4 text-[10px] leading-relaxed text-slate-500 dark:text-slate-400">
        Les clés sont envoyées au serveur en HTTPS puis conservées dans des cookies chiffrés, HttpOnly et propres à chaque service. Elles ne sont pas ajoutées aux messages ni au stockage local du navigateur. Elles alimentent les fonctions prévues : analyse IA (Groq), données de chaîne (Alchemy/Helius), historique Base (Basescan), enrichissement et cours (CoinGecko), données de marché prioritaires (CoinStats), vérification ponctuelle (CoinMarketCap). Le badge « Enregistrée » confirme uniquement le stockage : Meridian ne teste pas automatiquement la validité ni les quotas de chaque clé.
      </p>
    </section>
  );
}


export function CoinStatsChatKeyPrompt({ onAuthChange }: { onAuthChange?: (authenticated: boolean) => void } = {}) {
  const [authenticated, setAuthenticated] = useState<boolean | null>(null);
  const [password, setPassword] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  useEffect(() => {
    let active = true;
    fetch('/api/auth', { credentials: 'same-origin', cache: 'no-store' })
      .then(async (response) => {
        const data = await response.json().catch(() => ({}));
        if (!response.ok) throw new Error(data.error || 'Accès sécurisé indisponible.');
        if (active) setAuthenticated(Boolean(data.authenticated));
      })
      .catch((reason) => {
        if (active) {
          setAuthenticated(false);
          setError(reason instanceof Error ? reason.message : 'Impossible de vérifier la connexion.');
        }
      });
    return () => { active = false; };
  }, []);

  useEffect(() => {
    onAuthChange?.(authenticated === true);
  }, [authenticated, onAuthChange]);

  const signIn = async (event: FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/auth', {
        method: 'POST',
        credentials: 'same-origin',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ password }),
      });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Connexion impossible.');
      setPassword('');
      setAuthenticated(true);
      // Refresh dashboard badges after the secure session cookie is issued.
      window.dispatchEvent(new Event('meridian:api-keys-updated'));
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Connexion impossible.');
    } finally {
      setBusy(false);
    }
  };

  const signOut = async () => {
    setBusy(true);
    setError('');
    try {
      const response = await fetch('/api/auth', { method: 'DELETE', credentials: 'same-origin' });
      const data = await response.json().catch(() => ({}));
      if (!response.ok) throw new Error(data.error || 'Déconnexion impossible.');
      setAuthenticated(false);
      setPassword('');
    } catch (reason) {
      setError(reason instanceof Error ? reason.message : 'Déconnexion impossible.');
    } finally {
      setBusy(false);
    }
  };

  if (authenticated === null) {
    return <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-4 text-xs text-slate-500">Vérification de la session sécurisée…</div>;
  }

  if (!authenticated) {
    return (
      <section className="rounded-2xl border border-amber-500/30 bg-white dark:bg-slate-950/70 p-4 sm:p-5 space-y-3">
        <div className="flex items-center gap-2 text-slate-900 dark:text-white">
          <LockKeyhole className="w-4 h-4 text-amber-500" />
          <h3 className="text-sm font-semibold">Réglages réservés au propriétaire</h3>
        </div>
        <p className="text-xs leading-relaxed text-slate-600 dark:text-slate-300">
          Connecte-toi avec le mot de passe privé configuré par le propriétaire de Meridian. Les réglages et les clés restent cachés sans lui.
        </p>
        <form onSubmit={signIn} className="flex flex-col sm:flex-row gap-2">
          <input
            type="password"
            value={password}
            onChange={(event) => setPassword(event.target.value)}
            autoComplete="current-password"
            maxLength={256}
            placeholder="Mot de passe Meridian"
            aria-label="Mot de passe Meridian"
            className="min-w-0 flex-1 rounded-lg border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 px-3 py-2.5 text-xs text-slate-900 dark:text-white outline-none focus:ring-2 focus:ring-blue-500/30"
            disabled={busy || Boolean(error.startsWith('Accès protégé non configuré'))}
          />
          <button type="submit" disabled={busy || password.length < 16} className="rounded-lg bg-slate-900 dark:bg-white px-4 py-2.5 text-xs font-semibold text-white dark:text-slate-900 disabled:opacity-50">
            {busy ? 'Connexion…' : 'Se connecter'}
          </button>
        </form>
        {error && <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}
        <p className="text-[10px] text-slate-500">Session valable 8 heures. Le mot de passe doit comporter au moins 16 caractères et être défini dans les variables d’environnement Preview de Vercel.</p>
      </section>
    );
  }

  return (
    <div className="space-y-2">
      {error && <p role="alert" className="text-xs text-rose-600 dark:text-rose-400">{error}</p>}
      <div className="flex justify-end">
        <button type="button" onClick={signOut} disabled={busy} className="inline-flex items-center gap-1.5 text-[10px] text-slate-500 hover:text-slate-800 dark:hover:text-slate-200 disabled:opacity-50">
          <LogOut className="w-3 h-3" /> Se déconnecter
        </button>
      </div>
      <p className="text-[10px] leading-relaxed text-slate-500 dark:text-slate-400">
        La déconnexion ferme la session, mais ne supprime pas les clés chiffrées enregistrées dans ce navigateur. Pour effacer une clé, utilise « Supprimer » sur le fournisseur concerné.
      </p>
      <ApiKeyManager />
    </div>
  );
}
