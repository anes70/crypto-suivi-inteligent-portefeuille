/**
 * Sauvegarde des réglages de cet appareil (téléphone ↔ ordinateur).
 * Les clés API n'y sont jamais : elles sont dans des cookies illisibles par la page.
 */
import { sanitizeCostBasisMap } from '../pnl/costBasisStorage';
import { sanitizeTrackedWallets } from '../../utils/storage';
import { areValidSellPcts } from '../analysis/cycleLevels';
import { areValidTargets } from '../portfolio/longTermPlan';
import { isValidPlanProgress } from '../portfolio/planProgress';

type Store = Pick<Storage, 'getItem' | 'setItem' | 'key' | 'length'>;

const isObject = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v);
const entries = (v: unknown, ok: (entry: Record<string, unknown>) => boolean) =>
  Object.fromEntries(Object.entries(isObject(v) ? v : {}).filter(([, e]) => isObject(e) && ok(e)));

/** Chaque réglage reconnu, avec le nettoyage appliqué à l'import (undefined : refusé). */
const FIELDS: Record<string, (value: unknown) => unknown> = {
  'meridian.tracked_wallets.v1': (v) => (Array.isArray(v) ? sanitizeTrackedWallets(v) : undefined),
  'meridian.preferences.v1': (v) => (isObject(v) ? v : undefined),
  'meridian.cost_basis.v1': (v) => (isObject(v) ? sanitizeCostBasisMap(v) : undefined),
  'meridian.targets.v1': (v) => (areValidTargets(v) ? v : undefined),
  'meridian.sellpct.v1': (v) => (areValidSellPcts(v) ? v : undefined),
  'meridian.smart_alerts.v1': (v) => (Array.isArray(v)
    ? v.filter((a) => isObject(a) && typeof a.id === 'string' && typeof a.tokenAddress === 'string' && typeof a.thresholdValue === 'number')
    : undefined),
  'meridian.token_metadata.v1': (v) => (isObject(v) ? entries(v, (e) => typeof e.tokenAddress === 'string' && Array.isArray(e.tags)) : undefined),
  'meridian.ignored_tokens.v1': (v) => (Array.isArray(v) ? v.filter((x) => typeof x === 'string') : undefined),
  'meridian.plan_progress.v1': (v) => (isValidPlanProgress(v) ? v : undefined),
};

/** Paliers figés : copiés pour que les deux appareils affichent les mêmes prix. */
const CYCLE_PREFIX = 'meridian.cycle.v1.';
const cleanCycle = (v: unknown) => (isObject(v) && typeof v.computedAt === 'number' && typeof v.average === 'number'
  && Array.isArray(v.sell) && v.sell.length > 0 && Array.isArray(v.buy) ? v : undefined);

const cleanerFor = (key: string) =>
  Object.hasOwn(FIELDS, key) ? FIELDS[key] : key.startsWith(CYCLE_PREFIX) ? cleanCycle : null;

export function exportSettings(store: Store, now = new Date()): string {
  const data: Record<string, unknown> = {};
  for (let i = 0; i < store.length; i += 1) {
    const key = store.key(i);
    if (!key || !cleanerFor(key)) continue;
    try { data[key] = JSON.parse(store.getItem(key) ?? 'null'); } catch { /* valeur illisible ignorée */ }
  }
  return JSON.stringify({ app: 'meridian-settings', version: 1, exportedAt: now.toISOString(), data }, null, 2);
}

/** Remplace les réglages présents dans le fichier ; le reste n'est pas touché. */
export function importSettings(store: Store, text: string): number {
  let file: unknown;
  try { file = JSON.parse(text); } catch { throw new Error('Ce fichier n’est pas lisible.'); }
  if (!isObject(file) || file.app !== 'meridian-settings' || !isObject(file.data)) {
    throw new Error('Ce fichier n’est pas une sauvegarde Meridian.');
  }
  let count = 0;
  for (const [key, value] of Object.entries(file.data)) {
    const clean = cleanerFor(key)?.(value);
    if (clean === undefined) continue;
    store.setItem(key, JSON.stringify(clean));
    count += 1;
  }
  if (count === 0) throw new Error('Aucun réglage reconnu dans ce fichier.');
  return count;
}
