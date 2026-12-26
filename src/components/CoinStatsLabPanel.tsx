import { useMemo, useState } from 'react';
import { Activity, Braces, ChevronDown, ChevronUp, Database, RefreshCw } from 'lucide-react';
import { queryCoinStatsLab, type CoinStatsLabAction, type CoinStatsLabResponse } from '../services/market/coinstatsLab';

const ACTIONS: Array<{ value: CoinStatsLabAction; label: string; group: string; cost: string; example: string }> = [
  { value: 'coins', label: 'Catalogue crypto + filtres + score de risque', group: 'Marché', cost: 'Variable', example: '{"limit":50,"sortBy":"marketCap","sortDir":"desc","currency":"USD","includeRiskScore":"true"}' },
  { value: 'coin', label: 'Fiche détaillée d’un actif', group: 'Marché', cost: 'Selon endpoint', example: '{"coinId":"solana","currency":"USD"}' },
  { value: 'coin-chart', label: 'Historique de prix / graphique', group: 'Marché', cost: 'Selon endpoint', example: '{"coinId":"bitcoin","period":"1y"}' },
  { value: 'coin-average-price', label: 'Prix moyen historique à une date', group: 'Marché', cost: '1', example: '{"coinId":"bitcoin","timestamp":1798156800}' },
  { value: 'coin-exchange-price', label: 'Prix historique sur un exchange', group: 'Marché', cost: '1', example: '{"exchange":"binance","from":"BTC","to":"USDT","timestamp":1798156800}' },
  { value: 'ticker-exchanges', label: 'Classement des exchanges', group: 'Marché', cost: '2', example: '{}' },
  { value: 'ticker-markets', label: 'Paires et tickers d’un actif', group: 'Marché', cost: 'Variable', example: '{"coinId":"bitcoin","limit":50,"onlyVerified":true}' },
  { value: 'market-cap', label: 'Capitalisation et volume globaux', group: 'Marché', cost: 'Variable', example: '{}' },
  { value: 'fear-greed', label: 'Fear & Greed actuel', group: 'Indicateurs', cost: '10', example: '{}' },
  { value: 'fear-greed-chart', label: 'Historique Fear & Greed (1 an)', group: 'Indicateurs', cost: '10', example: '{}' },
  { value: 'btc-dominance', label: 'Historique dominance Bitcoin', group: 'Indicateurs', cost: '10', example: '{"type":"1m"}' },
  { value: 'rainbow-chart', label: 'Rainbow Chart BTC / ETH', group: 'Indicateurs', cost: '10', example: '{"coinId":"bitcoin"}' },
  { value: 'fiats', label: 'Devises fiat et taux de change', group: 'Référentiels', cost: '1', example: '{}' },
  { value: 'blockchains', label: 'Toutes les blockchains supportées', group: 'Référentiels', cost: '1', example: '{}' },
  { value: 'status', label: 'État du service CoinStats', group: 'Référentiels', cost: '0', example: '{}' },
  { value: 'usage', label: 'Crédits API restants et consommation', group: 'Référentiels', cost: '0', example: '{}' },
  { value: 'nft-collection-assets', label: 'Tous les NFT d’une collection', group: 'NFT', cost: 'Variable', example: '{"contractAddress":"0x...","blockchain":"ethereum","limit":50}' },
  { value: 'nft-asset', label: 'Fiche détaillée d’un NFT précis', group: 'NFT', cost: 'Variable', example: '{"contractAddress":"0x...","tokenId":"1","blockchain":"ethereum"}' },
  { value: 'coins-charts', label: 'Graphiques de plusieurs actifs en une requête', group: 'Marché', cost: 'Variable', example: '{"coinIds":"bitcoin,ethereum,solana","period":"1w"}' },
  { value: 'currencies', label: 'Taux de change fiat', group: 'Référentiels', cost: 'Variable', example: '{}' },
  { value: 'wallet-chart-many', label: 'Graphiques de plusieurs wallets / réseaux', group: 'Wallet', cost: 'Variable', example: '{"wallets":"base-wallet:0x...,solana:...","type":"1m","currency":"USD"}' },
  { value: 'wallet-pl', label: 'PnL courant d’un wallet', group: 'Wallet', cost: 'Variable', example: '{"address":"0x...","connectionId":"base-wallet","currency":"USD"}' },
  { value: 'wallet-ordinals', label: 'Inscriptions Bitcoin Ordinals', group: 'Bitcoin', cost: '200', example: '{"address":"bc1p...","page":1,"limit":50}' },
  { value: 'wallet-runes', label: 'Soldes Bitcoin Runes et BRC-20', group: 'Bitcoin', cost: 'Variable', example: '{"address":"bc1p...","currency":"USD"}' },
  { value: 'exchange-status', label: 'Synchronisation d’un compte exchange', group: 'Exchanges', cost: 'Variable', example: '{"portfolioId":"..."}' },
  { value: 'exchange-transactions', label: 'Historique transactions exchange', group: 'Exchanges', cost: 'Variable', example: '{"portfolioId":"...","limit":50}' },
  { value: 'exchange-transaction-types', label: 'Types de transactions exchange', group: 'Exchanges', cost: 'Variable', example: '{}' },
  { value: 'exchange-pl', label: 'PnL détaillé d’un exchange', group: 'Exchanges', cost: 'Variable', example: '{"portfolioId":"...","currency":"USD"}' },
  { value: 'exchange-pl-history', label: 'Historique PnL d’un exchange', group: 'Exchanges', cost: 'Variable', example: '{"portfolioId":"...","range":"1m","interval":"daily"}' },
  { value: 'exchange-chart', label: 'Graphique historique d’un exchange', group: 'Exchanges', cost: 'Variable', example: '{"portfolioId":"...","type":"1m"}' },
  { value: 'portfolio-status', label: 'État de synchronisation des portefeuilles', group: 'Portefeuille CoinStats', cost: 'Variable', example: '{}' },
  { value: 'rwa-overview', label: 'Vue globale des actifs tokenisés (RWA)', group: 'RWA', cost: 'Variable', example: '{"currency":"USD"}' },
  { value: 'rwa-assets', label: 'Actions, matières premières et ETF tokenisés', group: 'RWA', cost: 'Variable', example: '{"assetType":"all","limit":50,"sortBy":"tokenizedMarketCap"}' },
  { value: 'rwa-history', label: 'Historique global du marché RWA', group: 'RWA', cost: 'Variable', example: '{"range":"1m","metric":"marketCap","currency":"USD"}' },
  { value: 'rwa-asset', label: 'Fiche détaillée d’un actif RWA', group: 'RWA', cost: 'Variable', example: '{"rwaId":"gold","currency":"USD"}' },
  { value: 'rwa-asset-tokens', label: 'Tokens qui représentent un actif RWA', group: 'RWA', cost: 'Variable', example: '{"rwaId":"gold","limit":50}' },
  { value: 'rwa-asset-markets', label: 'Marchés et exchanges d’un actif RWA', group: 'RWA', cost: 'Variable', example: '{"rwaId":"gold","limit":50}' },
  { value: 'rwa-asset-history', label: 'Historique prix / volume d’un actif RWA', group: 'RWA', cost: 'Variable', example: '{"rwaId":"gold","range":"1y","metric":"price"}' },
  { value: 'exchange-support', label: 'Exchanges connectables', group: 'Marché', cost: '1', example: '{}' },
  { value: 'wallet-balance', label: 'Solde wallet sur un réseau', group: 'Wallet', cost: '40 / réseau', example: '{"address":"0x...","connectionId":"base-wallet","currency":"USD"}' },
  { value: 'wallet-balances-many', label: 'Soldes multi-wallets / multi-chain', group: 'Wallet', cost: '40 / réseau', example: '{"wallets":"base-wallet:0x...,solana:...","currency":"USD"}' },
  { value: 'wallet-sync-status', label: 'État de synchronisation d’un wallet', group: 'Wallet', cost: '1', example: '{"address":"0x...","connectionId":"base-wallet"}' },
  { value: 'wallet-pl-history', label: 'Historique PnL ajusté des flux', group: 'Wallet', cost: '25 / réseau', example: '{"address":"0x...","connectionId":"base-wallet","range":"1m","interval":"daily","currency":"USD"}' },
  { value: 'wallet-defi', label: 'Positions DeFi : staking, lending, LP', group: 'Wallet', cost: '400 / réseau', example: '{"address":"0x...","connectionId":"base-wallet"}' },
  { value: 'nft-collection', label: 'Détail d’une collection NFT', group: 'NFT', cost: 'Variable', example: '{"contractAddress":"0x...","blockchain":"ethereum"}' },
  { value: 'nft-collection-owners', label: 'Top détenteurs d’une collection NFT', group: 'NFT', cost: '20', example: '{"contractAddress":"0x...","blockchain":"ethereum","limit":50}' },
  { value: 'ohlcv-candles', label: 'Bougies OHLCV d’une paire exchange', group: 'Trading', cost: '1 / 1 000 bougies', example: '{"exchange":"Binance","pair":"BTC/USDT","interval":"1h","range":"1mo"}' },
  { value: 'wallet-balance-historical', label: 'Solde historique d’un wallet EVM', group: 'Wallet', cost: 'Variable', example: '{"address":"0x...","blockchain":"base","timestamp":1798156800}' },
  { value: 'wallet-chart', label: 'Courbe de valeur d’un wallet', group: 'Wallet', cost: '4', example: '{"address":"0x...","connectionId":"base-wallet","type":"1m","currency":"USD"}' },
  { value: 'wallet-transactions', label: 'Historique des transactions', group: 'Wallet', cost: 'Variable', example: '{"address":"0x...","connectionId":"base-wallet","limit":50,"excludeDetectedSpam":true}' },
  { value: 'wallet-transactions-types', label: 'Types de transactions supportés', group: 'Wallet', cost: '1', example: '{}' },
  { value: 'wallet-pl-history', label: 'Historique PnL ajusté des flux', group: 'Wallet', cost: '25', example: '{"address":"0x...","connectionId":"base-wallet","range":"1m","interval":"daily","currency":"USD"}' },
  { value: 'wallet-defi', label: 'Positions DeFi : staking, lending, LP', group: 'Wallet', cost: '400 / réseau', example: '{"address":"0x...","connectionId":"base-wallet"}' },
  { value: 'wallet-nft-summary', label: 'Valeur totale NFT par réseau', group: 'NFT', cost: '60', example: '{"address":"0x...","blockchain":"base,ethereum","currency":"USD"}' },
  { value: 'wallet-nft-collections', label: 'Collections NFT d’un wallet', group: 'NFT', cost: '40', example: '{"address":"0x...","blockchain":"base","limit":50,"spam":"exclude"}' },
  { value: 'wallet-nfts', label: 'NFT individuels d’un wallet', group: 'NFT', cost: '40', example: '{"address":"0x...","blockchain":"base","limit":50,"spam":"exclude"}' },
  { value: 'wallet-nft-activity', label: 'Activité NFT : mint, réception, envoi, burn', group: 'NFT', cost: '20', example: '{"address":"0x...","blockchain":"ethereum","limit":50}' },
  { value: 'wallet-nft-holds', label: 'Token gating : vérifier la détention de collections', group: 'NFT', cost: '5', example: '{"address":"0x...","contracts":"0x...,0x...","blockchain":"ethereum"}' },
  { value: 'nft-trending', label: 'Collections NFT tendance', group: 'NFT', cost: '2', example: '{"page":1,"limit":20}' },
  { value: 'token-risk', label: 'Audit sécurité d’un contrat (Hexens)', group: 'Sécurité', cost: '5 000', example: '{"contractAddress":"0x...","chain":"base","sortBy":"severity"}' },
  { value: 'portfolio-list', label: 'Portefeuilles CoinStats du compte', group: 'Portefeuille CoinStats', cost: '5', example: '{}' },
  { value: 'portfolio-value', label: 'Valeur et métriques PnL', group: 'Portefeuille CoinStats', cost: '8', example: '{"currency":"USD"}' },
  { value: 'portfolio-coins', label: 'Holdings + PnL + risk score', group: 'Portefeuille CoinStats', cost: '8', example: '{"limit":100,"includeRiskScore":true}' },
  { value: 'portfolio-chart', label: 'Performance historique du portefeuille', group: 'Portefeuille CoinStats', cost: '8', example: '{"type":"1m","currency":"USD"}' },
  { value: 'portfolio-transactions', label: 'Transactions du portefeuille', group: 'Portefeuille CoinStats', cost: 'Variable', example: '{"limit":50,"currency":"USD","excludeDetectedSpam":true}' },
  { value: 'portfolio-transaction-types', label: 'Types de transactions portefeuille', group: 'Portefeuille CoinStats', cost: '1', example: '{}' },
  { value: 'portfolio-defi', label: 'Positions DeFi du portefeuille CoinStats', group: 'Portefeuille CoinStats', cost: '400', example: '{"currency":"USD"}' },
  { value: 'portfolio-snapshot', label: 'Snapshots historiques détaillés', group: 'Portefeuille CoinStats', cost: '50', example: '{"portfolioId":"...","from":"2026-01-01","to":"2026-12-01"}' },
  { value: 'perpetual-positions', label: 'Positions futures / perpetual ouvertes', group: 'Trading', cost: '10', example: '{}' },
  { value: 'perpetual-trades', label: 'Historique trades futures / perpetual', group: 'Trading', cost: '10', example: '{"limit":50,"skip":0}' },
  { value: 'prediction-markets', label: 'Marchés Polymarket / Kalshi', group: 'Prediction markets', cost: '2', example: '{"limit":50,"view":"all","sort":"volume24hr"}' },
  { value: 'prediction-events', label: 'Événements Polymarket / Kalshi', group: 'Prediction markets', cost: '2', example: '{"limit":50,"view":"all","category":"crypto"}' },
  { value: 'prediction-analytics', label: 'Statistiques globales prediction markets', group: 'Prediction markets', cost: 'Variable', example: '{}' },
  { value: 'prediction-market-signals', label: 'Signaux whales + smart money', group: 'Prediction markets', cost: 'Variable', example: '{}' },
  { value: 'prediction-volume', label: 'Volume et parts de marché par plateforme', group: 'Prediction markets', cost: 'Variable', example: '{}' },
  { value: 'prediction-search', label: 'Recherche globale marchés / événements / traders', group: 'Prediction markets', cost: 'Variable', example: '{"q":"bitcoin","limit":20,"view":"all"}' },
  { value: 'prediction-market', label: 'Détail d’un marché prédictif', group: 'Prediction markets', cost: '1', example: '{"slug":"market-slug"}' },
  { value: 'prediction-market-prices', label: 'Prix live des issues d’un marché', group: 'Prediction markets', cost: 'Variable', example: '{"slug":"market-slug"}' },
  { value: 'prediction-market-orderbook', label: 'Carnet d’ordres d’un marché', group: 'Prediction markets', cost: 'Variable', example: '{"slug":"market-slug"}' },
  { value: 'prediction-market-bars', label: 'Bougies d’un marché prédictif', group: 'Prediction markets', cost: 'Variable', example: '{"slug":"market-slug","interval":"1h"}' },
  { value: 'prediction-market-price-at', label: 'Probabilité à une date passée', group: 'Prediction markets', cost: 'Variable', example: '{"slug":"market-slug","timestamp":1798156800}' },
  { value: 'prediction-market-history', label: 'Historique des probabilités', group: 'Prediction markets', cost: 'Variable', example: '{"slug":"market-slug","range":"1m"}' },
  { value: 'prediction-market-cross-venue', label: 'Écart Polymarket / Kalshi', group: 'Prediction markets', cost: 'Variable', example: '{"slug":"market-slug"}' },
  { value: 'prediction-event', label: 'Détail d’un événement prédictif', group: 'Prediction markets', cost: 'Variable', example: '{"slug":"event-slug"}' },
  { value: 'prediction-event-cross-venue', label: 'Événement équivalent sur l’autre plateforme', group: 'Prediction markets', cost: 'Variable', example: '{"slug":"event-slug"}' },
  { value: 'prediction-traders', label: 'Classement des traders prédictifs', group: 'Prediction markets', cost: 'Variable', example: '{"limit":50,"sort":"pnl"}' },
  { value: 'prediction-traders-top', label: 'Meilleurs traders (tiers 1–2)', group: 'Prediction markets', cost: 'Variable', example: '{"limit":50}' },
  { value: 'prediction-trader', label: 'Profil et performance d’un trader', group: 'Prediction markets', cost: 'Variable', example: '{"address":"0x..."}' },
  { value: 'prediction-trader-positions', label: 'Positions ouvertes d’un trader', group: 'Prediction markets', cost: 'Variable', example: '{"address":"0x..."}' },
  { value: 'prediction-trader-trades', label: 'Historique des trades d’un trader', group: 'Prediction markets', cost: 'Variable', example: '{"address":"0x...","limit":50}' },
  { value: 'prediction-trader-activity', label: 'Activité on-chain d’un trader', group: 'Prediction markets', cost: 'Variable', example: '{"address":"0x...","limit":50}' },
  { value: 'prediction-trader-pnl', label: 'Historique PnL d’un trader', group: 'Prediction markets', cost: 'Variable', example: '{"address":"0x..."}' },
  { value: 'prediction-trader-category-stats', label: 'Statistiques par catégorie d’un trader', group: 'Prediction markets', cost: 'Variable', example: '{"address":"0x..."}' },
  { value: 'prediction-trader-trade-stats', label: 'Statistiques globales des trades', group: 'Prediction markets', cost: 'Variable', example: '{"address":"0x..."}' },
  { value: 'prediction-trader-score', label: 'Score composite d’un trader', group: 'Prediction markets', cost: 'Variable', example: '{"address":"0x..."}' },
  { value: 'prediction-volume-venue', label: 'Volume d’une plateforme prédictive', group: 'Prediction markets', cost: 'Variable', example: '{"venue":"polymarket"}' },
  { value: 'news-type', label: 'Actualités filtrées par type', group: 'Actualités', cost: '1', example: '{"type":"trending","limit":30}' },
  { value: 'news-item', label: 'Article CoinStats par identifiant', group: 'Actualités', cost: '1', example: '{"id":"article-id"}' },
  { value: 'news-sources', label: 'Liste des sources d’actualités', group: 'Actualités', cost: '1', example: '{}' },
  { value: 'news', label: 'Flux d’actualités crypto CoinStats', group: 'Actualités', cost: '5', example: '{"limit":50}' },
];

