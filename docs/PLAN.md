# Plan de la suite

**Rédigé le 13 décembre 2026**, après la publication du pont Grist (`packages/grist-bridge`).
Les chiffres marqués **[M]** sont mesurés ; les estimations en jours sont des ordres de grandeur.

## Où en est le projet [M]

| Élément | État |
|---|---|
| `packages/grist-bridge` | 27 modules, **472 tests**, `tsc` 0, publié sur `feat/p3-grist-bridge` |
| Dépôt Lowcoder | consomme le paquet par **dépendance `file:`** ; les 27 copies sont supprimées |
| Doublons | **zéro** : une seule implémentation |
| Suites côté hôte | 54 suites / **1 257 tests**, `tsc` à la baseline (12 erreurs) |
| Bundle du Studio | **13,1 Mo** (dont ~1,1 Mo d'`eslint4b`, 1,4 Mo de `flowchart-elk` en chunks séparés) |

## Phase 1 — Consolider la scission (≈ 1–1,5 j)

| Tâche | Livrable | Critère de sortie |
|---|---|---|
| 1.1 Revue et fusion de la PR #1 | `main` contient le paquet | CI verte sur `main` |
| 1.2 Rendre la dépendance reproductible | tag `grist-bridge-v0.1.0` + publication (npm ou release GitHub) | un clone neuf s'installe sans checkout voisin |
| 1.3 Corriger la documentation | `PRODUCT_VISION.md` / `DEVELOPMENT_STATUS.md` disent que le code n'est pas publié | plus aucune affirmation périmée |

⚠️ **Décision requise (1.2)** : npm public, ou release GitHub avec tarball ? Sans l'un des
deux, la dépendance `file:../../../../gristblocks` suppose deux dépôts côte à côte — donc
un environnement de développement précis, pas une installation reproductible.

## Phase 2 — Sortir les composants (≈ 2–3 j) — *bloque la phase 3*

Aujourd'hui un composant `gb*` lit les données de Query par
`useContext(EditorContext).queryCompInfoList()` : impossible de le monter hors de l'éditeur.

| Tâche | Contenu |
|---|---|
| 2.1 | Définir le contrat `QueryDataProvider` : `(queryName) => snapshot` + abonnement |
| 2.2 | Implémenter l'adaptateur de l'éditeur sur ce contrat |
| 2.3 | Faire consommer le provider par `gb*` et `inputBinding` |
| 2.4 | Test : un `gb*` monté **hors éditeur**, alimenté par un faux provider |

**Critère de sortie** : plus aucun `useContext(EditorContext)` hors du futur `packages/studio`.
C'est ce qui débloque la fois 3 *et* la phase 4.

## Phase 3 — Le runtime (≈ 3–5 j) — **cible à mesurer avant d'être promise**

⚠️ **Le « < 2 Mo » de l'état des lieux est une hypothèse, pas un résultat.**

| Fait mesuré | Conséquence |
|---|---|
| Le registre Lowcoder contient **111** composants (`uiCompMap`) | le runtime en embarquera une partie |
| La garde autorise **73** types (4 + 30 présentation + 21 formulaire + 12 conteneurs + 6 natifs) | un registre « autorisé » ne réduit que de 34 % |
| Chunks lourds déjà séparés : `eslint4b` 1,1 Mo, `flowchart-elk` 1,4 Mo | le poids restant est surtout antd + les composants |

| Tâche | Contenu |
|---|---|
| **3.0** | **Spike de mesure (½ j)** : entrée minimale, registre réduit à ~25 composants métier, build, **taille réelle**. Aucun engagement avant ce chiffre |
| 3.1 | Registre de runtime paramétrable : `registerRuntimeComps([...])` (point d'inversion 1) |
| 3.2 | `apps/runtime` : rendu du DSL en lecture seule + sélection, sans éditeur, sans redux/i18n |
| 3.3 | Fixer la cible d'après 3.0. **Le levier est la liste blanche**, pas le bundler |

**Critère de sortie** : un widget affiche une interface et une sélection, avec une taille
mesurée et **acceptée explicitement** — pas une promesse.

## Phase 4 — Le Studio (postérieur)

| Tâche | Contenu |
|---|---|
| 4.1 | `packages/studio` : `WritePanel`, `interfaceBar`, `runtimeBar`, `ConfirmDialog` + 2 hooks |
| 4.2 | **Décision** : dépendre d'un fork pinné du sous-ensemble éditeur Lowcoder, ou réimplémenter `PropertyView`/`BottomSidebar` |

## Dette suivie

| # | Dette | Politique |
|---|---|---|
| D1 | 12 erreurs `tsc` dans l'hôte (dont 4 dans `dslStore.ts`) | réduire, jamais ajouter ; elles sont documentées |
| D2 | Import par baril → tous les modules chargés | sous-chemins **si** le spike 3.0 le justifie |
| D3 | 4 suites de garde restent dans l'hôte | assumé : elles testent l'intégration sur de vrais composants |
| D4 | Dépendance `file:` | supprimée par 1.2 |

## Décisions à prendre

1. **Publication du paquet** (npm public / release GitHub) — conditionne 1.2.
2. **Liste blanche du runtime** : quels composants un widget métier doit-il offrir ?
   C'est *la* variable qui fixe la taille ; elle engage le produit, pas la technique.
3. **Studio** : fork pinné ou réimplémentation des panneaux d'édition.

## Ordre recommandé

`1.1` (fusion) → **`3.0` (spike, ½ j)** → décisions → `2.x` → `3.1`–`3.3` → `4.x`

Le spike passe **avant** la phase 2 : il coûte une demi-journée et il évite d'investir
trois jours dans une sortie de composants dont le débouché (le runtime) ne tiendrait pas
sa cible. Si la mesure dit 5 Mo, on révise la cible ou la liste blanche **avant** d'écrire
le runtime.
