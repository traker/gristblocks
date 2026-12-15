# GristBlocks — état du développement

**Mis à jour le 15 décembre 2026.** Version **0.1** : voir
[RELEASE-0.1.md](RELEASE-0.1.md) pour le périmètre et les limites.

## Où en est le projet, en une page

GristBlocks est une **page statique** (le Studio) servie comme widget Grist. Elle
lit l'interface stockée dans le document, l'édite, l'enregistre, et exécute les
écritures métier. Aucun serveur Lowcoder n'intervient : ni à l'exécution, ni au
déploiement.

```text
Grist (tables, permissions, données)
   ↕  docApi du SDK Grist
GristBlocks Studio (page statique : DSL, composants, garde, écriture)
```

Le code vit dans ce dépôt depuis le 13 décembre 2026 : `client/` est un **fork du
client Lowcoder 3.0.0**, et `client/packages/grist-bridge` contient notre pont
Grist (27 modules, aucune dépendance à Lowcoder).

## Ce qui fonctionne [vérifié]

| Capacité | Vérification |
|---|---|
| Page statique, **aucun backend** | audit réseau : 5 requêtes, dont 4 fichiers locaux + le SDK Grist ; 0 appel `/api/`, 0 websocket |
| Ouverture depuis Grist | « Ouvrir la configuration » ; Studio masqué par défaut |
| Lecture du document | interfaces lues dans `Gristblocks_Interfaces`, DSL validé par la garde avant montage |
| Édition | canvas, palette, inspecteur natif, déplacement/redimensionnement |
| Écriture métier | règle déclarée dans l'onglet « Écriture », `triggerHostEvent`, confirmation, `applyUserActions` — **validé sur un document Grist réel** |
| Persistance | interface + règles (`Actions`), export/import v2 et v1 |
| Garde du DSL | types, actions, événements, requêtes bornés ; refus avant instanciation |

**Mesures** : 1 261 tests (Studio) + 472 (pont), bundle 11,0 Mo (3,3 gzip),
15 erreurs `tsc` préexistantes et suivies.

## Historique daté

| Date | Étape |
|---|---|
| 9 nov. 2026 | Cadrage produit : vision, exclusions, jalons P1–P5 ([PRODUCT_VISION.md](PRODUCT_VISION.md)) |
| 11 nov. 2026 | P5.3.2 : plusieurs composants natifs, placement stable (dernière mise à jour de ce document à l'époque) |
| 13 déc. 2026 | Extraction du pont Grist en paquet autonome (27 modules, 472 tests) ; licence passée en **AGPL-3.0** |
| 13 déc. 2026 | **Fork du client Lowcoder** comme base autonome ; le paquet devient un workspace ; duplication supprimée |
| 13 déc. 2026 | Élagage : 3 388 icônes non référencées, 3 paquets inutilisés ; registre ramené aux **73** composants autorisés (bundle −15,5 %) |
| 14 déc. 2026 | Correction : le Studio refusait son propre DSL de départ en mode autonome (page blanche) |
| 15 déc. 2026 | **Version 0.1** : périmètre figé et documenté |
| 15 déc. 2026 | **Fusion sur `main`** (`a8768a3`) : le code rejoint la documentation dans le dépôt public |

Les jalons antérieurs (P1 runtime et lecture, P2 interactions, P3 écriture, P4
configuration déclarative, P5 Studio) ont été décrits dans ce document au fil de
l'eau ; ils sont conservés dans l'historique Git et résumés ci-dessus. Ils ont été
validés dans l'environnement de développement Lowcoder avant le fork.

## Limites et points de vigilance

1. **Poids** : 11 Mo, l'application entière est embarquée. Fonctionnel, pas encore
   déployable sur un lien lent.
2. **Écriture** : `update` et `create` seulement ; la suppression de ligne est hors
   périmètre. Source de ligne : la sélection Grist uniquement.
3. **Écritures concurrentes** : les champs configurés sont réécrits même s'ils
   n'ont pas été modifiés ; les conflits concurrents et la politique des valeurs
   nulles restent à étudier.
4. **Quatre suites de tests** de la garde exercent de vrais composants Lowcoder :
   elles vivent avec l'application, pas avec le paquet.
5. **Fork à maintenir** : [FORK.md](../FORK.md) liste les écarts avec l'amont.
6. **Pic mémoire des tests** : un pic local (~15 Go) a été observé ; l'origine n'a
   pas été profilée. Les suites sont lancées en séquentiel (`--runInBand`).

## Méthode

**Une modification → tests → validation utilisateur → commit.** Pas de push sans
autorisation. Les erreurs `tsc` sont une baseline suivie : on la réduit, on ne
l'augmente pas.
