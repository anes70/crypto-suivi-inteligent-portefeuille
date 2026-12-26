import type { ActiveChainId } from '../../types/chain';

/** Tokens que l'utilisateur a lui-même masqués (airdrops / arnaques). Réversible. */
const STORAGE_KEY = 'meridian.ignored_tokens.v1';

export function ignoredTokenKey(chain: ActiveChainId, address: string): string {
  // Les adresses Solana sont sensibles à la casse, pas les adresses EVM.
  return `${chain}:${chain === 'solana' ? address : address.toLowerCase()}`;
}

export function loadIgnoredTokens(): Set<string> {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEY) || '[]');
    return new Set(Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : []);
  } catch {
    return new Set();
  }
}

function save(keys: Set<string>): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify([...keys]));
  } catch {
    // Stockage indisponible : le masquage ne sera pas conservé.
  }
}

export function ignoreToken(chain: ActiveChainId, address: string): void {
  save(loadIgnoredTokens().add(ignoredTokenKey(chain, address)));
}

export function restoreIgnoredTokens(): void {
  save(new Set());
}

export function removeIgnoredTokens<T extends { chain: ActiveChainId; address: string; isNative?: boolean }>(
  tokens: T[],
  ignored: Set<string>
): T[] {
  return tokens.filter((t) => t.isNative || !ignored.has(ignoredTokenKey(t.chain, t.address)));
}
