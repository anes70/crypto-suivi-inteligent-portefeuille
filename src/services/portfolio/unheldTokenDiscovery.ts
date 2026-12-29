import type { CoinStatsDiscoveryCoin } from '../market/coinstatsDiscovery';
import { getAssetFamily, type AssetFamily } from './assetFamily';
import type { TokenHolding } from '../../types/portfolio';

const MAX_RANK = 100;
const STABLECOIN_SYMBOLS = new Set([
  'USDT', 'USDC', 'USDS', 'DAI', 'USDE', 'FDUSD', 'TUSD', 'PYUSD', 'USDP', 'USDD', 'GUSD', 'EURC', 'USD0',
]);
const FAMILY_SYMBOLS: Record<AssetFamily, string> = { BTC: 'BTC', ETH: 'ETH', SOL: 'SOL' };

export interface UnheldTokenCandidate extends CoinStatsDiscoveryCoin {
  key: string;
  reasons: string[];
}

export interface UnheldTokenDiscoveryResult {
  candidates: UnheldTokenCandidate[];
  message: string | null;
}

function normalizedIdentity(value: string): string {
  return value.trim().toLowerCase().replace(/[^a-z0-9]/g, '');
}

function isAlreadyHeld(coin: CoinStatsDiscoveryCoin, holdings: TokenHolding[]): boolean {
  const symbol = coin.symbol.trim().toUpperCase();
  const name = normalizedIdentity(coin.name);
  const candidateContracts = new Set(coin.contractAddresses.map((address) => address.trim().toLowerCase()));
  return holdings.some((holding) => {
    if (holding.symbol.trim().toUpperCase() === symbol || normalizedIdentity(holding.name) === name) return true;
    if (candidateContracts.has(holding.address.trim().toLowerCase())) return true;
    const family = getAssetFamily(holding);
    return family !== null && FAMILY_SYMBOLS[family] === symbol;
  });
}

/** Picks explainable, unheld discovery candidates from CoinStats market data. It never signals a buy. */
export function rankUnheldTokenCandidates(
  input: {
    holdings: TokenHolding[];
    walletDataComplete: boolean;
    portfolioDataComplete: boolean;
    marketCoins: CoinStatsDiscoveryCoin[];
  },
  maximum = 5,
): UnheldTokenDiscoveryResult {
  const limit = Number.isFinite(maximum) ? Math.max(0, Math.min(5, Math.floor(maximum))) : 5;
  if (limit === 0) return { candidates: [], message: null };
  if (!input.walletDataComplete) {
    return { candidates: [], message: 'La lecture d’au moins un portefeuille est incomplète. Je ne peux pas confirmer quels actifs tu ne détiens pas; aucun candidat affiché.' };
  }
  if (!input.portfolioDataComplete) {
    return { candidates: [], message: 'Le portefeuille comporte des actifs sans prix ou des données partielles. J’attends un relevé complet pour éviter de proposer un actif déjà détenu.' };
  }
  if (input.marketCoins.length === 0) {
    return { candidates: [], message: 'CoinStats n’a fourni aucun actif de marché exploitable.' };
  }

  const heldSymbols = new Set(input.holdings.map((holding) => holding.symbol.trim().toUpperCase()).filter(Boolean));
  const eligible = input.marketCoins.flatMap((coin): UnheldTokenCandidate[] => {
    const symbol = coin.symbol.trim().toUpperCase();
    if (!coin.id || !symbol || !coin.name.trim() || heldSymbols.has(symbol) || isAlreadyHeld(coin, input.holdings)) return [];
    if (STABLECOIN_SYMBOLS.has(symbol)) return [];
    if (coin.rank === null || !Number.isInteger(coin.rank) || coin.rank < 1 || coin.rank > MAX_RANK) return [];
    if (coin.priceUsd === null || !Number.isFinite(coin.priceUsd) || coin.priceUsd <= 0) return [];
    if (coin.marketCapUsd === null || !Number.isFinite(coin.marketCapUsd) || coin.marketCapUsd <= 0) return [];
    if (coin.volume24hUsd === null || !Number.isFinite(coin.volume24hUsd) || coin.volume24hUsd <= 0) return [];
    if (coin.percentChange7d === null || !Number.isFinite(coin.percentChange7d) || coin.percentChange7d <= 0) return [];

    const reasons = [
      `Rang CoinStats #${coin.rank}, parmi les 100 premières capitalisations de sa liste.`,
      `Variation sur 7 jours : +${coin.percentChange7d.toFixed(2)} %; momentum récent à examiner, sans garantie de suite.`,
      `Capitalisation : ${coin.marketCapUsd.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} $ · volume 24 h déclaré : ${coin.volume24hUsd.toLocaleString('fr-FR', { maximumFractionDigits: 0 })} $.`,
    ];
    return [{ ...coin, symbol, key: coin.id, reasons }];
  });

  const candidates = eligible.sort((a, b) => (b.percentChange7d ?? 0) - (a.percentChange7d ?? 0) || (a.rank ?? Infinity) - (b.rank ?? Infinity)).slice(0, limit);
  return {
    candidates,
    message: candidates.length === 0
      ? 'Aucun token hors portefeuille ne correspond aux critères visibles : rang CoinStats dans les 100 premiers, cours/capitalisation/volume disponibles et variation 7 jours positive. La liste reste vide.'
      : null,
  };
}
