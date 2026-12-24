import type { AppPreferences } from '../types/config';
import type { PortfolioSnapshot } from '../types/portfolio';
import type { TrackedWallet } from '../types/wallet';
import { isValidEvmAddress, isValidSolanaAddress } from './validators';

const WALLETS_STORAGE_KEY = 'meridian.tracked_wallets.v1';
const PREFS_STORAGE_KEY = 'meridian.preferences.v1';
const SNAPSHOT_FALLBACK_KEY = 'meridian.snapshots.v1';

const DB_NAME = 'meridian_portfolio_db';
const DB_VERSION = 1;
const SNAPSHOT_STORE = 'snapshots';
export const SNAPSHOT_INTERVAL_MS = 15 * 60_000;
export const MAX_SNAPSHOTS_PER_WALLET = 3_000;

const DEFAULT_PREFERENCES: AppPreferences = {
  theme: 'dark',
  dustThresholdUsd: 0.01,
  customBaseTokens: [],
};

export function isValidTrackedWallet(value: unknown): value is TrackedWallet {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const wallet = value as Partial<TrackedWallet>;
  const validChain = wallet.chain === 'base' || wallet.chain === 'robinhood' || wallet.chain === 'solana';
  const validAddress =
    wallet.chain === 'solana'
      ? typeof wallet.address === 'string' && isValidSolanaAddress(wallet.address)
      : (wallet.chain === 'base' || wallet.chain === 'robinhood') &&
        typeof wallet.address === 'string' &&
        isValidEvmAddress(wallet.address);

  return (
    typeof wallet.id === 'string' &&
    wallet.id.trim().length > 0 &&
    validChain &&
    validAddress &&
    typeof wallet.label === 'string' &&
    typeof wallet.mode === 'string' &&
    (wallet.mode === 'watch' || wallet.mode === 'browser-wallet') &&
    typeof wallet.addedAt === 'number' &&
    Number.isFinite(wallet.addedAt) &&
    wallet.addedAt >= 0 &&
    typeof wallet.enabled === 'boolean' &&
    (wallet.providerName === undefined || typeof wallet.providerName === 'string')
  );
}

/** Validate and deduplicate browser-persisted wallet records before they reach the app. */
export function sanitizeTrackedWallets(value: unknown): TrackedWallet[] {
  if (!Array.isArray(value)) return [];
  const result: TrackedWallet[] = [];
  const seenIds = new Set<string>();
  const seenAddresses = new Set<string>();

  for (const candidate of value) {
    if (!isValidTrackedWallet(candidate)) continue;
    const wallet = candidate;
    const normalizedAddress = wallet.chain === 'solana'
      ? wallet.address.trim()
      : wallet.address.trim().toLowerCase();
    const addressKey = `${wallet.chain}:${normalizedAddress}`;
    if (seenIds.has(wallet.id) || seenAddresses.has(addressKey)) continue;
    seenIds.add(wallet.id);
    seenAddresses.add(addressKey);
    result.push({ ...wallet, address: wallet.address.trim() });
  }
  return result;
}

export function loadTrackedWallets(): TrackedWallet[] {
  try {
    const raw = localStorage.getItem(WALLETS_STORAGE_KEY);
    if (!raw) return [];
    return sanitizeTrackedWallets(JSON.parse(raw));
  } catch {
    return [];
  }
}

export function saveTrackedWallets(wallets: TrackedWallet[]): void {
  try {
    localStorage.setItem(WALLETS_STORAGE_KEY, JSON.stringify(sanitizeTrackedWallets(wallets)));
  } catch {
    // ignore storage quota errors
  }
}

export function loadPreferences(): AppPreferences {
  try {
    const raw = localStorage.getItem(PREFS_STORAGE_KEY);
    if (!raw) return DEFAULT_PREFERENCES;
    const parsed = JSON.parse(raw);
    return {
      theme: parsed?.theme === 'light' ? 'light' : 'dark',
      dustThresholdUsd:
        typeof parsed?.dustThresholdUsd === 'number' && parsed.dustThresholdUsd >= 0.01
          ? parsed.dustThresholdUsd
          : 0.01,
      customBaseTokens: Array.isArray(parsed?.customBaseTokens)
        ? parsed.customBaseTokens.filter((x: unknown) => typeof x === 'string')
        : [],
    };
  } catch {
    return DEFAULT_PREFERENCES;
  }
}

