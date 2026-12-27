const DEMO_ROOT = 'https://api.coingecko.com';
const PRO_ROOT = 'https://pro-api.coingecko.com';

/**
 * Appelle CoinGecko avec le bon couple adresse / en-tête. Une clé gratuite « Demo » n'est acceptée que
 * sur api.coingecko.com (code 10011 sinon), une clé payante que sur pro-api.coingecko.com (code 10010).
 * On essaie Demo d'abord, puis Pro seulement si la clé est refusée.
 */
export async function fetchCoinGecko(
  url: string,
  apiKey: string | null | undefined,
  fetchImpl: typeof fetch = fetch
): Promise<Response> {
  const headers: Record<string, string> = { Accept: 'application/json', 'User-Agent': 'Meridian/1.0' };
  const call = (target: string, extra: Record<string, string> = {}) =>
    fetchImpl(target, { headers: { ...headers, ...extra }, signal: AbortSignal.timeout(10_000) });

  if (!apiKey) return call(url);
  const demo = await call(url, { 'x-cg-demo-api-key': apiKey });
  if (![400, 401, 403].includes(demo.status)) return demo;
  const pro = await call(url.replace(DEMO_ROOT, PRO_ROOT), { 'x-cg-pro-api-key': apiKey });
  return pro.ok ? pro : demo;
}
