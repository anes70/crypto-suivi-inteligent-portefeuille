import type { CoinStatsDiscoveryCoin } from '../market/coinstatsDiscovery';
import { getAssetFamily, type AssetFamily } from './assetFamily';
import type { TokenHolding } from '../../types/portfolio';

const MAX_RANK = 100;
const MIN_LIQUIDITY_SCORE = 30;
const MAX_RISK_SCORE = 70;
const MAX_NEGATIVE_TREND = -15;
const STABLECOIN_SYMBOLS = new Set([
  'USDT', 'USDC', 'USDS', 'DAI', 'USDE', 'FDUSD', 'TUSD', 'PYUSD', 'USDP', 'USDD', 'GUSD', 'EURC', 'USD0',
]);
const FAMILY_SYMBOLS: Record<AssetFamily, string> = { BTC: 'BTC', ETH: 'ETH', SOL: 'SOL' };

export interface UnheldTokenCandidate extends CoinStatsDiscoveryCoin {
  key: string;
  researchScore: number;
  reasons: string[];
  cautions: string[];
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

function clamp(value: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, value));
}

function scoreResearch(coin: CoinStatsDiscoveryCoin): number {
  const marketQuality = (coin.liquidityScore! * 0.4) + (coin.marketCapScore! * 0.3) + ((100 - coin.riskScore!) * 0.3);
  // Returns are clipped so a short pump cannot dominate liquidity and risk factors.
  const trend = clamp(50 + ((coin.percentChange7d! * 0.35) + (coin.percentChange1m! * 0.65)) / 2, 0, 100);
  return Math.round((marketQuality * 0.7) + (trend * 0.3));
}

function formatScore(value: number): string {
  return `${Math.round(value)} / 100`;
}

/** Screens unheld assets with multi-period market, liquidity, valuation and risk data. */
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
    if (coin.percentChange7d === null || !Number.isFinite(coin.percentChange7d)) return [];
    if (coin.percentChange1m === null || !Number.isFinite(coin.percentChange1m)) return [];
    if (coin.liquidityScore === null || !Number.isFinite(coin.liquidityScore) || coin.liquidityScore < MIN_LIQUIDITY_SCORE) return [];
    if (coin.marketCapScore === null || !Number.isFinite(coin.marketCapScore)) return [];
    if (coin.riskScore === null || !Number.isFinite(coin.riskScore) || coin.riskScore > MAX_RISK_SCORE) return [];
    if (coin.volatilityScore === null || !Number.isFinite(coin.volatilityScore)) return [];
    if (coin.percentChange7d <= MAX_NEGATIVE_TREND && coin.percentChange1m <= MAX_NEGATIVE_TREND) return [];

    const fdvRatio = coin.fullyDilutedValuationUsd !== null && coin.marketCapUsd > 0
      ? coin.fullyDilutedValuationUsd / coin.marketCapUsd
      : null;
    const reasons = [
      `Score de présélection Meridian : ${formatScore(scoreResearch(coin))} (qualité de marché 70 % : liquidité 40 %, capitalisation 30 %, risque inversé 30 %; tendance 30 % : 7 jours 35 %, 1 mois 65 %).`,
      `Données CoinStats : liquidité ${formatScore(coin.liquidityScore)}, score capitalisation ${formatScore(coin.marketCapScore)}, score de risque ${formatScore(coin.riskScore)} (plus haut = risque plus élevé).`,
      `Rendement observé : ${coin.percentChange7d.toFixed(2)} % sur 7 jours et ${coin.percentChange1m.toFixed(2)} % sur 1 mois; le mouvement court terme compte moins que les critères de marché et de risque.`,
    ];
    const cautions = [
      `Volatilité CoinStats : ${formatScore(coin.volatilityScore)}; ce score est un indicateur de volatilité, pas une prévision.`,
      fdvRatio !== null && fdvRatio > 1.5
        ? `FDV / capitalisation : ${fdvRatio.toFixed(2)}×; l’écart signale une valorisation diluée nettement supérieure, sans indiquer à lui seul le calendrier de déblocage.`
        : fdvRatio !== null
          ? `FDV / capitalisation : ${fdvRatio.toFixed(2)}×; ce ratio ne renseigne pas à lui seul sur le calendrier des tokens bloqués.`
          : 'Données FDV ou capitalisation manquantes : la dilution future ne peut pas être évaluée ici.',
    ];
    return [{ ...coin, symbol, key: coin.id, researchScore: scoreResearch(coin), reasons, cautions }];
  });

  const candidates = eligible.sort((a, b) => b.researchScore - a.researchScore || (a.rank ?? Infinity) - (b.rank ?? Infinity)).slice(0, limit);
  return {
    candidates,
    message: candidates.length === 0
      ? 'Aucun token hors portefeuille ne passe cette présélection. Il faut un rang ≤ 100, des données de marché et de tendance complètes, un score de liquidité ≥ 30, un score de risque ≤ 70 et ne pas baisser de plus de 15 % à la fois sur 7 jours et 1 mois. Aucun critère ne sera inventé si CoinStats ne fournit pas les mesures.'
      : null,
  };
}
