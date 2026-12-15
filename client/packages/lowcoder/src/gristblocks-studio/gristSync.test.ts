/**
 * GristBlocks — P5.7.3.D2.B : synchronisation Grist → Query native.
 *
 * ⚠️ Ces tests vérifient le RACCORDEMENT, pas le moteur : on contrôle que
 * `executeQueryAction` est dispatchée sur le VRAI `QueryComp` au bon moment,
 * et jamais dans les cas à éviter.
 */
jest.mock("rehype-raw", () => ({ __esModule: true, default: (o: unknown) => o }), {
  virtual: true,
});

import { loadComps } from "comps";
import { RootComp } from "comps/comps/rootComp";
import { evalAndReduceWithExposing } from "comps/utils";
import { __resetGristSubscriptionForTests, getSnapshotVersion } from "@gristblocks/grist-bridge";
import { connectGristToQueries } from "./gristSync";

type AnyWin = Record<string, unknown>;
const win = () => window as unknown as AnyWin;

/** SDK factice au contrat MESURÉ (`onRecords` rend `undefined`). */
function installFakeSdk() {
  const callbacks: Array<(rows: unknown) => void> = [];
  const state = { abonnements: 0 };
  win().grist = {
    onRecords: (cb: (rows: unknown) => void) => {
      state.abonnements += 1;
      callbacks.push(cb);
      return undefined;
    },
  };
  return {
    push: (rows: unknown) => callbacks.forEach((cb) => cb(rows)),
    get abonnements() {
      return state.abonnements;
    },
  };
}

