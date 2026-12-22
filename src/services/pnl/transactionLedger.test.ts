import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { calculateTransactionLedger, type LedgerEvent } from './transactionLedger';

const walletA = '0x0000000000000000000000000000000000000001';
const walletB = '0x0000000000000000000000000000000000000002';
const token = '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd';

function event(overrides: Partial<LedgerEvent> & Pick<LedgerEvent, 'id' | 'type'>): LedgerEvent {
  return {
    id: overrides.id,
    type: overrides.type,
    timestamp: overrides.timestamp ?? 1,
    chain: overrides.chain ?? 'base',
    walletAddress: Object.hasOwn(overrides, 'walletAddress') ? overrides.walletAddress as string : walletA,
    tokenAddress: Object.hasOwn(overrides, 'tokenAddress') ? overrides.tokenAddress as string : token,
    amount: overrides.amount ?? 1,
    valueUsd: overrides.valueUsd,
    transferId: overrides.transferId,
    counterpartyWalletAddress: overrides.counterpartyWalletAddress,
    sequence: overrides.sequence,
  };
}

test('weighted average cost updates after multiple buys and calculates realized PnL', () => {
  const result = calculateTransactionLedger([
    event({ id: 'buy-1', type: 'buy', amount: 2, valueUsd: 20 }),
    event({ id: 'buy-2', type: 'buy', timestamp: 2, amount: 2, valueUsd: 40 }),
    event({ id: 'sell-1', type: 'sell', timestamp: 3, amount: 1, valueUsd: 20 }),
  ]);

  assert.equal(result.complete, true);
  assert.equal(result.positions[0].balance, 3);
  assert.equal(result.positions[0].costBasisUsd, 45);
  assert.equal(result.positions[0].averageCostUsd, 15);
  assert.equal(result.realizedPnlUsd, 5);
});

test('internal wallet transfer carries the original cost basis without realizing PnL', () => {
  const result = calculateTransactionLedger([
    event({ id: 'buy', type: 'buy', amount: 5, valueUsd: 50 }),
    event({ id: 'out', type: 'transfer_out', timestamp: 2, amount: 2, transferId: 'move-1', counterpartyWalletAddress: walletB }),
    event({
      id: 'in',
      type: 'transfer_in',
      timestamp: 3,
      walletAddress: walletB,
      amount: 2,
      transferId: 'move-1',
      counterpartyWalletAddress: walletA,
    }),
  ]);

  assert.equal(result.complete, true);
  assert.equal(result.realizedPnlUsd, 0);
  assert.equal(result.totalCostBasisUsd, 50);
  assert.equal(result.positions.find((p) => p.walletAddress === walletA)?.costBasisUsd, 30);
  assert.equal(result.positions.find((p) => p.walletAddress === walletB)?.costBasisUsd, 20);
});

test('proportional cost basis remains correct when average cost division would overflow', () => {
  const result = calculateTransactionLedger([
    event({ id: 'huge-cost-buy', type: 'buy', amount: 1e-200, valueUsd: 1e200 }),
    event({ id: 'huge-cost-out', type: 'transfer_out', timestamp: 2, amount: 5e-201, transferId: 'huge-move', counterpartyWalletAddress: walletB }),
    event({
      id: 'huge-cost-in',
      type: 'transfer_in',
      timestamp: 3,
      walletAddress: walletB,
      amount: 5e-201,
      transferId: 'huge-move',
      counterpartyWalletAddress: walletA,
    }),
  ]);

  assert.equal(result.complete, true);
  assert.equal(result.totalCostBasisUsd, 1e200);
  assert.equal(result.positions.find((position) => position.walletAddress === walletA)?.costBasisUsd, 5e199);
  assert.equal(result.positions.find((position) => position.walletAddress === walletB)?.costBasisUsd, 5e199);
});

test('airdrop increases units but marks cost basis and PnL as unverified', () => {
  const result = calculateTransactionLedger([
    event({ id: 'buy', type: 'buy', amount: 2, valueUsd: 20 }),
    event({ id: 'airdrop', type: 'airdrop', timestamp: 2, amount: 3 }),
  ]);

  assert.equal(result.positions[0].balance, 5);
  assert.equal(result.positions[0].costBasisUsd, 20);
  assert.equal(result.positions[0].averageCostUsd, 4);
  assert.equal(result.complete, false);
  assert.ok(result.issues.some((issue) => issue.includes('Airdrop sans coût d’acquisition vérifié')));
});

test('unclassified events make the ledger incomplete instead of changing cost basis', () => {
  const result = calculateTransactionLedger([
    event({ id: 'unknown', type: 'unknown', amount: 5 }),
  ]);

  assert.equal(result.complete, false);
  assert.equal(result.totalCostBasisUsd, 0);
  assert.match(result.issues[0], /non classifié/);
});

