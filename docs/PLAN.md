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

| # | Palier | État au 15/12 | Critère de sortie |
|---|---|---|---|
| **F1** | Élaguer le fork | **fait** : icônes (−18,7 Mo), 3 paquets, registre ramené à 73 composants (bundle −15,5 %) | build vert, tailles mesurées |
| F2 | Runtime séparé | **abandonné** : le Studio *est* la page servie dans Grist (décision du 15/12) | — |
| F3 | Sortie des `gb*` (`QueryDataProvider`) | **non commencé** — n'est plus bloquant : les `gb*` vivent dans l'application | un `gb*` monté hors éditeur |
| F4 | Studio autonome | **fait** : construit et servi depuis ce dépôt | Studio construit et servi depuis ce dépôt |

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

**Le poids du Studio** : 11,0 Mo, dont l'essentiel vient de l'application
embarquée (antd, composants, éditeur). Mesurer la composition du bundle avant de
couper, comme pour le registre : un build avec `PropertyView` et la palette
retirés, comparé chiffre à chiffre.

Si le gain est faible, la cible « < 2 Mo » devra être révisée plutôt que forcée.
