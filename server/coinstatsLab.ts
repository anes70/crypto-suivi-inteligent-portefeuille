import express, { type Request, type Response } from 'express';
import { createHash } from 'node:crypto';
import { getDecryptedProviderKey } from '../api/keys';

type Action = 
  | 'coins' | 'coin' | 'coin-chart' | 'coins-charts' | 'coin-average-price' | 'coin-exchange-price' | 'currencies'
  | 'ticker-exchanges' | 'ticker-markets' | 'fiats' | 'blockchains' | 'market-cap'
  | 'fear-greed' | 'fear-greed-chart' | 'btc-dominance' | 'rainbow-chart' | 'status'
  | 'wallet-balance' | 'wallet-balances-many' | 'wallet-balance-historical' | 'wallet-chart' | 'wallet-transactions' | 'wallet-transactions-types' | 'wallet-pl-history' | 'wallet-defi' | 'wallet-sync-status' | 'wallet-nft-summary' | 'wallet-nft-collections' | 'wallet-nfts'
  | 'wallet-nft-summary' | 'wallet-nft-collections' | 'wallet-nfts' | 'wallet-nft-activity' | 'wallet-nft-holds' | 'wallet-chart-many' | 'wallet-pl' | 'wallet-ordinals' | 'wallet-runes' | 'token-risk'
  | 'exchange-support' | 'exchange-status' | 'exchange-transactions' | 'exchange-transaction-types' | 'exchange-pl' | 'exchange-pl-history' | 'exchange-chart' | 'portfolio-list' | 'portfolio-value' | 'portfolio-coins' | 'portfolio-chart'
  | 'portfolio-transactions' | 'portfolio-transaction-types' | 'portfolio-defi' | 'portfolio-status'
  | 'portfolio-snapshot' | 'perpetual-positions' | 'perpetual-trades'
  | 'prediction-markets' | 'prediction-events' | 'prediction-analytics'
  | 'prediction-market-signals' | 'prediction-volume' | 'prediction-search' | 'prediction-market' | 'prediction-market-prices' | 'prediction-market-orderbook' | 'prediction-market-bars' | 'prediction-market-price-at' | 'prediction-market-history' | 'prediction-market-cross-venue'
  | 'prediction-event' | 'prediction-event-cross-venue' | 'prediction-traders' | 'prediction-traders-top' | 'prediction-trader' | 'prediction-trader-positions' | 'prediction-trader-trades' | 'prediction-trader-activity' | 'prediction-trader-pnl' | 'prediction-trader-category-stats' | 'prediction-trader-trade-stats' | 'prediction-trader-score' | 'prediction-volume-venue'
  | 'rwa-overview' | 'rwa-assets' | 'rwa-history' | 'rwa-asset' | 'rwa-asset-tokens' | 'rwa-asset-markets' | 'rwa-asset-history' | 'nft-trending' | 'nft-collection' | 'nft-collection-assets' | 'nft-asset' | 'nft-collection-owners' | 'ohlcv-candles' | 'news' | 'news-type' | 'news-item' | 'news-sources' | 'usage';

type ActionConfig = { path: (params: Record<string, string>) => string; cost: string; ttl: number; required?: string[] };

