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
