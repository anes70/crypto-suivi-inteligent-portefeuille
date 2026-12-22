import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { IncomingMessage, ServerResponse } from 'node:http';
import authHandler from './auth';
import keysHandler from './keys';

const SECRET = 'test-only-meridian-secret-that-is-long-enough-123456';
const PASSWORD = 'test-only-password-with-more-than-16-chars';

type FakeResponse = {
  statusCode?: number;
  headers: Record<string, string | string[]>;
  body: string;
  setHeader(name: string, value: string | string[]): void;
  end(value?: string): void;
};

function response(): FakeResponse {
  return {
    headers: {},
    body: '',
    setHeader(name, value) { this.headers[name.toLowerCase()] = value; },
    end(value = '') { this.body = value; },
  };
}

function request(method: string, body?: unknown, cookie?: string) {
  return {
    method,
    body,
    headers: {
      host: 'meridian.test',
      origin: 'https://meridian.test',
      ...(cookie ? { cookie } : {}),
    },
  } as unknown as IncomingMessage & { body?: unknown };
}

function invoke(handler: (req: never, res: never) => unknown, method: string, body?: unknown, cookie?: string) {
  const req = request(method, body, cookie);
  const res = response();
  handler(req as never, res as never);
  return res;
}

function cookieFrom(res: FakeResponse): string {
  const value = res.headers['set-cookie'];
  assert.equal(typeof value, 'string');
  return String(value).split(';', 1)[0];
}

function setup() {
  process.env.COINSTATS_SESSION_SECRET = SECRET;
  process.env.MERIDIAN_ACCESS_PASSWORD = PASSWORD;
}

test('auth endpoint fails closed when required server secrets are missing', () => {
  const previousSecret = process.env.COINSTATS_SESSION_SECRET;
  const previousPassword = process.env.MERIDIAN_ACCESS_PASSWORD;
  delete process.env.COINSTATS_SESSION_SECRET;
  delete process.env.MERIDIAN_ACCESS_PASSWORD;
  try {
    const res = invoke(authHandler as never, 'GET');
    assert.equal(res.statusCode, 503);
  } finally {
    if (previousSecret === undefined) delete process.env.COINSTATS_SESSION_SECRET;
    else process.env.COINSTATS_SESSION_SECRET = previousSecret;
    if (previousPassword === undefined) delete process.env.MERIDIAN_ACCESS_PASSWORD;
    else process.env.MERIDIAN_ACCESS_PASSWORD = previousPassword;
  }
});

test('auth endpoint rejects a wrong password and creates a signed HttpOnly session for the right one', () => {
  setup();
  const wrong = invoke(authHandler as never, 'POST', { password: 'incorrect-password-value' });
  assert.equal(wrong.statusCode, 401);

  const accepted = invoke(authHandler as never, 'POST', { password: PASSWORD });
  assert.equal(accepted.statusCode, 200);
  assert.deepEqual(JSON.parse(accepted.body), { authenticated: true });
  const sessionCookie = cookieFrom(accepted);
  assert.match(String(accepted.headers['set-cookie']), /HttpOnly/);
  assert.match(String(accepted.headers['set-cookie']), /SameSite=Strict/);
  assert.match(String(accepted.headers['set-cookie']), /Path=\/api/);

  const status = invoke(authHandler as never, 'GET', undefined, sessionCookie);
  assert.deepEqual(JSON.parse(status.body), { authenticated: true });
});

test('logout expires the session cookie using the same API path', () => {
  setup();
  const res = invoke(authHandler as never, 'DELETE', undefined, 'meridian_access=invalid');
  assert.equal(res.statusCode, 200);
  assert.match(String(res.headers['set-cookie']), /Path=\/api/);
  assert.match(String(res.headers['set-cookie']), /Max-Age=0/);
});

test('API key endpoint rejects requests without an authenticated session', () => {
  setup();
  const res = invoke(keysHandler as never, 'POST', { provider: 'coinstats', apiKey: 'secret-api-key-123' });
  assert.equal(res.statusCode, 401);
});

test('API key endpoint stores an encrypted HttpOnly cookie and reports only configured status', () => {
  setup();
  const login = invoke(authHandler as never, 'POST', { password: PASSWORD });
  const sessionCookie = cookieFrom(login);
  const saved = invoke(keysHandler as never, 'POST', { provider: 'coinstats', apiKey: 'secret-api-key-123' }, sessionCookie);

  assert.equal(saved.statusCode, 200);
  assert.deepEqual(JSON.parse(saved.body), { configured: true });
  const encryptedCookie = String(saved.headers['set-cookie']);
  assert.match(encryptedCookie, /HttpOnly/);
  assert.match(encryptedCookie, /Secure/);
  assert.match(encryptedCookie, /SameSite=Strict/);
  assert.doesNotMatch(encryptedCookie, /secret-api-key-123/);

  const savedCookie = cookieFrom(saved);
  const status = invoke(keysHandler as never, 'GET', undefined, sessionCookie + '; ' + savedCookie);
  assert.equal(status.statusCode, 200);
  assert.equal(JSON.parse(status.body).configured.coinstats, true);
});

test('API key deletion clears the same scoped cookie', () => {
  setup();
  const login = invoke(authHandler as never, 'POST', { password: PASSWORD });
  const sessionCookie = cookieFrom(login);
  const removed = invoke(keysHandler as never, 'DELETE', { provider: 'coinstats' }, sessionCookie);
  assert.equal(removed.statusCode, 200);
  assert.match(String(removed.headers['set-cookie']), /Path=\/api/);
  assert.match(String(removed.headers['set-cookie']), /Max-Age=0/);
});


test('provider key is decrypted only for an authenticated server request', async () => {
  setup();
  const { getDecryptedProviderKey } = await import('./keys');
  const login = invoke(authHandler as never, 'POST', { password: PASSWORD });
  const sessionCookie = cookieFrom(login);
  const saved = invoke(keysHandler as never, 'POST', { provider: 'groq', apiKey: 'groq-secret-key-123' }, sessionCookie);
  const encryptedCookie = cookieFrom(saved);
  const authenticatedRequest = request('POST', undefined, sessionCookie + '; ' + encryptedCookie);
  assert.equal(getDecryptedProviderKey(authenticatedRequest, 'groq'), 'groq-secret-key-123');
  assert.equal(getDecryptedProviderKey(request('POST', undefined, encryptedCookie), 'groq'), null);
  assert.doesNotMatch(saved.body, /groq-secret-key-123/);
});
