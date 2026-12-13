/**
 * GristBlocks — P5.7.5.A : tests du contrat de stockage des interfaces.
 *
 * ⚠️ Données et DSL ENTIÈREMENT FICTIFS : aucune donnée réelle, aucun réseau,
 * aucun Grist — `docApi` est un objet forgé, et les DSL sont des constantes
 * locales construites pour ces tests.
 */
import { loadComps } from "comps";
import { INTERNAL_TABLES, INTERFACES_TABLE, INTERFACE_COLUMNS, STORAGE_FORMAT_VERSION, PersistedInterface, decodeInterfacesTable, describeInterfaceProblem, isInternalTableName, loadInterfaces, nextAvailableName } from "@gristblocks/grist-bridge";
import type { GristColumnData } from "@gristblocks/grist-bridge";
import { DslStore, minimalStudioDsl } from "./dslStore";



// La construction d'un `DslStore` exige le registre de composants
// (`dslStore.test.ts` fait de même) ; le module de stockage, lui, n'en dépend pas.
beforeAll(async () => {
  await loadComps();
});

/** DSL fictif minimal, accepté par le garde en strict (sans expressions ni queries). */
const PLAIN_DSL = {
  ui: { layout: {}, items: {} },
  settings: { title: "Interface de test", themeId: "default-theme-id" },
} as const;

/** DSL fictif avec une Query `grist` (accepté SEULEMENT avec allowQueriesIn). */
const QUERY_DSL = {
  ui: { layout: {}, items: {} },
  settings: { title: "Interface de test", themeId: "default-theme-id" },
  queries: [
    {
      compType: "grist",
      name: "demoRows",
      id: "q1",
      comp: {},
      triggerType: "automatic",
    },
  ],
} as const;

/** DSL fictif invalide : clé racine inconnue, refusée quelles que soient les capacités. */
const INVALID_ROOT_DSL = {
  ui: { layout: {}, items: {} },
  evilKey: { script: "alert(1)" },
} as const;

/**
 * Forge le format colonnaire d'une table d'interfaces à partir de lignes
 * partielles.
 *
 * ⚠️ Les colonnes sont volontairement typées `unknown` : plusieurs tests
 * passent DES VALEURS DE TYPE ERRONÉ (un `Nom` nombre, un `FormatVersion`
 * chaîne…) pour vérifier le rejet — TypeScript ne doit pas les leur refuser.
 */
function columnarOf(rows: Array<Record<string, unknown>>) {
  // `Actions` (P8) est incluse : une colonne ABSENTE du format colonnaire est
  // lue `undefined`, ce que les tests d'antériorité exercent explicitement.
  const keys = ["id", "Nom", "Dsl", "DateModif", "EstParDefaut", "FormatVersion", "Actions"] as const;
  const raw: Record<string, unknown[]> = {};
  keys.forEach((key) => {
    raw[key] = rows.map((row) => (key in row ? row[key] : null));
  });
  return raw;
}

const validRow = {
  id: 7,
  Nom: "Interface A",
  Dsl: JSON.stringify(PLAIN_DSL),
  DateModif: "2026-11-14T10:00:00.000Z",
  EstParDefaut: true,
  FormatVersion: STORAGE_FORMAT_VERSION,
};

