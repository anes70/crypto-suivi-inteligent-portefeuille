import { strict as assert } from 'node:assert';
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { once } from 'node:events';
import { test } from 'node:test';
import authHandler from './auth';
import keysHandler from './keys';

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

test('Vercel catch-all forwards API requests to Express and resolves saved chain-provider keys', async () => {
  const previousVercel = process.env.VERCEL;
  const previousSecret = process.env.COINSTATS_SESSION_SECRET;
  const previousPassword = process.env.MERIDIAN_ACCESS_PASSWORD;
  process.env.VERCEL = '1';
  process.env.COINSTATS_SESSION_SECRET = TEST_SECRET;
  process.env.MERIDIAN_ACCESS_PASSWORD = TEST_PASSWORD;

  let server: ReturnType<typeof createServer> | undefined;
  try {
    const login = invoke(authHandler as never, 'POST', { password: TEST_PASSWORD });
    assert.equal(login.statusCode, 200);
    const cookies = [cookieFrom(login)];

    const providers = ['alchemy', 'robinhood_alchemy', 'helius', 'basescan', 'coingecko', 'coinstats', 'coinmarketcap', 'gemini', 'groq'] as const;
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

    const { default: handler } = await import('./[...path]');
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
    assert.equal(payload.geminiConfigured, true);
    assert.equal(payload.groqConfigured, true);
    assert.equal(JSON.stringify(payload).includes('test-secret-'), false, 'provider API keys must never appear in the config status response');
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
