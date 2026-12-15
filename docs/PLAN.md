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

## 4 bis. Le poids : ce qui a été mesuré, et ce que ça élimine

Mesures sur le build réel (15 décembre 2026), avant toute modification :

| Essai | Chunk principal | gzip |
|---|---|---|
| Studio complet (73 composants) | 10 996 kB | 3 290 kB |
| **Runtime seul** (même registre) | 10 844 kB | — |
| **Registre réduit à 8 composants** | **8 952 kB** | 2 628 kB |

### Ce que ces chiffres éliminent

- **Séparer runtime et studio** : **~150 kB (1,4 %)**. Les deux modes chargent les
  mêmes composants ; seul le code d'édition diffère, et il est petit.
- **Découper l'éditeur** (`pages/editor`, `PropertyView`, palette) : **~420 kB (4 %)**.
- **Charger les composants à la demande** : **~2 044 kB (18,6 %)** en passant de 73
  à 8 composants. C'est le meilleur des trois — et il reste modeste.

### Ce que ça implique

Le plancher d'une page qui embarque la pile de rendu Lowcoder est **~9 Mo**
(antd ≈ 3,5 Mo, plus `lowcoder-design`, `lowcoder-core`, les éditeurs de code,
l'i18n). Aucune stratégie de chargement ne descend en dessous : pour un widget
léger, il faudrait un **moteur de rendu réduit** (un sous-ensemble de composants
réimplémenté sans antd), ce qui est un autre projet.

**Décision** : ne pas engager le chargement à la demande maintenant. Le gain
(3,29 → 2,63 Mo gzip) ne justifie ni les quelques jours de travail ni la
complexité d'un registre asynchrone, alors que le plancher reste à 9 Mo.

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
