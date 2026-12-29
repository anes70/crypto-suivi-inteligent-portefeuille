import test from 'node:test';
import assert from 'node:assert/strict';
import { chartPoolCandidates, geckoTokenPrice, pairsPricingToken, pickChartPool } from './poolSelection';

const pool = (address: string, created: string, reserve: number, volume: number) => ({
  attributes: { address, pool_created_at: created, reserve_in_usd: String(reserve), volume_usd: { h24: String(volume) }, base_token_price_usd: '0.65', quote_token_price_usd: '72' },
  relationships: { base_token: { data: { id: 'solana_OTHER' } }, quote_token: { data: { id: 'solana_JUP' } } },
});

test('the price read is always the one of the viewed token', () => {
  assert.equal(geckoTokenPrice(pool('a', '2025-01-01T00:00:00Z', 1, 1), 'solana', 'JUP'), '72');
  assert.equal(pairsPricingToken('solana', 'JUP', [{ baseToken: { address: 'OTHER' } }]).length, 0);
});

test('an established pool is preferred to a brand new one', () => {
  const now = Date.parse('2026-12-28T00:00:00Z');
  const pools = [pool('new', '2026-12-27T00:00:00Z', 900_000, 900_000), pool('old', '2025-01-01T00:00:00Z', 80_000, 10_000)];
  assert.equal(pickChartPool(pools, now), 'old');
});

test('long-term history can fall back from the active chart pool to older token pools', () => {
  const now = Date.parse('2026-12-28T00:00:00Z');
  const pools = [
    pool('active', '2026-11-30T00:00:00Z', 900_000, 900_000),
    pool('older', '2025-01-01T00:00:00Z', 80_000, 10_000),
    pool('oldest', '2024-01-01T00:00:00Z', 40_000, 1_000),
  ];
  assert.deepEqual(chartPoolCandidates(pools, now), ['older', 'oldest', 'active']);
});
