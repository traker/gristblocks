/**
 * GristBlocks — P8 : catalogue des tables/colonnes écrivables.
 *
 * Deux règles à ne pas casser : les tables internes et système ne sont JAMAIS
 * proposées, et un défaut d'accès rend un catalogue vide (jamais une erreur).
 */
import {
  EMPTY_CATALOG,
  buildSchemaCatalog,
  columnTypeOf,
  columnsOf,
  invalidateSchemaCatalog,
  isSystemTableName,
  isWritableTableName,
  readSchemaCatalog,
} from "./schemaCatalog";

// ---------------------------------------------------------------------------
// Fabriques de métadonnées
// ---------------------------------------------------------------------------

const TABLES = {
  id: [1, 2, 3, 4, 5],
  tableId: ["Projects", "Soudeurs", "Gristblocks_Interfaces", "_grist_Views", ""],
};

const COLUMNS = {
  parentId: [1, 1, 1, 2, 3, 4],
  colId: ["nom", "actif", "soudeur", "nom", "Dsl", "viewId"],
  type: ["Text", "Bool", "Ref:Soudeurs", "Text", "Text", "Int"],
};

// ---------------------------------------------------------------------------
// Prédicats
// ---------------------------------------------------------------------------

describe("prédicats de cible", () => {
  test("une table métier est proposable", () => {
    expect(isWritableTableName("Projects")).toBe(true);
    expect(isWritableTableName("Suivi des Interventions")).toBe(true);
  });

  test("la table interne du widget ne l'est pas", () => {
    expect(isWritableTableName("Gristblocks_Interfaces")).toBe(false);
  });

  test("les métadonnées Grist ne le sont pas", () => {
    expect(isSystemTableName("_grist_Views")).toBe(true);
    expect(isWritableTableName("_grist_Views")).toBe(false);
  });

  test("vide ou non-chaîne refusé", () => {
    expect(isWritableTableName("")).toBe(false);
    expect(isWritableTableName("   ")).toBe(false);
    expect(isWritableTableName(42)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Construction
// ---------------------------------------------------------------------------

describe("buildSchemaCatalog", () => {
  const catalog = buildSchemaCatalog(TABLES, COLUMNS);

  test("ne propose que les tables métier, triées", () => {
    expect(catalog.tables).toEqual(["Projects", "Soudeurs"]);
  });

  test("associe les colonnes à leur table, triées", () => {
    expect(catalog.columns.Projects).toEqual(["actif", "nom", "soudeur"]);
    expect(catalog.columns.Soudeurs).toEqual(["nom"]);
  });

  test("expose le type de chaque colonne", () => {
    expect(catalog.types.Projects.actif).toBe("Bool");
    expect(catalog.types.Projects.soudeur).toBe("Ref:Soudeurs");
    expect(catalog.types.Soudeurs.nom).toBe("Text");
  });

  test("n'expose AUCUNE colonne de table interne ou système", () => {
    expect(catalog.columns.Gristblocks_Interfaces).toBeUndefined();
    expect(catalog.columns._grist_Views).toBeUndefined();
  });

  test("ignore une ligne de table sans nom", () => {
    // id 5 → tableId vide : ni table ni colonnes.
    expect(Object.keys(catalog.columns)).not.toContain("");
  });

  test("métadonnées absentes : catalogue vide, jamais une erreur", () => {
    expect(buildSchemaCatalog(null, null)).toEqual({ tables: [], columns: {}, types: {} });
    expect(buildSchemaCatalog({}, {})).toEqual({ tables: [], columns: {}, types: {} });
  });

  test("les objets rendus sont figés", () => {
    expect(Object.isFrozen(catalog.tables)).toBe(true);
    expect(Object.isFrozen(catalog.columns)).toBe(true);
    expect(Object.isFrozen(catalog.columns.Projects)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// Lecture et cache
// ---------------------------------------------------------------------------

describe("readSchemaCatalog", () => {
  test("lit les deux tables système et construit le catalogue", async () => {
    const appels: string[] = [];
    const docApi = {
      fetchTable: async (table: string) => {
        appels.push(table);
        return table === "_grist_Tables" ? TABLES : COLUMNS;
      },
    };

    const catalog = await readSchemaCatalog(docApi);
    expect(catalog.tables).toEqual(["Projects", "Soudeurs"]);
    expect(appels.sort()).toEqual(["_grist_Tables", "_grist_Tables_column"]);
  });

  test("le résultat est mis en cache par instance", async () => {
    let appels = 0;
    const docApi = {
      fetchTable: async (table: string) => {
        appels += 1;
        return table === "_grist_Tables" ? TABLES : COLUMNS;
      },
    };

    await readSchemaCatalog(docApi);
    await readSchemaCatalog(docApi);
    // Deux lectures au total (les deux tables), pas quatre.
    expect(appels).toBe(2);
  });

  test("l'invalidation force une relecture", async () => {
    let appels = 0;
    const docApi = {
      fetchTable: async (table: string) => {
        appels += 1;
        return table === "_grist_Tables" ? TABLES : COLUMNS;
      },
    };

    await readSchemaCatalog(docApi);
    invalidateSchemaCatalog(docApi);
    await readSchemaCatalog(docApi);
    expect(appels).toBe(4);
  });

  test("un refus d'accès rend un catalogue vide, sans lever", async () => {
    const docApi = {
      fetchTable: async () => {
        throw new Error("403");
      },
    };
    await expect(readSchemaCatalog(docApi)).resolves.toEqual({
      tables: [],
      columns: {},
      types: {},
    });
  });

  test("sans API : catalogue vide", async () => {
    await expect(readSchemaCatalog(null)).resolves.toBe(EMPTY_CATALOG);
    await expect(readSchemaCatalog(undefined)).resolves.toBe(EMPTY_CATALOG);
  });
});

// ---------------------------------------------------------------------------
// Accès
// ---------------------------------------------------------------------------

describe("columnsOf / columnTypeOf", () => {
  const catalog = buildSchemaCatalog(TABLES, COLUMNS);

  test("rend les colonnes de la table demandée", () => {
    expect(columnsOf(catalog, "Projects")).toEqual(["actif", "nom", "soudeur"]);
  });

  test("tolère les espaces autour du nom", () => {
    expect(columnsOf(catalog, "  Projects  ")).toEqual(["actif", "nom", "soudeur"]);
  });

  test("table inconnue ou catalogue absent : liste vide", () => {
    expect(columnsOf(catalog, "Inconnue")).toEqual([]);
    expect(columnsOf(null, "Projects")).toEqual([]);
  });

  test("type d'une colonne, ou undefined", () => {
    expect(columnTypeOf(catalog, "Projects", "actif")).toBe("Bool");
    expect(columnTypeOf(catalog, "Projects", "inconnue")).toBeUndefined();
    expect(columnTypeOf(null, "Projects", "actif")).toBeUndefined();
  });
});
