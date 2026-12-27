import assert from 'node:assert/strict';
import test from 'node:test';
import { fetchCoinGecko } from './coingeckoClient';

const URL_DEMO = 'https://api.coingecko.com/api/v3/coins/solana';

function fakeFetch(statusFor: (url: string) => number, calls: string[]) {
  return (async (url: string) => {
    calls.push(url);
    return new Response('{}', { status: statusFor(url) });
  }) as unknown as typeof fetch;
}

test('a Demo key is used on the public host only', async () => {
  const calls: string[] = [];
  const res = await fetchCoinGecko(URL_DEMO, 'demo', fakeFetch(() => 200, calls));
  assert.equal(res.status, 200);
  assert.deepEqual(calls, [URL_DEMO]);
});

test('a Pro key rejected by the public host is retried on the Pro host', async () => {
  const calls: string[] = [];
  const res = await fetchCoinGecko(URL_DEMO, 'pro', fakeFetch((u) => (u.includes('pro-api') ? 200 : 400), calls));
  assert.equal(res.status, 200);
  assert.equal(calls.length, 2);
});

test('rate limiting is returned as is, without a second call', async () => {
  const calls: string[] = [];
  const res = await fetchCoinGecko(URL_DEMO, 'demo', fakeFetch(() => 429, calls));
  assert.equal(res.status, 429);
  assert.equal(calls.length, 1);
});
