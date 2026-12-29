export interface PlanProgressEntry {
  completedAt: string;
}

export type PlanProgress = Record<string, PlanProgressEntry>;
export const PLAN_PROGRESS_KEY = 'meridian.plan_progress.v1';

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
