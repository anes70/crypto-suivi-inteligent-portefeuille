import test from 'node:test';
import assert from 'node:assert/strict';
import type { AiTokenAnalysis } from '../../types/ai';
import {
  clearTokenAiHistory,
  createTokenAiHistoryBackup,
  loadTokenAiHistory,
  restoreTokenAiHistoryBackup,
  saveTokenAiAnalysis,
} from './aiHistoryStorage';

class MemoryStorage {
  private values = new Map<string, string>();
  getItem(key: string) { return this.values.get(key) ?? null; }
  setItem(key: string, value: string) { this.values.set(key, value); }
  removeItem(key: string) { this.values.delete(key); }
  clear() { this.values.clear(); }
}

const storage = new MemoryStorage();
Object.defineProperty(globalThis, 'localStorage', {
  configurable: true,
  value: storage,
});

function analysis(id: string, generatedAt: number): AiTokenAnalysis {
  return {
    id,
    decision: 'RENFORCER',
    summary: 'Test backup',
    scores: {
      confidence: 70,
      risk: 30,
      potential: 75,
      reinforcementStrength: 60,
      horizon: 'Moyen terme',
    },
    priceLevels: {
      targetPriceUsd: 120,
      takeProfitUsd: 130,
      stopLossUsd: 90,
      idealBuyZone: { minUsd: 95, maxUsd: 100 },
      dangerZone: { minUsd: 80, maxUsd: 90 },
    },
    reasoning: ['Élément de test'],
    provider: 'groq',
    model: 'test',
    generatedAt,
    priceAtAnalysisUsd: 100,
  };
}

test('exports and restores a token history with its audit data intact', () => {
  storage.clear();
  saveTokenAiAnalysis('base', '0xabc', analysis('older', 1_000));
  saveTokenAiAnalysis('base', '0xabc', analysis('newer', 2_000));

  const backup = createTokenAiHistoryBackup('base', '0xabc');
  clearTokenAiHistory('base', '0xabc');
  const restored = restoreTokenAiHistoryBackup('base', '0xabc', backup);

  assert.deepEqual(restored.map((item) => item.id), ['newer', 'older']);
  assert.deepEqual(loadTokenAiHistory('base', '0xabc'), restored);
});

test('rejects a backup belonging to another token without changing local history', () => {
  storage.clear();
  saveTokenAiAnalysis('base', '0xabc', analysis('keep-me', 1_000));
  const backup = createTokenAiHistoryBackup('base', '0xabc');

  assert.throws(
    () => restoreTokenAiHistoryBackup('base', '0xdef', backup),
    /ne correspond pas/
  );
  assert.deepEqual(loadTokenAiHistory('base', '0xabc').map((item) => item.id), ['keep-me']);
});

test('rejects malformed or partially invalid backups instead of importing partial data', () => {
  storage.clear();
  assert.throws(
    () => restoreTokenAiHistoryBackup('base', '0xabc', '{bad json'),
    /JSON valide/
  );

  const invalid = JSON.stringify({
    format: 'meridian-ai-history',
    version: 1,
    chain: 'base',
    tokenAddress: '0xabc',
    exportedAt: Date.now(),
    analyses: [{ id: 'not-an-analysis' }],
  });
  assert.throws(
    () => restoreTokenAiHistoryBackup('base', '0xabc', invalid),
    /analyses invalides/
  );
  assert.deepEqual(loadTokenAiHistory('base', '0xabc'), []);
});
