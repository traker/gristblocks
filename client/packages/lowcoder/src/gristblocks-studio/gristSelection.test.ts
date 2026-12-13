/**
 * GristBlocks — P5.7.4.B : sélection Grist → `tempState` natif.
 *
 * ⚠️ LE TEST CENTRAL de cette suite : un changement de SÉLECTION ne doit
 * déclencher AUCUNE Query. Les flux `onRecord` (sélection) et `onRecords`
 * (données) sont DISTINCTS et ne doivent jamais être confondus.
 */
jest.mock("rehype-raw", () => ({ __esModule: true, default: (o: unknown) => o }), {
  virtual: true,
});

import { loadComps } from "comps";
import { RootComp } from "comps/comps/rootComp";
import { evalAndReduceWithExposing } from "comps/utils";
import { subscribeToSelection, getSelectedRecord, __resetGristSubscriptionForTests, __selectionConsumerCountForTests, createGristDataSource, type GristBlocksRow } from "@gristblocks/grist-bridge";
import { connectSelectionToTempState, SELECTED_RECORD_STATE } from "./gristSync";

type AnyWin = Record<string, unknown>;
const win = () => window as unknown as AnyWin;

/** SDK factice : `onRecord` ET `onRecords` séparés, au contrat MESURÉ. */
function installFakeSdk() {
  const recCallbacks: Array<(r: unknown) => void> = [];
  const recsCallbacks: Array<(r: unknown) => void> = [];
  const state = { recAbonnements: 0, recsAbonnements: 0 };

  win().grist = {
    onRecord: (cb: (r: unknown) => void) => {
      state.recAbonnements += 1;
      recCallbacks.push(cb);
      return undefined;          // mesuré : onRecord rend `undefined`
    },
    onRecords: (cb: (r: unknown) => void) => {
      state.recsAbonnements += 1;
      recsCallbacks.push(cb);
      return undefined;
    },
  };

  return {
    /** Simule un changement de SÉLECTION. */
    selecter: (rec: unknown) => recCallbacks.forEach((cb) => cb(rec)),
    /** Simule une modification de DONNÉES. */
    pousserDonnees: (rows: unknown) => recsCallbacks.forEach((cb) => cb(rows)),
    get recAbonnements() {
      return state.recAbonnements;
    },
    get recsAbonnements() {
      return state.recsAbonnements;
    },
  };
}

/** Arbre réel avec un `tempState selectedRecord` et une Query `grist`. */
function buildHost() {
  const dsl = {
    ui: { layout: {}, items: {} },
    tempStates: [{ name: SELECTED_RECORD_STATE, value: JSON.stringify(null) }],
    queries: [
      { compType: "grist", name: "demoUsers", id: "q1", comp: {}, triggerType: "automatic" },
    ],
    settings: { title: "T", themeId: "default-theme-id" },
  };
  let root: any = evalAndReduceWithExposing(
    new RootComp({
      value: JSON.parse(JSON.stringify(dsl)),
      dispatch: (a: any) => {
        root = evalAndReduceWithExposing(root.reduce(a));
      },
    })
  );

  const compteur = { executes: 0 };
  const q = () => Object.values(root.children.queries.children)[0] as any;
  const ts = () => Object.values(root.children.tempStates.children)[0] as any;

  return {
    host: { getRoot: () => root },
    compteur,
    get root() {
      return root;
    },
    ts,
    /** Instrumente le QueryComp pour compter les exécutions. */
    instrumenter() {
      const c = q();
      const orig = c.dispatch.bind(c);
      c.dispatch = (a: any) => {
        if (a && a.type === "EXECUTE_QUERY") compteur.executes += 1;
        return orig(a);
      };
    },
    /**
     * Valeur lue depuis l'arbre VIVANT.
     *
     * ⚠️ `getView()` d'un `tempState` rend `{value, onChange, reset}` : la
     * valeur métier est dans `.value`.
     */
    valeur: () => ts()?.children.value.getView()?.value,
  };
}

beforeEach(() => {
  __resetGristSubscriptionForTests();
  delete win().grist;
});
afterEach(() => {
  __resetGristSubscriptionForTests();
  delete win().grist;
});

// ---------------------------------------------------------------------------
describe("⚡ LE TEST CENTRAL : sélection ≠ données", () => {
  test("⚠️ un changement de SÉLECTION ne déclenche AUCUNE Query", () => {
    const sdk = installFakeSdk();
    const h = buildHost();
    h.instrumenter();

    const arr = connectSelectionToTempState(h.host);

    sdk.selecter({ id: 3, nom: "Alice" });
    sdk.selecter({ id: 4, nom: "Bob" });
    sdk.selecter({ id: 5, nom: "Carol" });

    // ⚠️ LA garantie : trois sélections, ZÉRO exécution.
    expect(h.compteur.executes).toBe(0);

    arr();
  });

  test("une modification de DONNÉES déclenche bien les Queries (D2.B)", async () => {
    const sdk = installFakeSdk();
    const h = buildHost();
    h.instrumenter();

    const { connectGristToQueries } = await import("./gristSync");
    const arr = connectGristToQueries(h.host);

    sdk.pousserDonnees([{ id: 1 }]);   // chargement : ignoré
    sdk.pousserDonnees([{ id: 2 }]);   // modification : déclenche
    expect(h.compteur.executes).toBe(1);

    arr();
  });

  test("les deux flux coexistent sans s'interférer", () => {
    const sdk = installFakeSdk();
    const h = buildHost();
    h.instrumenter();

    const arrSel = connectSelectionToTempState(h.host);

    sdk.selecter({ id: 9, nom: "Zoe" });      // sélection
    expect(h.compteur.executes).toBe(0);      // aucune Query
    expect(h.valeur()).toEqual({ id: 9, nom: "Zoe" });   // mais le tempState est écrit

    arrSel();
  });
});

