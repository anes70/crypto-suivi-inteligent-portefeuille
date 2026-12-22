import type { ActiveChainId } from '../../types/chain';

/**
 * True only when a transfer is addressed to the tracked wallet and originates
 * from a different, explicitly identified wallet. Unknown senders are not
 * treated as acquisitions.
 */
export function isExternalInboundTransfer(
  chain: ActiveChainId,
  walletAddress: unknown,
  fromAddress: unknown,
  toAddress: unknown
): boolean {
  if (
    typeof walletAddress !== 'string' ||
    !walletAddress.trim() ||
    typeof fromAddress !== 'string' ||
    !fromAddress.trim() ||
    typeof toAddress !== 'string' ||
    !toAddress.trim()
  ) {
    return false;
  }

  const normalize = (address: string) =>
    chain === 'solana' ? address.trim() : address.trim().toLowerCase();

  const wallet = normalize(walletAddress);
  const from = normalize(fromAddress);
  const to = normalize(toAddress);

  return to === wallet && from !== wallet;
}
