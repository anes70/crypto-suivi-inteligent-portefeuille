# Meridian — Dashboard Crypto Multi-Chain & Analyse Quantitative

[![Built with CoinStats API](https://img.shields.io/badge/Built%20with-CoinStats%20API-FF9332?style=for-the-badge)](https://coinstats.app/api-docs/)

**Meridian** est un terminal de suivi de portefeuille Web3 **lecture seule** (aucune clé privée requise) et **sans données simulées**, conçu pour suivre vos adresses **Base (EVM)**, **Robinhood Chain (EVM)** et **Solana** avec une architecture modulaire prête pour Ethereum, Arbitrum et Sui.

---

## Sommaire

1. [Fonctionnalités principales](#1-fonctionnalités-principales)
2. [Clés API & secrets serveur](#2-clés-api--secrets-serveur)
3. [Déploiement Vercel](#3-déploiement-vercel)
4. [Limites & avertissement](#4-limites--avertissement)
5. [Architecture & Extensibilité (`services/`)](#5-architecture--extensibilité-services)
6. [Sécurité & Confidentialité](#6-sécurité--confidentialité)

---

## 1. Fonctionnalités principales

- **Portefeuille Multi-Chain (Lecture seule)** :
  - Suivi simultané de plusieurs adresses publiques **Base (`0x...`)**, **Robinhood Chain (`0x...`)** et **Solana**.
  - Filtrage automatique du dust (`< 0,01 $`) et des soldes nuls, historique local dans **IndexedDB**, préférences en **LocalStorage**.
  - Mode sombre par défaut avec bascule vers le mode clair.
- **PnL & Prix Moyen d'Achat (`src/services/pnl/`)** :
  - Saisie manuelle du PMA ou import automatique depuis l'historique on-chain (BaseScan / Alchemy Robinhood / Helius).
  - Calcul en temps réel du PnL ($), ROI (%), PnL journalier, hebdomadaire et mensuel.
- **Métriques On-Chain & Analyse Technique (`src/services/onchain/`, `src/utils/indicators.ts`)** :
  - Données temps réel **DexScreener** & **GeckoTerminal** (liquidité, volume 24h, FDV, pression acheteuse/vendeuse, âge de pool).
  - Graphiques chandeliers **TradingView `lightweight-charts`** + indicateurs mathématiques purs côté client : **RSI (14)**, **MACD (12, 26, 9)**, **EMA 20 / 50 / 200**, **SMA 20**, **Bandes de Bollinger**, **ATR (14)** et **Supports / Résistances**.
- **Pouls Communautaire & Actualités sans clé (`src/services/social/`)** :
  - Agrégation serveur 100 % gratuite et sans clé : **CryptoCompare Public News**, flux **RSS** (CoinDesk, CoinTelegraph, Decrypt), **Reddit Public JSON**, **CoinGecko Free API** et **DexScreener**.
- **Moteur d'Analyse IA Quantitative (`server/analyzeRoute.ts`)** :
  - Synthèse structurée en JSON strict via **Groq (`openai/gpt-oss-120b`)** : décision (`CONSERVER`, `RENFORCER`, `VENDRE`, `PRENDRE PROFITS`, `ATTENDRE`, `ÉVITER`), scores sur 100, niveaux cibles / TP / SL / zone d'achat / danger, et historique local des décisions.
  - Le serveur contrôle le format des niveaux spot et applique un recalibrage déterministe à partir de l'ATR(14), du timeframe, de la catégorie d'actif et du niveau de risque. Groq ne remplace pas ces garde-fous mathématiques. Les erreurs et limites du fournisseur sont traduites en messages contrôlés côté serveur.
  - Contrôle de fraîcheur par source : métriques on-chain (15 min), bougies techniques (2,5 fois l'intervalle choisi) et données sociales (6 h). Les sources périmées sont exclues de la couverture et plafonnent la confiance ; les horodatages absents restent explicitement inconnus.
  - Audit indépendant du verdict et copie immuable des indicateurs utilisés à la génération : la consultation d'une ancienne décision ne la recalcule jamais avec les données actuelles. Les anciens enregistrements sans copie d'audit sont identifiés comme tels.
  - Suivi post-décision par observations horodatées : Meridian récupère les clôtures OHLCV réellement terminées disponibles après l'analyse et permet aussi un relevé manuel du cours actuel. Chaque observation identifie sa provenance (OHLCV ou manuel) ; les échéances 1 h, 24 h et 7 j retiennent uniquement l'observation la plus proche dans une fenêtre de tolérance et affichent son écart à l'heure cible. Les observations manuelles peuvent aussi remplir une échéance même sans bougies chargées. Aucun prix n'est interpolé ou inventé ; ce suivi n'est ni un backtest ni un PnL de portefeuille.
  - Jalons de suivi à 1 h, 24 h et 7 jours : Meridian sélectionne la clôture OHLCV terminée la plus proche de chaque échéance, dans une fenêtre de tolérance définie. Les jalons déjà enregistrés sont conservés même si la fenêtre de bougies affichée change ; une donnée manquante reste explicitement indisponible, sans interpolation.
  - Sauvegarde JSON de l'historique des décisions IA par token : export, restauration avec validation stricte du réseau, de l'adresse et des échéances de suivi, fusion sans doublons et limite de 15 analyses. Lors d'un import répété, les champs de la décision locale sont prioritaires, les observations manuelles sont préservées face aux clôtures OHLCV de la même minute et le meilleur relevé de chaque échéance est conservé. Les lectures JSON corrompues, erreurs de lecture et échecs d'écriture sont signalés ; une mutation ou un export refuse de continuer plutôt que de remplacer silencieusement l'historique. Les fichiers restent sous le contrôle de l'utilisateur ; aucune synchronisation cloud n'est effectuée.
  - Actualisation des bougies toutes les 5 minutes tant que la page du token reste ouverte, avec pause dans les onglets en arrière-plan et reprise au retour. Le suivi reste dépendant du navigateur et du stockage local : il ne collecte pas lorsque l'application est fermée et ne synchronise pas les décisions vers un serveur. Cette actualisation met à jour les jalons d'une analyse déjà enregistrée sans relancer le modèle IA.
- **Comparaison multi-fournisseurs & historique des cours (`src/services/market/`)** :
  - Comparaisons manuelles CoinMarketCap, CoinStats et CoinGecko, avec rapprochement par identité de l'actif et contrat lorsque disponible.
  - Contrôle de cohérence qui écarte les données périmées, non horodatées ou ambiguës au lieu de leur attribuer une fiabilité artificielle.
  - Historique local des vérifications et graphique des écarts entre fournisseurs, uniquement lorsque les observations sont suffisamment rapprochées (5 minutes maximum).
  - Rétention limitée à 120 observations par actif dans le stockage local du navigateur ; aucune clé API n'est enregistrée dans cet historique et aucune synchronisation cloud n'est effectuée.
- **Alertes Intelligentes, Favoris, Notes & Exports (`src/services/alerts/`, `src/services/notes/`, `src/services/export/`)** :
  - Alertes locales avec notifications navigateur (`Notification` API) + bannière in-app : **Prix cible**, **Take Profit**, **Stop Loss**, **Seuil RSI (< 30 / > 70)**, **Variation brutale de volume** et **Chute de liquidité (alerte Rug Pull)**.
  - Favoris, tags personnalisés, notes privées locales par token, et export **CSV / JSON** de l'historique des décisions IA et du journal PMA / trades.

---

## 2. Clés API & secrets serveur

Les clés API ne doivent jamais être préfixées par `VITE_` ou `NEXT_PUBLIC_` : ces préfixes peuvent les exposer dans le bundle navigateur.

### Clés configurables depuis Meridian

Après connexion à l'espace protégé, le gestionnaire de clés de l'interface permet de renseigner les clés CoinStats, Groq, CoinMarketCap, CoinGecko, Alchemy Base, Alchemy Robinhood Chain, Helius et Basescan. Les clés saisies dans l'interface ne doivent pas être copiées dans le dépôt Git, dans le code source ou dans une conversation.

CoinStats est la source principale pour les soldes de portefeuille et les données de marché globales/quotes lorsqu'un actif est reconnu. Le serveur interroge CoinStats avec `X-API-KEY` et ne transmet jamais la clé au navigateur. Les métriques de pool et les bougies OHLCV restent des données on-chain complémentaires (DexScreener / GeckoTerminal). Alchemy et Helius servent d'indexeurs RPC ; CoinGecko et CoinMarketCap restent des sources communautaires ou de comparaison dans la version actuelle. L'enregistrement d'une clé ne constitue pas un test de validité : les refus d'authentification, quotas et limites propres à chaque fournisseur ne sont découverts qu'à l'utilisation. Les tests de routes vérifient également que les clés sauvegardées Alchemy Base, Alchemy Robinhood, Helius et Basescan sont transmises uniquement à leur fournisseur respectif, sans apparaître dans les réponses API.

Le serveur chiffre les clés avec AES-256-GCM avant de les placer dans des cookies `HttpOnly`, `Secure` et `SameSite=Strict`. Les valeurs déchiffrées ne sont utilisées que côté serveur et ne sont jamais renvoyées dans les réponses API. Ce mécanisme reste un stockage par navigateur : les clés ne sont pas synchronisées entre appareils et peuvent être perdues si les cookies sont effacés.

### Variables d'environnement

| Variable | Usage | Obligatoire |
| :--- | :--- | :--- |
| `MERIDIAN_ACCESS_PASSWORD` | Mot de passe de l'espace protégé, 16 caractères minimum | Oui pour activer la connexion |
| `COINSTATS_SESSION_SECRET` | Secret serveur d'au moins 32 caractères pour signer les sessions et chiffrer les clés | Oui pour activer la connexion et le gestionnaire |
| `COINSTATS_API_KEY` | Clé CoinStats dédiée, utilisée côté serveur si aucune clé n'est configurée dans l'interface | Facultatif |
| `GROQ_API_KEY` | Clé serveur Groq, utilisée comme solution de secours si aucune clé utilisateur n'est disponible | Facultatif |
| `ALCHEMY_API_KEY` | Clé serveur Alchemy pour Base | Facultatif |
| `ROBINHOOD_ALCHEMY_API_KEY` | Clé serveur Alchemy pour Robinhood Chain | Facultatif |
| `HELIUS_API_KEY` | Clé serveur Helius pour Solana | Facultatif |
| `BASESCAN_API_KEY` | Clé serveur Basescan/Etherscan API V2 pour l'historique des tokens Base | Facultatif |
| `APP_URL` | URL publique de l'application, selon l'environnement d'hébergement | Facultatif |

Les clés CoinStats, CoinMarketCap et CoinGecko peuvent être ajoutées depuis le gestionnaire de Meridian. `COINSTATS_API_KEY` est une alternative serveur facultative (utile pour une clé dédiée) ; la clé enregistrée dans le navigateur reste prioritaire. Basescan peut également être configuré dans le gestionnaire ou via `BASESCAN_API_KEY`. Les services RPC publics restent disponibles en fallback lorsque les clés Alchemy ou Helius ne sont pas configurées ; l'historique Base utilise Blockscout si Basescan n'est pas disponible.

### Configuration locale

1. Copier `.env.example` vers `.env`.
2. Définir un `MERIDIAN_ACCESS_PASSWORD` privé d'au moins 16 caractères.
3. Générer un `COINSTATS_SESSION_SECRET` aléatoire d'au moins 32 caractères.
4. Ajouter, si souhaité, les clés serveur facultatives listées ci-dessus.
5. Ne jamais committer le fichier `.env`.

Lancer ensuite :

```bash
npm install
npm run dev
```

L'application locale est servie par Express et Vite sur le port 3000. Pour vérifier le projet :

```bash
npm run lint
npm test
npm run build
```

---

## 3. Déploiement Vercel

Le frontend est compilé par Vite dans `dist/`. Les requêtes `/api/*` sont dirigées vers le catch-all `api/[...path].ts`, qui réutilise l'application Express définie dans `server.ts`.

1. Importer le dépôt Git dans Vercel.
2. Configurer la commande de build `npm run build` et le dossier de sortie `dist`.
3. Dans **Project Settings → Environment Variables**, ajouter les secrets nécessaires, notamment `MERIDIAN_ACCESS_PASSWORD` et `COINSTATS_SESSION_SECRET`. Ajouter les clés RPC/IA serveur facultatives uniquement si elles sont utilisées.
4. Appliquer les variables à l'environnement Preview ou Production souhaité, puis lancer un déploiement depuis Vercel.

Utiliser des secrets distincts pour Preview et Production. Ne pas mettre de clé secrète dans une variable `VITE_*` ou `NEXT_PUBLIC_*`.

### Limites actuelles du stockage

L'historique des décisions IA, les comparaisons de cours et les préférences sont conservés dans le navigateur. Les clés API configurées dans le gestionnaire sont également stockées dans des cookies chiffrés propres au navigateur. Il n'existe pas encore de base de données partagée, de synchronisation multi-appareils, ni de collecteur de décisions en arrière-plan lorsque l'application est fermée.

## 4. Limites & avertissement

Meridian fournit des informations, des estimations et des outils de suivi à titre éducatif. **Ce logiciel ne constitue pas un conseil financier, une recommandation personnalisée ni une incitation à acheter ou vendre un actif.** Les niveaux et scores sont indicatifs, peuvent être inexacts et ne sont pas validés comme stratégie rentable. Aucun ordre n'est exécuté automatiquement. Les utilisateurs doivent vérifier les données, les contrats, les liquidités et les risques avant toute décision.

Les données dépendent des quotas, disponibilités et politiques des fournisseurs. CoinStats peut ne pas référencer tous les contrats ; dans ce cas, les sources on-chain complémentaires restent distinctes et ne doivent pas être présentées comme des données CoinStats. Les données sociales publiques peuvent être limitées par des protections anti-robot ou des rate-limits.

## 5. Architecture & Extensibilité (`services/`)

### Structure clé du projet
```text
├── server.ts                        # Serveur Express (API proxy RPC, prix, news, social, IA)
├── server/
│   └── analyzeRoute.ts              # Moteur quantitatif IA (Groq JSON strict)
└── src/
    ├── app/                         # Pages (DashboardPage, TokenDetailPage, AlertsPage, WalletsPage, ChainsPage, SettingsPage)
    ├── components/                  # Composants UI (TokenPriceChart, TokenPnlPanel, CommunityPulsePanel, AiQuantPanel, TokenAlertsAndNotesPanel…)
    ├── services/
    │   ├── alerts/                  # Stockage LocalStorage & évaluateur Prix / RSI / Volume / Rug Pull
    │   ├── chains/                  # Adaptateurs blockchains modulaires (baseAdapter.ts, robinhoodAdapter.ts, solanaAdapter.ts, registry.ts)
    │   ├── export/                  # Export CSV (BOM UTF-8) & JSON (décisions IA + trades/PMA)
    │   ├── notes/                   # Favoris, tags personnalisés & notes privées (LocalStorage)
    │   ├── onchain/                 # DexScreener & GeckoTerminal (métriques pool + bougies OHLCV)
    │   ├── pnl/                     # Import coût d'acquisition & moteur de calcul PnL/ROI
    │   ├── portfolio/               # Agrégateur multi-chain + filtrage dust
    │   └── social/                  # Client du Pouls Communautaire & actualités
    ├── types/                       # Contrats TypeScript stricts
    └── utils/                       # Indicateurs techniques purs (indicators.ts), stockage IndexedDB/LS, validateurs
```

### Ajouter une nouvelle blockchain (ex. Ethereum, Arbitrum, Sui)
1. **Déclarer la chaîne** dans `src/types/chain.ts` en ajoutant son identifiant dans `ActiveChainId` (actuellement `'base' | 'solana' | 'robinhood'`).
2. **Créer un adaptateur** dans `src/services/chains/<chain>Adapter.ts` implémentant l'interface `ChainAdapter` (`meta`, `validateAddress`, `fetchBalances`).
3. **Ajouter la route proxy serveur** correspondante dans `server.ts` (ex. `GET /api/chains/arbitrum/balances`) pour protéger toute éventuelle clé RPC.
4. **Enregistrer l'adaptateur** dans `ACTIVE_ADAPTERS` et `ALL_CHAINS` dans `src/services/chains/registry.ts` (les métadonnées pour `ethereum`, `arbitrum` et `sui` y sont déjà pré-configurées dans `PLANNED_CHAINS`).

### Ajouter une nouvelle API ou source de données dans `src/services/`
1. **Proxy serveur si CORS ou clé API** : ajoutez un endpoint `/api/<domaine>` dans `server.ts` avec mise en cache en mémoire (`Map` avec TTL) afin de respecter les rate-limits des tiers gratuits.
2. **Service client typé** : créez un module dans `src/services/<domaine>/<nom>Service.ts` appelant `/api/<domaine>` (ou l'API publique CORS-friendly telle que DexScreener/GeckoTerminal) et retournant un type strict défini dans `src/types/`.
3. **Intégration UI** : consommez le service depuis `TokenDetailPage.tsx` ou `DashboardPage.tsx` en gérant explicitement l'état de chargement, l'erreur réseau et l'absence de données sans jamais recourir à des mocks.

---

## 6. Sécurité & Confidentialité

- **Lecture seule stricte** : Meridian n'accepte et ne stocke jamais de clé privée ni de phrase mnémonique. Seules des adresses publiques (`0x...` ou Base58 Solana) sont validées.
- **Clés API isolées côté serveur** : `GROQ_API_KEY`, `ALCHEMY_API_KEY`, `ROBINHOOD_ALCHEMY_API_KEY` et `HELIUS_API_KEY` restent dans l'environnement Node.js ; `/api/config/status` ne renvoie au client que des drapeaux booléens (`true`/`false`).
- **Données personnelles locales** : vos adresses suivies, prix moyens d'achat, alertes, tags, notes privées et historique IA sont stockés exclusivement dans le **LocalStorage** et l'**IndexedDB** de votre navigateur.
