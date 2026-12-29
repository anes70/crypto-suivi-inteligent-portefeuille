import express from 'express';
import type { Request } from 'express';
import path from 'path';
import { fileURLToPath } from 'url';
import dotenv from 'dotenv';

import { isValidEvmAddress, isValidSolanaAddress } from './src/utils/validators';
import { normalizeOhlcvRows } from './src/utils/ohlcv';
import { formatUnits, parseRawTokenAmount } from './src/utils/units';
import { findPreviousCompletedDailyClose } from './src/services/pnl/historicalPrice';
import { calculateInboundCostBasisEstimate } from './src/services/pnl/inboundCostBasis';
import { isExternalInboundTransfer } from './src/services/pnl/transferClassification';
import { chartPoolCandidates, geckoTokenPrice, pairsPricingToken, pickChartPool } from './src/services/onchain/poolSelection';
import { getUsableDexPairPrice, selectBestDexPairs } from './src/services/portfolio/dexscreenerPairSelection';
import { mergeCoinStatsWalletBalances } from './src/services/portfolio/coinstatsMerge';
import { parseSolanaTokenAmount, solanaTokenAmountProblem } from './src/services/portfolio/solanaTokenAmount';
import type { ChainFetchResult } from './src/types/chain';
import { getDecryptedProviderKey, serverKeysAllowed } from './api/keys';
import authHandler from './api/auth';
import keysHandler from './api/keys';
import { fetchCoinGecko } from './server/coingeckoClient';
import {
  getGroqApiKey,
  handleAnalyzeRequest,
} from './server/analyzeRoute';

dotenv.config();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const BASE_PUBLIC_RPC = 'https://mainnet.base.org';
const SOLANA_PUBLIC_RPC = 'https://api.mainnet-beta.solana.com';
const ROBINHOOD_ALCHEMY_BASE_URL = (
  process.env.ROBINHOOD_RPC_URL || 'https://robinhood-mainnet.g.alchemy.com/v2'
).replace(/\/+$/, '');
const ROBINHOOD_EXPLORER_API = 'https://robinhoodchain.blockscout.com/api/v2';
const WETH_BASE = '0x4200000000000000000000000000000000000006';
const WSOL_MINT = 'So11111111111111111111111111111111111111112';

interface KnownErc20Token {
  address: string;
  symbol: string;
  name: string;
  decimals: number;
}

const CORE_BASE_TOKENS: KnownErc20Token[] = [
  { address: '0x833589fCD6eDb6E08f4c7C32D4f71b54bdA02913', symbol: 'USDC', name: 'USD Coin', decimals: 6 },
  { address: '0xd9aAEc86B65D86f6A7B5B1b0c42FFA531710b6CA', symbol: 'USDbC', name: 'USD Base Coin', decimals: 6 },
  { address: '0x4200000000000000000000000000000000000006', symbol: 'WETH', name: 'Wrapped Ether', decimals: 18 },
  { address: '0xcbB7C0000aB88B473b1f5aFd9ef808440eed33Bf', symbol: 'cbBTC', name: 'Coinbase Wrapped BTC', decimals: 8 },
  { address: '0x2Ae3F1Ec7F1F5012CFEab0185bfc7aa3cf0DEc22', symbol: 'cbETH', name: 'Coinbase Wrapped Staked ETH', decimals: 18 },
  { address: '0x940181a94A35A4569E4529A3CDfB74e38FD98631', symbol: 'AERO', name: 'Aerodrome Finance', decimals: 18 },
  { address: '0x50c5725949A6F0c72E6C4a641F24049A917DB0Cb', symbol: 'DAI', name: 'Dai Stablecoin', decimals: 18 },
  { address: '0x60a3E35Cc302bFA44Cb288Bc5a4F316Fdb1adb42', symbol: 'EURC', name: 'Euro Coin', decimals: 6 },
  { address: '0x532f27101965dd16442E59d40670FaF5eBB142E4', symbol: 'BRETT', name: 'Brett', decimals: 18 },
  { address: '0x4ed4E862860beD51a9570b96d89aF5E1B0Efefed', symbol: 'DEGEN', name: 'Degen', decimals: 18 },
  { address: '0xAC1Bd2486aAf3B5C0fc3Fd868558b082a531B2B4', symbol: 'TOSHI', name: 'Toshi', decimals: 18 },
  { address: '0x0b3e328455c4059EEb9e3f84b5543F74E24e7E1b', symbol: 'VIRTUAL', name: 'Virtual Protocol', decimals: 18 },
  { address: '0xA88594D404727625A9437C3f886C7643872296AE', symbol: 'WELL', name: 'Moonwell', decimals: 18 },
  { address: '0xB1a03EdA10342529bBF8EB700a06C60441fEf25d', symbol: 'MIGGLES', name: 'Mister Miggles', decimals: 18 },
];

interface CachedPriceEntry {
  timestamp: number;
  data: Record<string, DexPriceResult>;
}

interface DexPriceResult {
  address: string;
  priceUsd: number | null;
  priceChange24h: number | null;
  liquidityUsd: number | null;
  fdv: number | null;
  symbol?: string;
  name?: string;
  imageUrl?: string;
  pairUrl?: string;
  dexId?: string;
}

const priceCache = new Map<string, CachedPriceEntry>();
const PRICE_CACHE_TTL_MS = 25_000;

type RequestHeaders = Pick<Request, 'headers'>;

function getAlchemyKey(req?: RequestHeaders): string {
  return (
    (req ? getDecryptedProviderKey(req, 'alchemy') : null) ||
    (serverKeysAllowed(req) ? process.env.ALCHEMY_API_KEY : '') ||
    ''
  ).trim();
}

function getRobinhoodAlchemyKey(req?: RequestHeaders): string {
  return (
    (req ? getDecryptedProviderKey(req, 'robinhood_alchemy') : null) ||
    (serverKeysAllowed(req) ? process.env.ROBINHOOD_ALCHEMY_API_KEY : '') ||
    ''
  ).trim();
}

function getHeliusKey(req?: RequestHeaders): string {
  return (
    (req ? getDecryptedProviderKey(req, 'helius') : null) ||
    (serverKeysAllowed(req) ? process.env.HELIUS_API_KEY : '') ||
    ''
  ).trim();
}

type CoinStatsWalletChain = 'base' | 'solana' | 'robinhood';

function coinStatsConnectionId(chain: CoinStatsWalletChain): string {
  if (chain === 'base') return 'base-wallet';
  if (chain === 'robinhood') return 'robinhood-wallet';
  return 'solana';
}

function amountToRawUnits(amount: number, decimals: number): string {
  const fixed = amount.toFixed(decimals);
  const [whole, fraction = ''] = fixed.split('.');
  return (BigInt(whole) * (10n ** BigInt(decimals)) +
    BigInt((fraction.padEnd(decimals, '0').slice(0, decimals) || '0'))).toString();
}

/**
 * CoinStats is the primary indexed data layer for wallet balances.
 * The API can return either a flat token array or grouped { balances } rows;
 * normalize both shapes before handing data to the existing portfolio engine.
 */
const coinStatsBalanceCache = new Map<string, { timestamp: number; data: any }>();
const COINSTATS_BALANCE_CACHE_TTL_MS = 60_000;

async function fetchCoinStatsWalletBalances(
  req: RequestHeaders,
  address: string,
  chain: CoinStatsWalletChain
): Promise<any | null> {
  const apiKey = getDecryptedProviderKey(req, 'coinstats');
  if (!apiKey) return null;
  const cacheKey = `${chain}:${address}`;
  const cached = coinStatsBalanceCache.get(cacheKey);
  if (cached && Date.now() - cached.timestamp < COINSTATS_BALANCE_CACHE_TTL_MS) {
    return { ...cached.data, cached: true };
  }

  try {
    const url = new URL('https://api.coinstats.app/v1/wallet/balance');
    url.searchParams.set('address', address);
    url.searchParams.set('connectionId', coinStatsConnectionId(chain));
    const response = await fetch(url, {
      headers: { Accept: 'application/json', 'X-API-KEY': apiKey },
      signal: AbortSignal.timeout(20_000),
    });
    if (!response.ok) {
      const body = await response.text().catch(() => '');
      console.warn('CoinStats wallet balance failed:', chain, response.status, body.slice(0, 300));
      const status = response.status === 429 ? 'rate-limited'
        : response.status === 401 || response.status === 403 ? 'unauthorized' : 'unavailable';
      const warning = status === 'rate-limited'
        ? 'Quota ou limite de requêtes CoinStats atteint ; le fournisseur de secours a été utilisé.'
        : status === 'unauthorized'
          ? 'CoinStats a refusé la clé API ; le fournisseur de secours a été utilisé.'
          : `CoinStats est indisponible (HTTP ${response.status}) ; le fournisseur de secours a été utilisé.`;
      return { chain, address, source: 'unavailable', apiKeyMissing: false, apiKeyName: null, tokens: [], coinstatsStatus: status, coinstatsWarning: warning };
    }

    const payload: any = await response.json();
    const groups: any[] = Array.isArray(payload)
      ? payload
      : Array.isArray(payload?.result)
        ? payload.result
        : Array.isArray(payload?.balances)
          ? [payload]
          : [];
    const records = groups.flatMap((group) =>
      Array.isArray(group?.balances) ? group.balances : [group]
    );

    const nativeMint = chain === 'solana' ? WSOL_MINT : WETH_BASE.toLowerCase();
    const nativeSymbols = chain === 'solana' ? new Set(['SOL']) : new Set(['ETH']);
    const tokens: any[] = [];
    const seen = new Set<string>();
    let skippedWithoutContract = 0;

    for (const record of records) {
      if (!record || typeof record !== 'object') continue;
      const amount = typeof record.amount === 'number' ? record.amount : Number(record.amount);
      if (!Number.isFinite(amount) || amount <= 0) continue;

      const symbol = typeof record.symbol === 'string' ? record.symbol.trim().slice(0, 40) : 'TOKEN';
      const name = typeof record.name === 'string' ? record.name.trim().slice(0, 100) : symbol;
      const rawContract = record.contractAddress || record.mint || record.tokenAddress;
      const isNative = !rawContract && nativeSymbols.has(symbol.toUpperCase());
      if (!isNative && typeof rawContract !== 'string') {
        skippedWithoutContract += 1;
        continue;
      }

      const tokenAddress = isNative ? nativeMint : String(rawContract).trim();
      const validAddress = chain === 'solana'
        ? isValidSolanaAddress(tokenAddress)
        : isValidEvmAddress(tokenAddress);
      if (!validAddress) {
        skippedWithoutContract += 1;
        continue;
      }

      const decimalsValue = Number(record.decimals);
      const decimals = isNative
        ? (chain === 'solana' ? 9 : 18)
        : Number.isInteger(decimalsValue) && decimalsValue >= 0 && decimalsValue <= 36
          ? decimalsValue
          : null;
      if (decimals === null) {
        skippedWithoutContract += 1;
        continue;
      }

      const key = `${tokenAddress.toLowerCase()}:${isNative ? 'native' : 'token'}`;
      if (seen.has(key)) continue;
      seen.add(key);

      const priceUsd = typeof record.price === 'number' && Number.isFinite(record.price) && record.price > 0
        ? record.price
        : undefined;
      const priceChange24h = typeof record.pCh24h === 'number' && Number.isFinite(record.pCh24h) && record.pCh24h > -100
        ? record.pCh24h
        : undefined;
      tokens.push({
        address: tokenAddress,
        symbol,
        name,
        decimals,
        balance: amount,
        rawBalance: amountToRawUnits(amount, decimals),
        isNative,
        ...(typeof record.imgUrl === 'string' ? { logoUrl: record.imgUrl } : {}),
        ...(priceUsd !== undefined ? { priceUsd, priceSource: 'coinstats' as const } : {}),
        ...(priceChange24h !== undefined ? { priceChange24h } : {}),
      });
    }

    const result = {
      chain,
      address,
      source: 'coinstats',
      apiKeyMissing: false,
      apiKeyName: null,
      tokens,
      coinstatsStatus: skippedWithoutContract > 0 ? 'partial' : 'ok',
      ...(skippedWithoutContract > 0
        ? { coinstatsWarning: `${skippedWithoutContract} actif(s) CoinStats n’ont pas pu être identifiés avec certitude ; ils ne sont pas ajoutés sans contrat fiable.` }
        : {}),
    };
    coinStatsBalanceCache.set(cacheKey, { timestamp: Date.now(), data: result });
    return result;
  } catch (error: any) {
    console.warn('CoinStats wallet balance request failed:', chain, error?.message || error);
    const warning = error?.name === 'TimeoutError'
      ? 'La requête CoinStats a expiré ; le fournisseur de secours a été utilisé.'
      : 'CoinStats n’a pas répondu ; le fournisseur de secours a été utilisé.';
    return { chain, address, source: 'unavailable', apiKeyMissing: false, apiKeyName: null, tokens: [], coinstatsStatus: 'unavailable', coinstatsWarning: warning };
  }
}

function getBasescanKey(req?: RequestHeaders): string {
  return (
    (req ? getDecryptedProviderKey(req, 'basescan') : null) ||
    (serverKeysAllowed(req) ? process.env.BASESCAN_API_KEY : '') ||
    ''
  ).trim();
}

function normalizeActiveChain(raw: unknown): 'base' | 'solana' | 'robinhood' {
  if (raw === 'base') return 'base';
  if (raw === 'solana') return 'solana';
  if (raw === 'robinhood') return 'robinhood';
  throw new Error('Réseau non pris en charge.');
}

const socialCache = new Map<string, { timestamp: number; data: any }>();
const redditCache = new Map<string, { timestamp: number; posts: any[] }>();
const newsCache = new Map<string, { timestamp: number; data: any[] }>();
const SOCIAL_CACHE_TTL_MS = 180_000; // 3 minutes
const REDDIT_CACHE_TTL_MS = 6 * 60 * 60_000; // Keep the last successful public feed for up to 6 hours.

interface CryptoCompareArticle {
  id: string;
  title: string;
  body: string;
  source: string;
  url: string;
  imageUrl: string | null;
  publishedAt: number;
  categories: string;
}

function decodeHtmlEntities(input: string): string {
  return input
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, '$1')
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&#x27;|&apos;/g, "'")
    .replace(/&#(\d+);/g, (_m, dec) => {
      const code = Number(dec);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    })
    .replace(/&#x([0-9a-fA-F]+);/g, (_m, hex) => {
      const code = parseInt(hex, 16);
      return Number.isFinite(code) ? String.fromCharCode(code) : '';
    });
}

function summarizeBody(raw: string, maxLen = 220): string {
  const decoded = decodeHtmlEntities(raw);
  const cleaned = decoded.replace(/<[^>]+>/g, ' ').replace(/\s+/g, ' ').trim();
  if (cleaned.length <= maxLen) return cleaned;
  return `${cleaned.slice(0, maxLen - 1).trimEnd()}…`;
}

