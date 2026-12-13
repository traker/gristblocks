/**
 * GristBlocks — P8 : exécution d'un événement d'écriture (`gristWriteRunner`).
 *
 * Toutes les dépendances sont injectées : aucun navigateur, aucun SDK Grist.
 * La sélection est amorcée via le registre partagé de `dataSource` (comme en
 * production), pour ne pas tester un raccordement qui n'existe pas.
 */
jest.mock("rehype-raw", () => ({ __esModule: true, default: (o: unknown) => o }), {
  virtual: true,
});

import {
  __resetGristSubscriptionForTests,
  subscribeToSelection,
} from "./dataSource";
import { parseGristWriteConfig, type GristWriteConfig } from "./gristWriteSchema";
import {
  createGristWriteRunner,
  type WriteConfirmation,
  type WriteRunnerOutcome,
} from "./gristWriteRunner";

type AnyWin = Record<string, unknown>;
const win = () => window as unknown as AnyWin;

// ---------------------------------------------------------------------------
// Outils
// ---------------------------------------------------------------------------

/**
 * Amorce la sélection courante par le chemin RÉEL (onRecord → registre).
 *
 * ⚠️ Le faux SDK est installé UNE fois par test : `dataSource` ne pose qu'un
 * abonnement pour tout le module, donc un second SDK ne serait jamais écouté.
 * C'est précisément le comportement qu'on veut vérifier ailleurs.
 */
let pushSelection: ((record: unknown) => void) | null = null;

function installSelectionSdk(): void {
  const callbacks: Array<(value: unknown) => void> = [];
  win().grist = {
    onRecords: () => undefined,
    onRecord: (cb: (value: unknown) => void) => {
      callbacks.push(cb);
      return undefined;
    },
  };
  subscribeToSelection(() => undefined); // force l'abonnement unique
  pushSelection = (record) => callbacks.forEach((cb) => cb(record));
}

function selectRecord(record: unknown): void {
  if (!pushSelection) installSelectionSdk();
  pushSelection?.(record);
}

/** Arbre de composants simulé : `items` → `name` / `children.value`. */
function fakeRoot(values: Record<string, unknown>) {
  const items: Record<string, unknown> = {};
  Object.entries(values).forEach(([name, value], index) => {
    items[`k${index}`] = {
      children: {
        name: { getView: () => name },
        comp: { children: { value: { getView: () => ({ value }) } } },
      },
    };
  });
  return { children: { ui: { getAllCompItems: () => items } } };
}

const UPDATE_CONFIG: GristWriteConfig = parseGristWriteConfig({
  events: {
    saveProject: {
      table: "Projects",
      operation: "update",
      record: { kind: "selectedRecord" },
      fields: { ndevis: { component: "requestOwner", property: "value" } },
    },
    createProject: {
      table: "Projects",
      operation: "create",
      fields: { ndevis: { component: "requestOwner", property: "value" } },
    },
  },
});

/** `docApi` simulé qui enregistre les lots. */
function makeDocApi(options?: { fail?: Error; pending?: Promise<void> }) {
  const batches: unknown[] = [];
  return {
    batches,
    api: {
      applyUserActions: async (actions: readonly unknown[]) => {
        if (options?.pending) await options.pending;
        if (options?.fail) throw options.fail;
        batches.push(actions);
        return [42];
      },
    },
  };
}

function runner(overrides: Partial<Parameters<typeof createGristWriteRunner>[0]> = {}) {
  const outcomes: WriteRunnerOutcome[] = [];
  const confirmations: WriteConfirmation[] = [];
  let written = 0;

  const runner = createGristWriteRunner({
    getConfig: () => UPDATE_CONFIG,
    getRoot: () => fakeRoot({ requestOwner: "Maya" }),
    docApi: makeDocApi().api,
    confirm: async (spec) => {
      confirmations.push(spec);
      return true;
    },
    onOutcome: (outcome) => outcomes.push(outcome),
    onWritten: () => {
      written += 1;
    },
    ...overrides,
  });

  return {
    runner,
    outcomes,
    confirmations,
    written: () => written,
    lastOutcome: () => outcomes[outcomes.length - 1],
  };
}

