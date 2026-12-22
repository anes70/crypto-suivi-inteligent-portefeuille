import type { ActiveChainId } from '../../types/chain';

export type LedgerEventType =
  | 'buy'
  | 'sell'
  | 'transfer_out'
  | 'transfer_in'
  | 'airdrop'
  | 'fee'
  | 'unknown';

export interface LedgerEvent {
  /** Unique event ID, not merely a transaction hash (include log/instruction index when needed). */
  id: string;
  timestamp: number;
  /** Optional log/event index for deterministic ordering within one block/transaction. */
  sequence?: number;
  chain: ActiveChainId;
  walletAddress: string;
  tokenAddress: string;
  type: LedgerEventType;
  amount: number;
  /** Total USD paid for a buy or received for a sell (not a unit price). */
  valueUsd?: number;
  /** Required on both sides of an internal transfer. */
  transferId?: string;
  /** Destination on transfer_out; source on transfer_in. */
  counterpartyWalletAddress?: string;
}

export interface LedgerPosition {
  chain: ActiveChainId;
  walletAddress: string;
  tokenAddress: string;
  balance: number;
  costBasisUsd: number;
  averageCostUsd: number | null;
}

export interface TransactionLedgerResult {
  positions: LedgerPosition[];
  totalCostBasisUsd: number;
  realizedPnlUsd: number;
  complete: boolean;
  issues: string[];
}

interface MutablePosition {
  chain: ActiveChainId;
  walletAddress: string;
  tokenAddress: string;
  balance: number;
  costBasisUsd: number;
}

interface PendingTransfer {
  transferId: string;
  chain: ActiveChainId;
  tokenAddress: string;
  sourceWalletAddress: string;
  destinationWalletAddress: string;
  amount: number;
  costBasisUsd: number;
}

// Token quantities can legitimately be far below 1e-9 (high-decimal assets).
// Use a scale-relative tolerance only for floating-point comparison, never as
// a minimum balance threshold.
function quantityTolerance(...values: number[]): number {
  const scale = Math.max(...values.map((value) => Math.abs(value)), Number.MIN_VALUE);
  return Math.max(Number.MIN_VALUE, scale * 1e-10);
}

function subtractWithoutNegativeRemainder(balance: number, amount: number): number {
  const remainder = balance - amount;
  return remainder < 0 && Math.abs(remainder) <= quantityTolerance(balance, amount)
    ? 0
    : remainder;
}

function normalizeAddress(chain: ActiveChainId, address: string): string {
  const clean = address.trim();
  return chain === 'solana' ? clean : clean.toLowerCase();
}

function positionKey(chain: ActiveChainId, wallet: string, token: string): string {
  return `${chain}:${normalizeAddress(chain, wallet)}:${normalizeAddress(chain, token)}`;
}

function transferKey(
  chain: ActiveChainId,
  token: string,
  sourceWallet: string,
  destinationWallet: string,
  transferId: string
): string {
  // A transaction hash/log ID can repeat across networks or assets. Scope the
  // match to the exact chain, token, source and destination as well.
  return JSON.stringify([
    chain,
    normalizeAddress(chain, token),
    normalizeAddress(chain, sourceWallet),
    normalizeAddress(chain, destinationWallet),
    transferId,
  ]);
}

function isPositiveFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value > 0;
}

function isNonNegativeFinite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0;
}

function proportionalCost(costBasisUsd: number, amount: number, balance: number): number {
  if (balance <= 0 || amount <= 0 || costBasisUsd <= 0) return 0;
  return costBasisUsd * Math.min(1, amount / balance);
}

/**
 * Calculates wallet-scoped weighted-average-cost accounting from explicitly
 * classified events. It deliberately does not infer buys from inbound transfers.
 * Incomplete histories and unclassified events are surfaced instead of guessed.
 */
