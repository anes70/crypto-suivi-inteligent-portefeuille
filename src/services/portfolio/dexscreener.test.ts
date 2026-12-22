import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { sanitizeDexPriceMap } from './dexscreener';

test('DexScreener sanitizer keeps valid entries and rejects malformed numeric values', () => {
  const result = sanitizeDexPriceMap('base', {
    '0xabc': {
      address: '0xAbC',
      priceUsd: 2.5,
      priceChange24h: 12,
      liquidityUsd: 1000,
      fdv: 50000,
      symbol: 'TOK',
      name: 'Token',
    },
    '0xdef': {
      address: '0xdef',
      priceUsd: 0,
      priceChange24h: -100,
      liquidityUsd: -5,
      fdv: Number.POSITIVE_INFINITY,
    },
    '0xghi': {
      address: '0xghi',
      priceUsd: '3.2',
      priceChange24h: '5',
      liquidityUsd: '100',
      fdv: '1000',
    },
    malformed: null,
  });

  assert.equal(result['0xabc'].priceUsd, 2.5);
  assert.equal(result['0xabc'].priceChange24h, 12);
  assert.equal(result['0xabc'].liquidityUsd, 1000);
  assert.equal(result['0xdef'].priceUsd, null);
  assert.equal(result['0xdef'].priceChange24h, null);
  assert.equal(result['0xdef'].liquidityUsd, null);
  assert.equal(result['0xdef'].fdv, null);
  assert.equal(result['0xghi'].priceUsd, null);
  assert.equal(Object.prototype.hasOwnProperty.call(result, 'malformed'), false);
});

test('DexScreener sanitizer rejects map entries whose address does not match the key', () => {
  const result = sanitizeDexPriceMap('base', {
    '0xabc': {
      address: '0xdef',
      priceUsd: 1,
      priceChange24h: 0,
      liquidityUsd: 1,
      fdv: 1,
    },
  });
  assert.deepEqual(Object.keys(result), []);
});

test('DexScreener sanitizer preserves case-sensitive Solana token addresses', () => {
  const result = sanitizeDexPriceMap('solana', {
    AbcDef123: {
      address: 'AbcDef123',
      priceUsd: 1,
      priceChange24h: 0,
      liquidityUsd: 1,
      fdv: 10,
    },
  });
  assert.equal(result.AbcDef123.priceUsd, 1);
  assert.deepEqual(Object.keys(sanitizeDexPriceMap('solana', {
    abcdef123: {
      address: 'AbcDef123',
      priceUsd: 1,
      priceChange24h: 0,
      liquidityUsd: 1,
      fdv: 10,
    },
  })), []);
});


test('DexScreener sanitizer rejects non-HTTP metadata URLs', () => {
  const result = sanitizeDexPriceMap('base', {
    '0xabc': {
      address: '0xabc',
      priceUsd: 1,
      priceChange24h: 0,
      liquidityUsd: 100,
      fdv: 1000,
      imageUrl: 'javascript:alert(1)',
      pairUrl: 'data:text/html,malicious',
    },
    '0xdef': {
      address: '0xdef',
      priceUsd: 1,
      priceChange24h: 0,
      liquidityUsd: 100,
      fdv: 1000,
      imageUrl: 'https://example.com/token.png',
      pairUrl: 'https://dexscreener.com/base/0xdef',
    },
  });

  assert.equal(result['0xabc'].imageUrl, undefined);
  assert.equal(result['0xabc'].pairUrl, undefined);
  assert.equal(result['0xdef'].imageUrl, 'https://example.com/token.png');
  assert.equal(result['0xdef'].pairUrl, 'https://dexscreener.com/base/0xdef');
});
