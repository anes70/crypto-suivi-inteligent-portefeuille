# Meridian — passation de contexte pour Claude

Dernière mise à jour : 22 décembre 2026

## Rôle de ce document

Ce fichier sert de passerelle de contexte entre ChatGPT et Claude pour le projet Meridian.
Il résume l'état connu du projet et les changements déjà préparés dans GitHub.

**Règle de collaboration : Claude ne doit pas commencer de modifications, lancer de refactorisation ou prendre d'initiative sur le code tant que l'utilisateur ne lui a pas explicitement demandé de commencer.** Pour le moment, il doit seulement prendre connaissance du projet et rester disponible.

L'utilisateur reste le décideur. ChatGPT et Claude doivent suivre ses instructions et ne pas se donner mutuellement des autorisations que l'utilisateur n'a pas données.

## Projet

Meridian est un outil personnel de suivi et d'analyse de portefeuille crypto, conçu pour plusieurs réseaux, notamment Base, Solana et Robinhood Chain dans l'état décrit par le README. Arbitrum a aussi été envisagé dans la feuille de route.

L'objectif actuel n'est pas de lancer immédiatement un produit payant. L'utilisateur veut construire, tester et améliorer un outil complet, apprendre en le développant et préparer quelque chose qui pourrait être utile à l'avenir.

Fonctionnalités évoquées :
- Suivi de portefeuilles, soldes, tokens et transactions.
- Agrégation multi-chain.
- Données de marché et prix.
- Analyse technique : bougies, SMA/EMA, RSI, ATR, bandes de Bollinger, supports et résistances.
- Analyse des pools, liquidité, volume et métriques on-chain.
- Évaluation du risque et détection de signaux de danger.
- Moteur de recommandations BUY / SELL / HOLD / AVOID, avec scores, objectifs et stop-loss.
- Sentiment social et autres sources externes.

Les recommandations sont conçues comme des sorties algorithmiques basées sur des données et des règles, pas comme des opinions subjectives générées par un modèle. Leur exactitude doit être vérifiée : ne pas supposer qu'elles sont fiables simplement parce qu'elles existent.

## Dépôt principal

Dépôt GitHub : https://github.com/anes70/crypto-suivi-inteligent-portefeuille

Branche de travail préparée par ChatGPT :
`audit/fixes-runtime-and-indicators`

Branche principale :
`main`

Une pull request en brouillon rassemble les changements :
https://github.com/anes70/crypto-suivi-inteligent-portefeuille/pull/1

**Ne pas fusionner cette PR et ne pas modifier `main` sans autorisation explicite de l'utilisateur.**

## Changements déjà préparés par ChatGPT

Sur `audit/fixes-runtime-and-indicators`, les modifications suivantes ont été apportées :

1. `package.json` : script de démarrage utilisant `tsx server.ts`, avec `tsx` déplacé dans les dépendances de production.
2. `server.ts` : prise en compte de la variable d'environnement `PORT`.
3. `src/utils/indicators.ts` :
   - RSI d'une série totalement plate corrigé à 50.
   - Contrôles de périodes et de valeurs non finies.
   - Contrôles d'entrées pour SMA, EMA et Bollinger.
   - Initialisation de l'ATR modifiée pour inclure la première valeur de true range dans la moyenne initiale.
4. `src/services/portfolio/aggregator.ts` :
   - Une erreur de fournisseur pour un portefeuille ne doit plus faire échouer toute l'agrégation.
   - La casse des adresses Solana est préservée dans la signature du portefeuille.
5. `src/services/portfolio/dexscreener.ts` :
   - Une erreur réseau DexScreener renvoie un résultat vide plutôt que de faire planter le chargement.
6. `src/services/portfolio/dustFilter.ts` :
   - Les tokens sans prix ne sont plus masqués automatiquement comme poussière.
   - Le seuil de poussière est vérifié.
7. `server.ts` :
   - Validation des adresses token et pool selon le réseau.
   - Validation des paramètres de requêtes OHLCV et rejet explicite des identifiants de réseau inconnus (au lieu de les convertir silencieusement en Base).
- Tendance globale : exige au moins trois indicateurs exploitables avant de qualifier le marché de haussier ou baissier.
- Import du PMA : validation du réseau et des adresses wallet/token/pool ; une transaction trop éloignée de l'historique OHLCV ne reçoit plus un cours journalier obsolète.
- Classification du risque : une liquidité inconnue n'est plus assimilée à une liquidité mesurée de zéro ; les stablecoins sans liquidité mesurée ne sont plus automatiquement classés à faible risque.
- Sentiment social : les mots-clés sont reconnus comme termes complets afin d'éviter les faux positifs de sous-chaînes (par exemple « sec » dans « security » ou « ai » dans « paid »).
- Tests Node natifs ajoutés pour SMA, EMA, RSI, ATR, les périodes invalides et la classification de liquidité, les faux positifs du moteur de sentiment et l'isolation du PMA entre wallets ; commande `npm test` / `bun run test`.
- Workflow GitHub Actions `.github/workflows/ci.yml` ajouté pour installer avec Bun, exécuter le type-check, les tests et le build sur les PR et les pushes concernés.

La PR est encore en brouillon. Une exécution GitHub Actions sur le commit `8bc2c2b` a réussi : installation Bun, type-check, 18 tests et build Vite. Les changements ajoutés ensuite (notamment validation des chaînes et nettoyage de config Vite) attendent une nouvelle exécution CI avant d'être considérés comme entièrement validés.

## Prochain axe d'audit envisagé

L'audit est en cours avec l'autorisation de l'utilisateur. Prochain axe : examiner le moteur de risque et de recommandations :
- Comportement avec données manquantes, périmées ou contradictoires.
- Calcul des scores de risque et de confiance.
- Cohérence des signaux BUY / SELL / HOLD / AVOID.
- Calcul des prix cibles, take-profit et stop-loss.
- Traitement des tokens peu liquides ou manipulables.
- Éviter les scores trompeurs quand un fournisseur externe échoue.

Continuer l'audit sur la branche dédiée ; ne pas fusionner la PR, modifier `main`, supprimer de branche, changer des secrets ou déployer sans autorisation explicite.

## Protocole de collaboration ChatGPT / Claude

- L'utilisateur transmet les tâches et tranche les désaccords.
- Claude doit lire ce document et le code pertinent avant de proposer une modification.
- Avant toute modification, Claude doit expliquer brièvement le problème, les fichiers concernés et le changement proposé, puis attendre l'autorisation de l'utilisateur.
- Ne pas écraser les changements de l'autre assistant. Toujours vérifier la branche et le diff actuels.
- Travailler de préférence sur une branche dédiée, jamais directement sur `main`.
- Ne pas fusionner de PR, supprimer de branche, modifier des secrets ou changer des paramètres de déploiement sans autorisation explicite.
- Ne jamais afficher, copier dans Git ou demander des clés API, tokens, mots de passe ou secrets. Les secrets doivent rester dans l'environnement de configuration approprié.
- Distinguer clairement : problème confirmé, risque potentiel, hypothèse et amélioration facultative.
- Ne jamais prétendre qu'un test a réussi s'il n'a pas réellement été exécuté.
- Favoriser les corrections petites, testables et documentées plutôt qu'une réécriture générale.

## Comment reprendre

Quand l'utilisateur dit à Claude de commencer, lui demander la tâche précise ou attendre les instructions de l'utilisateur. En attendant, ne rien modifier.