describe("interfacesStore — décodage du format colonnaire", () => {
  it("décode une ligne valide en interface typée, valeurs préservées", () => {
    const result = decodeInterfacesTable(columnarOf([validRow]));
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.problems).toEqual([]);
    const first: PersistedInterface = result.interfaces[0];
    expect(first.id).toBe(7);
    expect(first.nom).toBe("Interface A");
    expect(first.dsl).toBe(validRow.Dsl);
    expect(first.dateModif).toBe("2026-11-14T10:00:00.000Z");
    expect(first.estParDefaut).toBe(true);
    expect(first.formatVersion).toBe(STORAGE_FORMAT_VERSION);
  });

  it("convertit 0/1 en booléens et null en dateModif null", () => {
    const result = decodeInterfacesTable(
      columnarOf([
        { id: 1, Nom: "B", Dsl: JSON.stringify(PLAIN_DSL), DateModif: null, EstParDefaut: 0, FormatVersion: 1 },
      ])
    );
    if (result.status !== "ok") throw new Error(JSON.stringify(result));
    expect(result.interfaces[0].estParDefaut).toBe(false);
    expect(result.interfaces[0].dateModif).toBeNull();
  });

  it("accepte DateModif en secondes (nombre), telle que rendue par Grist", () => {
    const result = decodeInterfacesTable(
      columnarOf([
        { id: 2, Nom: "C", Dsl: JSON.stringify(PLAIN_DSL), DateModif: 1731580800, EstParDefaut: false, FormatVersion: 1 },
      ])
    );
    if (result.status !== "ok") throw new Error(JSON.stringify(result));
    expect(result.interfaces[0].dateModif).toBe(1731580800);
  });

  it("rend « empty » pour une table lisible sans ligne, et pour un contenu nul", () => {
    expect(decodeInterfacesTable(columnarOf([])).status).toBe("empty");
    expect(decodeInterfacesTable({ id: [] }).status).toBe("empty");
    expect(decodeInterfacesTable(null).status).toBe("empty");
  });

  it("une table dont TOUTES les lignes sont cassées reste « ok » avec 0 interface et ses problèmes — rien à voir avec « empty »", () => {
    const result = decodeInterfacesTable(
      columnarOf([
        { id: 40, Nom: "Cassée 1", Dsl: "not json", DateModif: null, EstParDefaut: false, FormatVersion: 1 },
        { id: 41, Nom: "Cassée 2", Dsl: JSON.stringify(PLAIN_DSL), DateModif: null, EstParDefaut: false, FormatVersion: 99 },
      ])
    );
    if (result.status !== "ok") throw new Error(JSON.stringify(result));
    expect(result.interfaces).toEqual([]);
    expect(result.problems.map((p) => p.kind)).toEqual(["invalid-json", "unsupported-version"]);
  });

  it("signale une ligne sans identifiant lisible sans casser les autres", () => {
    const result = decodeInterfacesTable(columnarOf([validRow, { ...validRow, id: 0, Nom: "Sans id" }]));
    if (result.status !== "ok") throw new Error(JSON.stringify(result));
    expect(result.interfaces.map((i) => i.id)).toEqual([7]);
    expect(result.problems).toHaveLength(1);
    expect(result.problems[0].kind).toBe("invalid-row");
    expect(result.problems[0].nom).toBe("Sans id");
  });
});