beforeEach(() => {
  __resetGristSubscriptionForTests();
  delete win().grist;
  pushSelection = null;
});

afterEach(() => {
  __resetGristSubscriptionForTests();
  delete win().grist;
});

// ---------------------------------------------------------------------------
// Refus avant toute écriture
// ---------------------------------------------------------------------------

describe("gristWriteRunner — refus", () => {
  test("événement inconnu : refusé, aucune écriture, issue publiée", async () => {
    const doc = makeDocApi();
    const r = runner({ docApi: doc.api });

    const outcome = await r.runner.handle("inexistant");

    expect(outcome.status).toBe("refused");
    if (outcome.status === "refused") expect(outcome.message).toContain("Aucune règle");
    expect(doc.batches).toHaveLength(0);
    expect(r.outcomes).toHaveLength(1);
  });

  test("source `row` : refusée en v1, avec un message explicite", async () => {
    const config = parseGristWriteConfig({
      events: {
        saveProject: {
          table: "Projects",
          operation: "update",
          record: { kind: "row", query: "q1" },
          fields: { ndevis: { component: "requestOwner", property: "value" } },
        },
      },
    });
    const doc = makeDocApi();
    const r = runner({ getConfig: () => config, docApi: doc.api });

    const outcome = await r.runner.handle("saveProject");
    expect(outcome.status).toBe("refused");
    if (outcome.status === "refused") expect(outcome.message).toContain("row");
    expect(doc.batches).toHaveLength(0);
  });

  test("mise à jour sans ligne sélectionnée : refusée", async () => {
    const doc = makeDocApi();
    const r = runner({ docApi: doc.api });

    const outcome = await r.runner.handle("saveProject");
    expect(outcome.status).toBe("refused");
    if (outcome.status === "refused") {
      expect(outcome.message).toContain("sélectionnée");
    }
    expect(doc.batches).toHaveLength(0);
  });

  test("composant introuvable : refusé, jamais une valeur vide écrite", async () => {
    selectRecord({ id: 12 });
    const doc = makeDocApi();
    const r = runner({ docApi: doc.api, getRoot: () => fakeRoot({}) });

    const outcome = await r.runner.handle("saveProject");
    expect(outcome.status).toBe("refused");
    if (outcome.status === "refused") expect(outcome.message).toContain("requestOwner");
    expect(doc.batches).toHaveLength(0);
  });

  test("sans dialogue de confirmation : écriture REFUSÉE (fail-closed)", async () => {
    selectRecord({ id: 12 });
    const doc = makeDocApi();
    const r = runner({ docApi: doc.api, confirm: undefined });

    const outcome = await r.runner.handle("saveProject");
    expect(outcome.status).toBe("refused");
    if (outcome.status === "refused") {
      expect(outcome.message).toContain("Confirmation indisponible");
    }
    expect(doc.batches).toHaveLength(0);
  });

  test("confirmation refusée : rien n'est écrit", async () => {
    selectRecord({ id: 12 });
    const doc = makeDocApi();
    const r = runner({ docApi: doc.api, confirm: async () => false });

    const outcome = await r.runner.handle("saveProject");
    expect(outcome.status).toBe("cancelled");
    expect(doc.batches).toHaveLength(0);
    expect(r.written()).toBe(0);
  });
});

// ---------------------------------------------------------------------------
// Chemins nominaux
// ---------------------------------------------------------------------------

