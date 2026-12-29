import type { IncomingMessage, ServerResponse } from 'node:http';
import { createHash, createHmac, timingSafeEqual } from 'node:crypto';

type ApiRequest = IncomingMessage & { body?: { password?: unknown }; method?: string };
type ApiResponse = ServerResponse;

const COOKIE = 'meridian_access';
const SESSION_SECONDS = 60 * 60 * 24 * 30;

function json(res: ApiResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.setHeader('Cache-Control', 'no-store, private');
  res.end(JSON.stringify(body));
}
function sameOrigin(req: ApiRequest): boolean {
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (typeof origin !== 'string' || typeof host !== 'string') return false;
  const forwardedProto = req.headers['x-forwarded-proto'];
  const requestProtocol = typeof forwardedProto === 'string'
    ? forwardedProto.split(',')[0].trim().toLowerCase()
    : (req.socket as (typeof req.socket & { encrypted?: boolean }) | undefined)?.encrypted ? 'https' : 'http';
  if (requestProtocol !== 'http' && requestProtocol !== 'https') return false;
  try {
    const parsed = new URL(origin);
    return parsed.origin === origin
      && parsed.protocol === requestProtocol + ':'
      && parsed.host.toLowerCase() === host.toLowerCase();
  } catch { return false; }
}
function cookies(req: ApiRequest): Record<string, string> {
  const header = req.headers.cookie;
  const raw = Array.isArray(header) ? header.join(';') : header || '';
  const result: Record<string, string> = {};
  for (const part of raw.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    try { result[part.slice(0, index).trim()] = decodeURIComponent(part.slice(index + 1)); } catch { /* ignore malformed cookie */ }
  }
  return result;
}
function signingKey(expectedPassword: string | undefined): Buffer | null {
  const secret = process.env.COINSTATS_SESSION_SECRET;
  if (!secret || secret.length < 32 || !expectedPassword || expectedPassword.length < 16) return null;
  return createHash('sha256').update('meridian-auth-session-v1:').update(secret).update(':').update(expectedPassword).digest();
}
function signature(expires: string, key: Buffer): string {
  return createHmac('sha256', key).update(expires).digest('base64url');
}
function isAuthenticated(req: ApiRequest, expectedPassword: string): boolean {
  const key = signingKey(expectedPassword);
  const token = cookies(req)[COOKIE];
  if (!key || !token) return false;
  const [expires, supplied] = token.split('.');
  if (!expires || !supplied || !/^\d+$/.test(expires) || Number(expires) <= Math.floor(Date.now() / 1000)) return false;
  const expected = Buffer.from(signature(expires, key));
  const actual = Buffer.from(supplied);
  return expected.length === actual.length && timingSafeEqual(expected, actual);
}
function setSession(res: ApiResponse, expires: string, key: Buffer) {
  res.setHeader('Set-Cookie', COOKIE + '=' + encodeURIComponent(expires + '.' + signature(expires, key)) + '; HttpOnly; Secure; SameSite=Strict; Path=/api; Max-Age=' + SESSION_SECONDS);
}
function clearSession(res: ApiResponse) {
  res.setHeader('Set-Cookie', COOKIE + '=; HttpOnly; Secure; SameSite=Strict; Path=/api; Max-Age=0');
}
function passwordMatches(candidate: string, expected: string): boolean {
  const a = createHash('sha256').update(candidate, 'utf8').digest();
  const b = createHash('sha256').update(expected, 'utf8').digest();
  return timingSafeEqual(a, b);
}

export default function handler(req: ApiRequest, res: ApiResponse) {
  const expectedPassword = process.env.MERIDIAN_ACCESS_PASSWORD;
  const key = signingKey(expectedPassword);
  if (!key || !expectedPassword || expectedPassword.length < 16) {
    return json(res, 503, { error: 'Accès protégé non configuré. Le propriétaire doit définir MERIDIAN_ACCESS_PASSWORD (16 caractères minimum) dans les variables Preview.' });
  }

  if (req.method === 'GET') return json(res, 200, { authenticated: isAuthenticated(req, expectedPassword) });
  if (req.method !== 'POST' && req.method !== 'DELETE') {
    res.setHeader('Allow', 'GET, POST, DELETE');
    return json(res, 405, { error: 'Méthode non autorisée.' });
  }
  if (!sameOrigin(req)) return json(res, 403, { error: 'Origine non autorisée.' });

  if (req.method === 'DELETE') {
    clearSession(res);
    return json(res, 200, { authenticated: false });
  }

  const password = typeof req.body?.password === 'string' ? req.body.password : '';
  if (password.length < 16 || password.length > 256 || !passwordMatches(password, expectedPassword)) {
    return json(res, 401, { error: 'Mot de passe incorrect.' });
  }
  const expires = String(Math.floor(Date.now() / 1000) + SESSION_SECONDS);
  setSession(res, expires, key);
  return json(res, 200, { authenticated: true });
}
