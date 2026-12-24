import type { ActiveChainId, ChainFetchResult, RawChainToken } from '../../types/chain';
import { formatUnits } from '../../utils/units';
import { isEvmChain, isValidEvmAddress, isValidSolanaAddress } from '../../utils/validators';

function unavailable(chain: ActiveChainId, address: string, error: string): ChainFetchResult {
  return { chain, address, source: 'unavailable', apiKeyMissing: false, apiKeyName: null, error, tokens: [] };
}

/** Rebuild balances from exact raw integer units; never trust the API floating-point balance. */
export function sanitizeChainFetchResult(
  expectedChain: ActiveChainId,
  expectedAddress: string,
  value: unknown
): ChainFetchResult {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return unavailable(expectedChain, expectedAddress, 'Réponse RPC malformée.');
  }

  const data = value as Record<string, unknown>;
  const normalizeAddress = (address: string) => expectedChain === 'solana' ? address : address.toLowerCase();

  if (
    data.chain !== expectedChain ||
    typeof data.address !== 'string' ||
    normalizeAddress(data.address) !== normalizeAddress(expectedAddress)
  ) {
    return unavailable(expectedChain, expectedAddress, 'La réponse RPC ne correspond pas au portefeuille demandé.');
  }

  const allowedSources = ['alchemy', 'helius', 'coinstats', 'public-rpc', 'unavailable'];
  if (!allowedSources.includes(String(data.source)) || !Array.isArray(data.tokens)) {
    return unavailable(expectedChain, expectedAddress, 'Réponse RPC incomplète ou source inconnue.');
  }

  // Keep stable keys rather than array indexes: invalidating one token must never
  // shift the position of another token and corrupt later duplicate handling.
  const tokenByKey = new Map<string, RawChainToken>();
  const tokenOrder: string[] = [];
  const invalidTokenKeys = new Set<string>();
  let rejectedCount = 0;

  for (const candidate of data.tokens) {
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
      rejectedCount += 1;
      continue;
    }

    const token = candidate as Record<string, unknown>;
    const address = typeof token.address === 'string' ? token.address.trim() : '';
    const validAddress = isEvmChain(expectedChain) ? isValidEvmAddress(address) : isValidSolanaAddress(address);
    const decimals = token.decimals;
    const rawBalance = token.rawBalance;

    if (
      !validAddress ||
      !Number.isInteger(decimals) ||
      (decimals as number) < 0 ||
      (decimals as number) > (isEvmChain(expectedChain) ? 36 : 255) ||
      typeof rawBalance !== 'string' ||
      !/^\d+$/.test(rawBalance) ||
      typeof token.isNative !== 'boolean'
    ) {
      rejectedCount += 1;
      continue;
    }

    const tokenKey = `${normalizeAddress(address)}:${token.isNative ? 'native' : 'token'}`;
    if (invalidTokenKeys.has(tokenKey)) {
      rejectedCount += 1;
      continue;
    }

    const existing = tokenByKey.get(tokenKey);
    if (existing) {
      if (isEvmChain(expectedChain) || existing.decimals !== decimals) {
        tokenByKey.delete(tokenKey);
        invalidTokenKeys.add(tokenKey);
        rejectedCount += 2;
        continue;
      }

      try {
        const combinedRawBalance = (BigInt(existing.rawBalance) + BigInt(rawBalance as string)).toString();
        const combinedBalance = formatUnits(BigInt(combinedRawBalance), existing.decimals);
        if (!Number.isFinite(combinedBalance)) throw new RangeError('Solde agrégé invalide.');
        existing.rawBalance = combinedRawBalance;
        existing.balance = combinedBalance;
      } catch {
        tokenByKey.delete(tokenKey);
        invalidTokenKeys.add(tokenKey);
        rejectedCount += 2;
      }
      continue;
    }

    let balance: number;
    try {
      balance = formatUnits(BigInt(rawBalance), decimals as number);
    } catch {
      rejectedCount += 1;
      continue;
    }

    if (!Number.isFinite(balance) || balance < 0) {
      rejectedCount += 1;
      continue;
    }

    tokenByKey.set(tokenKey, {
      address,
      symbol: typeof token.symbol === 'string' && token.symbol.trim() ? token.symbol.slice(0, 40) : 'TOKEN',
      name: typeof token.name === 'string' && token.name.trim() ? token.name.slice(0, 100) : 'Unknown Token',
      decimals: decimals as number,
      balance,
      rawBalance,
      isNative: token.isNative,
      ...(typeof token.logoUrl === 'string' ? { logoUrl: token.logoUrl } : {}),
      ...(typeof token.priceUsd === 'number' && Number.isFinite(token.priceUsd) && token.priceUsd > 0 ? { priceUsd: token.priceUsd } : {}),
      ...(typeof token.priceChange24h === 'number' && Number.isFinite(token.priceChange24h) && token.priceChange24h > -100 ? { priceChange24h: token.priceChange24h } : {}),
    });
    tokenOrder.push(tokenKey);
  }

  const tokens = tokenOrder
    .filter((key) => tokenByKey.has(key))
    .map((key) => tokenByKey.get(key)!);

  const existingError = typeof data.error === 'string' && data.error.trim() ? data.error.trim() : '';
  const validationError = rejectedCount > 0
    ? `${rejectedCount} actif(s) ignoré(s) : solde brut ou métadonnées invalides ; doublons EVM ou soldes SPL agrégés.`
    : '';
  const combinedError = [existingError, validationError].filter(Boolean).join(' ');

  return {
    chain: expectedChain,
    address: expectedAddress,
    source: data.source as ChainFetchResult['source'],
    apiKeyMissing: data.apiKeyMissing === true,
    apiKeyName: typeof data.apiKeyName === 'string' ? data.apiKeyName : null,
    ...(combinedError ? { error: combinedError } : {}),
    tokens,
  };
}