describe("interfacesStore — rejets explicites, jamais de dsl substitué", () => {
  it("rejet JSON invalide : problème dédié, AUCUN dsl exposé", () => {
    const result = decodeInterfacesTable(
      columnarOf([{ id: 3, Nom: "Cassée", Dsl: "{ ui: pas du json", DateModif: null, EstParDefaut: false, FormatVersion: 1 }])
    );
    if (result.status !== "ok") throw new Error(JSON.stringify(result));
    expect(result.interfaces).toEqual([]);
    expect(result.problems).toHaveLength(1);
    expect(result.problems[0].kind).toBe("invalid-json");
    // Invariant du contrat : la ligne cassée ne ressemble jamais à un contenu.
    expect(JSON.stringify(result.problems[0])).not.toContain('"dsl"');
  });

  it("rejet version inconnue : problème dédié avec la valeur trouvée, AUCUN dsl exposé", () => {
    const result = decodeInterfacesTable(
      columnarOf([{ id: 4, Nom: "Future", Dsl: JSON.stringify(PLAIN_DSL), DateModif: null, EstParDefaut: false, FormatVersion: 99 }])
    );
    if (result.status !== "ok") throw new Error(JSON.stringify(result));
    expect(result.problems).toHaveLength(1);
    expect(result.problems[0].kind).toBe("unsupported-version");
    if (result.problems[0].kind !== "unsupported-version") throw new Error("kind");
    expect(result.problems[0].found).toBe(99);
    expect(JSON.stringify(result.problems[0])).not.toContain('"dsl"');
  });

  it("rejet garde : clé racine inconnue refusée quelles que soient les capacités", () => {
    const result = decodeInterfacesTable(
      columnarOf([{ id: 5, Nom: "Piégée", Dsl: JSON.stringify(INVALID_ROOT_DSL), DateModif: null, EstParDefaut: false, FormatVersion: 1 }]),
      { allowExpressionsIn: true, allowQueriesIn: true }
    );
    if (result.status !== "ok") throw new Error(JSON.stringify(result));
    expect(result.interfaces).toEqual([]);
    expect(result.problems[0].kind).toBe("dsl-rejected");
    expect(JSON.stringify(result.problems[0])).not.toContain('"dsl"');
  });

  it("une expression est refusée en strict, et tolérée SEULEMENT sur le chemin expérimental (texte d'un Button)", () => {
    // Le chemin expérimental du garde est `$.ui.items.<id>.comp.text` — la
    // propriété `text` d'un item de `ui.items`. Partout ailleurs (ici :
    // `defaultValue` d'un Input), `{{…}}` reste refusé même en mode
    // expérimental : c'est le contrat exact de `isExperimentalPath`.
    const exprDsl = JSON.stringify({
      ui: {
        layout: { b1: { i: "b1", x: 0, y: 0, w: 6, h: 6 } },
        items: {
          b1: {
            compType: "button",
            name: "bouton",
            comp: { text: "{{ demoRows.data.length }}" },
          },
        },
      },
      settings: { title: "T", themeId: "default-theme-id" },
    });
    const row = { id: 6, Nom: "Expr", Dsl: exprDsl, DateModif: null, EstParDefaut: false, FormatVersion: 1 };
    const strict = decodeInterfacesTable(columnarOf([row]));
    const permissive = decodeInterfacesTable(columnarOf([row]), { allowExpressionsIn: true });
    if (strict.status !== "ok" || permissive.status !== "ok") throw new Error("status");
    expect(strict.problems[0].kind).toBe("dsl-rejected");
    expect(permissive.interfaces).toHaveLength(1);
    expect(permissive.problems).toEqual([]);
  });

  it("une Query est refusée sans allowQueriesIn et acceptée avec — les capacités sont séparées", () => {
    const dsl = JSON.stringify(QUERY_DSL);
    const without = decodeInterfacesTable(columnarOf([{ id: 8, Nom: "Q", Dsl: dsl, DateModif: null, EstParDefaut: false, FormatVersion: 1 }]));
    const withQueries = decodeInterfacesTable(
      columnarOf([{ id: 8, Nom: "Q", Dsl: dsl, DateModif: null, EstParDefaut: false, FormatVersion: 1 }]),
      { allowQueriesIn: true }
    );
    if (without.status !== "ok" || withQueries.status !== "ok") throw new Error("status");
    expect(without.problems[0].kind).toBe("dsl-rejected");
    expect(withQueries.interfaces).toHaveLength(1);
    expect(withQueries.problems).toEqual([]);
  });

  it("un champ mal formé (Nom non chaîne, Dsl non chaîne, EstParDefaut illisible, FormatVersion non nombre) est invalid-row", () => {
    const rows = columnarOf([
      { id: 10, Nom: 42, Dsl: JSON.stringify(PLAIN_DSL), FormatVersion: 1 },
      { id: 11, Nom: "D", Dsl: 42, FormatVersion: 1 },
      { id: 12, Nom: "E", Dsl: JSON.stringify(PLAIN_DSL), EstParDefaut: "oui", FormatVersion: 1 },
      { id: 13, Nom: "F", Dsl: JSON.stringify(PLAIN_DSL), FormatVersion: "1" },
    ]);
    const result = decodeInterfacesTable(rows);
    if (result.status !== "ok") throw new Error(JSON.stringify(result));
    expect(result.interfaces).toEqual([]);
    expect(result.problems.map((p) => p.kind)).toEqual([
      "invalid-row",
      "invalid-row",
      "invalid-row",
      "invalid-row",
    ]);
  });
});

