import type { ActiveChainId } from '../../types/chain';
import type { AiTokenAnalysis } from '../../types/ai';

const AI_HISTORY_KEY = 'meridian.ai_analysis_history.v1';
const MAX_HISTORY_PER_TOKEN = 15;

const VALID_DECISIONS = new Set([
  'CONSERVER',
  'RENFORCER',
  'VENDRE',
  'PRENDRE PROFITS',
  'ATTENDRE',
  'ÉVITER',
]);
const VALID_HORIZONS = new Set(['Court terme', 'Moyen terme', 'Long terme']);

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

const CHECKPOINT_RULES = {
  '1h': { offsetMs: 60 * 60_000, toleranceMs: 20 * 60_000 },
  '24h': { offsetMs: 24 * 60 * 60_000, toleranceMs: 3 * 60 * 60_000 },
  '7d': { offsetMs: 7 * 24 * 60 * 60_000, toleranceMs: 12 * 60 * 60_000 },
} as const;

function isValidOutcomeCheckpoint(item: any, generatedAt: number): boolean {
  if (
    item === null ||
    typeof item !== 'object' ||
    !Object.prototype.hasOwnProperty.call(CHECKPOINT_RULES, item.horizon)
  ) return false;

  const rule = CHECKPOINT_RULES[item.horizon as keyof typeof CHECKPOINT_RULES];
  const expectedTargetAt = generatedAt + rule.offsetMs;
  if (!isFiniteNumber(item.targetAt) || item.targetAt !== expectedTargetAt) return false;
  if (item.observation === null) return true;

  const observation = item.observation;
  return (
    observation !== null &&
    typeof observation === 'object' &&
    isFiniteNumber(observation.observedAt) &&
    observation.observedAt >= generatedAt &&
    Math.abs(observation.observedAt - expectedTargetAt) <= rule.toleranceMs &&
    isFiniteNumber(observation.priceUsd) &&
    observation.priceUsd > 0 &&
    (observation.source === undefined ||
      observation.source === 'manual' ||
      observation.source === 'ohlcv')
  );
}

function isValidPriceRange(value: any): boolean {
  return (
    value !== null &&
    typeof value === 'object' &&
    isFiniteNumber(value.minUsd) &&
    value.minUsd > 0 &&
    isFiniteNumber(value.maxUsd) &&
    value.maxUsd > 0 &&
    value.minUsd <= value.maxUsd
  );
}

function isAiTokenAnalysis(value: any): value is AiTokenAnalysis {
  return (
    value !== null &&
    typeof value === 'object' &&
    typeof value.id === 'string' &&
    typeof value.summary === 'string' &&
    VALID_DECISIONS.has(value.decision) &&
    value.scores !== null &&
    typeof value.scores === 'object' &&
    ['confidence', 'risk', 'potential', 'reinforcementStrength'].every(
      (key) =>
        isFiniteNumber(value.scores[key]) &&
        value.scores[key] >= 0 &&
        value.scores[key] <= 100
    ) &&
    VALID_HORIZONS.has(value.scores.horizon) &&
    value.priceLevels !== null &&
    typeof value.priceLevels === 'object' &&
    isFiniteNumber(value.priceLevels.targetPriceUsd) &&
    value.priceLevels.targetPriceUsd > 0 &&
    isFiniteNumber(value.priceLevels.takeProfitUsd) &&
    value.priceLevels.takeProfitUsd > 0 &&
    isFiniteNumber(value.priceLevels.stopLossUsd) &&
    value.priceLevels.stopLossUsd > 0 &&
    isValidPriceRange(value.priceLevels.idealBuyZone) &&
    isValidPriceRange(value.priceLevels.dangerZone) &&
    Array.isArray(value.reasoning) &&
    value.reasoning.every((item: unknown) => typeof item === 'string') &&
    (value.provider === 'groq' || value.provider === 'gemini') &&
    typeof value.model === 'string' &&
    isFiniteNumber(value.generatedAt) &&
    isFiniteNumber(value.priceAtAnalysisUsd) &&
    value.priceAtAnalysisUsd > 0 &&
    (value.dataQualityWarnings === undefined ||
      (Array.isArray(value.dataQualityWarnings) &&
        value.dataQualityWarnings.every((item: unknown) => typeof item === 'string'))) &&
    (value.outcomeCheckpoints === undefined ||
      (Array.isArray(value.outcomeCheckpoints) &&
        value.outcomeCheckpoints.length <= 3 &&
        new Set(value.outcomeCheckpoints.map((item: any) => item?.horizon)).size ===
          value.outcomeCheckpoints.length &&
        value.outcomeCheckpoints.every((item: any) =>
          isValidOutcomeCheckpoint(item, value.generatedAt)
        ))) &&
    (value.outcomeObservations === undefined ||
      (Array.isArray(value.outcomeObservations) &&
        value.outcomeObservations.length <= 20 &&
        value.outcomeObservations.every((item: any) =>
          item !== null &&
          typeof item === 'object' &&
          isFiniteNumber(item.observedAt) &&
          item.observedAt >= value.generatedAt &&
          isFiniteNumber(item.priceUsd) &&
          item.priceUsd > 0 &&
          (item.source === undefined || item.source === 'manual' || item.source === 'ohlcv')
        ))) &&
    (value.decisionAudit === undefined ||
      (value.decisionAudit !== null &&
        typeof value.decisionAudit === 'object' &&
        ['corroborated', 'mixed', 'contradicted', 'insufficient'].includes(value.decisionAudit.status) &&
        typeof value.decisionAudit.title === 'string' &&
        typeof value.decisionAudit.explanation === 'string' &&
        Array.isArray(value.decisionAudit.evidence) &&
        value.decisionAudit.evidence.every((item: unknown) => typeof item === 'string')))
  );
}

