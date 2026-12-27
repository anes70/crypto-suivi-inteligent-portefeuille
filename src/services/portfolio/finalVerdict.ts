import type { AiDecision } from '../../types/ai';
import type { PortfolioFitResult } from './portfolioFit';

/**
 * Un seul verdict à l'écran : un avis d'action de l'IA (acheter ou vendre) n'est affiché comme
 * décision que si les règles du portefeuille le confirment. Sinon la décision est « ATTENDRE ».
 */
export function getFinalVerdict(
  aiDecision: AiDecision,
  fit: Pick<PortfolioFitResult, 'status' | 'suggestedSellPct'>
): { decision: AiDecision; overridden: boolean } {
  const rejectedBuy = aiDecision === 'RENFORCER' && fit.status !== 'eligible';
  const rejectedSell =
    (aiDecision === 'VENDRE' || aiDecision === 'PRENDRE PROFITS') && fit.suggestedSellPct <= 0;
  return rejectedBuy || rejectedSell
    ? { decision: 'ATTENDRE', overridden: true }
    : { decision: aiDecision, overridden: false };
}
