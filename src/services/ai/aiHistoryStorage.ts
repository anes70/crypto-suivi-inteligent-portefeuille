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
        value.outcomeCheckpoints.every((item: any) =>
          item !== null &&
          typeof item === 'object' &&
          ['1h', '24h', '7d'].includes(item.horizon) &&
          isFiniteNumber(item.targetAt) &&
          (item.observation === null ||
            (item.observation !== null &&
              typeof item.observation === 'object' &&
              isFiniteNumber(item.observation.observedAt) &&
              item.observation.observedAt >= value.generatedAt &&
              isFiniteNumber(item.observation.priceUsd) &&
              item.observation.priceUsd > 0 &&
              (item.observation.source === undefined ||
                item.observation.source === 'manual' ||
                item.observation.source === 'ohlcv')))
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

function loadAllHistory(): Record<string, AiTokenAnalysis[]> {
  try {
    const raw = localStorage.getItem(AI_HISTORY_KEY);
    if (!raw) return {};
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === 'object' ? parsed : {};
  } catch {
    return {};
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
  const all = loadAllHistory();
  const key = makeAiHistoryKey(chain, tokenAddress);
  const existing = Array.isArray(all[key]) ? all[key].filter(isAiTokenAnalysis) : [];
  const next = [analysis, ...existing.filter((item) => item.id !== analysis.id)].slice(
    0,
    MAX_HISTORY_PER_TOKEN
  );
  all[key] = next;
  try {
    localStorage.setItem(AI_HISTORY_KEY, JSON.stringify(all));
  } catch {
    // ignore storage quota errors
  }
  return next;
}

export function clearTokenAiHistory(
  chain: ActiveChainId,
  tokenAddress: string
): AiTokenAnalysis[] {
  const all = loadAllHistory();
  const key = makeAiHistoryKey(chain, tokenAddress);
  delete all[key];
  try {
    localStorage.setItem(AI_HISTORY_KEY, JSON.stringify(all));
  } catch {
    // ignore
  }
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
  const backup: AiHistoryBackup = {
    format: 'meridian-ai-history',
    version: 1,
    chain,
    tokenAddress,
    exportedAt: Date.now(),
    analyses: loadTokenAiHistory(chain, tokenAddress),
  };
  return JSON.stringify(backup, null, 2);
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
  for (const analysis of loadTokenAiHistory(chain, tokenAddress)) merged.set(analysis.id, analysis);
  for (const analysis of imported) merged.set(analysis.id, analysis);

  const all = loadAllHistory();
  const key = makeAiHistoryKey(chain, tokenAddress);
  const next = [...merged.values()]
    .sort((a, b) => b.generatedAt - a.generatedAt)
    .slice(0, MAX_HISTORY_PER_TOKEN);
  all[key] = next;

  try {
    localStorage.setItem(AI_HISTORY_KEY, JSON.stringify(all));
  } catch {
    throw new Error('Stockage local indisponible ou saturé ; la sauvegarde n’a pas été restaurée.');
  }

  return next;
}
