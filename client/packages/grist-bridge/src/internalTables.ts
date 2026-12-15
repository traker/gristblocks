/**
 * GristBlocks — tables INTERNES du widget.
 *
 * ## Pourquoi ce module existe
 *
 * `INTERFACES_TABLE` et son garde étaient définis dans `interfacesStore.ts`,
 * qui est la couche de **lecture du stockage**. Le schéma des règles
 * d'écriture (`gristWriteSchema.ts`) doit refuser une cible interne — il lui
 * faut donc ce garde. Or `interfacesStore` doit, lui aussi, désormais décoder
 * la colonne `Actions`, donc importer `gristWriteSchema`.
 *
 * Sans ce module, les deux s'importaient mutuellement : un **cycle**, qui
 * fonctionnait par hasard (hoisting) et rendait l'ordre d'initialisation
 * significatif. Ce module ne dépend de RIEN : c'est la feuille de l'arbre.
 *
 * ## Discipline (reprise de Publipostage-Plus, `grist-api.js:10-13`)
 *
 * La liste est **exhaustive et exacte** : une nouvelle table interne y rejoint
 * explicitement. Un préfixe (« tout `Gristblocks_*` ») masquerait une table
 * métier mal nommée comme interne, ou l'inverse.
 */

/** Table interne portant les interfaces persistées (une ligne = une interface). */
export const INTERFACES_TABLE = "Gristblocks_Interfaces";

/**
 * Colonne interne portant les règles d'écriture (JSON), sur une ligne
 * d'interface. Déclarée ici avec la table : les deux sont le même contrat de
 * stockage, lu par la couche de lecture et écrit par la couche d'écriture.
 */
export const INTERFACES_ACTIONS_COLUMN = "Actions";

/** Tables internes du widget : jamais des tables métier. */
export const INTERNAL_TABLES: readonly string[] = [INTERFACES_TABLE];

/** Vrai pour une table interne du widget (jamais une table métier). */
export function isInternalTableName(name: unknown): boolean {
  return typeof name === "string" && INTERNAL_TABLES.includes(name);
}
