import { useState, type ChangeEvent } from 'react';
import { exportSettings, importSettings } from '../services/settings/settingsBackup';

export function SettingsBackupCard() {
  const [message, setMessage] = useState('');

  const download = () => {
    const url = URL.createObjectURL(new Blob([exportSettings(localStorage)], { type: 'application/json' }));
    const link = document.createElement('a');
    link.href = url;
    link.download = `meridian-reglages-${new Date().toISOString().slice(0, 10)}.json`;
    link.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
    setMessage('Fichier créé dans tes téléchargements.');
  };

  const load = async (event: ChangeEvent<HTMLInputElement>) => {
    const input = event.target;
    const file = input.files?.[0];
    if (!file) return;
    try {
      if (file.size > 1_000_000) throw new Error('Ce fichier est trop gros pour être une sauvegarde.');
      const text = await file.text();
      if (!window.confirm('Remplacer les réglages de cet appareil par ceux du fichier ?')) return;
      importSettings(localStorage, text);
      window.location.reload();
    } catch (error) {
      setMessage(error instanceof Error ? error.message : 'Import impossible.');
    } finally {
      input.value = '';
    }
  };

  return (
    <section className="glass-panel rounded-xl p-5 space-y-3">
      <div>
        <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Mes réglages : téléphone ↔ ordinateur</h2>
        <p className="mt-1 text-xs text-slate-500 dark:text-slate-400">
          Enregistre sur un appareil, puis ouvre le fichier sur l’autre : wallets suivis, prix d’achat, pourcentages, alertes, notes. Les clés API ne sont pas dans le fichier : saisis-les sur chaque appareil.
        </p>
      </div>
      <div className="flex flex-col sm:flex-row gap-2">
        <button type="button" onClick={download} className="rounded-lg bg-slate-900 dark:bg-white px-4 py-2.5 text-xs font-semibold text-white dark:text-slate-900 cursor-pointer">
          Enregistrer mes réglages
        </button>
        <label className="rounded-lg border border-slate-300 dark:border-slate-700 px-4 py-2.5 text-center text-xs font-semibold text-slate-900 dark:text-white cursor-pointer">
          Ouvrir un fichier de réglages
          <input type="file" accept="application/json,.json" onChange={load} className="sr-only" />
        </label>
      </div>
      {message && <p role="status" className="text-xs text-slate-600 dark:text-slate-300">{message}</p>}
    </section>
  );
}
