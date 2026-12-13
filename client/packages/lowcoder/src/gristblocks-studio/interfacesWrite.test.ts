/**
 * GristBlocks — P5.7.5.B : tests de création consentie et de sauvegarde manuelle.
 *
 * ⚠️ Tout est fictif : `docApi` est un **stub en mémoire** (aucun Grist, aucun
 * réseau, aucune donnée réelle), les DSL sont des constantes locales. Le
 * stub reproduit la seule propriété Grist dont le contrat dépend :
 * `applyUserActions` est **atomique** — un lot rejeté n'écrit rien.
 */
import { loadComps } from "comps";
import { DslStore, minimalStudioDsl } from "./dslStore";
import { parseGristWriteConfig, DslGuardError, INTERFACES_TABLE, STORAGE_FORMAT_VERSION, loadInterfaces, GristAction, InterfaceWriteResult, createInterface, deleteInterface, resetInterfacesWriteState, sameDateModif, saveInterface, serializeLiveDsl, serializeWriteActions, setDefaultInterface, setInterfacesTableConsent } from "@gristblocks/grist-bridge";



// La construction d'un `DslStore` exige le registre de composants.
beforeAll(async () => {
  await loadComps();
});

const PLAIN_DSL = {
  ui: { layout: {}, items: {} },
  settings: { title: "Interface de test", themeId: "default-theme-id" },
} as const;

const QUERY_DSL = {
  ui: { layout: {}, items: {} },
  settings: { title: "Interface de test", themeId: "default-theme-id" },
  queries: [
    { compType: "grist", name: "demoRows", id: "q1", comp: {}, triggerType: "automatic" },
  ],
} as const;

const GUARD_QUERIES = { allowQueriesIn: true };

interface StubRow {
  id: number;
  [column: string]: unknown;
}

/**
 * Stub Grist en mémoire. `failApply` rejette TOUT le lot avant d'écrire
 * (atomicité), `dropRetValues` simule une réponse inattendue.
 */
function makeGrist(options?: {
  tables?: readonly string[];
  failApply?: boolean;
  dropRetValues?: boolean;
  /** ⚠️ P8 — table créée AVANT la colonne `Actions` (état des documents existants). */
  withoutActionsColumn?: boolean;
  /** ⚠️ P8 — `AddColumn` refusé par Grist (droits, verrou de schéma). */
  failAddColumn?: boolean;
}) {
  let tables: string[] = options && options.tables ? [...options.tables] : [];
  let failApply = Boolean(options && options.failApply);
  let hasActionsColumn = !(options && options.withoutActionsColumn);
  const failAddColumn = Boolean(options && options.failAddColumn);
  const rows: StubRow[] = [];
  let nextId = 1;
  let applyCalls = 0;
  let lastBatch: readonly GristAction[] = [];

  const api = {
    listTables: async () => [...tables],
    fetchTable: async (tableId: string) => {
      if (tableId !== INTERFACES_TABLE) throw new Error(`table inconnue : ${tableId}`);
      const columns = ["Nom", "Dsl", "DateModif", "EstParDefaut", "FormatVersion"];
      if (hasActionsColumn) columns.push("Actions");
      const raw: Record<string, unknown[]> = { id: rows.map((r) => r.id) };
      columns.forEach((column) => {
        raw[column] = rows.map((r) => (column in r ? r[column] : null));
      });
      return raw;
    },
    applyUserActions: async (actions: readonly GristAction[]) => {
      applyCalls += 1;
      lastBatch = actions;
      if (failApply) throw new Error("écriture refusée par le stub");
      const retValues: unknown[] = [];
      actions.forEach((action) => {
        const [kind, table] = action;
        expect(table).toBe(INTERFACES_TABLE); // jamais une table métier
        if (kind === "AddTable") {
          tables.push(table as string);
        } else if (kind === "AddColumn") {
          if (failAddColumn) throw new Error("modification de schéma refusée");
          if (hasActionsColumn) throw new Error("colonne déjà présente");
          hasActionsColumn = true;
        } else if (kind === "AddRecord") {
          const fields = action[3];
          const row: StubRow = { id: nextId, ...fields };
          rows.push(row);
          retValues.push(row.id);
          nextId += 1;
        } else if (kind === "UpdateRecord") {
          const rowId = action[2];
          const fields = action[3];
          const row = rows.find((r) => r.id === rowId);
          if (!row) throw new Error(`ligne introuvable : ${rowId}`);
          Object.assign(row, fields);
        } else if (kind === "RemoveRecord") {
          const rowId = action[2];
          const index = rows.findIndex((r) => r.id === rowId);
          if (index === -1) throw new Error(`ligne introuvable : ${rowId}`);
          rows.splice(index, 1);
        }
      });
      if (options && options.dropRetValues) return {};
      return { retValues };
    },
  };

  return {
    api,
    applyCallCount: () => applyCalls,
    lastBatch: () => lastBatch,
    rows: () => rows.slice(),
    rowCount: () => rows.length,
    hasTable: () => tables.includes(INTERFACES_TABLE),
    hasActionsColumn: () => hasActionsColumn,
    setFailApply(value: boolean) {
      failApply = value;
    },
    setTableExists(exists: boolean) {
      if (exists && !tables.includes(INTERFACES_TABLE)) tables.push(INTERFACES_TABLE);
      if (!exists) tables = tables.filter((t) => t !== INTERFACES_TABLE);
    },
    /** ⚠️ P6.B — muter le `DateModif` d'une ligne, pour simuler une autre session. */
    setDateModif(rowId: number, value: unknown) {
      const row = rows.find((r) => r.id === rowId);
      if (!row) throw new Error(`ligne introuvable : ${rowId}`);
      row.DateModif = value;
    },
    getRow(rowId: number) {
      return rows.find((r) => r.id === rowId);
    },
  };
}