// ---------------------------------------------------------------------------
describe("sélection → tempState", () => {
  test("la sélection alimente `selectedRecord.value`", () => {
    const sdk = installFakeSdk();
    const h = buildHost();
    const arr = connectSelectionToTempState(h.host);

    expect(h.valeur()).toBeNull();

    sdk.selecter({ id: 3, nom: "Alice", prix: 10 });
    expect(h.valeur()).toEqual({ id: 3, nom: "Alice", prix: 10 });

    arr();
  });

  test("chaque nouvelle sélection ÉCRASE la précédente", () => {
    const sdk = installFakeSdk();
    const h = buildHost();
    const arr = connectSelectionToTempState(h.host);

    sdk.selecter({ id: 1, nom: "A" });
    sdk.selecter({ id: 2, nom: "B" });

    // Le dernier gagne : aucune file d'attente.
    expect(h.valeur()).toEqual({ id: 2, nom: "B" });
    arr();
  });

  test("les valeurs `undefined` de la ligne sont normalisées", () => {
    const sdk = installFakeSdk();
    const h = buildHost();
    const arr = connectSelectionToTempState(h.host);

    sdk.selecter({ id: 3, nom: "Alice", absent: undefined });
    expect((h.valeur() as GristBlocksRow).absent).toBeNull();
    arr();
  });

  test("`null` est transmis tel quel (état transitoire)", () => {
    const sdk = installFakeSdk();
    const h = buildHost();
    const arr = connectSelectionToTempState(h.host);

    sdk.selecter(null);
    expect(h.valeur()).toBeNull();
    arr();
  });
});

// ---------------------------------------------------------------------------
describe("abonnements SDK", () => {
  test("un SEUL abonnement `onRecord` malgré plusieurs consommateurs", () => {
    const sdk = installFakeSdk();
    for (let i = 0; i < 5; i++) subscribeToSelection(() => {});
    expect(sdk.recAbonnements).toBe(1);
    expect(__selectionConsumerCountForTests()).toBe(5);
  });

  test("`onRecord` et `onRecords` sont DEUX abonnements distincts", () => {
    const sdk = installFakeSdk();
    subscribeToSelection(() => {});
    createGristDataSource("T").subscribe!(() => {});

    expect(sdk.recAbonnements).toBe(1);
    expect(sdk.recsAbonnements).toBe(1);
  });

  test("sans SDK : aucune souscription, aucun échec", () => {
    const h = buildHost();
    expect(() => connectSelectionToTempState(h.host)).not.toThrow();
    expect(__selectionConsumerCountForTests()).toBe(0);
  });
});

// ---------------------------------------------------------------------------
describe("démontage et nettoyage", () => {
  test("⚠️ après déconnexion, aucun écrasement du tempState", () => {
    const sdk = installFakeSdk();
    const h = buildHost();
    const arr = connectSelectionToTempState(h.host);

    sdk.selecter({ id: 1, nom: "A" });
    expect(h.valeur()).toEqual({ id: 1, nom: "A" });

    arr();

    // La notification arrive encore (l'abonnement SDK n'est pas retirable)
    // mais NE doit PAS écraser la valeur.
    sdk.selecter({ id: 2, nom: "B" });
    expect(h.valeur()).toEqual({ id: 1, nom: "A" });
  });

  test("le désabonnement logique retire le consommateur", () => {
    installFakeSdk();
    const off = subscribeToSelection(() => {});
    expect(__selectionConsumerCountForTests()).toBe(1);
    off();
    expect(__selectionConsumerCountForTests()).toBe(0);
  });

  test("remontage : pas de multiplication des abonnements", () => {
    const sdk = installFakeSdk();
    const h = buildHost();
    for (let i = 0; i < 5; i++) {
      const arr = connectSelectionToTempState(h.host);
      arr();
    }
    expect(sdk.recAbonnements).toBe(1);
  });
});

// ---------------------------------------------------------------------------
describe("robustesse", () => {
  test("un DSL SANS `selectedRecord` ne casse rien", () => {
    const sdk = installFakeSdk();
    const root: any = evalAndReduceWithExposing(
      new RootComp({
        value: {
          ui: { layout: {}, items: {} },
          settings: { title: "T", themeId: "default-theme-id" },
        } as never,
        dispatch: () => {},
      })
    );

    const arr = connectSelectionToTempState({ getRoot: () => root });
    expect(() => sdk.selecter({ id: 1 })).not.toThrow();
    arr();
  });

  test("un arbre indisponible ne casse pas la page", () => {
    const sdk = installFakeSdk();
    const arr = connectSelectionToTempState({
      getRoot: () => {
        throw new Error("arbre indisponible");
      },
    });
    expect(() => sdk.selecter({ id: 1 })).not.toThrow();
    arr();
  });

  test("`getSelectedRecord` rend le dernier reçu", () => {
    const sdk = installFakeSdk();
    subscribeToSelection(() => {});
    expect(getSelectedRecord()).toBeNull();

    sdk.selecter({ id: 7, nom: "Zoe" });
    expect(getSelectedRecord()).toEqual({ id: 7, nom: "Zoe" });
  });
});
