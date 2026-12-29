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
  excluded: Array<{ id: string; name: string; symbol: string; rank: number | null; reasons: string[] }>;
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
    // A ticker is not a unique asset identity: unrelated projects commonly reuse symbols.
    if (normalizedIdentity(holding.name) === name) return true;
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
  if (limit === 0) return { candidates: [], excluded: [], message: null };
  if (!input.walletDataComplete) {
    return { candidates: [], excluded: [], message: 'La lecture d’au moins un portefeuille est incomplète. Je ne peux pas confirmer quels actifs tu ne détiens pas; aucun candidat affiché.' };
  }
  if (!input.portfolioDataComplete) {
    return { candidates: [], excluded: [], message: 'Le portefeuille comporte des actifs sans prix ou des données partielles. J’attends un relevé complet pour éviter de proposer un actif déjà détenu.' };
  }
  if (input.marketCoins.length === 0) {
    return { candidates: [], excluded: [], message: 'CoinStats n’a fourni aucun actif de marché exploitable.' };
  }

  const eligible: UnheldTokenCandidate[] = [];
  const excluded: UnheldTokenDiscoveryResult['excluded'] = [];
  for (const coin of input.marketCoins) {
    const symbol = coin.symbol.trim().toUpperCase();
    if (!coin.id || !symbol || !coin.name.trim() || STABLECOIN_SYMBOLS.has(symbol)) continue;
    const exclusionReasons: string[] = [];
    if (isAlreadyHeld(coin, input.holdings)) exclusionReasons.push('Actif correspondant déjà détenu (nom, contrat ou équivalence connue).');
    if (coin.rank === null || !Number.isInteger(coin.rank) || coin.rank < 1 || coin.rank > MAX_RANK) exclusionReasons.push(`Rang CoinStats hors du top ${MAX_RANK} ou manquant.`);
    if (coin.priceUsd === null || !Number.isFinite(coin.priceUsd) || coin.priceUsd <= 0) exclusionReasons.push('Cours absent ou invalide.');
    if (coin.marketCapUsd === null || !Number.isFinite(coin.marketCapUsd) || coin.marketCapUsd <= 0) exclusionReasons.push('Capitalisation absente ou invalide.');
    if (coin.volume24hUsd === null || !Number.isFinite(coin.volume24hUsd) || coin.volume24hUsd <= 0) exclusionReasons.push('Volume 24 h absent ou invalide.');
    if (coin.percentChange7d === null || !Number.isFinite(coin.percentChange7d)) exclusionReasons.push('Variation 7 jours indisponible.');
    if (coin.percentChange1m === null || !Number.isFinite(coin.percentChange1m)) exclusionReasons.push('Variation 1 mois indisponible.');
    if (coin.liquidityScore === null || !Number.isFinite(coin.liquidityScore)) exclusionReasons.push('Score de liquidité CoinStats indisponible.');
    else if (coin.liquidityScore < MIN_LIQUIDITY_SCORE) exclusionReasons.push(`Score de liquidité ${coin.liquidityScore.toFixed(1)} inférieur au seuil ${MIN_LIQUIDITY_SCORE}.`);
    if (coin.marketCapScore === null || !Number.isFinite(coin.marketCapScore)) exclusionReasons.push('Score de capitalisation CoinStats indisponible.');
    if (coin.riskScore === null || !Number.isFinite(coin.riskScore)) exclusionReasons.push('Score de risque CoinStats indisponible.');
    else if (coin.riskScore > MAX_RISK_SCORE) exclusionReasons.push(`Score de risque ${coin.riskScore.toFixed(1)} supérieur au seuil ${MAX_RISK_SCORE}.`);
    if (coin.volatilityScore === null || !Number.isFinite(coin.volatilityScore)) exclusionReasons.push('Score de volatilité CoinStats indisponible.');
    if (coin.percentChange7d !== null && coin.percentChange1m !== null &&
        Number.isFinite(coin.percentChange7d) && Number.isFinite(coin.percentChange1m) &&
        coin.percentChange7d <= MAX_NEGATIVE_TREND && coin.percentChange1m <= MAX_NEGATIVE_TREND) {
      exclusionReasons.push('Baisse supérieure à 15 % sur 7 jours et 1 mois.');
    }
    if (exclusionReasons.length > 0) {
      excluded.push({ id: coin.id, name: coin.name, symbol, rank: coin.rank, reasons: exclusionReasons });
      continue;
    }

    const marketCapUsd = coin.marketCapUsd!;
    const percentChange7d = coin.percentChange7d!;
    const percentChange1m = coin.percentChange1m!;
    const liquidityScore = coin.liquidityScore!;
    const marketCapScore = coin.marketCapScore!;
    const riskScore = coin.riskScore!;
    const volatilityScore = coin.volatilityScore!;
    const fdvRatio = coin.fullyDilutedValuationUsd !== null && marketCapUsd > 0
      ? coin.fullyDilutedValuationUsd / marketCapUsd
      : null;
    const reasons = [
      `Score de présélection Meridian : ${formatScore(scoreResearch(coin))} (qualité de marché 70 % : liquidité 40 %, capitalisation 30 %, risque inversé 30 %; tendance 30 % : 7 jours 35 %, 1 mois 65 %).`,
      `Données CoinStats : liquidité ${formatScore(liquidityScore)}, score capitalisation ${formatScore(marketCapScore)}, score de risque ${formatScore(riskScore)} (plus haut = risque plus élevé).`,
      `Rendement observé : ${percentChange7d.toFixed(2)} % sur 7 jours et ${percentChange1m.toFixed(2)} % sur 1 mois; le mouvement court terme compte moins que les critères de marché et de risque.`,
    ];
    const cautions = [
      `Volatilité CoinStats : ${formatScore(volatilityScore)}; ce score est un indicateur de volatilité, pas une prévision.`,
      fdvRatio !== null && fdvRatio > 1.5
        ? `FDV / capitalisation : ${fdvRatio.toFixed(2)}×; l’écart signale une valorisation diluée nettement supérieure, sans indiquer à lui seul le calendrier de déblocage.`
        : fdvRatio !== null
          ? `FDV / capitalisation : ${fdvRatio.toFixed(2)}×; ce ratio ne renseigne pas à lui seul sur le calendrier des tokens bloqués.`
          : 'Données FDV ou capitalisation manquantes : la dilution future ne peut pas être évaluée ici.',
    ];
    eligible.push({ ...coin, symbol, key: coin.id, researchScore: scoreResearch(coin), reasons, cautions });
  }

  const sortedEligible = eligible.sort((a, b) => b.researchScore - a.researchScore || (a.rank ?? Infinity) - (b.rank ?? Infinity));
  const candidates = sortedEligible.slice(0, limit);
  for (const candidate of sortedEligible.slice(limit)) {
    excluded.push({ id: candidate.id!, name: candidate.name, symbol: candidate.symbol, rank: candidate.rank, reasons: [`Score ${candidate.researchScore}/100 : hors des ${limit} premières pistes affichées.`] });
  }
  excluded.sort((a, b) => (a.rank ?? Infinity) - (b.rank ?? Infinity));
  return {
    candidates,
    excluded,
    message: candidates.length === 0
      ? 'Aucun token hors portefeuille ne passe cette présélection. Il faut un rang ≤ 100, des données de marché et de tendance complètes, un score de liquidité ≥ 30, un score de risque ≤ 70 et ne pas baisser de plus de 15 % à la fois sur 7 jours et 1 mois. Aucun critère ne sera inventé si CoinStats ne fournit pas les mesures.'
      : null,
  };
}