test('unmatched transfers and oversold balances are flagged as incomplete', () => {
  const result = calculateTransactionLedger([
    event({ id: 'buy', type: 'buy', amount: 1, valueUsd: 5 }),
    event({ id: 'out', type: 'transfer_out', timestamp: 2, transferId: 'missing', amount: 1, counterpartyWalletAddress: walletB }),
    event({ id: 'sell', type: 'sell', timestamp: 3, amount: 1, valueUsd: 10 }),
  ]);

  assert.equal(result.complete, false);
  assert.ok(result.issues.some((issue) => issue.includes('Solde insuffisant')));
  assert.ok(result.issues.some((issue) => issue.includes('non rapproché')));
});

test('EVM addresses are case-insensitive while Solana addresses remain case-sensitive', () => {
  const evm = calculateTransactionLedger([
    event({ id: 'buy', type: 'buy', amount: 1, valueUsd: 10, walletAddress: walletA }),
    event({
      id: 'sell',
      type: 'sell',
      timestamp: 2,
      amount: 1,
      valueUsd: 12,
      walletAddress: walletA.toUpperCase().replace('0X', '0x'),
    }),
  ]);
  assert.equal(evm.complete, true);
  assert.equal(evm.realizedPnlUsd, 2);

  const solana = calculateTransactionLedger([
    event({
      id: 'sol-buy',
      type: 'buy',
      chain: 'solana',
      walletAddress: 'Abcdefghijklmnopqrstuvwxyz123456789',
      tokenAddress: 'So11111111111111111111111111111111111111112',
      amount: 1,
      valueUsd: 10,
    }),
    event({
      id: 'sol-sell',
      type: 'sell',
      chain: 'solana',
      timestamp: 2,
      walletAddress: 'abcdefghijklmnopqrstuvwxyz123456789',
      tokenAddress: 'So11111111111111111111111111111111111111112',
      amount: 1,
      valueUsd: 12,
    }),
  ]);
  assert.equal(solana.complete, false);
  assert.ok(solana.issues.some((issue) => issue.includes('Solde insuffisant')));
});

test('same-timestamp transfer events debit before crediting even when IDs sort oppositely', () => {
  const result = calculateTransactionLedger([
    event({ id: '00-in', type: 'transfer_in', walletAddress: walletB, timestamp: 2, amount: 1, transferId: 'same-time', counterpartyWalletAddress: walletA }),
    event({ id: '99-out', type: 'transfer_out', timestamp: 2, amount: 1, transferId: 'same-time', counterpartyWalletAddress: walletB }),
    event({ id: 'buy', type: 'buy', timestamp: 1, amount: 2, valueUsd: 20 }),
  ]);

  assert.equal(result.complete, true);
  assert.equal(result.totalCostBasisUsd, 20);
  assert.equal(result.positions.find((p) => p.walletAddress === walletB)?.costBasisUsd, 10);
});

test('a transfer cannot move cost basis to a different token', () => {
  const otherToken = '0x1111111111111111111111111111111111111111';
  const result = calculateTransactionLedger([
    event({ id: 'buy', type: 'buy', amount: 2, valueUsd: 20 }),
    event({ id: 'out', type: 'transfer_out', timestamp: 2, amount: 1, transferId: 'move-token', counterpartyWalletAddress: walletB }),
    event({
      id: 'in-wrong-token',
      type: 'transfer_in',
      timestamp: 3,
      walletAddress: walletB,
      tokenAddress: otherToken,
      amount: 1,
      transferId: 'move-token',
      counterpartyWalletAddress: walletA,
    }),
  ]);

  assert.equal(result.complete, false);
  assert.equal(result.positions.find((p) => p.walletAddress === walletB), undefined);
  assert.ok(result.issues.some((issue) => issue.includes('token ou portefeuille incohérent')));
  assert.ok(result.issues.some((issue) => issue.includes('non rapproché')));
});

