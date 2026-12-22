export interface DexPairCandidate {
  chainId?: unknown;
  baseToken?: { address?: unknown; symbol?: unknown; name?: unknown };
  priceUsd?: unknown;
  liquidity?: { usd?: unknown } | null;
  priceChange?: { h24?: unknown } | null;
  fdv?: unknown;
  info?: { imageUrl?: unknown } | null;
  url?: unknown;
  dexId?: unknown;
}

function parseProviderNumber(value: unknown): number | null {
  if (typeof value !== 'number' && typeof value !== 'string') return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function parseLiquidity(value: unknown): number | null {
  const parsed = parseProviderNumber(value);
  return parsed !== null && parsed >= 0 ? parsed : null;
}

function parsePositivePrice(value: unknown): number | null {
  const parsed = parseProviderNumber(value);
  return parsed !== null && parsed > 0 ? parsed : null;
}

/**
 * Select one pair per requested base token. A reported zero-liquidity pool
 * must never be treated as a source of an executable market price.
 * Unknown liquidity stays distinct from a measured zero.
 */
export function selectBestDexPairs(
  chain: 'base' | 'solana' | 'robinhood',
  addresses: string[],
  pairs: unknown[]
): Map<string, DexPairCandidate> {
  const isEvm = chain !== 'solana';
  const requested = new Set(addresses.map((address) => isEvm ? address.toLowerCase() : address.trim()));
  const selected = new Map<string, DexPairCandidate>();
  const scores = new Map<string, number>();
  const liquidities = new Map<string, number>();

  for (const candidate of pairs) {
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) continue;
    const pair = candidate as DexPairCandidate;
    if (pair.chainId !== chain || typeof pair.baseToken?.address !== 'string') continue;

    const key = isEvm ? pair.baseToken.address.toLowerCase() : pair.baseToken.address;
    if (!requested.has(key)) continue;

    const liquidity = parseLiquidity(pair.liquidity?.usd);
    const price = parsePositivePrice(pair.priceUsd);
    // Positive measured liquidity is strongest, then unknown liquidity.
    // Zero-liquidity pairs are retained only as a last-resort metadata source.
    const score = liquidity !== null && liquidity > 0
      ? (price !== null ? 5 : 3)
      : liquidity === null
        ? (price !== null ? 4 : 2)
        : (price !== null ? 1 : 0);

    const previousScore = scores.get(key) ?? -1;
    const previousLiquidity = liquidities.get(key) ?? -1;
    const comparableLiquidity = liquidity ?? -1;
    if (
      !selected.has(key) ||
      score > previousScore ||
      (score === previousScore && comparableLiquidity > previousLiquidity)
    ) {
      selected.set(key, pair);
      scores.set(key, score);
      liquidities.set(key, comparableLiquidity);
    }
  }

  return selected;
}

/** Only a valid positive price backed by non-zero or unknown liquidity is usable. */
export function getUsableDexPairPrice(pair: DexPairCandidate): number | null {
  const liquidity = parseLiquidity(pair.liquidity?.usd);
  if (liquidity === 0) return null;
  return parsePositivePrice(pair.priceUsd);
}
