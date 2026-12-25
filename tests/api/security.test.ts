import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { IncomingMessage, ServerResponse } from 'node:http';
import authHandler from '../../api/auth';
import keysHandler from '../../api/keys';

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

function request(method: string, body?: unknown, cookie?: string, origin = 'https://meridian.test') {
  return {
    method,
    body,
    headers: {
      host: 'meridian.test',
      origin,
      'x-forwarded-proto': 'https',
      ...(cookie ? { cookie } : {}),
    },
  } as unknown as IncomingMessage & { body?: unknown };
}

function invoke(handler: (req: never, res: never) => unknown, method: string, body?: unknown, cookie?: string, origin?: string) {
  const req = request(method, body, cookie, origin);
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

test('changing the access password invalidates old sessions but preserves encrypted keys for the next login', async () => {
  setup();
  const { getDecryptedProviderKey } = await import('../../api/keys');
  const login = invoke(authHandler as never, 'POST', { password: PASSWORD });
  const oldSessionCookie = cookieFrom(login);
  const saved = invoke(keysHandler as never, 'POST', { provider: 'coinstats', apiKey: 'secret-api-key-123' }, oldSessionCookie);
  const encryptedKeyCookie = cookieFrom(saved);

  const replacementPassword = 'replacement-password-with-more-than-16-chars';
  process.env.MERIDIAN_ACCESS_PASSWORD = replacementPassword;

  const oldSessionStatus = invoke(authHandler as never, 'GET', undefined, oldSessionCookie);
  assert.deepEqual(JSON.parse(oldSessionStatus.body), { authenticated: false });
  const oldKeyAccess = invoke(keysHandler as never, 'GET', undefined, oldSessionCookie + '; ' + encryptedKeyCookie);
  assert.equal(oldKeyAccess.statusCode, 401);
  assert.equal(getDecryptedProviderKey(request('GET', undefined, oldSessionCookie + '; ' + encryptedKeyCookie), 'coinstats'), null);

  const oldPasswordLogin = invoke(authHandler as never, 'POST', { password: PASSWORD });
  assert.equal(oldPasswordLogin.statusCode, 401);
  const newPasswordLogin = invoke(authHandler as never, 'POST', { password: replacementPassword });
  assert.equal(newPasswordLogin.statusCode, 200);
  const newSessionCookie = cookieFrom(newPasswordLogin);
  const restoredKeys = invoke(keysHandler as never, 'GET', undefined, newSessionCookie + '; ' + encryptedKeyCookie);
  assert.equal(restoredKeys.statusCode, 200);
  assert.equal(JSON.parse(restoredKeys.body).configured.coinstats, true);
  assert.equal(getDecryptedProviderKey(request('GET', undefined, newSessionCookie + '; ' + encryptedKeyCookie), 'coinstats'), 'secret-api-key-123');
});

test('auth endpoint rejects expired sessions and signatures that have been tampered with', async () => {
  setup();
  const { createHash, createHmac } = await import('node:crypto');
  const signingKey = createHash('sha256').update('meridian-auth-session-v1:').update(SECRET).update(':').update(PASSWORD).digest();
  const expiredAt = String(Math.floor(Date.now() / 1000) - 60);
  const expiredSignature = createHmac('sha256', signingKey).update(expiredAt).digest('base64url');
  const expired = invoke(authHandler as never, 'GET', undefined, `meridian_access=${expiredAt}.${expiredSignature}`);
  assert.deepEqual(JSON.parse(expired.body), { authenticated: false });

  const future = String(Math.floor(Date.now() / 1000) + 3600);
  const validSignature = createHmac('sha256', signingKey).update(future).digest('base64url');
  const tamperedSignature = (validSignature[0] === 'A' ? 'B' : 'A') + validSignature.slice(1);
  const tampered = invoke(authHandler as never, 'GET', undefined, `meridian_access=${future}.${tamperedSignature}`);
  assert.deepEqual(JSON.parse(tampered.body), { authenticated: false });
});

test('logout expires the session cookie using the same API path', () => {
  setup();
  const res = invoke(authHandler as never, 'DELETE', undefined, 'meridian_access=invalid');
  assert.equal(res.statusCode, 200);
  assert.match(String(res.headers['set-cookie']), /Path=\/api/);
  assert.match(String(res.headers['set-cookie']), /Max-Age=0/);
});

test('logout preserves encrypted API keys but blocks their use until a new login', async () => {
  setup();
  const { getDecryptedProviderKey } = await import('../../api/keys');
  const login = invoke(authHandler as never, 'POST', { password: PASSWORD });
  const sessionCookie = cookieFrom(login);
  const saved = invoke(keysHandler as never, 'POST', { provider: 'coinstats', apiKey: 'secret-api-key-123' }, sessionCookie);
  const encryptedKeyCookie = cookieFrom(saved);

  const logout = invoke(authHandler as never, 'DELETE', undefined, sessionCookie);
  assert.equal(logout.statusCode, 200);
  assert.match(String(logout.headers['set-cookie']), /^meridian_access=/);
  assert.doesNotMatch(String(logout.headers['set-cookie']), /meridian_key_coinstats/);

  const blocked = invoke(keysHandler as never, 'GET', undefined, encryptedKeyCookie);
  assert.equal(blocked.statusCode, 401);

  const relogin = invoke(authHandler as never, 'POST', { password: PASSWORD });
  const newSessionCookie = cookieFrom(relogin);
  const restored = invoke(keysHandler as never, 'GET', undefined, newSessionCookie + '; ' + encryptedKeyCookie);
  assert.equal(restored.statusCode, 200);
  assert.equal(JSON.parse(restored.body).configured.coinstats, true);
  assert.equal(getDecryptedProviderKey(request('GET', undefined, newSessionCookie + '; ' + encryptedKeyCookie), 'coinstats'), 'secret-api-key-123');
});


test('server-only CoinStats environment key is available to authenticated server calls without being returned', async () => {
  setup();
  const previous = process.env.COINSTATS_API_KEY;
  process.env.COINSTATS_API_KEY = 'test-only-coinstats-env-key-123456';
  try {
    const { getDecryptedProviderKey } = await import('../../api/keys');
    const login = invoke(authHandler as never, 'POST', { password: PASSWORD });
    const sessionCookie = cookieFrom(login);
    const authenticatedRequest = request('GET', undefined, sessionCookie);
    assert.equal(getDecryptedProviderKey(authenticatedRequest, 'coinstats'), 'test-only-coinstats-env-key-123456');

    const status = invoke(keysHandler as never, 'GET', undefined, sessionCookie);
    assert.equal(status.statusCode, 200);
    assert.equal(JSON.parse(status.body).configured.coinstats, true);
    assert.equal(status.body.includes('test-only-coinstats-env-key-123456'), false);
  } finally {
    if (previous === undefined) delete process.env.COINSTATS_API_KEY;
    else process.env.COINSTATS_API_KEY = previous;
  }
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


test('all provider keys are encrypted and can only be decrypted server-side for an authenticated session', async () => {
  setup();
  const { getDecryptedProviderKey } = await import('../../api/keys');
  const providers = ['coinstats', 'groq', 'coinmarketcap', 'coingecko', 'alchemy', 'robinhood_alchemy', 'helius', 'basescan'] as const;
  const login = invoke(authHandler as never, 'POST', { password: PASSWORD });
  const sessionCookie = cookieFrom(login);
  const encryptedCookies: string[] = [];

  for (const provider of providers) {
    const secretValue = `secret-${provider}-api-key-123`;
    const saved = invoke(keysHandler as never, 'POST', { provider, apiKey: secretValue }, sessionCookie);
    assert.equal(saved.statusCode, 200, `${provider} should be accepted`);
    assert.deepEqual(JSON.parse(saved.body), { configured: true });
    const encryptedCookie = String(saved.headers['set-cookie']);
    assert.match(encryptedCookie, /HttpOnly/);
    assert.match(encryptedCookie, /Secure/);
    assert.doesNotMatch(encryptedCookie, new RegExp(secretValue));
    encryptedCookies.push(cookieFrom(saved));
  }

  const allCookies = sessionCookie + '; ' + encryptedCookies.join('; ');
  const authenticatedRequest = request('POST', undefined, allCookies);
  for (const provider of providers) {
    assert.equal(getDecryptedProviderKey(authenticatedRequest, provider), `secret-${provider}-api-key-123`);
  }
  assert.equal(getDecryptedProviderKey(request('POST', undefined, encryptedCookies.join('; ')), 'groq'), null);
});

test('API key endpoint rejects oversized keys to keep encrypted cookie headers bounded', () => {
  setup();
  const login = invoke(authHandler as never, 'POST', { password: PASSWORD });
  const sessionCookie = cookieFrom(login);
  const rejected = invoke(keysHandler as never, 'POST', { provider: 'coingecko', apiKey: 'x'.repeat(257) }, sessionCookie);
  assert.equal(rejected.statusCode, 400);
  assert.equal(rejected.headers['set-cookie'], undefined);
});


test('auth endpoint rejects cross-origin login and logout requests', () => {
  setup();
  const login = invoke(authHandler as never, 'POST', { password: PASSWORD }, undefined, 'https://attacker.example');
  assert.equal(login.statusCode, 403);
  assert.equal(login.headers['set-cookie'], undefined);

  const logout = invoke(authHandler as never, 'DELETE', undefined, 'meridian_access=invalid', 'https://attacker.example');
  assert.equal(logout.statusCode, 403);
  assert.equal(logout.headers['set-cookie'], undefined);
});

test('API key endpoint rejects cross-origin save and delete requests', () => {
  setup();
  const login = invoke(authHandler as never, 'POST', { password: PASSWORD });
  const sessionCookie = cookieFrom(login);

  const saved = invoke(keysHandler as never, 'POST', { provider: 'coinstats', apiKey: 'secret-api-key-123' }, sessionCookie, 'https://attacker.example');
  assert.equal(saved.statusCode, 403);
  assert.equal(saved.headers['set-cookie'], undefined);

  const removed = invoke(keysHandler as never, 'DELETE', { provider: 'coinstats' }, sessionCookie, 'https://attacker.example');
  assert.equal(removed.statusCode, 403);
  assert.equal(removed.headers['set-cookie'], undefined);
});

test('auth endpoint rejects cross-origin and origin-less login attempts', () => {
  setup();
  const crossOrigin = invoke(authHandler as never, 'POST', { password: PASSWORD }, undefined, 'https://attacker.test');
  assert.equal(crossOrigin.statusCode, 403);
  const missingOrigin = invoke(authHandler as never, 'POST', { password: PASSWORD }, undefined, '');
  assert.equal(missingOrigin.statusCode, 403);
});

test('API key endpoint rejects cross-origin writes even with a valid session', () => {
  setup();
  const login = invoke(authHandler as never, 'POST', { password: PASSWORD });
  const sessionCookie = cookieFrom(login);
  const crossOriginSave = invoke(
    keysHandler as never,
    'POST',
    { provider: 'coinstats', apiKey: 'secret-api-key-123' },
    sessionCookie,
    'https://attacker.test'
  );
  assert.equal(crossOriginSave.statusCode, 403);

  const missingOriginDelete = invoke(
    keysHandler as never,
    'DELETE',
    { provider: 'coinstats' },
    sessionCookie,
    ''
  );
  assert.equal(missingOriginDelete.statusCode, 403);
});

test('auth endpoint rejects an origin with the wrong scheme or a non-origin URL', () => {
  setup();
  const wrongScheme = invoke(authHandler as never, 'POST', { password: PASSWORD }, undefined, 'http://meridian.test');
  assert.equal(wrongScheme.statusCode, 403);
  const withPath = invoke(authHandler as never, 'POST', { password: PASSWORD }, undefined, 'https://meridian.test/path');
  assert.equal(withPath.statusCode, 403);
});

test('API key endpoint rejects an origin with the wrong scheme or a non-origin URL', () => {
  setup();
  const login = invoke(authHandler as never, 'POST', { password: PASSWORD });
  const sessionCookie = cookieFrom(login);
  const wrongScheme = invoke(keysHandler as never, 'POST', { provider: 'coinstats', apiKey: 'secret-api-key-123' }, sessionCookie, 'http://meridian.test');
  assert.equal(wrongScheme.statusCode, 403);
  const withPath = invoke(keysHandler as never, 'DELETE', { provider: 'coinstats' }, sessionCookie, 'https://meridian.test/path');
  assert.equal(withPath.statusCode, 403);
});
