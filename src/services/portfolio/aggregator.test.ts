import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { areWalletReadsComplete, buildHoldingId, buildWalletSignature, calculatePortfolio24hChange, deduplicateActiveWallets, isPortfolioDataComplete } from './aggregator';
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

test('wallet reads can be complete even when a token price is missing', () => {
  const results = [{ source: 'coinstats' as const, apiKeyMissing: false }];
  assert.equal(areWalletReadsComplete(results), true);
  assert.equal(isPortfolioDataComplete(results, 1), false);
});

test('failed or partial wallet reads still block historical snapshots', () => {
  assert.equal(areWalletReadsComplete([{ source: 'unavailable', error: 'RPC timeout', apiKeyMissing: false }]), false);
  assert.equal(areWalletReadsComplete([{ source: 'helius', error: 'Pagination incomplete', apiKeyMissing: false }]), false);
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


test('duplicate EVM wallets are fetched only once despite casing or different local IDs', () => {
  const first = wallet('base', '0xABCDEFabcdefABCDEFabcdefABCDEFabcdefABCD');
  const duplicate = { ...wallet('base', '0xabcdefABCDEFabcdefABCDEFabcdefabcdefabcd'), id: 'second', label: 'Alias' };
  const unique = deduplicateActiveWallets([first, duplicate]);
  assert.equal(unique.length, 1);
  assert.equal(unique[0].id, first.id);
});

test('duplicate Solana wallets are removed without normalizing address case', () => {
  const first = wallet('solana', 'Abcdefghijklmnopqrstuvwxyz123456789');
  const duplicate = { ...first, id: 'second', label: 'Alias' };
  const differentAddress = wallet('solana', 'abcdefghijklmnopqrstuvwxyz123456789');
  assert.equal(deduplicateActiveWallets([first, duplicate, differentAddress]).length, 2);
});

test('disabled wallets do not appear in the deduplicated wallet signature', () => {
  const enabled = wallet('base', '0xABCDEFabcdefABCDEFabcdefABCDEFabcdefABCD');
  const disabled = { ...enabled, id: 'disabled', enabled: false };
  assert.equal(buildWalletSignature([enabled, disabled]), buildWalletSignature([enabled]));
});


test('native and wrapped token holdings have distinct stable IDs', () => {
  const nativeId = buildHoldingId('solana', 'So11111111111111111111111111111111111111112', '11111111111111111111111111111111', true);
  const wrappedId = buildHoldingId('solana', 'So11111111111111111111111111111111111111112', '11111111111111111111111111111111', false);
  assert.notEqual(nativeId, wrappedId);
});

test('holding IDs normalize EVM casing but preserve Solana address casing', () => {
  assert.equal(
    buildHoldingId('base', '0xABCDEFabcdefABCDEFabcdefABCDEFabcdefABCD', '0xABCDEFabcdefABCDEFabcdefABCDEFabcdefABCD', false),
    buildHoldingId('base', '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd', '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd', false)
  );
  assert.notEqual(
    buildHoldingId('solana', 'Abcdefghijklmnopqrstuvwxyz123456789', '11111111111111111111111111111111', false),
    buildHoldingId('solana', 'abcdefghijklmnopqrstuvwxyz123456789', '11111111111111111111111111111111', false)
  );
});


test('malformed persisted wallet entries are ignored safely', () => {
  const valid = wallet('base', '0xABCDEFabcdefABCDEFabcdefABCDEFabcdefABCD');
  const malformed = [
    null,
    {},
    { chain: 'unknown', address: 'abc', enabled: true },
    { chain: 'base', address: '', enabled: true },
  ] as unknown as TrackedWallet[];
  assert.equal(deduplicateActiveWallets([...malformed, valid]).length, 1);
});


test('24h performance skips holdings whose reconstructed previous value overflows', () => {
  const result = calculatePortfolio24hChange([
    { priceUsd: 1, priceChange24h: -99.89, valueUsd: 1e308 },
  ]);

  assert.equal(result.coveragePercent, 0);
  assert.equal(Number.isFinite(result.change24hUsd), true);
  assert.equal(Number.isFinite(result.change24hPercent), true);
});

test('24h coverage and performance remain finite when portfolio values approach numeric limits', () => {
  const result = calculatePortfolio24hChange([
    { priceUsd: 1, priceChange24h: 10, valueUsd: 1e308 },
    { priceUsd: 1, priceChange24h: 10, valueUsd: 1e308 },
  ]);

  assert.equal(Number.isFinite(result.change24hUsd), true);
  assert.equal(Number.isFinite(result.change24hPercent), true);
  assert.equal(Number.isFinite(result.coveragePercent), true);
});
