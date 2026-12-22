import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { buildWalletSignature, calculatePortfolio24hChange, isPortfolioDataComplete } from './aggregator';
import type { TrackedWallet } from '../../types/wallet';

function wallet(chain: TrackedWallet['chain'], address: string): TrackedWallet {
  return {
    id: 'test-wallet',
    chain,
    address,
    label: 'Test',
    mode: 'watch',
    addedAt: 1,
    enabled: true,
  };
}

test('wallet signatures preserve case-sensitive Solana addresses', () => {
  const upper = wallet('solana', 'Abcdefghijklmnopqrstuvwxyz123456789');
  const lower = wallet('solana', 'abcdefghijklmnopqrstuvwxyz123456789');
  assert.notEqual(buildWalletSignature([upper]), buildWalletSignature([lower]));
});

test('wallet signatures normalize EVM address casing', () => {
  const upper = wallet('base', '0xABCDEFabcdefABCDEFabcdefABCDEFabcdefABCD');
  const lower = wallet('base', '0xabcdefABCDEFabcdefABCDEFabcdefabcdefabcd');
  assert.equal(buildWalletSignature([upper]), buildWalletSignature([lower]));
});


test('24h performance excludes holdings without a valid price change', () => {
  const result = calculatePortfolio24hChange([
    { priceUsd: 2, priceChange24h: 100, valueUsd: 200 },
    { priceUsd: 5, priceChange24h: null, valueUsd: 300 },
    { priceUsd: null, priceChange24h: 20, valueUsd: 0 },
  ]);

  assert.equal(result.change24hUsd, 100);
  assert.equal(result.change24hPercent, 100);
  assert.equal(result.coveragePercent, 40);
});

test('24h performance reports zero coverage when all changes are unknown', () => {
  const result = calculatePortfolio24hChange([
    { priceUsd: 2, priceChange24h: null, valueUsd: 200 },
    { priceUsd: null, priceChange24h: 10, valueUsd: 0 },
  ]);

  assert.equal(result.change24hUsd, 0);
  assert.equal(result.change24hPercent, 0);
  assert.equal(result.coveragePercent, 0);
});

test('24h performance ignores invalid and near-total-loss changes', () => {
  const result = calculatePortfolio24hChange([
    { priceUsd: 1, priceChange24h: -100, valueUsd: 100 },
    { priceUsd: 1, priceChange24h: Number.NaN, valueUsd: 100 },
  ]);

  assert.equal(result.coveragePercent, 0);
});


test('incomplete wallet reads prevent a complete portfolio status', () => {
  assert.equal(
    isPortfolioDataComplete(
      [{ source: 'alchemy', apiKeyMissing: false }, { source: 'unavailable', error: 'RPC timeout', apiKeyMissing: false }],
      0
    ),
    false
  );
});

test('partial provider warnings prevent a complete portfolio status', () => {
  assert.equal(
    isPortfolioDataComplete([{ source: 'helius', error: 'Pagination incomplete', apiKeyMissing: false }], 0),
    false
  );
});

test('unpriced holdings prevent a complete portfolio status', () => {
  assert.equal(isPortfolioDataComplete([{ source: 'alchemy', apiKeyMissing: false }], 1), false);
});

test('fully priced holdings and successful wallet reads are complete', () => {
  assert.equal(isPortfolioDataComplete([{ source: 'alchemy', apiKeyMissing: false }, { source: 'helius', apiKeyMissing: false }], 0), true);
});


test('public fallback without a configured provider key is not treated as complete', () => {
  assert.equal(
    isPortfolioDataComplete([{ source: 'public-rpc', apiKeyMissing: true }], 0),
    false
  );
});
