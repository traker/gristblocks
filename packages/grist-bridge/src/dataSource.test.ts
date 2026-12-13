/**
 * GristBlocks — P5.7.3.D1 : source de données Grist réelle.
 *
 * ⚠️ Le SDK est SIMULÉ : les tests ne touchent à aucun document Grist.
 * Le contrat testé est celui MESURÉ en P5.7.3.C :
 *   - `onRecords(cb)` rend `undefined` (aucun désabonnement) ;
 *   - trois appels empilent trois abonnés ;
 *   - les lignes arrivent en `[{id, …}]`, jamais en colonnes.
 */
jest.mock("rehype-raw", () => ({ __esModule: true, default: (o: unknown) => o }), {
  virtual: true,
});

import {
  CURRENT_SECTION,
  createGristDataSource,
  resolveDataSource,
  standaloneSource,
  __consumerCountForTests,
  __resetGristSubscriptionForTests,
  __snapshotForTests,
  FIRST_NOTIFICATION_TIMEOUT_MS,
  type GristBlocksRow,
} from "./dataSource";

type AnyWin = Record<string, unknown>;
const win = () => window as unknown as AnyWin;

// ---------------------------------------------------------------------------
// SDK factice, reproduisant le contrat MESURÉ
// ---------------------------------------------------------------------------

interface FakeSdk {
  /** Nombre d'appels à `onRecords` — doit rester à 1. */
  abonnements: number;
  /** Pousse des lignes vers tous les abonnés enregistrés. */
  push: (rows: unknown) => void;
}

