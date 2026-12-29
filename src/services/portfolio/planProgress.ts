import { getAssetFamily } from './assetFamily';
import type { TokenHolding } from '../../types/portfolio';

export interface PlanProgressEntry {
  completedAt: string;
}

export type PlanProgress = Record<string, PlanProgressEntry>;
export const PLAN_PROGRESS_KEY = 'meridian.plan_progress.v1';

export function progressTokenKey(holding: Pick<TokenHolding, 'chain' | 'address' | 'isNative'>): string {
  const family = getAssetFamily(holding);
  return family ? `family:${family}` : `${holding.chain}:${holding.address}`;
}

export function isValidPlanProgress(value: unknown): value is PlanProgress {
  return !!value && typeof value === 'object' && !Array.isArray(value)
    && Object.entries(value).every(([key, entry]) => key.length > 0 && !!entry && typeof entry === 'object'
      && typeof (entry as PlanProgressEntry).completedAt === 'string'
      && Number.isFinite(Date.parse((entry as PlanProgressEntry).completedAt)));
}

export function loadPlanProgress(): PlanProgress {
  try {
    const saved: unknown = JSON.parse(localStorage.getItem(PLAN_PROGRESS_KEY) || 'null');
    return isValidPlanProgress(saved) ? saved : {};
  } catch { return {}; }
}

export function savePlanProgress(progress: PlanProgress): void {
  try { localStorage.setItem(PLAN_PROGRESS_KEY, JSON.stringify(progress)); } catch { /* stockage indisponible */ }
}

export function togglePlanStep(progress: PlanProgress, stepId: string, now = new Date()): PlanProgress {
  if (progress[stepId]) {
    const next = { ...progress };
    delete next[stepId];
    return next;
  }
  return { ...progress, [stepId]: { completedAt: now.toISOString() } };
}

export function clearSellProgress(progress: PlanProgress, tokenKey: string): PlanProgress {
  const prefix = `${tokenKey}:SELL:`;
  const kept = Object.fromEntries(Object.entries(progress).filter(([id]) => !id.startsWith(prefix)));
  return Object.keys(kept).length === Object.keys(progress).length ? progress : kept;
}

export function clearActionProgress(progress: PlanProgress, tokenKey: string, action: string): PlanProgress {
  const prefix = `${tokenKey}:${action}:`;
  const kept = Object.fromEntries(Object.entries(progress).filter(([id]) => !id.startsWith(prefix)));
  return Object.keys(kept).length === Object.keys(progress).length ? progress : kept;
}

export function makePlanStepId(input: {
  tokenKey: string;
  action: string;
  bucket: string;
  targetPct: number;
  trancheUsd: number;
  gapUsd: number;
  step: number;
  now?: Date;
}): string {
  const now = input.now ?? new Date();
  const month = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  return `${input.tokenKey}:${input.action}:${month}:${input.bucket}:${input.targetPct}:${input.trancheUsd.toFixed(2)}:${input.gapUsd.toFixed(2)}:${input.step}`;
}

export function makeCycleSellStepId(tokenKey: string, computedAt: number, higherPct: number): string {
  return `${tokenKey}:SELL:${computedAt}:${higherPct}`;
}
