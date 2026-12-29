import { useEffect, useState } from 'react';

/** Sans session, les clés enregistrées (dont CoinStats) ne sont pas utilisées : il faut le dire. */
export function SessionExpiredBanner({ section, onSignIn }: { section: string; onSignIn: () => void }) {
  const [signedOut, setSignedOut] = useState(false);

  useEffect(() => {
    let active = true;
    const check = () => {
      fetch('/api/auth', { credentials: 'same-origin', cache: 'no-store' })
        .then(async (response) => {
          const data = await response.json();
          if (active && response.ok) setSignedOut(data.authenticated !== true);
        })
        .catch(() => { /* hors ligne : on n'affirme rien */ });
    };
    check();
    window.addEventListener('meridian:api-keys-updated', check);
    document.addEventListener('visibilitychange', check);
    return () => {
      active = false;
      window.removeEventListener('meridian:api-keys-updated', check);
      document.removeEventListener('visibilitychange', check);
    };
  }, [section]);

  if (!signedOut || section === 'config') return null;
  return (
    <div role="alert" className="rounded-xl border border-rose-500/40 bg-rose-500/10 px-4 py-3 space-y-2">
      <p className="text-xs leading-relaxed text-rose-800 dark:text-rose-200">
        <strong>Tu n’es pas connecté.</strong> CoinStats est coupé : les soldes, les prix et les analyses peuvent être incomplets ou faux.
      </p>
      <button type="button" onClick={onSignIn} className="rounded-lg bg-rose-600 px-4 py-2 text-xs font-semibold text-white cursor-pointer">
        Me connecter
      </button>
    </div>
  );
}
