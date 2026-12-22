/**
 * Convert an unsigned base-unit integer to a JavaScript number without
 * truncating fractional digits. rawBalance remains the exact source of truth;
 * the returned number is an approximation for UI and USD calculations.
 */
export function formatUnits(raw: bigint, decimals: number): number {
  if (raw < 0n) throw new RangeError('Le solde brut ne peut pas être négatif.');
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 255) {
    throw new RangeError('Nombre de décimales invalide.');
  }
  if (raw === 0n) return 0;

  const divisor = 10n ** BigInt(decimals);
  const whole = raw / divisor;
  const fraction = raw % divisor;
  const decimalText = decimals === 0
    ? whole.toString()
    : `${whole.toString()}.${fraction.toString().padStart(decimals, '0')}`;
  const value = Number(decimalText);

  if (!Number.isFinite(value)) {
    throw new RangeError('Le solde dépasse la précision numérique prise en charge.');
  }
  return value;
}


/**
 * Safely parse an explorer/RPC raw token amount. Missing or malformed decimal
 * metadata must remain unknown; callers must never silently assume 18 decimals.
 */
export function parseRawTokenAmount(rawValue: unknown, rawDecimals: unknown): number | null {
  const raw = typeof rawValue === 'string'
    ? rawValue
    : typeof rawValue === 'number' && Number.isSafeInteger(rawValue) && rawValue >= 0
      ? String(rawValue)
      : '';

  const decimalsText = typeof rawDecimals === 'number'
    ? String(rawDecimals)
    : typeof rawDecimals === 'string'
      ? rawDecimals
      : '';
  if (!/^[0-9]+$/.test(raw) || !/^[0-9]+$/.test(decimalsText)) return null;

  const decimals = Number(decimalsText);
  if (!Number.isInteger(decimals) || decimals < 0 || decimals > 255) return null;

  try {
    return formatUnits(BigInt(raw), decimals);
  } catch {
    return null;
  }
}