function consentHooks(granted: boolean | (() => boolean), gesture?: () => number) {
  const ask = jest.fn(async () => (typeof granted === "function" ? granted() : granted));
  let count = 0;
  // ⚠️ Lecture SEULE du compteur de gestes (sémantique Publipostage-Plus) :
  // c'est l'action de la personne qui incrémente, jamais la lecture.
  const g = gesture ?? (() => count);
  return { ask, gesture: g, askCount: () => ask.mock.calls.length };
}

beforeEach(() => {
  resetInterfacesWriteState();
});

describe("interfacesWrite — serializeLiveDsl (le DslStore vivant, et rien d'autre)", () => {
  it("sérialise le DslStore vivant et applique la garde avant écriture", () => {
    const store = new DslStore(minimalStudioDsl);
    const json = serializeLiveDsl(store);
    expect(JSON.parse(json)).toEqual(store.toJsonValue());
    expect(json).not.toContain("\n"); // texte compact, format de stockage
  });

  it("un DSL refusé par la garde lève AVANT toute écriture (aucun contact Grist)", () => {
    const store = new DslStore(QUERY_DSL, GUARD_QUERIES);
    expect(() => serializeLiveDsl(store)).toThrow(DslGuardError); // strict : la Query est refusée
    const ok = serializeLiveDsl(store, GUARD_QUERIES); // même capacité : passe
    expect(JSON.parse(ok).queries).toBeDefined();
  });
});

