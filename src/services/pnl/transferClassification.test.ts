import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { isExternalInboundTransfer } from './transferClassification';

const wallet = '0x0000000000000000000000000000000000000001';
const sender = '0x0000000000000000000000000000000000000002';

test('accepts a transfer from another EVM wallet to the tracked wallet', () => {
  assert.equal(isExternalInboundTransfer('base', wallet, sender, wallet), true);
  assert.equal(isExternalInboundTransfer('robinhood', wallet, sender, wallet), true);
});

test('rejects self-transfers and transfers addressed elsewhere', () => {
  assert.equal(isExternalInboundTransfer('base', wallet, wallet, wallet), false);
  assert.equal(isExternalInboundTransfer('base', wallet, sender, sender), false);
});

test('compares EVM addresses case-insensitively', () => {
  assert.equal(
    isExternalInboundTransfer('base', wallet.toUpperCase().replace('0X', '0x'), sender.toUpperCase().replace('0X', '0x'), wallet),
    false
  );
});

test('compares Solana addresses case-sensitively', () => {
  const solWallet = 'Abcdefghijklmnopqrstuvwxyz123456789';
  const otherCase = 'abcdefghijklmnopqrstuvwxyz123456789';
  const solSender = 'Zbcdefghijklmnopqrstuvwxyz123456789';

  assert.equal(isExternalInboundTransfer('solana', solWallet, solSender, solWallet), true);
  assert.equal(isExternalInboundTransfer('solana', solWallet, otherCase, solWallet), true);
  assert.equal(isExternalInboundTransfer('solana', solWallet, solWallet, solWallet), false);
});

test('rejects missing or malformed sender and recipient fields', () => {
  assert.equal(isExternalInboundTransfer('base', wallet, null, wallet), false);
  assert.equal(isExternalInboundTransfer('base', wallet, sender, null), false);
  assert.equal(isExternalInboundTransfer('base', '', sender, wallet), false);
});