function extractXmlTag(block: string, tag: string): string {
  const regex = new RegExp(`<${tag}(?:\\s+[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const match = block.match(regex);
  return match ? decodeHtmlEntities(match[1]).trim() : '';
}

function extractRssImage(block: string, rawDescription: string): string | null {
  const mediaMatch = block.match(/<media:content[^>]+url=["']([^"']+)["']/i);
  if (mediaMatch?.[1] && mediaMatch[1].startsWith('http')) {
    return decodeHtmlEntities(mediaMatch[1]);
  }
  const enclosureMatch = block.match(/<enclosure[^>]+url=["']([^"']+)["']/i);
  if (enclosureMatch?.[1] && enclosureMatch[1].startsWith('http')) {
    return decodeHtmlEntities(enclosureMatch[1]);
  }
  const imgMatch = rawDescription.match(/<img[^>]+src=["']([^"']+)["']/i);
  if (imgMatch?.[1] && imgMatch[1].startsWith('http')) {
    return decodeHtmlEntities(imgMatch[1]);
  }
  return null;
}

function parseRssFeed(xml: string, sourceName: string): CryptoCompareArticle[] {
  const articles: CryptoCompareArticle[] = [];
  const itemMatches = xml.match(/<item\b[^>]*>[\s\S]*?<\/item>/gi) || [];

  for (const itemXml of itemMatches) {
    const title = extractXmlTag(itemXml, 'title');
    const rawLink = extractXmlTag(itemXml, 'link');
    const guid = extractXmlTag(itemXml, 'guid');
    const url = rawLink.startsWith('http')
      ? rawLink
      : guid.startsWith('http')
        ? guid
        : '';
    if (!title || !url) continue;

    const descMatch = itemXml.match(/<description(?:\s+[^>]*)?>([\s\S]*?)<\/description>/i);
    const rawDesc = descMatch ? descMatch[1] : '';
    const pubDateStr = extractXmlTag(itemXml, 'pubDate');
    const parsedDate = pubDateStr ? Date.parse(pubDateStr) : NaN;

    const catMatches = [...itemXml.matchAll(/<category(?:\s+[^>]*)?>([\s\S]*?)<\/category>/gi)]
      .map((m) => decodeHtmlEntities(m[1]).trim())
      .filter(Boolean);

    articles.push({
      id: guid || url,
      title: title.replace(/\s+/g, ' ').trim(),
      body: summarizeBody(rawDesc),
      source: sourceName,
      url: url.replace(/\?utm_source=rss_feed[\s\S]*$/, ''),
      imageUrl: extractRssImage(itemXml, rawDesc),
      publishedAt: Number.isFinite(parsedDate) ? parsedDate : Date.now(),
      categories: catMatches.slice(0, 4).join('|'),
    });
  }

  return articles;
}

function normalizeCryptoCompareItem(item: any): CryptoCompareArticle | null {
  if (!item?.title || !item?.url) return null;
  const sourceName =
    item.source_info?.name ||
    (typeof item.source === 'string' && item.source.length > 0
      ? item.source
      : 'CryptoCompare');
  const rawImg = typeof item.imageurl === 'string' ? item.imageurl.trim() : '';
  const imageUrl =
    rawImg && rawImg.startsWith('http') && !rawImg.endsWith('/no-image.png')
      ? rawImg
      : null;

  return {
    id: String(item.id || item.guid || item.url),
    title: String(item.title).trim(),
    body: summarizeBody(String(item.body || '')),
    source: String(sourceName).trim(),
    url: String(item.url),
    imageUrl,
    publishedAt: Number(item.published_on || 0) * 1000 || Date.now(),
    categories: String(item.categories || ''),
  };
}

function normalizeCoinStatsNews(items: unknown): CryptoCompareArticle[] {
  if (!Array.isArray(items)) return [];
  return items.flatMap((item: any) => {
    const url = typeof item?.link === 'string' ? item.link : '';
    if (!item?.title || !url.startsWith('https://')) return [];
    const image = typeof item.imgUrl === 'string' && item.imgUrl.startsWith('https://') ? item.imgUrl : null;
    return [{
      id: `coinstats-${item.id || url}`,
      title: String(item.title).trim(),
      body: summarizeBody(String(item.description || '')),
      source: String(item.source || 'CoinStats').trim(),
      url,
      imageUrl: image,
      publishedAt: Number(item.feedDate) || Date.now(),
      categories: '',
    }];
  });
}

function matchesTokenKeyword(
  article: CryptoCompareArticle,
  symbol: string,
  name: string
): boolean {
  const cleanTicker = symbol.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const cleanName = name
    .replace(/\([^)]*\)/g, '')
    .replace(/[^a-zA-Z0-9\s-]/g, '')
    .trim()
    .toLowerCase();

  const haystack = `${article.title} ${article.body} ${article.categories}`.toLowerCase();
  const catTokens = article.categories
    .toUpperCase()
    .split('|')
    .map((c) => c.trim())
    .filter(Boolean);

  if (cleanTicker) {
    if (catTokens.includes(cleanTicker)) return true;
    const escapedTicker = cleanTicker.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const tickerRegex = new RegExp(`(?:^|[^a-z0-9])${escapedTicker}(?:$|[^a-z0-9])`, 'i');
    if (tickerRegex.test(`${article.title} ${article.body}`)) return true;
  }

  if (cleanName && cleanName.length >= 3) {
    const genericWords = new Set(['token', 'coin', 'protocol', 'network', 'finance', 'wrapped']);
    if (!genericWords.has(cleanName) && haystack.includes(cleanName)) {
      return true;
    }
  }

  return false;
}

const PUBLIC_RSS_FEEDS: Array<{ source: string; url: string }> = [
  { source: 'CoinDesk', url: 'https://www.coindesk.com/arc/outboundfeeds/rss/' },
  { source: 'CoinTelegraph', url: 'https://cointelegraph.com/rss' },
  { source: 'Decrypt', url: 'https://decrypt.co/feed' },
];

let coinStatsNewsCache: { timestamp: number; data: CryptoCompareArticle[] } | null = null;

/** Actualités CoinStats (5 crédits par appel, gardées 10 minutes), filtrées sur l'actif. */
async function fetchCoinStatsNews(apiKey: string, symbol: string, name: string): Promise<CryptoCompareArticle[]> {
  if (!coinStatsNewsCache || Date.now() - coinStatsNewsCache.timestamp >= 10 * 60_000) {
    const response = await fetch('https://api.coinstats.app/v1/news?limit=100', {
      headers: { Accept: 'application/json', 'X-API-KEY': apiKey },
      signal: AbortSignal.timeout(8_000),
    });
    if (!response.ok) return [];
    const payload: any = await response.json();
    coinStatsNewsCache = { timestamp: Date.now(), data: normalizeCoinStatsNews(payload?.result) };
  }
  return coinStatsNewsCache.data.filter((article) => matchesTokenKeyword(article, symbol, name));
}

async function fetchCryptoCompareNews(params: {
  symbol?: string;
  name?: string;
  categories?: string;
  limit?: number;
  force?: boolean;
}): Promise<CryptoCompareArticle[]> {
  const symbol = (params.symbol || '').trim();
  const name = (params.name || '').trim();
  const cleanTicker = symbol.replace(/[^a-zA-Z0-9]/g, '').toUpperCase();
  const requestedCategories = (params.categories || '').trim();
  const limit = Math.min(30, Math.max(1, params.limit ?? 15));
  const cacheKey = `news:${cleanTicker}:${name.toLowerCase()}:${requestedCategories.toUpperCase()}:${limit}`;

  if (!params.force) {
    const cached = newsCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < SOCIAL_CACHE_TTL_MS) {
      return cached.data;
    }
  }

  const ccUrls: string[] = ['https://min-api.cryptocompare.com/data/v2/news/?lang=EN'];
  const catParam = requestedCategories || cleanTicker;
  if (catParam) {
    ccUrls.push(
      `https://min-api.cryptocompare.com/data/v2/news/?lang=EN&categories=${encodeURIComponent(catParam)}`
    );
  }

  const ccResults = await Promise.allSettled(
    ccUrls.map((u) =>
      fetch(u, { headers: { Accept: 'application/json' } }).then((r) =>
        r.ok ? r.json() : null
      )
    )
  );

  const byId = new Map<string, CryptoCompareArticle>();
  const categoryMatchedIds = new Set<string>();

  ccResults.forEach((res, idx) => {
    if (res.status !== 'fulfilled' || !res.value) return;
    const rawList: any[] = Array.isArray(res.value?.Data) ? res.value.Data : [];
    for (const raw of rawList) {
      const normalized = normalizeCryptoCompareItem(raw);
      if (!normalized) continue;
      if (!byId.has(normalized.id)) {
        byId.set(normalized.id, normalized);
      }
      if (idx === 1) {
        categoryMatchedIds.add(normalized.id);
      }
    }
  });

  // If CryptoCompare public endpoint is gated or returned empty, fetch zero-key public RSS feeds (CoinDesk, CoinTelegraph, Decrypt)
  if (byId.size === 0) {
    const rssResults = await Promise.allSettled(
      PUBLIC_RSS_FEEDS.map(async (feed) => {
        const res = await fetch(feed.url, {
          headers: {
            Accept: 'application/rss+xml, application/xml, text/xml',
            'User-Agent': 'MeridianWeb3Portfolio/1.0 (read-only news reader)',
          },
        });
        if (!res.ok) return [];
        const xml = await res.text();
        return parseRssFeed(xml, feed.source);
      })
    );

    for (const res of rssResults) {
      if (res.status !== 'fulfilled') continue;
      for (const article of res.value) {
        if (!byId.has(article.id)) {
          byId.set(article.id, article);
        }
      }
    }
  }

  const allArticles = Array.from(byId.values()).sort(
    (a, b) => b.publishedAt - a.publishedAt
  );

  let filtered: CryptoCompareArticle[];
  if (symbol || name) {
    filtered = allArticles.filter(
      (a) => categoryMatchedIds.has(a.id) || matchesTokenKeyword(a, symbol, name)
    );
  } else {
    filtered = allArticles;
  }

  const finalArticles = filtered.slice(0, limit);
  newsCache.set(cacheKey, { timestamp: Date.now(), data: finalArticles });
  return finalArticles;
}

function encodeErc20BalanceOf(address: string): string {
  const cleanAddr = address.toLowerCase().replace(/^0x/, '').padStart(64, '0');
  return `0x70a08231${cleanAddr}`;
}

function decodeUint256Hex(hex: string | undefined | null): bigint {
  if (!hex || hex === '0x' || hex === '0x0') return 0n;
  try {
    return BigInt(hex);
  } catch {
    return 0n;
  }
}

function decodeAbiString(hex: string | undefined | null): string {
  if (!hex || hex === '0x' || hex.length < 66) return '';
  try {
    const raw = hex.slice(2);
    // Dynamic string (offset + length + data)
    if (raw.length >= 128) {
      const lengthHex = raw.slice(64, 128);
      const byteLength = Number(BigInt('0x' + lengthHex));
      if (byteLength > 0 && byteLength < 256) {
        const strHex = raw.slice(128, 128 + byteLength * 2);
        return Buffer.from(strHex, 'hex').toString('utf8').replace(/\0/g, '').trim();
      }
    }
    // Fixed bytes32 fallback (e.g. MKR-style)
    return Buffer.from(raw.slice(0, 64), 'hex').toString('utf8').replace(/\0/g, '').trim();
  } catch {
    return '';
  }
}

async function fetchAlchemyTokenMetadata(
  rpcUrl: string,
  contractAddresses: string[]
): Promise<Map<string, { decimals: number; symbol?: string; name?: string; logo?: string }>> {
  const metadata = new Map<string, { decimals: number; symbol?: string; name?: string; logo?: string }>();
  const chunkSize = 50;

  for (let offset = 0; offset < contractAddresses.length; offset += chunkSize) {
    const chunk = contractAddresses.slice(offset, offset + chunkSize);
    const requests = chunk.map((address, index) => ({
      jsonrpc: '2.0',
      id: index + 1,
      method: 'alchemy_getTokenMetadata',
      params: [address],
    }));

    try {
      const response = await rpcFetch(rpcUrl, requests);
      if (!Array.isArray(response)) continue;
      const byId = new Map<number, any>(
        response.filter((item: any) => Number.isInteger(item?.id)).map((item: any): [number, any] => [item.id, item])
      );

      chunk.forEach((address, index) => {
        const item = byId.get(index + 1);
        const result = item?.result;
        const decimals = result?.decimals;
        if (
          item?.error ||
          !Number.isInteger(decimals) ||
          decimals < 0 ||
          decimals > 36
        ) {
          return;
        }

        metadata.set(address.toLowerCase(), {
          decimals,
          symbol: typeof result.symbol === 'string' ? result.symbol : undefined,
          name: typeof result.name === 'string' ? result.name : undefined,
          logo: typeof result.logo === 'string' ? result.logo : undefined,
        });
      });
    } catch {
      // A failed metadata batch is reported to the caller; never guess token decimals.
    }
  }

  return metadata;
}

async function rpcFetch(url: string, payload: unknown, timeoutMs = 12_000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const response = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
    if (!response.ok) {
      const errText = await response.text().catch(() => '');
      throw new Error(`RPC HTTP ${response.status}: ${errText.slice(0, 180)}`);
    }
    return await response.json();
  } finally {
    clearTimeout(timer);
  }
}

interface DexPriceFetchResult {
  prices: Record<string, DexPriceResult>;
  fetchedAt: number;
  cacheHit: boolean;
}

async function fetchDexScreenerPrices(
  chain: 'base' | 'solana' | 'robinhood',
  addresses: string[],
  force = false
): Promise<DexPriceFetchResult> {
  const isEvm = chain !== 'solana';
  const uniqueAddresses = Array.from(
    new Set(
      addresses
        .map((a) => (isEvm ? a.toLowerCase() : a.trim()))
        .filter(Boolean)
    )
  );

  if (uniqueAddresses.length === 0) {
    return { prices: {}, fetchedAt: Date.now(), cacheHit: false };
  }

  const cacheKey = `${chain}:${uniqueAddresses.slice().sort().join(',')}`;
  if (!force) {
    const cached = priceCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < PRICE_CACHE_TTL_MS) {
      return { prices: cached.data, fetchedAt: cached.timestamp, cacheHit: true };
    }
  }

  const results: Record<string, DexPriceResult> = {};
  const chunkSize = 30;

  for (let i = 0; i < uniqueAddresses.length; i += chunkSize) {
    const chunk = uniqueAddresses.slice(i, i + chunkSize);
    const joined = chunk.join(',');

    let pairs: any[] = [];
    try {
      const v1Res = await fetch(`https://api.dexscreener.com/tokens/v1/${chain}/${joined}`, {
        headers: { Accept: 'application/json' },
      });
      if (v1Res.ok) {
        const data = await v1Res.json();
        if (Array.isArray(data)) {
          pairs = data;
        } else if (Array.isArray(data?.pairs)) {
          pairs = data.pairs;
        }
      }
    } catch {
      // fallback below
    }

    if (pairs.length === 0) {
      try {
        const legacyRes = await fetch(`https://api.dexscreener.com/latest/dex/tokens/${joined}`, {
          headers: { Accept: 'application/json' },
        });
        if (legacyRes.ok) {
          const legacyData = await legacyRes.json();
          if (Array.isArray(legacyData?.pairs)) {
            pairs = legacyData.pairs;
          }
        }
      } catch {
        // leave empty for this chunk
      }
    }

    // DexScreener's priceUsd is the base-token price, not the quote-token price.
    // Select the deepest valid market, and never trust a price from a zero-liquidity pool.
    const bestPairByAddress = selectBestDexPairs(chain, chunk, pairs);

    for (const addr of chunk) {
      const pair = bestPairByAddress.get(addr);
      if (pair) {
        const parsedPrice = getUsableDexPairPrice(pair);
        const parsedChange = Number((pair as any).priceChange?.h24);
        const rawLiquidity = (pair as any).liquidity?.usd;
        const parsedLiquidity = Number(rawLiquidity);
        const rawFdv = (pair as any).fdv;
        const parsedFdv = Number(rawFdv);
        results[addr] = {
          address: addr,
          priceUsd: parsedPrice,
          priceChange24h:
            (pair as any).priceChange?.h24 !== undefined &&
            (pair as any).priceChange?.h24 !== null &&
            (pair as any).priceChange?.h24 !== '' &&
            Number.isFinite(parsedChange) &&
            parsedChange > -100
              ? parsedChange
              : null,
          liquidityUsd:
            rawLiquidity !== undefined &&
            rawLiquidity !== null &&
            rawLiquidity !== '' &&
            Number.isFinite(parsedLiquidity) &&
            parsedLiquidity >= 0
              ? parsedLiquidity
              : null,
          fdv:
            rawFdv !== undefined &&
            rawFdv !== null &&
            rawFdv !== '' &&
            Number.isFinite(parsedFdv) &&
            parsedFdv >= 0
              ? parsedFdv
              : null,
          symbol: typeof pair.baseToken?.symbol === 'string' ? pair.baseToken.symbol : undefined,
          name: typeof pair.baseToken?.name === 'string' ? pair.baseToken.name : undefined,
          imageUrl: typeof pair.info?.imageUrl === 'string' ? pair.info.imageUrl : undefined,
          pairUrl: typeof pair.url === 'string' ? pair.url : undefined,
          dexId: typeof pair.dexId === 'string' ? pair.dexId : undefined,
        };
      } else {
        results[addr] = {
          address: addr,
          priceUsd: null,
          priceChange24h: null,
          liquidityUsd: null,
          fdv: null,
        };
      }
    }
  }

  // Native ETH on Robinhood Chain uses live ETH market price if DexScreener has no Robinhood-specific WETH pool yet
  const wethLower = WETH_BASE.toLowerCase();
  if (
    chain === 'robinhood' &&
    results[wethLower] &&
    results[wethLower].priceUsd === null
  ) {
    try {
      const ethRef = await fetchDexScreenerPrices('base', [wethLower], force);
      const referencePrice = ethRef.prices[wethLower]?.priceUsd;
      if (typeof referencePrice === 'number' && Number.isFinite(referencePrice) && referencePrice > 0) {
        results[wethLower] = {
          address: wethLower,
          symbol: 'ETH',
          name: 'Ether (Robinhood, prix de référence Base)',
          priceUsd: referencePrice,
          priceChange24h: ethRef.prices[wethLower]?.priceChange24h ?? null,
          // Base liquidity/FDV do not describe a Robinhood Chain pool.
          liquidityUsd: null,
          fdv: null,
        };
      }
    } catch {
      // ignore if reference lookup fails
    }
  }

  const fetchedAt = Date.now();
  priceCache.set(cacheKey, { timestamp: fetchedAt, data: results });
  return { prices: results, fetchedAt, cacheHit: false };
}

