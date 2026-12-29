import test from 'node:test';
import assert from 'node:assert/strict';
import type { CoinStatsDiscoveryCoin } from '../market/coinstatsDiscovery';
import { rankUnheldTokenCandidates } from './unheldTokenDiscovery';
import type { TokenHolding } from '../../types/portfolio';

function holding(overrides: Partial<TokenHolding> & Pick<TokenHolding, 'id' | 'chain' | 'address' | 'symbol' | 'name'>): TokenHolding {
  return {
    decimals: 8,
    balance: 1,
    priceUsd: 10,
    priceChange24h: 0,
    valueUsd: 10,
    liquidityUsd: null,
    fdv: null,
    isNative: false,
    walletAddress: 'wallet',
    ...overrides,
  };
}

function coin(overrides: Partial<CoinStatsDiscoveryCoin> & Pick<CoinStatsDiscoveryCoin, 'id' | 'name' | 'symbol'>): CoinStatsDiscoveryCoin {
  return {
    rank: 10,
    priceUsd: 25,
    marketCapUsd: 1_000_000_000,
    volume24hUsd: 50_000_000,
    percentChange24h: 2,
    percentChange7d: 8,
    percentChange1m: 12,
    availableSupply: 10_000_000,
    totalSupply: 12_000_000,
    fullyDilutedValuationUsd: 1_200_000_000,
    liquidityScore: 80,
    volatilityScore: 40,
    marketCapScore: 70,
    riskScore: 20,
    websiteUrl: 'https://token.example',
    redditUrl: null,
    twitterUrl: null,
    explorers: [],
    icon: null,
    contractAddresses: [],
    ...overrides,
  };
}

const complete = { walletDataComplete: true, portfolioDataComplete: true };

test('excludes tokens already held, including BTC exposure held as cbBTC, and stablecoins', () => {
  const holdings = [
    holding({ id: 'base:a', chain: 'base', address: 'a', symbol: 'AAA', name: 'Alpha' }),
    holding({ id: 'base:cbbtc', chain: 'base', address: '0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf', symbol: 'cbBTC', name: 'Coinbase Wrapped BTC' }),
  ];
  const result = rankUnheldTokenCandidates({ holdings, ...complete, marketCoins: [
    coin({ id: 'alpha', name: 'Alpha', symbol: 'AAA' }),
    coin({ id: 'bitcoin', name: 'Bitcoin', symbol: 'BTC', rank: 1 }),
    coin({ id: 'tether', name: 'Tether', symbol: 'USDT', rank: 3 }),
    coin({ id: 'new-token', name: 'New Token', symbol: 'NEW', rank: 40 }),
  ] });
  assert.deepEqual(result.candidates.map((candidate) => candidate.id), ['new-token']);
});

test('does not treat an unrelated token with the same ticker as the researched asset', () => {
  const result = rankUnheldTokenCandidates({ holdings: [
    holding({ id: 'solana:hype-meme', chain: 'solana', address: 'some-other-contract', symbol: 'HYPE', name: 'Hype Meme' }),
  ], ...complete, marketCoins: [coin({ id: 'hyperliquid', name: 'Hyperliquid', symbol: 'HYPE', rank: 9, contractAddresses: ['canonical-hype-contract'] })] });
  assert.deepEqual(result.candidates.map((candidate) => candidate.id), ['hyperliquid']);
});

test('excludes the same project when its exact contract appears on another chain', () => {
  const result = rankUnheldTokenCandidates({ holdings: [
    holding({ id: 'base:hype', chain: 'base', address: 'canonical-hype-contract', symbol: 'WHYPE', name: 'Wrapped HYPE' }),
  ], ...complete, marketCoins: [coin({ id: 'hyperliquid', name: 'Hyperliquid', symbol: 'HYPE', rank: 9, contractAddresses: ['canonical-hype-contract'] })] });
  assert.equal(result.candidates.length, 0);
  assert.match(result.excluded[0].reasons[0], /nom, contrat ou équivalence connue/);
});

