/** Un pool contient deux cryptos : on doit toujours lire le prix de celle qu'on regarde. */
const same = (chain: string, a: unknown, b: string) =>
  typeof a === 'string' && (chain === 'solana' ? a === b : a.toLowerCase() === b.toLowerCase());

/** DexScreener donne le prix de la crypto « base » : on écarte les paires où le token est en face. */
export function pairsPricingToken<T extends { baseToken?: { address?: unknown } }>(chain: string, address: string, pairs: T[]): T[] {
  return pairs.filter((pair) => same(chain, pair?.baseToken?.address, address));
}

export function geckoTokenPrice(pool: any, chain: string, address: string): unknown {
  const id = `${chain}_${address}`;
  if (same(chain, pool?.relationships?.base_token?.data?.id, id)) return pool.attributes?.base_token_price_usd;
  if (same(chain, pool?.relationships?.quote_token?.data?.id, id)) return pool.attributes?.quote_token_price_usd;
  return null;
}

/** Pour le graphique : un pool établi et actif plutôt qu'un pool créé la veille. */
export function pickChartPool(pools: any[], now = Date.now()): string | null {
  const usable = pools.filter((p) => typeof p?.attributes?.address === 'string');
  const age = (p: any) => now - (Date.parse(p.attributes.pool_created_at) || now);
  const reserve = (p: any) => Number(p.attributes.reserve_in_usd) || 0;
  const volume = (p: any) => Number(p.attributes.volume_usd?.h24) || 0;
  const established = usable.filter((p) => age(p) >= 30 * 86_400_000 && reserve(p) >= 50_000);
  const best = established.length
    ? established.sort((a, b) => volume(b) - volume(a))[0]
    : usable.sort((a, b) => reserve(b) - reserve(a))[0];
  return best?.attributes.address ?? null;
}

/** Puts the usual chart pool first, then offers older token pools as OHLCV fallbacks. */
export function chartPoolCandidates(pools: any[], now = Date.now()): string[] {
  const primary = pickChartPool(pools, now);
  const usable = pools
    .filter((pool) => typeof pool?.attributes?.address === 'string')
    .sort((a, b) => {
      const ageA = Date.parse(a.attributes.pool_created_at) || 0;
      const ageB = Date.parse(b.attributes.pool_created_at) || 0;
      return ageA - ageB || (Number(b.attributes.reserve_in_usd) || 0) - (Number(a.attributes.reserve_in_usd) || 0);
    })
    .map((pool) => pool.attributes.address as string);
  return [...new Set([primary, ...usable].filter((address): address is string => Boolean(address)))];
}