describe("gristWriteRunner — écriture", () => {
  test("mise à jour : action exacte, confirmation du diff, issue ok", async () => {
    selectRecord({ id: 12, nom: "Chantier" });
    const doc = makeDocApi();
    const r = runner({ docApi: doc.api });

    const outcome = await r.runner.handle("saveProject");

    expect(outcome).toEqual({
      status: "ok",
      event: "saveProject",
      table: "Projects",
      recordId: 12,
    });
    expect(doc.batches).toEqual([
      [["UpdateRecord", "Projects", 12, { ndevis: "Maya" }]],
    ]);
    // La confirmation reçoit bien le DIFF à montrer, pas une chaîne opaque.
    expect(r.confirmations).toHaveLength(1);
    expect(r.confirmations[0].fields).toEqual({ ndevis: "Maya" });
    expect(r.confirmations[0].recordId).toBe(12);
    expect(r.written()).toBe(1);
    expect(r.lastOutcome()?.status).toBe("ok");
  });

  test("création : AddRecord, aucune ligne exigée, recordId rendu", async () => {
    const doc = makeDocApi();
    const r = runner({ docApi: doc.api });

    // Aucun enregistrement sélectionné : une création n'en a pas besoin.
    const outcome = await r.runner.handle("createProject");

    expect(outcome.status).toBe("ok");
    expect(doc.batches).toEqual([[["AddRecord", "Projects", null, { ndevis: "Maya" }]]]);
  });

  test("`confirm: false` dans la règle : pas de dialogue, écriture directe", async () => {
    const config = parseGristWriteConfig({
      events: {
        saveProject: {
          table: "Projects",
          operation: "update",
          record: { kind: "selectedRecord" },
          fields: { ndevis: { component: "requestOwner", property: "value" } },
          confirm: false,
        },
      },
    });
    selectRecord({ id: 3 });
    const doc = makeDocApi();
    const r = runner({ getConfig: () => config, docApi: doc.api, confirm: undefined });

    const outcome = await r.runner.handle("saveProject");
    expect(outcome.status).toBe("ok");
    expect(doc.batches).toHaveLength(1);
  });

  test("l'id de ligne vient de la SÉLECTION COURANTE, pas d'une capture", async () => {
    const doc = makeDocApi();
    const r = runner({ docApi: doc.api });

    selectRecord({ id: 5 });
    await r.runner.handle("saveProject");
    selectRecord({ id: 6 });
    await r.runner.handle("saveProject");

    expect(doc.batches[0]).toEqual([["UpdateRecord", "Projects", 5, { ndevis: "Maya" }]]);
    expect(doc.batches[1]).toEqual([["UpdateRecord", "Projects", 6, { ndevis: "Maya" }]]);
  });
});

// ---------------------------------------------------------------------------
// Échecs d'écriture
// ---------------------------------------------------------------------------

describe("gristWriteRunner — échecs", () => {
  test("droits insuffisants : message dédié, pas d'exception", async () => {
    selectRecord({ id: 12 });
    const doc = makeDocApi({ fail: new Error("You do not have permission") });
    const r = runner({ docApi: doc.api });

    const outcome = await r.runner.handle("saveProject");
    expect(outcome.status).toBe("failed");
    if (outcome.status === "failed") {
      expect(outcome.message).toContain("Droits insuffisants");
    }
    expect(r.written()).toBe(0);
  });

  test("API absente (hors widget) : échec explicite", async () => {
    selectRecord({ id: 12 });
    const r = runner({ docApi: null });

    const outcome = await r.runner.handle("saveProject");
    expect(outcome.status).toBe("failed");
  });

  test("deux clics simultanés : le second est refusé, une seule écriture", async () => {
    selectRecord({ id: 12 });
    let release: (() => void) | undefined;
    const pending = new Promise<void>((resolve) => {
      release = resolve;
    });
    const doc = makeDocApi({ pending });
    const r = runner({ docApi: doc.api });

    const first = r.runner.handle("saveProject");
    // Le second arrive pendant que le premier attend le réseau.
    const second = await r.runner.handle("saveProject");

    expect(second.status).toBe("refused");
    if (second.status === "refused") {
      expect(second.message).toContain("déjà en cours");
    }

    release?.();
    expect((await first).status).toBe("ok");
    expect(doc.batches).toHaveLength(1);
  });

  test("le verrou est libéré après un échec (l'écriture suivante passe)", async () => {
    selectRecord({ id: 12 });
    const doc = makeDocApi({ fail: new Error("boom") });
    const r = runner({ docApi: doc.api });

    expect((await r.runner.handle("saveProject")).status).toBe("failed");
    // Le même contenu doit pouvoir être retenté.
    expect((await r.runner.handle("saveProject")).status).toBe("failed");
  });
});
