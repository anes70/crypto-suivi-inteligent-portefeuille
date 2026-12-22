import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { getUsableDexPairPrice, selectBestDexPairs } from './dexscreenerPairSelection';

const token = '0xaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa';

test('selects a liquid priced pool over a zero-liquidity pool with a stale-looking price', () => {
  const selected = selectBestDexPairs('base', [token], [
    { chainId: 'base', baseToken: { address: token }, priceUsd: '2.5', liquidity: { usd: 0 } },
    { chainId: 'base', baseToken: { address: token }, priceUsd: '2.4', liquidity: { usd: 12500 } },
  ]);

  const pair = selected.get(token)!;
  assert.equal(pair.liquidity?.usd, 12500);
  assert.equal(getUsableDexPairPrice(pair), 2.4);
});

test('does not expose a price from a zero-liquidity pool when it is the only pair', () => {
  const selected = selectBestDexPairs('base', [token], [
    { chainId: 'base', baseToken: { address: token }, priceUsd: '2.5', liquidity: { usd: 0 } },
  ]);

  assert.equal(getUsableDexPairPrice(selected.get(token)!), null);
});

test('keeps unknown liquidity distinct from measured zero liquidity', () => {
  const selected = selectBestDexPairs('base', [token], [
    { chainId: 'base', baseToken: { address: token }, priceUsd: '2.5', liquidity: { usd: 0 } },
    { chainId: 'base', baseToken: { address: token }, priceUsd: '2.3', liquidity: {} },
  ]);

  const pair = selected.get(token)!;
  assert.deepEqual(pair.liquidity, {});
  assert.equal(getUsableDexPairPrice(pair), 2.3);
});

test('normalizes EVM addresses but preserves Solana address case', () => {
  const upper = token.toUpperCase();
  const evm = selectBestDexPairs('base', [token], [
    { chainId: 'base', baseToken: { address: upper }, priceUsd: '1', liquidity: { usd: 100 } },
  ]);
  assert.equal(evm.size, 1);

  const solana = selectBestDexPairs('solana', ['AbcDef'], [
    { chainId: 'solana', baseToken: { address: 'abcdef' }, priceUsd: '1', liquidity: { usd: 100 } },
  ]);
  assert.equal(solana.size, 0);
});


test('rejects boolean and blank provider values instead of coercing them to numbers', () => {
  const selected = selectBestDexPairs('base', [token], [
    { chainId: 'base', baseToken: { address: token }, priceUsd: true, liquidity: { usd: true } },
    { chainId: 'base', baseToken: { address: token }, priceUsd: ' ', liquidity: { usd: '' } },
  ]);

  const pair = selected.get(token)!;
  assert.equal(getUsableDexPairPrice(pair), null);
  assert.equal(pair.liquidity?.usd, true);
});
