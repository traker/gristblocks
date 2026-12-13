/**
 * GristBlocks — P8 : catalogue des tables et colonnes ÉCRIVABLES.
 *
 * ## Rôle
 *
 * Alimenter les listes de saisie du panneau « Écriture » : proposer les tables
 * du document et les colonnes de la table choisie, au lieu de les taper.
 *
 * ## ⚠️ Pourquoi le SCHÉMA Grist, et pas les données d'une Query
 *
 * Une Query ne montre que ce qu'elle a chargé : colonnes sélectionnées, lignes
 * filtrées. Écrire exige le **nom réel** de la colonne, même si elle n'est pas
 * affichée. Le schéma (`_grist_Tables`, `_grist_Tables_column`) est la source
 * d'autorité — c'est déjà celle de `gristColumnTypes` pour les types.
 *
 * ## ⚠️ Ce que le catalogue EXCLUT
 *
 * - les tables **internes** du widget (`Gristblocks_Interfaces` : le schéma
 *   d'écriture les refuse déjà, autant ne pas les proposer) ;
 * - les tables **système** de Grist (`_grist_*`) : ce sont des métadonnées, pas
 *   des données métier.
 *
 * ## Cache
 *
 * Indexé par **instance** de `docApi` (`WeakMap`), comme `gristColumnTypes` :
 * un cache de module survivrait au changement de document et servirait les
 * colonnes du précédent. La lecture est partagée entre appels concurrents.
 *
 * ⚠️ Le cache n'est **jamais** invalidé automatiquement : un ajout de colonne
 * dans Grist ne sera visible qu'après rechargement (ou `refreshSchemaCatalog`).
 * C'est assumé — relire le schéma à chaque frappe serait un appel réseau par
 * caractère.
 */
import { isInternalTableName } from "./internalTables";
import type { GristColumnData } from "./gristTypes";

/** Catalogue minimal consommé par le panneau. */
export type SchemaCatalog = {
  /** Tables écrivables, triées. */
  readonly tables: readonly string[];
  /** Colonnes par table, triées. */
  readonly columns: Readonly<Record<string, readonly string[]>>;
  /** Type Grist par table et colonne (`Bool`, `Numeric`, `Ref:…`). */
  readonly types: Readonly<Record<string, Readonly<Record<string, string>>>>;
};

/** API minimale nécessaire (lecture seule). */
export type SchemaCatalogDocApi = {
  fetchTable(table: string): Promise<GristColumnData>;
};

const EMPTY_CATALOG: SchemaCatalog = Object.freeze({
  tables: Object.freeze([]),
  columns: Object.freeze({}),
  types: Object.freeze({}),
});

const caches = new WeakMap<SchemaCatalogDocApi, Promise<SchemaCatalog>>();

/** Vrai pour une table de métadonnées Grist, jamais une cible d'écriture. */
export function isSystemTableName(name: unknown): boolean {
  return typeof name === "string" && name.startsWith("_grist_");
}

/** Vrai pour une table proposable comme cible d'écriture. */
export function isWritableTableName(name: unknown): boolean {
  return (
    typeof name === "string" &&
    name.trim() !== "" &&
    !isInternalTableName(name) &&
    !isSystemTableName(name)
  );
}

/** Lit un tableau de valeurs depuis une colonne au format colonnaire. */
function columnValues(data: GristColumnData | null, column: string): unknown[] {
  const values = data ? data[column] : undefined;
  return Array.isArray(values) ? values : [];
}

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.trim() !== "" ? value : undefined;
}

/**
 * Construit le catalogue à partir des deux tables système.
 *
 * Rend un catalogue VIDE (jamais une erreur) si les métadonnées sont
 * inexploitables : le panneau retombe alors sur la saisie libre.
 */
export function buildSchemaCatalog(
  tablesData: GristColumnData | null,
  columnsData: GristColumnData | null
): SchemaCatalog {
  // id de table → nom
  const tableById = new Map<unknown, string>();
  const tables: string[] = [];
  const tableIds = columnValues(tablesData, "id");
  const tableNames = columnValues(tablesData, "tableId");
  for (let index = 0; index < tableIds.length; index += 1) {
    const name = asString(tableNames[index]);
    if (!name) continue;
    tableById.set(tableIds[index], name);
    if (!isWritableTableName(name)) continue;
    if (!tables.includes(name)) tables.push(name);
  }

  // (table, colonne) → type
  const columns: Record<string, string[]> = {};
  const types: Record<string, Record<string, string>> = {};
  const parents = columnValues(columnsData, "parentId");
  const colIds = columnValues(columnsData, "colId");
  const colTypes = columnValues(columnsData, "type");

  for (let index = 0; index < parents.length; index += 1) {
    const tableName = tableById.get(parents[index]);
    if (!tableName || !isWritableTableName(tableName)) continue;
    const colId = asString(colIds[index]);
    if (!colId) continue;

    columns[tableName] = columns[tableName] ?? [];
    if (!columns[tableName].includes(colId)) columns[tableName].push(colId);

    types[tableName] = types[tableName] ?? {};
    const type = asString(colTypes[index]);
    if (type) types[tableName][colId] = type;
  }

  const tri = (list: string[]) => list.slice().sort((a, b) => a.localeCompare(b, "fr"));
  for (const table of Object.keys(columns)) columns[table] = tri(columns[table]);

  return {
    tables: Object.freeze(tri(tables)),
    columns: Object.freeze(
      Object.fromEntries(Object.entries(columns).map(([table, list]) => [table, Object.freeze(list)]))
    ),
    types: Object.freeze(
      Object.fromEntries(Object.entries(types).map(([table, map]) => [table, Object.freeze(map)]))
    ),
  };
}

/**
 * Lit le catalogue, avec cache par instance d'API.
 *
 * Ne lève jamais : un défaut d'accès rend un catalogue vide, et le panneau
 * reste utilisable en saisie libre.
 */
export function readSchemaCatalog(docApi: SchemaCatalogDocApi | null | undefined): Promise<SchemaCatalog> {
  if (!docApi || typeof docApi.fetchTable !== "function") {
    return Promise.resolve(EMPTY_CATALOG);
  }

  const cached = caches.get(docApi);
  if (cached) return cached;

  const lecture = (async () => {
    try {
      const [tablesData, columnsData] = await Promise.all([
        docApi.fetchTable("_grist_Tables"),
        docApi.fetchTable("_grist_Tables_column"),
      ]);
      return buildSchemaCatalog(tablesData, columnsData);
    } catch {
      return EMPTY_CATALOG;
    }
  })();

  caches.set(docApi, lecture);
  return lecture;
}

/** Oublie le catalogue d'une instance — après une modification de schéma. */
export function invalidateSchemaCatalog(docApi: SchemaCatalogDocApi): void {
  caches.delete(docApi);
}

/** Catalogue vide partagé (exporté pour les tests et les cas hors Grist). */
export { EMPTY_CATALOG };

/** Colonnes d'une table, ou liste vide. */
export function columnsOf(catalog: SchemaCatalog | null, table: string): readonly string[] {
  if (!catalog) return [];
  return catalog.columns[table.trim()] ?? [];
}

/** Type d'une colonne, ou `undefined`. */
export function columnTypeOf(
  catalog: SchemaCatalog | null,
  table: string,
  column: string
): string | undefined {
  if (!catalog) return undefined;
  return catalog.types[table.trim()]?.[column.trim()];
}