describe("interfacesWrite — createInterface (création consentie)", () => {
  it("table absente + accord : AddTable puis AddRecord, rowId lu dans retValues, DateModif relue", async () => {
    const grist = makeGrist();
    const hooks = consentHooks(true);
    setInterfacesTableConsent(hooks);
    const result = await createInterface(grist.api, {
      nom: "Interface A",
      dslJson: JSON.stringify(PLAIN_DSL),
      estParDefaut: true,
    });
    expect(result.status).toBe("created");
    if (result.status !== "created") return;
    expect(result.tableCreated).toBe(true);
    expect(result.id).toBeGreaterThan(0);
    expect(result.dateModif).not.toBeNull();
    expect(grist.hasTable()).toBe(true);
    const row = grist.rows()[0];
    expect(row.Nom).toBe("Interface A");
    expect(row.FormatVersion).toBe(STORAGE_FORMAT_VERSION);
    expect(row.EstParDefaut).toBe(true);
    // Un seul lot cohérent : AddTable + AddRecord en un seul applyUserActions.
    expect(grist.applyCallCount()).toBe(1);
  });

  it("SANS hooks de consentement : consent-required, rien n'est créé ni écrit (fail-closed)", async () => {
    const grist = makeGrist();
    const result = await createInterface(grist.api, {
      nom: "X",
      dslJson: JSON.stringify(PLAIN_DSL),
      estParDefaut: false,
    });
    expect(result.status).toBe("consent-required");
    expect(grist.applyCallCount()).toBe(0);
    expect(grist.hasTable()).toBe(false);
  });

  it("refus de consentement : consent-declined, aucune écriture", async () => {
    const grist = makeGrist();
    const hooks = consentHooks(false);
    setInterfacesTableConsent(hooks);
    const result = await createInterface(grist.api, {
      nom: "X",
      dslJson: JSON.stringify(PLAIN_DSL),
      estParDefaut: false,
    });
    expect(result.status).toBe("consent-declined");
    expect(grist.applyCallCount()).toBe(0);
    expect(grist.hasTable()).toBe(false);
  });

  it("refus au même geste : pas de nouvelle question ; un NOUVEAU geste repose la question", async () => {
    const grist = makeGrist();
    let gestures = 0;
    // Lecture seule du compteur : seul le geste de la personne incrémente.
    const hooks = consentHooks(false, () => gestures);
    setInterfacesTableConsent(hooks);
    const input = { nom: "X", dslJson: JSON.stringify(PLAIN_DSL), estParDefaut: false };
    expect((await createInterface(grist.api, input)).status).toBe("consent-declined");
    expect((await createInterface(grist.api, input)).status).toBe("consent-declined");
    expect(hooks.askCount()).toBe(1); // pas de re-question sans nouveau geste
    gestures += 1; // la personne agit (clic, touche)
    expect((await createInterface(grist.api, input)).status).toBe("consent-declined");
    expect(hooks.askCount()).toBe(2); // la question est reposée
    expect(grist.applyCallCount()).toBe(0);
  });

  it("accord vaut pour la session : la création suivante ne repose pas la question", async () => {
    const grist = makeGrist();
    const hooks = consentHooks(true);
    setInterfacesTableConsent(hooks);
    const input = { nom: "A", dslJson: JSON.stringify(PLAIN_DSL), estParDefaut: false };
    await createInterface(grist.api, input);
    const second = await createInterface(grist.api, { ...input, nom: "B" });
    expect(second.status).toBe("created");
    expect(hooks.askCount()).toBe(1);
    expect(grist.rowCount()).toBe(2);
  });

  it("création concurrente : la table apparue pendant la question n'est pas recréée, la ligne va dans l'existante", async () => {
    const grist = makeGrist();
    const hooks = consentHooks(() => {
      grist.setTableExists(true); // une autre fenêtre crée la table pendant la question
      return true;
    });
    setInterfacesTableConsent(hooks);
    const result = await createInterface(grist.api, {
      nom: "X",
      dslJson: JSON.stringify(PLAIN_DSL),
      estParDefaut: false,
    });
    expect(result.status).toBe("created");
    if (result.status !== "created") return;
    expect(result.tableCreated).toBe(false); // PAS de seconde table (pas de `…_2`)
    expect(grist.applyCallCount()).toBe(1);
    expect(grist.lastBatch().some((a) => a[0] === "AddTable")).toBe(false);
    expect(grist.rowCount()).toBe(1);
  });

  it("DSL refusé par la garde : dsl-rejected, AUCUNE écriture, pas même la table", async () => {
    const grist = makeGrist();
    setInterfacesTableConsent(consentHooks(true));
    const result = await createInterface(
      grist.api,
      { nom: "Q", dslJson: JSON.stringify(QUERY_DSL), estParDefaut: false },
      { guardOptions: undefined } // strict : la Query est refusée
    );
    expect(result.status).toBe("dsl-rejected");
    expect(grist.applyCallCount()).toBe(0);
    expect(grist.hasTable()).toBe(false);
  });

  it("échec de l'écriture : access-error et état inchangé (les interfaces stockées restent intactes)", async () => {
    const grist = makeGrist({ tables: [INTERFACES_TABLE], failApply: true });
    setInterfacesTableConsent(consentHooks(true));
    await createInterface(grist.api, {
      nom: "Existante",
      dslJson: JSON.stringify(PLAIN_DSL),
      estParDefaut: false,
    }).catch(() => undefined); // le stub compte quand même l'appel ; la ligne doit être absente
    const before = grist.rowCount();
    const result = await createInterface(grist.api, {
      nom: "Nouvelle",
      dslJson: JSON.stringify(PLAIN_DSL),
      estParDefaut: false,
    });
    expect(result.status).toBe("access-error");
    expect(grist.rowCount()).toBe(before); // aucune écriture partielle
  });

  it("réponse inattendue (sans retValues) : unexpected-response, jamais un succès inventé", async () => {
    const grist = makeGrist({ dropRetValues: true });
    setInterfacesTableConsent(consentHooks(true));
    const result = await createInterface(grist.api, {
      nom: "X",
      dslJson: JSON.stringify(PLAIN_DSL),
      estParDefaut: false,
    });
    expect(result.status).toBe("unexpected-response");
    if (result.status !== "unexpected-response") return;
    expect(result.detail).toContain("retValues");
  });

  it("première interface par défaut : un seul lot AddRecord (rien d'autre à remettre à faux)", async () => {
    const grist = makeGrist();
    setInterfacesTableConsent(consentHooks(true));
    const result = await createInterface(grist.api, {
      nom: "A",
      dslJson: JSON.stringify(PLAIN_DSL),
      estParDefaut: true,
    });
    expect(result.status).toBe("created");
    expect(grist.applyCallCount()).toBe(1);
    // UN seul lot cohérent, table comprise : [AddTable, AddRecord].
    expect(grist.lastBatch()).toHaveLength(2);
    expect(grist.lastBatch()[0][0]).toBe("AddTable");
    expect(grist.lastBatch()[1][0]).toBe("AddRecord");
  });

  it("interface par défaut avec une autre déjà par défaut : AddRecord + UpdateRecord(false) dans LE MÊME LOT", async () => {
    const grist = makeGrist();
    setInterfacesTableConsent(consentHooks(true));
    await createInterface(grist.api, {
      nom: "A",
      dslJson: JSON.stringify(PLAIN_DSL),
      estParDefaut: true,
    });
    const result = await createInterface(grist.api, {
      nom: "B",
      dslJson: JSON.stringify(PLAIN_DSL),
      estParDefaut: true,
    });
    expect(result.status).toBe("created");
    expect(grist.applyCallCount()).toBe(2); // deux enregistrements, deux lots
    const batch = grist.lastBatch();
    expect(batch).toHaveLength(2); // AddRecord + UpdateRecord(false) — un seul lot
    expect(batch[0][0]).toBe("AddRecord");
    expect(batch[1][0]).toBe("UpdateRecord");
    const states = grist.rows().map((r) => r.EstParDefaut);
    expect(states.filter(Boolean)).toHaveLength(1); // un seul défaut à la fin
  });
});

