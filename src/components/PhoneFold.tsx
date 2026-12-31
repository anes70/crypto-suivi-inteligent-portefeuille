import { useEffect, useState, type ReactNode } from 'react';

const PHONE = '(max-width: 639px)';

/** Sur téléphone, le contenu secondaire reste replié (et n'est chargé qu'à l'ouverture). */
export function PhoneFold({ title, children }: { title: string; children: ReactNode }) {
  const [isPhone, setIsPhone] = useState(() => window.matchMedia(PHONE).matches);
  const [open, setOpen] = useState(false);

  useEffect(() => {
    const query = window.matchMedia(PHONE);
    const update = () => setIsPhone(query.matches);
    query.addEventListener('change', update);
    return () => query.removeEventListener('change', update);
  }, []);

  if (!isPhone) return <>{children}</>;
  return (
    <div className="space-y-3">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
        className="glass-panel w-full rounded-xl px-4 py-3.5 flex items-center justify-between gap-3 text-sm font-semibold text-slate-900 dark:text-white cursor-pointer"
      >
        {title}
        <span aria-hidden="true" className="text-slate-400">{open ? '−' : '+'}</span>
      </button>
      {open && children}
    </div>
  );
}
