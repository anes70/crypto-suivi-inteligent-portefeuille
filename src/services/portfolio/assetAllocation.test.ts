import test from 'node:test';
import assert from 'node:assert/strict';
import type { TokenHolding } from '../../types/portfolio';
import { buildAssetAllocation } from './assetAllocation';

const h = (chain: string, address: string, symbol: string, valueUsd: number) =>
  ({ chain, address, symbol, valueUsd, isNative: false, liquidityUsd: null, fdv: null }) as unknown as TokenHolding;

test('cbBTC on Base and Solana form one Bitcoin line', () => {
  const slices = buildAssetAllocation([
    h('base', '0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf', 'cbBTC', 300),
    h('solana', 'cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij', 'cbBTC', 200),
    h('solana', 'Fake1111111111111111111111111111111111111111', 'BTC', 500),
  ]);
  const bitcoin = slices.find((s) => s.label === 'Bitcoin')!;
  assert.equal(bitcoin.pct, 50);
  assert.equal(bitcoin.parts.length, 2);
});
