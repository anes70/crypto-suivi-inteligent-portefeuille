import { strict as assert } from 'node:assert';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { test } from 'node:test';
import authHandler from '../../api/auth';
import keysHandler from '../../api/keys';

const TEST_SECRET = 'test-only-meridian-secret-for-server-route-tests-123456';
const TEST_PASSWORD = 'test-only-meridian-password-with-more-than-16-chars';

type FakeResponse = {
  statusCode?: number;
  headers: Record<string, string | string[]>;
  body: string;
  setHeader(name: string, value: string | string[]): void;
  end(value?: string): void;
};

function fakeResponse(): FakeResponse {
  return {
    headers: {},
    body: '',
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    end(value = '') { this.body = value; },
  };
}

function invoke(
  handler: (req: never, res: never) => unknown,
  method: string,
  body?: unknown,
  cookie?: string
): FakeResponse {
  const req = {
    method,
    body,
    headers: {
      host: 'meridian.test',
      origin: 'https://meridian.test',
      'x-forwarded-proto': 'https',
      ...(cookie ? { cookie } : {}),
    },
  } as unknown as IncomingMessage & { body?: unknown };
  const res = fakeResponse();
  handler(req as never, res as never);
  return res;
}

function cookieFrom(res: FakeResponse): string {
  const value = res.headers['set-cookie'];
  assert.equal(typeof value, 'string');
  return String(value).split(';', 1)[0];
}