const ACTIONS: Record<Action, ActionConfig> = {
  coins: { path: () => '/coins', cost: 'Variable', ttl: 30_000 },
  coin: { path: p => '/coins/' + encodeURIComponent(p.coinId), cost: 'Selon endpoint', ttl: 60_000, required: ['coinId'] },
  'coin-chart': { path: p => '/coins/' + encodeURIComponent(p.coinId) + '/charts', cost: 'Selon endpoint', ttl: 60_000, required: ['coinId', 'period'] },
  'coins-charts': { path: () => '/coins/charts', cost: 'Variable', ttl: 60_000, required: ['coinIds', 'period'] },
  'coin-average-price': { path: () => '/coins/price/avg', cost: '1 crédit', ttl: 60_000, required: ['coinId', 'timestamp'] },
  'coin-exchange-price': { path: () => '/coins/price/exchange', cost: '1 crédit', ttl: 60_000, required: ['exchange', 'from', 'to', 'timestamp'] },
  'ticker-exchanges': { path: () => '/tickers/exchanges', cost: '2 crédits', ttl: 300_000 },
  'ticker-markets': { path: () => '/tickers/markets', cost: 'Variable', ttl: 60_000 },
  fiats: { path: () => '/fiats', cost: '1 crédit', ttl: 3_600_000 },
  currencies: { path: () => '/currencies', cost: '1 crédit', ttl: 3_600_000 },
  'market-cap': { path: () => '/markets', cost: '1 crédit', ttl: 30_000 },
  'fear-greed': { path: () => '/insights/fear-and-greed', cost: '10 crédits', ttl: 600_000 },
  'fear-greed-chart': { path: () => '/insights/fear-and-greed/chart', cost: '10 crédits', ttl: 3_600_000 },
  'btc-dominance': { path: () => '/insights/btc-dominance', cost: '10 crédits', ttl: 600_000, required: ['type'] },
  'rainbow-chart': { path: p => '/insights/rainbow-chart/' + encodeURIComponent(p.coinId), cost: '10 crédits', ttl: 3_600_000, required: ['coinId'] },
  status: { path: () => '/status', cost: '0 crédit', ttl: 30_000 },
  blockchains: { path: () => '/wallet/blockchains', cost: '1 crédit', ttl: 3_600_000 },
  'wallet-balance': { path: () => '/wallet/balance', cost: '40 crédits / réseau', ttl: 30_000, required: ['address'] },
  'wallet-balances-many': { path: () => '/wallet/balance/many', cost: '40 crédits / réseau', ttl: 30_000, required: ['wallets'] },
  'wallet-balance-historical': { path: () => '/wallet/balance/historical', cost: '20 crédits / réseau', ttl: 60_000, required: ['address', 'timestamp'] },
  'wallet-chart': { path: () => '/wallet/chart', cost: '40 crédits / réseau', ttl: 60_000, required: ['address', 'type'] },
  'wallet-chart-many': { path: () => '/wallet/chart/many', cost: '40 crédits / réseau', ttl: 60_000, required: ['wallets', 'type'] },
  'wallet-transactions': { path: () => '/wallet/transactions', cost: '30 crédits / réseau', ttl: 30_000, required: ['address'] },
  'wallet-transactions-types': { path: () => '/wallet/transactions/types', cost: '1 crédit', ttl: 3_600_000 },
  'wallet-sync-status': { path: () => '/wallet/status', cost: '1 crédit', ttl: 15_000, required: ['address'] },
  'wallet-pl': { path: () => '/wallet/pl', cost: '40 crédits / réseau', ttl: 60_000, required: ['address'] },
  'wallet-pl-history': { path: () => '/wallet/pl/history', cost: '25 crédits / réseau', ttl: 300_000, required: ['address', 'interval'] },
  'wallet-defi': { path: () => '/wallet/defi', cost: '400 crédits / réseau', ttl: 3_600_000, required: ['address'] },
  'wallet-nft-summary': { path: () => '/wallet/nft/summary', cost: '60 crédits', ttl: 300_000, required: ['address'] },
  'wallet-nft-collections': { path: () => '/wallet/nft/collections', cost: '40 crédits', ttl: 300_000, required: ['address'] },
  'wallet-nfts': { path: () => '/wallet/nft', cost: '40 crédits', ttl: 300_000, required: ['address'] },
  'wallet-nft-activity': { path: () => '/wallet/nft/activity', cost: '20 crédits', ttl: 300_000, required: ['address'] },
  'wallet-nft-holds': { path: () => '/wallet/nft/holds', cost: '5 crédits', ttl: 300_000, required: ['address', 'contracts'] },
  'wallet-ordinals': { path: () => '/wallet/ordinals', cost: '200 crédits', ttl: 300_000, required: ['address'] },
  'wallet-runes': { path: () => '/wallet/runes', cost: '200 crédits', ttl: 300_000, required: ['address'] },
  'token-risk': { path: () => '/token-risks', cost: '5 000 crédits', ttl: 3_600_000 },
  'exchange-support': { path: () => '/exchange/support', cost: '1 crédit', ttl: 3_600_000 },
  'exchange-status': { path: () => '/exchange/status', cost: '1 crédit', ttl: 15_000, required: ['portfolioId'] },
  'exchange-transactions': { path: () => '/exchange/transactions', cost: '4 crédits', ttl: 30_000, required: ['portfolioId'] },
  'exchange-transaction-types': { path: () => '/exchange/transactions/types', cost: '1 crédit', ttl: 3_600_000 },
  'exchange-pl': { path: () => '/exchange/pl', cost: 'Variable', ttl: 60_000, required: ['portfolioId'] },
  'exchange-pl-history': { path: () => '/exchange/pl/history', cost: '25 crédits', ttl: 300_000, required: ['portfolioId', 'interval'] },
  'exchange-chart': { path: () => '/exchange/chart', cost: 'Variable', ttl: 60_000, required: ['portfolioId', 'type'] },
  'portfolio-list': { path: () => '/portfolio/list', cost: '5 crédits', ttl: 60_000 },
  'portfolio-value': { path: () => '/portfolio/value', cost: '8 crédits', ttl: 30_000 },
  'portfolio-coins': { path: () => '/portfolio/coins', cost: '8 crédits', ttl: 30_000 },
  'portfolio-chart': { path: () => '/portfolio/chart', cost: '8 crédits', ttl: 60_000, required: ['type'] },
  'portfolio-transactions': { path: () => '/portfolio/transactions', cost: 'Variable', ttl: 30_000 },
  'portfolio-transaction-types': { path: () => '/portfolio/transactions/types', cost: '1 crédit', ttl: 3_600_000 },
  'portfolio-defi': { path: () => '/portfolio/defi', cost: '400 crédits', ttl: 3_600_000 },
  'portfolio-snapshot': { path: () => '/portfolio/snapshot/items', cost: '50 crédits', ttl: 600_000 },
  'portfolio-status': { path: () => '/portfolio/status', cost: '1 crédit', ttl: 15_000 },
  'perpetual-positions': { path: () => '/portfolio/perpetual/positions', cost: '10 crédits', ttl: 30_000 },
  'perpetual-trades': { path: () => '/portfolio/perpetual/trades', cost: '10 crédits', ttl: 30_000 },
  'prediction-markets': { path: () => '/prediction/markets', cost: '2 crédits', ttl: 30_000 },
  'prediction-events': { path: () => '/prediction/events', cost: '2 crédits', ttl: 30_000 },
  'prediction-analytics': { path: () => '/prediction/analytics/overview', cost: 'Variable', ttl: 60_000 },
  'prediction-market-signals': { path: () => '/prediction/analytics/market-signals', cost: 'Variable', ttl: 60_000 },
  'prediction-volume': { path: () => '/prediction/volume', cost: 'Variable', ttl: 60_000 },
  'prediction-volume-venue': { path: p => '/prediction/volume/' + encodeURIComponent(p.venue), cost: 'Variable', ttl: 60_000, required: ['venue'] },
  'prediction-search': { path: () => '/prediction/search', cost: 'Variable', ttl: 30_000, required: ['q'] },
  'prediction-market': { path: p => '/prediction/markets/' + encodeURIComponent(p.slug), cost: 'Variable', ttl: 30_000, required: ['slug'] },
  'prediction-market-prices': { path: p => '/prediction/markets/' + encodeURIComponent(p.slug) + '/prices', cost: 'Variable', ttl: 10_000, required: ['slug'] },
  'prediction-market-orderbook': { path: p => '/prediction/markets/' + encodeURIComponent(p.slug) + '/orderbook', cost: 'Variable', ttl: 10_000, required: ['slug'] },
  'prediction-market-bars': { path: p => '/prediction/markets/' + encodeURIComponent(p.slug) + '/bars', cost: 'Variable', ttl: 30_000, required: ['slug'] },
  'prediction-market-price-at': { path: p => '/prediction/markets/' + encodeURIComponent(p.slug) + '/price-at', cost: 'Variable', ttl: 30_000, required: ['slug', 'timestamp'] },
  'prediction-market-history': { path: p => '/prediction/markets/' + encodeURIComponent(p.slug) + '/price-history', cost: 'Variable', ttl: 60_000, required: ['slug'] },
  'prediction-market-cross-venue': { path: p => '/prediction/markets/' + encodeURIComponent(p.slug) + '/cross-venue', cost: 'Variable', ttl: 60_000, required: ['slug'] },
  'prediction-event': { path: p => '/prediction/events/' + encodeURIComponent(p.slug), cost: 'Variable', ttl: 30_000, required: ['slug'] },
  'prediction-event-cross-venue': { path: p => '/prediction/events/' + encodeURIComponent(p.slug) + '/cross-venue', cost: 'Variable', ttl: 60_000, required: ['slug'] },
  'prediction-traders': { path: () => '/prediction/traders', cost: 'Variable', ttl: 60_000 },
  'prediction-traders-top': { path: () => '/prediction/traders/top', cost: 'Variable', ttl: 60_000 },
  'prediction-trader': { path: p => '/prediction/traders/' + encodeURIComponent(p.address), cost: 'Variable', ttl: 30_000, required: ['address'] },
  'prediction-trader-positions': { path: p => '/prediction/traders/' + encodeURIComponent(p.address) + '/positions', cost: 'Variable', ttl: 30_000, required: ['address'] },
  'prediction-trader-trades': { path: p => '/prediction/traders/' + encodeURIComponent(p.address) + '/trades', cost: 'Variable', ttl: 30_000, required: ['address'] },
  'prediction-trader-activity': { path: p => '/prediction/traders/' + encodeURIComponent(p.address) + '/activity', cost: 'Variable', ttl: 30_000, required: ['address'] },
  'prediction-trader-pnl': { path: p => '/prediction/traders/' + encodeURIComponent(p.address) + '/pnl-history', cost: 'Variable', ttl: 60_000, required: ['address'] },
  'prediction-trader-category-stats': { path: p => '/prediction/traders/' + encodeURIComponent(p.address) + '/category-stats', cost: 'Variable', ttl: 60_000, required: ['address'] },
  'prediction-trader-trade-stats': { path: p => '/prediction/traders/' + encodeURIComponent(p.address) + '/trade-stats', cost: 'Variable', ttl: 60_000, required: ['address'] },
  'prediction-trader-score': { path: p => '/prediction/traders/' + encodeURIComponent(p.address) + '/score', cost: 'Variable', ttl: 60_000, required: ['address'] },
  'nft-trending': { path: () => '/nft/trending', cost: '2 crédits', ttl: 300_000 },
  'nft-collection': { path: p => '/nft/collection/' + encodeURIComponent(p.contractAddress), cost: 'Variable', ttl: 300_000, required: ['contractAddress'] },
  'nft-collection-assets': { path: p => '/nft/' + encodeURIComponent(p.contractAddress) + '/assets', cost: 'Variable', ttl: 300_000, required: ['contractAddress'] },
  'nft-asset': { path: p => '/nft/' + encodeURIComponent(p.contractAddress) + '/asset/' + encodeURIComponent(p.tokenId), cost: 'Variable', ttl: 300_000, required: ['contractAddress', 'tokenId'] },
  'nft-collection-owners': { path: p => '/nft/collection/' + encodeURIComponent(p.contractAddress) + '/owners', cost: '20 crédits', ttl: 300_000, required: ['contractAddress'] },
  'ohlcv-candles': { path: () => '/ohlcv/candles', cost: '1 crédit / 1 000 bougies', ttl: 60_000, required: ['exchange', 'pair', 'interval'] },
  'rwa-overview': { path: () => '/rwa/overview', cost: '1 crédit', ttl: 300_000 },
  'rwa-assets': { path: () => '/rwa/assets', cost: '2 crédits', ttl: 300_000 },
  'rwa-history': { path: () => '/rwa/history', cost: '3 crédits', ttl: 300_000 },
  'rwa-asset': { path: p => '/rwa/assets/' + encodeURIComponent(p.rwaId), cost: '1 crédit', ttl: 300_000, required: ['rwaId'] },
  'rwa-asset-tokens': { path: p => '/rwa/assets/' + encodeURIComponent(p.rwaId) + '/tokens', cost: '2 crédits', ttl: 300_000, required: ['rwaId'] },
  'rwa-asset-markets': { path: p => '/rwa/assets/' + encodeURIComponent(p.rwaId) + '/markets', cost: '3 crédits', ttl: 300_000, required: ['rwaId'] },
  'rwa-asset-history': { path: p => '/rwa/assets/' + encodeURIComponent(p.rwaId) + '/history', cost: '3 crédits', ttl: 300_000, required: ['rwaId'] },
  news: { path: () => '/news', cost: '5 crédits', ttl: 600_000 },
  'news-type': { path: p => '/news/type/' + encodeURIComponent(p.type), cost: '1 crédit', ttl: 600_000, required: ['type'] },
  'news-item': { path: p => '/news/' + encodeURIComponent(p.id), cost: '1 crédit', ttl: 600_000, required: ['id'] },
  'news-sources': { path: () => '/news/sources', cost: '1 crédit', ttl: 3_600_000 },
  usage: { path: () => '/usage/credits', cost: '0 crédit', ttl: 15_000 },
};

