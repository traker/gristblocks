# Ce dépôt est un fork du client Lowcoder

`client/` est une copie **autonome** du client Lowcoder 3.0.0 (dépôt
`lowcoder-org/lowcoder`), avec :

- les dépendances de développement supprimées (`node_modules`, cache Yarn) ;
- les artefacts de build retirés (`build/`, `dist-*`, rapports HTML générés) ;
- `packages/grist-bridge` ajouté : notre pont Grist, en **workspace** (plus de
  dépendance croisée vers un autre dépôt).

## Pourquoi un fork plutôt que des paquets

Décision du 13 décembre 2026 : **GristBlocks ne doit plus dépendre de Lowcoder
pour fonctionner**. Embarquer le client entier coûte une copie, mais supprime
toute dépendance de fonctionnement *et* de maintenance — au prix d'un fork à
maintenir.

## Ce qui change par rapport à l'amont

| Élément | État |
|---|---|
| Licence | AGPL-3.0 (Lowcoder), mention conservée dans `LICENSE` et `NOTICE` |
| `packages/grist-bridge` | ajouté ici ; `packages/lowcoder` le consomme en `workspace:*` |
| `packages/lowcoder/src/gristblocks-studio/` | notre code (Studio, pages, runtime) |
| Reste | identique à l'amont 3.0.0, sauf retrait des artefacts de build |

## Ce qui a été retiré (et pourquoi)

| Retrait | Volume | Raison |
|---|---|---|
| **3 388 icônes non référencées** | 18,7 Mo (dont 122 fichiers `v2` à eux seuls 14,9 Mo) | aucune n'est exportée par `icons/index.tsx` ni importée par un chemin ; les 713 restantes couvrent les 470 exports du baril |
| `packages/lowcoder-plugin-demo` | 68 Ko | démo, rien ne l'importe |
| `packages/lowcoder-cli-template-typescript` | 140 Ko | gabarit de CLI, inutilisé ici |
| `packages/lowcoder-sdk-webpack-bundle` | 5,0 Mo | bundle précompilé du SDK, inutilisé |
| `analyse.html`, `stats.html` | 12,4 Mo | rapports de build générés, pas de la source |

⚠️ `packages/lowcoder-cli` (84 Ko) est **conservé** : les scripts de build de
`lowcoder-comps` l'appellent (`lowcoder-cli build`). Le retirer cassait
`yarn install` sans rien gagner.

Effet mesuré : dépôt source **87 → 74 Mo**, bundle du Studio **13 117 → 13 039 kB**
(−78 kB : quelques icônes étaient bel et bien embarquées).

## Le registre suit la liste blanche (coupe franche)

`comps/index.tsx` n'enregistre plus que les **73** types que la garde autorise :
43 composants ont été retirés (graphiques ECharts, cartes OpenLayers, éditeurs
BPMN/JSON/texte riche, chat, réunions, iframe, `custom`, `module`…).

| Mesure | Avant | Après |
|---|---|---|
| Composants enregistrés | 116 | **73** |
| Bundle du Studio | 13 039 kB | **11 012 kB** (−15,5 %) |
| Bundle gzip | 3 882 kB | **3 290 kB** |

**La cohérence est testée**, pas espérée : `registryPolicy.test.ts` échoue si un
type autorisé n'est pas enregistré (un DSL valide que rien n'affiche) ou si un
composant enregistré n'est pas autorisé (du poids pour rien).

### Les 43 composants retirés (pour les remettre un jour)

`chart`, `basicChart`, `candleStickChart`, `graphChart`, `sankeyChart`,
`sunburstChart`, `themeriverChart`, `treeChart`, `openLayersGeoMap`,
`chartsGeoMap`, `modal`, `drawer`, `toast`, `floatingButton`, `sharingcomponent`,
`videocomponent`, `meeting`, `avatar`, `avatarGroup`, `comment`, `mention`,
`chatController`, `chatBox`, `jsonSchemaForm`, `jsonEditor`, `richTextEditor`,
`controlButton`, `kanban`, `hillchart`, `bpmnEditor`, `file`, `audio`, `video`,
`jsonLottie`, `icon`, `imageEditor`, `scanner`, `tour`, `turnstileCaptcha`,
`chat`, `iframe`, `custom`, `module`

Chacun se remet en deux gestes : son entrée dans `uiCompMap` (le code du
composant est toujours dans `comps/comps/`, rien n'a été supprimé) et son type
dans la liste `ALLOWED_*` correspondante. Le test `registryPolicy` valide les
deux d'un coup.

⚠️ `custom` et `module` sont hors liste blanche par **décision de sécurité** :
ils exécutent du code ou chargent un module distant. Les remettre demande de
rouvrir ce choix, pas seulement d'ajouter deux lignes.

### Ajouter un composant

1. l'ajouter à la bonne liste `ALLOWED_*` dans `grist-bridge/src/dslGuard.ts` ;
2. l'ajouter à `uiCompMap` dans `comps/index.tsx`.

Le test échoue tant que les deux ne sont pas faits — c'est la garantie qu'une
extension du panel ne peut pas passer inaperçue.

## Le widget (page statique servie à Grist)

| Page | Rôle | Build |
|---|---|---|
| `gristblocks-studio.html` | **Studio** : édition, onglet Écriture, persistance | `vite.gristblocks-studio.mts` → `dist-gristblocks-studio` |
| `gristblocks-widget.html` | **Widget** : lecture seule de l'interface du document | `vite.gristblocks-widget.mts` → `dist-gristblocks-widget` |

Le widget fait une chose : `initGristHost()` → `loadInterfaces(docApi)` →
`pickStartupInterface()` → `parseDslForStore()` (garde) → rendu. **Aucun backend** :
le bundle est statique, les données et le DSL viennent du document Grist.

Hors Grist, la page affiche « Cette page doit être ouverte dans Grist » — elle ne
reste pas blanche, ce qui rend le bundle vérifiable en local.

⚠️ **Ce que le widget ne fait pas encore** : l'écriture métier. Elle passera par
l'action `triggerHostEvent` (déjà testée dans le Studio) ; le brancher ici est la
prochaine étape.

## Mettre à jour depuis l'amont

```bash
# comparer avant de fusionner : nos fichiers sont dans src/gristblocks-studio/
git remote add upstream https://github.com/lowcoder-org/lowcoder.git
git fetch upstream
git diff upstream/main -- client/packages/lowcoder/src/comps | head
```

⚠️ Toute divergence voulue doit être **notée ici** : sans ça, la prochaine mise à
jour de l'amont est un cauchemar.

## Vérifications après un fork ou une mise à jour

```bash
cd client && yarn install
yarn workspace @gristblocks/grist-bridge test      # 18 suites, 472 tests
cd packages/lowcoder && ../../node_modules/.bin/jest --config jest.config.js \
  --runInBand src/gristblocks-studio              # 54 suites, non vérifié après MAJ upstream
../../node_modules/.bin/tsc --noEmit -p tsconfig.json   # baseline : 15 erreurs connues
../../node_modules/.bin/vite build --config vite.gristblocks-studio.mts
```
