import assert from 'node:assert/strict';
import test from 'node:test';
import {
  isValidPortfolioSnapshot,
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
