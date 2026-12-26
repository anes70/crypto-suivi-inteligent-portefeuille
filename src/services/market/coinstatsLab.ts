export type CoinStatsLabAction =
  | 'coins' | 'coin' | 'coin-chart' | 'coin-average-price' | 'coin-exchange-price'
  | 'ticker-exchanges' | 'ticker-markets' | 'fiats' | 'blockchains' | 'market-cap'
  | 'fear-greed' | 'fear-greed-chart' | 'btc-dominance' | 'rainbow-chart' | 'status'
  | 'wallet-balance' | 'wallet-balances-many' | 'wallet-balance-historical' | 'wallet-chart' | 'wallet-transactions' | 'wallet-transactions-types'
  | 'wallet-pl-history' | 'wallet-defi' | 'wallet-sync-status' | 'wallet-nft-summary' | 'wallet-nft-collections' | 'wallet-nfts'
  | 'token-risk' | 'exchange-support' | 'exchange-balance' | 'portfolio-list' | 'portfolio-value' | 'portfolio-coins' | 'portfolio-chart'
  | 'portfolio-transactions' | 'portfolio-transaction-types' | 'portfolio-defi' | 'portfolio-snapshot'
  | 'perpetual-positions' | 'perpetual-trades' | 'prediction-markets' | 'prediction-events'
  | 'prediction-analytics' | 'prediction-market-signals' | 'prediction-volume' | 'nft-trending' | 'nft-collection' | 'nft-collection-owners' | 'ohlcv-candles' | 'news';

export interface CoinStatsLabResponse {
  source: 'coinstats';
  action: CoinStatsLabAction;
  cached: boolean;
  fetchedAt: number;
  estimatedCost?: string;
  data: unknown;
}

export async function queryCoinStatsLab(
  action: CoinStatsLabAction,
  params: Record<string, string | number | boolean> = {}
): Promise<CoinStatsLabResponse> {
  const response = await fetch('/api/coinstats/lab/query', {
    method: 'POST',
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action, params }),
  });
  const payload = await response.json().catch(() => null);
  if (!response.ok) throw new Error(payload?.error || `CoinStats HTTP ${response.status}.`);
  if (!payload || payload.source !== 'coinstats' || payload.action !== action || !('data' in payload)) {
    throw new Error('Réponse CoinStats invalide.');
  }
  return payload as CoinStatsLabResponse;
}
