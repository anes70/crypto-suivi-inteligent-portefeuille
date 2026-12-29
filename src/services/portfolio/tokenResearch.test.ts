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

test('explains market-cap rank, observed seven-day momentum, and volume for candidates', () => {
  const result = rankUnheldTokenCandidates({ holdings: [], ...complete, marketCoins: [coin({ id: 'new-token', name: 'New Token', symbol: 'NEW', rank: 12, percentChange7d: 9.876 })] });
  assert.equal(result.candidates.length, 1);
  assert.match(result.candidates[0].reasons[0], /Rang CoinStats #12/);
  assert.match(result.candidates[0].reasons[1], /\+9\.88 %/);
  assert.match(result.candidates[0].reasons[2], /volume 24 h déclaré/);
});

test('shows no candidate when history criteria or required market data are missing', () => {
  const result = rankUnheldTokenCandidates({ holdings: [], ...complete, marketCoins: [
    coin({ id: 'flat', name: 'Flat', symbol: 'FLT', percentChange7d: 0 }),
    coin({ id: 'unknown', name: 'Unknown', symbol: 'UNK', marketCapUsd: null }),
    coin({ id: 'outside', name: 'Outside top 100', symbol: 'OUT', rank: 101 }),
  ] });
  assert.equal(result.candidates.length, 0);
  assert.match(result.message ?? '', /Aucun token hors portefeuille/);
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
  }));
  const result = rankUnheldTokenCandidates({ holdings: [], ...complete, marketCoins });
  assert.equal(result.candidates.length, 5);
  assert.deepEqual(result.candidates.map((candidate) => candidate.symbol), ['T7', 'T6', 'T5', 'T4', 'T3']);
});
