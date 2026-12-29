export interface SolanaTokenAmount {
  raw: bigint;
  decimals: number;
}

/** Normalize Solana jsonParsed amounts without rounding any balance. */
export function parseSolanaTokenAmount(value: unknown): SolanaTokenAmount | null {
  if (!value || typeof value !== 'object') return null;
  const record = value as Record<string, unknown>;
  const amount = record.amount;
  const decimalsRaw = record.decimals;
  const decimalsValue = typeof decimalsRaw === 'number' ? decimalsRaw
    : typeof decimalsRaw === 'string' && /^\d+$/.test(decimalsRaw) ? Number(decimalsRaw) : Number.NaN;
  if (!Number.isInteger(decimalsValue) || decimalsValue < 0 || decimalsValue > 255) return null;
  let raw: bigint;
  if (typeof amount === 'string' && /^\d+$/.test(amount)) raw = BigInt(amount);
  else if (typeof amount === 'number' && Number.isSafeInteger(amount) && amount >= 0) raw = BigInt(amount);
  else return null;
  return { raw, decimals: decimalsValue };
}

export function solanaTokenAmountProblem(value: unknown): string {
  if (!value || typeof value !== 'object') return 'amount et décimales absents';
  const record = value as Record<string, unknown>;
  const amount = record.amount;
  const decimalsRaw = record.decimals;
  const decimals = typeof decimalsRaw === 'number' ? decimalsRaw
    : typeof decimalsRaw === 'string' && /^\d+$/.test(decimalsRaw) ? Number(decimalsRaw) : Number.NaN;
  if (!(typeof amount === 'string' && /^\d+$/.test(amount)) && !(typeof amount === 'number' && Number.isSafeInteger(amount) && amount >= 0)) {
    return `amount invalide (${typeof amount})`;
  }
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 255) return 'décimales absentes ou hors limites';
  return 'format jsonParsed non reconnu';
}
