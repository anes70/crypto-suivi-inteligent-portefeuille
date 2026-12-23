import { AlertTriangle, Scale } from 'lucide-react';

export function LegalPage() {
  return (
    <div className="max-w-4xl space-y-5">
      <header className="space-y-2">
        <div className="flex items-center gap-2 text-blue-600 dark:text-blue-400">
          <Scale className="w-5 h-5" />
          <span className="text-xs font-semibold uppercase tracking-wide">Informations</span>
        </div>
        <h1 className="text-xl font-semibold text-slate-900 dark:text-white">Avertissement</h1>
      </header>

      <section className="rounded-xl border-2 border-amber-500/50 bg-amber-500/10 p-5 space-y-3">
        <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300">
          <AlertTriangle className="w-5 h-5" />
          <h2 className="text-sm font-bold">OUTIL EXPÉRIMENTAL — PAS UN CONSEIL FINANCIER</h2>
        </div>
        <p className="text-sm leading-relaxed text-slate-900 dark:text-white">
          Meridian est une version expérimentale destinée au suivi et à l’analyse de données crypto. Les informations, indicateurs, scores et analyses affichés sont fournis à titre informatif uniquement.
        </p>
        <p className="text-sm font-semibold leading-relaxed text-slate-900 dark:text-white">
          Meridian ne constitue pas un conseil en investissement financier et ne recommande pas personnellement d’acheter, de vendre ou de conserver un crypto-actif. Tu restes seul responsable de tes décisions.
        </p>
      </section>
    </div>
  );
}
