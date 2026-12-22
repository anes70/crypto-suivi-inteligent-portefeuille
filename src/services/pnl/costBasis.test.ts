import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { deleteCostBasisEntryFromMap, makeCostBasisKey, sanitizeCostBasisMap } from './costBasisStorage';
import { computeTokenPnl } from './pnlEngine';
import type { TokenHolding } from '../../types/portfolio';
import type { CostBasisEntry } from '../../types/pnl';

const tokenAddress = '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd';

function holding(walletAddress: string): TokenHolding {
  return {
    id: `base:${tokenAddress}:${walletAddress}`,
    chain: 'base',
    address: tokenAddress,
    symbol: 'TEST',
    name: 'Test Token',
    decimals: 18,
    balance: 2,
    priceUsd: 4,
    priceChange24h: null,
    valueUsd: 8,
    liquidityUsd: null,
    fdv: null,
    isNative: false,
    walletAddress,
    walletLabel: 'Test wallet',
  };
}

function entry(walletAddress: string, avgBuyPriceUsd: number): CostBasisEntry {
  return {
    key: makeCostBasisKey('base', tokenAddress, walletAddress),
    chain: 'base',
    tokenAddress,
    walletAddress,
    avgBuyPriceUsd,
    source: 'manual',
    updatedAt: 1,
  };
}

test('cost-basis keys are scoped to a wallet and normalize EVM casing', () => {
  assert.equal(
    makeCostBasisKey('base', tokenAddress, '0xABCDEFabcdefABCDEFabcdefABCDEFabcdefABCD'),
    makeCostBasisKey('base', tokenAddress, '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd')
  );
  assert.notEqual(
    makeCostBasisKey('base', tokenAddress, '0x0000000000000000000000000000000000000001'),
    makeCostBasisKey('base', tokenAddress, '0x0000000000000000000000000000000000000002')
  );
});

test('Solana wallet casing remains significant in cost-basis keys', () => {
  assert.notEqual(
    makeCostBasisKey('solana', 'So11111111111111111111111111111111111111112', 'Abcdefghijklmnopqrstuvwxyz123456789'),
    makeCostBasisKey('solana', 'So11111111111111111111111111111111111111112', 'abcdefghijklmnopqrstuvwxyz123456789')
  );
});

test('each wallet uses its own cost basis for the same token', () => {
  const walletA = '0x0000000000000000000000000000000000000001';
  const walletB = '0x0000000000000000000000000000000000000002';
  const map = {
    [makeCostBasisKey('base', tokenAddress, walletA)]: entry(walletA, 2),
    [makeCostBasisKey('base', tokenAddress, walletB)]: entry(walletB, 3),
  };

  assert.equal(computeTokenPnl(holding(walletA), map).avgBuyPriceUsd, 2);
  assert.equal(computeTokenPnl(holding(walletB), map).avgBuyPriceUsd, 3);
});

test('missing current price does not fabricate a -100% unrealized loss', () => {
  const wallet = '0x0000000000000000000000000000000000000004';
  const unpriced = { ...holding(wallet), priceUsd: null, valueUsd: 0 };
  const result = computeTokenPnl(unpriced, {
    [makeCostBasisKey('base', tokenAddress, wallet)]: entry(wallet, 2),
  });

  assert.equal(result.avgBuyPriceUsd, 2);
  assert.equal(result.costBasisUsd, 4);
  assert.equal(result.unrealizedPnlUsd, null);
  assert.equal(result.roiPercent, null);
});

test('persisted cost-basis data drops malformed and mismatched entries', () => {
  const wallet = '0x0000000000000000000000000000000000000005';
  const valid = entry(wallet, 2.5);
  const malformed = {
    ...valid,
    avgBuyPriceUsd: Number.NaN,
  };
  const mismatched = {
    ...valid,
    key: makeCostBasisKey('base', tokenAddress, '0x0000000000000000000000000000000000000006'),
  };

  const sanitized = sanitizeCostBasisMap({
    [valid.key]: valid,
    [makeCostBasisKey('base', tokenAddress, '0x0000000000000000000000000000000000000007')]: malformed,
    [makeCostBasisKey('base', tokenAddress, '0x0000000000000000000000000000000000000008')]: mismatched,
    unexpected: 'not an entry',
  });

  assert.deepEqual(Object.keys(sanitized), [valid.key]);
  assert.equal(sanitized[valid.key].avgBuyPriceUsd, 2.5);
});

test('persisted cost-basis data rejects invalid chains and negative transaction counts', () => {
  const walletA = '0x0000000000000000000000000000000000000009';
  const walletB = '0x0000000000000000000000000000000000000010';
  const invalidChain = { ...entry(walletA, 1.25), chain: 'arbitrum' };
  const invalidTxCount = { ...entry(walletB, 1.25), txCount: -1 };

  const sanitized = sanitizeCostBasisMap({
    [makeCostBasisKey('base', tokenAddress, walletA)]: invalidChain,
    [makeCostBasisKey('base', tokenAddress, walletB)]: invalidTxCount,
  });

  assert.deepEqual(Object.keys(sanitized), []);
});

test('legacy token-wide cost basis remains readable for existing saved data', () => {
  const legacyEntry: CostBasisEntry = {
    key: makeCostBasisKey('base', tokenAddress),
    chain: 'base',
    tokenAddress,
    avgBuyPriceUsd: 1.5,
    source: 'manual',
    updatedAt: 1,
  };

  assert.equal(
    computeTokenPnl(holding('0x0000000000000000000000000000000000000003'), {
      [legacyEntry.key]: legacyEntry,
    }).avgBuyPriceUsd,
    1.5
  );
});


test('deleting one wallet migrates a legacy shared PMA to other wallets', () => {
  const walletA = '0x0000000000000000000000000000000000000011';
  const walletB = '0x0000000000000000000000000000000000000012';
  const legacyKey = makeCostBasisKey('base', tokenAddress);
  const legacy: CostBasisEntry = {
    key: legacyKey,
    chain: 'base',
    tokenAddress,
    avgBuyPriceUsd: 1.75,
    source: 'manual',
    updatedAt: 123,
  };

  const next = deleteCostBasisEntryFromMap(
    { [legacyKey]: legacy },
    'base',
    tokenAddress,
    walletA,
    [walletA, walletB]
  );

  assert.equal(next[legacyKey], undefined);
  assert.equal(next[makeCostBasisKey('base', tokenAddress, walletA)], undefined);
  assert.equal(next[makeCostBasisKey('base', tokenAddress, walletB)]?.avgBuyPriceUsd, 1.75);
});

test('deleting one wallet preserves existing wallet-specific PMA values', () => {
  const walletA = '0x0000000000000000000000000000000000000013';
  const walletB = '0x0000000000000000000000000000000000000014';
  const legacyKey = makeCostBasisKey('base', tokenAddress);
  const legacy: CostBasisEntry = {
    key: legacyKey,
    chain: 'base',
    tokenAddress,
    avgBuyPriceUsd: 1.75,
    source: 'manual',
    updatedAt: 123,
  };
  const existing = entry(walletB, 3.25);
  const next = deleteCostBasisEntryFromMap(
    { [legacyKey]: legacy, [existing.key]: existing },
    'base',
    tokenAddress,
    walletA,
    [walletA, walletB]
  );

  assert.equal(next[existing.key].avgBuyPriceUsd, 3.25);
});
