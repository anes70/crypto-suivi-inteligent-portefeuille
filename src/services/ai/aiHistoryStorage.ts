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
    (value.outcomeCheckpoints === undefined ||\n      (Array.isArray(value.outcomeCheckpoints) &&\n        value.outcomeCheckpoints.length <= 3 &&\n        value.outcomeCheckpoints.every((item: any) =>\n          item !== null &&\n          typeof item === 'object' &&\n          ['1h', '24h', '7d'].includes(item.horizon) &&\n          isFiniteNumber(item.targetAt) &&\n          (item.observation === null ||\n            (item.observation !== null &&\n              typeof item.observation === 'object' &&\n              isFiniteNumber(item.observation.observedAt) &&\n              item.observation.observedAt >= value.generatedAt &&\n              isFiniteNumber(item.observation.priceUsd) &&\n              item.observation.priceUsd > 0))\n        ))) &&\n    (value.outcomeObservations === undefined ||
      (Array.isArray(value.outcomeObservations) &&
        value.outcomeObservations.length <= 20 &&
        value.outcomeObservations.every((item: any) =>
          item !== null &&
          typeof item === 'object' &&
          isFiniteNumber(item.observedAt) &&
          item.observedAt >= value.generatedAt &&
          isFiniteNumber(item.priceUsd) &&
          item.priceUsd > 0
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