export async function createServerApp(options: { listen?: boolean } = {}) {
  const shouldListen = options.listen === true;
  const app = express();
  app.use(express.json({ limit: '1mb' }));

  // Keep the standalone Vercel auth/key functions available in local Express development too.
  app.all('/api/auth', (req, res) => authHandler(req as never, res as never));
  app.all('/api/keys', (req, res) => keysHandler(req as never, res as never));

  app.get('/api/config/status', (req, res) => {
    // This response depends on HttpOnly per-user API-key cookies; never let a browser or edge cache reuse it.
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('Vary', 'Cookie');
    const alchemyKey = getAlchemyKey(req);
    const robinhoodAlchemyKey = getRobinhoodAlchemyKey(req);
    const heliusKey = getHeliusKey(req);
    const groqKey = getDecryptedProviderKey(req, 'groq') || (serverKeysAllowed(req) ? getGroqApiKey() : '');
    const coingeckoKey = getDecryptedProviderKey(req, 'coingecko');
    const coinstatsKey = getDecryptedProviderKey(req, 'coinstats');
    const coinmarketcapKey = getDecryptedProviderKey(req, 'coinmarketcap');
    res.json({
      alchemyConfigured: alchemyKey.length > 0,
      robinhoodAlchemyConfigured: robinhoodAlchemyKey.length > 0,
      heliusConfigured: heliusKey.length > 0,
      basescanConfigured: getBasescanKey(req).length > 0,
      coingeckoConfigured: Boolean(coingeckoKey),
      coinstatsConfigured: Boolean(coinstatsKey),
      coinmarketcapConfigured: Boolean(coinmarketcapKey),
      groqConfigured: groqKey.length > 0,
      basePublicRpc: BASE_PUBLIC_RPC,
      solanaPublicRpc: SOLANA_PUBLIC_RPC,
      robinhoodRpcEndpoint: ROBINHOOD_ALCHEMY_BASE_URL,
      dexscreenerEnabled: true,
    });
  });

  app.post('/api/analyze', handleAnalyzeRequest);

  app.post('/api/chains/base/balances', async (req, res) => {
    let coinStatsResult: any = null;
    try {
      let missingMetadataCount = 0;
      const address = String(req.body?.address || '').trim();
      const customTokens: string[] = Array.isArray(req.body?.customTokens)
        ? req.body.customTokens.filter((t: unknown) => typeof t === 'string' && isValidEvmAddress(t))
        : [];

      if (!isValidEvmAddress(address)) {
        res.status(400).json({ error: 'Adresse Base EVM invalide (format 0x... attendu).' });
        return;
      }

      coinStatsResult = await fetchCoinStatsWalletBalances(req, address, 'base');

      const alchemyKey = getAlchemyKey(req);
      const usingAlchemy = alchemyKey.length > 0;
      const rpcUrl = usingAlchemy
        ? `https://base-mainnet.g.alchemy.com/v2/${alchemyKey}`
        : BASE_PUBLIC_RPC;

      // 1. Fetch Native ETH Balance
      const ethBalanceRes = await rpcFetch(rpcUrl, {
        jsonrpc: '2.0',
        id: 1,
        method: 'eth_getBalance',
        params: [address, 'latest'],
      });

      if (ethBalanceRes?.error || typeof ethBalanceRes?.result !== 'string') {
        throw new Error(ethBalanceRes?.error?.message || 'Réponse RPC Base invalide pour le solde ETH.');
      }
      const nativeRaw = decodeUint256Hex(ethBalanceRes.result);
      const nativeBalance = formatUnits(nativeRaw, 18);

      const tokens: Array<{
        address: string;
        symbol: string;
        name: string;
        decimals: number;
        balance: number;
        rawBalance: string;
        isNative: boolean;
        logoUrl?: string;
      }> = [];

      if (nativeBalance > 0) {
        tokens.push({
          address: WETH_BASE.toLowerCase(),
          symbol: 'ETH',
          name: 'Ether (Base)',
          decimals: 18,
          balance: nativeBalance,
          rawBalance: nativeRaw.toString(),
          isNative: true,
        });
      }

      if (usingAlchemy) {
        // Complete ERC-20 discovery via Alchemy Free API
        const tokenBalancesRes = await rpcFetch(rpcUrl, {
          jsonrpc: '2.0',
          id: 2,
          method: 'alchemy_getTokenBalances',
          params: [address, 'erc20'],
        });

        if (tokenBalancesRes?.error || !Array.isArray(tokenBalancesRes?.result?.tokenBalances)) {
          throw new Error(
            tokenBalancesRes?.error?.message || 'Réponse Alchemy invalide pour la découverte des tokens ERC-20.'
          );
        }
        const rawList: Array<{ contractAddress: string; tokenBalance: string }> =
          tokenBalancesRes.result.tokenBalances;

        const nonZeroContracts = rawList.filter(
          (item) => decodeUint256Hex(item.tokenBalance) > 0n
        );
        const metadataByAddress = await fetchAlchemyTokenMetadata(
          rpcUrl,
          nonZeroContracts.map((item) => item.contractAddress)
        );
        for (const item of nonZeroContracts) {
          const addressKey = item.contractAddress.toLowerCase();
          const meta = metadataByAddress.get(addressKey);
          if (!meta) {
            // Without decimals, converting raw token units would fabricate a balance.
            missingMetadataCount += 1;
            continue;
          }

          const raw = decodeUint256Hex(item.tokenBalance);
          const balance = formatUnits(raw, meta.decimals);
          if (balance > 0) {
            tokens.push({
              address: addressKey,
              symbol: meta.symbol || 'ERC20',
              name: meta.name || 'Unknown Token',
              decimals: meta.decimals,
              balance,
              rawBalance: raw.toString(),
              isNative: false,
              logoUrl: meta.logo,
            });
          }
        }
      } else {
        // Fallback: Public Base RPC (https://mainnet.base.org) for core Base tokens + user custom tokens
        const knownMap = new Map<string, KnownErc20Token>();
        for (const t of CORE_BASE_TOKENS) {
          knownMap.set(t.address.toLowerCase(), t);
        }
        for (const ct of customTokens) {
          const lower = ct.toLowerCase();
          if (!knownMap.has(lower)) {
            knownMap.set(lower, { address: ct, symbol: '', name: '', decimals: 18 });
          }
        }

        const candidateList = Array.from(knownMap.values());
        const callData = encodeErc20BalanceOf(address);
        const batch = candidateList.map((token, idx) => ({
          jsonrpc: '2.0',
          id: 10 + idx,
          method: 'eth_call',
          params: [{ to: token.address, data: callData }, 'latest'],
        }));

        const batchRes = await rpcFetch(rpcUrl, batch);
        const resArray = Array.isArray(batchRes) ? batchRes : [];

        const customNeedingMeta: KnownErc20Token[] = [];
        const customRawBalances = new Map<string, bigint>();

        for (let i = 0; i < candidateList.length; i++) {
          const token = candidateList[i];
          const itemRes = resArray.find((r: any) => r.id === 10 + i) ?? resArray[i];
          const raw = decodeUint256Hex(itemRes?.result);
          if (raw <= 0n) continue;

          if (!token.symbol) {
            customNeedingMeta.push(token);
            customRawBalances.set(token.address.toLowerCase(), raw);
          } else {
            const balance = formatUnits(raw, token.decimals);
            if (balance > 0) {
              tokens.push({
                address: token.address.toLowerCase(),
                symbol: token.symbol,
                name: token.name,
                decimals: token.decimals,
                balance,
                rawBalance: raw.toString(),
                isNative: false,
              });
            }
          }
        }

        // Fetch on-chain decimals/symbol/name for any custom contracts with >0 balance
        if (customNeedingMeta.length > 0) {
          const metaBatch: any[] = [];
          customNeedingMeta.forEach((t, idx) => {
            const baseId = 500 + idx * 3;
            metaBatch.push(
              { jsonrpc: '2.0', id: baseId, method: 'eth_call', params: [{ to: t.address, data: '0x313ce567' }, 'latest'] }, // decimals()
              { jsonrpc: '2.0', id: baseId + 1, method: 'eth_call', params: [{ to: t.address, data: '0x95d89b41' }, 'latest'] }, // symbol()
              { jsonrpc: '2.0', id: baseId + 2, method: 'eth_call', params: [{ to: t.address, data: '0x06fdde03' }, 'latest'] } // name()
            );
          });
          const metaRes = await rpcFetch(rpcUrl, metaBatch);
          const metaArr = Array.isArray(metaRes) ? metaRes : [];

          customNeedingMeta.forEach((t, idx) => {
            const baseId = 500 + idx * 3;
            const decHex = metaArr.find((r: any) => r.id === baseId)?.result;
            const symHex = metaArr.find((r: any) => r.id === baseId + 1)?.result;
            const nameHex = metaArr.find((r: any) => r.id === baseId + 2)?.result;
            const decimalsNum =
              typeof decHex === 'string' && /^0x[0-9a-f]+$/i.test(decHex)
                ? Number(decodeUint256Hex(decHex))
                : Number.NaN;
            if (!Number.isInteger(decimalsNum) || decimalsNum < 0 || decimalsNum > 36) {
              missingMetadataCount += 1;
              return;
            }
            const decimals = decimalsNum;
            const raw = customRawBalances.get(t.address.toLowerCase()) || 0n;
            const balance = formatUnits(raw, decimals);
            if (balance > 0) {
              tokens.push({
                address: t.address.toLowerCase(),
                symbol: decodeAbiString(symHex) || 'TOKEN',
                name: decodeAbiString(nameHex) || t.address,
                decimals,
                balance,
                rawBalance: raw.toString(),
                isNative: false,
              });
            }
          });
        }
      }

      const fallbackResult: ChainFetchResult = {
        chain: 'base' as const, address, source: usingAlchemy ? 'alchemy' : 'public-rpc',
        apiKeyMissing: !usingAlchemy, apiKeyName: !usingAlchemy ? 'ALCHEMY_API_KEY' : null,
        tokens,
        ...(missingMetadataCount > 0 ? { error: `${missingMetadataCount} token(s) ignoré(s) : métadonnées/decimals Alchemy indisponibles.` } : {}),
      };
      res.json(mergeCoinStatsWalletBalances(coinStatsResult, fallbackResult));
    } catch (error: any) {
      if (coinStatsResult) {
        const address = String(req.body?.address || '').trim();
        res.json(mergeCoinStatsWalletBalances(coinStatsResult, {
          chain: 'base' as const, address, source: 'unavailable', apiKeyMissing: false, apiKeyName: null,
          error: error?.message || 'Le fournisseur de secours Base est indisponible.', tokens: [],
        }));
        return;
      }
      res.status(502).json({ error: error?.message || 'Erreur lors de la lecture du portefeuille Base.' });
    }
  });

  app.post('/api/chains/robinhood/balances', async (req, res) => {
    let coinStatsResult: any = null;
    try {
      const address = String(req.body?.address || '').trim();
      const customTokens: string[] = Array.isArray(req.body?.customTokens)
        ? req.body.customTokens.filter((t: unknown) => typeof t === 'string' && isValidEvmAddress(t))
        : [];

      if (!isValidEvmAddress(address)) {
        res.status(400).json({ error: 'Adresse Robinhood EVM invalide (format 0x... attendu).' });
        return;
      }

      coinStatsResult = await fetchCoinStatsWalletBalances(req, address, 'robinhood');

      const robinhoodKey = getRobinhoodAlchemyKey(req);
      if (!robinhoodKey) {
        res.json(mergeCoinStatsWalletBalances(coinStatsResult, {
          chain: 'robinhood' as const, address, source: 'unavailable', apiKeyMissing: true,
          apiKeyName: 'ROBINHOOD_ALCHEMY_API_KEY',
          error: 'Clé API Alchemy Robinhood absente ; seules les données CoinStats sont disponibles.', tokens: [],
        }));
        return;
      }

      const rpcUrl = `${ROBINHOOD_ALCHEMY_BASE_URL}/${robinhoodKey}`;

      // 1. Fetch Native ETH Balance on Robinhood Chain
      const ethBalanceRes = await rpcFetch(rpcUrl, {
        jsonrpc: '2.0',
        id: 1,
        method: 'eth_getBalance',
        params: [address, 'latest'],
      });

      if (ethBalanceRes?.error) {
        throw new Error(ethBalanceRes.error.message || 'Erreur RPC Alchemy Robinhood.');
      }

      const nativeRaw = decodeUint256Hex(ethBalanceRes?.result);
      const nativeBalance = formatUnits(nativeRaw, 18);

      const tokens: Array<{
        address: string;
        symbol: string;
        name: string;
        decimals: number;
        balance: number;
        rawBalance: string;
        isNative: boolean;
        logoUrl?: string;
      }> = [];

      if (nativeBalance > 0) {
        tokens.push({
          address: WETH_BASE.toLowerCase(),
          symbol: 'ETH',
          name: 'Ether (Robinhood)',
          decimals: 18,
          balance: nativeBalance,
          rawBalance: nativeRaw.toString(),
          isNative: true,
        });
      }

      // 2. Discover ERC-20 tokens via Alchemy Token API
      let alchemyTokenSuccess = false;
      let missingMetadataCount = 0;
      try {
        const tokenBalancesRes = await rpcFetch(rpcUrl, {
          jsonrpc: '2.0',
          id: 2,
          method: 'alchemy_getTokenBalances',
          params: [address, 'erc20'],
        });

        if (tokenBalancesRes?.result && Array.isArray(tokenBalancesRes.result.tokenBalances)) {
          alchemyTokenSuccess = true;
          const rawList: Array<{ contractAddress: string; tokenBalance: string }> =
            tokenBalancesRes.result.tokenBalances;

          const nonZeroContracts = rawList.filter(
            (item) => decodeUint256Hex(item.tokenBalance) > 0n
          );
          const metadataByAddress = await fetchAlchemyTokenMetadata(
            rpcUrl,
            nonZeroContracts.map((item) => item.contractAddress)
          );

          for (const item of nonZeroContracts) {
            const addressKey = item.contractAddress.toLowerCase();
            const meta = metadataByAddress.get(addressKey);
            if (!meta) {
              missingMetadataCount += 1;
              continue;
            }

            const raw = decodeUint256Hex(item.tokenBalance);
            const balance = formatUnits(raw, meta.decimals);
            if (balance > 0) {
              tokens.push({
                address: addressKey,
                symbol: meta.symbol || 'ERC20',
                name: meta.name || 'Robinhood Token',
                decimals: meta.decimals,
                balance,
                rawBalance: raw.toString(),
                isNative: false,
                logoUrl: meta.logo,
              });
            }
          }
        }
      } catch {
        // Fall through to custom token eth_call / Blockscout token check if Alchemy token endpoint is unavailable
      }

      // Fallback check via Blockscout Robinhood or customTokens if alchemy_getTokenBalances returned unavailable
      if (!alchemyTokenSuccess && customTokens.length > 0) {
        const callData = encodeErc20BalanceOf(address);
        const batch = customTokens.map((addr, idx) => ({
          jsonrpc: '2.0',
          id: 200 + idx,
          method: 'eth_call',
          params: [{ to: addr, data: callData }, 'latest'],
        }));
        const batchRes = await rpcFetch(rpcUrl, batch).catch(() => []);
        const resArray = Array.isArray(batchRes) ? batchRes : [];
        const activeContracts = customTokens
          .map((addr, idx) => ({
            addr,
            raw: decodeUint256Hex((resArray.find((r: any) => r.id === 200 + idx) ?? resArray[idx])?.result),
          }))
          .filter((x) => x.raw > 0n);

        if (activeContracts.length > 0) {
          const metaBatch: any[] = [];
          activeContracts.forEach((t, idx) => {
            const baseId = 600 + idx * 3;
            metaBatch.push(
              { jsonrpc: '2.0', id: baseId, method: 'eth_call', params: [{ to: t.addr, data: '0x313ce567' }, 'latest'] },
              { jsonrpc: '2.0', id: baseId + 1, method: 'eth_call', params: [{ to: t.addr, data: '0x95d89b41' }, 'latest'] },
              { jsonrpc: '2.0', id: baseId + 2, method: 'eth_call', params: [{ to: t.addr, data: '0x06fdde03' }, 'latest'] }
            );
          });
          const metaRes = await rpcFetch(rpcUrl, metaBatch).catch(() => []);
          const metaArr = Array.isArray(metaRes) ? metaRes : [];

          activeContracts.forEach((t, idx) => {
            const baseId = 600 + idx * 3;
            const decHex = metaArr.find((r: any) => r.id === baseId)?.result;
            const symHex = metaArr.find((r: any) => r.id === baseId + 1)?.result;
            const nameHex = metaArr.find((r: any) => r.id === baseId + 2)?.result;
            const decNum =
              typeof decHex === 'string' && /^0x[0-9a-f]+$/i.test(decHex)
                ? Number(decodeUint256Hex(decHex))
                : Number.NaN;
            if (!Number.isInteger(decNum) || decNum < 0 || decNum > 36) {
              missingMetadataCount += 1;
              return;
            }
            const decimals = decNum;
            const balance = formatUnits(t.raw, decimals);
            if (balance > 0) {
              tokens.push({
                address: t.addr.toLowerCase(),
                symbol: decodeAbiString(symHex) || 'ERC20',
                name: decodeAbiString(nameHex) || t.addr,
                decimals,
                balance,
                rawBalance: t.raw.toString(),
                isNative: false,
              });
            }
          });
        }
      }

      const fallbackResult: ChainFetchResult = {
        chain: 'robinhood' as const, address, source: 'alchemy', apiKeyMissing: false, apiKeyName: null,
        tokens,
        ...(missingMetadataCount > 0 ? { error: `${missingMetadataCount} token(s) ignoré(s) : métadonnées/decimals Alchemy indisponibles.` } : {}),
      };
      res.json(mergeCoinStatsWalletBalances(coinStatsResult, fallbackResult));
    } catch (error: any) {
      if (coinStatsResult) {
        const address = String(req.body?.address || '').trim();
        res.json(mergeCoinStatsWalletBalances(coinStatsResult, {
          chain: 'robinhood' as const, address, source: 'unavailable', apiKeyMissing: false, apiKeyName: null,
          error: error?.message || 'Le fournisseur de secours Robinhood est indisponible.', tokens: [],
        }));
        return;
      }
      res.status(502).json({
        chain: 'robinhood', source: 'unavailable', apiKeyMissing: false, apiKeyName: null,
        error: error?.message || 'Erreur lors de la lecture du portefeuille Robinhood.', tokens: [],
      });
    }
  });

  app.post('/api/chains/robinhood/transactions', async (req, res) => {
    try {
      const address = String(req.body?.address || '').trim();
      if (!isValidEvmAddress(address)) {
        res.status(400).json({ error: 'Adresse Robinhood EVM invalide (format 0x... attendu).' });
        return;
      }

      const robinhoodKey = getRobinhoodAlchemyKey(req);
      if (!robinhoodKey) {
        res.json({
          chain: 'robinhood',
          address,
          source: 'unavailable',
          apiKeyMissing: true,
          apiKeyName: 'ROBINHOOD_ALCHEMY_API_KEY',
          error:
            'Clé API Alchemy Robinhood requise dans le gestionnaire de clés Meridian ou dans l’environnement serveur (ROBINHOOD_ALCHEMY_API_KEY) pour lire l’historique des transactions.',
          transactions: [],
        });
        return;
      }

      const rpcUrl = `${ROBINHOOD_ALCHEMY_BASE_URL}/${robinhoodKey}`;
      const lowerAddr = address.toLowerCase();

      const txMap = new Map<
        string,
        {
          hash: string;
          timestamp: number | null;
          from: string;
          to: string;
          value: number | null;
          asset: string;
          category: string;
          direction: 'in' | 'out' | 'self';
          explorerUrl: string;
        }
      >();

      let usedAlchemy = false;
      try {
        const [inboundRes, outboundRes] = await Promise.all([
          rpcFetch(rpcUrl, {
            jsonrpc: '2.0',
            id: 1,
            method: 'alchemy_getAssetTransfers',
            params: [
              {
                fromBlock: '0x0',
                toBlock: 'latest',
                toAddress: address,
                category: ['external', 'erc20'],
                withMetadata: true,
                excludeZeroValue: false,
                maxCount: '0x19',
                order: 'desc',
              },
            ],
          }),
          rpcFetch(rpcUrl, {
            jsonrpc: '2.0',
            id: 2,
            method: 'alchemy_getAssetTransfers',
            params: [
              {
                fromBlock: '0x0',
                toBlock: 'latest',
                fromAddress: address,
                category: ['external', 'erc20'],
                withMetadata: true,
                excludeZeroValue: false,
                maxCount: '0x19',
                order: 'desc',
              },
            ],
          }),
        ]);

        const allTransfers: any[] = [
          ...(Array.isArray(inboundRes?.result?.transfers) ? inboundRes.result.transfers : []),
          ...(Array.isArray(outboundRes?.result?.transfers) ? outboundRes.result.transfers : []),
        ];

        if (!inboundRes?.error || !outboundRes?.error) {
          usedAlchemy = true;
        }

        for (const tr of allTransfers) {
          const hash = String(tr?.hash || '');
          if (!hash) continue;
          const from = String(tr?.from || '');
          const to = String(tr?.to || '');
          const isFromSelf = from.toLowerCase() === lowerAddr;
          const isToSelf = to.toLowerCase() === lowerAddr;
          const direction: 'in' | 'out' | 'self' =
            isFromSelf && isToSelf ? 'self' : isToSelf ? 'in' : 'out';
          const asset = String(tr?.asset || 'ETH');
          const category = String(tr?.category || 'external');
          const valNum = Number(tr?.value);
          const tsIso = tr?.metadata?.blockTimestamp;
          const parsedTs = tsIso ? Date.parse(tsIso) : NaN;
          const key = `${hash}:${category}:${asset}:${direction}`;

          if (!txMap.has(key)) {
            txMap.set(key, {
              hash,
              timestamp: Number.isFinite(parsedTs) ? parsedTs : null,
              from,
              to,
              value: Number.isFinite(valNum) ? valNum : null,
              asset,
              category,
              direction,
              explorerUrl: `https://robinhoodchain.blockscout.com/tx/${hash}`,
            });
          }
        }
      } catch {
        // Fallback to Robinhood Blockscout explorer API if Alchemy transfers endpoint unavailable
      }

      if (!usedAlchemy || txMap.size === 0) {
        try {
          const blkRes = await fetch(
            `${ROBINHOOD_EXPLORER_API}/addresses/${address}/transactions`,
            { headers: { Accept: 'application/json' } }
          );
          if (blkRes.ok) {
            const blkJson = await blkRes.json();
            const items: any[] = Array.isArray(blkJson?.items) ? blkJson.items : [];
            for (const tx of items.slice(0, 25)) {
              const hash = String(tx?.hash || '');
              if (!hash) continue;
              const from = String(tx?.from?.hash || '');
              const to = String(tx?.to?.hash || '');
              const isFromSelf = from.toLowerCase() === lowerAddr;
              const isToSelf = to.toLowerCase() === lowerAddr;
              const direction: 'in' | 'out' | 'self' =
                isFromSelf && isToSelf ? 'self' : isToSelf ? 'in' : 'out';
              const valEth = Number(tx?.value || 0) / 1e18;
              const tsMs = tx?.timestamp ? Date.parse(tx.timestamp) : NaN;
              const key = `${hash}:external:ETH:${direction}`;
              if (!txMap.has(key)) {
                txMap.set(key, {
                  hash,
                  timestamp: Number.isFinite(tsMs) ? tsMs : null,
                  from,
                  to,
                  value: Number.isFinite(valEth) ? valEth : null,
                  asset: 'ETH',
                  category: 'external',
                  direction,
                  explorerUrl: `https://robinhoodchain.blockscout.com/tx/${hash}`,
                });
              }
            }
          }
        } catch {
          // ignore fallback error
        }
      }

      const transactions = Array.from(txMap.values())
        .sort((a, b) => (b.timestamp ?? 0) - (a.timestamp ?? 0))
        .slice(0, 30);

      res.json({
        chain: 'robinhood',
        address,
        source: usedAlchemy ? 'alchemy' : 'public-rpc',
        apiKeyMissing: false,
        apiKeyName: null,
        transactions,
      });
    } catch (error: any) {
      res.status(502).json({
        chain: 'robinhood',
        source: 'unavailable',
        apiKeyMissing: false,
        apiKeyName: null,
        error:
          error?.message ||
          'Erreur lors de la récupération des transactions Robinhood.',
        transactions: [],
      });
    }
  });

  app.post('/api/chains/solana/balances', async (req, res) => {
    let coinStatsResult: any = null;
    try {
      const address = String(req.body?.address || '').trim();
      if (!isValidSolanaAddress(address)) {
        res.status(400).json({ error: 'Adresse Solana invalide (format Base58 attendu).' });
        return;
      }

      coinStatsResult = await fetchCoinStatsWalletBalances(req, address, 'solana');

      const heliusKey = getHeliusKey(req);
      const usingHelius = heliusKey.length > 0;
      const rpcUrl = usingHelius
        ? `https://mainnet.helius-rpc.com/?api-key=${heliusKey}`
        : SOLANA_PUBLIC_RPC;

      const tokens: Array<{
        address: string;
        symbol: string;
        name: string;
        decimals: number;
        balance: number;
        rawBalance: string;
        isNative: boolean;
        logoUrl?: string;
      }> = [];
      let heliusDasWarning: string | null = null;

      if (usingHelius) {
        try {
          const itemsById = new Map<string, any>();
          let page = 1;
          let nativeBalanceLamports = 0n;
          let paginationWarning: string | null = null;
          let invalidTokenMetadataCount = 0;

          while (true) {
            const dasRes = await rpcFetch(rpcUrl, {
              jsonrpc: '2.0',
              id: page,
              method: 'getAssetsByOwner',
              params: {
                ownerAddress: address,
                page,
                limit: 200,
                displayOptions: {
                  showFungible: true,
                  showNativeBalance: page === 1,
                },
              },
            });

            if (dasRes?.error) {
              throw new Error(dasRes.error.message || 'Erreur Helius DAS.');
            }
            const result = dasRes?.result;
            if (!result || !Array.isArray(result.items)) {
              throw new Error('Réponse Helius DAS invalide ou incomplète.');
            }

            if (page === 1) {
              nativeBalanceLamports = BigInt(result?.nativeBalance?.lamports ?? 0);
            }

            let addedOnPage = 0;
            for (const item of result.items) {
              if (typeof item?.id !== 'string' || itemsById.has(item.id)) continue;
              itemsById.set(item.id, item);
              addedOnPage += 1;
            }

            if (result.items.length < 200) break;
            if (addedOnPage === 0) {
              paginationWarning = 'La pagination Helius n’a pas progressé : certains actifs peuvent manquer.';
              break;
            }
            page += 1;
          }

          const solBalance = formatUnits(nativeBalanceLamports, 9);
          if (solBalance > 0) {
            tokens.push({
              address: WSOL_MINT,
              symbol: 'SOL',
              name: 'Solana',
              decimals: 9,
              balance: solBalance,
              rawBalance: nativeBalanceLamports.toString(),
              isNative: true,
            });
          }

          const items: any[] = Array.from(itemsById.values());
          for (const item of items) {
            if (item.interface !== 'FungibleToken' && item.interface !== 'FungibleAsset') continue;
            const tokenInfo = item.token_info;
            if (!tokenInfo || tokenInfo.balance === null || tokenInfo.balance === undefined) continue;
            const decimals = tokenInfo.decimals;
            const rawBalanceText =
              typeof tokenInfo.balance === 'string'
                ? tokenInfo.balance
                : Number.isSafeInteger(tokenInfo.balance)
                  ? String(tokenInfo.balance)
                  : '';
            if (
              !Number.isInteger(decimals) ||
              decimals < 0 ||
              decimals > 255 ||
              !/^\d+$/.test(rawBalanceText)
            ) {
              invalidTokenMetadataCount += 1;
              continue;
            }
            const raw = BigInt(rawBalanceText);
            const balance = formatUnits(raw, decimals);
            if (balance <= 0) continue;

            tokens.push({
              address: item.id,
              symbol: tokenInfo.symbol || item.content?.metadata?.symbol || 'SPL',
              name: item.content?.metadata?.name || tokenInfo.symbol || item.id,
              decimals,
              balance,
              rawBalance: raw.toString(),
              isNative: false,
              logoUrl: item.content?.links?.image || item.content?.files?.[0]?.uri || undefined,
            });
          }

          const heliusFallbackResult: ChainFetchResult = {
            chain: 'solana' as const, address, source: 'helius', apiKeyMissing: false, apiKeyName: null,
            ...([paginationWarning, invalidTokenMetadataCount > 0
              ? `${invalidTokenMetadataCount} actif(s) ignoré(s) : solde brut ou décimales Helius invalides.`
              : null].filter(Boolean).length > 0
              ? { error: [paginationWarning, invalidTokenMetadataCount > 0
                  ? `${invalidTokenMetadataCount} actif(s) ignoré(s) : solde brut ou décimales Helius invalides.`
                  : null].filter(Boolean).join(' ') }
              : {}),
            tokens,
          };
          res.json(mergeCoinStatsWalletBalances(coinStatsResult, heliusFallbackResult));
          return;
        } catch (error: any) {
          heliusDasWarning = error?.message || 'Helius DAS indisponible ; repli RPC standard.';
          // Fall through to standard JSON-RPC on Helius URL
        }
      }

      // Standard Solana JSON-RPC (Helius standard or Solana Public RPC)
      const [balRes, splRes, token2022Res] = await Promise.all([
        rpcFetch(rpcUrl, {
          jsonrpc: '2.0',
          id: 1,
          method: 'getBalance',
          params: [address],
        }),
        rpcFetch(rpcUrl, {
          jsonrpc: '2.0',
          id: 2,
          method: 'getTokenAccountsByOwner',
          params: [
            address,
            { programId: 'TokenkegQfeZyiNwAJbNbGKPFXCWuBvf9Ss623VQ5DA' },
            { encoding: 'jsonParsed' },
          ],
        }).catch((error: any) => ({
          result: { value: [] },
          error: { message: error?.message || 'Échec du programme SPL Token.' },
        })),
        rpcFetch(rpcUrl, {
          jsonrpc: '2.0',
          id: 3,
          method: 'getTokenAccountsByOwner',
          params: [
            address,
            { programId: 'TokenzQdBNbLqP5VEhdkAS6EPFLC1PHnBqCXEpPxuEb' },
            { encoding: 'jsonParsed' },
          ],
        }).catch((error: any) => ({
          result: { value: [] },
          error: { message: error?.message || 'Échec du programme Token-2022.' },
        })),
      ]);

      if (balRes?.error) {
        throw new Error(balRes.error.message || 'Erreur RPC Solana');
      }

      if (splRes?.error && token2022Res?.error) {
        throw new Error('Impossible de lire les comptes SPL Token et Token-2022.');
      }
      const tokenReadWarnings = [heliusDasWarning, splRes?.error?.message, token2022Res?.error?.message]
        .filter((message): message is string => typeof message === 'string' && message.length > 0);
      const lamports = BigInt(balRes?.result?.value ?? 0);
      const solBalance = formatUnits(lamports, 9);
      if (solBalance > 0) {
        tokens.push({
          address: WSOL_MINT,
          symbol: 'SOL',
          name: 'Solana',
          decimals: 9,
          balance: solBalance,
          rawBalance: lamports.toString(),
          isNative: true,
        });
      }

      const allAccounts = [
        ...(Array.isArray(splRes?.result?.value) ? splRes.result.value : []),
        ...(Array.isArray(token2022Res?.result?.value) ? token2022Res.result.value : []),
      ];

      // Aggregate by mint in case multiple token accounts exist for the same mint
      const mintAgg = new Map<string, { raw: bigint; decimals: number }>();
      const invalidMints = new Set<string>();
      for (const acc of allAccounts) {
        const parsed = acc?.account?.data?.parsed?.info;
        const mint = parsed?.mint;
        const tokenAmount = parsed?.tokenAmount;
        if (!mint || !tokenAmount) continue;
        const parsedAmount = parseSolanaTokenAmount(tokenAmount);
        if (!parsedAmount) {
          tokenReadWarnings.push(`Métadonnées de solde invalides (${solanaTokenAmountProblem(tokenAmount)}) pour le mint ${mint}.`);
          continue;
        }
        const { raw, decimals } = parsedAmount;
        if (raw <= 0n) continue;

        const existing = mintAgg.get(mint);
        if (existing) {
          if (existing.decimals !== decimals) {
            mintAgg.delete(mint);
            invalidMints.add(mint);
            tokenReadWarnings.push(`Décimales incohérentes pour le mint ${mint}.`);
            continue;
          }
          existing.raw += raw;
        } else if (!invalidMints.has(mint)) {
          mintAgg.set(mint, { raw, decimals });
        }
      }

      for (const [mint, info] of mintAgg.entries()) {
        const balance = formatUnits(info.raw, info.decimals);
        if (balance > 0) {
          tokens.push({
            address: mint,
            symbol: `${mint.slice(0, 4)}…${mint.slice(-3)}`,
            name: `SPL ${mint.slice(0, 6)}`,
            decimals: info.decimals,
            balance,
            rawBalance: info.raw.toString(),
            isNative: false,
          });
        }
      }

      const fallbackResult: ChainFetchResult = {
        chain: 'solana' as const, address, source: usingHelius ? 'helius' : 'public-rpc',
        apiKeyMissing: !usingHelius, apiKeyName: !usingHelius ? 'HELIUS_API_KEY' : null,
        ...(tokenReadWarnings.length > 0 ? { error: `Lecture Solana partielle : ${tokenReadWarnings.join(' ; ')}` } : {}),
        tokens,
      };
      res.json(mergeCoinStatsWalletBalances(coinStatsResult, fallbackResult));
    } catch (error: any) {
      const heliusKey = getHeliusKey(req);
      const missingKey = heliusKey.length === 0;
      if (coinStatsResult) {
        const address = String(req.body?.address || '').trim();
        res.json(mergeCoinStatsWalletBalances(coinStatsResult, {
          chain: 'solana' as const, address, source: 'unavailable', apiKeyMissing: missingKey,
          apiKeyName: missingKey ? 'HELIUS_API_KEY' : null,
          error: error?.message || 'Le fournisseur de secours Solana est indisponible.', tokens: [],
        }));
        return;
      }
      res.status(missingKey ? 200 : 502).json({
        chain: 'solana', source: 'unavailable', apiKeyMissing: missingKey,
        apiKeyName: missingKey ? 'HELIUS_API_KEY' : null,
        error: missingKey
          ? 'Clé API Helius requise dans le gestionnaire de clés Meridian ou l’environnement serveur pour interroger Solana de manière fiable (le RPC public a limité la requête).'
          : error?.message || 'Erreur lors de la lecture du portefeuille Solana.', tokens: [],
      });
    }
  });

  app.post('/api/market/coingecko/quotes', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('Vary', 'Cookie');

    const rawChain = req.body?.chain;
    const rawAddress = req.body?.contractAddress;
    const rawSymbol = req.body?.symbol;
    const rawName = req.body?.name;
    const isNative = req.body?.isNative === true;
    if (!['base', 'solana', 'robinhood'].includes(rawChain)) {
      res.status(400).json({ error: 'Réseau non pris en charge par la recherche CoinGecko.' });
      return;
    }
    if (typeof rawSymbol !== 'string' || !/^[A-Za-z0-9]{2,15}$/.test(rawSymbol.trim())) {
      res.status(400).json({ error: 'Symbole crypto invalide.' });
      return;
    }
    if (rawName !== undefined && (typeof rawName !== 'string' || rawName.trim().length > 100)) {
      res.status(400).json({ error: 'Nom du token invalide.' });
      return;
    }
    if (!isNative && (typeof rawAddress !== 'string' || rawAddress.trim().length < 8 || rawAddress.trim().length > 128)) {
      res.status(400).json({ error: 'Adresse de contrat requise pour identifier ce token.' });
      return;
    }

    const chain = rawChain as 'base' | 'solana' | 'robinhood';
    const platform = chain === 'robinhood' ? null : chain;
    if (!isNative && !platform) {
      res.status(422).json({ error: 'CoinGecko ne fournit pas de plateforme de contrat prise en charge pour ce réseau.' });
      return;
    }
    const coinId = chain === 'solana' ? 'solana' : 'ethereum';
    const address = typeof rawAddress === 'string' ? rawAddress.trim() : '';
    const apiKey = getDecryptedProviderKey(req, 'coingecko');
    const baseUrl = 'https://api.coingecko.com/api/v3';
    const path = isNative
      ? `/coins/${coinId}`
      : `/coins/${platform}/contract/${encodeURIComponent(address)}`;
    const params = new URLSearchParams({
      localization: 'false',
      tickers: 'false',
      market_data: 'true',
      community_data: 'false',
      developer_data: 'false',
      sparkline: 'false',
    });

    try {
      const upstream = await fetchCoinGecko(`${baseUrl}${path}?${params}`, apiKey);

      if (!upstream.ok) {
        const status = upstream.status === 429 ? 429 : upstream.status === 404 ? 404 : 502;
        res.status(status).json({
          error: upstream.status === 429
            ? 'Limite de requêtes CoinGecko atteinte. Réessayez plus tard.'
            : upstream.status === 401 || upstream.status === 403
              ? 'CoinGecko a refusé la clé API. Vérifiez votre clé Demo ou Pro.'
              : upstream.status === 404
                ? 'CoinGecko ne référence pas cet actif pour cette adresse.'
                : `CoinGecko est indisponible (HTTP ${upstream.status}).`,
        });
        return;
      }

      const payload = await upstream.json() as any;
      const market = payload?.market_data;
      const priceUsd = Number(market?.current_price?.usd);
      if (!payload?.id || !payload?.symbol || !Number.isFinite(priceUsd) || priceUsd <= 0) {
        res.status(502).json({ error: 'CoinGecko a retourné des données de marché incomplètes.' });
        return;
      }
      const quote = {
        id: String(payload.id),
        name: typeof payload.name === 'string' ? payload.name : null,
        symbol: String(payload.symbol).toUpperCase(),
        contractAddress: isNative ? null : address,
        priceUsd,
        marketCapUsd: Number.isFinite(Number(market?.market_cap?.usd)) ? Number(market.market_cap.usd) : null,
        volume24hUsd: Number.isFinite(Number(market?.total_volume?.usd)) ? Number(market.total_volume.usd) : null,
        percentChange24h: Number.isFinite(Number(market?.price_change_percentage_24h))
          ? Number(market.price_change_percentage_24h)
          : null,
        lastUpdated: typeof market?.last_updated === 'string' ? market.last_updated : null,
      };
      if (quote.symbol !== rawSymbol.trim().toUpperCase()) {
        res.status(409).json({ error: 'Le symbole retourné par CoinGecko ne correspond pas au token demandé.' });
        return;
      }
      if (rawName && quote.name && quote.name.trim().toLowerCase() !== rawName.trim().toLowerCase()) {
        res.status(409).json({ error: 'Le nom retourné par CoinGecko ne correspond pas au token demandé.' });
        return;
      }
      res.json({ source: 'coingecko', quote });
    } catch (error: any) {
      res.status(502).json({
        error: error?.name === 'TimeoutError'
          ? 'La requête CoinGecko a expiré.'
          : 'Impossible de récupérer le cours CoinGecko.',
      });
    }
  });

  app.post('/api/market/coinmarketcap/quotes', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('Vary', 'Cookie');
    const apiKey = getDecryptedProviderKey(req, 'coinmarketcap');
    if (!apiKey) {
      res.status(400).json({ error: 'Ajoutez votre clé CoinMarketCap dans le gestionnaire de clés Meridian.' });
      return;
    }

    const rawSymbols = Array.isArray(req.body?.symbols) ? req.body.symbols : [req.body?.symbol];
    const rawSymbol = rawSymbols[0];
    const rawName = req.body?.name;
    const rawContractAddress = req.body?.contractAddress;
    if (
      rawSymbols.length !== 1 ||
      typeof rawSymbol !== 'string' ||
      !/^[A-Za-z0-9]{2,15}$/.test(rawSymbol.trim()) ||
      (rawName !== undefined && (typeof rawName !== 'string' || rawName.trim().length < 1 || rawName.trim().length > 100)) ||
      (rawContractAddress !== undefined && (typeof rawContractAddress !== 'string' || rawContractAddress.trim().length < 8 || rawContractAddress.trim().length > 128))
    ) {
      res.status(400).json({ error: 'Fournissez un symbole, un nom et éventuellement une adresse de contrat valides.' });
      return;
    }

    const symbol = rawSymbol.trim().toUpperCase();
    const name = typeof rawName === 'string' ? rawName.trim().toLowerCase() : null;
    const contractAddress = typeof rawContractAddress === 'string' ? rawContractAddress.trim().toLowerCase() : null;
    try {
      const mapUrl = new URL('https://pro-api.coinmarketcap.com/v1/cryptocurrency/map');
      mapUrl.searchParams.set('symbol', symbol);
      mapUrl.searchParams.set('aux', 'platform');
      const mapResponse = await fetch(mapUrl, {
        headers: { Accept: 'application/json', 'X-CMC_PRO_API_KEY': apiKey },
        signal: AbortSignal.timeout(10_000),
      });
      if (!mapResponse.ok) {
        res.status(mapResponse.status === 429 ? 429 : 502).json({
          error: mapResponse.status === 429
            ? 'Limite de requêtes CoinMarketCap atteinte. Réessayez plus tard.'
            : mapResponse.status === 401 || mapResponse.status === 403
              ? 'CoinMarketCap a refusé la clé API. Vérifiez-la dans Meridian.'
              : `CoinMarketCap est indisponible (HTTP ${mapResponse.status}).`,
        });
        return;
      }

      const mapPayload = await mapResponse.json() as { data?: unknown };
      const candidates = (Array.isArray(mapPayload?.data) ? mapPayload.data : []).filter((asset: any) =>
        asset && typeof asset.id === 'number' && asset.symbol === symbol
      ) as Array<{ id: number; name?: string; symbol: string; platform?: { token_address?: string | null } | null }>;
      let matches = candidates;
      if (contractAddress) {
        matches = candidates.filter((asset) =>
          typeof asset.platform?.token_address === 'string' &&
          asset.platform.token_address.toLowerCase() === contractAddress
        );
      } else if (name) {
        matches = candidates.filter((asset) => asset.name?.trim().toLowerCase() === name);
      }
      if (matches.length === 0) {
        res.status(404).json({ error: contractAddress
          ? 'CoinMarketCap ne connaît aucun actif correspondant à cette adresse de contrat et à ce symbole.'
          : 'Aucun actif CoinMarketCap ne correspond exactement à ce symbole et à ce nom.' });
        return;
      }
      if (matches.length > 1) {
        res.status(409).json({ error: 'Plusieurs actifs CoinMarketCap correspondent. Impossible de choisir un cours fiable avec ces informations.' });
        return;
      }

      const quoteUrl = new URL('https://pro-api.coinmarketcap.com/v3/cryptocurrency/quotes/latest');
      quoteUrl.searchParams.set('id', String(matches[0].id));
      quoteUrl.searchParams.set('convert', 'USD');
      const quoteResponse = await fetch(quoteUrl, {
        headers: { Accept: 'application/json', 'X-CMC_PRO_API_KEY': apiKey },
        signal: AbortSignal.timeout(10_000),
      });
      if (!quoteResponse.ok) {
        res.status(quoteResponse.status === 429 ? 429 : 502).json({
          error: quoteResponse.status === 429
            ? 'Limite de requêtes CoinMarketCap atteinte. Réessayez plus tard.'
            : quoteResponse.status === 401 || quoteResponse.status === 403
              ? 'CoinMarketCap a refusé la clé API. Vérifiez-la dans Meridian.'
              : `CoinMarketCap est indisponible (HTTP ${quoteResponse.status}).`,
        });
        return;
      }

      const payload = await quoteResponse.json() as { data?: unknown };
      const records = Array.isArray(payload?.data) ? payload.data : [];
      const quotes = records.flatMap((asset: any) => {
        if (!asset || asset.id !== matches[0].id || asset.symbol !== symbol) return [];
        const quoteList = Array.isArray(asset.quote) ? asset.quote : [];
        const usd = quoteList.find((quote: any) => quote?.symbol === 'USD') ?? asset.quote?.USD;
        if (typeof usd?.price !== 'number' || !Number.isFinite(usd.price)) return [];
        const numberOrNull = (value: unknown) =>
          typeof value === 'number' && Number.isFinite(value) ? value : null;
        return [{
          id: numberOrNull(asset.id),
          name: typeof asset.name === 'string' ? asset.name : null,
          symbol: asset.symbol,
          priceUsd: usd.price,
          marketCapUsd: numberOrNull(usd.market_cap),
          volume24hUsd: numberOrNull(usd.volume_24h),
          percentChange1h: numberOrNull(usd.percent_change_1h),
          percentChange24h: numberOrNull(usd.percent_change_24h),
          percentChange7d: numberOrNull(usd.percent_change_7d),
          lastUpdated: typeof usd.last_updated === 'string' ? usd.last_updated : null,
        }];
      });
      if (quotes.length === 0) {
        res.status(502).json({ error: 'CoinMarketCap n’a pas retourné de cours USD valide pour cet actif.' });
        return;
      }
      res.json({ source: 'coinmarketcap', currency: 'USD', quotes, fetchedAt: Date.now() });
    } catch (error: any) {
      res.status(502).json({
        error: error?.name === 'TimeoutError'
          ? 'La requête CoinMarketCap a expiré.'
          : 'Impossible de récupérer les cours CoinMarketCap.',
      });
    }
  });

  const coinStatsDeFiCache = new Map<string, { timestamp: number; data: unknown }>();
  const COINSTATS_DEFI_CACHE_TTL_MS = 60 * 60_000;

  function getCoinStatsWalletContext(req: Request, res: any) {
    const chain = req.body?.chain;
    const address = typeof req.body?.address === 'string' ? req.body.address.trim() : '';
    if (chain !== 'base' && chain !== 'solana' && chain !== 'robinhood') {
      res.status(400).json({ error: 'Blockchain non prise en charge.' });
      return null;
    }
    const valid = chain === 'solana' ? isValidSolanaAddress(address) : isValidEvmAddress(address);
    if (!valid) {
      res.status(400).json({ error: 'Adresse de portefeuille invalide pour cette blockchain.' });
      return null;
    }
    const apiKey = getDecryptedProviderKey(req, 'coinstats');
    if (!apiKey) {
      res.status(400).json({ error: 'Ajoutez votre clé CoinStats dans le gestionnaire de clés Meridian.' });
      return null;
    }
    return { chain: chain as CoinStatsWalletChain, address, connectionId: coinStatsConnectionId(chain), apiKey };
  }

  async function readCoinStatsJson(url: URL, apiKey: string, method: 'GET' | 'PATCH' = 'GET') {
    const response = await fetch(url, {
      method,
      headers: { Accept: 'application/json', 'X-API-KEY': apiKey },
      signal: AbortSignal.timeout(25_000),
    });
    const text = await response.text();
    let payload: any = null;
    try { payload = text ? JSON.parse(text) : null; } catch { /* handled below */ }
    if (!response.ok) {
      const message = typeof payload?.message === 'string' ? payload.message : typeof payload?.error === 'string' ? payload.error : '';
      const error = response.status === 401 || response.status === 403
        ? 'CoinStats a refusé la clé API ou ses permissions.'
        : response.status === 409
          ? 'L’historique de ce portefeuille n’est pas encore synchronisé.'
          : response.status === 429
            ? 'Quota de crédits ou limite de requêtes CoinStats atteint.'
            : message || `CoinStats a répondu HTTP ${response.status}.`;
      const failure = new Error(error);
      (failure as any).status = response.status;
      throw failure;
    }
    if (payload === null) throw new Error('CoinStats a renvoyé une réponse JSON invalide.');
    return payload;
  }

  // DeFi is an explicit, cached enrichment (400 credits per chain). It is not
  // called during every balance refresh, so opening the dashboard never burns 400 credits.
  
  // CoinStats is the primary fallback for prices of on-chain holdings not priced
  // by the wallet endpoint. Match by exact contract + chain only (never by symbol).
  const coinStatsPriceCache = new Map<string, { timestamp: number; prices: Record<string, any> }>();
  app.post('/api/chains/coinstats/prices', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('Vary', 'Cookie');
    const chain = req.body?.chain;
    const addresses = Array.isArray(req.body?.addresses)
      ? Array.from(new Set(req.body.addresses.filter((value: unknown) =>
          typeof value === 'string' && (chain === 'solana' ? isValidSolanaAddress(value) : isValidEvmAddress(value))
        ).map((value: string) => chain === 'solana' ? value.trim() : value.toLowerCase()))).slice(0, 100)
      : [];
    if (chain !== 'base' && chain !== 'solana' && chain !== 'robinhood') {
      res.status(400).json({ error: 'Blockchain non prise en charge.' });
      return;
    }
    if (addresses.length === 0) {
      res.json({ chain, prices: {} });
      return;
    }
    const apiKey = getDecryptedProviderKey(req, 'coinstats');
    if (!apiKey) {
      res.status(400).json({ error: 'Ajoutez votre clé CoinStats dans le gestionnaire de clés Meridian.' });
      return;
    }
    const cacheKey = chain + ':' + addresses.slice().sort().join(',');
    const cached = coinStatsPriceCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < 5 * 60_000) {
      res.json({ chain, prices: cached.prices, cached: true });
      return;
    }
    try {
      const blockchain = chain === 'solana' ? 'solana' : chain === 'base' ? 'base' : 'robinhood';
      const prices: Record<string, any> = Object.create(null);
      // Keep URL size bounded; each /coins lookup costs only 2 credits.
      for (let offset = 0; offset < addresses.length; offset += 20) {
        const batch = addresses.slice(offset, offset + 20);
        const url = new URL('https://api.coinstats.app/v1/coins');
        url.searchParams.set('contractAddresses', batch.join(','));
        url.searchParams.set('blockchains', blockchain);
        url.searchParams.set('limit', '100');
        const payload = await readCoinStatsJson(url, apiKey);
        const coins = Array.isArray(payload?.result) ? payload.result : Array.isArray(payload) ? payload : [];
        for (const coin of coins) {
          if (!coin || typeof coin !== 'object') continue;
          const priceUsd = typeof coin.price === 'number' && Number.isFinite(coin.price) && coin.price > 0 ? coin.price : null;
          const priceChange24h = typeof coin.priceChange1d === 'number' && Number.isFinite(coin.priceChange1d) && coin.priceChange1d > -100 ? coin.priceChange1d : null;
          if (priceUsd === null) continue;
          const contracts = Array.isArray(coin.contractAddresses) ? coin.contractAddresses : [];
          const matched = contracts.filter((entry: any) =>
            entry && typeof entry.contractAddress === 'string' &&
            String(entry.blockchain || '').toLowerCase() === blockchain
          ).map((entry: any) => entry.contractAddress);
          if (matched.length === 0 && typeof coin.contractAddress === 'string' &&
              String(coin.blockchain || coin.chain || '').toLowerCase() === blockchain) {
            matched.push(coin.contractAddress);
          }
          for (const contract of matched) {
            const key = chain === 'solana' ? contract.trim() : contract.toLowerCase();
            if (addresses.includes(key)) {
              prices[key] = {
                address: key,
                priceUsd,
                priceChange24h,
                symbol: typeof coin.symbol === 'string' ? coin.symbol : undefined,
                name: typeof coin.name === 'string' ? coin.name : undefined,
              };
            }
          }
        }
      }
      coinStatsPriceCache.set(cacheKey, { timestamp: Date.now(), prices });
      res.json({ chain, prices, cached: false });
    } catch (error: any) {
      res.status(error?.status || 502).json({ error: error?.message || 'Impossible de récupérer les prix CoinStats.' });
    }
  });

