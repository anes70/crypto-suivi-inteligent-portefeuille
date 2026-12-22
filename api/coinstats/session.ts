import type { IncomingMessage, ServerResponse } from 'node:http';
import { createCipheriv, createDecipheriv, createHash, randomBytes } from 'node:crypto';

type ApiRequest = IncomingMessage & {
  body?: { apiKey?: unknown };
  method?: string;
};
type ApiResponse = ServerResponse & {
  status(code: number): ApiResponse;
  json(body: unknown): ApiResponse;
};

const COOKIE_NAME = 'meridian_coinstats_session';
const COOKIE_MAX_AGE = 60 * 60 * 24 * 30;
const COINSTATS_TEST_URL = 'https://api.coinstats.app/v1/coins/bitcoin';

function encryptionKey(): Buffer | null {
  const secret = process.env.COINSTATS_SESSION_SECRET;
  if (!secret || secret.length < 32) return null;
  return createHash('sha256').update(secret, 'utf8').digest();
}

function readCookie(req: ApiRequest): string | null {
  const cookieHeader = req.headers.cookie;
  const raw = Array.isArray(cookieHeader) ? cookieHeader.join(';') : cookieHeader || '';
  const item = raw.split(';').map((part) => part.trim()).find((part) => part.startsWith(`${COOKIE_NAME}=`));
  return item ? decodeURIComponent(item.slice(COOKIE_NAME.length + 1)) : null;
}

function encryptApiKey(apiKey: string, key: Buffer): string {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', key, iv);
  const encrypted = Buffer.concat([cipher.update(apiKey, 'utf8'), cipher.final()]);
  const tag = cipher.getAuthTag();
  return [iv, tag, encrypted].map((part) => part.toString('base64url')).join('.');
}

function decryptApiKey(value: string, key: Buffer): string | null {
  try {
    const [ivPart, tagPart, encryptedPart] = value.split('.');
    if (!ivPart || !tagPart || !encryptedPart) return null;
    const decipher = createDecipheriv('aes-256-gcm', key, Buffer.from(ivPart, 'base64url'));
    decipher.setAuthTag(Buffer.from(tagPart, 'base64url'));
    return Buffer.concat([
      decipher.update(Buffer.from(encryptedPart, 'base64url')),
      decipher.final(),
    ]).toString('utf8');
  } catch {
    return null;
  }
}

function setSessionCookie(res: ApiResponse, value: string): void {
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=${encodeURIComponent(value)}; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=${COOKIE_MAX_AGE}`);
}

function clearSessionCookie(res: ApiResponse): void {
  res.setHeader('Set-Cookie', `${COOKIE_NAME}=; HttpOnly; Secure; SameSite=Strict; Path=/; Max-Age=0`);
}

function isSameOrigin(req: ApiRequest): boolean {
  const origin = req.headers.origin;
  const host = req.headers.host;
  if (typeof origin !== 'string' || typeof host !== 'string') return false;
  try {
    return new URL(origin).host === host;
  } catch {
    return false;
  }
}

export default async function handler(req: ApiRequest, res: ApiResponse) {
  res.setHeader('Cache-Control', 'no-store, private');
  res.setHeader('Vary', 'Cookie');

  const key = encryptionKey();
  if (!key) {
    res.status(503).json({ error: 'Le stockage sécurisé n’est pas encore configuré sur le serveur.' });
    return;
  }

  if (req.method === 'GET') {
    const encrypted = readCookie(req);
    const apiKey = encrypted ? decryptApiKey(encrypted, key) : null;
    res.status(200).json({ configured: Boolean(apiKey) });
    return;
  }

  if (req.method === 'DELETE') {
    if (!isSameOrigin(req)) {
      res.status(403).json({ error: 'Origine non autorisée.' });
      return;
    }
    clearSessionCookie(res);
    res.status(200).json({ configured: false });
    return;
  }

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'GET, POST, DELETE');
    res.status(405).json({ error: 'Méthode non autorisée.' });
    return;
  }

  if (!isSameOrigin(req)) {
    res.status(403).json({ error: 'Origine non autorisée.' });
    return;
  }

  const apiKey = typeof req.body?.apiKey === 'string' ? req.body.apiKey.trim() : '';
  if (apiKey.length < 16 || apiKey.length > 512 || /[\r\n]/.test(apiKey)) {
    res.status(400).json({ error: 'Format de clé API invalide.' });
    return;
  }

  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), 8_000);
  try {
    const upstream = await fetch(COINSTATS_TEST_URL, {
      method: 'GET',
      headers: { 'X-API-KEY': apiKey, Accept: 'application/json' },
      signal: controller.signal,
      cache: 'no-store',
    });

    if (upstream.status === 401 || upstream.status === 403) {
      res.status(422).json({ error: 'CoinStats refuse cette clé. Vérifie-la et réessaie.' });
      return;
    }
    if (!upstream.ok) {
      res.status(502).json({ error: `CoinStats a répondu avec le statut ${upstream.status}. Réessaie plus tard.` });
      return;
    }

    setSessionCookie(res, encryptApiKey(apiKey, key));
    res.status(200).json({ configured: true, message: 'Clé vérifiée et enregistrée pour ce navigateur.' });
  } catch {
    res.status(502).json({ error: 'Impossible de joindre CoinStats pour vérifier la clé.' });
  } finally {
    clearTimeout(timeout);
  }
}