export function savePreferences(prefs: AppPreferences): void {
  try {
    localStorage.setItem(PREFS_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // ignore
  }
}

export function isValidPortfolioSnapshot(value: unknown): value is PortfolioSnapshot {
  if (!value || typeof value !== 'object') return false;
  const snapshot = value as Partial<PortfolioSnapshot>;
  const hasValidNumber = (candidate: unknown): candidate is number =>
    typeof candidate === 'number' && Number.isFinite(candidate) && candidate >= 0;

  return (
    hasValidNumber(snapshot.timestamp) &&
    hasValidNumber(snapshot.totalValueUsd) &&
    hasValidNumber(snapshot.baseValueUsd) &&
    hasValidNumber(snapshot.solanaValueUsd) &&
    (snapshot.robinhoodValueUsd === undefined || hasValidNumber(snapshot.robinhoodValueUsd)) &&
    (snapshot.isPartial === undefined || typeof snapshot.isPartial === 'boolean') &&
    (snapshot.unpricedTokenCount === undefined || (Number.isInteger(snapshot.unpricedTokenCount) && snapshot.unpricedTokenCount >= 0)) &&
    typeof snapshot.walletSignature === 'string' &&
    snapshot.walletSignature.trim().length > 0
  );
}

/**
 * Keeps one point per wallet/minute, prefers the newest point in that minute,
 * and bounds retained history independently for each wallet configuration.
 */
export function upsertPortfolioSnapshots(
  existing: unknown,
  snapshot: PortfolioSnapshot
): PortfolioSnapshot[] {
  if (!isValidPortfolioSnapshot(snapshot)) return [];
  let items = Array.isArray(existing) ? existing.filter(isValidPortfolioSnapshot) : [];
  const minute = Math.floor(snapshot.timestamp / SNAPSHOT_INTERVAL_MS);
  const sameMinute = items.filter(
    (item) =>
      item.walletSignature === snapshot.walletSignature &&
      Math.floor(item.timestamp / SNAPSHOT_INTERVAL_MS) === minute
  );

  if (sameMinute.length > 0) {
    const latest = sameMinute.reduce((current, item) =>
      item.timestamp > current.timestamp ? item : current
    );
    const replacement = snapshot.timestamp >= latest.timestamp
      ? { ...snapshot, id: latest.id }
      : latest;
    items = items.filter((item) => !sameMinute.includes(item));
    items.push(replacement);
  } else {
    items.push(snapshot);
  }

  const matching = items
    .filter((item) => item.walletSignature === snapshot.walletSignature)
    .sort((a, b) => a.timestamp - b.timestamp);
  const retainedIds = new Set(
    matching.slice(-MAX_SNAPSHOTS_PER_WALLET).map((item) => item.id)
  );
  const retainedObjects = new Set(
    matching.slice(-MAX_SNAPSHOTS_PER_WALLET).filter((item) => item.id === undefined)
  );

  return items
    .filter(
      (item) =>
        item.walletSignature !== snapshot.walletSignature ||
        (item.id !== undefined ? retainedIds.has(item.id) : retainedObjects.has(item))
    )
    .sort((a, b) => a.timestamp - b.timestamp);
}

function readFallbackSnapshots(): PortfolioSnapshot[] {
  try {
    const existing = JSON.parse(localStorage.getItem(SNAPSHOT_FALLBACK_KEY) || '[]');
    return Array.isArray(existing) ? existing.filter(isValidPortfolioSnapshot) : [];
  } catch {
    return [];
  }
}

function openSnapshotDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(SNAPSHOT_STORE)) {
        const store = db.createObjectStore(SNAPSHOT_STORE, {
          keyPath: 'id',
          autoIncrement: true,
        });
        store.createIndex('timestamp', 'timestamp', { unique: false });
        store.createIndex('walletSignature', 'walletSignature', { unique: false });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

export async function savePortfolioSnapshot(snapshot: PortfolioSnapshot): Promise<void> {
  if (!isValidPortfolioSnapshot(snapshot)) return;

  try {
    const db = await openSnapshotDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(SNAPSHOT_STORE, 'readwrite');
        const store = tx.objectStore(SNAPSHOT_STORE);
        const index = store.index('walletSignature');
        const request = index.getAll(IDBKeyRange.only(snapshot.walletSignature));

        request.onsuccess = () => {
          const existing = (Array.isArray(request.result) ? request.result : [])
            .filter(isValidPortfolioSnapshot)
            .sort((a, b) => a.timestamp - b.timestamp);
          const minute = Math.floor(snapshot.timestamp / SNAPSHOT_INTERVAL_MS);
          const sameMinute = existing.filter(
            (item) => Math.floor(item.timestamp / SNAPSHOT_INTERVAL_MS) === minute
          );
          const duplicate = sameMinute.reduce<PortfolioSnapshot | undefined>(
            (latest, item) => (!latest || item.timestamp > latest.timestamp ? item : latest),
            undefined
          );

          if (duplicate && snapshot.timestamp < duplicate.timestamp) {
            for (const obsoleteDuplicate of sameMinute) {
              if (obsoleteDuplicate.id !== undefined && obsoleteDuplicate.id !== duplicate.id) {
                store.delete(obsoleteDuplicate.id);
              }
            }
            return;
          }

          const writeRequest = duplicate?.id !== undefined
            ? store.put({ ...snapshot, id: duplicate.id })
            : store.add(snapshot);

          writeRequest.onsuccess = () => {
            const savedId = duplicate?.id ?? Number(writeRequest.result);
            for (const obsoleteDuplicate of sameMinute) {
              if (obsoleteDuplicate.id !== undefined && obsoleteDuplicate.id !== duplicate?.id) {
                store.delete(obsoleteDuplicate.id);
              }
            }

            const next = existing.filter((item) => !sameMinute.includes(item));
            next.push({ ...snapshot, id: savedId });
            next.sort((a, b) => a.timestamp - b.timestamp);

            for (const obsolete of next.slice(0, Math.max(0, next.length - MAX_SNAPSHOTS_PER_WALLET))) {
              if (obsolete.id !== undefined) store.delete(obsolete.id);
            }
          };
        };

        request.onerror = () => reject(request.error);
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
        tx.onabort = () => reject(tx.error || new Error('Snapshot transaction aborted'));
      });
    } finally {
      db.close();
    }
  } catch {
    // IndexedDB can be blocked or full; retain a bounded localStorage fallback.
    try {
      const next = upsertPortfolioSnapshots(readFallbackSnapshots(), snapshot);
      localStorage.setItem(SNAPSHOT_FALLBACK_KEY, JSON.stringify(next));
    } catch {
      // ignore storage quota errors
    }
  }
}

