# @gristblocks/grist-bridge

Le pont entre un **DSL Lowcoder** et un **document Grist** : schéma, garde,
persistance des interfaces, résolution de références, préparation et exécution
des écritures.

**Aucune dépendance à Lowcoder, à React ou au DOM.** C'est ce qui rend ce code
portable : il peut servir au Studio, au Runtime, ou à un outil en ligne de
commande.

## Ce que le paquet garantit

| Garantie | Où elle est vérifiée |
|---|---|
| Aucun import `comps/`, `pages/`, `lowcoder-core`, `lowcoder-design` | `jest.config.js` + revue de dépendances |
| Le schéma d'écriture refuse tout ce qui n'est pas explicitement autorisé | `gristWriteSchema.test.ts` |
| Une écriture ne part jamais sans confirmation lisible | `gristWriteRunner.test.ts` |
| Un DSL hostile est refusé avant montage | `dslGuard.test.ts` *(dans le dépôt hôte)* |
| Un transfert d'interface ne perd ni règle ni nom | `interfaceTransfer.test.ts` |

## Modules

| Domaine | Modules |
|---|---|
| Transport Grist | `gristHost`, `gristTypes`, `dataSource` |
| Schéma | `schemaCatalog`, `gristColumnTypes`, `internalTables`, `identifiers` |
| Garde du DSL | `dslGuard`, `onEventGuard`, `querySchema`, `guardErrorRelay` |
| Interfaces | `interfacesStore`, `interfacesWrite`, `interfaceTransfer`, `interfaceSession`, `interfaceBridge`, `viewOptions` |
| Écriture métier | `gristWriteSchema`, `gristWrite`, `gristWriteRunner`, `writeDraft`, `hostEventUsage`, `ruleBridge` |
| Liaison composant ↔ valeur | `compRead` |
| Références et édition | `referenceResolver`, `editingCoordinator`, `paletteSearch` |

## Installation

Depuis un autre dépôt, en développement :

```bash
# dépendance réelle, déclarée — pas un alias de compilation
yarn add "file:../gristblocks/packages/grist-bridge"

# ou, une fois publié
yarn add @gristblocks/grist-bridge
```

Le paquet expose deux points d'entrée :

| Entrée | Contenu |
|---|---|
| `@gristblocks/grist-bridge` | l'API publique (`dist/`, types compris) |
| `@gristblocks/grist-bridge/src/*` | les **sources** — réservé aux outils qui inspectent le code (tests qui comptent un appel, vérifient une absence) |

> ⚠️ **Pourquoi les sources sont publiées** : trois suites du dépôt hôte lisent le
> code du garde pour vérifier un invariant structurel. Sans `src/`, elles
> devraient deviner un chemin sur le disque.

## Utilisation

```ts
import {
  readSchemaCatalog,        // tables et colonnes écrivables du document
  prepareWrite,             // prépare l'action, sans I/O
  createGristWriteRunner,   // confirmation + applyUserActions + réexécution
  assertDslAllowed,         // refuse un DSL avant tout montage
} from "@gristblocks/grist-bridge";
```

Le paquet expose **128 fonctions** et 46 types ; le baril `src/index.ts` en est la
liste exhaustive et commentée.

## Provenance

Extrait de la branche de développement local `gristblocks/p1-runtime-sync` du
dépôt Lowcoder (fork 3.0.0), où ces modules ont été écrits et validés — y compris
sur un document Grist réel. Ce paquet est leur première publication hors de cet
environnement.

## Ce qui n'est pas ici — et pourquoi

- **Les tests qui construisent de vrais composants Lowcoder** (`dslGuard.test.ts`,
  `onEventGuard.test.ts`, `interfacesStore.test.ts`, `interfacesWrite.test.ts`)
  restent dans le dépôt hôte : ils exercent la garde sur des composants réels,
  ce qui est leur raison d'être. Les tests unitaires purs, eux, sont ici.
- **Les composants d'interface** (`WritePanel`, `interfaceBar`, `runtimeBar`,
  `ConfirmDialog`) restent dans l'hôte tant qu'un paquet `studio` n'existe pas.

## Licence

AGPL-3.0-only, comme le projet. Le paquet conserve la mention de Lowcoder dont
il dérive.
