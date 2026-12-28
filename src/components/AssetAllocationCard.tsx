import { buildAssetAllocation } from '../services/portfolio/assetAllocation';
import type { TokenHolding } from '../types/portfolio';
import { formatUsd } from '../utils/format';

const COLORS = ['#F59E0B', '#8B5CF6', '#10B981', '#3B82F6', '#EC4899', '#14B8A6', '#94A3B8'];
const CHAINS: Record<string, string> = { base: 'Base', solana: 'Solana', robinhood: 'Robinhood' };
const percent = (value: number) => `${value.toFixed(1)} %`;

export function AssetAllocationCard({ holdings }: { holdings: TokenHolding[] }) {
  const slices = buildAssetAllocation(holdings);
  if (!slices.length) return null;
  let offset = 0;

  return (
    <section className="glass-panel rounded-xl p-5 sm:p-6 space-y-4">
      <h2 className="text-sm font-semibold text-slate-900 dark:text-white">Répartition par crypto</h2>
      <div className="flex flex-col md:flex-row items-center gap-5">
        {/* Rayon 15,915 : la circonférence vaut 100, donc un trait = un pourcentage. */}
        <svg viewBox="0 0 42 42" className="w-40 h-40 shrink-0 -rotate-90" role="img" aria-label="Proportions du portefeuille">
          {slices.map((slice, i) => {
            const circle = (
              <circle key={slice.label + i} cx="21" cy="21" r="15.915" fill="none" stroke={COLORS[i % COLORS.length]} strokeWidth="6"
                strokeDasharray={`${slice.pct} ${100 - slice.pct}`} strokeDashoffset={-offset} />
            );
            offset += slice.pct;
            return circle;
          })}
        </svg>
        <ul className="w-full space-y-2.5">
          {slices.map((slice, i) => (
            <li key={slice.label + i} className="space-y-0.5">
              <div className="flex items-center justify-between gap-3 text-sm">
                <span className="flex items-center gap-2 min-w-0 text-slate-900 dark:text-white">
                  <span className="w-2.5 h-2.5 rounded-full shrink-0" style={{ background: COLORS[i % COLORS.length] }} />
                  <span className="truncate">{slice.label}</span>
                </span>
                <span className="font-mono tabular-nums whitespace-nowrap text-slate-900 dark:text-white">
                  <strong>{percent(slice.pct)}</strong>
                  <span className="ml-2 text-xs text-slate-500 dark:text-slate-400">{formatUsd(slice.valueUsd)}</span>
                </span>
              </div>
              {slice.parts.length > 1 && (
                <p className="pl-[18px] text-[11px] text-slate-500 dark:text-slate-400">
                  {slice.parts.map((p) => `${p.symbol} ${CHAINS[p.chain] ?? p.chain} ${formatUsd(p.valueUsd)}`).join(' · ')}
                </p>
              )}
            </li>
          ))}
        </ul>
      </div>
    </section>
  );
}
