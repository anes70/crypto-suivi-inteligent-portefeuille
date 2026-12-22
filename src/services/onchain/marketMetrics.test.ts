import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { classifyTokenMetrics } from './marketMetrics';

test('unknown liquidity is not classified as measured zero liquidity', () => {
  const result = classifyTokenMetrics(
    {
      symbol: 'EXAMPLE',
      isNative: false,
      liquidityUsd: null,
      fdv: null,
    },
    null
  );

  assert.equal(result.sector, 'Écosystème / Mid-Cap');
  assert.equal(result.riskLevel, 'Modéré');
  assert.equal(result.liquidityLabel, 'Non mesurée');
  assert.equal(result.liquidityScore, null);
});

test('known very low liquidity remains a high-risk signal', () => {
  const result = classifyTokenMetrics({
    symbol: 'EXAMPLE',
    isNative: false,
    liquidityUsd: 25_000,
    fdv: 20_000_000,
  });

  assert.equal(result.riskLevel, 'Élevé');
  assert.equal(result.liquidityLabel, 'Liquidité faible');
});

test('stablecoins without measured liquidity are not automatically low risk', () => {
  const result = classifyTokenMetrics({
    symbol: 'USDC',
    isNative: false,
    liquidityUsd: null,
    fdv: null,
  });

  assert.equal(result.riskLevel, 'Modéré');
  assert.equal(result.liquidityLabel, 'Non mesurée');
});

test('stablecoins with deep measured liquidity can receive a low-risk liquidity label', () => {
  const result = classifyTokenMetrics({
    symbol: 'USDC',
    isNative: false,
    liquidityUsd: 1_000_000,
    fdv: 10_000_000,
  });

  assert.equal(result.riskLevel, 'Faible');
});

test('measured zero liquidity is distinguished from unavailable liquidity', () => {
  const result = classifyTokenMetrics({
    symbol: 'EXAMPLE',
    isNative: false,
    liquidityUsd: 0,
    fdv: 20_000_000,
  });

  assert.equal(result.riskLevel, 'Élevé');
  assert.equal(result.liquidityLabel, 'Liquidité nulle');
});
