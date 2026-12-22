import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isValidPortfolioSnapshot,
  isValidTrackedWallet,
  sanitizeTrackedWallets,
  MAX_SNAPSHOTS_PER_WALLET,
  SNAPSHOT_INTERVAL_MS,
  upsertPortfolioSnapshots,
} from './storage';

function snapshot(timestamp: number, walletSignature = 'base:0xabc', totalValueUsd = 100) {
  return {
    timestamp,
    totalValueUsd,
    baseValueUsd: totalValueUsd,
    solanaValueUsd: 0,
    robinhoodValueUsd: 0,
    walletSignature,
  };
}

test('snapshot validation rejects malformed or negative values', () => {
  assert.equal(isValidPortfolioSnapshot(snapshot(1)), true);
  assert.equal(isValidPortfolioSnapshot({ ...snapshot(1), totalValueUsd: Number.NaN }), false);
  assert.equal(isValidPortfolioSnapshot({ ...snapshot(1), baseValueUsd: -1 }), false);
  assert.equal(isValidPortfolioSnapshot({ ...snapshot(1), walletSignature: ' ' }), false);
});

test('upsert keeps only the newest point in a wallet/minute bucket', () => {
  const first = snapshot(10_000, 'base:0xabc', 100);
  const newer = snapshot(50_000, 'base:0xabc', 105);
  const older = snapshot(20_000, 'base:0xabc', 101);

  const afterNewer = upsertPortfolioSnapshots([first], newer);
  assert.equal(afterNewer.length, 1);
  assert.equal(afterNewer[0].totalValueUsd, 105);
  assert.equal(afterNewer[0].timestamp, 50_000);

  const afterOlder = upsertPortfolioSnapshots(afterNewer, older);
  assert.equal(afterOlder.length, 1);
  assert.equal(afterOlder[0].totalValueUsd, 105);

  const legacyDuplicates = upsertPortfolioSnapshots(
    [
      { ...first, id: 1 },
      { ...newer, id: 2 },
      { ...older, id: 3 },
    ],
    older
  );
  assert.equal(legacyDuplicates.length, 1);
  assert.equal(legacyDuplicates[0].id, 2);
  assert.equal(legacyDuplicates[0].totalValueUsd, 105);
});

test('snapshot buckets do not merge different wallets or different minutes', () => {
  const items = upsertPortfolioSnapshots(
    [snapshot(1_000), snapshot(SNAPSHOT_INTERVAL_MS + 1_000), snapshot(2_000, 'solana:wallet')]
      .map((item, index) => ({ ...item, id: index + 1 })),
    snapshot(3_000, 'base:0xabc', 120)
  );

  assert.equal(items.length, 3);
  assert.equal(items.find((item) => item.walletSignature === 'base:0xabc' && item.timestamp < SNAPSHOT_INTERVAL_MS)?.totalValueUsd, 120);
  assert.equal(items.filter((item) => item.walletSignature === 'base:0xabc').length, 2);
  assert.equal(items.filter((item) => item.walletSignature === 'solana:wallet').length, 1);
});

test('history is capped independently for each wallet signature', () => {
  const history = Array.from({ length: MAX_SNAPSHOTS_PER_WALLET + 10 }, (_, index) =>
    snapshot(index * SNAPSHOT_INTERVAL_MS, 'base:0xabc', index)
  );
  const bounded = upsertPortfolioSnapshots(history, snapshot((MAX_SNAPSHOTS_PER_WALLET + 10) * SNAPSHOT_INTERVAL_MS));

  assert.equal(bounded.length, MAX_SNAPSHOTS_PER_WALLET);
  assert.equal(bounded[0].timestamp, 11 * SNAPSHOT_INTERVAL_MS);
});


function wallet(overrides: Record<string, unknown> = {}) {
  return {
    id: 'wallet-1',
    chain: 'base',
    address: '0x0000000000000000000000000000000000000001',
    label: 'Main wallet',
    mode: 'watch',
    addedAt: 1,
    enabled: true,
    ...overrides,
  };
}

test('tracked wallet validation rejects malformed persisted records', () => {
  assert.equal(isValidTrackedWallet(wallet()), true);
  assert.equal(isValidTrackedWallet(wallet({ chain: 'unknown' })), false);
  assert.equal(isValidTrackedWallet(wallet({ address: 'not-an-address' })), false);
  assert.equal(isValidTrackedWallet(wallet({ enabled: 'true' })), false);
  assert.equal(isValidTrackedWallet(wallet({ addedAt: Number.NaN })), false);
});

test('wallet sanitizer drops malformed records and deduplicates EVM addresses case-insensitively', () => {
  const result = sanitizeTrackedWallets([
    wallet(),
    wallet({ id: 'duplicate-evm', address: '0x0000000000000000000000000000000000000001'.toUpperCase().replace('0X', '0x') }),
    wallet({ id: 'bad', address: 123 }),
    null,
  ]);

  assert.equal(result.length, 1);
  assert.equal(result[0].id, 'wallet-1');
});

test('wallet sanitizer preserves distinct Solana addresses that differ by case', () => {
  const first = wallet({
    id: 'sol-1',
    chain: 'solana',
    address: 'So11111111111111111111111111111111111111112',
  });
  const second = wallet({
    id: 'sol-2',
    chain: 'solana',
    address: 'so11111111111111111111111111111111111111112',
  });

  const result = sanitizeTrackedWallets([first, second]);
  assert.equal(result.length, 2);
});
