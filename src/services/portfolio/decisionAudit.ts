import type { AiDecision } from '../../types/ai';

export interface DecisionAuditInput {
  decision: AiDecision;
  globalScore: number | null;
  coveragePct: number;
  technicalScore: number | null;
  marketScore: number | null;
  riskQualityScore: number | null;
  rsi14: number | null;
  roiPercent: number | null;
}

export interface DecisionAuditResult {
  status: 'corroborated' | 'mixed' | 'contradicted' | 'insufficient';
  title: string;
  explanation: string;
  evidence: string[];
}

function validScore(value: number | null): value is number {
  return value !== null && Number.isFinite(value) && value >= 0 && value <= 100;
}

function validMetric(value: number | null): value is number {
  return value !== null && Number.isFinite(value);
}

function validRsi(value: number | null): value is number {
  return value !== null && Number.isFinite(value) && value >= 0 && value <= 100;
}

/**
 * Compares an AI-generated label with independently calculated metrics.
 * Corroboration is only a consistency check, not proof of predictive accuracy.
 */
export function auditAiDecision(input: DecisionAuditInput): DecisionAuditResult {
  const technical = validScore(input.technicalScore) ? input.technicalScore : null;
  const market = validScore(input.marketScore) ? input.marketScore : null;
  const risk = validScore(input.riskQualityScore) ? input.riskQualityScore : null;
  const global = validScore(input.globalScore) ? input.globalScore : null;
  const available = [technical, market, risk].filter((value) => value !== null);
  // A score below 40 is already meaningfully weak; 35 was too strict and
  // made a 37/100 technical score look like no weakness at all.
  const weak = available.filter((value) => value < 40);
  const hasValidCoverage =
    Number.isFinite(input.coveragePct) && input.coveragePct >= 0 && input.coveragePct <= 100;
  const evidence: string[] = [];

  if (technical !== null) evidence.push(`Technique : ${Math.round(technical)}/100`);
  if (market !== null) evidence.push(`Marché : ${Math.round(market)}/100`);
  if (risk !== null) evidence.push(`Qualité du risque : ${Math.round(risk)}/100`);
  if (global !== null) evidence.push(`Score composite : ${Math.round(global)}/100`);

  const insufficient = (explanation: string): DecisionAuditResult => ({
    status: 'insufficient',
    title: 'Vérification indépendante incomplète',
    explanation,
    evidence,
  });
  const contradicted = (explanation: string): DecisionAuditResult => ({
    status: 'contradicted',
    title: 'Désaccord avec les indicateurs',
    explanation,
    evidence,
  });
  const corroborated = (explanation: string): DecisionAuditResult => ({
    status: 'corroborated',
    title: 'Signaux quantitatifs concordants',
    explanation,
    evidence,
  });

  switch (input.decision) {
    case 'RENFORCER':
      if (!hasValidCoverage || input.coveragePct < 75 || technical === null || market === null || risk === null) {
        return insufficient('Un renforcement exige une couverture d’au moins 75 % et des données techniques, de marché et de qualité du risque.');
      }
      if (technical >= 55 && market >= 55 && risk >= 45 && global !== null && global >= 60) {
        return corroborated('Les trois catégories essentielles et le score global soutiennent le signal de renforcement.');
      }
      return contradicted('Le signal de renforcement n’est pas soutenu par les seuils techniques, de marché et de qualité du risque.');

    case 'VENDRE':
      if (!hasValidCoverage || input.coveragePct < 50 || available.length === 0) {
        return insufficient('Il manque des données indépendantes pour confirmer une dégradation.');
      }
      if (weak.length > 0) {
        return corroborated('Au moins une catégorie quantitative présente une faiblesse marquée.');
      }
      return contradicted('Aucune des catégories quantitatives disponibles ne montre actuellement une faiblesse marquée.');

    case 'PRENDRE PROFITS': {
      const roiTrigger = validMetric(input.roiPercent) && input.roiPercent >= 20;
      const rsiTrigger = validRsi(input.rsi14) && input.rsi14 >= 70 && validMetric(input.roiPercent) && input.roiPercent > 0;
      if (!validMetric(input.roiPercent) && !validMetric(input.rsi14)) {
        return insufficient('Le ROI et le RSI sont indisponibles : la prise de profits ne peut pas être vérifiée indépendamment.');
      }
      if (roiTrigger || rsiTrigger) {
        return corroborated('Le ROI atteint 20 % ou plus, ou le RSI atteint la zone de surachat (70+) avec un ROI positif.');
      }
      return contradicted('Ni le ROI (seuil 20 %) ni le RSI (seuil 70, avec ROI positif) ne confirment actuellement une prise de profits.');
    }

    case 'ÉVITER':
      if (!hasValidCoverage || input.coveragePct < 50 || available.length === 0) {
        return insufficient('Les données indépendantes sont trop limitées pour confirmer un profil à éviter.');
      }
      if ((risk !== null && risk <= 35) || (global !== null && global <= 40)) {
        return corroborated('La qualité du risque ou le score composite signale une situation défavorable.');
      }
      return contradicted('Les indicateurs disponibles ne confirment pas un profil suffisamment défavorable pour justifier « ÉVITER ».');

    case 'CONSERVER':
      if (global === null) return insufficient('Le score composite global est indisponible.');
      if (global < 35) return contradicted('Le score composite est très faible et contredit le maintien sans réserve.');
      if (global >= 40 && global <= 75) return corroborated('Le score composite se situe dans une zone compatible avec une conservation prudente.');
      return {
        status: 'mixed',
        title: 'Signal à nuancer',
        explanation: 'Le score composite est éloigné de la zone neutre ; le maintien mérite une vérification des catégories individuelles.',
        evidence,
      };

    case 'ATTENDRE':
      if (!hasValidCoverage || input.coveragePct < 50 || global === null || available.length < 2) {
        return insufficient('Il faut au moins deux catégories quantitatives et un score global pour évaluer la cohérence du signal d’attente.');
      }
      if (global >= 40 && global <= 60) {
        return corroborated('Le score composite est proche de la zone neutre, ce qui soutient l’attente.');
      }
      if (Math.max(...available) - Math.min(...available) >= 30) {
        return corroborated('Les catégories quantitatives sont fortement divergentes, ce qui soutient une attente.');
      }
      return {
        status: 'mixed',
        title: 'Signal à nuancer',
        explanation: 'Les indicateurs ne sont ni franchement neutres ni suffisamment divergents pour confirmer clairement l’attente.',
        evidence,
      };
  }
}
