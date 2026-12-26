export type CoinStatsLabAction =
  | 'coins'
  | 'coin'
  | 'coin-chart'
  | 'coins-charts'
  | 'coin-average-price'
  | 'coin-exchange-price'
  | 'currencies'
  | 'ticker-exchanges'
  | 'ticker-markets'
  | 'fiats'
  | 'blockchains'
  | 'market-cap'
  | 'fear-greed'
  | 'fear-greed-chart'
  | 'btc-dominance'
  | 'rainbow-chart'
  | 'status'
  | 'wallet-balance'
  | 'wallet-balances-many'
  | 'wallet-balance-historical'
  | 'wallet-chart'
  | 'wallet-transactions'
  | 'wallet-transactions-types'
  | 'wallet-pl-history'
  | 'wallet-defi'
  | 'wallet-sync-status'
  | 'wallet-nft-summary'
  | 'wallet-nft-collections'
  | 'wallet-nfts'
  | 'wallet-nft-activity'
  | 'wallet-nft-holds'
  | 'wallet-chart-many'
  | 'wallet-pl'
  | 'wallet-ordinals'
  | 'wallet-runes'
  | 'token-risk'
  | 'exchange-support'
  | 'exchange-status'
  | 'exchange-transactions'
  | 'exchange-transaction-types'
  | 'exchange-pl'
  | 'exchange-pl-history'
  | 'exchange-chart'
  | 'portfolio-list'
  | 'portfolio-value'
  | 'portfolio-coins'
  | 'portfolio-chart'
  | 'portfolio-transactions'
  | 'portfolio-transaction-types'
  | 'portfolio-defi'
  | 'portfolio-status'
  | 'portfolio-snapshot'
  | 'perpetual-positions'
  | 'perpetual-trades'
  | 'prediction-markets'
  | 'prediction-events'
  | 'prediction-analytics'
  | 'prediction-market-signals'
  | 'prediction-volume'
  | 'prediction-search'
  | 'prediction-market'
  | 'prediction-market-prices'
  | 'prediction-market-orderbook'
  | 'prediction-market-bars'
  | 'prediction-market-price-at'
  | 'prediction-market-history'
  | 'prediction-market-cross-venue'
  | 'prediction-event'
  | 'prediction-event-cross-venue'
  | 'prediction-traders'
  | 'prediction-traders-top'
  | 'prediction-trader'
  | 'prediction-trader-positions'
  | 'prediction-trader-trades'
  | 'prediction-trader-activity'
  | 'prediction-trader-pnl'
  | 'prediction-trader-category-stats'
  | 'prediction-trader-trade-stats'
  | 'prediction-trader-score'
  | 'prediction-volume-venue'
  | 'rwa-overview'
  | 'rwa-assets'
  | 'rwa-history'
  | 'rwa-asset'
  | 'rwa-asset-tokens'
  | 'rwa-asset-markets'
  | 'rwa-asset-history'
  | 'nft-trending'
  | 'nft-collection'
  | 'nft-collection-assets'
  | 'nft-asset'
  | 'nft-collection-owners'
  | 'ohlcv-candles'
  | 'news'
  | 'news-type'
  | 'news-item'
  | 'news-sources'
  | 'usage';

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
