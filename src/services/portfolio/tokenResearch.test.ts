import test from 'node:test';
import assert from 'node:assert/strict';
import { rankPortfolioResearchCandidates } from './tokenResearch';
import type { TokenHolding } from '../../types/portfolio';

function holding(overrides: Partial<TokenHolding> & Pick<TokenHolding, 'id' | 'chain' | 'address' | 'symbol' | 'name' | 'valueUsd'>): TokenHolding {
  return {
    decimals: 8,
    balance: 1,
    priceUsd: 10,
    priceChange24h: 0,
    liquidityUsd: null,
    fdv: null,
    isNative: false,
    walletAddress: 'wallet',
    ...overrides,
  };
}

const complete = { walletDataComplete: true, portfolioDataComplete: true };

test('does not propose research priorities with incomplete wallet or pricing data', () => {
  const token = holding({ id: 'base:a', chain: 'base', address: 'a', symbol: 'AAA', name: 'Alpha', valueUsd: 90 });
  const walletPartial = rankPortfolioResearchCandidates({ holdings: [token], totalPortfolioUsd: 100, ...complete, walletDataComplete: false });
  const portfolioPartial = rankPortfolioResearchCandidates({ holdings: [token], totalPortfolioUsd: 100, ...complete, portfolioDataComplete: false });
  assert.equal(walletPartial.candidates.length, 0);
  assert.match(walletPartial.message ?? '', /lectures de portefeuille sont incomplètes/);
  assert.equal(portfolioPartial.candidates.length, 0);
  assert.match(portfolioPartial.message ?? '', /sans prix/);
});

test('combines canonical cbBTC positions across chains and explains its portfolio exposure', () => {
  const base = holding({ id: 'base:cbbtc', chain: 'base', address: '0xcbb7c0000ab88b473b1f5afd9ef808440eed33bf', symbol: 'cbBTC', name: 'Coinbase Wrapped BTC', valueUsd: 90 });
  const solana = holding({ id: 'solana:cbbtc', chain: 'solana', address: 'cbbtcf3aa214zXHbiAZQwf4122FBYbraNdFqgw4iMij', symbol: 'cbBTC', name: 'Coinbase Wrapped BTC', valueUsd: 60 });
  const result = rankPortfolioResearchCandidates({ holdings: [base, solana], totalPortfolioUsd: 1_000, ...complete });
  assert.equal(result.candidates.length, 1);
  assert.equal(result.candidates[0].valueUsd, 150);
  assert.equal(result.candidates[0].portfolioSharePct, 15);
  assert.equal(result.candidates[0].holdings.length, 2);
  assert.match(result.candidates[0].reasons[0], /15\.0 % du portefeuille/);
});

test('returns zero for assets under both review thresholds and never returns more than five', () => {
  const quiet = holding({ id: 'base:quiet', chain: 'base', address: 'quiet', symbol: 'QUIET', name: 'Quiet', valueUsd: 4, priceChange24h: 1 });
  const empty = rankPortfolioResearchCandidates({ holdings: [quiet], totalPortfolioUsd: 1_000, ...complete });
  assert.equal(empty.candidates.length, 0);
  assert.match(empty.message ?? '', /Aucun actif ne franchit/);

  const tokens = Array.from({ length: 8 }, (_, index) => holding({
    id: `base:token-${index}`,
    chain: 'base',
    address: `token-${index}`,
    symbol: `T${index}`,
    name: `Token ${index}`,
    valueUsd: 100 - index,
    priceChange24h: 0,
  }));
  const limited = rankPortfolioResearchCandidates({ holdings: tokens, totalPortfolioUsd: 1_000, ...complete });
  assert.equal(limited.candidates.length, 5);
  assert.deepEqual(limited.candidates.map((candidate) => candidate.symbol), ['T0', 'T1', 'T2', 'T3', 'T4']);
});

test('uses only finite, explicitly supplied market moves in the explanation', () => {
  const token = holding({ id: 'base:mover', chain: 'base', address: 'mover', symbol: 'MOVE', name: 'Mover', valueUsd: 20, priceChange24h: -7.25 });
  const result = rankPortfolioResearchCandidates({ holdings: [token], totalPortfolioUsd: 1_000, ...complete });
  assert.equal(result.candidates.length, 1);
  assert.ok(result.candidates[0].reasons.some((reason) => reason.includes('-7.3 %')));
});