const PRIVATE_ACTIONS = new Set<Action>([
  'wallet-balance','wallet-balances-many','wallet-balance-historical','wallet-chart','wallet-chart-many',
  'wallet-transactions','wallet-sync-status','wallet-pl','wallet-pl-history','wallet-defi',
  'wallet-nft-summary','wallet-nft-collections','wallet-nfts','wallet-nft-activity','wallet-nft-holds',
  'wallet-ordinals','wallet-runes','exchange-status','exchange-transactions','exchange-pl',
  'exchange-pl-history','exchange-chart','portfolio-list','portfolio-value','portfolio-coins',
  'portfolio-chart','portfolio-transactions','portfolio-transaction-types','portfolio-defi',
  'portfolio-snapshot','portfolio-status','perpetual-positions','perpetual-trades','usage',
]);

const ALLOWED_PARAMS = new Set([
  'coinId','coinIds','period','timestamp','exchange','from','to','pair','id','venue','rwaId','tokenId','currency','assetType','search','sortDirection','metric','issuer','network','token','name','symbol','contractAddresses','blockchains',
  'includeRiskScore','categories','page','limit','sortBy','sortDir','onlyVerified','connectionId','blockchain','address','wallets',
  'type','range','interval','portfolioId','types','hideUnidentifiedCoins','excludeDetectedSpam','txId','fromDate','toDate',
  'spam','sort','contracts','contractAddress','chain','slug','view','rwaId','active','category','q','offset','order','source',
  'include','pairs','skip','start','end','interval','resolution','protocol','exchangeId',
]);