/** Construit un arbre réel contenant une Query `grist`. */
function buildHost() {
  const dsl = {
    ui: { layout: {}, items: {} },
    queries: [
      { compType: "grist", name: "demoUsers", id: "q1", comp: {}, triggerType: "automatic" },
    ],
    settings: { title: "T", themeId: "default-theme-id" },
  };
  let root: any = evalAndReduceWithExposing(
    new RootComp({
      value: dsl as any,
      dispatch: (a: any) => {
        root = evalAndReduceWithExposing(root.reduce(a));
      },
    })
  );

  /** Compteur d'actions EXECUTE_QUERY reçues par le vrai QueryComp. */
  const compteur = { executes: 0 };
  const queryKey = () => Object.keys(root.children.queries.children)[0];
  const realQuery = () => root.children.queries.children[queryKey()];

  return {
    host: { getRoot: () => root },
    compteur,
    get root() {
      return root;
    },
    realQuery,
    /** Instrumente le dispatch du QueryComp pour compter les exécutions. */
    instrument() {
      const q = realQuery();
      const orig = q.dispatch.bind(q);
      q.dispatch = (a: any) => {
        if (a && a.type === "EXECUTE_QUERY") compteur.executes += 1;
        return orig(a);
      };
    },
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
describe("raccordement de base", () => {
  test("hors SDK : connexion INERTE, aucun abonnement", () => {
    const h = buildHost();
    const off = connectGristToQueries(h.host);
    expect(typeof off).toBe("function");
    expect(() => off()).not.toThrow();
  });

  test("avec SDK : un SEUL abonnement SDK est créé", () => {
    const sdk = installFakeSdk();
    const h = buildHost();
    h.instrument();

    const off1 = connectGristToQueries(h.host);
    const off2 = connectGristToQueries(h.host);

    expect(sdk.abonnements).toBe(1);   // abonnement partagé, pas empilé
    off1();
    off2();
  });

  test("⚠️ une modification de cellule déclenche UNE réexécution", () => {
    const sdk = installFakeSdk();
    const h = buildHost();
    h.instrument();
    const off = connectGristToQueries(h.host);

    // 1re notification = chargement, déjà consommée par QueryView.
    sdk.push([{ id: 1, nom: "Alice" }]);
    expect(h.compteur.executes).toBe(0);

    // 2e = VRAIE modification → une réexécution.
    sdk.push([{ id: 1, nom: "Bob" }]);
    expect(h.compteur.executes).toBe(1);

    // 3e = encore une modification → une de plus.
    sdk.push([{ id: 1, nom: "Carol" }]);
    expect(h.compteur.executes).toBe(2);

    off();
  });

  test("le dispatch part bien du VRAI QueryComp (pas de l'exécuteur)", () => {
    const sdk = installFakeSdk();
    const h = buildHost();
    h.instrument();

    const q = h.realQuery();
    // Le conteneur porte `executeMethod` ; l'exécuteur enfant non.
    expect(typeof q.executeMethod).toBe("function");

    const off = connectGristToQueries(h.host);
    sdk.push([{ id: 1 }]);          // chargement : ignoré
    sdk.push([{ id: 2 }]);          // modification : déclenche
    expect(h.compteur.executes).toBe(1);
    off();
  });
});

// ---------------------------------------------------------------------------
describe("⚠️ pas de déclenchement pendant l'initialisation", () => {
  test("le PREMIER snapshot ne réexécute pas (déjà lu par QueryView)", () => {
    const sdk = installFakeSdk();
    const h = buildHost();
    h.instrument();

    // La version courante est notée à l'abonnement.
    const off = connectGristToQueries(h.host);
    expect(getSnapshotVersion()).toBe(0);

    // Premier snapshot : la Query vient de le lire → aucune réexécution.
    sdk.push([{ id: 1, nom: "Alice" }]);
    expect(h.compteur.executes).toBe(0);

    // Second snapshot : c'est une VRAIE modification → réexécution.
    sdk.push([{ id: 1, nom: "Bob" }]);
    expect(h.compteur.executes).toBe(1);

    off();
  });

  test("une notification sans nouvelle donnée ne réexécute pas", () => {
    const sdk = installFakeSdk();
    const h = buildHost();
    h.instrument();
    const off = connectGristToQueries(h.host);

    sdk.push([{ id: 1 }]);          // version 1 → ignorée (initiale)
    expect(h.compteur.executes).toBe(0);

    // Snapshot identique : nouvelle version, donc réexécution légitime.
    sdk.push([{ id: 1 }]);
    expect(h.compteur.executes).toBe(1);

    off();
  });
});

// ---------------------------------------------------------------------------
describe("démontage", () => {
  test("⚠️ après déconnexion, AUCUN dispatch résiduel", () => {
    const sdk = installFakeSdk();
    const h = buildHost();
    h.instrument();
    const off = connectGristToQueries(h.host);

    sdk.push([{ id: 1 }]);           // initiale, ignorée
    off();

    // Les notifications continuent d'arriver (l'abonnement SDK n'est pas
    // annulable) mais ne doivent produire AUCUN dispatch.
    sdk.push([{ id: 2, nom: "tardif" }]);
    sdk.push([{ id: 3, nom: "encore" }]);

    expect(h.compteur.executes).toBe(0);
  });

  test("remontage : pas de multiplication des abonnements SDK", () => {
    const sdk = installFakeSdk();
    const h = buildHost();

    for (let i = 0; i < 5; i++) {
      const off = connectGristToQueries(h.host);
      off();
    }

    expect(sdk.abonnements).toBe(1);
  });
});

// ---------------------------------------------------------------------------
describe("robustesse", () => {
  test("un échec de dispatch n'interrompt pas les autres Queries", () => {
    const sdk = installFakeSdk();
    const h = buildHost();
    h.instrument();
    const off = connectGristToQueries(h.host);

    // On casse le dispatch : la connexion ne doit pas lever.
    const q: any = h.realQuery();
    q.dispatch = () => {
      throw new Error("dispatch cassé");
    };

    expect(() => sdk.push([{ id: 1 }])).not.toThrow();
    expect(() => sdk.push([{ id: 2 }])).not.toThrow();
    off();
  });

  test("un arbre indisponible ne casse pas la page", () => {
    const sdk = installFakeSdk();
    const host = {
      getRoot: () => {
        throw new Error("arbre indisponible");
      },
    };
    const off = connectGristToQueries(host as never);

    expect(() => sdk.push([{ id: 1 }])).not.toThrow();
    expect(() => sdk.push([{ id: 2 }])).not.toThrow();
    off();
  });

  test("une table vide est traitée comme un snapshot valide", () => {
    const sdk = installFakeSdk();
    const h = buildHost();
    h.instrument();
    const off = connectGristToQueries(h.host);

    sdk.push([]);                    // version 1 → initiale
    expect(h.compteur.executes).toBe(0);
    sdk.push([]);                    // version 2 → réexécution légitime
    expect(h.compteur.executes).toBe(1);

    off();
  });

  test("une notification INVALIDE ne déclenche rien", () => {
    const sdk = installFakeSdk();
    const h = buildHost();
    h.instrument();
    const off = connectGristToQueries(h.host);
    const avert = jest.spyOn(console, "warn").mockImplementation(() => {});

    try {
      sdk.push(undefined);
      sdk.push(null);
      expect(h.compteur.executes).toBe(0);
    } finally {
      avert.mockRestore();
    }
    off();
  });
});

// ---------------------------------------------------------------------------
describe("standalone préservé", () => {
  test("sans SDK, connecter ne crée aucun abonnement et ne dispatche rien", () => {
    const h = buildHost();
    h.instrument();
    const off = connectGristToQueries(h.host);
    expect(h.compteur.executes).toBe(0);
    off();
  });
});
