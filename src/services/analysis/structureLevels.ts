import type { StructureLevels } from '../../types/ai';
import type { OhlcvCandle } from '../../types/onchain';

/**
 * Niveaux de sortie tirés de l'historique journalier du token lui-même : zones où le prix a réellement
 * rebondi ou bloqué, et amplitude quotidienne moyenne (ATR 14). Aucun chiffre n'est proposé par l'IA.
 * Renvoie null si l'historique est trop court ou ne correspond pas au prix actuel.
 */
const MIN_CANDLES = 30;
const LOOKBACK = 180;
const PIVOT = 3;
const MAX_STOP = 0.35;

interface Zone { price: number; touches: number; lastTime: number }

function averageTrueRange(candles: OhlcvCandle[]): number {
  const recent = candles.slice(-15);
  let total = 0;
  for (let i = 1; i < recent.length; i += 1) {
    const { high, low } = recent[i];
    const previous = recent[i - 1].close;
    total += Math.max(high - low, Math.abs(high - previous), Math.abs(low - previous));
  }
  return total / (recent.length - 1);
}

/** Regroupe les sommets et creux proches : un ancien sommet peut devenir un support, et inversement. */
function findZones(candles: OhlcvCandle[], tolerance: number): Zone[] {
  const pivots: { price: number; time: number }[] = [];
  for (let i = PIVOT; i < candles.length - PIVOT; i += 1) {
    const around = candles.slice(i - PIVOT, i + PIVOT + 1);
    if (around.every((c) => c.high <= candles[i].high)) pivots.push({ price: candles[i].high, time: candles[i].time });
    if (around.every((c) => c.low >= candles[i].low)) pivots.push({ price: candles[i].low, time: candles[i].time });
  }
  pivots.sort((a, b) => a.price - b.price);
  const zones: Zone[] = [];
  for (const pivot of pivots) {
    const zone = zones[zones.length - 1];
    if (zone && pivot.price - zone.price <= tolerance) {
      zone.price = (zone.price * zone.touches + pivot.price) / (zone.touches + 1);
      zone.touches += 1;
      zone.lastTime = Math.max(zone.lastTime, pivot.time);
    } else {
      zones.push({ price: pivot.price, touches: 1, lastTime: pivot.time });
    }
  }
  return zones;
}

const show = (value: number) => `$${Number(value.toPrecision(4))}`;
const describe = (zone: Zone) => {
  const date = new Date(zone.lastTime * 1000).toISOString();
  return `${show(zone.price)} (touché ${zone.touches} fois, dernière le ${date.slice(8, 10)}/${date.slice(5, 7)})`;
};

export function computeStructureLevels(dailyCandles: OhlcvCandle[], currentPrice: number): StructureLevels | null {
  const candles = dailyCandles
    .filter((c) => [c.time, c.high, c.low, c.close].every((v) => Number.isFinite(v) && v > 0) && c.high >= c.low)
    .sort((a, b) => a.time - b.time)
    .slice(-LOOKBACK);
  if (candles.length < MIN_CANDLES || !(currentPrice > 0)) return null;
  // Mauvais pool ou mauvaise cotation : l'historique ne décrit pas ce prix.
  if (Math.abs(candles[candles.length - 1].close / currentPrice - 1) > 0.15) return null;

  const atr = averageTrueRange(candles);
  if (!(atr > 0)) return null;
  const zones = findZones(candles, atr * 0.75);
  const basis: string[] = [
    `Calculé sur ${candles.length} jours ; ce token bouge en moyenne de ${((atr / currentPrice) * 100).toFixed(1)} % par jour.`,
  ];

  // Stop : sous le support le plus proche, à au moins 1,5 ATR pour ne pas sortir sur du bruit.
  const supports = zones
    .filter((z) => {
      const stop = z.price - atr * 0.5;
      return z.price < currentPrice && currentPrice - stop >= atr * 1.5 && (currentPrice - stop) / currentPrice <= MAX_STOP;
    })
    .sort((a, b) => b.price - a.price);
  const support = supports.find((z) => z.touches >= 2) ?? supports[0];
  const stopLossUsd = support
    ? support.price - atr * 0.5
    : currentPrice - Math.min(atr * 2.5, currentPrice * MAX_STOP);
  if (!(stopLossUsd > 0)) return null;
  basis.push(support
    ? `Stop-loss sous le support ${describe(support)} : s’il casse, le scénario est invalidé.`
    : 'Aucun support exploitable sous le prix : stop placé selon la volatilité seule, moins fiable.');
  const risk = currentPrice - stopLossUsd;

  const resistances = zones.filter((z) => z.price >= currentPrice + atr).sort((a, b) => a.price - b.price);
  const first = resistances[0];
  const targetPriceUsd = first ? first.price - atr * 0.25 : currentPrice + risk * 2;
  basis.push(first
    ? `Première prise de profit juste avant la résistance ${describe(first)}.`
    : 'Aucune résistance connue au-dessus : première prise de profit projetée à 2 fois le risque.');
  const second = resistances.find((z) => z.price - atr * 0.25 >= targetPriceUsd + atr);
  const takeProfitUsd = second ? second.price - atr * 0.25 : targetPriceUsd + Math.max(risk, atr * 2);
  basis.push(second
    ? `Seconde prise de profit avant la résistance ${describe(second)}.`
    : 'Pas de seconde résistance connue : second palier projeté, à traiter comme une hypothèse.');

  const buyLow = support ? support.price : Math.max(stopLossUsd * 1.03, currentPrice - atr * 1.5);
  const buyHigh = Math.max(buyLow, Math.min(currentPrice, support ? support.price + atr * 0.5 : currentPrice - atr * 0.75));

  return {
    stopLossUsd,
    targetPriceUsd,
    takeProfitUsd,
    idealBuyZone: { minUsd: buyLow, maxUsd: buyHigh },
    basis,
  };
}
