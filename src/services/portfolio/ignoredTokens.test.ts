import assert from 'node:assert/strict';
import test from 'node:test';
import { ignoredTokenKey, removeIgnoredTokens } from './ignoredTokens';

test('only the masked non-native contract is removed, on its own chain', () => {
  const tokens = [
    { chain: 'base' as const, address: '0xABC', isNative: false },
    { chain: 'robinhood' as const, address: '0xabc', isNative: false },
    { chain: 'solana' as const, address: 'AbC', isNative: false },
    { chain: 'base' as const, address: '0xabc', isNative: true },
  ];
  const kept = removeIgnoredTokens(tokens, new Set([ignoredTokenKey('base', '0xabc'), ignoredTokenKey('solana', 'abc')]));
  assert.deepEqual(kept, tokens.slice(1));
});
