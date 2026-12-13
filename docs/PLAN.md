# Plan — autonomie par embarquement

**Révisé le 13 décembre 2026.** Décisions prises ce jour :

- **pas de publication npm** ;
- **GristBlocks ne doit plus avoir besoin de Lowcoder pour fonctionner** : on
  embarque ce dont on a besoin.

Les chiffres **[M]** sont mesurés sur le dépôt Lowcoder local, pas estimés.

## 1. Ce que « embarquer » veut dire, en volume [M]

Sous-ensemble nécessaire pour rendre le DSL : `rootComp` + 16 composants métier
(`input`, `button`, `tableLite`, `text`, `toggleButton`, `dropdown`, `date`,
`switch`, `numberInput`, `container`, `card`, `form`, `grid`, `divider`, `image`, `link`).

| Étape de la mesure | Fichiers | Lignes |
|---|---|---|
| Fermeture transitive brute | **543** | 124 965 |
| Après retrait des zones « application » (`pages/`, `api/`, `redux/`, `i18n/`, `editorState`) | **313** | 58 695 |
| Notre propre code, à côté (le pont) | 33 | 12 794 |

⚠️ La fermeture brute embarque **toute l'application** (routes, client axios, redux,
7 fichiers de locales). Elle est tirée par une dizaine d'arêtes précises :

| Arête | Effet |
|---|---|
| `comps/comps/rootComp.tsx` → `pages/editor/editorSkeletonView.tsx` | tire l'éditeur, puis l'app entière |
| `comps/comps/appSettingsComp.tsx` → `redux/*`, `pages/setting/theme/*` | tire redux |
| `comps/queries/queryComp.tsx` → `api/queryApi.ts` | tire axios + le client API |
| `util/hooks.ts` → `redux/*`, `api/*` | tire redux et l'API depuis un utilitaire |
| `util/commonUtils.ts` → `i18n/dayjsLocale` | tire les locales |

**115 arêtes** sont à recâbler pour obtenir les 313 fichiers ci-dessus — et c'est
un plancher : il reste `styleControl` (3 311 lignes de constantes de style),
`optionsControl`, `eventHandlerControl`, et `ecmascript.json` (complétion de code,
utilisée par l'éditeur seulement).

## 2. Deux façons d'embarquer — la décision suivante

| | **A. Embarquer la source** | **B. Embarquer un artefact** |
|---|---|---|
| Principe | copier les 313 fichiers dans `vendor/`, recâbler les 115 arêtes, compiler ici | builder un `runtime.js` autonome depuis Lowcoder, le committer |
| Autonomie | **totale** : plus besoin de Lowcoder, ni pour fonctionner, ni pour maintenir | de **fonctionnement** seulement : chaque évolution des composants exige un rebuild depuis Lowcoder |
| Coût | élevé (semaines) : faire compiler 59 k lignes hors de leur dépôt | faible (jours) |
| Risque | divergence silencieuse avec l'amont ; maintenance du moteur | dépendance de maintenance masquée ; un rebuild oublié fige d'anciens composants |
| AGPL | source disponible ici | **obligation de publier la source correspondante** du fork |

**Recommandation : A**, mais par paliers **mesurés** — chaque palier doit réduire
le volume ou la taille du bundle, sinon on arrête.

Le levier sous-estimé : les composants importent leurs **vues de propriétés**
(`styleControl`, `optionsControl`, `eventHandlerControl`) qui ne servent qu'à
l'éditeur. Un mode « runtime » qui les remplace par des stubs (alias de build)
peut retirer une grande partie des 59 k lignes — à mesurer avant tout copier.

## 3. Paliers

| # | Palier | Livrable | Critère de sortie | Ordre de grandeur |
|---|---|---|---|---|
| **V0** | **Mesure du mode runtime** | build d'une entrée runtime avec stubs des vues de propriétés | taille du bundle **mesurée**, avant toute copie | ½–1 j |
| V1 | Embarquement du noyau | `vendor/lowcoder/` avec `comps` + `util` compilant ici, arêtes recâblées | `tsc` et build verts **sans** le dépôt Lowcoder | 1–2 sem. |
| V2 | Entrée runtime | `apps/runtime` : rendu du DSL, sélection, sans éditeur | widget fonctionnel, taille acceptée | 3–5 j |
| V3 | Sortie des composants `gb*` | `QueryDataProvider` (point d'inversion 4) | un `gb*` monté sans éditeur | 2–3 j |
| V4 | Studio autonome | `PropertyView`, `BottomSidebar`, redux/i18n remplacés | le Studio tourne sans Lowcoder | à cadrer — c'est le gros morceau |

⚠️ **Deux niveaux d'autonomie à ne pas confondre :**

- le **runtime** (ce qui tourne dans Grist) : autonome après V2 ;
- le **Studio** (l'auteur) : autonome après V4, et c'est là que se trouve
  l'essentiel du travail — le Studio est aujourd'hui une page de l'application
  Lowcoder, avec son store, ses panneaux et son i18n.

Le runtime est le chemin critique (c'est le produit livré) ; le Studio peut rester
dans Lowcoder tant qu'il y fonctionne.

## 4. Règles de conduite du chantier

1. **Aucun fichier embarqué n'est modifié sans être noté** : un `VENDOR.md` liste
   les écarts assumés avec l'amont. Sans ça, la prochaine mise à jour est un
   cauchemar.
2. **Licence** : AGPL-3.0, avec la mention Lowcoder. Si l'artefact (option B) est
   choisi, la source correspondante doit être publiée.
3. **Mesurer avant de copier** : chaque palier commence par une mesure, pas par
   une copie.
4. **Ne pas casser ce qui marche** : le Studio actuel continue de fonctionner
   pendant tout le chantier ; aucune bascule avant que V2 soit vert.

## 5. Dette suivie

| # | Dette | Politique |
|---|---|---|
| D1 | 12 erreurs `tsc` dans l'hôte (dont 4 dans `dslStore.ts`) | réduire, jamais ajouter |
| D2 | Import par baril → tous les modules chargés | sous-chemins **si** V0 le justifie |
| D3 | 4 suites de garde restent dans l'hôte | assumé : intégration sur de vrais composants |
| D4 | Dépendance `file:` (pas de npm) | **assumée** : les deux dépôts vivent côte à côte ; documenté |
| D5 | `apps/runtime-poc` (PoC du 8 nov.) | supprimé du disque, conservé sur la branche `p1/runtime-poc` |

## 6. Prochaine action

**V0 — mesurer le mode runtime.** Concrètement : une entrée qui importe `rootComp`
et les 16 composants, avec les vues de propriétés remplacées par des stubs, build
Vite, **une taille**. C'est une demi-journée et ça décide de la faisabilité de
tout le reste : si le bundle tombe sous 3 Mo, V1 est un chantier de copie ; s'il
reste à 10 Mo, la liste blanche est encore trop large et il faut la réduire avant
de copier quoi que ce soit.
