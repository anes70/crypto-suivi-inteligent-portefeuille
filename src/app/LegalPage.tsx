import { AlertTriangle, Scale, ShieldCheck } from 'lucide-react';
import type { ReactNode } from 'react';

function LegalSection({ title, children }: { title: string; children: ReactNode }) {
  return (
    <section className="glass-panel rounded-xl p-5 space-y-2">
      <h2 className="text-sm font-semibold text-slate-900 dark:text-white">{title}</h2>
      <div className="text-xs leading-relaxed text-slate-600 dark:text-slate-300 space-y-2">{children}</div>
    </section>
  );
}

export function LegalPage() {
  return (
    <div className="max-w-4xl space-y-5">
      <header className="space-y-2">
        <div className="flex items-center gap-2 text-blue-600 dark:text-blue-400">
          <Scale className="w-5 h-5" />
          <span className="text-xs font-semibold uppercase tracking-wide">Informations légales</span>
        </div>
        <h1 className="text-xl font-semibold text-slate-900 dark:text-white">Avertissements, conditions d’utilisation et informations légales</h1>
        <p className="text-xs text-slate-500 dark:text-slate-400">À lire avant d’utiliser les données, analyses, scores et propositions affichés par Meridian.</p>
      </header>

      <section className="rounded-xl border-2 border-amber-500/50 bg-amber-500/10 p-5 space-y-3">
        <div className="flex items-center gap-2 text-amber-800 dark:text-amber-300">
          <AlertTriangle className="w-5 h-5" />
          <h2 className="text-sm font-bold">AVERTISSEMENT ESSENTIEL — OUTIL INFORMATIF UNIQUEMENT</h2>
        </div>
        <p className="text-sm font-semibold leading-relaxed text-slate-900 dark:text-white">
          Meridian est conçu comme un outil logiciel d’information, de suivi et d’analyse expérimentale. Il n’a pas vocation à fournir un service réglementé de conseil sur crypto-actifs ou de gestion de portefeuille, ni un conseil financier, juridique ou fiscal. Il ne constitue ni une offre, ni une sollicitation, ni une incitation à acheter, vendre, conserver ou échanger un actif.
        </p>
        <p className="text-xs leading-relaxed text-slate-700 dark:text-slate-200">
          Les mentions « ACHETER », « RENFORCER », « VENDRE », « PRENDRE PROFITS », « CONSERVER », « ATTENDRE » ou « ÉVITER », les scores, pourcentages de position, montants indicatifs, objectifs de prix, zones d’achat, take-profit et stop-loss sont des sorties algorithmiques ou générées automatiquement à titre expérimental. Ce sont des simulations et pistes de réflexion, pas des instructions à suivre ni des décisions adaptées à ta situation personnelle.
        </p>
        <p className="text-xs font-semibold leading-relaxed text-slate-700 dark:text-slate-200">
          Tu restes seul responsable de tes décisions et de leurs conséquences. Vérifie les informations par tes propres moyens et n’engage jamais de fonds que tu ne peux pas te permettre de perdre.
        </p>
      </section>

      <LegalSection title="1. Nature du service et absence de conseil">
        <p>Meridian est conçu comme un tableau de bord personnel permettant notamment d’observer des portefeuilles, des données de marché, des indicateurs techniques, des métriques on-chain et des informations de sentiment. Les analyses automatiques ont une finalité exclusivement informative, pédagogique et expérimentale.</p>
        <p>Meridian n’agit pas en qualité de conseiller en investissements financiers, prestataire de services d’investissement, gestionnaire de portefeuille, courtier, plateforme d’échange, dépositaire ou conseiller fiscal ou juridique. Aucune relation de conseil, de mandat, de gestion, de représentation ou de confiance financière n’est créée par l’utilisation du logiciel.</p>
        <p>Une proposition calculée à partir des actifs suivis, du poids d’une position ou de la valeur estimée d’un portefeuille ne constitue pas une évaluation complète de ta situation financière, de tes revenus, de tes dettes, de tes objectifs, de ton horizon, de ta tolérance aux pertes ou de tes besoins de liquidité. Elle ne doit donc pas être considérée comme un conseil personnalisé.</p>
        <p><strong>Attention à la qualification réglementaire :</strong> le fait qu’un outil soit présenté comme « informatif » ou qu’il affiche un avertissement ne suffit pas, à lui seul, à déterminer son statut juridique. Une recommandation automatisée qui indique à une personne déterminée quoi acheter, vendre ou conserver, et qui tient compte de son portefeuille ou d’autres éléments personnels, peut soulever la question d’un service de conseil personnalisé sur crypto-actifs au regard du règlement MiCA. La qualification dépend du fonctionnement réel, de la manière dont le service est proposé et de ses conditions d’utilisation. Avant toute diffusion à des tiers ou commercialisation, fais examiner les fonctionnalités, les parcours utilisateurs et les communications par un avocat spécialisé et, si nécessaire, prends contact avec l’AMF.</p>
      </LegalSection>

      <LegalSection title="2. Scores, algorithmes et intelligence artificielle">
        <p>Les scores composites, indicateurs, règles de gestion et seuils sont expérimentaux et peuvent évoluer. Ils reposent sur des hypothèses, des pondérations et des données qui peuvent être incomplètes, retardées, erronées ou indisponibles. Ils n’ont pas nécessairement fait l’objet d’un audit indépendant, d’une validation statistique, d’un backtest représentatif ou d’une validation prospective.</p>
        <p>Les textes et analyses produits par des modèles d’intelligence artificielle peuvent contenir des erreurs, des contradictions, des approximations, des omissions ou des informations inventées. Une note de confiance n’est pas une probabilité fiable de réussite. Un score élevé ne garantit ni une hausse ni une protection contre une perte.</p>
        <p>Les niveaux de prix, objectifs, stop-loss, take-profit et pourcentages de sortie sont des estimations indicatives. Ils peuvent devenir obsolètes immédiatement après leur calcul et ne tiennent pas nécessairement compte du slippage, des frais, de la profondeur réelle du carnet ou du pool, de la fiscalité, des délais d’exécution ou des conditions propres à ta plateforme.</p>
      </LegalSection>

      <LegalSection title="3. Risques liés aux crypto-actifs">
        <p>Les crypto-actifs sont des actifs hautement volatils et spéculatifs. Leur valeur peut varier brutalement, devenir nulle ou presque, et leur liquidité peut disparaître. Tu peux perdre tout ou partie du capital engagé.</p>
        <p>Les risques comprennent notamment : volatilité extrême, manipulation de marché, faible liquidité, slippage, défaillance d’un protocole ou d’une plateforme, piratage, exploit de smart contract, erreur de réseau, perte de clés, fraude, rug pull, gel ou restriction d’actifs, changements réglementaires et défaillance d’un fournisseur de données.</p>
        <p>La détection d’un risque par Meridian n’est jamais exhaustive. L’absence d’alerte ou de signal défavorable ne signifie pas qu’un token, un contrat, un pool, un protocole ou une transaction est sûr.</p>
      </LegalSection>

      <LegalSection title="4. Pourcentages d’achat et de vente">
        <p>Les pourcentages d’achat sont exprimés par rapport à la valeur estimée du portefeuille suivie par l’application. Les pourcentages de vente sont exprimés par rapport à la position estimée sur l’actif concerné. Les montants en devise sont des équivalents calculés à partir des soldes et prix disponibles au moment de l’analyse.</p>
        <p>Ces calculs peuvent être inexacts si des wallets ne sont pas suivis, si des actifs ne sont pas détectés, si les prix ou soldes sont incomplets, ou si les données sont périmées. Ils ne tiennent pas nécessairement compte des fonds détenus ailleurs, de tes dépenses, de tes obligations, de tes réserves de trésorerie ou de tes contraintes personnelles.</p>
        <p>Une proposition de vendre 25 %, 50 % ou 100 % ne signifie pas que cette vente est opportune ou nécessaire. Une proposition de renforcer ne signifie pas que tu devrais acheter. Aucune transaction n’est déclenchée automatiquement par ces propositions.</p>
      </LegalSection>

      <LegalSection title="5. Données, disponibilité et fournisseurs tiers">
        <p>Les prix, historiques, soldes, données de liquidité, métriques on-chain, actualités et signaux sociaux peuvent provenir de fournisseurs tiers et de réseaux blockchain indépendants. Meridian ne contrôle pas leur disponibilité, leur exactitude, leur fréquence de mise à jour ni leurs méthodes de calcul.</p>
        <p>Des interruptions, limites d’API, retards d’indexation, erreurs de RPC, divergences entre plateformes, données manquantes ou changements de fournisseurs peuvent affecter les résultats. Les valeurs affichées peuvent différer des valeurs réellement exécutables sur une plateforme d’échange.</p>
        <p>Les performances passées, historiques ou simulées ne préjugent pas des performances futures. Les données affichées ne constituent pas une garantie d’exhaustivité ou d’actualité.</p>
      </LegalSection>

      <LegalSection title="6. Fonctionnement en lecture seule et absence d’exécution">
        <p>Les fonctionnalités de suivi et d’analyse sont destinées à consulter des adresses publiques et des données associées. Les propositions d’achat ou de vente ne sont pas des ordres et ne doivent pas être interprétées comme tels. Vérifie toujours le réseau, le contrat, le montant, les frais et l’adresse directement auprès de ton fournisseur avant toute opération.</p>
        <p>Ne communique jamais à Meridian une phrase de récupération, une clé privée ou un secret permettant de contrôler un portefeuille. Toute évolution future des fonctionnalités devra être évaluée séparément ; le présent texte ne promet aucune fonction d’exécution ou de conservation d’actifs.</p>
      </LegalSection>

      <LegalSection title="7. Responsabilité de l’utilisateur et limites">
        <p>Tu utilises Meridian sous ta propre responsabilité. Il t’appartient de vérifier indépendamment les informations, de comprendre les risques, de respecter les lois et règlements applicables et, si nécessaire, de solliciter un professionnel dûment habilité.</p>
        <p>Dans les limites autorisées par la loi applicable, l’éditeur ne garantit pas que le service sera continu, exempt d’erreurs, complet, sécurisé ou adapté à un usage particulier. Aucune disposition de ces mentions n’a pour objet d’exclure une responsabilité qui ne pourrait légalement être exclue, notamment les droits impératifs dont tu bénéficies en tant que consommateur lorsque ceux-ci s’appliquent.</p>
      </LegalSection>

      <LegalSection title="8. Propriété intellectuelle et évolution">
        <p>Sauf mention contraire, les éléments logiciels, interfaces, textes, présentations et signes distinctifs de Meridian sont protégés par les règles applicables de propriété intellectuelle. Les données de tiers restent soumises aux droits et conditions de leurs fournisseurs respectifs.</p>
        <p>Les fonctionnalités, calculs, seuils, fournisseurs et présentes mentions peuvent être modifiés, suspendus ou supprimés. La version affichée dans l’application est celle à consulter au moment de son utilisation.</p>
      </LegalSection>

      <LegalSection title="9. Confidentialité et données personnelles">
        <p>Les informations relatives aux wallets publics peuvent permettre d’observer des transactions et des soldes sur les blockchains concernées. N’ajoute que des adresses que tu es autorisé à suivre. Les données peuvent également transiter par des fournisseurs tiers nécessaires au fonctionnement du service.</p>
        <p>Cette section ne remplace pas une politique de confidentialité complète. Avant toute mise à disposition publique, l’éditeur doit préciser les données effectivement collectées, les finalités, les bases légales, les durées de conservation, les destinataires, les éventuels transferts hors Espace économique européen et les modalités d’exercice des droits prévus par le RGPD.</p>
      </LegalSection>

      <LegalSection title="10. Mentions légales de l’éditeur — à compléter avant publication">
        <p><strong>Éditeur du service :</strong> [Nom et prénom ou dénomination sociale à renseigner]</p>
        <p><strong>Adresse :</strong> [Adresse postale de l’éditeur à renseigner]</p>
        <p><strong>Contact :</strong> [Adresse e-mail de contact à renseigner]</p>
        <p><strong>Directeur de la publication :</strong> [À renseigner]</p>
        <p><strong>Hébergeur :</strong> [Nom légal, adresse et coordonnées de l’hébergeur à renseigner]</p>
        <p>Ces champs sont volontairement signalés comme incomplets : ils doivent être vérifiés et renseignés avec les informations exactes correspondant à l’éditeur et à l’hébergement réels. Ne publie pas ces mentions comme si elles étaient finalisées.</p>
      </LegalSection>

      <LegalSection title="11. Droit applicable et contact">
        <p>Le droit applicable, la juridiction compétente et les modalités de règlement des litiges doivent être déterminés selon l’identité de l’éditeur, le public visé et les règles impératives applicables. Les présentes mentions ne prétendent pas remplacer des conditions générales d’utilisation ni une politique de confidentialité distinctes.</p>
        <p>Pour toute question relative à ces mentions : [adresse de contact à renseigner].</p>
      </LegalSection>

      <div className="rounded-xl border border-slate-300 dark:border-slate-700 p-4 flex gap-3">
        <ShieldCheck className="w-5 h-5 shrink-0 text-emerald-600 dark:text-emerald-400" />
        <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">
          Version de travail — document informatif à faire relire par un professionnel du droit avant toute diffusion publique. La présence de cette page ne garantit pas à elle seule la conformité juridique de Meridian ni la qualification réglementaire de ses fonctionnalités.
        </p>
      </div>
    </div>
  );
}
