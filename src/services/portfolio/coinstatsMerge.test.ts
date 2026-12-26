import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { ChainFetchResult, RawChainToken } from '../../types/chain';
import { mergeCoinStatsWalletBalances } from './coinstatsMerge';

const evmAddress = (last: string) => `0x${'1'.repeat(39)}${last}`;
function token(address: string, balance: number, overrides: Partial<RawChainToken> = {}): RawChainToken {
  return { address, symbol: 'TOKEN', name: 'Unknown Token', decimals: 18, balance, rawBalance: '1000000000000000000', isNative: false, ...overrides };
}
function result(chain: ChainFetchResult['chain'], source: ChainFetchResult['source'], tokens: RawChainToken[], error?: string): ChainFetchResult {
  return { chain, address: chain === 'solana' ? '11111111111111111111111111111111' : evmAddress('a'), source, apiKeyMissing: false, apiKeyName: null, tokens, ...(error ? { error } : {}) };
}

test('CoinStats remains primary and fallback adds only missing EVM tokens', () => {
  const primary = result('base', 'coinstats', [token(evmAddress('b'), 2, { symbol: 'USDC', name: 'USD Coin', priceUsd: 1 })]);
  const fallback = result('base', 'alchemy', [token(evmAddress('b'), 999, { symbol: 'USDC', name: 'Different balance' }), token(evmAddress('c'), 3, { symbol: 'AERO', name: 'Aerodrome', priceUsd: 0.5 })]);
  const merged = mergeCoinStatsWalletBalances(primary, fallback);
  assert.equal(merged.source, 'coinstats');
  assert.equal(merged.tokens.length, 2);
  assert.equal(merged.tokens[0].balance, 2);
  assert.equal(merged.tokens[0].symbol, 'USDC');
  assert.equal(merged.tokens[0].priceSource, 'coinstats');
  assert.equal(merged.tokens[1].symbol, 'AERO');
  assert.equal(merged.tokens[1].priceSource, 'fallback');
  assert.equal(merged.fallbackUsed, true);
  assert.equal(merged.apiKeyMissing, false);
  assert.equal(merged.apiKeyName, null);
});


test('unpriced fallback discoveries are ignored when CoinStats already supplies the wallet', () => {
  const primary = result('base', 'coinstats', [token(evmAddress('b'), 2, { symbol: 'USDC', priceUsd: 1 })]);
  const fallback = result('base', 'alchemy', [
    token(evmAddress('c'), 3, { symbol: 'AIRDROP', name: 'Unknown Airdrop' }),
    token(evmAddress('d'), 4, { symbol: 'LEGIT', name: 'Priced token', priceUsd: 0.25 }),
  ]);
  const merged = mergeCoinStatsWalletBalances(primary, fallback);
  assert.deepEqual(merged.tokens.map((item) => item.symbol), ['USDC', 'LEGIT']);
  assert.equal(merged.fallbackTokenCount, 1);
  assert.equal(merged.filteredSpamCandidateCount, 1);
});

test('CoinStats metadata is enriched without replacing its balance', () => {
  const primary = result('base', 'coinstats', [token(evmAddress('b'), 2)]);
  const fallback = result('base', 'alchemy', [token(evmAddress('B'), 99, { symbol: 'USDC', name: 'USD Coin', priceUsd: 1 })]);
  const merged = mergeCoinStatsWalletBalances(primary, fallback);
  assert.equal(merged.tokens.length, 1);
  assert.equal(merged.tokens[0].balance, 2);
  assert.equal(merged.tokens[0].symbol, 'USDC');
  assert.equal(merged.tokens[0].priceUsd, 1);
  assert.equal(merged.tokens[0].priceSource, 'fallback');
});

test('an empty CoinStats response does not hide fallback tokens', () => {
  const primary = result('robinhood', 'coinstats', []);
  const fallback = result('robinhood', 'alchemy', [token(evmAddress('c'), 3)]);
  const merged = mergeCoinStatsWalletBalances(primary, fallback);
  assert.equal(merged.tokens.length, 1);
  assert.equal(merged.source, 'alchemy');
});

test('Solana token identities remain case-sensitive', () => {
  const primary = result('solana', 'coinstats', [token('Abcdefghijklmnopqrstuvwxyz123456789', 1)]);
  const fallback = result('solana', 'helius', [token('abcdefghijklmnopqrstuvwxyz123456789', 2, { priceUsd: 0.1 })]);
  assert.equal(mergeCoinStatsWalletBalances(primary, fallback).tokens.length, 2);
});

test('fallback errors and missing API keys do not invalidate a populated CoinStats wallet', () => {
  const primary = result('base', 'coinstats', [token(evmAddress('b'), 2)]);
  const fallback = {
    ...result('base', 'unavailable', [], 'Clé API Alchemy requise.'),
    apiKeyMissing: true,
    apiKeyName: 'ALCHEMY_API_KEY',
  };
  const merged = mergeCoinStatsWalletBalances(primary, fallback);
  assert.equal(merged.tokens.length, 1);
  assert.equal(merged.source, 'coinstats');
  assert.equal(merged.apiKeyMissing, false);
  assert.equal(merged.apiKeyName, null);
  assert.equal(merged.error, undefined);
  assert.equal(merged.fallbackUnavailable, true);
});

test('missing fallback API key remains visible when CoinStats has no holdings', () => {
  const primary = result('base', 'coinstats', []);
  const fallback = {
    ...result('base', 'unavailable', [], 'Clé API Alchemy requise.'),
    apiKeyMissing: true,
    apiKeyName: 'ALCHEMY_API_KEY',
  };
  const merged = mergeCoinStatsWalletBalances(primary, fallback);
  assert.equal(merged.apiKeyMissing, true);
  assert.equal(merged.apiKeyName, 'ALCHEMY_API_KEY');
  assert.match(String(merged.error), /Clé API Alchemy requise/);
});
test('keeps fallback holdings and exposes CoinStats rate-limit status', () => {
  const primary = {
    ...result('base', 'unavailable', []),
    coinstatsStatus: 'rate-limited' as const,
    coinstatsWarning: 'Quota CoinStats atteint ; secours utilisé.',
  };
  const fallback = result('base', 'alchemy', [token(evmAddress('c'), 3, { symbol: 'AERO', priceUsd: 0.5 })]);
  const merged = mergeCoinStatsWalletBalances(primary, fallback);
  assert.equal(merged.source, 'alchemy');
  assert.equal(merged.tokens.length, 1);
  assert.equal(merged.coinstatsStatus, 'rate-limited');
  assert.match(String(merged.coinstatsWarning), /Quota CoinStats atteint/);
});
test('does not treat a zero CoinStats quote as a valid price source', () => {
  const primary = result('base', 'coinstats', [token(evmAddress('b'), 2, { symbol: 'SCAM', priceUsd: 0 })]);
  const fallback = result('base', 'alchemy', []);
  const merged = mergeCoinStatsWalletBalances(primary, fallback);
  assert.equal(merged.tokens[0].priceSource, undefined);
  assert.equal(merged.tokens[0].priceUsd, 0);
});
