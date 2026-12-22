import type { ActiveChainId } from '../../types/chain';
import type { DexPriceData } from '../../types/portfolio';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function nullableFiniteNumber(
  value: unknown,
  predicate: (number: number) => boolean
): number | null {
  return typeof value === 'number' && Number.isFinite(value) && predicate(value)
    ? value
    : null;
}

function safeHttpUrl(value: unknown): string | undefined {
  if (typeof value !== 'string' || value.length > 2048) return undefined;
  try {
    const url = new URL(value);
    return url.protocol === 'https:' || url.protocol === 'http:' ? url.toString() : undefined;
  } catch {
    return undefined;
  }
}

/**
 * Treat the API response as untrusted input. Keep only entries whose address
 * matches their map key and whose numeric fields are finite and in valid ranges.
 */
export function sanitizeDexPriceMap(
  chain: ActiveChainId,
  value: unknown
): Record<string, DexPriceData> {
  if (!isRecord(value)) return {};

  const safe: Record<string, DexPriceData> = Object.create(null);
  for (const [rawKey, candidate] of Object.entries(value)) {
    if (!isRecord(candidate) || typeof candidate.address !== 'string') continue;

    const key = chain === 'solana' ? rawKey.trim() : rawKey.toLowerCase();
    const address = chain === 'solana'
      ? candidate.address.trim()
      : candidate.address.toLowerCase();
    if (!key || key !== address) continue;

    const priceUsd = nullableFiniteNumber(candidate.priceUsd, (n) => n > 0);
    const priceChange24h = nullableFiniteNumber(candidate.priceChange24h, (n) => n > -100);
    const liquidityUsd = nullableFiniteNumber(candidate.liquidityUsd, (n) => n >= 0);
    const fdv = nullableFiniteNumber(candidate.fdv, (n) => n >= 0);

    safe[key] = {
      address,
      priceUsd,
      priceChange24h,
      liquidityUsd,
      fdv,
      ...(typeof candidate.symbol === 'string' ? { symbol: candidate.symbol.slice(0, 40) } : {}),
      ...(typeof candidate.name === 'string' ? { name: candidate.name.slice(0, 100) } : {}),
      ...(safeHttpUrl(candidate.imageUrl) ? { imageUrl: safeHttpUrl(candidate.imageUrl) } : {}),
      ...(safeHttpUrl(candidate.pairUrl) ? { pairUrl: safeHttpUrl(candidate.pairUrl) } : {}),
      ...(typeof candidate.dexId === 'string' ? { dexId: candidate.dexId.slice(0, 80) } : {}),
    };
  }
  return safe;
}

export async function fetchDexScreenerPrices(
  chain: ActiveChainId,
  addresses: string[],
  force = false
): Promise<Record<string, DexPriceData>> {
  const unique = Array.from(new Set(addresses.filter(Boolean)));
  if (unique.length === 0) return {};

  try {
    const res = await fetch('/api/prices/dexscreener', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chain, addresses: unique, force }),
    });

    if (!res.ok) return {};

    const data: unknown = await res.json();
    if (!isRecord(data) || data.chain !== chain) return {};
    return sanitizeDexPriceMap(chain, data.prices);
  } catch {
    // Pricing is best-effort: a pricing outage should not crash wallet aggregation.
    return {};
  }
}