test('scores research from risk, liquidity, market cap, and 7-day plus 1-month data', () => {
  const result = rankUnheldTokenCandidates({ holdings: [], ...complete, marketCoins: [coin({ id: 'new-token', name: 'New Token', symbol: 'NEW', rank: 12, percentChange7d: 9.876 })] });
  assert.equal(result.candidates.length, 1);
  assert.equal(result.candidates[0].researchScore, 71);
  assert.match(result.candidates[0].reasons[0], /qualité de marché 70 %/);
  assert.match(result.candidates[0].reasons[1], /liquidité 80 \/ 100/);
  assert.match(result.candidates[0].reasons[2], /1 mois/);
  assert.match(result.candidates[0].cautions[0], /Volatilité/);
});

test('excludes missing research fields, weak liquidity, high risk, and simultaneous deep drawdowns', () => {
  const result = rankUnheldTokenCandidates({ holdings: [], ...complete, marketCoins: [
    coin({ id: 'hyperliquid', name: 'Hyperliquid', symbol: 'HYPE', rank: 9, riskScore: null }),
    coin({ id: 'thin', name: 'Thin', symbol: 'THIN', liquidityScore: 29 }),
    coin({ id: 'risky', name: 'Risky', symbol: 'RSK', riskScore: 71 }),
    coin({ id: 'falling', name: 'Falling', symbol: 'FAL', percentChange7d: -16, percentChange1m: -16 }),
    coin({ id: 'unknown', name: 'Unknown', symbol: 'UNK', marketCapUsd: null }),
    coin({ id: 'outside', name: 'Outside top 100', symbol: 'OUT', rank: 101 }),
  ] });
  assert.equal(result.candidates.length, 0);
  assert.match(result.message ?? '', /Aucun token hors portefeuille/);
  const hype = result.excluded.find((candidate) => candidate.id === 'hyperliquid');
  assert.ok(hype);
  assert.equal(hype.rank, 9);
  assert.deepEqual(hype.reasons, ['Score de risque CoinStats indisponible.']);
});

test('ranks higher liquidity and lower risk over a short-term price spike', () => {
  const result = rankUnheldTokenCandidates({ holdings: [], ...complete, marketCoins: [
    coin({ id: 'spike', name: 'Spike', symbol: 'SPK', liquidityScore: 35, marketCapScore: 50, riskScore: 65, percentChange7d: 60, percentChange1m: -4 }),
    coin({ id: 'quality', name: 'Quality', symbol: 'QLT', liquidityScore: 85, marketCapScore: 78, riskScore: 18, percentChange7d: 4, percentChange1m: 10 }),
  ] });
  assert.deepEqual(result.candidates.map((candidate) => candidate.id), ['quality', 'spike']);
});

test('does not claim that a token is unheld when any wallet read or portfolio price is incomplete', () => {
  const marketCoins = [coin({ id: 'new-token', name: 'New Token', symbol: 'NEW' })];
  const walletPartial = rankUnheldTokenCandidates({ holdings: [], marketCoins, ...complete, walletDataComplete: false });
  const pricesPartial = rankUnheldTokenCandidates({ holdings: [], marketCoins, ...complete, portfolioDataComplete: false });
  assert.equal(walletPartial.candidates.length, 0);
  assert.match(walletPartial.message ?? '', /ne peux pas confirmer/);
  assert.equal(pricesPartial.candidates.length, 0);
  assert.match(pricesPartial.message ?? '', /actifs sans prix/);
});

test('limits the discovery list to five even when more market assets qualify', () => {
  const marketCoins = Array.from({ length: 8 }, (_, index) => coin({
    id: `token-${index}`,
    name: `Token ${index}`,
    symbol: `T${index}`,
    rank: index + 1,
    percentChange7d: 8 + index,
    liquidityScore: 80 + index,
  }));
  const result = rankUnheldTokenCandidates({ holdings: [], ...complete, marketCoins });
  assert.equal(result.candidates.length, 5);
  assert.equal(new Set(result.candidates.map((candidate) => candidate.symbol)).size, 5);
  assert.deepEqual(result.candidates.map((candidate) => candidate.researchScore), [...result.candidates.map((candidate) => candidate.researchScore)].sort((a, b) => b - a));
});