function cleanParams(input: unknown): Record<string, string> {
  if (!input || typeof input !== 'object' || Array.isArray(input)) return {};
  const out: Record<string, string> = {};
  for (const [key, value] of Object.entries(input as Record<string, unknown>)) {
    if (!ALLOWED_PARAMS.has(key) || value === undefined || value === null || typeof value === 'object') continue;
    const text = String(value).trim();
    if (!text || text.length > 500) continue;
    out[key] = text;
  }
  return out;
}

export function createCoinStatsLabRouter() {
  const router = express.Router();
  const cache = new Map<string, { expiresAt: number; payload: unknown }>();

  router.post('/query', async (req: Request, res: Response) => {
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('Vary', 'Cookie');
    const apiKey = getDecryptedProviderKey(req, 'coinstats');
    if (!apiKey) {
      res.status(400).json({ error: 'Ajoutez votre clé CoinStats dans le gestionnaire de clés Meridian.' });
      return;
    }
    const action = req.body?.action as Action;
    const config = ACTIONS[action];
    if (!config) {
      res.status(400).json({ error: 'Fonction CoinStats inconnue ou non autorisée.' });
      return;
    }
    const params = cleanParams(req.body?.params);
    const missing = (config.required || []).filter(key => !params[key]);
    if (missing.length) {
      res.status(400).json({ error: 'Paramètre(s) requis : ' + missing.join(', ') });
      return;
    }
    if (params.limit) params.limit = String(Math.max(1, Math.min(100, Number(params.limit) || 20)));
    if (params.page) params.page = String(Math.max(1, Math.min(10_000, Number(params.page) || 1)));
    if (params.timestamp && !/^\d{10,13}$/.test(params.timestamp)) {
      res.status(400).json({ error: 'timestamp doit être un Unix timestamp en secondes ou millisecondes.' });
      return;
    }
    if (params.includeRiskScore && !['true','false'].includes(params.includeRiskScore)) {
      res.status(400).json({ error: 'includeRiskScore doit être true ou false.' });
      return;
    }
    const networkActions: Action[] = ['wallet-balance','wallet-balance-historical','wallet-chart','wallet-transactions','wallet-sync-status','wallet-pl','wallet-pl-history','wallet-defi'];
    if (networkActions.includes(action) && !params.connectionId && !params.blockchain) {
      res.status(400).json({ error: 'Fournissez connectionId ou blockchain (voir la liste des réseaux supportés).' });
      return;
    }
    if ((action === 'wallet-pl-history' || action === 'exchange-pl-history') && !(params.range || (params.from && params.to))) {
      res.status(400).json({ error: 'Fournissez range ou les deux paramètres from et to.' });
      return;
    }
    if (action === 'token-risk' && !(params.coinId || (params.contractAddress && params.chain))) {
      res.status(400).json({ error: 'Fournissez coinId ou contractAddress avec chain.' });
      return;
    }
    if (action === 'ohlcv-candles' && !(params.range || (params.start && params.end))) {
      res.status(400).json({ error: 'Fournissez range ou les deux paramètres start et end.' });
      return;
    }
    const path = config.path(params);
    if ((action === 'coin' || action === 'coin-chart' || action === 'rainbow-chart') && !/^[a-z0-9-]{1,100}$/i.test(params.coinId || '')) {
      res.status(400).json({ error: 'Identifiant CoinStats invalide.' });
      return;
    }
    const query = new URLSearchParams();
    for (const [key, value] of Object.entries(params)) {
      if ((key === 'rwaId' && ['rwa-asset','rwa-asset-tokens','rwa-asset-markets','rwa-asset-history'].includes(action)) || (key === 'coinId' && ['coin','coin-chart','rainbow-chart'].includes(action)) || (key === 'contractAddress' && ['nft-collection','nft-collection-owners'].includes(action)) || (key === 'slug' && ['prediction-market','prediction-market-prices','prediction-market-orderbook','prediction-market-bars','prediction-market-price-at','prediction-market-history','prediction-market-cross-venue','prediction-event','prediction-event-cross-venue'].includes(action)) || (key === 'address' && ['prediction-trader','prediction-trader-positions','prediction-trader-trades','prediction-trader-activity','prediction-trader-pnl','prediction-trader-category-stats','prediction-trader-trade-stats','prediction-trader-score'].includes(action)) || (key === 'venue' && action === 'prediction-volume-venue') || (key === 'type' && action === 'news-type') || (key === 'id' && action === 'news-item')) continue;
      query.set(key, value);
    }
    const url = new URL('https://api.coinstats.app/v1' + path);
    query.forEach((value, key) => url.searchParams.set(key, value));
    // Wallet and portfolio responses can be private. Partition the cache by a one-way API-key fingerprint.
    const keyFingerprint = createHash('sha256').update(apiKey).digest('hex').slice(0, 20);
    const cacheKey = keyFingerprint + ':' + action + ':' + url.toString();
    const cached = PRIVATE_ACTIONS.has(action) ? undefined : cache.get(cacheKey);
    if (cached && cached.expiresAt > Date.now()) {
      res.json({ source: 'coinstats', action, cached: true, fetchedAt: Date.now(), data: cached.payload });
      return;
    }
    try {
      const response = await fetch(url, {
        headers: { Accept: 'application/json', 'X-API-KEY': apiKey },
        signal: AbortSignal.timeout(25_000),
      });
      const body = await response.text();
      let payload: unknown;
      try { payload = body ? JSON.parse(body) : null; } catch { payload = { raw: body.slice(0, 1000) }; }
      if (!response.ok) {
        const status = response.status === 429 ? 429 : response.status === 401 || response.status === 403 ? response.status : 502;
        const message = (payload as any)?.message || (payload as any)?.error || `CoinStats HTTP ${response.status}`;
        res.status(status).json({ error: String(message).slice(0, 400), providerStatus: response.status, action });
        return;
      }
      if (cache.size > 500) {
        const now = Date.now();
        for (const [key, value] of cache) if (value.expiresAt <= now) cache.delete(key);
        while (cache.size > 500) cache.delete(cache.keys().next().value as string);
      }
      if (!PRIVATE_ACTIONS.has(action)) cache.set(cacheKey, { expiresAt: Date.now() + config.ttl, payload });
      res.json({ source: 'coinstats', action, cached: false, fetchedAt: Date.now(), estimatedCost: config.cost, data: payload });
    } catch (error: any) {
      res.status(502).json({ error: error?.name === 'TimeoutError' ? 'Délai dépassé côté CoinStats.' : 'CoinStats est temporairement inaccessible.', action });
    }
  });

  return router;
}
