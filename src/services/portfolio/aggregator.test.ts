import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { buildWalletSignature } from './aggregator';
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