test('identical transfer IDs are safely scoped to their chain and token', () => {
  const tokenA = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';
  const tokenB = '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb';
  const result = calculateTransactionLedger([
    event({ id: 'buy-a', type: 'buy', tokenAddress: tokenA, amount: 2, valueUsd: 20 }),
    event({ id: 'buy-b', type: 'buy', tokenAddress: tokenB, amount: 3, valueUsd: 60 }),
    event({
      id: 'out-a',
      type: 'transfer_out',
      timestamp: 2,
      tokenAddress: tokenA,
      amount: 1,
      transferId: 'same-transaction-log',
      counterpartyWalletAddress: walletB,
    }),
    event({
      id: 'out-b',
      type: 'transfer_out',
      timestamp: 2,
      tokenAddress: tokenB,
      amount: 1,
      transferId: 'same-transaction-log',
      counterpartyWalletAddress: walletB,
    }),
    event({
      id: 'in-a',
      type: 'transfer_in',
      timestamp: 3,
      tokenAddress: tokenA,
      walletAddress: walletB,
      amount: 1,
      transferId: 'same-transaction-log',
      counterpartyWalletAddress: walletA,
    }),
    event({
      id: 'in-b',
      type: 'transfer_in',
      timestamp: 3,
      tokenAddress: tokenB,
      walletAddress: walletB,
      amount: 1,
      transferId: 'same-transaction-log',
      counterpartyWalletAddress: walletA,
    }),
  ]);

  assert.equal(result.complete, true);
  assert.equal(result.totalCostBasisUsd, 80);
  assert.equal(result.positions.find((p) => p.walletAddress === walletB && p.tokenAddress === tokenA)?.costBasisUsd, 10);
  assert.equal(result.positions.find((p) => p.walletAddress === walletB && p.tokenAddress === tokenB)?.costBasisUsd, 20);
});

test('a transfer cannot move cost basis across chains', () => {
  const result = calculateTransactionLedger([
    event({ id: 'buy', type: 'buy', amount: 2, valueUsd: 20 }),
    event({ id: 'out', type: 'transfer_out', timestamp: 2, amount: 1, transferId: 'move-chain', counterpartyWalletAddress: walletB }),
    event({
      id: 'in-wrong-chain',
      type: 'transfer_in',
      timestamp: 3,
      chain: 'robinhood',
      walletAddress: walletB,
      amount: 1,
      transferId: 'move-chain',
      counterpartyWalletAddress: walletA,
    }),
  ]);

  assert.equal(result.complete, false);
  assert.equal(result.positions.find((p) => p.walletAddress === walletB), undefined);
  assert.ok(result.issues.some((issue) => issue.includes('Réseau, token ou portefeuille incohérent')));
});


test('very small token balances are preserved and checked with relative precision', () => {
  const result = calculateTransactionLedger([
    event({ id: 'tiny-buy', type: 'buy', amount: 5e-12, valueUsd: 10 }),
    event({ id: 'tiny-sell', type: 'sell', timestamp: 2, amount: 1e-12, valueUsd: 3 }),
  ]);

  assert.equal(result.complete, true);
  assert.equal(result.positions[0].balance, 4e-12);
  assert.equal(result.positions[0].costBasisUsd, 8);
  assert.equal(result.realizedPnlUsd, 1);

  const oversell = calculateTransactionLedger([
    event({ id: 'tiny-buy-2', type: 'buy', amount: 5e-12, valueUsd: 10 }),
    event({ id: 'tiny-oversell', type: 'sell', timestamp: 2, amount: 5.1e-12, valueUsd: 3 }),
  ]);
  assert.equal(oversell.complete, false);
  assert.ok(oversell.issues.some((issue) => issue.includes('Solde insuffisant')));
  assert.equal(oversell.positions[0].balance, 5e-12);
});


test('malformed entries and invalid sequence indexes do not crash or alter balances', () => {
  const result = calculateTransactionLedger([
    null as unknown as LedgerEvent,
    event({ id: 'bad-sequence', type: 'buy', amount: 1, valueUsd: 10, sequence: -1 }),
    event({ id: 'bad-wallet', type: 'buy', walletAddress: 123 as unknown as string, amount: 1, valueUsd: 10 }),
    event({ id: 'bad-token', type: 'buy', tokenAddress: null as unknown as string, amount: 1, valueUsd: 10 }),
    event({ id: 'valid-buy', type: 'buy', timestamp: 2, amount: 2, valueUsd: 20 }),
  ]);

  assert.equal(result.complete, false);
  assert.equal(result.positions.length, 1);
  assert.equal(result.positions[0].balance, 2);
  assert.ok(result.issues.some((issue) => issue.includes('Événement invalide')));
});


test('relative quantity tolerance does not allow overselling tiny balances', () => {
  const result = calculateTransactionLedger([
    event({ id: 'nano-buy', type: 'buy', amount: 5e-18, valueUsd: 1 }),
    event({ id: 'nano-oversell', type: 'sell', timestamp: 2, amount: 5.1e-18, valueUsd: 2 }),
  ]);

  assert.equal(result.complete, false);
  assert.equal(result.positions[0].balance, 5e-18);
  assert.ok(result.issues.some((issue) => issue.includes('Solde insuffisant')));
});


