import { useState } from 'react';
import { buildAssetAllocation, type AllocationSlice } from '../services/portfolio/assetAllocation';
import type { TokenHolding } from '../types/portfolio';
import { formatUsd } from '../utils/format';

const COLORS = ['#B4D94C', '#F2A154', '#667CE8', '#8FD16A', '#A9D8E6', '#C5E4EE', '#5B6CF0', '#9B5CF6', '#64808F', '#3654B8', '#C6E858', '#E86A45'];
const CHAINS: Record<string, string> = { base: 'Base', solana: 'Solana', robinhood: 'Robinhood' };
const FAMILIES = { BTC: 'Bitcoin', ETH: 'Ethereum', SOL: 'Solana' };
const percent = (value: number) => (value < 0.1 ? '< 0,1%' : `${value.toFixed(2).replace('.', ',')}%`);

function Logo({ slice }: { slice: AllocationSlice }) {
  const [broken, setBroken] = useState(false);
  if (slice.logoUrl && !broken) {
    return <img src={slice.logoUrl} alt="" onError={() => setBroken(true)} className="w-5 h-5 rounded-full shrink-0 object-cover" />;
  }
  return (
    <span className="w-5 h-5 rounded-full shrink-0 flex items-center justify-center bg-slate-200 dark:bg-slate-700 text-[9px] font-bold text-slate-700 dark:text-slate-200">
      {slice.label.slice(0, 1)}
    </span>
  );
}

export function AssetAllocationCard({ holdings }: { holdings: TokenHolding[] }) {
  const { slices, families } = buildAssetAllocation(holdings);
  const [picked, setPicked] = useState<string | null>(null);
  if (!slices.length) return null;
  const found = slices.findIndex((s, i) => `${s.label}:${i}` === picked);
  const index = found < 0 ? 0 : found;
  const selected = slices[index];
  let offset = 0;

  return (
    <section className="glass-panel rounded-xl p-4 sm:p-6 space-y-4">
      <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Répartition par crypto</h2>
      <div className="flex flex-col md:flex-row items-center gap-5">
        <div className="relative w-60 h-60 shrink-0">
          {/* Rayon 15,915 : la circonférence vaut 100, donc un trait = un pourcentage. */}
          <svg viewBox="0 0 42 42" className="w-full h-full -rotate-90" role="img" aria-label="Proportions du portefeuille">
            {slices.map((slice, i) => {
              const gap = slices.length > 1 ? Math.min(0.4, slice.pct / 2) : 0;
              const circle = (
                <circle key={`${slice.label}:${i}`} cx="21" cy="21" r="15.915" fill="none" stroke={COLORS[i % COLORS.length]}
                  strokeWidth={i === index ? 6 : 5} className="cursor-pointer" onClick={() => setPicked(`${slice.label}:${i}`)}
                  strokeDasharray={`${slice.pct - gap} ${100 - slice.pct + gap}`} strokeDashoffset={-offset} />
              );
              offset += slice.pct;
              return circle;
            })}
          </svg>
          <div className="absolute inset-0 flex flex-col items-center justify-center pointer-events-none text-center">
            <span className="flex items-center gap-1.5 text-sm font-medium text-slate-900 dark:text-white">
              <Logo key={selected.label} slice={selected} />
              {selected.label}
            </span>
            <span className="mt-1 font-mono text-xl font-bold tabular-nums text-slate-900 dark:text-white">{formatUsd(selected.valueUsd)}</span>
            <span className="text-xs text-slate-500 dark:text-slate-400">{percent(selected.pct)}</span>
            {selected.chains.length > 1 && (
              <span className="text-[10px] text-slate-500 dark:text-slate-400">{selected.chains.map((c) => CHAINS[c] ?? c).join(' + ')}</span>
            )}
          </div>
        </div>
        <ul className="w-full grid grid-cols-2 gap-x-3 gap-y-1 self-center">
          {slices.map((slice, i) => (
            <li key={`${slice.label}:${i}`} className="min-w-0">
              <button
                type="button"
                aria-pressed={i === index}
                onClick={() => setPicked(`${slice.label}:${i}`)}
                className={`w-full flex items-center gap-1.5 rounded-md px-1.5 py-1.5 text-xs cursor-pointer ${i === index ? 'bg-slate-100 dark:bg-slate-800' : ''}`}
              >
                <Logo slice={slice} />
                <span className="truncate font-medium text-slate-900 dark:text-white">{slice.label}</span>
                <span className="ml-auto font-mono tabular-nums text-slate-900 dark:text-white">{percent(slice.pct)}</span>
                <span className="w-1.5 h-1.5 shrink-0" style={{ background: COLORS[i % COLORS.length] }} />
              </button>
            </li>
          ))}
        </ul>
      </div>
      {families.length > 0 && (
        <p className="text-xs text-slate-500 dark:text-slate-400">
          Exposition totale, tokens liés compris : {families.map((f) => `${FAMILIES[f.family]} ${percent(f.pct)}`).join(' · ')}
        </p>
      )}
    </section>
  );
}