describe("interfacesStore — sérialisation puis rechargement sans perte", () => {
  it("le DSL sérialisé par DslStore est chargé à l'identique (texte octet-stable)", () => {
    // DslStore n'est utilisé qu'ici, en test, pour produire la forme réelle
    // de `toJsonValue()` ; le module de stockage n'en dépend pas.
    const store = new DslStore(minimalStudioDsl);
    const serialized = JSON.stringify(store.toJsonValue());
    const result = decodeInterfacesTable(
      columnarOf([{ id: 20, Nom: "Rond-trip", Dsl: serialized, DateModif: null, EstParDefaut: false, FormatVersion: 1 }])
    );
    if (result.status !== "ok") throw new Error(JSON.stringify(result));
    expect(result.problems).toEqual([]);
    expect(result.interfaces).toHaveLength(1);
    const reloaded = JSON.parse(result.interfaces[0].dsl);
    // Sans perte : re-serialiser la forme relue redonne la même chaîne.
    expect(JSON.stringify(reloaded)).toBe(serialized);
  });

  it("le DSL avec Query traverse la même boucle avec sa capacité", () => {
    const store = new DslStore(QUERY_DSL, { allowQueriesIn: true });
    const serialized = JSON.stringify(store.toJsonValue());
    const result = decodeInterfacesTable(
      columnarOf([{ id: 21, Nom: "Q", Dsl: serialized, DateModif: null, EstParDefaut: false, FormatVersion: 1 }]),
      { allowQueriesIn: true }
    );
    if (result.status !== "ok") throw new Error(JSON.stringify(result));
    expect(result.problems).toEqual([]);
    expect(JSON.stringify(JSON.parse(result.interfaces[0].dsl))).toBe(serialized);
  });

  it("un DSL invalide ne peut jamais être rendu comme interface (garde de la future sauvegarde)", () => {
    const store = new DslStore(QUERY_DSL, { allowQueriesIn: true });
    const serialized = JSON.stringify(store.toJsonValue());
    // Lecture en strict : la Query est refusée → la ligne est un problème.
    const strict = decodeInterfacesTable(
      columnarOf([{ id: 22, Nom: "Q", Dsl: serialized, DateModif: null, EstParDefaut: false, FormatVersion: 1 }])
    );
    if (strict.status !== "ok") throw new Error(JSON.stringify(strict));
    expect(strict.interfaces).toEqual([]);
    expect(strict.problems).toHaveLength(1);
    // Et la chaîne du DSL refusé n'apparaît nulle part dans le résultat.
    expect(JSON.stringify(strict)).not.toContain(serialized.slice(0, 40));
  });
});

describe("interfacesStore — loadInterfaces (docApi forgé)", () => {
  function fakeDocApi(overrides: {
    listTables?: () => Promise<readonly string[]>;
    fetchTable?: () => Promise<GristColumnData>;
  }) {
    return {
      listTables: overrides.listTables ?? (async () => ["TClients", INTERFACES_TABLE]),
      fetchTable:
        overrides.fetchTable ?? (async () => columnarOf([validRow])),
    };
  }

  it("table présente avec des lignes → ok", async () => {
    const result = await loadInterfaces(fakeDocApi({}));
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.interfaces).toHaveLength(1);
    expect(result.problems).toEqual([]);
  });

  it("table absente de listTables → table-missing, fetchTable jamais appelé", async () => {
    let fetched = false;
    const result = await loadInterfaces(
      fakeDocApi({
        listTables: async () => ["TClients"],
        fetchTable: async () => {
          fetched = true;
          return columnarOf([validRow]);
        },
      })
    );
    expect(result.status).toBe("table-missing");
    expect(fetched).toBe(false);
  });

  it("échec de listTables → access-error", async () => {
    const result = await loadInterfaces(
      fakeDocApi({ listTables: async () => Promise.reject(new Error("accès refusé")) })
    );
    expect(result.status).toBe("access-error");
    if (result.status !== "access-error") return;
    expect(result.detail).toContain("accès refusé");
  });

  it("échec de fetchTable (table présente) → access-error", async () => {
    const result = await loadInterfaces(
      fakeDocApi({ fetchTable: async () => Promise.reject(new Error("lecture impossible")) })
    );
    expect(result.status).toBe("access-error");
  });

  it("table vide → empty", async () => {
    const result = await loadInterfaces(fakeDocApi({ fetchTable: async () => ({ id: [] }) }));
    expect(result.status).toBe("empty");
  });

  it("lignes valides et cassées mélangées : interfaces ET problèmes rendus ensemble", async () => {
    const result = await loadInterfaces(
      fakeDocApi({
        fetchTable: async () =>
          columnarOf([
            validRow,
            { id: 30, Nom: "Cassée", Dsl: "not json", DateModif: null, EstParDefaut: false, FormatVersion: 1 },
          ]),
      })
    );
    expect(result.status).toBe("ok");
    if (result.status !== "ok") return;
    expect(result.interfaces.map((i) => i.nom)).toEqual(["Interface A"]);
    expect(result.problems.map((p) => p.kind)).toEqual(["invalid-json"]);
  });
});

