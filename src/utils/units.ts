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