export function makeAiHistoryKey(
  chain: ActiveChainId,
  tokenAddress: string
): string {
  const normalized =
    chain !== 'solana' ? tokenAddress.toLowerCase() : tokenAddress.trim();
  return `${chain}:${normalized}`;
}

function readAllHistoryStrict(): Record<string, AiTokenAnalysis[]> {
  let raw: string | null;
  try {
    raw = localStorage.getItem(AI_HISTORY_KEY);
  } catch {
    throw new Error('Impossible de lire le stockage local ; aucune donnée ne sera remplacée.');
  }
  if (!raw) return {};

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error('Historique local illisible : exportez ou récupérez les données avant toute modification.');
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw new Error('Structure de l’historique local invalide ; aucune donnée ne sera remplacée.');
  }

  for (const [key, value] of Object.entries(parsed)) {
    if (!key || !Array.isArray(value)) {
      throw new Error('Historique local incohérent ; aucune donnée ne sera remplacée.');
    }
  }
  return parsed as Record<string, AiTokenAnalysis[]>;
}

function loadAllHistory(): Record<string, AiTokenAnalysis[]> {
  try {
    return readAllHistoryStrict();
  } catch {
    return {};
  }
}

function persistAllHistory(all: Record<string, AiTokenAnalysis[]>): void {
  try {
    localStorage.setItem(AI_HISTORY_KEY, JSON.stringify(all));
  } catch {
    throw new Error('Écriture impossible (stockage désactivé ou saturé) ; les données existantes sont conservées.');
  }
}

export function loadTokenAiHistory(
  chain: ActiveChainId,
  tokenAddress: string
): AiTokenAnalysis[] {
  const all = loadAllHistory();
  const key = makeAiHistoryKey(chain, tokenAddress);
  const list = all[key];
  return Array.isArray(list) ? list.filter(isAiTokenAnalysis) : [];
}

export function saveTokenAiAnalysis(
  chain: ActiveChainId,
  tokenAddress: string,
  analysis: AiTokenAnalysis
): AiTokenAnalysis[] {
  if (!isAiTokenAnalysis(analysis)) {
    throw new Error('Analyse invalide : elle ne peut pas être enregistrée dans l’historique.');
  }
  const all = readAllHistoryStrict();
  const key = makeAiHistoryKey(chain, tokenAddress);
  const existing = Array.isArray(all[key]) ? all[key].filter(isAiTokenAnalysis) : [];
  const next = [analysis, ...existing.filter((item) => item.id !== analysis.id)].slice(
    0,
    MAX_HISTORY_PER_TOKEN
  );
  all[key] = next;
  persistAllHistory(all);
  return next;
}

export function clearTokenAiHistory(
  chain: ActiveChainId,
  tokenAddress: string
): AiTokenAnalysis[] {
  const all = readAllHistoryStrict();
  const key = makeAiHistoryKey(chain, tokenAddress);
  delete all[key];
  persistAllHistory(all);
  return [];
}


export interface AiHistoryBackup {
  format: 'meridian-ai-history';
  version: 1;
  chain: ActiveChainId;
  tokenAddress: string;
  exportedAt: number;
  analyses: AiTokenAnalysis[];
}

export function createTokenAiHistoryBackup(
  chain: ActiveChainId,
  tokenAddress: string
): string {
  const all = readAllHistoryStrict();
  const key = makeAiHistoryKey(chain, tokenAddress);
  const stored = all[key];
  const backup: AiHistoryBackup = {
    format: 'meridian-ai-history',
    version: 1,
    chain,
    tokenAddress,
    exportedAt: Date.now(),
    analyses: Array.isArray(stored) ? stored.filter(isAiTokenAnalysis) : [],
  };
  return JSON.stringify(backup, null, 2);
}

