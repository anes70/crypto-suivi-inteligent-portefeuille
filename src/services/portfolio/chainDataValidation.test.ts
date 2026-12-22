import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { sanitizeChainFetchResult } from './chainDataValidation';

const evmWallet = '0x1234567890123456789012345678901234567890';
const solanaWallet = '11111111111111111111111111111111';

function response(overrides: Record<string, unknown> = {}) {
  return {
    chain: 'base',
    address: evmWallet,
    source: 'alchemy',
    apiKeyMissing: false,
    apiKeyName: null,
    tokens: [{
      address: '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd',
      symbol: 'TOK',
      name: 'Token',
      decimals: 18,
      balance: 999999,
      rawBalance: '1500000000000000000',
      isNative: false,
    }],
    ...overrides,
  };
}

test('recalculates token balances from exact raw units instead of trusting float balance', () => {
  const result = sanitizeChainFetchResult('base', evmWallet, response());
  assert.equal(result.tokens.length, 1);
  assert.equal(result.tokens[0].balance, 1.5);
});

test('rejects a response belonging to another chain or wallet', () => {
  assert.equal(sanitizeChainFetchResult('base', evmWallet, response({ chain: 'solana' })).source, 'unavailable');
  assert.equal(sanitizeChainFetchResult('base', evmWallet, response({ address: '0x0000000000000000000000000000000000000001' })).source, 'unavailable');
});

test('drops tokens with malformed raw balances or impossible decimals', () => {
  const invalidTokens = [
    { address: '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd', decimals: 18, rawBalance: '1.2', isNative: false },
    { address: '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd', decimals: 256, rawBalance: '100', isNative: false },
    { address: '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd', decimals: -1, rawBalance: '100', isNative: false },
  ];
  const result = sanitizeChainFetchResult('base', evmWallet, response({ tokens: invalidTokens }));
  assert.equal(result.tokens.length, 0);
  assert.match(result.error || '', /3 actif/);
});

test('supports zero-decimal tokens and preserves Solana address case', () => {
  const evm = sanitizeChainFetchResult('base', evmWallet, response({
    tokens: [{
      address: '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd',
      decimals: 0,
      rawBalance: '42',
      balance: 42,
      isNative: false,
    }],
  }));
  assert.equal(evm.tokens[0].balance, 42);

  const sol = sanitizeChainFetchResult('solana', solanaWallet, {
    chain: 'solana',
    address: solanaWallet,
    source: 'helius',
    apiKeyMissing: false,
    tokens: [{
      address: 'So11111111111111111111111111111111111111112',
      decimals: 9,
      rawBalance: '500000000',
      balance: 0,
      isNative: true,
    }],
  });
  assert.equal(sol.tokens[0].balance, 0.5);
});


test('rejects duplicate EVM token entries instead of double-counting wallet balances', () => {
  const token = {
    address: '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd',
    symbol: 'TOK',
    name: 'Token',
    decimals: 18,
    rawBalance: '1000000000000000000',
    balance: 1,
    isNative: false,
  };
  const result = sanitizeChainFetchResult('base', evmWallet, response({
    tokens: [token, { ...token, balance: 99 }],
  }));

  assert.equal(result.tokens.length, 0);
  assert.match(result.error || '', /doublons EVM/);
});

test('applies EVM decimal bounds while retaining Solana decimal support', () => {
  const evm = sanitizeChainFetchResult('base', evmWallet, response({
    tokens: [{
      address: '0xabcdefabcdefabcdefabcdefabcdefabcdefabcd',
      decimals: 37,
      rawBalance: '100',
      isNative: false,
    }],
  }));
  assert.equal(evm.tokens.length, 0);

  const sol = sanitizeChainFetchResult('solana', solanaWallet, {
    chain: 'solana',
    address: solanaWallet,
    source: 'helius',
    apiKeyMissing: false,
    tokens: [{
      address: 'So11111111111111111111111111111111111111112',
      decimals: 37,
      rawBalance: '100',
      isNative: false,
    }],
  });
  assert.equal(sol.tokens.length, 1);
});


test('aggregates multiple Solana token accounts for the same mint using raw units', () => {
  const result = sanitizeChainFetchResult('solana', solanaWallet, {
    chain: 'solana',
    address: solanaWallet,
    source: 'helius',
    apiKeyMissing: false,
    tokens: [
      {
        address: 'So11111111111111111111111111111111111111112',
        decimals: 9,
        rawBalance: '500000000',
        balance: 0.5,
        isNative: false,
      },
      {
        address: 'So11111111111111111111111111111111111111112',
        decimals: 9,
        rawBalance: '250000000',
        balance: 0.25,
        isNative: false,
      },
    ],
  });

  assert.equal(result.tokens.length, 1);
  assert.equal(result.tokens[0].rawBalance, '750000000');
  assert.equal(result.tokens[0].balance, 0.75);
});

test('rejects a Solana mint when duplicate token accounts disagree on decimals', () => {
  const result = sanitizeChainFetchResult('solana', solanaWallet, {
    chain: 'solana',
    address: solanaWallet,
    source: 'helius',
    apiKeyMissing: false,
    tokens: [
      {
        address: 'So11111111111111111111111111111111111111112',
        decimals: 9,
        rawBalance: '500000000',
        isNative: false,
      },
      {
        address: 'So11111111111111111111111111111111111111112',
        decimals: 6,
        rawBalance: '500000',
        isNative: false,
      },
    ],
  });

  assert.equal(result.tokens.length, 0);
  assert.match(result.error || '', /actif/);
});


test('duplicate invalidation cannot corrupt later token groups when array positions shift', () => {
  const tokenA = {
    address: '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',
    decimals: 18,
    rawBalance: '100',
    isNative: false,
  };
  const tokenB = {
    address: '0xbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb',
    decimals: 18,
    rawBalance: '200',
    isNative: false,
  };

  const result = sanitizeChainFetchResult('base', evmWallet, response({
    tokens: [
      tokenA,
      tokenB,
      { ...tokenA, rawBalance: '300' },
      { ...tokenB, rawBalance: '400' },
    ],
  }));

  assert.equal(result.tokens.length, 0);
  assert.match(result.error || '', /4 actif/);
});

test('a duplicate Solana decimal conflict does not remove a neighboring valid mint', () => {
  const mintA = 'So11111111111111111111111111111111111111112';
  const mintB = 'SysvarRent111111111111111111111111111111111';
  const result = sanitizeChainFetchResult('solana', solanaWallet, {
    chain: 'solana',
    address: solanaWallet,
    source: 'helius',
    apiKeyMissing: false,
    tokens: [
      { address: mintA, decimals: 9, rawBalance: '100', isNative: false },
      { address: mintB, decimals: 9, rawBalance: '200', isNative: false },
      { address: mintA, decimals: 6, rawBalance: '300', isNative: false },
      { address: mintB, decimals: 9, rawBalance: '400', isNative: false },
    ],
  });

  assert.equal(result.tokens.length, 1);
  assert.equal(result.tokens[0].address, mintB);
  assert.equal(result.tokens[0].rawBalance, '600');
});