describe("interfacesWrite — saveInterface (sauvegarde manuelle)", () => {
  async function setupWithOneInterface() {
    const grist = makeGrist();
    setInterfacesTableConsent(consentHooks(true));
    await createInterface(grist.api, {
      nom: "Interface A",
      dslJson: JSON.stringify(PLAIN_DSL),
      estParDefaut: true,
    });
    return grist;
  }

  it("mise à jour d'une ligne existante : UN lot, UN UpdateRecord, DateModif relue", async () => {
    const grist = await setupWithOneInterface();
    const id = grist.rows()[0].id;
    const result = await saveInterface(
      grist.api,
      id,
      { nom: "Interface A (modifiée)", dslJson: JSON.stringify(PLAIN_DSL), estParDefaut: true }
    );
    expect(result.status).toBe("saved");
    if (result.status !== "saved") return;
    expect(result.id).toBe(id);
    expect(result.dateModif).not.toBeNull();
    expect(grist.applyCallCount()).toBe(2); // création puis mise à jour
    expect(grist.lastBatch()).toHaveLength(1);
    expect(grist.lastBatch()[0][0]).toBe("UpdateRecord");
    expect(grist.rows()[0].Nom).toBe("Interface A (modifiée)");
  });

  it("un DSL qui devient invalide est refusé : l'interface stockée reste celle d'avant", async () => {
    const grist = await setupWithOneInterface();
    const id = grist.rows()[0].id;
    const before = grist.rows()[0].Dsl;
    const result = await saveInterface(grist.api, id, {
      nom: "Interface A",
      dslJson: "not json",
      estParDefaut: false,
    });
    expect(result.status).toBe("dsl-rejected");
    expect(grist.applyCallCount()).toBe(1); // seule la création a écrit
    expect(grist.rows()[0].Dsl).toBe(before); // contenu préservé, intact
  });

  it("un DSL qui devient incompatible (version) est refusé avant écriture", async () => {
    const grist = await setupWithOneInterface();
    const id = grist.rows()[0].id;
    const result = await saveInterface(grist.api, id, {
      nom: "Q",
      dslJson: JSON.stringify(QUERY_DSL),
      estParDefaut: false,
    }); // strict : la Query est refusée ici
    expect(result.status).toBe("dsl-rejected");
    expect(grist.rows()[0].Nom).toBe("Interface A"); // rien n'a bougé
  });

  it("table absente : table-missing, AUCUNE création silencieuse, aucune écriture", async () => {
    const grist = makeGrist(); // aucune table, aucun consentement posé
    const result = await saveInterface(
      grist.api,
      1,
      { nom: "X", dslJson: JSON.stringify(PLAIN_DSL), estParDefaut: false }
    );
    expect(result.status).toBe("table-missing");
    expect(grist.applyCallCount()).toBe(0);
    expect(grist.hasTable()).toBe(false);
  });

  it("ligne introuvable (supprimée ailleurs) : row-missing, aucune écriture", async () => {
    const grist = await setupWithOneInterface();
    const result = await saveInterface(
      grist.api,
      9999,
      { nom: "X", dslJson: JSON.stringify(PLAIN_DSL), estParDefaut: false }
    );
    expect(result.status).toBe("row-missing");
    if (result.status !== "row-missing") return;
    expect(result.id).toBe(9999);
    expect(grist.applyCallCount()).toBe(1); // seule la création initiale a écrit
  });

  it("échec de l'écriture : access-error, l'interface déjà stockée reste intacte", async () => {
    const grist = await setupWithOneInterface(); // la table et une interface existent
    const id = grist.rows()[0].id;
    const dslBefore = grist.rows()[0].Dsl;
    grist.setFailApply(true); // l'écriture suivante est rejetée
    const result = await saveInterface(
      grist.api,
      id,
      { nom: "X", dslJson: JSON.stringify(PLAIN_DSL), estParDefaut: false }
    );
    expect(result.status).toBe("access-error");
    expect(grist.applyCallCount()).toBe(2); // création puis tentative rejetée
    expect(grist.rows()).toHaveLength(1); // rien n'a été écrit, rien n'a disparu
    expect(grist.rows()[0].Dsl).toBe(dslBefore); // contenu préservé
    const read = await loadInterfaces(grist.api);
    if (read.status !== "ok") throw new Error(JSON.stringify(read));
    expect(read.interfaces).toHaveLength(1); // la lecture reste utilisable après l'échec
    expect(read.interfaces[0].nom).toBe("Interface A");
  });

  it("le passage d'un défaut à l'autre tient dans un seul lot et laisse UN seul défaut", async () => {
    const grist = await setupWithOneInterface();
    const firstId = grist.rows()[0].id;
    await createInterface(grist.api, {
      nom: "B",
      dslJson: JSON.stringify(PLAIN_DSL),
      estParDefaut: false,
    });
    const secondId = grist.rows()[1].id;
    const result = await saveInterface(
      grist.api,
      secondId,
      { nom: "B", dslJson: JSON.stringify(PLAIN_DSL), estParDefaut: true }
    );
    expect(result.status).toBe("saved");
    expect(grist.applyCallCount()).toBe(3); // création A, création B, save B
    expect(grist.lastBatch()).toHaveLength(2); // UpdateRecord(B) + UpdateRecord(A,false)
    const defaults = grist.rows().filter((r) => r.EstParDefaut === true);
    expect(defaults).toHaveLength(1);
    expect(defaults[0].id).toBe(secondId);
  });
});

describe("interfacesWrite — absence de sauvegarde automatique", () => {
  it("la lecture n'écrit JAMAIS : loadInterfaces répété ne déclenche aucun applyUserActions", async () => {
    const grist = makeGrist({ tables: [INTERFACES_TABLE] });
    await loadInterfaces(grist.api);
    await loadInterfaces(grist.api);
    await loadInterfaces(grist.api);
    expect(grist.applyCallCount()).toBe(0);
    expect(grist.rowCount()).toBe(0);
  });

  it("le module n'expose aucun mécanisme périodique : un save est strictement un appel explicite", async () => {
    const grist = makeGrist();
    setInterfacesTableConsent(consentHooks(true));
    await createInterface(grist.api, {
      nom: "A",
      dslJson: JSON.stringify(PLAIN_DSL),
      estParDefaut: false,
    });
    // Sans nouvel appel explicite, plus rien n'écrit — le compte est stable.
    expect(grist.applyCallCount()).toBe(1);
    await new Promise((resolve) => setTimeout(resolve, 30));
    expect(grist.applyCallCount()).toBe(1);
    expect(grist.rowCount()).toBe(1);
  });
});

