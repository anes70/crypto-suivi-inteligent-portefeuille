/**
 * Tokens à étudier : des projets qui gagnent réellement de l'argent (revenus DefiLlama),
 * reliés à leur token par le symbole ET le nom. Aucun chiffre ne prédit le cours.
 */
export interface RevenueEntry {
  defillamaId?: string | number;
  name?: string;
  parentProtocol?: string | null;
  category?: string | null;
  protocolType?: string | null;
  total30d?: number | null;
  total1y?: number | null;
}
export interface ProtocolEntry { id?: string | number; name?: string; symbol?: string | null; slug?: string; parentProtocol?: string | null }
export interface MarketCoin { name?: string; symbol?: string; marketCap?: number | null; price?: number | null }

export interface RevenueToken {
  symbol: string;
  name: string;
  revenue1yUsd: number;
  revenue30dUsd: number;
  marketCapUsd: number;
  priceUsd: number | null;
  /** Capitalisation divisée par les revenus d'un an. */
  yearsOfRevenue: number;
  url: string;
}

const MIN_REVENUE_1Y = 10_000_000;
const MIN_MARKET_CAP = 100_000_000;
const EXCLUDED = new Set(['BTC', 'ETH', 'SOL', 'USDT', 'USDC', 'USDS', 'DAI', 'USDE', 'PYUSD', 'FDUSD', 'TUSD', 'WBTC', 'CBBTC', 'WETH', 'STETH', 'WSTETH']);
const firstWord = (value: string) => value.toLowerCase().split(/[^a-z0-9]+/).find(Boolean) ?? '';

export function rankRevenueTokens(revenues: RevenueEntry[], protocols: ProtocolEntry[], coins: MarketCoin[]): RevenueToken[] {
  const byId = new Map(protocols.map((p) => [String(p.id), p]));
  // Les versions d'un même projet (V2, V3…) sont additionnées.
  const groups = new Map<string, { words: Set<string>; symbols: Set<string>; slug: string; y: number; m: number }>();
  for (const entry of revenues) {
    const protocol = byId.get(String(entry.defillamaId));
    if (!protocol || entry.protocolType === 'chain' || entry.category === 'CEX') continue;
    const parent = entry.parentProtocol || protocol.parentProtocol || '';
    const slug = parent.replace(/^parent#/, '') || protocol.slug || '';
    if (!slug) continue;
    const group = groups.get(slug) ?? { words: new Set([firstWord(slug)]), symbols: new Set<string>(), slug, y: 0, m: 0 };
    group.words.add(firstWord(protocol.name ?? ''));
    const symbol = (protocol.symbol ?? '').toUpperCase();
    if (symbol && symbol !== '-') group.symbols.add(symbol);
    group.y += Number(entry.total1y) > 0 ? Number(entry.total1y) : 0;
    group.m += Number(entry.total30d) > 0 ? Number(entry.total30d) : 0;
    groups.set(slug, group);
  }

  const found = new Map<string, RevenueToken>();
  for (const group of groups.values()) {
    if (group.y < MIN_REVENUE_1Y || !(group.m > 0)) continue;
    const coin = coins.find((c) => group.symbols.has((c.symbol ?? '').toUpperCase()) && group.words.has(firstWord(c.name ?? '')));
    const symbol = (coin?.symbol ?? '').toUpperCase();
    if (!coin || EXCLUDED.has(symbol) || !(Number(coin.marketCap) >= MIN_MARKET_CAP)) continue;
    const previous = found.get(symbol);
    if (previous && previous.revenue1yUsd >= group.y) continue;
    found.set(symbol, {
      symbol,
      name: coin.name!,
      revenue1yUsd: group.y,
      revenue30dUsd: group.m,
      marketCapUsd: Number(coin.marketCap),
      priceUsd: Number(coin.price) > 0 ? Number(coin.price) : null,
      yearsOfRevenue: Number(coin.marketCap) / group.y,
      url: `https://defillama.com/protocol/${encodeURIComponent(group.slug)}`,
    });
  }
  return [...found.values()].sort((a, b) => b.revenue1yUsd - a.revenue1yUsd);
}