function mergeSameAnalysisHistory(
  existing: AiTokenAnalysis,
  incoming: AiTokenAnalysis
): AiTokenAnalysis {
  // A reused ID with a different generation timestamp is a collision, not
  // an update to the same decision. Keep the newer snapshot intact.
  if (existing.generatedAt !== incoming.generatedAt) {
    return incoming.generatedAt > existing.generatedAt ? incoming : existing;
  }

  const observationsByMinute = new Map<number, NonNullable<AiTokenAnalysis['outcomeObservations']>[number]>();
  for (const observation of [
    ...(incoming.outcomeObservations ?? []),
    ...(existing.outcomeObservations ?? []),
  ]) {
    const minute = Math.floor(observation.observedAt / 60_000);
    const saved = observationsByMinute.get(minute);
    if (
      !saved ||
      (observation.source === 'manual' && saved.source !== 'manual') ||
      (observation.source === saved.source && observation.observedAt > saved.observedAt)
    ) {
      observationsByMinute.set(minute, observation);
    }
  }

  const outcomeObservations = [...observationsByMinute.values()]
    .sort((a, b) => a.observedAt - b.observedAt)
    .slice(-20);

  const checkpointsByHorizon = new Map<string, NonNullable<AiTokenAnalysis['outcomeCheckpoints']>[number]>();
  for (const checkpoint of [
    ...(incoming.outcomeCheckpoints ?? []),
    ...(existing.outcomeCheckpoints ?? []),
  ]) {
    const saved = checkpointsByHorizon.get(checkpoint.horizon);
    if (!saved) {
      checkpointsByHorizon.set(checkpoint.horizon, checkpoint);
      continue;
    }
    if (!saved.observation) {
      checkpointsByHorizon.set(checkpoint.horizon, checkpoint);
      continue;
    }
    if (!checkpoint.observation) continue;

    const savedDistance = Math.abs(saved.observation.observedAt - checkpoint.targetAt);
    const candidateDistance = Math.abs(checkpoint.observation.observedAt - checkpoint.targetAt);
    if (candidateDistance < savedDistance) checkpointsByHorizon.set(checkpoint.horizon, checkpoint);
  }

  // Existing local analysis fields win; backups may only fill missing optional
  // audit/quality data and contribute validated observations/checkpoints.
  return {
    ...incoming,
    ...existing,
    dataQualityWarnings: existing.dataQualityWarnings ?? incoming.dataQualityWarnings,
    dataSourceFreshness: existing.dataSourceFreshness ?? incoming.dataSourceFreshness,
    decisionAudit: existing.decisionAudit ?? incoming.decisionAudit,
    outcomeObservations,
    outcomeCheckpoints: [...checkpointsByHorizon.values()],
  };
}

export function restoreTokenAiHistoryBackup(
  chain: ActiveChainId,
  tokenAddress: string,
  rawBackup: string
): AiTokenAnalysis[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawBackup);
  } catch {
    throw new Error('Le fichier de sauvegarde n’est pas un JSON valide.');
  }

  if (
    !parsed ||
    typeof parsed !== 'object' ||
    (parsed as Record<string, unknown>).format !== 'meridian-ai-history' ||
    (parsed as Record<string, unknown>).version !== 1
  ) {
    throw new Error('Format de sauvegarde Meridian non reconnu.');
  }

  const backup = parsed as Partial<AiHistoryBackup>;
  if (
    backup.chain !== chain ||
    typeof backup.tokenAddress !== 'string' ||
    makeAiHistoryKey(backup.chain, backup.tokenAddress) !== makeAiHistoryKey(chain, tokenAddress)
  ) {
    throw new Error('Cette sauvegarde ne correspond pas au réseau et au token affichés.');
  }
  if (!Array.isArray(backup.analyses) || backup.analyses.length === 0) {
    throw new Error('La sauvegarde ne contient aucune analyse.');
  }

  const imported = backup.analyses.filter(isAiTokenAnalysis);
  if (imported.length !== backup.analyses.length) {
    throw new Error('La sauvegarde contient des analyses invalides ; aucune donnée n’a été importée.');
  }

  const merged = new Map<string, AiTokenAnalysis>();
  for (const analysis of loadTokenAiHistory(chain, tokenAddress)) {
    merged.set(analysis.id, analysis);
  }
  for (const analysis of imported) {
    const existing = merged.get(analysis.id);
    merged.set(
      analysis.id,
      existing ? mergeSameAnalysisHistory(existing, analysis) : analysis
    );
  }

  const all = readAllHistoryStrict();
  const key = makeAiHistoryKey(chain, tokenAddress);
  const next = [...merged.values()]
    .sort((a, b) => b.generatedAt - a.generatedAt)
    .slice(0, MAX_HISTORY_PER_TOKEN);
  all[key] = next;
  persistAllHistory(all);
  return next;
}
