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
  failReads = false;
  failWrites = false;
  getItem(key: string) {
    if (this.failReads) throw new Error('read blocked');
    return this.values.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    if (this.failWrites) throw new Error('quota exceeded');
    this.values.set(key, value);
  }
  removeItem(key: string) { this.values.delete(key); }
  setRaw(key: string, value: string) { this.values.set(key, value); }
  raw(key: string) { return this.values.get(key) ?? null; }
  clear() {
    this.values.clear();
    this.failReads = false;
    this.failWrites = false;
  }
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

test('refuses to overwrite malformed local JSON when saving or clearing history', () => {
  storage.clear();
  const corrupt = '{not valid json';
  storage.setRaw('meridian.ai_analysis_history.v1', corrupt);

  assert.throws(
    () => saveTokenAiAnalysis('base', '0xabc', analysis('new', 1_000)),
    /Historique local illisible/
  );
  assert.throws(
    () => clearTokenAiHistory('base', '0xabc'),
    /Historique local illisible/
  );
  assert.equal(storage.raw('meridian.ai_analysis_history.v1'), corrupt);
});

test('reports read and quota failures without silently discarding existing data', () => {
  storage.clear();
  saveTokenAiAnalysis('base', '0xabc', analysis('keep-me', 1_000));
  const before = storage.raw('meridian.ai_analysis_history.v1');

  storage.failReads = true;
  assert.throws(
    () => saveTokenAiAnalysis('base', '0xabc', analysis('new', 2_000)),
    /Impossible de lire le stockage local/
  );
  storage.failReads = false;

  storage.failWrites = true;
  assert.throws(
    () => saveTokenAiAnalysis('base', '0xabc', analysis('new', 2_000)),
    /Écriture impossible/
  );
  assert.equal(storage.raw('meridian.ai_analysis_history.v1'), before);
});

test('exports and restores a token history with its audit data intact', () => {
  storage.clear();
  saveTokenAiAnalysis('base', '0xabc', {
    ...analysis('older', 1_000),
    outcomeObservations: [{ observedAt: 2_000, priceUsd: 101, source: 'ohlcv' }],
    outcomeCheckpoints: [{
      horizon: '1h',
      targetAt: 3_601_000,
      observation: { observedAt: 3_600_000, priceUsd: 102, source: 'manual' },
    }],
  });
  saveTokenAiAnalysis('base', '0xabc', analysis('newer', 2_000));

  const backup = createTokenAiHistoryBackup('base', '0xabc');
  clearTokenAiHistory('base', '0xabc');
  const restored = restoreTokenAiHistoryBackup('base', '0xabc', backup);

  assert.deepEqual(restored.map((item) => item.id), ['newer', 'older']);
  assert.equal(restored[1].outcomeObservations?.[0].source, 'ohlcv');
  assert.equal(restored[1].outcomeCheckpoints?.[0].observation?.source, 'manual');
  assert.deepEqual(loadTokenAiHistory('base', '0xabc'), restored);
});

test('merges repeated imports without replacing a newer local snapshot or manual observations', () => {
  storage.clear();
  const local = {
    ...analysis('shared-id', 1_000),
    summary: 'Version locale conservée',
    outcomeObservations: [
      { observedAt: 61_000, priceUsd: 105, source: 'manual' as const },
    ],
    outcomeCheckpoints: [{
      horizon: '1h' as const,
      targetAt: 3_601_000,
      observation: { observedAt: 3_721_000, priceUsd: 106, source: 'manual' as const },
    }],
  };
  saveTokenAiAnalysis('base', '0xabc', local);

  const staleBackupAnalysis = {
    ...analysis('shared-id', 1_000),
    summary: 'Ancienne version de sauvegarde',
    outcomeObservations: [
      { observedAt: 61_500, priceUsd: 104, source: 'ohlcv' as const },
      { observedAt: 120_000, priceUsd: 107, source: 'ohlcv' as const },
    ],
    outcomeCheckpoints: [{
      horizon: '1h' as const,
      targetAt: 3_601_000,
      observation: { observedAt: 3_961_000, priceUsd: 108, source: 'ohlcv' as const },
    }],
  };
  const backup = JSON.stringify({
    format: 'meridian-ai-history',
    version: 1,
    chain: 'base',
    tokenAddress: '0xabc',
    exportedAt: Date.now(),
    analyses: [staleBackupAnalysis],
  });

  restoreTokenAiHistoryBackup('base', '0xabc', backup);
  const restored = restoreTokenAiHistoryBackup('base', '0xabc', backup);
  assert.equal(restored.length, 1);
  assert.equal(restored[0].summary, 'Version locale conservée');
  assert.deepEqual(restored[0].outcomeObservations, [
    { observedAt: 61_000, priceUsd: 105, source: 'manual' },
    { observedAt: 120_000, priceUsd: 107, source: 'ohlcv' },
  ]);
  assert.deepEqual(restored[0].outcomeCheckpoints?.[0].observation, {
    observedAt: 3_721_000,
    priceUsd: 106,
    source: 'manual',
  });
});

test('does not combine observations when duplicate analysis IDs have different generation times', () => {
  storage.clear();
  saveTokenAiAnalysis('base', '0xabc', {
    ...analysis('reused-id', 1_000),
    outcomeObservations: [{ observedAt: 2_000, priceUsd: 101, source: 'manual' }],
  });
  const backup = JSON.stringify({
    format: 'meridian-ai-history',
    version: 1,
    chain: 'base',
    tokenAddress: '0xabc',
    exportedAt: Date.now(),
    analyses: [{
      ...analysis('reused-id', 5_000),
      outcomeObservations: [{ observedAt: 6_000, priceUsd: 102, source: 'ohlcv' }],
    }],
  });

  const restored = restoreTokenAiHistoryBackup('base', '0xabc', backup);
  assert.equal(restored.length, 1);
  assert.equal(restored[0].generatedAt, 5_000);
  assert.deepEqual(restored[0].outcomeObservations, [
    { observedAt: 6_000, priceUsd: 102, source: 'ohlcv' },
  ]);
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

test('rejects restored checkpoints with an incorrect target or an observation outside its horizon tolerance', () => {
  storage.clear();
  saveTokenAiAnalysis('base', '0xabc', analysis('keep-me', 1_000));
  const base = analysis('import-me', 2_000);

  const invalidBackups = [
    {
      ...base,
      outcomeCheckpoints: [{
        horizon: '1h' as const,
        targetAt: base.generatedAt + 2 * 60 * 60_000,
        observation: null,
      }],
    },
    {
      ...base,
      outcomeCheckpoints: [{
        horizon: '1h' as const,
        targetAt: base.generatedAt + 60 * 60_000,
        observation: {
          observedAt: base.generatedAt + 60 * 60_000 + 21 * 60_000,
          priceUsd: 101,
          source: 'ohlcv' as const,
        },
      }],
    },
  ];

  for (const invalidAnalysis of invalidBackups) {
    const backup = JSON.stringify({
      format: 'meridian-ai-history',
      version: 1,
      chain: 'base',
      tokenAddress: '0xabc',
      exportedAt: Date.now(),
      analyses: [invalidAnalysis],
    });
    assert.throws(
      () => restoreTokenAiHistoryBackup('base', '0xabc', backup),
      /analyses invalides/
    );
  }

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