describe("interfacesStore — exclusion des tables internes", () => {
  it("la table des interfaces est interne ; une table métier ne l'est pas", () => {
    expect(isInternalTableName(INTERFACES_TABLE)).toBe(true);
    expect(isInternalTableName("TClients")).toBe(false);
    // Discipline EXHAUSTIVE (leçon Publipostage-Plus) : un préfixe ne suffit pas.
    expect(isInternalTableName("Gristblocks_Truc")).toBe(false);
    expect(isInternalTableName(undefined)).toBe(false);
  });

  it("la liste interne ne contient que les tables déclarées", () => {
    expect(INTERNAL_TABLES).toEqual([INTERFACES_TABLE]);
  });

  it("les colonnes attendues documentent le futur chemin d'écriture", () => {
    // ⚠️ P8 — `Actions` est ADDITIVE : les tables antérieures ne l'ont pas, et
    // son absence signifie « aucune écriture », jamais « version ancienne ».
    expect(INTERFACE_COLUMNS).toEqual([
      "Nom",
      "Dsl",
      "DateModif",
      "EstParDefaut",
      "FormatVersion",
      "Actions",
    ]);
  });
});

// ---------------------------------------------------------------------------
// ⚠️ NON-RÉGRESSION — un nom LIBRE pour chaque nouvelle interface
// ---------------------------------------------------------------------------

describe("interfacesStore — nextAvailableName", () => {
  /**
   * Le nom était codé en dur (« Interface 1 ») : dès la seconde création, le
   * sélecteur affichait deux entrées identiques, indistinguables.
   */
  it("aucune interface : propose « Interface 1 »", () => {
    expect(nextAvailableName([])).toBe("Interface 1");
  });

  it("« Interface 1 » prise : propose « Interface 2 »", () => {
    expect(nextAvailableName([{ nom: "Interface 1" }])).toBe("Interface 2");
  });

  it("plusieurs prises : propose le premier numéro LIBRE", () => {
    expect(
      nextAvailableName([{ nom: "Interface 1" }, { nom: "Interface 2" }])
    ).toBe("Interface 3");
  });

  it("⚠️ un nom libéré est RÉUTILISÉ (premier trou)", () => {
    // « Interface 1 » a été supprimée : le numéro 1 redevient disponible.
    expect(
      nextAvailableName([{ nom: "Interface 2" }, { nom: "Interface 3" }])
    ).toBe("Interface 1");
  });

  it("un nom d'un AUTRE format ne bloque pas la numérotation", () => {
    expect(nextAvailableName([{ nom: "Tableau de bord" }])).toBe("Interface 1");
  });

  it("la comparaison est EXACTE : la casse compte", () => {
    // « interface 1 » ≠ « Interface 1 » : Grist accepte les deux.
    expect(nextAvailableName([{ nom: "interface 1" }])).toBe("Interface 1");
  });

  it("un nom proche mais différent ne bloque pas", () => {
    expect(nextAvailableName([{ nom: "Interface 1 bis" }])).toBe("Interface 1");
    expect(nextAvailableName([{ nom: "Interface 10" }])).toBe("Interface 1");
  });

  it("une liste longue reste correcte", () => {
    const existantes = Array.from({ length: 50 }, (_, i) => ({ nom: `Interface ${i + 1}` }));
    expect(nextAvailableName(existantes)).toBe("Interface 51");
  });
});

// ---------------------------------------------------------------------------
// ⚠️ P6.A.5 — les `problems` deviennent un message lisible pour la barre.
// ---------------------------------------------------------------------------

describe("describeInterfaceProblem — P6.A.5", () => {
  it("décrit une ligne illisible", () => {
    expect(
      describeInterfaceProblem({ kind: "invalid-row", nom: "X", detail: "identifiant illisible" })
    ).toContain("identifiant illisible");
  });

  it("décrit un JSON invalide", () => {
    expect(
      describeInterfaceProblem({ kind: "invalid-json", nom: "X", detail: "Unexpected token" })
    ).toContain("Unexpected token");
  });

  it("décrit une version inconnue", () => {
    expect(
      describeInterfaceProblem({ kind: "unsupported-version", nom: "X", found: 99 })
    ).toContain("99");
  });

  it("décrit un refus de garde AVEC son chemin", () => {
    const message = describeInterfaceProblem({
      kind: "dsl-rejected",
      nom: "X",
      message: "type de composant non autorisé",
      path: "$.ui.items.x.compType",
    });
    expect(message).toContain("garde");
    expect(message).toContain("type de composant non autorisé");
    expect(message).toContain("$.ui.items.x.compType");
  });
});


// ---------------------------------------------------------------------------
// P8 — colonne `Actions` (règles d'écriture)
// ---------------------------------------------------------------------------