describe("interfacesWrite — typage des résultats (aucun repli silencieux)", () => {
  it("chaque issue non-autorisée est un statut distinct, jamais un succès déguisé", async () => {
    const grist = makeGrist();
    setInterfacesTableConsent(consentHooks(false));
    const outcomes: Array<InterfaceWriteResult["status"]> = [];
    outcomes.push((await createInterface(grist.api, {
      nom: "X",
      dslJson: JSON.stringify(PLAIN_DSL),
      estParDefaut: false,
    })).status);
    outcomes.push((await createInterface(grist.api, {
      nom: "X",
      dslJson: "not json",
      estParDefaut: false,
    })).status);
    outcomes.push((await saveInterface(grist.api, 1, {
      nom: "X",
      dslJson: JSON.stringify(PLAIN_DSL),
      estParDefaut: false,
    })).status);
    expect(outcomes).toEqual(["consent-declined", "dsl-rejected", "table-missing"]);
    expect(grist.applyCallCount()).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// ⚠️ NON-RÉGRESSION — le DSL stocké doit être RELU avec les options du garde
// ---------------------------------------------------------------------------

describe("interfacesWrite — relecture avec les capacités de l'appelant", () => {
  /**
   * Le défaut corrigé : `readInterfacesOrNull` appelait `loadInterfaces` SANS
   * `guardOptions`. Or `decodeRow` valide chaque DSL stocké par
   * `assertDslAllowed` (`interfacesStore.ts:288`), et tout DSL contenant
   * `queries` exige `allowQueriesIn`.
   *
   * Conséquence observée : une interface créée par « Créer une interface »
   * devenait INTROUVABLE à l'enregistrement suivant. Le garde rejetait son
   * propre DSL, la ligne était écartée, et le message annonçait « L'interface
   * n'existe plus dans le document » alors qu'elle était intacte.
   */
  it("⚠️ créer puis ENREGISTRER une interface contenant une Query : succès", async () => {
    const grist = makeGrist();
    setInterfacesTableConsent(consentHooks(true));

    // 1. Création avec un DSL qui contient `queries`.
    const created = await createInterface(
      grist.api,
      {
        nom: "Avec Query",
        dslJson: JSON.stringify(QUERY_DSL),
        estParDefaut: true,
      },
      { guardOptions: GUARD_QUERIES }
    );
    expect(created.status).toBe("created");
    if (created.status !== "created") return;

    // 2. Enregistrement de la MÊME interface : c'est ici que `row-missing`
    //    survenait, parce que la relecture refusait le DSL qu'elle venait
    //    d'écrire.
    const saved = await saveInterface(
      grist.api,
      created.id,
      {
        nom: "Avec Query (modifiée)",
        dslJson: JSON.stringify(QUERY_DSL),
        estParDefaut: true,
      },
      { guardOptions: GUARD_QUERIES }
    );
    expect(saved.status).toBe("saved");
    expect(grist.rows()[0].Nom).toBe("Avec Query (modifiée)");
  });

  it("⚠️ SANS les options, la relecture refuse le DSL — c'est la cause du défaut", async () => {
    const grist = makeGrist();
    setInterfacesTableConsent(consentHooks(true));

    const created = await createInterface(
      grist.api,
      { nom: "Avec Query", dslJson: JSON.stringify(QUERY_DSL), estParDefaut: true },
      { guardOptions: GUARD_QUERIES }
    );
    expect(created.status).toBe("created");
    if (created.status !== "created") return;

    // Enregistrement SANS les capacités : le DSL stocké est refusé, la ligne
    // est écartée, et l'écriture ne trouve plus sa cible.
    const saved = await saveInterface(grist.api, created.id, {
      nom: "Avec Query (modifiée)",
      dslJson: JSON.stringify(QUERY_DSL),
      estParDefaut: true,
    });
    // On ne fige PAS le statut exact (row-missing aujourd'hui) : ce qui compte
    // est qu'il n'y ait PAS de sauvegarde silencieuse.
    expect(saved.status).not.toBe("saved");
  });

  it("un DSL SANS Query reste relisible sans aucune capacité", async () => {
    const grist = makeGrist();
    setInterfacesTableConsent(consentHooks(true));

    const created = await createInterface(grist.api, {
      nom: "Simple",
      dslJson: JSON.stringify(PLAIN_DSL),
      estParDefaut: true,
    });
    expect(created.status).toBe("created");
    if (created.status !== "created") return;

    const saved = await saveInterface(grist.api, created.id, {
      nom: "Simple (modifiée)",
      dslJson: JSON.stringify(PLAIN_DSL),
      estParDefaut: true,
    });
    expect(saved.status).toBe("saved");
  });
});

// ===========================================================================
// ⚠️ P6.B — cycle de vie : suppression, modèle par défaut, conflit DateModif
// ===========================================================================

/** Crée une interface et rend son rowId (table déjà consentie). */
async function seedInterface(
  grist: ReturnType<typeof makeGrist>,
  nom: string,
  estParDefaut = false,
  dslJson = JSON.stringify(PLAIN_DSL)
): Promise<number> {
  setInterfacesTableConsent(consentHooks(true));
  const result = await createInterface(grist.api, { nom, dslJson, estParDefaut });
  if (result.status !== "created") throw new Error(`création impossible : ${result.status}`);
  return result.id;
}

describe("interfacesWrite — deleteInterface", () => {
  it("supprime la ligne : une seule action RemoveRecord, aucune autre table", async () => {
    const grist = makeGrist({ tables: [INTERFACES_TABLE] });
    const id = await seedInterface(grist, "À supprimer");
    const before = grist.applyCallCount();

    const result = await deleteInterface(grist.api, id);
    expect(result).toEqual({ status: "deleted", id });
    expect(grist.rowCount()).toBe(0);
    expect(grist.applyCallCount()).toBe(before + 1);
    const batch = grist.lastBatch();
    expect(batch).toHaveLength(1);
    expect(batch[0]).toEqual(["RemoveRecord", INTERFACES_TABLE, id]);
  });

  it("table absente → table-missing, sans écriture", async () => {
    const grist = makeGrist();
    const result = await deleteInterface(grist.api, 1);
    expect(result.status).toBe("table-missing");
    expect(grist.applyCallCount()).toBe(0);
  });

  it("ligne absente → row-missing, sans écriture", async () => {
    const grist = makeGrist({ tables: [INTERFACES_TABLE] });
    await seedInterface(grist, "A");
    const before = grist.applyCallCount();
    const result = await deleteInterface(grist.api, 999);
    expect(result.status).toBe("row-missing");
    expect(grist.applyCallCount()).toBe(before);
  });

  it("⚠️ une ligne au DSL REFUSÉ reste supprimable (lecture sans la garde)", async () => {
    const grist = makeGrist({ tables: [INTERFACES_TABLE] });
    const id = await seedInterface(grist, "Saine");
    // Une seconde ligne, écrite hors garde : DSL avec expression refusée en strict.
    grist.api.applyUserActions([
      ["AddRecord", INTERFACES_TABLE, null, {
        Nom: "Cassée",
        Dsl: JSON.stringify({ ui: { layout: {}, items: {} }, settings: { title: "{{ x }}" } }),
        DateModif: "2026-01-01T00:00:00.000Z",
        EstParDefaut: false,
        FormatVersion: 1,
      }],
    ]);
    const brokenId = grist.rows().find((r) => r.Nom === "Cassée")!.id;
    expect(brokenId).not.toBe(id);
    // La garde stricte ne la voit pas…
    const read = await loadInterfaces(grist.api);
    expect(read.status).toBe("ok");
    if (read.status === "ok") {
      expect(read.interfaces.map((i) => i.nom)).toEqual(["Saine"]);
      expect(read.problems).toHaveLength(1);
    }
    // …mais elle est supprimable.
    const result = await deleteInterface(grist.api, brokenId);
    expect(result).toEqual({ status: "deleted", id: brokenId });
    expect(grist.rows().map((r) => r.Nom)).toEqual(["Saine"]);
  });

  it("échec d'écriture → access-error, ligne intacte", async () => {
    const grist = makeGrist({ tables: [INTERFACES_TABLE] });
    const id = await seedInterface(grist, "A");
    grist.setFailApply(true);
    const result = await deleteInterface(grist.api, id);
    expect(result.status).toBe("access-error");
    expect(grist.rowCount()).toBe(1);
  });
});

describe("interfacesWrite — setDefaultInterface", () => {
  it("un seul lot : cible à vrai, toutes les autres à faux, DateModif intact", async () => {
    const grist = makeGrist({ tables: [INTERFACES_TABLE] });
    const a = await seedInterface(grist, "A", true);
    const b = await seedInterface(grist, "B");
    const c = await seedInterface(grist, "C", true);
    const dateA = grist.getRow(a)!.DateModif;

    const result = await setDefaultInterface(grist.api, b);
    expect(result).toEqual({ status: "default-set", id: b });
    expect(grist.rows().filter((r) => r.EstParDefaut === true).map((r) => r.id)).toEqual([b]);
    // ⚠️ Choisir un défaut ne touche PAS au contenu → DateModif inchangé.
    expect(grist.getRow(a)!.DateModif).toBe(dateA);
    const batch = grist.lastBatch();
    expect(batch.every((action) => action[0] === "UpdateRecord")).toBe(true);
    /*
      ⚠️ `createInterface(..., estParDefaut: true)` remet déjà les autres à
      faux : après les semis, seul C est encore par défaut. Le lot contient donc
      C → false et B → true (A est déjà à false, rien à corriger).
    */
    expect(batch).toHaveLength(2);
    expect(batch).toContainEqual(["UpdateRecord", INTERFACES_TABLE, b, { EstParDefaut: true }]);
    expect(batch).toContainEqual(["UpdateRecord", INTERFACES_TABLE, c, { EstParDefaut: false }]);
  });

  it("row-missing et table-missing sont explicites, sans écriture", async () => {
    const vide = makeGrist();
    expect((await setDefaultInterface(vide.api, 1)).status).toBe("table-missing");
    const grist = makeGrist({ tables: [INTERFACES_TABLE] });
    await seedInterface(grist, "A");
    const before = grist.applyCallCount();
    expect((await setDefaultInterface(grist.api, 999)).status).toBe("row-missing");
    expect(grist.applyCallCount()).toBe(before);
  });
});

describe("interfacesWrite — conflit DateModif", () => {
  it("sameDateModif : secondes Grist ≡ ISO, null ignoré", () => {
    expect(sameDateModif(1767225600, "2026-01-01T00:00:00.000Z")).toBe(true);
    expect(sameDateModif(1767225600000, 1767225600)).toBe(true);
    expect(sameDateModif(1767225600, 1767225601)).toBe(false);
    expect(sameDateModif(null, null)).toBe(true);
    expect(sameDateModif(null, 1767225600)).toBe(false);
    expect(sameDateModif(undefined, 1767225600)).toBe(false);
  });

  it("⭐ une ligne modifiée depuis la lecture est REFUSÉE, sans écriture", async () => {
    const grist = makeGrist({ tables: [INTERFACES_TABLE] });
    const id = await seedInterface(grist, "A");
    const lue = grist.getRow(id)!.DateModif;
    // Une « autre session » enregistre entre-temps.
    grist.setDateModif(id, "2027-01-01T00:00:00.000Z");
    const before = grist.applyCallCount();

    const result = await saveInterface(
      grist.api,
      id,
      { nom: "A", dslJson: JSON.stringify(PLAIN_DSL), estParDefaut: false },
      { expectedDateModif: lue as string }
    );
    expect(result.status).toBe("conflict");
    if (result.status === "conflict") {
      expect(result.currentDateModif).toBe("2027-01-01T00:00:00.000Z");
    }
    expect(grist.applyCallCount()).toBe(before); // rien écrit
    expect(grist.getRow(id)!.DateModif).toBe("2027-01-01T00:00:00.000Z");
  });

  it("date attendue identique → écriture normale", async () => {
    const grist = makeGrist({ tables: [INTERFACES_TABLE] });
    const id = await seedInterface(grist, "A");
    const lue = grist.getRow(id)!.DateModif;
    const result = await saveInterface(
      grist.api,
      id,
      { nom: "A2", dslJson: JSON.stringify(PLAIN_DSL), estParDefaut: false },
      { expectedDateModif: lue as string }
    );
    expect(result.status).toBe("saved");
    expect(grist.getRow(id)!.Nom).toBe("A2");
  });

  it("`force` écrit malgré la divergence (choix explicite de la personne)", async () => {
    const grist = makeGrist({ tables: [INTERFACES_TABLE] });
    const id = await seedInterface(grist, "A");
    grist.setDateModif(id, "2027-01-01T00:00:00.000Z");
    const result = await saveInterface(
      grist.api,
      id,
      { nom: "Écrasée", dslJson: JSON.stringify(PLAIN_DSL), estParDefaut: false },
      { expectedDateModif: "2020-01-01T00:00:00.000Z", force: true }
    );
    expect(result.status).toBe("saved");
    expect(grist.getRow(id)!.Nom).toBe("Écrasée");
  });

  it("sans date attendue : pas de vérification (compatibilité)", async () => {
    const grist = makeGrist({ tables: [INTERFACES_TABLE] });
    const id = await seedInterface(grist, "A");
    grist.setDateModif(id, "2027-01-01T00:00:00.000Z");
    const result = await saveInterface(grist.api, id, {
      nom: "A2",
      dslJson: JSON.stringify(PLAIN_DSL),
      estParDefaut: false,
    });
    expect(result.status).toBe("saved");
  });
});


// ---------------------------------------------------------------------------
// P8 — règles d'écriture persistées (colonne `Actions`)
// ---------------------------------------------------------------------------

const WRITE_ACTIONS = {
  events: {
    saveProject: {
      table: "Projects",
      operation: "update",
      record: { kind: "selectedRecord" },
      fields: { ndevis: { component: "requestOwner", property: "value" } },
    },
  },
};
const WRITE_ACTIONS_JSON = JSON.stringify(WRITE_ACTIONS);

describe("interfacesWrite — persistance des règles d'écriture (P8)", () => {
  it("création AVEC règles sur une table antérieure : AddColumn puis AddRecord", async () => {
    setInterfacesTableConsent(consentHooks(true));
    const grist = makeGrist({ withoutActionsColumn: true });
    grist.setTableExists(true);

    const result = await createInterface(grist.api, {
      nom: "A",
      dslJson: JSON.stringify(PLAIN_DSL),
      estParDefaut: false,
      actionsJson: WRITE_ACTIONS_JSON,
    });

    expect(result.status).toBe("created");
    expect(grist.hasActionsColumn()).toBe(true);
    expect(grist.getRow(1)?.Actions).toBe(WRITE_ACTIONS_JSON);
    // Deux étapes, deux responsabilités : schéma puis ligne.
    expect(grist.applyCallCount()).toBe(2);
    expect(grist.lastBatch().map((action) => action[0])).toEqual(["AddRecord"]);
  });

  it("création AVEC règles quand le lot crée la table : AUCUN AddColumn séparé", async () => {
    setInterfacesTableConsent(consentHooks(true));
    const grist = makeGrist();

    const result = await createInterface(grist.api, {
      nom: "A",
      dslJson: JSON.stringify(PLAIN_DSL),
      estParDefaut: false,
      actionsJson: WRITE_ACTIONS_JSON,
    });

    expect(result.status).toBe("created");
    expect(grist.applyCallCount()).toBe(1);
    const [addTable] = grist.lastBatch();
    expect(addTable[0]).toBe("AddTable");
    if (addTable[0] === "AddTable") {
      expect(addTable[2].some((column) => column.id === "Actions")).toBe(true);
    }
  });

  it("création SANS règles : la ligne ne porte pas la colonne Actions", async () => {
    setInterfacesTableConsent(consentHooks(true));
    const grist = makeGrist();
    await createInterface(grist.api, {
      nom: "A",
      dslJson: JSON.stringify(PLAIN_DSL),
      estParDefaut: false,
    });
    expect(Object.prototype.hasOwnProperty.call(grist.getRow(1), "Actions")).toBe(false);
  });

  it("mise à jour AVEC règles : UpdateRecord porte Actions", async () => {
    setInterfacesTableConsent(consentHooks(true));
    const grist = makeGrist({ withoutActionsColumn: true });
    grist.setTableExists(true);
    await createInterface(grist.api, {
      nom: "A",
      dslJson: JSON.stringify(PLAIN_DSL),
      estParDefaut: false,
    });

    const result = await saveInterface(grist.api, 1, {
      nom: "A",
      dslJson: JSON.stringify(PLAIN_DSL),
      estParDefaut: false,
      actionsJson: WRITE_ACTIONS_JSON,
    });

    expect(result.status).toBe("saved");
    expect(grist.hasActionsColumn()).toBe(true);
    expect(grist.getRow(1)?.Actions).toBe(WRITE_ACTIONS_JSON);
  });

  it("⭐ mise à jour SANS règles : la clé Actions est ABSENTE du lot (conservation)", async () => {
    // Régression interdite : un enregistrement qui ne parle pas d'écriture ne
    // doit jamais effacer une configuration existante.
    setInterfacesTableConsent(consentHooks(true));
    const grist = makeGrist();
    grist.setTableExists(true);
    await createInterface(grist.api, {
      nom: "A",
      dslJson: JSON.stringify(PLAIN_DSL),
      estParDefaut: false,
      actionsJson: WRITE_ACTIONS_JSON,
    });

    await saveInterface(grist.api, 1, {
      nom: "A modifiée",
      dslJson: JSON.stringify(PLAIN_DSL),
      estParDefaut: false,
    });

    const update = grist.lastBatch().find((action) => action[0] === "UpdateRecord");
    expect(update).toBeDefined();
    if (update && update[0] === "UpdateRecord") {
      expect(Object.prototype.hasOwnProperty.call(update[3], "Actions")).toBe(false);
    }
    expect(grist.getRow(1)?.Actions).toBe(WRITE_ACTIONS_JSON);
  });

  it("règles invalides : actions-rejected, AUCUNE écriture", async () => {
    setInterfacesTableConsent(consentHooks(true));
    const grist = makeGrist();
    grist.setTableExists(true);

    const result = await createInterface(grist.api, {
      nom: "A",
      dslJson: JSON.stringify(PLAIN_DSL),
      estParDefaut: false,
      actionsJson: JSON.stringify({
        events: {
          ecrire: {
            table: "Gristblocks_Interfaces",
            operation: "update",
            record: { kind: "selectedRecord" },
            fields: { a: { component: "c", property: "value" } },
          },
        },
      }),
    });

    expect(result.status).toBe("actions-rejected");
    if (result.status === "actions-rejected") {
      expect(result.message).toContain("table interne");
    }
    expect(grist.applyCallCount()).toBe(0);
  });

  it("JSON d'écriture illisible : actions-rejected, AUCUNE écriture", async () => {
    setInterfacesTableConsent(consentHooks(true));
    const grist = makeGrist();
    grist.setTableExists(true);

    const result = await saveInterface(grist.api, 1, {
      nom: "A",
      dslJson: JSON.stringify(PLAIN_DSL),
      estParDefaut: false,
      actionsJson: "{ pas du json",
    });
    expect(result.status).toBe("actions-rejected");
    expect(grist.applyCallCount()).toBe(0);
  });

  it("échec du AddColumn : access-error, aucune ligne écrite", async () => {
    setInterfacesTableConsent(consentHooks(true));
    const grist = makeGrist({ withoutActionsColumn: true, failAddColumn: true });
    grist.setTableExists(true);

    const result = await createInterface(grist.api, {
      nom: "A",
      dslJson: JSON.stringify(PLAIN_DSL),
      estParDefaut: false,
      actionsJson: WRITE_ACTIONS_JSON,
    });

    expect(result.status).toBe("access-error");
    expect(grist.rowCount()).toBe(0);
  });
});

describe("serializeWriteActions", () => {
  it("sérialise une configuration valide en JSON compact", () => {
    const json = serializeWriteActions(parseGristWriteConfig(WRITE_ACTIONS));
    expect(JSON.parse(json).events.saveProject.table).toBe("Projects");
    expect(json).not.toContain("\n");
  });

  it("lève sur une cible interne, même si la config a été fabriquée à la main", () => {
    // Le schéma refuse `Gristblocks_Interfaces` ; ici on court-circuite la
    // validation d'entrée pour vérifier la défense en profondeur de la
    // sérialisation — un appelant ne doit jamais pouvoir écrire une règle
    // invalide, même en construisant l'objet lui-même.
    const forgee = {
      events: {
        e: {
          table: "Gristblocks_Interfaces",
          operation: "update",
          record: { kind: "selectedRecord" },
          fields: { a: { component: "c", property: "value" } },
          confirm: true,
        },
      },
    } as unknown as Parameters<typeof serializeWriteActions>[0];

    expect(() => serializeWriteActions(forgee)).toThrow();
  });
});
