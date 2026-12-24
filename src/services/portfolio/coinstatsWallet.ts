import type { ActiveChainId, ChainTransactionsResult } from '../../types/chain';
import type { TrackedWallet } from '../../types/wallet';

async function postJson(path: string, body: Record<string, unknown>) {
  const response = await fetch(path, {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(body),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.error || `Erreur CoinStats HTTP ${response.status}.`);
  return payload;
}

const wait = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function fetchCoinStatsTransactions(wallet: TrackedWallet): Promise<ChainTransactionsResult> {
  const context = { chain: wallet.chain, address: wallet.address };
  try {
    const sync = await postJson('/api/coinstats/wallet/transactions/sync', context);
    if (sync?.status === 'error') throw new Error(sync.message || 'CoinStats n’a pas pu synchroniser ce portefeuille.');

    let synced = sync?.status === 'synced';
    // CoinStats sync runs asynchronously. Poll status with a bounded budget; never
    // request transaction pages until the indexer confirms the history is ready.
    for (let attempt = 0; !synced && attempt < 12; attempt += 1) {
      await wait(4_000);
      const status = await postJson('/api/coinstats/wallet/sync-status', context);
      if (status?.status === 'error') throw new Error(status.message || 'La synchronisation CoinStats a échoué.');
      synced = status?.status === 'synced';
    }
    if (!synced) {
      throw new Error('CoinStats synchronise encore l’historique. Réessaie dans une minute : la synchronisation continue côté CoinStats.');
    }

    const payload = await postJson('/api/coinstats/wallet/transactions', { ...context, page: 1, limit: 50 });
    const rows = Array.isArray(payload?.result) ? payload.result : [];
    const transactions = rows.flatMap((row: any, index: number) => {
      if (!row || typeof row !== 'object') return [];
      const count = Number(row.coinData?.count);
      const type = typeof row.type === 'string' ? row.type : 'Transaction';
      const direction: 'in' | 'out' | 'self' =
        /received|receive|deposit|buy/i.test(type) ? 'in' :
        /sent|send|withdraw|sell/i.test(type) ? 'out' : 'self';
      const hash = typeof row.hash?.id === 'string' ? row.hash.id : `${wallet.address}-${row.date || index}`;
      const timestampValue = typeof row.date === 'string' ? Date.parse(row.date) : NaN;
      const to = typeof row.transactionTo === 'string' ? row.transactionTo : '';
      const from = typeof row.transactionFrom === 'string' ? row.transactionFrom : '';
      return [{
        hash,
        timestamp: Number.isFinite(timestampValue) ? timestampValue : null,
        from,
        to,
        value: Number.isFinite(count) ? Math.abs(count) : null,
        asset: typeof row.coinData?.symbol === 'string' ? row.coinData.symbol : 'TOKEN',
        category: [type, row.protocolName].filter(Boolean).join(' · '),
        direction,
        explorerUrl: typeof row.hash?.explorerUrl === 'string' ? row.hash.explorerUrl : '',
      }];
    });
    return {
      chain: wallet.chain,
      address: wallet.address,
      source: 'coinstats',
      apiKeyMissing: false,
      apiKeyName: null,
      transactions,
    };
  } catch (error: any) {
    return {
      chain: wallet.chain as ActiveChainId,
      address: wallet.address,
      source: 'unavailable',
      apiKeyMissing: false,
      apiKeyName: null,
      error: error?.message || 'Impossible de charger les transactions CoinStats.',
      transactions: [],
    };
  }
}