/**
 * Forge un format colonnaire SANS la colonne `Actions`, comme une table créée
 * avant P8 : c'est l'état réel des documents existants.
 */
function columnarWithoutActions(rows: Array<Record<string, unknown>>) {
  const keys = ["id", "Nom", "Dsl", "DateModif", "EstParDefaut", "FormatVersion"] as const;
  const raw: Record<string, unknown[]> = {};
  keys.forEach((key) => {
    raw[key] = rows.map((row) => (key in row ? row[key] : null));
  });
  return raw;
}

const VALID_ACTIONS = JSON.stringify({
  events: {
    saveProject: {
      table: "Projects",
      operation: "update",
      record: { kind: "selectedRecord" },
      fields: { ndevis: { component: "requestOwner", property: "value" } },
    },
  },
});

describe("interfacesStore — colonne Actions (P8)", () => {
  it("colonne ABSENTE (table antérieure) : aucune écriture, aucun problème", () => {
    const result = decodeInterfacesTable(columnarWithoutActions([validRow]));
    if (result.status !== "ok") throw new Error(JSON.stringify(result));
    expect(result.interfaces[0].actions).toEqual({ events: {} });
    expect(result.interfaces[0].actionsProblem).toBeNull();
    expect(result.problems).toEqual([]);
  });

  it("cellule vide (null ou chaîne blanche) : aucune écriture, aucun problème", () => {
    for (const value of [null, "", "   "]) {
      const result = decodeInterfacesTable(
        columnarOf([{ ...validRow, Actions: value }])
      );
      if (result.status !== "ok") throw new Error(JSON.stringify(result));
      expect(result.interfaces[0].actions).toEqual({ events: {} });
      expect(result.interfaces[0].actionsProblem).toBeNull();
    }
  });

  it("règles valides : décodées et normalisées", () => {
    const result = decodeInterfacesTable(
      columnarOf([{ ...validRow, Actions: VALID_ACTIONS }])
    );
    if (result.status !== "ok") throw new Error(JSON.stringify(result));
    const event = result.interfaces[0].actions.events.saveProject;
    expect(event.table).toBe("Projects");
    expect(event.operation).toBe("update");
    expect(event.confirm).toBe(true);
    expect(result.interfaces[0].actionsProblem).toBeNull();
  });

  it("JSON invalide : config vide + problème expliqué, la ligne RESTE chargée", () => {
    const result = decodeInterfacesTable(
      columnarOf([{ ...validRow, Actions: "{ pas du json" }])
    );
    if (result.status !== "ok") throw new Error(JSON.stringify(result));
    expect(result.interfaces).toHaveLength(1);
    expect(result.interfaces[0].dsl).toBe(validRow.Dsl);
    expect(result.interfaces[0].actions).toEqual({ events: {} });
    expect(result.interfaces[0].actionsProblem).toContain("JSON invalide");
  });

  it("règles refusées par le schéma : config vide + problème, la ligne RESTE chargée", () => {
    const refused = JSON.stringify({
      events: {
        ecrire: {
          table: "Gristblocks_Interfaces",
          operation: "update",
          record: { kind: "selectedRecord" },
          fields: { a: { component: "c", property: "value" } },
        },
      },
    });
    const result = decodeInterfacesTable(columnarOf([{ ...validRow, Actions: refused }]));
    if (result.status !== "ok") throw new Error(JSON.stringify(result));
    expect(result.interfaces).toHaveLength(1);
    expect(result.interfaces[0].actions).toEqual({ events: {} });
    expect(result.interfaces[0].actionsProblem).toContain("table interne");
  });

  it("colonne de type inattendu (nombre) : config vide + problème", () => {
    const result = decodeInterfacesTable(columnarOf([{ ...validRow, Actions: 42 }]));
    if (result.status !== "ok") throw new Error(JSON.stringify(result));
    expect(result.interfaces[0].actions).toEqual({ events: {} });
    expect(result.interfaces[0].actionsProblem).toContain("doit être une chaîne JSON");
  });

  it("une règle d'écriture invalide ne produit AUCUN problème de ligne", () => {
    // La distinction est structurante : `problems` décrit des lignes
    // inutilisables ; une règle d'écriture refusée est un EFFET désactivé.
    const result = decodeInterfacesTable(
      columnarOf([{ ...validRow, Actions: "{ pas du json" }])
    );
    if (result.status !== "ok") throw new Error(JSON.stringify(result));
    expect(result.problems).toEqual([]);
  });
});
