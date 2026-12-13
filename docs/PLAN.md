# Plan — dépôt autonome par fork du client

**Révisé le 13 décembre 2026.** Décisions :

- **pas de publication npm** ;
- **GristBlocks ne doit plus dépendre de Lowcoder pour fonctionner** ;
- la base est un **fork du client Lowcoder** (`client/`), pas une extraction
  fichier par fichier.

## 1. Pourquoi le fork, et pas l'extraction [M]

L'extraction a été mesurée avant d'être écartée :

| Voie | Volume | Coût |
|---|---|---|
| Extraction fichier par fichier | 543 fichiers / 124 965 lignes à la fermeture brute ; **313 / 58 695** après retrait des zones applicatives, au prix de **115 arêtes** à recâbler | semaines, et un fork déguisé |
| **Fork du client** | **6 162 fichiers** importés d'un coup, **18 Mo** packés | une copie, puis on retire |

Le fork gagne : le client compile tel quel, aucune arête à recâbler, et
l'autonomie est **immédiate**. Le prix est le maintien d'un fork — assumé.

## 2. Ce que le fork contient aujourd'hui [M]

```
client/                         fork du client Lowcoder 3.0.0 (source seul)
  packages/lowcoder/            l'application + notre Studio (src/gristblocks-studio)
  packages/grist-bridge/        notre pont Grist, en WORKSPACE (plus de dépendance externe)
  packages/lowcoder-{core,design,comps,sdk,…}
  config/, scripts/, yarn.lock, .yarnrc.yml
```

Écarts assumés avec l'amont, documentés dans `FORK.md` :

| Écart | Raison |
|---|---|
| `packages/grist-bridge` ajouté | notre code, consommé en `workspace:*` |
| cache Yarn **non** versionné | 292 Mo de zips contre 12 s d'installation avec réseau |
| `dist-gristblocks*` ignorés ici | ne l'étaient que par le `.gitignore` du dépôt parent |
| `@types/lodash` aligné sur une seule version | deux copies = deux identités de type = `hookComp.tsx` cassé |

## 3. Vérifié dans le fork [M]

| Contrôle | Résultat |
|---|---|
| `packages/grist-bridge` | **18 suites, 472 tests** |
| Studio (`src/gristblocks-studio`) | **54 suites, 1 257 tests** |
| `tsc --noEmit` | **15** erreurs, baseline inchangée |
| Build du Studio | OK (1 min) |

## 4. Paliers

| # | Palier | Critère de sortie |
|---|---|---|
| **F1** | **Élaguer le fork** : retirer ce qui n'est pas nécessaire au Studio et au runtime (SDK, CLI, démos, jeux d'icônes non utilisés) | build vert après chaque retrait, taille du fork et du bundle **mesurées** |
| F2 | **Runtime** : `apps/runtime` dans le fork, rendu du DSL en lecture seule, sans éditeur | widget fonctionnel, taille mesurée et acceptée |
| F3 | **Sortie des `gb*`** : `QueryDataProvider` (point d'inversion 4) | un `gb*` monté hors éditeur |
| F4 | **Studio** : page autonome du fork (déjà le cas), puis découpage éventuel | Studio construit et servi depuis ce dépôt |

F1 est le premier chantier : chaque retrait se **mesure** (`du`, taille du
bundle) et se **vérifie** (tests + build). Aucun retrait « au jugé ».

## 5. Dette suivie

| # | Dette | Politique |
|---|---|---|
| D1 | 15 erreurs `tsc` (dont 4 dans `dslStore.ts`) | réduire, jamais ajouter |
| D2 | Import par baril du paquet | sous-chemins si le bundle runtime le justifie |
| D3 | 4 suites de garde dans l'hôte | assumé : intégration sur de vrais composants |
| D4 | Fork à maintenir | `FORK.md` liste les écarts ; mise à jour upstream à cadrer quand elle aura lieu |
| D5 | `apps/runtime-poc` (PoC du 8 nov.) | supprimé du disque, conservé sur `p1/runtime-poc` |

## 6. Prochaine action

**F1 — élaguer.** Première cible mesurable : le jeu d'icônes
(`packages/lowcoder-design/src/icons`, **35 Mo, 4 101 fichiers**). Savoir quels
jeux sont réellement importés (`remix` 12 Mo, `v2` 17 Mo, `flags` 5,7 Mo) donne
un gain immédiat sans toucher au comportement — et c'est un retrait vérifiable
par le build.

Puis les paquets manifestement inutiles au produit : `lowcoder-cli`,
`lowcoder-cli-template-typescript`, `lowcoder-plugin-demo`,
`lowcoder-sdk-webpack-bundle`.

⚠️ Chaque retrait : `yarn install` → tests → build. Pas de lot de 10 retraits.
