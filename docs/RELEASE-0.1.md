# GristBlocks 0.1 — état livré

**15 décembre 2026.** Version « à peu près fonctionnelle » : le Studio s'ouvre
depuis Grist, édite des interfaces, les enregistre dans le document, et les
écritures métier fonctionnent sur un document réel.

## Ce qui fonctionne, et où c'est vérifié

| Capacité | Vérification |
|---|---|
| **Page statique**, aucun backend Lowcoder | audit réseau : 5 requêtes, dont 4 fichiers locaux + le SDK Grist ; **0 appel** `/api/`, 0 websocket |
| **Ouverture depuis Grist** | « Ouvrir la configuration » dans le panneau de droite ; Studio masqué par défaut |
| **Lecture du document** | interfaces lues dans `Gristblocks_Interfaces`, DSL validé par la garde avant tout montage |
| **Édition** | canvas, palette, inspecteur natif, déplacement/redimensionnement, ajout de composants |
| **Écriture métier** | règle déclarée dans l'onglet « Écriture », `triggerHostEvent`, confirmation, `applyUserActions` — **validé sur un document Grist réel** |
| **Persistance** | enregistrement de l'interface + de ses règles (`Actions`), export/import v2 et v1 |
| **Garde du DSL** | types, actions, événements, requêtes bornés ; un DSL hors politique est refusé **avant** montage |

## Mesures

| Élément | Valeur |
|---|---|
| Tests — Studio | **55 suites, 1 261 tests** |
| Tests — `grist-bridge` | **18 suites, 472 tests** |
| Bundle du Studio | **11,0 Mo** (3,3 Mo gzip) |
| Erreurs `tsc` | **15**, toutes antérieures à la scission et documentées |
| Dépôt | 2 683 fichiers versionnés, 18,2 Mo packés |

## Limites connues — à ne pas découvrir en production

1. **Poids** : 11 Mo, parce que l'application entière est embarquée. Fonctionnel,
   pas encore déployable sur un lien lent.
2. **Suppression de ligne** : hors périmètre (v1 de l'écriture : `update` et
   `create` seulement).
3. **Source de ligne** : la sélection Grist uniquement ; `row` + Query est refusé
   à l'exécution avec un message dédié.
4. **Quatre suites de tests** de la garde vivent encore dans le dépôt hôte
   (elles exercent de vrais composants Lowcoder) : elles ne suivent pas le paquet.
5. **15 erreurs `tsc`** : préexistantes, aucune nouvelle. Elles sont listées et
   suivies, jamais ajoutées.
6. **Fork à maintenir** : `FORK.md` documente les écarts avec l'amont et la
   procédure de mise à jour.

## Construire et servir

```bash
cd client && yarn install

# paquet du pont (source de vérité des règles Grist)
yarn workspace @gristblocks/grist-bridge test

# Studio
cd packages/lowcoder
../../node_modules/.bin/vite build --config vite.gristblocks-studio.mts
# → dist-gristblocks-studio/  (à servir tel quel, statiquement)

# vérifications
../../node_modules/.bin/jest --config jest.config.js --runInBand src/gristblocks-studio
../../node_modules/.bin/tsc --noEmit -p tsconfig.json
```

Dans Grist : créer un widget « Custom », lui donner l'URL de
`gristblocks-studio.html`, puis « Ouvrir la configuration ».

## Ce qui n'est pas dans cette version

- l'autonomie complète vis-à-vis du code Lowcoder (le fork l'embarque, c'est
  déjà autonome au sens « aucun backend ») ;
- un paquet publiable sur npm — **décision : non** ;
- un mode « lecteur » séparé — le Studio masqué suffit pour l'instant.