function installFakeSdk(): FakeSdk {
  const callbacks: Array<(rows: unknown) => void> = [];
  const fake: FakeSdk = {
    abonnements: 0,
    push(rows) {
      // Le SDK réel notifie TOUS les abonnés empilés.
      callbacks.forEach((cb) => cb(rows));
    },
  };
  win().grist = {
    onRecords: (cb: (rows: unknown) => void) => {
      fake.abonnements += 1;
      callbacks.push(cb);
      // ⚠️ Contrat mesuré : onRecords rend `undefined`.
      return undefined;
    },
  };
  return fake;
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
describe("contrat de la couche", () => {
  test("`fetchRows` reste une lecture PONCTUELLE et rend une promesse", () => {
    const s = createGristDataSource("Projects");
    expect(typeof s.fetchRows).toBe("function");
    expect(s.fetchRows()).toBeInstanceOf(Promise);
  });

  test("`subscribe` est OPTIONNEL — le standalone ne l'implémente pas", () => {
    expect(standaloneSource.subscribe).toBeUndefined();
    // Il reste néanmoins une source valide.
    expect(standaloneSource.mode).toBe("standalone");
  });

  test("le mode Grist expose `subscribe` et conserve son nom de table", () => {
    const s = createGristDataSource("Projects");
    expect(s.mode).toBe("grist");
    expect(s.table).toBe("Projects");
    expect(typeof s.subscribe).toBe("function");
  });

  test("`fetchRows` en mode Grist SANS notification finit par un rejet explicite", async () => {
    // Budget reduit : on ne veut pas attendre 5 s dans la suite.
    jest.useFakeTimers();
    try {
      const s = createGristDataSource("Projects");
      const p = s.fetchRows();
      const attente = expect(p).rejects.toThrow(/Aucune notification onRecords/);
      jest.advanceTimersByTime(FIRST_NOTIFICATION_TIMEOUT_MS + 1);
      await attente;
    } finally {
      jest.useRealTimers();
    }
  });
});

// ---------------------------------------------------------------------------
describe("réception des lignes", () => {
  test("réception INITIALE : le consommateur reçoit les lignes", () => {
    const sdk = installFakeSdk();
    const s = createGristDataSource("Projects");
    const recues: GristBlocksRow[][] = [];
    s.subscribe!((rows) => recues.push(rows));

    sdk.push([{ id: 1, nom: "Alice" }]);
    expect(recues).toHaveLength(1);
    expect(recues[0]).toEqual([{ id: 1, nom: "Alice" }]);
  });

  test("MODIFICATION : une seconde poussée est reçue", () => {
    const sdk = installFakeSdk();
    const s = createGristDataSource("Projects");
    const recues: GristBlocksRow[][] = [];
    s.subscribe!((rows) => recues.push(rows));

    sdk.push([{ id: 1, nom: "Alice" }]);
    sdk.push([{ id: 1, nom: "Bob" }]);

    expect(recues).toHaveLength(2);
    expect(recues[1]).toEqual([{ id: 1, nom: "Bob" }]);
  });

  test("une poussée non-tableau ne casse rien et n'est PAS convertie en `[]`", () => {
    const sdk = installFakeSdk();
    const s = createGristDataSource("Projects");
    const recues: GristBlocksRow[][] = [];
    s.subscribe!((rows) => recues.push(rows));
    const avertissements = jest.spyOn(console, "warn").mockImplementation(() => {});

    try {
      expect(() => sdk.push(undefined)).not.toThrow();
      // Changement P5.7.3.D1 : une notification invalide est SIGNALEE, et ne
      // devient pas un tableau vide.
      expect(recues).toHaveLength(0);
      expect(__snapshotForTests()).toBeNull();
      expect(avertissements).toHaveBeenCalled();
    } finally {
      avertissements.mockRestore();
    }
  });
});

// ---------------------------------------------------------------------------
describe("préservation des valeurs — aucune conversion", () => {
  test("`id`, colonnes, `null`, tableaux de références et booléens intacts", () => {
    const sdk = installFakeSdk();
    const s = createGristDataSource("Projects");
    let recues: GristBlocksRow[] = [];
    s.subscribe!((rows) => (recues = rows));

    const ligne = {
      id: 42,
      nom: "Réafectation bacs 34 & 36",
      prix: 96985,
      budget: null,
      programme_radio: [34],
      dateDebut: null,
      actif: false,
      couleur: "",
    };
    sdk.push([ligne]);

    expect(recues).toEqual([ligne]);
    // Les valeurs non caractérisées sont transmises SANS conversion.
    expect(recues[0].budget).toBeNull();
    expect(recues[0].dateDebut).toBeNull();
    expect(recues[0].actif).toBe(false);
  });

  test("AUCUNE colonne n'est filtrée", () => {
    const sdk = installFakeSdk();
    const s = createGristDataSource("Projects");
    let recues: GristBlocksRow[] = [];
    s.subscribe!((rows) => (recues = rows));

    const large: Record<string, unknown> = { id: 1 };
    for (let i = 0; i < 25; i++) large["col" + i] = i;
    sdk.push([large]);

    expect(Object.keys(recues[0])).toHaveLength(26);
    expect(recues[0].col24).toBe(24);
  });

  test("aucune transposition colonne → ligne n'est appliquée", () => {
    const sdk = installFakeSdk();
    const s = createGristDataSource("Projects");
    let recues: GristBlocksRow[] = [];
    s.subscribe!((rows) => (recues = rows));

    // Forme COLONNES : elle doit être transmise TELLE QUELLE, pas transposée.
    sdk.push([{ id: [1, 2], nom: ["a", "b"] }]);
    expect(recues[0]).toEqual({ id: [1, 2], nom: ["a", "b"] });
  });
});

// ---------------------------------------------------------------------------
describe("sélection ≠ données", () => {
  test("un changement de sélection ne produit AUCUNE notification", () => {
    const sdk = installFakeSdk();
    const s = createGristDataSource("Projects");
    const recues: GristBlocksRow[][] = [];
    s.subscribe!((rows) => recues.push(rows));

    sdk.push([{ id: 1, nom: "Alice" }]);
    expect(recues).toHaveLength(1);

    /*
      ⚠️ La sélection passe par `onRecord`, un flux DISTINCT (mesuré : trois
      changements de sélection, zéro notification `onRecords`). Notre source
      n'écoute QUE `onRecords` : elle ne doit donc rien recevoir. On simule
      l'absence d'événement — aucun `push`.
    */
    expect(recues).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
describe("⚡ abonnement PARTAGÉ — le point critique", () => {
  test("⚠️ DIX consommateurs → UN SEUL abonnement SDK", () => {
    const sdk = installFakeSdk();
    for (let i = 0; i < 10; i++) {
      const s = createGristDataSource("Projects");
      s.subscribe!(() => {});
    }
    // C'est la garantie centrale : on n'empile pas les abonnés.
    expect(sdk.abonnements).toBe(1);
    expect(__consumerCountForTests()).toBe(10);
  });

  test("une seule poussée notifie chaque consommateur EXACTEMENT une fois", () => {
    const sdk = installFakeSdk();
    const compteurs = [0, 0, 0];
    for (let i = 0; i < 3; i++) {
      createGristDataSource("Projects").subscribe!(() => {
        compteurs[i] += 1;
      });
    }
    sdk.push([{ id: 1 }]);
    expect(compteurs).toEqual([1, 1, 1]);
    expect(sdk.abonnements).toBe(1);
  });

  test("deux INSTANCES de source partagent le même abonnement SDK", () => {
    const sdk = installFakeSdk();
    const a = createGristDataSource("Projects");
    const b = createGristDataSource("TClients");
    a.subscribe!(() => {});
    b.subscribe!(() => {});
    expect(sdk.abonnements).toBe(1);
  });
});

// ---------------------------------------------------------------------------
describe("nettoyage LOGIQUE", () => {
  test("le désabonnement retire le consommateur du registre", () => {
    const sdk = installFakeSdk();
    const s = createGristDataSource("Projects");
    let appels = 0;
    const off = s.subscribe!(() => {
      appels += 1;
    });

    sdk.push([{ id: 1 }]);
    expect(appels).toBe(1);
    expect(__consumerCountForTests()).toBe(1);

    off();
    expect(__consumerCountForTests()).toBe(0);

    sdk.push([{ id: 2 }]);
    expect(appels).toBe(1); // plus notifié
  });

  test("⚠️ le désabonnement n'annule PAS l'abonnement SDK — documenté", () => {
    const sdk = installFakeSdk();
    const s = createGristDataSource("Projects");
    const off = s.subscribe!(() => {});
    off();

    // Le SDK ne permet AUCUN retrait : un nouvel abonné ne crée pas
    // d'abonnement supplémentaire.
    createGristDataSource("Projects").subscribe!(() => {});
    expect(sdk.abonnements).toBe(1);
  });

  test("un consommateur qui se retire PENDANT la diffusion ne perturbe pas les autres", () => {
    const sdk = installFakeSdk();
    const s = createGristDataSource("Projects");
    const vus: string[] = [];
    const off1 = s.subscribe!(() => {
      vus.push("a");
      off1(); // se retire en pleine diffusion
    });
    s.subscribe!(() => vus.push("b"));

    sdk.push([{ id: 1 }]);
    expect(vus).toEqual(["a", "b"]);
  });

  test("s'abonner deux fois avec la MÊME fonction ne crée qu'un consommateur", () => {
    installFakeSdk();
    const s = createGristDataSource("Projects");
    const cb = () => {};
    s.subscribe!(cb);
    s.subscribe!(cb);
    // `Set` : la même référence n'est enregistrée qu'une fois.
    expect(__consumerCountForTests()).toBe(1);
  });
});

// ---------------------------------------------------------------------------
describe("standalone — sans connexion Grist", () => {
  test("`resolveDataSource` rend la source simulée quand le SDK est absent", () => {
    const s = resolveDataSource("Projects");
    expect(s.mode).toBe("standalone");
    expect(s.subscribe).toBeUndefined();
  });

  test("`resolveDataSource` rend la source Grist quand le SDK est présent", () => {
    installFakeSdk();
    const s = resolveDataSource("Projects");
    expect(s.mode).toBe("grist");
    expect(typeof s.subscribe).toBe("function");
  });

  test("⚠️ `subscribe` SANS SDK n'émet rien et ne lève pas", () => {
    const s = createGristDataSource("Projects");
    const recues: GristBlocksRow[][] = [];
    expect(() => s.subscribe!((r) => recues.push(r))).not.toThrow();
    expect(recues).toHaveLength(0);
    // Le consommateur est bien enregistré, mais rien ne le nourrira.
    expect(__consumerCountForTests()).toBe(1);
  });

  test("un SDK PARTIEL (sans `onRecords`) est traité comme absent", () => {
    win().grist = { docApi: {} };
    const s = createGristDataSource("Projects");
    expect(() => s.subscribe!(() => {})).not.toThrow();
    expect(__consumerCountForTests()).toBe(1);
  });

  test("les données simulées restent disponibles", async () => {
    const rows = await standaloneSource.fetchRows();
    expect(rows.length).toBeGreaterThan(0);
  });
});

// ---------------------------------------------------------------------------
// P5.7.3.D1 (suite) — snapshot partagé et contrat de fetchRows()
// ---------------------------------------------------------------------------

describe("snapshot : null ≠ []", () => {
  test("état initial : snapshot null, PAS un tableau vide", () => {
    installFakeSdk();
    expect(__snapshotForTests()).toBeNull();
  });

  test("⚠️ `[]` est un snapshot VALIDE (table vide), pas une absence", () => {
    const sdk = installFakeSdk();
    createGristDataSource("Projects").subscribe!(() => {});
    sdk.push([]);

    expect(__snapshotForTests()).toEqual([]);
    expect(__snapshotForTests()).not.toBeNull();
  });

  test("`[]` puis des lignes : le snapshot est remplacé", () => {
    const sdk = installFakeSdk();
    createGristDataSource("Projects").subscribe!(() => {});
    sdk.push([]);
    sdk.push([{ id: 1, nom: "Alice" }]);
    expect(__snapshotForTests()).toEqual([{ id: 1, nom: "Alice" }]);
  });
});

describe("notifications INVALIDES", () => {
  test("`undefined`, `null` et un objet non-tableau ne deviennent PAS `[]`", () => {
    const sdk = installFakeSdk();
    createGristDataSource("Projects").subscribe!(() => {});
    const avertissements = jest.spyOn(console, "warn").mockImplementation(() => {});

    try {
      sdk.push(undefined);
      expect(__snapshotForTests()).toBeNull();   // toujours « jamais reçu »

      sdk.push(null);
      expect(__snapshotForTests()).toBeNull();

      sdk.push({ id: [1, 2] });                  // objet colonnes, pas un tableau
      expect(__snapshotForTests()).toBeNull();

      sdk.push("texte");
      expect(__snapshotForTests()).toBeNull();

      // Chaque notification invalide a été signalée.
      expect(avertissements).toHaveBeenCalledTimes(4);
    } finally {
      avertissements.mockRestore();
    }
  });

  test("⚠️ une notification invalide ne REMPLACE PAS le dernier snapshot valide", () => {
    const sdk = installFakeSdk();
    createGristDataSource("Projects").subscribe!(() => {});
    const avertissements = jest.spyOn(console, "warn").mockImplementation(() => {});

    try {
      sdk.push([{ id: 1, nom: "Alice" }]);
      expect(__snapshotForTests()).toEqual([{ id: 1, nom: "Alice" }]);

      sdk.push(undefined);
      sdk.push(null);
      // Le snapshot précédent est INTACT.
      expect(__snapshotForTests()).toEqual([{ id: 1, nom: "Alice" }]);
    } finally {
      avertissements.mockRestore();
    }
  });

  test("une notification invalide ne produit AUCUNE rejection non gérée", async () => {
    const sdk = installFakeSdk();
    createGristDataSource("Projects").subscribe!(() => {});
    const avertissements = jest.spyOn(console, "warn").mockImplementation(() => {});
    const rejets: unknown[] = [];
    const onRejet = (r: unknown) => rejets.push(r);
    process.on("unhandledRejection", onRejet);

    try {
      sdk.push(undefined);
      await new Promise((r) => setTimeout(r, 20));
    } finally {
      process.off("unhandledRejection", onRejet);
      avertissements.mockRestore();
    }
    expect(rejets).toHaveLength(0);
  });

  test("les valeurs des cellules ne sont PAS modifiées par la couche", () => {
    const sdk = installFakeSdk();
    createGristDataSource("Projects").subscribe!(() => {});
    const ligne = { id: 7, prix: 0, actif: false, vide: null, refs: [1, 2], txt: "" };
    sdk.push([ligne]);
    expect(__snapshotForTests()).toEqual([ligne]);
  });
});

describe("fetchRows() : contrat complet", () => {
  test("cas 3 — AVANT toute notification : attend, ne rend pas `[]`", async () => {
    const sdk = installFakeSdk();
    const s = createGristDataSource("Projects");

    const promesse = s.fetchRows();
    let resolue = false;
    void promesse.then(() => (resolue = true));

    await new Promise((r) => setTimeout(r, 20));
    expect(resolue).toBe(false);          // toujours en attente
    expect(__snapshotForTests()).toBeNull();

    // cas 2 — la première notification résout l'attente.
    sdk.push([{ id: 1, nom: "Alice" }]);
    await expect(promesse).resolves.toEqual([{ id: 1, nom: "Alice" }]);
  });

  test("cas 4 — APRÈS réception : rendu immédiat", async () => {
    const sdk = installFakeSdk();
    const s = createGristDataSource("Projects");
    createGristDataSource("Projects").subscribe!(() => {});
    sdk.push([{ id: 1, nom: "Alice" }]);

    await expect(s.fetchRows()).resolves.toEqual([{ id: 1, nom: "Alice" }]);
  });

  test("cas 5 — une table VIDE rend `[]` immédiatement (pas d'attente)", async () => {
    const sdk = installFakeSdk();
    const s = createGristDataSource("Projects");
    createGristDataSource("Projects").subscribe!(() => {});
    sdk.push([]);

    await expect(s.fetchRows()).resolves.toEqual([]);
  });

  test("cas 7 — le délai dépassé produit une ERREUR explicite, pas `[]`", async () => {
    installFakeSdk();
    jest.useFakeTimers();
    try {
      const s = createGristDataSource("Projects");
      const p = s.fetchRows();
      const attente = expect(p).rejects.toThrow(/Aucune notification onRecords/);
      jest.advanceTimersByTime(FIRST_NOTIFICATION_TIMEOUT_MS + 1);
      await attente;
    } finally {
      jest.useRealTimers();
    }
  });

  test("cas 7 (suite) — le délai est annulé si la notification arrive avant", async () => {
    const sdk = installFakeSdk();
    jest.useFakeTimers();
    try {
      const s = createGristDataSource("Projects");
      const p = s.fetchRows();
      // La notification arrive AVANT l'échéance.
      sdk.push([{ id: 1 }]);
      await expect(p).resolves.toEqual([{ id: 1 }]);

      // Faire avancer le temps ne doit rien rejeter ensuite.
      jest.advanceTimersByTime(FIRST_NOTIFICATION_TIMEOUT_MS * 2);
    } finally {
      jest.useRealTimers();
    }
  });

  test("cas 1 — plusieurs `fetchRows()` concurrents ne créent qu'UN abonnement", async () => {
    const sdk = installFakeSdk();
    const s = createGristDataSource("Projects");

    const p1 = s.fetchRows();
    const p2 = s.fetchRows();
    const p3 = s.fetchRows();

    expect(sdk.abonnements).toBe(1);

    sdk.push([{ id: 9, nom: "Zoe" }]);
    await expect(p1).resolves.toEqual([{ id: 9, nom: "Zoe" }]);
    await expect(p2).resolves.toEqual([{ id: 9, nom: "Zoe" }]);
    await expect(p3).resolves.toEqual([{ id: 9, nom: "Zoe" }]);
  });

  test("aucun SDK : `fetchRows` finit en rejet explicite, sans lever", async () => {
    // pas de SDK installé
    const s = createGristDataSource("Projects");
    jest.useFakeTimers();
    try {
      const p = s.fetchRows();
      const attente = expect(p).rejects.toThrow(/Aucune notification onRecords/);
      jest.advanceTimersByTime(FIRST_NOTIFICATION_TIMEOUT_MS + 1);
      await attente;
    } finally {
      jest.useRealTimers();
    }
  });
});

describe("cas 8 — un consommateur retiré ne reçoit plus rien", () => {
  test("après désabonnement, le callback n'est plus appelé", () => {
    const sdk = installFakeSdk();
    const s = createGristDataSource("Projects");
    let appels = 0;
    const off = s.subscribe!(() => {
      appels += 1;
    });

    sdk.push([{ id: 1 }]);
    expect(appels).toBe(1);

    off();
    sdk.push([{ id: 2 }]);
    expect(appels).toBe(1);
    // Mais le snapshot, lui, continue d'être mis à jour.
    expect(__snapshotForTests()).toEqual([{ id: 2 }]);
  });
});

// ---------------------------------------------------------------------------
// P5.7.3.D2.B — repli par `docApi.fetchTable`
// ---------------------------------------------------------------------------

/**
 * SDK factice exposant `docApi.fetchTable` ET `getSelectedTableId`.
 * Le format rendu est celui MESURÉ : colonne → tableau.
 */
function installFetchSdk(tableId: string | null, data: unknown) {
  const appels: string[] = [];
  win().grist = {
    onRecords: () => undefined,
    getSelectedTableId: () => tableId as string,
    docApi: {
      fetchTable: (t: string) => {
        appels.push(t);
        return Promise.resolve(data);
      },
    },
  };
  return { appels };
}

describe("repli `fetchTable` — lecture directe", () => {
  test("⚠️ lit la table de la SECTION, transposée en lignes", async () => {
    const { appels } = installFetchSdk("Projects", {
      id: [1, 2],
      nom: ["Alice", "Bob"],
      prix: [10, null],
    });

    const s = createGristDataSource("Projects");
    const rows = await s.fetchRows();

    expect(appels).toEqual(["Projects"]);            // table de la section
    expect(rows).toEqual([
      { id: 1, nom: "Alice", prix: 10 },
      { id: 2, nom: "Bob", prix: null },             // cellule absente → null
    ]);
  });

  test("le nombre de lignes vient de la colonne `id`", async () => {
    installFetchSdk("T", { id: [1, 2, 3], nom: ["a", "b", "c"] });
    const rows = await createGristDataSource("T").fetchRows();
    expect(rows).toHaveLength(3);
  });

  test("aucune colonne n'est filtrée, les RefList passent telles quelles", async () => {
    installFetchSdk("T", {
      id: [1],
      nom: ["x"],
      refs: [[34, 35]],
      vide: [null],
      actif: [false],
    });
    const rows = await createGristDataSource("T").fetchRows();
    expect(Object.keys(rows[0])).toHaveLength(5);
    expect(rows[0].refs).toEqual([34, 35]);
    expect(rows[0].vide).toBeNull();
    expect(rows[0].actif).toBe(false);
  });

  test("une table VIDE rend `[]`, sans attendre", async () => {
    installFetchSdk("T", { id: [], nom: [] });
    await expect(createGristDataSource("T").fetchRows()).resolves.toEqual([]);
  });

  test("le repli alimente le snapshot (les abonnés suivants en profitent)", async () => {
    installFetchSdk("T", { id: [1], nom: ["Alice"] });
    await createGristDataSource("T").fetchRows();
    expect(__snapshotForTests()).toEqual([{ id: 1, nom: "Alice" }]);
  });

  test("le snapshot est PRÉFÉRÉ au repli quand il existe", async () => {
    const sdkA = installFakeSdk();
    createGristDataSource("T").subscribe!(() => {});
    sdkA.push([{ id: 9, nom: "du flux" }]);

    const { appels } = installFetchSdk("T", { id: [1], nom: ["du repli"] });
    const rows = await createGristDataSource("T").fetchRows();

    expect(appels).toEqual([]);                      // le repli n'est PAS appelé
    expect(rows).toEqual([{ id: 9, nom: "du flux" }]);
  });

  test("sans `docApi` : retombe sur l'attente du flux, pas sur `[]`", async () => {
    installFakeSdk();                                 // onRecords seul
    const s = createGristDataSource("T");
    jest.useFakeTimers();
    try {
      const p = s.fetchRows();
      const attente = expect(p).rejects.toThrow(/Aucune notification/);
      jest.advanceTimersByTime(FIRST_NOTIFICATION_TIMEOUT_MS + 1);
      await attente;
    } finally {
      jest.useRealTimers();
    }
  });

  test("sans `getSelectedTableId` : retombe sur l'attente du flux", async () => {
    win().grist = {
      onRecords: () => undefined,
      docApi: { fetchTable: () => Promise.resolve({ id: [1] }) },
    };
    const s = createGristDataSource("T");
    jest.useFakeTimers();
    try {
      const p = s.fetchRows();
      const attente = expect(p).rejects.toThrow(/Aucune notification/);
      jest.advanceTimersByTime(FIRST_NOTIFICATION_TIMEOUT_MS + 1);
      await attente;
    } finally {
      jest.useRealTimers();
    }
  });

  test("un `fetchTable` qui échoue retombe sur l'attente, sans lever", async () => {
    win().grist = {
      onRecords: () => undefined,
      getSelectedTableId: () => "Projects",
      docApi: { fetchTable: () => Promise.reject(new Error("refusé")) },
    };
    const s = createGristDataSource("T");

    /*
      ⚠️ Ici le repli passe RÉELLEMENT par une promesse (le `fetchTable`
      rejette), donc une microtâche est créée avant que l'attente ne démarre.

      On ne peut donc PAS se contenter d'avancer les faux minuteurs : il faut
      d'abord laisser la microtâche s'exécuter, sans quoi le minuteur du délai
      n'est pas encore posé quand on avance le temps.
    */
    jest.useFakeTimers();
    try {
      const p = s.fetchRows();
      const attente = expect(p).rejects.toThrow(/Aucune notification/);

      // Laisse le rejet du repli se propager, puis le minuteur se poser.
      await Promise.resolve();
      await Promise.resolve();
      await Promise.resolve();

      jest.advanceTimersByTime(FIRST_NOTIFICATION_TIMEOUT_MS + 1);
      await attente;
    } finally {
      jest.useRealTimers();
    }
  });

  test("`getSelectedTableId` rendant une chaîne vide : pas de lecture de SECTION", async () => {
    /*
      ⚠️ P5.8.D.2.C.2.A — la source est ici liée à `CURRENT_SECTION`.

      Avant ce lot, `createGristDataSource("T")` n'utilisait PAS son argument :
      la table venait toujours de `getSelectedTableId()`. L'argument est
      désormais HONORÉ, donc `"T"` serait lu.

      L'intention du test — « une table de SECTION invalide ne doit pas
      déclencher de lecture » — reste vérifiée en visant explicitement la
      section. Le cas de la table explicite est couvert juste après.
    */
    const { appels } = installFetchSdk("", { id: [1], nom: ["x"] });
    const s = createGristDataSource(CURRENT_SECTION);
    jest.useFakeTimers();
    try {
      const p = s.fetchRows();
      const attente = expect(p).rejects.toThrow(/Aucune notification/);
      jest.advanceTimersByTime(FIRST_NOTIFICATION_TIMEOUT_MS + 1);
      await attente;
      expect(appels).toEqual([]);
    } finally {
      jest.useRealTimers();
    }
  });

  test("⚠️ NOUVEAU — une table EXPLICITE est lue, sans dépendre de la section", async () => {
    /*
      P5.8.D.2.C.2.A — c'est le comportement ajouté : la table du DSL prime sur
      celle de la section.

      ⚠️ `getSelectedTableId` rend `""` (section invalide) : si la table
      explicite n'était pas honorée, AUCUNE lecture n'aurait lieu. Le test
      prouve donc bien que l'argument est utilisé.
    */
    const { appels } = installFetchSdk("", { id: [1], nom: ["x"] });
    const s = createGristDataSource("Contacts");
    const rows = await s.fetchRows();
    expect(appels).toEqual(["Contacts"]);
    expect(rows).toEqual([{ id: 1, nom: "x" }]);
  });
});

// ---------------------------------------------------------------------------
// P5.7.3.D2.B — ⚠️ l'abonnement ne doit PAS être retardé par le repli
// ---------------------------------------------------------------------------

describe("⚠️ abonnement AVANT tout `await` — piège du flux sans mémoire", () => {
  test("le repli `fetchTable` n'empêche PAS l'abonnement à `onRecords`", async () => {
    /*
      Publipostage-Plus (`grist-api.js:298-332`) : « Grist n'a pas d'offRecord
      et ne rejoue pas les messages ». Une souscription posée après un `await`
      perd l'événement précédent.

      Le repli `fetchTable` introduit un `await` : si l'abonnement était posé
      après lui, le flux resterait SANS abonné dès que le repli réussit —
      c'est-à-dire dans le cas NORMAL.
    */
    const appelsPush: unknown[] = [];
    win().grist = {
      onRecords: (cb: (rows: unknown) => void) => {
        appelsPush.push(cb);
        return undefined;
      },
      getSelectedTableId: () => "Projects",
      docApi: { fetchTable: () => Promise.resolve({ id: [1], nom: ["via repli"] }) },
    };

    const s = createGristDataSource("T");
    const rows = await s.fetchRows();

    expect(rows).toEqual([{ id: 1, nom: "via repli" }]);
    // ⚠️ LA garantie : un abonné existe malgré le repli.
    expect(appelsPush).toHaveLength(1);
  });

  test("après un repli réussi, les notifications du flux sont REÇUES", async () => {
    let cbFlux: ((rows: unknown) => void) | undefined;
    win().grist = {
      onRecords: (cb: (rows: unknown) => void) => {
        cbFlux = cb;
        return undefined;
      },
      getSelectedTableId: () => "Projects",
      docApi: { fetchTable: () => Promise.resolve({ id: [1], nom: ["initial"] }) },
    };

    const s = createGristDataSource("T");
    await s.fetchRows();                 // passe par le repli

    // Le flux continue d'arriver : il doit être capté.
    const recues: GristBlocksRow[][] = [];
    s.subscribe!((r) => recues.push(r));
    cbFlux!([{ id: 1, nom: "modifié" }]);

    expect(recues).toHaveLength(1);
    expect(recues[0]).toEqual([{ id: 1, nom: "modifié" }]);
  });

  test("l'abonnement reste UNIQUE même en passant par le repli", async () => {
    let compteur = 0;
    win().grist = {
      onRecords: () => {
        compteur += 1;
        return undefined;
      },
      getSelectedTableId: () => "Projects",
      docApi: { fetchTable: () => Promise.resolve({ id: [1], nom: ["x"] }) },
    };

    await createGristDataSource("T").fetchRows();
    await createGristDataSource("T").fetchRows();
    await createGristDataSource("T").fetchRows();

    expect(compteur).toBe(1);
  });
});