test('malformed IDs and timestamps are rejected before sorting', () => {
  const result = calculateTransactionLedger([
    event({ id: 42 as unknown as string, type: 'buy', timestamp: 1, amount: 1, valueUsd: 10 }),
    event({ id: 'valid-same-time', type: 'buy', timestamp: 1, amount: 2, valueUsd: 20 }),
    event({ id: 'bad-timestamp', type: 'buy', timestamp: NaN, amount: 5, valueUsd: 50 }),
  ]);

  assert.equal(result.complete, false);
  assert.equal(result.positions.length, 1);
  assert.equal(result.positions[0].balance, 2);
  assert.ok(result.issues.some((issue) => issue.includes('Événement invalide')));
});

test('duplicate sequence indexes at the same timestamp mark ordering as incomplete', () => {
  const result = calculateTransactionLedger([
    event({ id: 'buy-a', type: 'buy', amount: 1, valueUsd: 10, sequence: 4 }),
    event({ id: 'buy-b', type: 'buy', amount: 1, valueUsd: 10, sequence: 4 }),
  ]);

  assert.equal(result.complete, false);
  assert.ok(result.issues.some((issue) => issue.includes('index de séquence uniques')));
});


test('malformed transfer identifiers are rejected without throwing', () => {
  const result = calculateTransactionLedger([
    event({
      id: 'bad-transfer-id',
      type: 'transfer_out',
      transferId: 123 as unknown as string,
    }),
    event({ id: 'valid-buy', type: 'buy', timestamp: 2, amount: 1, valueUsd: 10 }),
  ]);

  assert.equal(result.complete, false);
  assert.equal(result.positions.length, 1);
  assert.equal(result.positions[0].balance, 1);
  assert.ok(result.issues.some((issue) => issue.includes('Événement invalide')));
});

test('numeric overflow in buy events is rejected without corrupting the position', () => {
  const result = calculateTransactionLedger([
    event({ id: 'large-buy-1', type: 'buy', amount: 1, valueUsd: 1e308 }),
    event({ id: 'large-buy-2', type: 'buy', timestamp: 2, amount: 1, valueUsd: 1e308 }),
  ]);

  assert.equal(result.complete, false);
  assert.equal(result.positions.length, 1);
  assert.equal(result.positions[0].balance, 1);
  assert.equal(result.positions[0].costBasisUsd, 1e308);
  assert.ok(result.issues.some((issue) => issue.includes('Dépassement numérique sur l’achat')));
});

test('numeric overflow in realized PnL is rejected without returning Infinity', () => {
  const result = calculateTransactionLedger([
    event({ id: 'buy-1', type: 'buy', amount: 1, valueUsd: 1 }),
    event({ id: 'sell-1', type: 'sell', timestamp: 2, amount: 1, valueUsd: 1e308 }),
    event({ id: 'buy-2', type: 'buy', timestamp: 3, amount: 1, valueUsd: 1 }),
    event({ id: 'sell-2', type: 'sell', timestamp: 4, amount: 1, valueUsd: 1e308 }),
  ]);

  assert.equal(result.complete, false);
  assert.equal(Number.isFinite(result.realizedPnlUsd), true);
  assert.equal(result.realizedPnlUsd, 1e308);
  assert.ok(result.issues.some((issue) => issue.includes('Dépassement numérique sur la vente')));
});


test('an internal transfer must match both source and destination wallets', () => {
  const result = calculateTransactionLedger([
    event({ id: 'buy', type: 'buy', amount: 2, valueUsd: 20 }),
    event({
      id: 'out',
      type: 'transfer_out',
      timestamp: 2,
      amount: 1,
      transferId: 'wallet-match',
      counterpartyWalletAddress: walletB,
    }),
    event({
      id: 'in-wrong-wallet',
      type: 'transfer_in',
      timestamp: 3,
      walletAddress: '0x0000000000000000000000000000000000000003',
      counterpartyWalletAddress: walletA,
      amount: 1,
      transferId: 'wallet-match',
    }),
  ]);

  assert.equal(result.complete, false);
  assert.equal(result.positions.find((position) => position.walletAddress === walletB), undefined);
  assert.ok(result.issues.some((issue) => issue.includes('portefeuille incohérent')));
});

test('internal transfers without an explicit counterparty are rejected', () => {
  const result = calculateTransactionLedger([
    event({ id: 'buy', type: 'buy', amount: 2, valueUsd: 20 }),
    event({ id: 'out-no-counterparty', type: 'transfer_out', timestamp: 2, amount: 1, transferId: 'no-counterparty' }),
  ]);

  assert.equal(result.complete, false);
  assert.equal(result.totalCostBasisUsd, 20);
  assert.ok(result.issues.some((issue) => issue.includes('identifiant unique')));
});
