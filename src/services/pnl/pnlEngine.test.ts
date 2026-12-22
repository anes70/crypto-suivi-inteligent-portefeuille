import assert from 'node:assert/strict';
import test from 'node:test';
import type { PortfolioSummary, TokenHolding } from '../../types/portfolio';
import { computePortfolioPnlSummary, computeTokenPnl } from './pnlEngine';
import { makeCostBasisKey } from './costBasisStorage';

const walletAddress = '0x0000000000000000000000000000000000000001';
const tokenAddress = '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd';

function holding(overrides: Partial<TokenHolding> = {}): TokenHolding {
  return {
    id: `base:${tokenAddress}:${walletAddress}`,
    chain: 'base',
    address: tokenAddress,
    symbol: 'TEST',
    name: 'Test token',
    decimals: 18,
    balance: 2,
    priceUsd: 10,
    priceChange24h: 0,
    valueUsd: 20,
    liquidityUsd: 100_000,
    fdv: 1_000_000,
    isNative: false,
    walletAddress,
    ...overrides,
  };
}

function costBasis(avgBuyPriceUsd: number) {
  const key = makeCostBasisKey('base', tokenAddress, walletAddress);
  return {
    [key]: {
      key,
      chain: 'base' as const,
      tokenAddress,
      walletAddress,
      avgBuyPriceUsd,
      source: 'manual' as const,
      updatedAt: 1,
    },
  };
}

test('token PnL computes a normal wallet-scoped cost basis', () => {
  const result = computeTokenPnl(holding(), costBasis(5));
  assert.equal(result.costBasisUsd, 10);
  assert.equal(result.unrealizedPnlUsd, 10);
  assert.equal(result.roiPercent, 100);
});

test('token PnL suppresses overflowing cost basis instead of exposing Infinity', () => {
  const result = computeTokenPnl(
    holding({ balance: 2, valueUsd: 20 }),
    costBasis(Number.MAX_VALUE)
  );
  assert.equal(result.costBasisUsd, null);
  assert.equal(result.unrealizedPnlUsd, null);
  assert.equal(result.roiPercent, null);
});

test('token PnL rejects invalid balance and current value inputs', () => {
  const invalidBalance = computeTokenPnl(
    holding({ balance: Number.NaN }),
    costBasis(5)
  );
  assert.equal(invalidBalance.costBasisUsd, null);
  assert.equal(invalidBalance.unrealizedPnlUsd, null);

  const invalidValue = computeTokenPnl(
    holding({ valueUsd: Number.POSITIVE_INFINITY }),
    costBasis(5)
  );
  assert.equal(invalidValue.costBasisUsd, null);
  assert.equal(invalidValue.unrealizedPnlUsd, null);
});


function portfolio(overrides: Partial<PortfolioSummary> = {}): PortfolioSummary {
  return {
    totalValueUsd: 100,
    change24hUsd: 0,
    change24hPercent: 0,
    change24hCoveragePercent: 100,
    holdings: [],
    unpricedTokenCount: 0,
    portfolioDataComplete: true,
    allocations: [],
    dustStats: { totalRawCount: 0, filteredZeroOrDustCount: 0, thresholdUsd: 0.01 },
    lastUpdatedAt: Date.now(),
    ...overrides,
  };
}

test('period PnL selects the newest eligible snapshot even when input is unordered', () => {
  const now = Date.now();
  const result = computePortfolioPnlSummary(
    portfolio(),
    [
      { timestamp: now - 25 * 60 * 60 * 1000, totalValueUsd: 80, baseValueUsd: 80, solanaValueUsd: 0, walletSignature: 'wallets' },
      { timestamp: now - 30 * 60 * 60 * 1000, totalValueUsd: 50, baseValueUsd: 50, solanaValueUsd: 0, walletSignature: 'wallets' },
      { timestamp: now - 60 * 60 * 1000, totalValueUsd: 90, baseValueUsd: 90, solanaValueUsd: 0, walletSignature: 'wallets' },
    ],
    {}
  );

  assert.equal(result.daily.hasBaseline, true);
  assert.equal(result.daily.pnlUsd, 20);
  assert.equal(result.daily.note, 'Basé sur instantané IndexedDB');
});

test('portfolio PnL returns null rather than Infinity when tracked values overflow', () => {
  const enormousHolding = holding({
    balance: 1,
    priceUsd: 1,
    valueUsd: Number.MAX_VALUE,
  });
  const result = computePortfolioPnlSummary(
    portfolio({ holdings: [enormousHolding, { ...enormousHolding, id: 'duplicate-holding' }] }),
    [],
    costBasis(1e306)
  );

  assert.equal(result.trackedTokenCount, 1);
  assert.equal(result.unrealizedPnlUsd, null);
  assert.equal(Number.isFinite(result.totalTrackedValueUsd), true);
});
