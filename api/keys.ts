import type { IncomingMessage, ServerResponse } from 'node:http';
import { createCipheriv, createDecipheriv, createHash, randomBytes, createHmac, timingSafeEqual } from 'node:crypto';

export type ApiKeyProvider = 'coinstats' | 'groq' | 'coinmarketcap' | 'coingecko' | 'alchemy' | 'robinhood_alchemy' | 'helius' | 'basescan';
type ApiRequest = IncomingMessage & { body?: { provider?: unknown; apiKey?: unknown }; method?: string };
type ApiResponse = ServerResponse;

const PROVIDERS: ApiKeyProvider[] = ['coinstats', 'groq', 'coinmarketcap', 'coingecko', 'alchemy', 'robinhood_alchemy', 'helius', 'basescan'];
const MAX_AGE = 60 * 60 * 24 * 30;
const MAX_API_KEY_LENGTH = 256;

function sendJson(res: ApiResponse, status: number, body: unknown) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(body));
}
function getEncryptionKey(): Buffer | null {
  const secret = process.env.COINSTATS_SESSION_SECRET;
  return secret && secret.length >= 32 ? createHash('sha256').update(secret, 'utf8').digest() : null;
}
function cookieName(provider: ApiKeyProvider) { return 'meridian_key_' + provider; }
function parseCookies(req: Pick<ApiRequest, 'headers'>): Record<string, string> {
  const header = req.headers.cookie;
  const raw = Array.isArray(header) ? header.join(';') : header || '';
  const result: Record<string, string> = {};
  for (const part of raw.split(';')) {
    const index = part.indexOf('=');
    if (index < 0) continue;
    const name = part.slice(0, index).trim();
    try { result[name] = decodeURIComponent(part.slice(index + 1)); } catch { /* ignore malformed cookie */ }
  }
  return result;
}
function hasAccessSession(req: Pick<ApiRequest, 'headers'>): boolean {
  const secret = process.env.COINSTATS_SESSION_SECRET;
  const expectedPassword = process.env.MERIDIAN_ACCESS_PASSWORD;
  if (!secret || secret.length < 32 || !expectedPassword || expectedPassword.length < 16) return false;
  const token = parseCookies(req)['meridian_access'];
  if (!token) return false;
  const [expires, supplied] = token.split('.');
  if (!expires || !supplied || !/^\d+$/.test(expires) || Number(expires) <= Math.floor(Date.now() / 1000)) return false;
  const signingKey = createHash('sha256').update('meridian-auth-session-v1:').update(secret).update(':').update(expectedPassword).digest();
  const expected = createHmac('sha256', signingKey).update(expires).digest('base64url');
  const expectedBuffer = Buffer.from(expected);
  const suppliedBuffer = Buffer.from(supplied);
  return expectedBuffer.length === suppliedBuffer.length && timingSafeEqual(expectedBuffer, suppliedBuffer);
}
function encrypt(value: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(value, 'utf8'), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map((part) => part.toString('base64url')).join('.');
}
function decrypt(value: string, key: Buffer): string | null {
  try {
    const [iv, tag, data] = value.split('.');
    if (!iv || !tag || !data) return null;
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(iv, 'base64url'));
    decipher.setAuthTag(Buffer.from(tag, 'base64url'));
    const decrypted = Buffer.concat([decipher.update(Buffer.from(data, 'base64url')), decipher.final()]);
    return decrypted.toString('utf8');
  } catch { return null; }
}

/**
 * Provider keys stored in the server environment are paid by the owner: once an
 * access password is configured, only a signed-in session may spend them.
 */
export function serverKeysAllowed(req?: Pick<ApiRequest, 'headers'>): boolean {
  return !process.env.MERIDIAN_ACCESS_PASSWORD || Boolean(req && hasAccessSession(req));
}

export function getDecryptedProviderKey(req: Pick<ApiRequest, 'headers'>, provider: ApiKeyProvider): string | null {
  if (!hasAccessSession(req)) return null;
  const key = getEncryptionKey();
  if (!key) return null;
  const encrypted = parseCookies(req)[cookieName(provider)];
  const value = encrypted ? decrypt(encrypted, key) : null;
  if (value && value.length >= 8 && value.length <= MAX_API_KEY_LENGTH) return value;

  // Optional server-only key for reproducible CoinStats integrations (e.g. a hackathon key).
  // A browser-configured key takes precedence; this value is never returned to the client.
  if (provider === 'coinstats') {
    const environmentKey = process.env.COINSTATS_API_KEY?.trim();
    if (environmentKey && environmentKey.length >= 8 && environmentKey.length <= MAX_API_KEY_LENGTH) return environmentKey;
  }
  return null;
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
function setCookie(res: ApiResponse, name: string, value: string) {
  res.setHeader('Set-Cookie', name + '=' + encodeURIComponent(value) + '; HttpOnly; Secure; SameSite=Strict; Path=/api; Max-Age=' + MAX_AGE);
}
function clearCookie(res: ApiResponse, name: string) {
  res.setHeader('Set-Cookie', name + '=; HttpOnly; Secure; SameSite=Strict; Path=/api; Max-Age=0');
}
export default function handler(req: ApiRequest, res: ApiResponse) {
  res.setHeader('Cache-Control', 'no-store, private');
  res.setHeader('Vary', 'Cookie');
  const key = getEncryptionKey();
  if (!key) return sendJson(res, 503, { error: 'Le stockage sécurisé du serveur n’est pas configuré.' });
  if (!hasAccessSession(req)) return sendJson(res, 401, { error: 'Connexion Meridian requise.' });

  if (req.method === 'GET') {
    const cookies = parseCookies(req);
    const configured: Partial<Record<ApiKeyProvider, boolean>> = {};
    for (const provider of PROVIDERS) {
      const cookieConfigured = Boolean(cookies[cookieName(provider)] && decrypt(cookies[cookieName(provider)], key));
      const environmentConfigured = provider === 'coinstats' && Boolean(process.env.COINSTATS_API_KEY?.trim());
      configured[provider] = cookieConfigured || environmentConfigured;
    }
    return sendJson(res, 200, { configured });
  }

  if (req.method !== 'POST' && req.method !== 'DELETE') {
    res.setHeader('Allow', 'GET, POST, DELETE');
    return sendJson(res, 405, { error: 'Méthode non autorisée.' });
  }
  if (!sameOrigin(req)) return sendJson(res, 403, { error: 'Origine non autorisée.' });

  const provider = req.body?.provider;
  if (typeof provider !== 'string' || !PROVIDERS.includes(provider as ApiKeyProvider)) {
    return sendJson(res, 400, { error: 'Fournisseur API non reconnu.' });
  }
  const name = cookieName(provider as ApiKeyProvider);
  if (req.method === 'DELETE') {
    clearCookie(res, name);
    return sendJson(res, 200, { configured: false });
  }

  const apiKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : '';
  if (apiKey.length < 8 || apiKey.length > MAX_API_KEY_LENGTH || /[\r\n]/.test(apiKey)) {
    return sendJson(res, 400, { error: 'Format de clé API invalide.' });
  }
  setCookie(res, name, encrypt(apiKey, key));
  return sendJson(res, 200, { configured: true });
}