app.post('/api/chains/coinstats/defi', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('Vary', 'Cookie');
    const context = getCoinStatsWalletContext(req, res);
    if (!context) return;
    const cacheKey = `${context.chain}:${context.address}`;
    const forceRefresh = req.body?.forceRefresh === true;
    const cached = coinStatsDeFiCache.get(cacheKey);
    if (!forceRefresh && cached && Date.now() - cached.timestamp < COINSTATS_DEFI_CACHE_TTL_MS) {
      res.json({ ...cached.data as object, cached: true });
      return;
    }
    try {
      const url = new URL('https://api.coinstats.app/v1/wallet/defi');
      url.searchParams.set('address', context.address);
      url.searchParams.set('connectionId', context.connectionId);
      const data = await readCoinStatsJson(url, context.apiKey);
      const cachedData = { ...data, source: 'coinstats', fetchedAt: Date.now() };
      coinStatsDeFiCache.set(cacheKey, { timestamp: Date.now(), data: cachedData });
      res.json({ ...cachedData, cached: false });
    } catch (error: any) {
      res.status(error?.status || 502).json({ error: error?.message || 'Impossible de récupérer les positions DeFi CoinStats.' });
    }
  });

  // Sync is user-triggered and cached for a short window to avoid duplicate 50-credit jobs.
  const coinStatsSyncCache = new Map<string, { timestamp: number; data: unknown }>();
  app.post('/api/coinstats/wallet/transactions/sync', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('Vary', 'Cookie');
    const context = getCoinStatsWalletContext(req, res);
    if (!context) return;
    const cacheKey = `${context.chain}:${context.address}`;
    const cached = coinStatsSyncCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < 60_000) {
      res.json({ ...cached.data as object, cached: true });
      return;
    }
    try {
      const url = new URL('https://api.coinstats.app/v1/wallet/transactions');
      url.searchParams.set('address', context.address);
      url.searchParams.set('connectionId', context.connectionId);
      const data = await readCoinStatsJson(url, context.apiKey, 'PATCH');
      coinStatsSyncCache.set(cacheKey, { timestamp: Date.now(), data });
      res.json({ ...data, source: 'coinstats', cached: false });
    } catch (error: any) {
      res.status(error?.status || 502).json({ error: error?.message || 'Impossible de synchroniser les transactions CoinStats.' });
    }
  });

  app.post('/api/coinstats/wallet/sync-status', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('Vary', 'Cookie');
    const context = getCoinStatsWalletContext(req, res);
    if (!context) return;
    try {
      const url = new URL('https://api.coinstats.app/v1/wallet/status');
      url.searchParams.set('address', context.address);
      url.searchParams.set('connectionId', context.connectionId);
      const data = await readCoinStatsJson(url, context.apiKey);
      res.json({ ...data, source: 'coinstats' });
    } catch (error: any) {
      res.status(error?.status || 502).json({ error: error?.message || 'Impossible de vérifier la synchronisation CoinStats.' });
    }
  });

  app.post('/api/coinstats/wallet/transactions', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('Vary', 'Cookie');
    const context = getCoinStatsWalletContext(req, res);
    if (!context) return;
    const page = Math.max(1, Math.min(10_000, Number(req.body?.page) || 1));
    const limit = Math.max(1, Math.min(200, Number(req.body?.limit) || 50));
    try {
      const url = new URL('https://api.coinstats.app/v1/wallet/transactions');
      url.searchParams.set('address', context.address);
      url.searchParams.set('connectionId', context.connectionId);
      url.searchParams.set('page', String(page));
      url.searchParams.set('limit', String(limit));
      url.searchParams.set('currency', 'USD');
      url.searchParams.set('hideUnidentifiedCoins', 'false');
      url.searchParams.set('excludeDetectedSpam', 'true');
      const data = await readCoinStatsJson(url, context.apiKey);
      res.json({ ...data, source: 'coinstats' });
    } catch (error: any) {
      res.status(error?.status || 502).json({ error: error?.message || 'Impossible de récupérer les transactions CoinStats.' });
    }
  });

  app.post('/api/coinstats/wallet/pl', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('Vary', 'Cookie');
    const context = getCoinStatsWalletContext(req, res);
    if (!context) return;
    try {
      const url = new URL('https://api.coinstats.app/v1/wallet/pl');
      url.searchParams.set('address', context.address);
      url.searchParams.set('connectionId', context.connectionId);
      url.searchParams.set('page', '1');
      url.searchParams.set('limit', '1000');
      const data = await readCoinStatsJson(url, context.apiKey);
      res.json({ ...data, source: 'coinstats' });
    } catch (error: any) {
      res.status(error?.status || 502).json({ error: error?.message || 'Impossible de récupérer le PnL CoinStats.' });
    }
  });

  app.post('/api/coinstats/wallet/pnl-history', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('Vary', 'Cookie');
    const context = getCoinStatsWalletContext(req, res);
    if (!context) return;
    const allowedRanges = new Set(['24h', '1w', '1m', '3m', '6m', '1y', 'all']);
    const allowedIntervals = new Set(['hourly', 'daily', 'weekly', 'monthly', 'yearly']);
    const range = typeof req.body?.range === 'string' ? req.body.range : '1m';
    const interval = typeof req.body?.interval === 'string' ? req.body.interval : 'daily';
    if (!allowedRanges.has(range) || !allowedIntervals.has(interval)) {
      res.status(400).json({ error: 'Période ou intervalle PnL invalide.' });
      return;
    }
    try {
      const url = new URL('https://api.coinstats.app/v1/wallet/pl/history');
      url.searchParams.set('address', context.address);
      url.searchParams.set('connectionId', context.connectionId);
      url.searchParams.set('range', range);
      url.searchParams.set('interval', interval);
      url.searchParams.set('currency', 'USD');
      const data = await readCoinStatsJson(url, context.apiKey);
      res.json({ ...data, source: 'coinstats' });
    } catch (error: any) {
      res.status(error?.status || 502).json({ error: error?.message || 'Impossible de récupérer l’historique PnL CoinStats.' });
    }
  });

  // Valeur du wallet dans le temps (40 crédits CoinStats par appel : gardée 15 minutes).
  const walletChartCache = new Map<string, { timestamp: number; result: unknown[] }>();
  app.post('/api/coinstats/wallet/chart', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('Vary', 'Cookie');
    const context = getCoinStatsWalletContext(req, res);
    if (!context) return;
    const range = typeof req.body?.range === 'string' ? req.body.range : '1m';
    if (!['24h', '1w', '1m', '3m', '6m', '1y', 'all'].includes(range)) {
      res.status(400).json({ error: 'Période invalide.' });
      return;
    }
    const cacheKey = `${context.connectionId}:${context.address}:${range}`;
    const cached = walletChartCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < 15 * 60_000) {
      res.json({ result: cached.result });
      return;
    }
    try {
      const url = new URL('https://api.coinstats.app/v1/wallet/chart');
      url.searchParams.set('address', context.address);
      url.searchParams.set('connectionId', context.connectionId);
      url.searchParams.set('type', range);
      url.searchParams.set('currency', 'USD');
      const data: any = await readCoinStatsJson(url, context.apiKey);
      const result = Array.isArray(data?.result) ? data.result : [];
      if (result.length) walletChartCache.set(cacheKey, { timestamp: Date.now(), result });
      res.json({ result });
    } catch (error: any) {
      res.status(error?.status || 502).json({ error: error?.message || 'Historique du portefeuille indisponible.' });
    }
  });

  // Credit usage is free and lets Meridian show a live budget meter.
  app.get('/api/coinstats/usage', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('Vary', 'Cookie');
    const apiKey = getDecryptedProviderKey(req, 'coinstats');
    if (!apiKey) {
      res.status(400).json({ error: 'Ajoutez votre clé CoinStats dans le gestionnaire de clés Meridian.' });
      return;
    }
    try {
      const url = new URL('https://api.coinstats.app/v1/usage/credits');
      const data = await readCoinStatsJson(url, apiKey);
      res.json(data);
    } catch (error: any) {
      res.status(error?.status || 502).json({ error: error?.message || 'Impossible de lire le quota CoinStats.' });
    }
  });

  const coinStatsMarketOverviewCache = new Map<string, { timestamp: number; data: any }>();
  app.post('/api/market/coinstats/overview', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('Vary', 'Cookie');
    const apiKey = getDecryptedProviderKey(req, 'coinstats');
    if (!apiKey) {
      res.status(400).json({ error: 'Ajoutez votre clé CoinStats dans les paramètres Meridian.' });
      return;
    }
    const cached = coinStatsMarketOverviewCache.get('global');
    if (cached && Date.now() - cached.timestamp < 60_000) {
      res.json({ ...cached.data, cached: true });
      return;
    }
    try {
      const headers = { Accept: 'application/json', 'X-API-KEY': apiKey };
      const [marketResponse, coinsResponse] = await Promise.all([
        fetch('https://api.coinstats.app/v1/markets', { headers, signal: AbortSignal.timeout(10_000) }),
        fetch('https://api.coinstats.app/v1/coins?limit=5&sortBy=marketCap&sortDir=desc&currency=USD', { headers, signal: AbortSignal.timeout(10_000) }),
      ]);
      if (!marketResponse.ok || !coinsResponse.ok) {
        const failed = !marketResponse.ok ? marketResponse : coinsResponse;
        const body = await failed.text().catch(() => '');
        const status = failed.status === 429 ? 429 : 502;
        res.status(status).json({ error: failed.status === 401 || failed.status === 403
          ? 'CoinStats a refusé la clé ou ses permissions.'
          : failed.status === 429
            ? 'Limite de crédits ou de requêtes CoinStats atteinte.'
            : `CoinStats marché indisponible (HTTP ${failed.status}).` });
        return;
      }
      const [market, coinsPayload] = await Promise.all([marketResponse.json(), coinsResponse.json()]);
      const coins = Array.isArray(coinsPayload?.result) ? coinsPayload.result.slice(0, 5).map((coin: any) => ({
        id: typeof coin.id === 'string' ? coin.id : null,
        name: typeof coin.name === 'string' ? coin.name : '',
        symbol: typeof coin.symbol === 'string' ? coin.symbol : '',
        priceUsd: typeof coin.price === 'number' ? coin.price : null,
        change24h: typeof coin.priceChange1d === 'number' ? coin.priceChange1d : null,
        marketCapUsd: typeof coin.marketCap === 'number' ? coin.marketCap : null,
        icon: typeof coin.icon === 'string' ? coin.icon : null,
      })) : [];
      const data = { source: 'coinstats', fetchedAt: Date.now(), market, coins };
      coinStatsMarketOverviewCache.set('global', { timestamp: Date.now(), data });
      res.json({ ...data, cached: false });
    } catch (error: any) {
      res.status(502).json({ error: error?.name === 'TimeoutError'
        ? 'La requête marché CoinStats a expiré.'
        : 'Impossible de récupérer le marché CoinStats.' });
    }
  });

  const coinDiscoveryCache = new Map<string, { timestamp: number; data: any }>();
  app.post('/api/market/coinstats/discovery', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('Vary', 'Cookie');
    const apiKey = getDecryptedProviderKey(req, 'coinstats');
    if (!apiKey) {
      res.status(400).json({ error: 'Ajoutez votre clé CoinStats dans les paramètres Meridian pour chercher des tokens non détenus.' });
      return;
    }
    const cached = coinDiscoveryCache.get('top-100');
    if (cached && Date.now() - cached.timestamp < 2 * 60_000) {
      res.json({ ...cached.data, cached: true });
      return;
    }
    try {
      const response = await fetch('https://api.coinstats.app/v1/coins?limit=100&sortBy=marketCap&sortDir=desc&currency=USD&includeRiskScore=true', {
        headers: { Accept: 'application/json', 'X-API-KEY': apiKey },
        signal: AbortSignal.timeout(10_000),
      });
      if (!response.ok) {
        const status = response.status === 429 ? 429 : 502;
        res.status(status).json({ error: response.status === 401 || response.status === 403
          ? 'CoinStats a refusé la clé ou ses permissions.'
          : response.status === 429
            ? 'Limite de crédits ou de requêtes CoinStats atteinte.'
            : `Liste de marché CoinStats indisponible (HTTP ${response.status}).` });
        return;
      }
      const payload = await response.json();
      const numberOrNull = (value: unknown) => typeof value === 'number' && Number.isFinite(value) ? value : null;
      const coins = Array.isArray(payload?.result) ? payload.result.slice(0, 100).flatMap((coin: any) => {
        if (typeof coin?.id !== 'string' || typeof coin?.name !== 'string' || typeof coin?.symbol !== 'string') return [];
        const contractAddresses = [
          ...(Array.isArray(coin.contractAddresses) ? coin.contractAddresses.flatMap((value: unknown) => {
            if (typeof value === 'string') return [value];
            if (value && typeof value === 'object' && typeof (value as any).contractAddress === 'string') return [(value as any).contractAddress];
            return [];
          }) : []),
          ...(typeof coin.contractAddress === 'string' && coin.contractAddress ? [coin.contractAddress] : []),
        ].filter((address, index, addresses) => addresses.indexOf(address) === index);
        return [{
          id: coin.id,
          name: coin.name,
          symbol: coin.symbol,
          rank: numberOrNull(coin.rank),
          priceUsd: numberOrNull(coin.price),
          marketCapUsd: numberOrNull(coin.marketCap),
          volume24hUsd: numberOrNull(coin.volume),
          percentChange24h: numberOrNull(coin.priceChange1d),
          percentChange7d: numberOrNull(coin.priceChange1w),
          percentChange1m: numberOrNull(coin.priceChange1m),
          availableSupply: numberOrNull(coin.availableSupply),
          totalSupply: numberOrNull(coin.totalSupply),
          fullyDilutedValuationUsd: numberOrNull(coin.fullyDilutedValuation),
          liquidityScore: numberOrNull(coin.liquidityScore),
          volatilityScore: numberOrNull(coin.volatilityScore),
          marketCapScore: numberOrNull(coin.marketCapScore),
          riskScore: numberOrNull(coin.riskScore),
          websiteUrl: typeof coin.websiteUrl === 'string' ? coin.websiteUrl : null,
          redditUrl: typeof coin.redditUrl === 'string' ? coin.redditUrl : null,
          twitterUrl: typeof coin.twitterUrl === 'string' ? coin.twitterUrl : null,
          explorers: Array.isArray(coin.explorers) ? coin.explorers.filter((value: unknown): value is string => typeof value === 'string') : [],
          icon: typeof coin.icon === 'string' ? coin.icon : null,
          contractAddresses,
        }];
      }) : [];
      const data = { source: 'coinstats', fetchedAt: Date.now(), coins };
      coinDiscoveryCache.set('top-100', { timestamp: Date.now(), data });
      res.json({ ...data, cached: false });
    } catch (error: any) {
      res.status(502).json({ error: error?.name === 'TimeoutError'
        ? 'La recherche CoinStats a expiré.'
        : 'Impossible de récupérer les actifs du marché CoinStats.' });
    }
  });

  let fearGreedCache: { timestamp: number; data: { value: number; yesterday: number | null; lastWeek: number | null; fetchedAt: number } } | null = null;
  app.post('/api/market/coinstats/fear-greed', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('Vary', 'Cookie');
    const apiKey = getDecryptedProviderKey(req, 'coinstats');
    if (!apiKey) {
      res.status(400).json({ error: 'Ajoutez votre clé CoinStats dans les paramètres Meridian.' });
      return;
    }
    if (fearGreedCache && Date.now() - fearGreedCache.timestamp < 10 * 60_000) {
      res.json(fearGreedCache.data);
      return;
    }
    try {
      const payload = await readCoinStatsJson(new URL('https://api.coinstats.app/v1/insights/fear-and-greed'), apiKey);
      const read = (v: unknown) => (typeof v === 'number' && v >= 0 && v <= 100 ? v : null);
      const value = read(payload?.now?.value);
      if (value === null) throw new Error('Indice Fear & Greed absent de la réponse CoinStats.');
      const data = { value, yesterday: read(payload?.yesterday?.value), lastWeek: read(payload?.lastWeek?.value), fetchedAt: Date.now() };
      fearGreedCache = { timestamp: Date.now(), data };
      res.json(data);
    } catch (error: any) {
      res.status(error?.status || 502).json({ error: error?.message || 'Indice Fear & Greed indisponible.' });
    }
  });

  // Historique complet de BTC/ETH/SOL pour les paliers long terme (3 crédits CoinStats).
  const coinChartCache = new Map<string, { timestamp: number; points: number[][] }>();
  app.post('/api/market/coinstats/chart', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('Vary', 'Cookie');
    const apiKey = getDecryptedProviderKey(req, 'coinstats');
    const coinId = req.body?.coinId;
    if (!apiKey) {
      res.status(400).json({ error: 'Ajoutez votre clé CoinStats dans les paramètres Meridian.' });
      return;
    }
    const period = req.body?.period === '1y' ? '1y' : 'all';
    if (coinId !== 'bitcoin' && coinId !== 'ethereum' && coinId !== 'solana') {
      res.status(400).json({ error: 'Actif non pris en charge.' });
      return;
    }
    const cacheKey = `${coinId}:${period}`;
    const cached = coinChartCache.get(cacheKey);
    if (cached && Date.now() - cached.timestamp < 60 * 60_000) {
      res.json({ points: cached.points });
      return;
    }
    try {
      const url = new URL(`https://api.coinstats.app/v1/coins/${coinId}/charts`);
      url.searchParams.set('period', period);
      const payload: any = await readCoinStatsJson(url, apiKey);
      const points = (Array.isArray(payload) ? payload : [])
        .filter((p) => Array.isArray(p) && p[0] > 0 && p[1] > 0)
        .map((p) => [Number(p[0]), Number(p[1])]);
      if (!points.length) throw new Error('Historique absent de la réponse CoinStats.');
      coinChartCache.set(cacheKey, { timestamp: Date.now(), points });
      res.json({ points });
    } catch (error: any) {
      res.status(error?.status || 502).json({ error: error?.message || 'Historique CoinStats indisponible.' });
    }
  });

  const coinStatsQuoteCache = new Map<string, { timestamp: number; data: any }>();
  app.post('/api/market/coinstats/quotes', async (req, res) => {
    res.setHeader('Cache-Control', 'no-store, private');
    res.setHeader('Vary', 'Cookie');
    const apiKey = getDecryptedProviderKey(req, 'coinstats');
    if (!apiKey) {
      res.status(400).json({ error: 'Ajoutez votre clé CoinStats dans le gestionnaire de clés Meridian.' });
      return;
    }

    const rawSymbol = req.body?.symbol;
    const rawChain = req.body?.chain;
    const rawContractAddress = req.body?.contractAddress;
    if (rawChain !== 'base' && rawChain !== 'solana' && rawChain !== 'robinhood') {
      res.status(400).json({ error: 'Blockchain requise pour identifier le contrat CoinStats.' });
      return;
    }
    const chain = rawChain as 'base' | 'solana' | 'robinhood';
    if (typeof rawSymbol !== 'string' || !/^[A-Za-z0-9]{2,15}$/.test(rawSymbol.trim())) {
      res.status(400).json({ error: 'Fournissez un symbole crypto valide.' });
      return;
    }
    if (
      rawContractAddress !== undefined &&
      (typeof rawContractAddress !== 'string' || rawContractAddress.trim().length < 8 || rawContractAddress.trim().length > 128)
    ) {
      res.status(400).json({ error: 'Adresse de contrat invalide.' });
      return;
    }

    const symbol = rawSymbol.trim().toUpperCase();
    const contractAddress = typeof rawContractAddress === 'string' ? rawContractAddress.trim() : null;
    const cacheKey = `${chain}:${symbol}:${contractAddress || 'native'}`;
    const cachedQuote = coinStatsQuoteCache.get(cacheKey);
    if (cachedQuote && Date.now() - cachedQuote.timestamp < 5 * 60_000) {
      res.json({ ...cachedQuote.data, cached: true });
      return;
    }
    try {
      const url = new URL('https://api.coinstats.app/v1/coins');
      if (contractAddress) url.searchParams.set('contractAddresses', contractAddress);
      else url.searchParams.set('symbol', symbol);
      url.searchParams.set('blockchains', chain);
      url.searchParams.set('currency', 'USD');
      url.searchParams.set('limit', '20');
      const response = await fetch(url, {
        headers: {
          Accept: 'application/json',
          'X-API-KEY': apiKey,
        },
        signal: AbortSignal.timeout(10_000),
      });

      if (response.status === 404) {
        const data = { source: 'coinstats', chain, currency: 'USD', quotes: [], lookupStatus: 'not-found', fetchedAt: Date.now() };
        coinStatsQuoteCache.set(cacheKey, { timestamp: Date.now(), data });
        res.json({ ...data, cached: false });
        return;
      }
      if (!response.ok) {
        const status = response.status === 429 ? 429 : 502;
        res.status(status).json({
          error: response.status === 429
            ? 'Limite de crédits ou de requêtes CoinStats atteinte. Réessayez plus tard.'
            : response.status === 401 || response.status === 403
              ? 'CoinStats a refusé la clé API ou les permissions associées. Vérifiez votre clé.'
              : `CoinStats est indisponible (HTTP ${response.status}).`,
        });
        return;
      }

      const payload = await response.json() as { result?: unknown };
      const records = Array.isArray(payload?.result) ? payload.result : [];
      const quotes = records.flatMap((asset: any) => {
        if (
          !asset ||
          typeof asset.symbol !== 'string' ||
          asset.symbol.toUpperCase() !== symbol ||
          typeof asset.price !== 'number' ||
          !Number.isFinite(asset.price)
        ) return [];
        const contractAddresses = [
          ...(Array.isArray(asset.contractAddresses) ? asset.contractAddresses.flatMap((value: unknown) => {
            if (typeof value === 'string') return [value];
            if (value && typeof value === 'object' && typeof (value as any).contractAddress === 'string') return [(value as any).contractAddress];
            return [];
          }) : []),
          ...(typeof asset.contractAddress === 'string' && asset.contractAddress ? [asset.contractAddress] : []),
        ].filter((address, index, addresses) => addresses.indexOf(address) === index);
        if (contractAddress && !contractAddresses.some((value: string) => value.toLowerCase() === contractAddress.toLowerCase())) {
          return [];
        }
        const numberOrNull = (value: unknown) =>
          typeof value === 'number' && Number.isFinite(value) ? value : null;
        return [{
          id: typeof asset.id === 'string' ? asset.id : null,
          name: typeof asset.name === 'string' ? asset.name : null,
          symbol: asset.symbol.toUpperCase(),
          contractAddresses,
          priceUsd: asset.price,
          marketCapUsd: numberOrNull(asset.marketCap),
          volume24hUsd: numberOrNull(asset.volume),
          percentChange1h: numberOrNull(asset.priceChange1h),
          percentChange24h: numberOrNull(asset.priceChange1d),
          percentChange7d: numberOrNull(asset.priceChange1w),
          rank: numberOrNull(asset.rank),
        }];
      });

      const data = { source: 'coinstats', chain, currency: 'USD', quotes, fetchedAt: Date.now() };
      coinStatsQuoteCache.set(cacheKey, { timestamp: Date.now(), data });
      res.json({ ...data, cached: false });
    } catch (error: any) {
      res.status(502).json({
        error: error?.name === 'TimeoutError'
          ? 'La requête CoinStats a expiré.'
          : 'Impossible de récupérer les cours CoinStats.',
      });
    }
  });

  app.post('/api/prices/dexscreener', async (req, res) => {
    try {
      const rawChain = req.body?.chain;
      if (rawChain !== 'base' && rawChain !== 'solana' && rawChain !== 'robinhood') {
        res.status(400).json({ error: 'Réseau non pris en charge.' });
        return;
      }
      const chain = normalizeActiveChain(rawChain);
      const rawAddresses = req.body?.addresses ?? [];
      if (
        !Array.isArray(rawAddresses) ||
        rawAddresses.some((address: unknown) => typeof address !== 'string' || address.trim().length === 0)
      ) {
        res.status(400).json({ error: 'La liste des adresses de tokens est invalide.' });
        return;
      }

      const addresses = rawAddresses.map((address: string) => address.trim());
      const invalidAddress = addresses.find((address: string) =>
        chain === 'solana' ? !isValidSolanaAddress(address) : !isValidEvmAddress(address)
      );
      if (invalidAddress) {
        res.status(400).json({ error: 'Une ou plusieurs adresses de tokens sont invalides pour ce réseau.' });
        return;
      }

      if (req.body?.force !== undefined && typeof req.body.force !== 'boolean') {
        res.status(400).json({ error: 'Le paramètre force doit être un booléen.' });
        return;
      }
      const force = req.body?.force === true;

      const result = await fetchDexScreenerPrices(chain, addresses, force);
      res.json({
        chain,
        prices: result.prices,
        fetchedAt: result.fetchedAt,
        cacheHit: result.cacheHit,
        ageMs: Math.max(0, Date.now() - result.fetchedAt),
      });
    } catch (error: any) {
      res.status(502).json({
        error: error?.message || 'Impossible de joindre DexScreener.',
      });
    }
  });

  app.post('/api/onchain/token-metrics', async (req, res) => {
    try {
      const rawChain = req.body?.chain;
      if (rawChain !== 'base' && rawChain !== 'solana' && rawChain !== 'robinhood') {
        res.status(400).json({ error: 'Réseau non pris en charge.' });
        return;
      }
      const chain = normalizeActiveChain(rawChain);
      const rawAddress = String(req.body?.address || '').trim();
      const address = chain !== 'solana' ? rawAddress.toLowerCase() : rawAddress;

      const validAddress = chain === 'solana'
        ? isValidSolanaAddress(address)
        : isValidEvmAddress(address);
      if (!validAddress) {
        res.status(400).json({ error: 'Adresse de token invalide pour ce réseau.' });
        return;
      }

      const geckoNetwork = chain;

      const [dexResult, geckoResult] = await Promise.allSettled([
        fetch(`https://api.dexscreener.com/tokens/v1/${chain}/${address}`, {
          headers: { Accept: 'application/json' },
        }).then(async (r) => (r.ok ? r.json() : null)),
        fetch(
          `https://api.geckoterminal.com/api/v2/networks/${geckoNetwork}/tokens/${address}/pools?page=1`,
          { headers: { Accept: 'application/json' } }
        ).then(async (r) => (r.ok ? r.json() : null)),
      ]);

      const parseNum = (v: unknown): number | null => {
        if (typeof v !== 'number' && typeof v !== 'string') return null;
        if (typeof v === 'string' && v.trim() === '') return null;
        const n = Number(v);
        return Number.isFinite(n) ? n : null;
      };

      // Parse DexScreener pairs
      let dexPairs: any[] = [];
      if (dexResult.status === 'fulfilled' && dexResult.value) {
        const val = dexResult.value;
        dexPairs = Array.isArray(val) ? val : Array.isArray(val?.pairs) ? val.pairs : [];
      }
      dexPairs = pairsPricingToken<any>(chain, address, dexPairs)
        .filter((p) => p && p.chainId === chain)
        .sort((a, b) => (parseNum(b?.liquidity?.usd) ?? -1) - (parseNum(a?.liquidity?.usd) ?? -1));
      const topDexPair = dexPairs[0] || null;

      // Parse GeckoTerminal pools
      let geckoPools: any[] = [];
      if (geckoResult.status === 'fulfilled' && geckoResult.value?.data) {
        geckoPools = Array.isArray(geckoResult.value.data) ? geckoResult.value.data : [];
      }
      // If DexScreener selected a specific pair, only combine GeckoTerminal
      // metrics from that exact pool. Falling back to geckoPools[0] here can mix
      // liquidity/volume/transaction data from a different pool.
      const topGeckoPool = topDexPair?.pairAddress
        ? geckoPools.find(
            (p) =>
              typeof p?.attributes?.address === 'string' &&
              p.attributes.address.toLowerCase() === topDexPair.pairAddress.toLowerCase()
          ) || null
        : geckoPools[0] || null;

      const gAttr = topGeckoPool?.attributes || null;

      const poolAddress =
        topGeckoPool?.attributes?.address || topDexPair?.pairAddress || null;

      const buys24h =
        parseNum(topDexPair?.txns?.h24?.buys) ??
        parseNum(gAttr?.transactions?.h24?.buys);
      const sells24h =
        parseNum(topDexPair?.txns?.h24?.sells) ??
        parseNum(gAttr?.transactions?.h24?.sells);

      const buys6h =
        parseNum(topDexPair?.txns?.h6?.buys) ??
        parseNum(gAttr?.transactions?.h6?.buys);
      const sells6h =
        parseNum(topDexPair?.txns?.h6?.sells) ??
        parseNum(gAttr?.transactions?.h6?.sells);

      const buys1h =
        parseNum(topDexPair?.txns?.h1?.buys) ??
        parseNum(gAttr?.transactions?.h1?.buys);
      const sells1h =
        parseNum(topDexPair?.txns?.h1?.sells) ??
        parseNum(gAttr?.transactions?.h1?.sells);

      const pairCreatedAtMs =
        parseNum(topDexPair?.pairCreatedAt) ??
        (gAttr?.pool_created_at ? Date.parse(gAttr.pool_created_at) : null);

      const liquidityUsd =
        parseNum(topDexPair?.liquidity?.usd) ?? parseNum(gAttr?.reserve_in_usd);
      const fdv = parseNum(topDexPair?.fdv) ?? parseNum(gAttr?.fdv_usd);
      const marketCap =
        parseNum(topDexPair?.marketCap) ?? parseNum(gAttr?.market_cap_usd);
      const volume24h =
        parseNum(topDexPair?.volume?.h24) ?? parseNum(gAttr?.volume_usd?.h24);
      const volume6h =
        parseNum(topDexPair?.volume?.h6) ?? parseNum(gAttr?.volume_usd?.h6);
      const volume1h =
        parseNum(topDexPair?.volume?.h1) ?? parseNum(gAttr?.volume_usd?.h1);

      res.json({
        chain,
        address,
        poolAddress,
        // Le pool du graphique peut différer : il faut un historique long.
        chartPoolAddress: pickChartPool(geckoPools) || poolAddress,
        chartPoolCandidates: chartPoolCandidates(geckoPools),
        dexId: topDexPair?.dexId || null,
        dexScreenerUrl: topDexPair?.url || null,
        geckoTerminalUrl: poolAddress
          ? `https://www.geckoterminal.com/${geckoNetwork}/pools/${poolAddress}`
          : `https://www.geckoterminal.com/${geckoNetwork}/tokens/${address}`,
        // A pool with measured zero liquidity cannot provide an executable market price.
        priceUsd:
          liquidityUsd === 0
            ? null
            : parseNum(topDexPair?.priceUsd) ?? parseNum(geckoTokenPrice(topGeckoPool, chain, address)),
        priceChange1h:
          parseNum(topDexPair?.priceChange?.h1) ??
          parseNum(gAttr?.price_change_percentage?.h1),
        priceChange6h:
          parseNum(topDexPair?.priceChange?.h6) ??
          parseNum(gAttr?.price_change_percentage?.h6),
        priceChange24h:
          parseNum(topDexPair?.priceChange?.h24) ??
          parseNum(gAttr?.price_change_percentage?.h24),
        liquidityUsd,
        volume24h,
        volume6h,
        volume1h,
        fdv,
        marketCap,
        txns24h:
          buys24h !== null && sells24h !== null
            ? { buys: buys24h, sells: sells24h }
            : null,
        txns6h:
          buys6h !== null && sells6h !== null
            ? { buys: buys6h, sells: sells6h }
            : null,
        txns1h:
          buys1h !== null && sells1h !== null
            ? { buys: buys1h, sells: sells1h }
            : null,
        poolCreatedAt: pairCreatedAtMs,
        poolCount: Math.max(dexPairs.length, geckoPools.length),
        fetchedAt: Date.now(),
      });
    } catch (error: any) {
      res.status(502).json({
        error: error?.message || 'Erreur lors de la récupération des métriques on-chain.',
      });
    }
  });

  app.post('/api/onchain/ohlcv', async (req, res) => {
    try {
      const rawChain = req.body?.chain;
      if (rawChain !== 'base' && rawChain !== 'solana' && rawChain !== 'robinhood') {
        res.status(400).json({ error: 'Réseau non pris en charge.' });
        return;
      }
      const chain = normalizeActiveChain(rawChain);
      const poolAddress = String(req.body?.poolAddress || '').trim();
      const tokenAddress = String(req.body?.tokenAddress || '').trim();
      if (tokenAddress && !(chain === 'solana' ? isValidSolanaAddress(tokenAddress) : isValidEvmAddress(tokenAddress))) {
        res.status(400).json({ error: 'Adresse de token invalide pour ce réseau.' });
        return;
      }
      const rawTimeframe = req.body?.timeframe ?? 'hour';
      const timeframe =
        rawTimeframe === 'day' || rawTimeframe === 'minute' || rawTimeframe === 'hour'
          ? rawTimeframe
          : null;
      const aggregate = Number(req.body?.aggregate ?? 1);
      const requestedLimit = Number(req.body?.limit ?? 220);
      const limit = Math.min(300, Math.max(30, requestedLimit));
      const validPoolAddress = chain === 'solana'
        ? isValidSolanaAddress(poolAddress)
        : isValidEvmAddress(poolAddress);

      if (!validPoolAddress) {
        res.status(400).json({ error: 'Adresse de pool invalide pour ce réseau.' });
        return;
      }
      if (!timeframe) {
        res.status(400).json({ error: 'Unité OHLCV invalide.' });
        return;
      }
      if (!Number.isInteger(aggregate) || aggregate < 1 || aggregate > 60) {
        res.status(400).json({ error: 'Agrégation OHLCV invalide (entier entre 1 et 60 attendu).' });
        return;
      }
      if (!Number.isInteger(requestedLimit)) {
        res.status(400).json({ error: 'Limite OHLCV invalide.' });
        return;
      }

      const network = chain;
      const url = `https://api.geckoterminal.com/api/v2/networks/${network}/pools/${poolAddress}/ohlcv/${timeframe}?aggregate=${aggregate}&limit=${limit}&currency=usd${tokenAddress ? `&token=${tokenAddress}` : ''}`;

      const gtRes = await fetch(url, {
        headers: { Accept: 'application/json' },
      });

      if (!gtRes.ok) {
        res.status(502).json({
          error: `GeckoTerminal OHLCV indisponible (HTTP ${gtRes.status}).`,
        });
        return;
      }

      const payload = await gtRes.json();
      const rawList: unknown = payload?.data?.attributes?.ohlcv_list;
      const candles = normalizeOhlcvRows(rawList);

      res.json({
        chain,
        poolAddress,
        timeframe,
        aggregate,
        candles,
      });
    } catch (error: any) {
      res.status(502).json({
        error: error?.message || 'Erreur lors de la récupération OHLCV GeckoTerminal.',
      });
    }
  });

  app.post('/api/pnl/cost-basis', async (req, res) => {
    try {
      const rawChain = req.body?.chain;
      if (rawChain !== 'base' && rawChain !== 'solana' && rawChain !== 'robinhood') {
        res.status(400).json({ error: 'Réseau non pris en charge.' });
        return;
      }
      const chain = normalizeActiveChain(rawChain);
      const walletAddress = String(req.body?.walletAddress || '').trim();
      const tokenAddress = String(req.body?.tokenAddress || '').trim();
      const poolAddress = String(req.body?.poolAddress || '').trim();
      if (typeof req.body?.isNative !== 'boolean') {
        res.status(400).json({ error: 'Le champ isNative doit être un booléen.' });
        return;
      }
      const isNative = req.body.isNative;
      const validateAddress = chain === 'solana' ? isValidSolanaAddress : isValidEvmAddress;

      if (!validateAddress(walletAddress) || !validateAddress(tokenAddress)) {
        res.status(400).json({ error: 'Adresse wallet ou token invalide pour ce réseau.' });
        return;
      }
      if (poolAddress && !validateAddress(poolAddress)) {
        res.status(400).json({ error: 'Adresse de pool invalide pour ce réseau.' });
        return;
      }

      // Fetch daily OHLCV candles to map real historical transaction timestamps to real historical USD prices
      const historicalCandles: Array<{ time: number; close: number }> = [];
      if (poolAddress) {
        try {
          const gtNetwork = chain;
          const gtRes = await fetch(
            `https://api.geckoterminal.com/api/v2/networks/${gtNetwork}/pools/${poolAddress}/ohlcv/day?aggregate=1&limit=365&currency=usd&token=${tokenAddress}`,
            { headers: { Accept: 'application/json' } }
          );
          if (gtRes.ok) {
            const gtData = await gtRes.json();
            const list: any[] = gtData?.data?.attributes?.ohlcv_list || [];
            for (const row of list) {
              const t = Number(row[0]);
              const c = Number(row[4]);
              if (Number.isFinite(t) && Number.isFinite(c) && c > 0) {
                historicalCandles.push({ time: t, close: c });
              }
            }
            historicalCandles.sort((a, b) => a.time - b.time);
          }
        } catch {
          // ignore if historical OHLCV unavailable
        }
      }

      const findHistoricalPrice = (timestampSec: number): number | null =>
        findPreviousCompletedDailyClose(historicalCandles, timestampSec);

      const inboundEvents: Array<{
        hash: string;
        timestamp: number;
        amount: number;
        estimatedPriceUsd: number | null;
      }> = [];
      let historyMayBeIncomplete = false;

      if (chain === 'base') {
        if (!isValidEvmAddress(walletAddress)) {
          res.status(400).json({ error: 'Adresse Base invalide.' });
          return;
        }

        const basescanKey = getBasescanKey(req);
        let fetchedViaBasescan = false;

        if (basescanKey && !isNative) {
          try {
            const bsUrl = `https://api.etherscan.io/v2/api?chainid=8453&module=account&action=tokentx&contractaddress=${tokenAddress}&address=${walletAddress}&page=1&offset=50&sort=desc&apikey=${basescanKey}`;
            const bsRes = await fetch(bsUrl);
            if (bsRes.ok) {
              const bsJson = await bsRes.json();
              if (Array.isArray(bsJson?.result)) {
                fetchedViaBasescan = true;
                historyMayBeIncomplete = bsJson.result.length >= 50;
                for (const tx of bsJson.result) {
                  if (!isExternalInboundTransfer(chain, walletAddress, tx.from, tx.to)) continue;
                  const amount = parseRawTokenAmount(tx.value, tx.tokenDecimal);
                  const ts = Number(tx.timeStamp || 0);
                  if (amount !== null && amount > 0 && ts > 0) {
                    inboundEvents.push({
                      hash: tx.hash,
                      timestamp: ts,
                      amount,
                      estimatedPriceUsd: findHistoricalPrice(ts),
                    });
                  }
                }
              }
            }
          } catch {
            // fall back to free Blockscout Base API
          }
        }

        if (!fetchedViaBasescan) {
          // 100% Free Base Blockscout API (no key required)
          if (isNative) {
            const blkUrl = `https://base.blockscout.com/api/v2/addresses/${walletAddress}/transactions`;
            const blkRes = await fetch(blkUrl, { headers: { Accept: 'application/json' } });
            if (!blkRes.ok) throw new Error(`Blockscout a répondu HTTP ${blkRes.status}.`);
            {
              const blkJson = await blkRes.json();
              const items: any[] = Array.isArray(blkJson?.items) ? blkJson.items : [];
              historyMayBeIncomplete = items.length >= 50 || Boolean(blkJson?.next_page_params);
              for (const tx of items) {
                if (String(tx?.to?.hash || '').toLowerCase() !== walletAddress.toLowerCase()) continue;
                const amount = parseRawTokenAmount(tx?.value, 18);
                const ts = tx?.timestamp ? Math.floor(Date.parse(tx.timestamp) / 1000) : 0;
                if (amount !== null && amount > 0 && ts > 0) {
                  inboundEvents.push({
                    hash: tx.hash,
                    timestamp: ts,
                    amount,
                    estimatedPriceUsd: findHistoricalPrice(ts),
                  });
                }
              }
            }
          } else {
            const blkUrl = `https://base.blockscout.com/api/v2/addresses/${walletAddress}/token-transfers?type=ERC-20&token=${tokenAddress}`;
            const blkRes = await fetch(blkUrl, { headers: { Accept: 'application/json' } });
            if (!blkRes.ok) throw new Error(`Blockscout a répondu HTTP ${blkRes.status}.`);
            {
              const blkJson = await blkRes.json();
              const items: any[] = Array.isArray(blkJson?.items) ? blkJson.items : [];
              historyMayBeIncomplete = items.length >= 50 || Boolean(blkJson?.next_page_params);
              for (const item of items) {
                if (!isExternalInboundTransfer(chain, walletAddress, item?.from?.hash, item?.to?.hash)) continue;
                const amount = parseRawTokenAmount(
                  item?.total?.value,
                  item?.total?.decimals ?? item?.token?.decimals
                );
                const ts = item?.timestamp ? Math.floor(Date.parse(item.timestamp) / 1000) : 0;
                if (amount !== null && amount > 0 && ts > 0) {
                  inboundEvents.push({
                    hash: item.transaction_hash,
                    timestamp: ts,
                    amount,
                    estimatedPriceUsd: findHistoricalPrice(ts),
                  });
                }
              }
            }
          }
        }
      } else if (chain === 'robinhood') {
        if (!isValidEvmAddress(walletAddress)) {
          res.status(400).json({ error: 'Adresse Robinhood invalide.' });
          return;
        }

        const robinhoodKey = getRobinhoodAlchemyKey(req);
        if (!robinhoodKey) {
          res.json({
            chain: 'robinhood',
            source: 'unavailable',
            apiKeyMissing: true,
            apiKeyName: 'ROBINHOOD_ALCHEMY_API_KEY',
            error:
              'Clé API Alchemy Robinhood requise pour analyser l’historique des transactions Robinhood.',
            avgBuyPriceUsd: null,
            transactions: [],
          });
          return;
        }

        const rpcUrl = `${ROBINHOOD_ALCHEMY_BASE_URL}/${robinhoodKey}`;
        const transferParams: Record<string, any> = {
          fromBlock: '0x0',
          toBlock: 'latest',
          toAddress: walletAddress,
          category: isNative ? ['external'] : ['erc20'],
          withMetadata: true,
          excludeZeroValue: true,
          maxCount: '0x32',
          order: 'desc',
        };
        if (!isNative) {
          transferParams.contractAddresses = [tokenAddress];
        }

        try {
          const trRes = await rpcFetch(rpcUrl, {
            jsonrpc: '2.0',
            id: 1,
            method: 'alchemy_getAssetTransfers',
            params: [transferParams],
          });
          if (trRes?.error) {
            throw new Error(trRes.error.message || 'Erreur RPC Alchemy lors de la lecture des transferts.');
          }
          if (!Array.isArray(trRes?.result?.transfers)) {
            throw new Error('Réponse Alchemy invalide : liste de transferts absente.');
          }
          const transfers: any[] = trRes.result.transfers;
          historyMayBeIncomplete = transfers.length >= 50 || Boolean(trRes?.result?.pageKey);
          for (const tr of transfers) {
            const amount = Number(tr?.value || 0);
            const tsMs = tr?.metadata?.blockTimestamp
              ? Date.parse(tr.metadata.blockTimestamp)
              : NaN;
            const ts = Number.isFinite(tsMs) ? Math.floor(tsMs / 1000) : 0;
            if (
              amount > 0 &&
              ts > 0 &&
              tr?.hash &&
              isExternalInboundTransfer(chain, walletAddress, tr?.from, tr?.to)
            ) {
              inboundEvents.push({
                hash: String(tr.hash),
                timestamp: ts,
                amount,
                estimatedPriceUsd: findHistoricalPrice(ts),
              });
            }
          }
        } catch (error: any) {
          throw new Error(error?.message || 'Échec de récupération de l’historique Alchemy Robinhood.');
        }
      } else {
        // Solana historical scan via Helius Enhanced Transactions API
        const heliusKey = getHeliusKey(req);
        if (!heliusKey) {
          res.json({
            chain: 'solana',
            source: 'unavailable',
            apiKeyMissing: true,
            apiKeyName: 'HELIUS_API_KEY',
            error: 'Clé API Helius requise dans le gestionnaire de clés Meridian ou l’environnement serveur pour analyser l’historique des transactions Solana.',
            avgBuyPriceUsd: null,
            transactions: [],
          });
          return;
        }

        const heliusTxUrl = `https://api.helius.xyz/v0/addresses/${walletAddress}/transactions?api-key=${heliusKey}&limit=40`;
        const hRes = await fetch(heliusTxUrl);
        if (!hRes.ok) throw new Error(`Helius a répondu HTTP ${hRes.status}.`);
        {
          const txList: any = await hRes.json();
          if (!Array.isArray(txList)) {
            throw new Error('Réponse Helius invalide : liste de transactions absente.');
          }
          {
            historyMayBeIncomplete = txList.length >= 40;
            for (const tx of txList) {
              const ts = Number(tx?.timestamp || 0);
              if (isNative) {
                const nativeTransfers: any[] = Array.isArray(tx?.nativeTransfers)
                  ? tx.nativeTransfers
                  : [];
                for (const nt of nativeTransfers) {
                  if (
                    isExternalInboundTransfer(chain, walletAddress, nt.fromUserAccount, nt.toUserAccount) &&
                    Number(nt.amount) > 0
                  ) {
                    const solAmt = Number(nt.amount) / 1e9;
                    inboundEvents.push({
                      hash: tx.signature,
                      timestamp: ts,
                      amount: solAmt,
                      estimatedPriceUsd: findHistoricalPrice(ts),
                    });
                  }
                }
              } else {
                const tokenTransfers: any[] = Array.isArray(tx?.tokenTransfers)
                  ? tx.tokenTransfers
                  : [];
                for (const tt of tokenTransfers) {
                  if (
                    tt.mint === tokenAddress &&
                    isExternalInboundTransfer(chain, walletAddress, tt.fromUserAccount, tt.toUserAccount) &&
                    Number(tt.tokenAmount) > 0
                  ) {
                    inboundEvents.push({
                      hash: tx.signature,
                      timestamp: ts,
                      amount: Number(tt.tokenAmount),
                      estimatedPriceUsd: findHistoricalPrice(ts),
                    });
                  }
                }
              }
            }
          }
        }
      }

      // Keep the weighted estimate and report historical-price coverage by token quantity.
      const estimate = calculateInboundCostBasisEstimate(inboundEvents);
      const avgBuyPriceUsd = estimate.avgBuyPriceUsd;

      res.json({
        chain,
        source:
          chain === 'base'
            ? 'blockscout-basescan'
            : chain === 'robinhood'
              ? 'alchemy-robinhood'
              : 'helius',
        apiKeyMissing: false,
        apiKeyName: null,
        avgBuyPriceUsd,
        transactionsAnalyzed: estimate.transactionsAnalyzed,
        transactionsPriced: estimate.transactionsPriced,
        totalInboundAmount: estimate.totalInboundAmount,
        pricedInboundAmount: estimate.pricedInboundAmount,
        amountCoveragePercent: estimate.amountCoveragePercent,
        estimatedCostBasisUsd: estimate.estimatedCostBasisUsd,
        historyMayBeIncomplete,
        historyLimit: chain === 'solana' ? 40 : 50,
        transactions: inboundEvents.slice(0, 15),
      });
    } catch (error: any) {
      res.status(502).json({
        error: error?.message || 'Erreur lors du calcul du prix moyen d’achat on-chain.',
      });
    }
  });

  app.get('/api/news', async (req, res) => {
    try {
      const symbol = typeof req.query.symbol === 'string' ? req.query.symbol : '';
      const name = typeof req.query.name === 'string' ? req.query.name : '';
      const categories =
        typeof req.query.categories === 'string' ? req.query.categories : '';
      const limit = Number(req.query.limit || 15);
      const force = req.query.force === 'true';

      const articles = await fetchCryptoCompareNews({
        symbol,
        name,
        categories,
        limit: Number.isFinite(limit) ? limit : 15,
        force,
      });

      res.json({
        source: 'cryptocompare',
        articles,
        fetchedAt: Date.now(),
      });
    } catch (error: any) {
      res.status(502).json({
        error: error?.message || 'Erreur lors de la récupération des actualités crypto.',
      });
    }
  });

  app.post('/api/news', async (req, res) => {
    try {
      const symbol = String(req.body?.symbol || '').trim();
      const name = String(req.body?.name || '').trim();
      const categories = String(req.body?.categories || '').trim();
      const limit = Number(req.body?.limit || 15);
      const force = Boolean(req.body?.force);

      const articles = await fetchCryptoCompareNews({
        symbol,
        name,
        categories,
        limit: Number.isFinite(limit) ? limit : 15,
        force,
      });

      res.json({
        source: 'cryptocompare',
        articles,
        fetchedAt: Date.now(),
      });
    } catch (error: any) {
      res.status(502).json({
        error: error?.message || 'Erreur lors de la récupération des actualités crypto.',
      });
    }
  });

  app.post('/api/social/token-pulse', async (req, res) => {
    try {
      const rawChain = req.body?.chain;
      if (rawChain !== 'base' && rawChain !== 'solana' && rawChain !== 'robinhood') {
        res.status(400).json({ error: 'Réseau non pris en charge.' });
        return;
      }
      const chain = normalizeActiveChain(rawChain);
      const rawAddress = String(req.body?.address || '').trim();
      const address = chain !== 'solana' ? rawAddress.toLowerCase() : rawAddress;
      const symbol = String(req.body?.symbol || '').trim();
      const name = String(req.body?.name || '').trim();
      const isNative = Boolean(req.body?.isNative);
      const force = Boolean(req.body?.force);

      if (!address && !symbol) {
        res.status(400).json({ error: 'Adresse ou symbole requis.' });
        return;
      }

      const cacheKey = `${chain}:${address}:${symbol.toUpperCase()}`;
      if (!force) {
        const cached = socialCache.get(cacheKey);
        if (cached && Date.now() - cached.timestamp < SOCIAL_CACHE_TTL_MS) {
          res.json(cached.data);
          return;
        }
      }

      const geckoNetwork = chain;

      // 1. Fetch DexScreener token info (official socials/websites) + GeckoTerminal coin ID hint
      const [dexRes, gtTokenRes] = await Promise.allSettled([
        fetch(`https://api.dexscreener.com/tokens/v1/${chain}/${address}`, {
          headers: { Accept: 'application/json' },
        }).then((r) => (r.ok ? r.json() : null)),
        fetch(
          `https://api.geckoterminal.com/api/v2/networks/${geckoNetwork}/tokens/${address}`,
          { headers: { Accept: 'application/json' } }
        ).then((r) => (r.ok ? r.json() : null)),
      ]);

      let topDexPair: any = null;
      if (dexRes.status === 'fulfilled' && dexRes.value) {
        const pairs = Array.isArray(dexRes.value)
          ? dexRes.value
          : Array.isArray(dexRes.value?.pairs)
            ? dexRes.value.pairs
            : [];
        topDexPair =
          pairs
            .filter((p: any) => p && p.chainId === chain)
            .sort(
              (a: any, b: any) =>
                Number(b?.liquidity?.usd ?? 0) - Number(a?.liquidity?.usd ?? 0)
            )[0] || null;
      }

      const gtCoinId: string | null =
        gtTokenRes.status === 'fulfilled'
          ? gtTokenRes.value?.data?.attributes?.coingecko_coin_id || null
          : null;

      // 2. Fetch CoinGecko Public API (/coins/{id} or /coins/{platform}/contract/{address})
      const cgParams =
        'localization=false&tickers=false&market_data=false&community_data=true&developer_data=true&sparkline=false';
      let cgData: any = null;

      const tryCoinGecko = async (url: string) => {
        try {
          const response = await fetchCoinGecko(url, getDecryptedProviderKey(req, 'coingecko'));
          return response.ok ? await response.json() : null;
        } catch {
          return null;
        }
      };

      if (isNative) {
        const nativeId = chain === 'solana' ? 'solana' : 'ethereum';
        cgData = await tryCoinGecko(
          `https://api.coingecko.com/api/v3/coins/${nativeId}?${cgParams}`
        );
      } else {
        if (gtCoinId) {
          cgData = await tryCoinGecko(
            `https://api.coingecko.com/api/v3/coins/${encodeURIComponent(gtCoinId)}?${cgParams}`
          );
        }
        if (!cgData && address) {
          const platform = chain;
          cgData = await tryCoinGecko(
            `https://api.coingecko.com/api/v3/coins/${platform}/contract/${address}?${cgParams}`
          );
        }
      }

      // Merge official verified links from CoinGecko & DexScreener
      const websiteSet = new Set<string>();
      const dexWebsites: Array<{ label: string; url: string }> = Array.isArray(
        topDexPair?.info?.websites
      )
        ? topDexPair.info.websites
        : [];
      for (const w of dexWebsites) {
        if (w?.url) websiteSet.add(w.url);
      }
      const cgHomepages: string[] = Array.isArray(cgData?.links?.homepage)
        ? cgData.links.homepage
        : [];
      for (const hp of cgHomepages) {
        if (hp && typeof hp === 'string' && hp.startsWith('http')) websiteSet.add(hp);
      }

      const dexSocials: Array<{ type: string; url: string }> = Array.isArray(
        topDexPair?.info?.socials
      )
        ? topDexPair.info.socials
        : [];

      const findDexSocial = (type: string): string | null =>
        dexSocials.find((s) => s?.type?.toLowerCase() === type)?.url || null;

      const cgTwitter = cgData?.links?.twitter_screen_name
        ? `https://x.com/${cgData.links.twitter_screen_name}`
        : null;
      const cgTelegram = cgData?.links?.telegram_channel_identifier
        ? `https://t.me/${cgData.links.telegram_channel_identifier}`
        : null;
      const cgDiscord = Array.isArray(cgData?.links?.chat_url)
        ? cgData.links.chat_url.find((u: string) => u && u.includes('discord')) || null
        : null;
      const cgGithub = Array.isArray(cgData?.links?.repos_url?.github)
        ? cgData.links.repos_url.github.find((u: string) => Boolean(u)) || null
        : null;
      const cgReddit =
        typeof cgData?.links?.subreddit_url === 'string' && cgData.links.subreddit_url
          ? cgData.links.subreddit_url
          : null;

      const officialLinks = {
        website: Array.from(websiteSet)[0] || null,
        twitter: cgTwitter || findDexSocial('twitter'),
        telegram: cgTelegram || findDexSocial('telegram'),
        discord: cgDiscord || findDexSocial('discord'),
        github: cgGithub || findDexSocial('github'),
        reddit: cgReddit,
        coingeckoUrl: cgData?.id
          ? `https://www.coingecko.com/en/coins/${cgData.id}`
          : null,
      };

      // 3 & 4. Fetch Reddit Public JSON + CryptoCompare Public News in parallel (zero API keys)
      const searchTerm = (symbol || name).replace(/[^a-zA-Z0-9\s]/g, '').trim();
      const redditQuery = encodeURIComponent(
        name && name.toLowerCase() !== searchTerm.toLowerCase()
          ? `${searchTerm} crypto OR ${name}`
          : `${searchTerm} crypto`
      );

      const fetchRedditPosts = async (): Promise<{
        posts: Array<{
          id: string; title: string; subreddit: string; url: string; createdAt: number;
          score: number; upvoteRatio: number | null; numComments: number;
        }>;
        status: 'ok' | 'no-results' | 'rate-limited' | 'blocked' | 'unavailable';
        message: string | null;
      }> => {
        const posts: Array<{
          id: string; title: string; subreddit: string; url: string; createdAt: number;
          score: number; upvoteRatio: number | null; numComments: number;
        }> = [];
        if (!searchTerm) return { posts, status: 'no-results', message: 'Aucun symbole exploitable pour rechercher sur Reddit.' };
        try {
          const redditRes = await fetch(
            `https://www.reddit.com/search.json?q=${redditQuery}&sort=new&limit=15&t=month`,
            {
              headers: {
                Accept: 'application/json',
                'User-Agent': 'MeridianWeb3Portfolio/1.0 (read-only market research)',
              },
              signal: AbortSignal.timeout(6_000),
            }
          );
          if (!redditRes.ok) {
            const status = redditRes.status === 429 ? 'rate-limited' : redditRes.status === 403 || redditRes.status === 451 ? 'blocked' : 'unavailable';
            const message = redditRes.status === 429
              ? 'Reddit limite temporairement les requêtes (HTTP 429).'
              : status === 'blocked'
                ? `Reddit bloque cette requête depuis le serveur (HTTP ${redditRes.status}).`
                : `Reddit est temporairement indisponible (HTTP ${redditRes.status}).`;
            return { posts, status, message };
          }
          const rJson = await redditRes.json();
          const children: any[] = rJson?.data?.children || [];
          for (const child of children) {
            const p = child?.data;
            if (!p?.title) continue;
            const rawRatio = Number(p.upvote_ratio);
            posts.push({
              id: String(p.id || p.permalink),
              title: String(p.title),
              subreddit: String(p.subreddit_name_prefixed || `r/${p.subreddit || 'crypto'}`),
              url: `https://www.reddit.com${p.permalink || ''}`,
              createdAt: Number(p.created_utc || 0) * 1000,
              score: Number(p.score ?? 0),
              upvoteRatio: Number.isFinite(rawRatio) ? rawRatio : null,
              numComments: Number(p.num_comments ?? 0),
            });
          }
          return posts.length > 0
            ? { posts, status: 'ok', message: null }
            : { posts, status: 'no-results', message: 'Aucune publication récente trouvée pour cet actif.' };
        } catch (error: any) {
          const message = error?.name === 'TimeoutError'
            ? 'La recherche Reddit a dépassé son délai de 6 secondes.'
            : 'Reddit ne répond pas depuis le serveur de Meridian.';
          return { posts, status: 'unavailable', message };
        }
      };

      const coinStatsKey = getDecryptedProviderKey(req, 'coinstats');
      const [redditRes, newsRes, coinStatsNewsRes] = await Promise.allSettled([
        fetchRedditPosts(),
        fetchCryptoCompareNews({ symbol, name, limit: 15, force }),
        coinStatsKey ? fetchCoinStatsNews(coinStatsKey, symbol, name) : Promise.resolve([]),
      ]);

      const redditResult = redditRes.status === 'fulfilled'
        ? redditRes.value
        : { posts: [], status: 'unavailable' as const, message: 'La requête Reddit a échoué avant de recevoir une réponse.' };
      let redditPosts = redditResult.posts;
      let redditStatus: 'ok' | 'no-results' | 'rate-limited' | 'blocked' | 'unavailable' | 'cached-fallback' = redditResult.status;
      let redditStatusMessage = redditResult.message;
      if (redditStatus === 'ok' && redditPosts.length > 0) {
        redditCache.set(cacheKey, { timestamp: Date.now(), posts: redditPosts });
      } else if (redditStatus !== 'no-results') {
        const cachedReddit = redditCache.get(cacheKey);
        if (cachedReddit && Date.now() - cachedReddit.timestamp < REDDIT_CACHE_TTL_MS) {
          redditPosts = cachedReddit.posts;
          redditStatus = 'cached-fallback';
          redditStatusMessage = 'Reddit est temporairement limité ou inaccessible. Dernier flux vérifié affiché depuis le cache.';
        }
      }
      const seenTitles = new Set<string>();
      const news = [
        ...(coinStatsNewsRes.status === 'fulfilled' ? coinStatsNewsRes.value : []),
        ...(newsRes.status === 'fulfilled' ? newsRes.value : []),
      ]
        .sort((a, b) => b.publishedAt - a.publishedAt)
        .filter((article) => {
          const key = article.title.toLowerCase();
          if (seenTitles.has(key)) return false;
          seenTitles.add(key);
          return true;
        })
        .slice(0, 15);

      const numOrNull = (v: unknown): number | null => {
        if (v === null || v === undefined || v === '') return null;
        const n = Number(v);
        return Number.isFinite(n) ? n : null;
      };

      const payload = {
        chain,
        address,
        symbol,
        name,
        coingeckoId: cgData?.id || gtCoinId || null,
        categories: Array.isArray(cgData?.categories)
          ? cgData.categories.filter((c: unknown) => typeof c === 'string' && c.length > 0)
          : [],
        officialLinks,
        coingeckoSentiment: {
          votesUpPercent: numOrNull(cgData?.sentiment_votes_up_percentage),
          votesDownPercent: numOrNull(cgData?.sentiment_votes_down_percentage),
          watchlistUsers: numOrNull(cgData?.watchlist_portfolio_users),
        },
        communityMetrics: {
          twitterFollowers: numOrNull(cgData?.community_data?.twitter_followers),
          redditSubscribers: numOrNull(cgData?.community_data?.reddit_subscribers),
          redditAvgPosts48h: numOrNull(cgData?.community_data?.reddit_average_posts_48h),
          redditAvgComments48h: numOrNull(cgData?.community_data?.reddit_average_comments_48h),
          telegramUsers: numOrNull(cgData?.community_data?.telegram_channel_user_count),
        },
        developerActivity: {
          githubStars: numOrNull(cgData?.developer_data?.stars),
          githubForks: numOrNull(cgData?.developer_data?.forks),
          commits4Weeks: numOrNull(cgData?.developer_data?.commit_count_4_weeks),
          pullRequestsMerged: numOrNull(cgData?.developer_data?.pull_requests_merged),
          closedIssues: numOrNull(cgData?.developer_data?.closed_issues),
        },
        redditPosts,
        redditStatus,
        redditStatusMessage,
        news,
        fetchedAt: Date.now(),
      };

      socialCache.set(cacheKey, { timestamp: Date.now(), data: payload });
      res.json(payload);
    } catch (error: any) {
      res.status(502).json({
        error: error?.message || 'Erreur lors de la récupération des données sociales.',
      });
    }
  });

  if (shouldListen) {
    const distPath = path.join(__dirname, 'dist');
    app.use(express.static(distPath));
    app.get('*', (_req, res) => {
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  return app;
}