export function calculateTransactionLedger(events: LedgerEvent[]): TransactionLedgerResult {
  const positions = new Map<string, MutablePosition>();
  const pendingTransfers = new Map<string, PendingTransfer>();
  const seenIds = new Set<string>();
  const issues: string[] = [];
  let realizedPnlUsd = 0;

  const inputEvents: unknown[] = Array.isArray(events) ? events : [];
  if (!Array.isArray(events)) {
    issues.push('Liste d’événements invalide.');
  }

  // Validate every event before sorting: malformed timestamps or IDs must never
  // reach the comparator, where arithmetic or localeCompare could throw.
  const validEvents: LedgerEvent[] = [];
  for (const candidate of inputEvents) {
    if (!candidate || typeof candidate !== 'object' || Array.isArray(candidate)) {
      issues.push('Événement invalide ignoré.');
      continue;
    }

    const event = candidate as Partial<LedgerEvent>;
    if (
      typeof event.id !== 'string' ||
      !event.id.trim() ||
      typeof event.timestamp !== 'number' ||
      !Number.isFinite(event.timestamp) ||
      event.timestamp < 0 ||
      (event.sequence !== undefined &&
        (typeof event.sequence !== 'number' || !Number.isInteger(event.sequence) || event.sequence < 0)) ||
      !['base', 'solana', 'robinhood'].includes(event.chain as string) ||
      !['buy', 'sell', 'transfer_out', 'transfer_in', 'airdrop', 'fee', 'unknown'].includes(event.type as string) ||
      typeof event.walletAddress !== 'string' ||
      !event.walletAddress.trim() ||
      typeof event.tokenAddress !== 'string' ||
      !event.tokenAddress.trim() ||
      !isPositiveFinite(event.amount) ||
      (event.transferId !== undefined &&
        (typeof event.transferId !== 'string' || event.transferId.trim().length === 0)) ||
      (event.counterpartyWalletAddress !== undefined &&
        (typeof event.counterpartyWalletAddress !== 'string' || event.counterpartyWalletAddress.trim().length === 0))
    ) {
      issues.push('Événement invalide ignoré.');
      continue;
    }

    validEvents.push(event as LedgerEvent);
  }

  const timestampGroups = new Map<string, LedgerEvent[]>();
  for (const event of validEvents) {
    const key = `${event.timestamp}:${positionKey(event.chain, event.walletAddress, event.tokenAddress)}`;
    const group = timestampGroups.get(key) ?? [];
    group.push(event);
    timestampGroups.set(key, group);
  }
  for (const group of timestampGroups.values()) {
    const sequences = group
      .map((event) => event.sequence)
      .filter((sequence): sequence is number => typeof sequence === 'number' && Number.isInteger(sequence) && sequence >= 0);
    const hasMissingSequence = group.length > 1 && sequences.length !== group.length;
    const hasDuplicateSequence = new Set(sequences).size !== sequences.length;
    if (hasMissingSequence || hasDuplicateSequence) {
      issues.push('Ordre des événements ambigu à un même horodatage ; fournissez des index de séquence uniques.');
    }
  }

  const ordered = [...validEvents].sort((a, b) => {
    const byTimestamp = a.timestamp - b.timestamp;
    if (byTimestamp !== 0) return byTimestamp;
    const bySequence = (a.sequence ?? 0) - (b.sequence ?? 0);
    if (bySequence !== 0) return bySequence;
    // At an identical timestamp, debit the source wallet before crediting the destination.
    const priority = (type: LedgerEventType) => type === 'transfer_out' ? 0 : type === 'transfer_in' ? 1 : 2;
    return priority(a.type) - priority(b.type) || a.id.localeCompare(b.id);
  });

  const getPosition = (event: LedgerEvent): MutablePosition => {
    const key = positionKey(event.chain, event.walletAddress, event.tokenAddress);
    let position = positions.get(key);
    if (!position) {
      position = {
        chain: event.chain,
        walletAddress: event.walletAddress,
        tokenAddress: event.tokenAddress,
        balance: 0,
        costBasisUsd: 0,
      };
      positions.set(key, position);
    }
    return position;
  };

  for (const event of ordered) {
    if (
      !event ||
      typeof event.id !== 'string' ||
      !event.id.trim() ||
      !Number.isFinite(event.timestamp) ||
      event.timestamp < 0 ||
      (event.sequence !== undefined && (!Number.isInteger(event.sequence) || event.sequence < 0)) ||
      !['base', 'solana', 'robinhood'].includes(event.chain) ||
      !['buy', 'sell', 'transfer_out', 'transfer_in', 'airdrop', 'fee', 'unknown'].includes(event.type) ||
      typeof event.walletAddress !== 'string' ||
      !event.walletAddress.trim() ||
      typeof event.tokenAddress !== 'string' ||
      !event.tokenAddress.trim() ||
      !isPositiveFinite(event.amount)
    ) {
      issues.push('Événement invalide ignoré.');
      continue;
    }

    if (seenIds.has(event.id)) {
      issues.push(`Événement dupliqué ignoré : ${event.id}.`);
      continue;
    }
    seenIds.add(event.id);

    if (event.type === 'unknown') {
      issues.push(`Événement non classifié : ${event.id}.`);
      continue;
    }

    const position = getPosition(event);

    if (event.type === 'buy') {
      if (!isPositiveFinite(event.valueUsd)) {
        issues.push(`Achat sans montant USD valide : ${event.id}.`);
        continue;
      }
      const nextBalance = position.balance + event.amount;
      const nextCostBasis = position.costBasisUsd + event.valueUsd;
      if (!Number.isFinite(nextBalance) || !Number.isFinite(nextCostBasis)) {
        issues.push(`Dépassement numérique sur l’achat : ${event.id}.`);
        continue;
      }
      position.balance = nextBalance;
      position.costBasisUsd = nextCostBasis;
      continue;
    }

    if (event.type === 'airdrop') {
      // The ledger cannot infer the acquisition/tax basis of an airdrop from
      // the token quantity alone. Keep the units visible, but mark the result
      // incomplete so downstream UI cannot present the zero-cost assumption
      // as a verified PnL figure.
      issues.push(`Airdrop sans coût d’acquisition vérifié : ${event.id}. Vérifiez sa valeur de référence avant d’utiliser le PnL.`);
      const nextBalance = position.balance + event.amount;
      if (!Number.isFinite(nextBalance)) {
        issues.push(`Dépassement numérique sur le dépôt : ${event.id}.`);
        continue;
      }
      position.balance = nextBalance;
      continue;
    }

    if (event.type === 'transfer_out') {
      const matchKey =
        event.transferId?.trim() && event.counterpartyWalletAddress?.trim()
          ? transferKey(event.chain, event.tokenAddress, event.walletAddress, event.counterpartyWalletAddress!, event.transferId!)
          : null;
      if (
        !matchKey ||
        pendingTransfers.has(matchKey)
      ) {
        issues.push(`Transfert sortant sans identifiant unique : ${event.id}.`);
        continue;
      }
      if (event.amount - position.balance > quantityTolerance(event.amount, position.balance)) {
        issues.push(`Solde insuffisant pour le transfert : ${event.id}.`);
        continue;
      }
      const movedCost = proportionalCost(position.costBasisUsd, event.amount, position.balance);
      const nextBalance = subtractWithoutNegativeRemainder(position.balance, event.amount);
      const nextCostBasis = Math.max(0, position.costBasisUsd - movedCost);
      if (!Number.isFinite(movedCost) || !Number.isFinite(nextBalance) || !Number.isFinite(nextCostBasis)) {
        issues.push(`Dépassement numérique sur le transfert : ${event.id}.`);
        continue;
      }
      position.balance = nextBalance;
      position.costBasisUsd = nextCostBasis;
      pendingTransfers.set(matchKey, {
        transferId: event.transferId!,
        chain: event.chain,
        tokenAddress: normalizeAddress(event.chain, event.tokenAddress),
        sourceWalletAddress: normalizeAddress(event.chain, event.walletAddress),
        destinationWalletAddress: normalizeAddress(event.chain, event.counterpartyWalletAddress!),
        amount: event.amount,
        costBasisUsd: movedCost,
      });
      continue;
    }

    if (event.type === 'transfer_in') {
      const matchKey =
        event.transferId?.trim() && event.counterpartyWalletAddress?.trim()
          ? transferKey(event.chain, event.tokenAddress, event.counterpartyWalletAddress, event.walletAddress, event.transferId)
          : null;
      const transfer = matchKey ? pendingTransfers.get(matchKey) : undefined;
      if (!transfer) {
        const conflictingTransfer = event.transferId
          ? Array.from(pendingTransfers.values()).find((pending) => pending.transferId === event.transferId)
          : undefined;
        if (conflictingTransfer) {
          issues.push(`Réseau, token ou portefeuille incohérent sur le transfert : ${event.id}.`);
        } else {
          issues.push(`Transfert entrant non rapproché : ${event.id}.`);
        }
        continue;
      }
      if (
        !event.counterpartyWalletAddress ||
        transfer.chain !== event.chain ||
        transfer.tokenAddress !== normalizeAddress(event.chain, event.tokenAddress) ||
        transfer.destinationWalletAddress !== normalizeAddress(event.chain, event.walletAddress) ||
        transfer.sourceWalletAddress !== normalizeAddress(event.chain, event.counterpartyWalletAddress)
      ) {
        issues.push(`Réseau, token ou portefeuille incohérent sur le transfert : ${event.id}.`);
        continue;
      }
      const tolerance = quantityTolerance(transfer.amount, event.amount) * 10;
      if (Math.abs(transfer.amount - event.amount) > tolerance) {
        issues.push(`Quantité incohérente sur le transfert : ${event.id}.`);
        continue;
      }
      const nextBalance = position.balance + event.amount;
      const nextCostBasis = position.costBasisUsd + transfer.costBasisUsd;
      if (!Number.isFinite(nextBalance) || !Number.isFinite(nextCostBasis)) {
        issues.push(`Dépassement numérique sur le transfert entrant : ${event.id}.`);
        continue;
      }
      position.balance = nextBalance;
      position.costBasisUsd = nextCostBasis;
      pendingTransfers.delete(matchKey!);
      continue;
    }

    if (event.type === 'sell' || event.type === 'fee') {
      if (event.amount - position.balance > quantityTolerance(event.amount, position.balance)) {
        issues.push(`Solde insuffisant pour ${event.type === 'sell' ? 'la vente' : 'les frais'} : ${event.id}.`);
        continue;
      }
      if (event.type === 'sell' && !isNonNegativeFinite(event.valueUsd)) {
        issues.push(`Vente sans produit USD valide : ${event.id}.`);
        continue;
      }

      const removedCost = proportionalCost(position.costBasisUsd, event.amount, position.balance);
      const nextBalance = subtractWithoutNegativeRemainder(position.balance, event.amount);
      const nextCostBasis = Math.max(0, position.costBasisUsd - removedCost);
      const pnlDelta = event.type === 'sell' ? event.valueUsd! - removedCost : -removedCost;
      const nextRealizedPnl = realizedPnlUsd + pnlDelta;
      if (
        !Number.isFinite(removedCost) ||
        !Number.isFinite(nextBalance) ||
        !Number.isFinite(nextCostBasis) ||
        !Number.isFinite(pnlDelta) ||
        !Number.isFinite(nextRealizedPnl)
      ) {
        issues.push(`Dépassement numérique sur ${event.type === 'sell' ? 'la vente' : 'les frais'} : ${event.id}.`);
        continue;
      }
      position.balance = nextBalance;
      position.costBasisUsd = nextCostBasis;
      realizedPnlUsd = nextRealizedPnl;
    }
  }

  for (const transfer of pendingTransfers.values()) {
    issues.push(
      `Transfert non rapproché : ${transfer.chain}/${transfer.tokenAddress} ${transfer.sourceWalletAddress} → ${transfer.destinationWalletAddress}.`
    );
  }

  const resultPositions = Array.from(positions.values())
    .filter((position) => position.balance > 0 || position.costBasisUsd > 0)
    .map((position) => ({
      ...position,
      averageCostUsd: position.balance > 0 && Number.isFinite(position.costBasisUsd / position.balance)
        ? position.costBasisUsd / position.balance
        : null,
    }));

  let totalCostBasisUsd = 0;
  for (const position of resultPositions) {
    const nextTotal = totalCostBasisUsd + position.costBasisUsd;
    if (!Number.isFinite(nextTotal)) {
      issues.push('Dépassement numérique lors du total du coût de revient.');
      break;
    }
    totalCostBasisUsd = nextTotal;
  }

  return {
    positions: resultPositions,
    totalCostBasisUsd,
    realizedPnlUsd,
    complete: issues.length === 0,
    issues,
  };
}
