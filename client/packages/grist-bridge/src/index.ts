/**
 * GristBlocks — `@gristblocks/grist-bridge`
 *
 * Le pont entre un DSL Lowcoder et un document Grist : lire le schéma, garder
 * ce qu'un DSL a le droit de faire, persister les interfaces, résoudre les
 * références, préparer et exécuter les écritures.
 *
 * ## Ce que ce paquet NE fait pas
 *
 * Il ne rend rien et ne connaît ni React, ni Lowcoder, ni le DOM. Tout ce qui
 * affiche vit dans l'application hôte. C'est la contrainte qui rend ce code
 * portable — et c'est vérifié par les tests (`jest.config.js` refuse tout import
 * `comps/` ou `lowcoder-core`).
 *
 * ## Organisation
 *
 * Les modules sont regroupés par domaine ci-dessous. Le baril est exhaustif :
 * aucune collision de nom n'existe entre eux (250 exports vérifiés), et une
 * collision future doit se résoudre en renommant, pas en cachant.
 */

// --- Transport Grist : connexion, mode, lignes ------------------------------
export * from "./gristHost";
export * from "./gristTypes";
export * from "./dataSource";

// --- Schéma : tables, colonnes, types --------------------------------------
export * from "./schemaCatalog";
export * from "./gristColumnTypes";
export * from "./internalTables";
export * from "./identifiers";

// --- Garde du DSL : ce qu'un document a le droit de faire -------------------
export * from "./dslGuard";
export * from "./onEventGuard";
export * from "./querySchema";
export * from "./guardErrorRelay";

// --- Interfaces : stockage, transfert, session ------------------------------
export * from "./interfacesStore";
export * from "./interfacesWrite";
export * from "./interfaceTransfer";
export * from "./interfaceSession";
export * from "./interfaceBridge";
export * from "./viewOptions";

// --- Écriture métier : règles, préparation, exécution -----------------------
export * from "./gristWriteSchema";
export * from "./gristWrite";
export * from "./gristWriteRunner";
export * from "./writeDraft";
export * from "./hostEventUsage";
export * from "./ruleBridge";

// --- Liaison composant ↔ valeur -------------------------------------------
export * from "./compRead";

// --- Références, édition, palette -----------------------------------------
export * from "./referenceResolver";
export * from "./editingCoordinator";
export * from "./paletteSearch";