function pretty(value: unknown): string {
  try { return JSON.stringify(value, null, 2); } catch { return String(value); }
}

export function CoinStatsLabPanel() {
  const [action, setAction] = useState<CoinStatsLabAction>('coins');
  const [paramsText, setParamsText] = useState(ACTIONS[0].example);
  const [result, setResult] = useState<CoinStatsLabResponse | null>(null);
  const [usageData, setUsageData] = useState<CoinStatsLabResponse | null>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const selected = useMemo(() => ACTIONS.find(item => item.value === action) || ACTIONS[0], [action]);
  const groups = useMemo(() => Array.from(new Set(ACTIONS.map(item => item.group))), []);

  const run = async () => {
    let params: Record<string, string | number | boolean>;
    try {
      const parsed = JSON.parse(paramsText || '{}');
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) throw new Error('Objet JSON attendu.');
      params = parsed;
    } catch (e: any) {
      setError(e?.message || 'Paramètres JSON invalides.');
      return;
    }
    setLoading(true);
    setError('');
    try {
      setResult(await queryCoinStatsLab(action, params));
    } catch (e: any) {
      setResult(null);
      setError(e?.message || 'Requête CoinStats impossible.');
    } finally { setLoading(false); }
  };

  return (
    <section className="glass-panel rounded-xl p-4 sm:p-5 space-y-4">
      <button type="button" onClick={() => setExpanded(value => { const next = !value; if (next) void queryCoinStatsLab('usage').then(setUsageData).catch(() => setUsageData(null)); return next; })} className="w-full flex items-center justify-between gap-3 text-left">
        <span className="flex items-center gap-2 min-w-0">
          <span className="w-8 h-8 rounded-lg bg-orange-500/10 flex items-center justify-center shrink-0"><Database className="w-4 h-4 text-orange-500" /></span>
          <span className="min-w-0">
            <span className="block text-sm font-semibold text-slate-900 dark:text-white">CoinStats API Lab</span>
            <span className="block text-[11px] text-slate-500 dark:text-slate-400">Explorateur expérimental · endpoints en lecture seule · données brutes</span>
          </span>
        </span>
        {expanded ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
      </button>
      {expanded && <>
        <div className="grid grid-cols-1 md:grid-cols-[minmax(0,1fr)_auto] gap-3">
          <label className="text-xs text-slate-500 dark:text-slate-400">
            Fonction CoinStats
            <select value={action} onChange={event => {
              const next = ACTIONS.find(item => item.value === event.target.value) || ACTIONS[0];
              setAction(next.value); setParamsText(next.example); setResult(null); setError('');
            }} className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-white">
              {groups.map(group => <optgroup key={group} label={group}>
                {ACTIONS.filter(item => item.group === group).map(item => <option key={item.value} value={item.value}>{item.label}</option>)}
              </optgroup>)}
            </select>
          </label>
          <div className="flex items-end">
            <span className="rounded-lg border border-orange-500/30 bg-orange-500/5 px-3 py-2 text-xs text-orange-600 dark:text-orange-300">Coût indicatif : {selected.cost} crédits</span>
          </div>
        </div>
        <label className="block text-xs text-slate-500 dark:text-slate-400">
          Paramètres JSON
          <textarea value={paramsText} onChange={event => setParamsText(event.target.value)} rows={4} spellCheck={false} className="mt-1 w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 py-2 font-mono text-xs text-slate-900 dark:text-slate-100" />
        </label>
        <div className="flex flex-wrap items-center justify-between gap-2">
          <p className="text-[10px] text-slate-500 dark:text-slate-400">Les paramètres suivent la documentation CoinStats. Les appels coûteux (Hexens 5 000 crédits, DeFi 400, NFT / Ordinals 40–200) ne partent que lorsque tu cliques. <a href="https://coinstats.app/api-docs/api-docs" target="_blank" rel="noreferrer" className="underline">Documentation officielle</a>.</p>
          <button type="button" onClick={() => void run()} disabled={loading} className="inline-flex items-center gap-2 rounded-lg bg-orange-600 hover:bg-orange-500 disabled:opacity-50 px-3 py-2 text-xs font-medium text-white">
            <RefreshCw className={`w-3.5 h-3.5 ${loading ? 'animate-spin' : ''}`} /> {loading ? 'Requête en cours…' : 'Exécuter'}
          </button>
        </div>
        {error && <p role="alert" className="text-xs text-rose-500">{error}</p>}
        {result && <div className="space-y-2">
          <div className="flex items-center justify-between gap-2 text-[10px] text-slate-500 dark:text-slate-400">
            <span className="inline-flex items-center gap-1"><Activity className="w-3 h-3" /> {result.action} · {result.cached ? 'cache' : 'réponse live'}</span>
            <span>{new Date(result.fetchedAt).toLocaleString('fr-FR')}</span>
          </div>
          <pre className="max-h-[520px] overflow-auto rounded-lg bg-slate-950 text-slate-100 p-3 text-[11px] leading-relaxed"><code>{pretty(result.data)}</code></pre>
        </div>}
      </>}
    </section>
  );
}
