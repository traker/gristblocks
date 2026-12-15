# GristBlocks — Vision produit et périmètre

**Décision de cadrage : 9 novembre 2026**
**Revue documentaire : 11 novembre 2026**

## Vision

**GristBlocks est un constructeur visuel d'interfaces métier pour Grist, sans programmation personnalisée et sans serveur Lowcoder.**

L'utilisateur conçoit, utilise et modifie ses interfaces directement dans Grist. Lowcoder fournit le moteur de composants et le format DSL ; il n'est pas nécessaire de disposer d'une instance Lowcoder pour créer ou exécuter une application GristBlocks.

La priorité n'est donc **pas** d'importer des DSL créés dans une instance Lowcoder puis de rédiger manuellement des mappings JSON. Cette voie peut rester utile techniquement, mais elle n'est pas l'expérience utilisateur cible.

## Répartition des responsabilités

- **Grist** : source de vérité des données métier, tables, colonnes, formules Python, persistance et permissions.
- **GristBlocks Studio** : création et modification visuelles des interfaces, choix des tables et colonnes, configuration des propriétés, des liaisons et des actions prédéfinies.
- **GristBlocks Runtime** : chargement et exécution d'une interface, synchronisation des composants avec Grist, lecture et écriture via le bridge.
- **Lowcoder standalone** : moteur React de rendu, composants et réactivité. Le Studio produit un **DSL Lowcoder compatible**, sans inventer un DSL concurrent.

Le Studio et le Runtime doivent rester séparés : une interface publiée n'a pas besoin d'embarquer l'éditeur.

## Périmètre fonctionnel

### Inclus

- Construire une interface visuellement dans le widget GristBlocks.
- Choisir une table Grist dès la conception et lier ses colonnes aux composants via des sélecteurs.
- Ajouter et configurer progressivement des composants : **Input**, **Button**, **Table** pour commencer.
- Configurer des interactions et actions Grist prédéfinies, notamment la lecture, la sélection et la modification d'enregistrements.
- Afficher un aperçu, enregistrer, recharger et modifier une interface.
- À terme, conserver des applications/templates dans une ou plusieurs tables Grist, les dupliquer et les réutiliser.
- Exploiter les colonnes calculées par les **formules Python de Grist** plutôt que réimplémenter une logique métier dans GristBlocks.

### Exclus du périmètre initial

- **Aucune exécution de JavaScript personnalisé saisi par l'utilisateur.**
- **Aucune requête HTTP externe configurable par l'utilisateur**, pour le moment.
- Pas de ressources, connecteurs ou backend Lowcoder.
- Pas de reproduction complète du builder Lowcoder dès la première version.
- Pas de moteur de calcul métier parallèle à Grist.

Le JavaScript interne indispensable au runtime Lowcoder reste autorisé ; il ne doit pas devenir une capacité de scripting exposée aux utilisateurs. Les expressions et liaisons nécessaires à la réactivité peuvent être **générées par le Studio** à partir de choix visuels, sans éditeur libre de code.

**Exigence de sécurité :** masquer les options interdites dans le Studio ne suffit pas. Le chargement du DSL et la surface d'exécution doivent être étudiés et contrôlés pour empêcher l'exécution de scripts utilisateur ou de requêtes externes via un DSL importé ou modifié. Les mécanismes précis restent à concevoir et tester.

## Expérience utilisateur cible

1. Ajouter GristBlocks à un document Grist.
2. Ouvrir le Studio et choisir une table.
3. Ajouter quelques composants ou générer un formulaire simple depuis les colonnes.
4. Configurer visuellement les libellés, l'ordre, les liaisons et les actions.
5. Prévisualiser l'interface.
6. Enregistrer l'application dans Grist, puis la recharger, la dupliquer ou la modifier.

Le JSON (DSL + configuration des bindings + métadonnées) est un **format interne de stockage et d'échange**, pas une étape obligatoire pour l'utilisateur.

## Stratégie technique

Prendre le builder Lowcoder comme **référence** et réutiliser ses mécanismes frontend lorsqu'ils peuvent fonctionner sans serveur. Ne pas présumer que l'éditeur complet est autonome : identifier et tester séparément les dépendances de la palette, de la création de composants, de la sélection, de la mise en page et de l'édition de propriétés.

Si une fonction du builder dépend trop du backend, implémenter seulement la fonction minimale nécessaire dans le Studio. Ne pas réécrire le moteur de rendu.

## Jalons : cadrage initial et état au 15 décembre 2026

Les jalons du 9 novembre 2026 décrivaient une **direction de travail**, non une
liste de fonctionnalités déjà réalisées. Leur état, mesuré :

| Jalon initial | Objectif | État |
| --- | --- | --- |
| P5.1 | Explorer le frontend du builder et ses dépendances serveur | **fait** |
| P5.2 | Premier Input éditable (création, sélection, libellé, aperçu) | **fait** |
| P5.3 | Sélectionner visuellement une table et une colonne Grist | **fait** — sélecteurs de table et de colonnes, alimentés par le schéma Grist |
| P5.4 | Étendre à Button et Table, propriétés et actions essentielles | **fait** — 73 types autorisés, inspecteur natif |
| P5.5 | Enregistrer et recharger DSL, bindings et métadonnées depuis Grist | **fait** — table `Gristblocks_Interfaces`, export/import v2 et v1 |
| Suite | Réédition, duplication, templates, nouveaux composants | partiel : réédition faite ; duplication et templates à cadrer |

S'y sont ajoutés, hors jalons initiaux :

- **l'écriture métier déclarative** (onglet « Écriture » : table, opération,
  colonnes ← composants, confirmation, `applyUserActions`) — validée sur un
  document réel ;
- **la garde du DSL** (types, actions, événements, requêtes bornés), appliquée
  avant tout montage ;
- **l'autonomie** : page statique, aucun backend Lowcoder, et le code vit dans ce
  dépôt (fork du client 3.0.0).

Pour le périmètre exact et les limites, voir [RELEASE-0.1.md](RELEASE-0.1.md) et
[DEVELOPMENT_STATUS.md](DEVELOPMENT_STATUS.md).

## État de départ et méthode

Le démonstrateur de maintenance a validé les lectures et écritures Grist, les
interactions réactives et la configuration déclarative. Ce code, et tout ce qui a
suivi, est **présent sur `main`** depuis le 15 décembre 2026 (fusion de la branche
`feat/fork-client`, commit `a8768a3`) : les affirmations de cette section ne sont
plus des présomptions mais des faits vérifiables par `git log` et par les tests.

**Méthode : une modification → un test → une validation → un commit.** Conserver le démonstrateur comme test de non-régression, et ne pas introduire de logique spécifique à la maintenance dans le bridge générique.