test('Vercel API adapter forwards API requests to Express and resolves saved chain-provider keys', async () => {
  const previousVercel = process.env.VERCEL;
  const previousSecret = process.env.COINSTATS_SESSION_SECRET;
  const previousPassword = process.env.MERIDIAN_ACCESS_PASSWORD;
  const previousRobinhoodRpcUrl = process.env.ROBINHOOD_RPC_URL;
  process.env.VERCEL = '1';
  process.env.COINSTATS_SESSION_SECRET = TEST_SECRET;
  process.env.MERIDIAN_ACCESS_PASSWORD = TEST_PASSWORD;
  process.env.ROBINHOOD_RPC_URL = 'https://robinhood-mainnet.g.alchemy.com/v2';

  let server: ReturnType<typeof createServer> | undefined;
  try {
    const login = invoke(authHandler as never, 'POST', { password: TEST_PASSWORD });
    assert.equal(login.statusCode, 200);
    const cookies = [cookieFrom(login)];

    const providers = ['alchemy', 'robinhood_alchemy', 'helius', 'basescan', 'coingecko', 'coinstats', 'coinmarketcap', 'groq'] as const;
    for (const provider of providers) {
      const saved = invoke(
        keysHandler as never,
        'POST',
        { provider, apiKey: `test-secret-${provider}-key-123456` },
        cookies[0]
      );
      assert.equal(saved.statusCode, 200, `${provider} key should be saved`);
      cookies.push(cookieFrom(saved));
    }

    const { default: handler } = await import('../../api/_handler');
    server = createServer((req, res) => {
      void handler(req, res);
    });
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');

    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const response = await fetch(`http://127.0.0.1:${address.port}/api/config/status`, {
      headers: { Cookie: cookies.join('; ') },
    });
    assert.equal(response.status, 200);

    const payload = await response.json() as Record<string, unknown>;
    assert.equal(payload.alchemyConfigured, true);
    assert.equal(payload.robinhoodAlchemyConfigured, true);
    assert.equal(payload.heliusConfigured, true);
    assert.equal(payload.basescanConfigured, true);
    assert.equal(payload.coingeckoConfigured, true);
    assert.equal(payload.coinstatsConfigured, true);
    assert.equal(payload.coinmarketcapConfigured, true);
    assert.equal(payload.groqConfigured, true);
    assert.equal(JSON.stringify(payload).includes('test-secret-'), false, 'provider API keys must never appear in the config status response');
    const originalFetch = globalThis.fetch;
    let upstreamApiKey = '';
    let coinStatsApiKey = '';
    let coinStatsDiscoveryRequestUrl = '';
    let coinGeckoApiKey = '';
    const chainProviderCredentials: string[] = [];
    globalThis.fetch = (async (input: RequestInfo | URL, init?: RequestInit) => {
      const requestUrl = String(input);
      // La clé de ce test est payante : l'adresse publique la refuse, l'adresse Pro l'accepte.
      if (requestUrl.startsWith('https://api.coingecko.com/api/v3/coins/ethereum?')) {
        return new Response(JSON.stringify({ status: { error_code: 10010 } }), { status: 400, headers: { 'Content-Type': 'application/json' } });
      }
      if (requestUrl.startsWith('https://pro-api.coingecko.com/api/v3/coins/ethereum?')) {
        coinGeckoApiKey = new Headers(init?.headers).get('x-cg-pro-api-key') || '';
        return new Response(JSON.stringify({
          id: 'ethereum', name: 'Ethereum', symbol: 'eth',
          market_data: {
            current_price: { usd: 3500 },
            market_cap: { usd: 420000000000 },
            total_volume: { usd: 18000000000 },
            price_change_percentage_24h: 1.25,
            last_updated: '2026-12-22T12:00:00.000Z',
          },
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (requestUrl.startsWith('https://api.coinstats.app/v1/coins?')) {
        if (requestUrl.includes('limit=100')) coinStatsDiscoveryRequestUrl = requestUrl;
        coinStatsApiKey = new Headers(init?.headers).get('X-API-KEY') || '';
        return new Response(JSON.stringify({ result: [
          { id: 'bitcoin', name: 'Bitcoin', symbol: 'BTC', contractAddresses: ['0x0000000000000000000000000000000000000001'], price: 98700, marketCap: 1900000000000, volume: 24000000000, availableSupply: 19000000, totalSupply: 21000000, fullyDilutedValuation: 2072700000000, priceChange1h: 0.1, priceChange1d: -1.2, priceChange1w: 2.8, priceChange1m: 5.4, liquidityScore: 90, volatilityScore: 20, marketCapScore: 98, riskScore: 8, websiteUrl: 'https://bitcoin.org', redditUrl: 'https://reddit.com/r/bitcoin', twitterUrl: 'https://x.com/bitcoin', explorers: ['https://mempool.space'], rank: 1 },
          { id: 'wrapped-bitcoin', name: 'Wrapped Bitcoin', symbol: 'BTC', contractAddress: '0x0000000000000000000000000000000000000002', contractAddresses: [{ blockchain: 'base', contractAddress: '0x0000000000000000000000000000000000000002' }], price: 98650, marketCap: 500000000, volume: 1000000, priceChange1h: 0, priceChange1d: -1.1, priceChange1w: 2.5, rank: 18 },
        ] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (requestUrl.startsWith('https://pro-api.coinmarketcap.com/v1/cryptocurrency/map')) {
        upstreamApiKey = new Headers(init?.headers).get('X-CMC_PRO_API_KEY') || '';
        return new Response(JSON.stringify({ data: [
          { id: 1, name: 'Bitcoin', symbol: 'BTC', platform: null },
          { id: 2, name: 'Wrapped Bitcoin', symbol: 'BTC', platform: { token_address: '0x0000000000000000000000000000000000000002' } },
        ] }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (requestUrl.startsWith('https://pro-api.coinmarketcap.com/v3/cryptocurrency/quotes/latest')) {
        return new Response(JSON.stringify({
          data: [{
            id: new URL(requestUrl).searchParams.get('id') === '2' ? 2 : 1,
            name: new URL(requestUrl).searchParams.get('id') === '2' ? 'Wrapped Bitcoin' : 'Bitcoin',
            symbol: 'BTC',
            quote: [{
              id: 2781,
              symbol: 'USD',
              price: 98765.43,
              market_cap: 1900000000000,
              volume_24h: 25000000000,
              percent_change_1h: 0.2,
              percent_change_24h: -1.5,
              percent_change_7d: 3.1,
              last_updated: '2026-12-22T12:00:00.000Z',
            }],
          }],
        }), { status: 200, headers: { 'Content-Type': 'application/json' } });
      }
      if (
        requestUrl.startsWith('https://base-mainnet.g.alchemy.com/v2/') ||
        requestUrl.startsWith('https://robinhood-mainnet.g.alchemy.com/v2/') ||
        requestUrl.startsWith('https://mainnet.helius-rpc.com/')
      ) {
        const providerUrl = new URL(requestUrl);
        chainProviderCredentials.push(
          requestUrl.startsWith('https://base-mainnet.g.alchemy.com/v2/')
            ? providerUrl.pathname.split('/').pop() || ''
            : requestUrl.startsWith('https://robinhood-mainnet.g.alchemy.com/v2/')
              ? providerUrl.pathname.split('/').pop() || ''
              : providerUrl.searchParams.get('api-key') || ''
        );
        const rpcBody = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
        const rpcCalls = Array.isArray(rpcBody) ? rpcBody : [rpcBody];
        const rpcResults = rpcCalls.map((call: { id?: number; method?: string }) => ({
          jsonrpc: '2.0',
          id: call.id,
          result: call.method === 'getAssetsByOwner'
            ? { items: [], nativeBalance: { lamports: 0 } }
            : call.method === 'alchemy_getTokenBalances'
              ? { tokenBalances: [] }
              : '0x0',
        }));
        return new Response(JSON.stringify(Array.isArray(rpcBody) ? rpcResults : rpcResults[0]), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      if (requestUrl.startsWith('https://api.etherscan.io/v2/api?')) {
        chainProviderCredentials.push(new URL(requestUrl).searchParams.get('apikey') || '');
        return new Response(JSON.stringify({ status: '1', message: 'OK', result: [] }), {
          status: 200,
          headers: { 'Content-Type': 'application/json' },
        });
      }
      return originalFetch(input, init);
    }) as typeof fetch;

    try {
      const quoteResponse = await originalFetch(`http://127.0.0.1:${address.port}/api/market/coinmarketcap/quotes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookies.join('; ') },
        body: JSON.stringify({ symbol: 'btc', name: 'Bitcoin' }),
      });
      assert.equal(quoteResponse.status, 200);
      const quotePayload = await quoteResponse.json() as {
        source: string;
        quotes: Array<{ symbol: string; priceUsd: number; percentChange24h: number | null }>;
      };
      assert.equal(quotePayload.source, 'coinmarketcap');
      assert.equal(quotePayload.quotes.length, 1, 'duplicate symbols should be deduplicated');
      assert.equal(quotePayload.quotes[0].symbol, 'BTC');
      assert.equal(quotePayload.quotes[0].priceUsd, 98765.43);
      assert.equal(quotePayload.quotes[0].percentChange24h, -1.5);
      assert.equal(upstreamApiKey, 'test-secret-coinmarketcap-key-123456');
      assert.equal(JSON.stringify(quotePayload).includes('test-secret-'), false, 'CoinMarketCap API key must never be returned to the browser');

      const cmcContractResponse = await originalFetch(`http://127.0.0.1:${address.port}/api/market/coinmarketcap/quotes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookies.join('; ') },
        body: JSON.stringify({ symbol: 'BTC', name: 'Wrapped Bitcoin', contractAddress: '0x0000000000000000000000000000000000000002' }),
      });
      assert.equal(cmcContractResponse.status, 200);
      const cmcContractPayload = await cmcContractResponse.json() as { quotes: Array<{ id: number | null; name: string | null }> };
      assert.equal(cmcContractPayload.quotes.length, 1);
      assert.equal(cmcContractPayload.quotes[0].id, 2, 'CMC quotes must be requested using the resolved stable CMC ID');

      const cmcAmbiguousResponse = await originalFetch(`http://127.0.0.1:${address.port}/api/market/coinmarketcap/quotes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookies.join('; ') },
        body: JSON.stringify({ symbol: 'BTC' }),
      });
      assert.equal(cmcAmbiguousResponse.status, 409, 'ambiguous symbols must not silently select an asset');

      const invalidResponse = await originalFetch(`http://127.0.0.1:${address.port}/api/market/coinmarketcap/quotes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookies.join('; ') },
        body: JSON.stringify({ symbols: ['BTC/USD'] }),
      });
      assert.equal(invalidResponse.status, 400, 'invalid symbols must be rejected before contacting CoinMarketCap');

      const coinGeckoResponse = await originalFetch(`http://127.0.0.1:${address.port}/api/market/coingecko/quotes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookies.join('; ') },
        body: JSON.stringify({ chain: 'robinhood', symbol: 'ETH', name: 'Ethereum', isNative: true }),
      });
      assert.equal(coinGeckoResponse.status, 200);
      const coinGeckoPayload = await coinGeckoResponse.json() as {
        source: string;
        quote: { id: string; symbol: string; priceUsd: number; percentChange24h: number | null };
      };
      assert.equal(coinGeckoPayload.source, 'coingecko');
      assert.equal(coinGeckoPayload.quote.id, 'ethereum');
      assert.equal(coinGeckoPayload.quote.symbol, 'ETH');
      assert.equal(coinGeckoPayload.quote.priceUsd, 3500);
      assert.equal(coinGeckoPayload.quote.percentChange24h, 1.25);
      assert.equal(coinGeckoApiKey, 'test-secret-coingecko-key-123456');
      assert.equal(JSON.stringify(coinGeckoPayload).includes('test-secret-'), false, 'CoinGecko API key must never be returned to the browser');

      const unsupportedGeckoChain = await originalFetch(`http://127.0.0.1:${address.port}/api/market/coingecko/quotes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookies.join('; ') },
        body: JSON.stringify({ chain: 'robinhood', symbol: 'TOKEN', contractAddress: '0x0000000000000000000000000000000000000001', isNative: false }),
      });
      assert.equal(unsupportedGeckoChain.status, 422, 'unsupported contract platforms must fail explicitly');

      const coinStatsResponse = await originalFetch(`http://127.0.0.1:${address.port}/api/market/coinstats/quotes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookies.join('; ') },
        body: JSON.stringify({ chain: 'base', symbol: 'btc' }),
      });
      assert.equal(coinStatsResponse.status, 200);
      const coinStatsPayload = await coinStatsResponse.json() as {
        source: string;
        quotes: Array<{ id: string | null; symbol: string; priceUsd: number; percentChange24h: number | null }>;
      };
      assert.equal(coinStatsPayload.source, 'coinstats');
      assert.equal(coinStatsPayload.quotes.length, 2, 'CoinStats symbol search may return multiple assets with the same ticker');
      assert.equal(coinStatsPayload.quotes[0].id, 'bitcoin');
      assert.equal(coinStatsPayload.quotes[0].priceUsd, 98700);
      assert.equal(coinStatsPayload.quotes[0].percentChange24h, -1.2);
      assert.equal(coinStatsApiKey, 'test-secret-coinstats-key-123456');

      const discoveryResponse = await originalFetch(`http://127.0.0.1:${address.port}/api/market/coinstats/discovery`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookies.join('; ') },
        body: '{}',
      });
      assert.equal(discoveryResponse.status, 200);
      const discoveryPayload = await discoveryResponse.json() as {
        source: string;
        coins: Array<{ id: string; rank: number; priceUsd: number; marketCapUsd: number; volume24hUsd: number; percentChange7d: number; percentChange1m: number; liquidityScore: number; volatilityScore: number; marketCapScore: number; riskScore: number; fullyDilutedValuationUsd: number; websiteUrl: string; explorers: string[]; contractAddresses: string[] }>;
      };
      assert.equal(discoveryPayload.source, 'coinstats');
      assert.equal(discoveryPayload.coins.length, 2);
      assert.equal(discoveryPayload.coins[0].rank, 1);
      assert.equal(discoveryPayload.coins[0].priceUsd, 98700);
      assert.equal(discoveryPayload.coins[0].marketCapUsd, 1_900_000_000_000);
      assert.equal(discoveryPayload.coins[0].volume24hUsd, 24_000_000_000);
      assert.equal(discoveryPayload.coins[0].percentChange7d, 2.8);
      assert.equal(discoveryPayload.coins[0].percentChange1m, 5.4);
      assert.equal(discoveryPayload.coins[0].liquidityScore, 90);
      assert.equal(discoveryPayload.coins[0].riskScore, 8);
      assert.equal(discoveryPayload.coins[0].fullyDilutedValuationUsd, 2_072_700_000_000);
      assert.equal(discoveryPayload.coins[0].websiteUrl, 'https://bitcoin.org');
      assert.deepEqual(discoveryPayload.coins[0].explorers, ['https://mempool.space']);
      assert.deepEqual(discoveryPayload.coins[1].contractAddresses, ['0x0000000000000000000000000000000000000002']);
      assert.ok(coinStatsDiscoveryRequestUrl.includes('limit=100'));
      assert.ok(coinStatsDiscoveryRequestUrl.includes('includeRiskScore=true'));
      assert.equal(coinStatsApiKey, 'test-secret-coinstats-key-123456');
      assert.equal(JSON.stringify(discoveryPayload).includes('test-secret-'), false, 'CoinStats API key must never be returned by discovery');

      const contractQuoteResponse = await originalFetch(`http://127.0.0.1:${address.port}/api/market/coinstats/quotes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookies.join('; ') },
        body: JSON.stringify({ chain: 'base', symbol: 'BTC', contractAddress: '0x0000000000000000000000000000000000000002' }),
      });
      assert.equal(contractQuoteResponse.status, 200);
      const contractQuotePayload = await contractQuoteResponse.json() as { quotes: Array<{ id: string | null }> };
      assert.equal(contractQuotePayload.quotes.length, 1, 'contract-address search must exclude other assets with the same ticker');
      assert.equal(contractQuotePayload.quotes[0].id, 'wrapped-bitcoin');

      const unmatchedContractResponse = await originalFetch(`http://127.0.0.1:${address.port}/api/market/coinstats/quotes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookies.join('; ') },
        body: JSON.stringify({ chain: 'base', symbol: 'BTC', contractAddress: '0x0000000000000000000000000000000000000003' }),
      });
      assert.equal(unmatchedContractResponse.status, 200);
      const unmatchedContractPayload = await unmatchedContractResponse.json() as { quotes: unknown[] };
      assert.equal(unmatchedContractPayload.quotes.length, 0, 'unmatched contract addresses must never fall back to symbol-only matches');
      assert.equal(JSON.stringify(coinStatsPayload).includes('test-secret-'), false, 'CoinStats API key must never be returned to the browser');

      const invalidCoinStatsResponse = await originalFetch(`http://127.0.0.1:${address.port}/api/market/coinstats/quotes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookies.join('; ') },
        body: JSON.stringify({ chain: 'base', symbol: 'BTC/USD' }),
      });
      assert.equal(invalidCoinStatsResponse.status, 400, 'invalid CoinStats symbols must be rejected before contacting the provider');
      const baseBalancesResponse = await originalFetch(`http://127.0.0.1:${address.port}/api/chains/base/balances`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookies.join('; ') },
        body: JSON.stringify({ address: '0x0000000000000000000000000000000000000001' }),
      });
      assert.equal(baseBalancesResponse.status, 200);
      const baseBalancesPayload = await baseBalancesResponse.json() as { source: string; tokens: unknown[] };
      assert.equal(baseBalancesPayload.source, 'alchemy', 'Base balances must use the saved Alchemy key');
      assert.equal(baseBalancesPayload.tokens.length, 0);

      const robinhoodBalancesResponse = await originalFetch(`http://127.0.0.1:${address.port}/api/chains/robinhood/balances`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookies.join('; ') },
        body: JSON.stringify({ address: '0x0000000000000000000000000000000000000001' }),
      });
      assert.equal(robinhoodBalancesResponse.status, 200);
      const robinhoodBalancesPayload = await robinhoodBalancesResponse.json() as { source: string; tokens: unknown[] };
      assert.equal(robinhoodBalancesPayload.source, 'alchemy', 'Robinhood balances must use the saved Robinhood Alchemy key');

      const solanaBalancesResponse = await originalFetch(`http://127.0.0.1:${address.port}/api/chains/solana/balances`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookies.join('; ') },
        body: JSON.stringify({ address: '11111111111111111111111111111111' }),
      });
      assert.equal(solanaBalancesResponse.status, 200);
      const solanaBalancesPayload = await solanaBalancesResponse.json() as { source: string; tokens: unknown[] };
      assert.equal(solanaBalancesPayload.source, 'helius', 'Solana balances must use the saved Helius key');

      const basescanCostBasisResponse = await originalFetch(`http://127.0.0.1:${address.port}/api/pnl/cost-basis`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Cookie: cookies.join('; ') },
        body: JSON.stringify({
          chain: 'base',
          walletAddress: '0x0000000000000000000000000000000000000001',
          tokenAddress: '0x0000000000000000000000000000000000000002',
          isNative: false,
        }),
      });
      assert.equal(basescanCostBasisResponse.status, 200);
      const basescanPayload = await basescanCostBasisResponse.json() as Record<string, unknown>;
      assert.equal(JSON.stringify(basescanPayload).includes('test-secret-'), false, 'chain-provider API keys must never be returned to the browser');
      assert.deepEqual(
        chainProviderCredentials.sort(),
        [
          'test-secret-alchemy-key-123456',
          'test-secret-alchemy-key-123456',
          'test-secret-robinhood_alchemy-key-123456',
          'test-secret-robinhood_alchemy-key-123456',
          'test-secret-helius-key-123456',
          'test-secret-basescan-key-123456',
        ].sort(),
        'Base, Robinhood, Solana and Basescan routes must use their own saved provider keys'
      );
    } finally {
      globalThis.fetch = originalFetch;
    }
  } finally {
    if (server?.listening) {
      server.close();
      await once(server, 'close');
    }
    if (previousVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = previousVercel;
    if (previousSecret === undefined) delete process.env.COINSTATS_SESSION_SECRET;
    else process.env.COINSTATS_SESSION_SECRET = previousSecret;
    if (previousPassword === undefined) delete process.env.MERIDIAN_ACCESS_PASSWORD;
    else process.env.MERIDIAN_ACCESS_PASSWORD = previousPassword;
    if (previousRobinhoodRpcUrl === undefined) delete process.env.ROBINHOOD_RPC_URL;
    else process.env.ROBINHOOD_RPC_URL = previousRobinhoodRpcUrl;
  }
});


test('local Express server exposes authenticated auth and encrypted API-key routes', async () => {
  const previousVercel = process.env.VERCEL;
  const previousSecret = process.env.COINSTATS_SESSION_SECRET;
  const previousPassword = process.env.MERIDIAN_ACCESS_PASSWORD;
  process.env.VERCEL = '1';
  process.env.COINSTATS_SESSION_SECRET = TEST_SECRET;
  process.env.MERIDIAN_ACCESS_PASSWORD = TEST_PASSWORD;

  let server: ReturnType<typeof createServer> | undefined;
  try {
    const { createServerApp } = await import('../../server');
    const app = await createServerApp();
    server = createServer(app);
    server.listen(0, '127.0.0.1');
    await once(server, 'listening');

    const address = server.address();
    assert.ok(address && typeof address !== 'string');
    const baseUrl = `http://127.0.0.1:${address.port}`;
    const origin = baseUrl;

    const login = await fetch(`${baseUrl}/api/auth`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Origin: origin },
      body: JSON.stringify({ password: TEST_PASSWORD }),
    });
    assert.equal(login.status, 200);
    assert.deepEqual(await login.json(), { authenticated: true });
    const sessionCookie = login.headers.get('set-cookie')?.split(';', 1)[0] || '';
    assert.match(sessionCookie, /^meridian_access=/);
    assert.match(login.headers.get('set-cookie') || '', /HttpOnly/);
    assert.match(login.headers.get('set-cookie') || '', /Secure/);

    const saveKey = await fetch(`${baseUrl}/api/keys`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Cookie: sessionCookie,
        Origin: origin,
      },
      body: JSON.stringify({ provider: 'coinstats', apiKey: 'local-test-api-key-123456' }),
    });
    assert.equal(saveKey.status, 200);
    assert.deepEqual(await saveKey.json(), { configured: true });
    const encryptedCookie = saveKey.headers.get('set-cookie') || '';
    assert.match(encryptedCookie, /^meridian_key_coinstats=/);
    assert.doesNotMatch(encryptedCookie, /local-test-api-key-123456/);

    const status = await fetch(`${baseUrl}/api/keys`, {
      headers: { Cookie: `${sessionCookie}; ${encryptedCookie.split(';', 1)[0]}` },
    });
    assert.equal(status.status, 200);
    const payload = await status.json() as { configured: Record<string, boolean> };
    assert.equal(payload.configured.coinstats, true);
  } finally {
    if (server?.listening) {
      server.close();
      await once(server, 'close');
    }
    if (previousVercel === undefined) delete process.env.VERCEL;
    else process.env.VERCEL = previousVercel;
    if (previousSecret === undefined) delete process.env.COINSTATS_SESSION_SECRET;
    else process.env.COINSTATS_SESSION_SECRET = previousSecret;
    if (previousPassword === undefined) delete process.env.MERIDIAN_ACCESS_PASSWORD;
    else process.env.MERIDIAN_ACCESS_PASSWORD = previousPassword;
  }
});