export async function loadPortfolioSnapshots(walletSignature: string): Promise<PortfolioSnapshot[]> {
  let items: PortfolioSnapshot[] = [];

  try {
    const db = await openSnapshotDb();
    try {
      items = await new Promise<PortfolioSnapshot[]>((resolve, reject) => {
        const tx = db.transaction(SNAPSHOT_STORE, 'readonly');
        const store = tx.objectStore(SNAPSHOT_STORE);
        const index = store.index('walletSignature');
        const req = index.getAll(IDBKeyRange.only(walletSignature));
        req.onsuccess = () =>
          resolve(Array.isArray(req.result) ? req.result.filter(isValidPortfolioSnapshot) : []);
        req.onerror = () => reject(req.error);
      });
    } finally {
      db.close();
    }
  } catch {
    // Continue with the localStorage fallback below.
  }

  const normalized: PortfolioSnapshot[] = [];
  for (const snapshot of items) {
    normalized.splice(0, normalized.length, ...upsertPortfolioSnapshots(normalized, snapshot));
  }
  items = normalized;

  const fallback = readFallbackSnapshots().filter(
    (snapshot) => snapshot.walletSignature === walletSignature
  );
  for (const snapshot of fallback) {
    items = upsertPortfolioSnapshots(items, snapshot);
  }

  return items
    .filter((snapshot) => snapshot.walletSignature === walletSignature)
    .sort((a, b) => a.timestamp - b.timestamp);
}

export async function clearPortfolioSnapshots(): Promise<void> {
  try {
    const db = await openSnapshotDb();
    try {
      await new Promise<void>((resolve, reject) => {
        const tx = db.transaction(SNAPSHOT_STORE, 'readwrite');
        tx.objectStore(SNAPSHOT_STORE).clear();
        tx.oncomplete = () => resolve();
        tx.onerror = () => reject(tx.error);
      });
    } finally {
      db.close();
    }
  } catch {
    // ignore
  }
  try {
    localStorage.removeItem(SNAPSHOT_FALLBACK_KEY);
  } catch {
    // ignore
  }
}
