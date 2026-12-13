/**
 * GristBlocks — P5.7.3.D2.A : lecture réelle depuis `GristQuery`.
 *
 * Vérifie les DEUX régimes : pilote standalone inchangé, et lecture de la
 * section courante quand le SDK Grist est présent.
 *
 * ⚠️ Le SDK est SIMULÉ. Aucun document Grist réel n'est touché.
 */
jest.mock("rehype-raw", () => ({ __esModule: true, default: (o: unknown) => o }), {
  virtual: true,
});

import { loadComps } from "comps";
import { RootComp } from "comps/comps/rootComp";
import { evalAndReduceWithExposing } from "comps/utils";
import type { QueryResult } from "comps/queries/queryComp";
import { __resetGristSubscriptionForTests, CURRENT_SECTION, isCurrentSection } from "@gristblocks/grist-bridge";

type AnyWin = Record<string, unknown>;
const win = () => window as unknown as AnyWin;

/** SDK factice, au contrat MESURÉ (rend `undefined`). */
function installFakeSdk(): { push: (rows: unknown) => void; abonnements: number } {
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
    push: (rows) => callbacks.forEach((cb) => cb(rows)),
    get abonnements() {
      return state.abonnements;
    },
  };
}

/**
 * ⚠️ ORDRE IMPORTANT : `onRecords` est un FLUX sans mémoire. Une notification
 * émise AVANT qu'un abonné existe est PERDUE — c'est le comportement réel du
 * SDK. Les tests doivent donc s'abonner d'abord (via un premier `run()`), puis
 * pousser.
 */
async function subscribeThenPush(
  run: (a?: Record<string, unknown>) => Promise<QueryResult>,
  push: (rows: unknown) => void,
  rows: unknown
): Promise<void> {
  // 1. Déclenche l'abonnement : la lecture attend, donc on ne l'attend pas.
  void run();
  // Laisse le microtask s'exécuter pour que `ensureSdkSubscription` passe.
  await Promise.resolve();
  await Promise.resolve();
  push(rows);
}

/** Construit une Query `grist` réelle dans un arbre réel, et rend son exécuteur. */
function buildExecutor() {
  const dsl = {
    ui: { layout: {}, items: {} },
    queries: [
      { compType: "grist", name: "demoUsers", id: "q1", comp: {}, triggerType: "automatic" },
    ],
    settings: { title: "T", themeId: "default-theme-id" },
  };
  const root: any = evalAndReduceWithExposing(
    new RootComp({ value: dsl as any, dispatch: () => {} })
  );
  const q: any = Object.values(root.children.queries.children)[0];
  return {
    q,
    root,
    run: (args?: Record<string, unknown>): Promise<QueryResult> =>
      q.getTypeSafeView()({ queryId: "q1", args }),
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
describe("1. pilote STANDALONE — inchangé", () => {
  test("sans SDK : Alice par défaut", async () => {
    const { run } = buildExecutor();
    const r = await run();
    expect(r).toEqual(
      expect.objectContaining({ success: true, data: [{ name: "Alice" }] })
    );
  });

  test("sans SDK : Bob via `params.args.name`", async () => {
    const { run } = buildExecutor();
    const r = await run({ name: "Bob" });
    expect(r.data).toEqual([{ name: "Bob" }]);
  });

  test("sans SDK : `runTime` et `code` restent conformes", async () => {
    const { run } = buildExecutor();
    const r = await run();
    expect(r.code).toBe("SUCCESS");
    expect(typeof r.runTime).toBe("number");
    expect(r.message).toBe("");
  });
});

// ---------------------------------------------------------------------------
describe("2. mode GRIST — lecture du snapshot réel", () => {
  test("les lignes reçues alimentent `QueryResult.data` TELLES QUELLES", async () => {
    const sdk = installFakeSdk();
    const { run } = buildExecutor();

    const lignes = [
      { id: 1, nom: "Alice", prix: 96985, refs: [34], vide: null },
      { id: 2, nom: "Bob", prix: null, refs: null, vide: "" },
    ];
    await subscribeThenPush(run, sdk.push, lignes);
    const r = await run();
    expect(r.success).toBe(true);
    expect(r.data).toEqual(lignes);
  });

  test("aucune transposition ni conversion n'est appliquée", async () => {
    const sdk = installFakeSdk();
    const { run } = buildExecutor();
    // Forme colonnes : elle doit passer TELLE QUELLE (pas de transposition).
    await subscribeThenPush(run, sdk.push, [{ id: [1, 2], nom: ["a", "b"] }]);
    const r = await run();
    expect(r.data).toEqual([{ id: [1, 2], nom: ["a", "b"] }]);
  });

  test("4. une table VIDE donne `data: []` et `success: true`", async () => {
    const sdk = installFakeSdk();
    const { run } = buildExecutor();
    await subscribeThenPush(run, sdk.push, []);
    const r = await run();
    expect(r.data).toEqual([]);
    expect(r.success).toBe(true);
  });

  test("⚠️ `[]` (table vide) n'est PAS confondu avec « non reçu »", async () => {
    // --- Cas A : une notification `[]` a été reçue → SUCCÈS avec table vide.
    const sdkA = installFakeSdk();
    const { run: runA } = buildExecutor();
    await subscribeThenPush(runA, sdkA.push, []);
    const vide = await runA();
    expect(vide.success).toBe(true);
    expect(vide.data).toEqual([]);

    // --- Cas B : AUCUNE notification → ÉCHEC, jamais un faux `[]` silencieux.
    __resetGristSubscriptionForTests();
    delete win().grist;
    installFakeSdk();
    const { run: runB } = buildExecutor();

    jest.useFakeTimers();
    let jamais: QueryResult;
    try {
      const p = runB();
      jest.advanceTimersByTime(5001);
      jamais = await p;
    } finally {
      jest.useRealTimers();
    }

    // La distinction est portée par `success`, pas par `data`.
    expect(jamais.success).toBe(false);
    expect(jamais.code).toBe("GRIST_READ_FAILED");
  });
});

// ---------------------------------------------------------------------------
describe("3 & 5. attente et erreurs — jamais de faux succès", () => {
  test("3. avant la première notification, la lecture ATTEND (contrat D1)", async () => {
    installFakeSdk();
    const { run } = buildExecutor();

    // Le délai n'est pas encore atteint : la Query ne doit pas se résoudre.
    jest.useFakeTimers();
    try {
      const p = run();
      let resolue = false;
      void p.then(() => (resolue = true));
      jest.advanceTimersByTime(100);
      await Promise.resolve();
      expect(resolue).toBe(false);
      jest.advanceTimersByTime(5001);
      await p;
    } finally {
      jest.useRealTimers();
    }
  });

  test("la première notification résout l'attente de la Query", async () => {
    const sdk = installFakeSdk();
    const { run } = buildExecutor();

    const p = run();
    sdk.push([{ id: 7, nom: "Zoe" }]);
    const r = await p;
    expect(r.data).toEqual([{ id: 7, nom: "Zoe" }]);
  });

  test("5. ⚠️ un délai dépassé produit un ÉCHEC explicite, pas un succès vide", async () => {
    installFakeSdk();
    const { run } = buildExecutor();
    jest.useFakeTimers();
    try {
      const p = run();
      jest.advanceTimersByTime(5001);
      const r = await p;

      expect(r.success).toBe(false);
      expect(r.code).toBe("GRIST_READ_FAILED");
      expect(r.message).toMatch(/Aucune notification onRecords/);
      // ⚠️ `data: []` accompagne l'ÉCHEC — il ne doit jamais être lu comme
      // « table vide ». C'est `success` qui tranche.
      expect(r.data).toEqual([]);
    } finally {
      jest.useRealTimers();
    }
  });

  test("un SDK retiré pendant l'attente produit aussi un échec explicite", async () => {
    installFakeSdk();
    const { run } = buildExecutor();
    jest.useFakeTimers();
    try {
      const p = run();
      delete win().grist;                    // le SDK disparaît
      jest.advanceTimersByTime(5001);
      const r = await p;
      expect(r.success).toBe(false);
      expect(r.code).toBe("GRIST_READ_FAILED");
    } finally {
      jest.useRealTimers();
    }
  });
});

// ---------------------------------------------------------------------------
describe("6. abonnements — aucune inscription supplémentaire", () => {
  test("⚠️ plusieurs exécutions ne créent qu'UN SEUL `onRecords`", async () => {
    const sdk = installFakeSdk();
    const { run } = buildExecutor();
    await subscribeThenPush(run, sdk.push, [{ id: 1 }]);

    await run();
    await run();
    await run();

    expect(sdk.abonnements).toBe(1);
  });

  test("exécutions concurrentes → un seul abonnement", async () => {
    const sdk = installFakeSdk();
    const { run } = buildExecutor();
    await subscribeThenPush(run, sdk.push, [{ id: 1 }]);

    await Promise.all([run(), run(), run()]);
    expect(sdk.abonnements).toBe(1);
  });
});

// ---------------------------------------------------------------------------
describe("7. le DSL reste inchangé", () => {
  test("une exécution ne modifie NI le DSL NI `query.data` persisté", async () => {
    const sdk = installFakeSdk();
    const { run, root } = buildExecutor();
    const avant = JSON.stringify(root.toJsonValue());

    await subscribeThenPush(run, sdk.push, [{ id: 1, nom: "Alice" }]);
    await run();

    const apres = JSON.stringify(root.toJsonValue());
    expect(apres).toBe(avant);
    // `data` est un stateComp : jamais persisté.
    expect(JSON.parse(apres).queries[0].data).toBeUndefined();
  });

  test("la Query n'a AUCUNE configuration EXÉCUTABLE", () => {
    /*
      ⚠️ P5.8.D.2.C.2.A — assertion MISE À JOUR, intention PRÉSERVÉE.

      Elle vérifiait `comp === {}`. Le lot de sélection de table a ajouté
      `table`, ce qui rend l'ancienne attente fausse — mais l'INTENTION reste
      entière : **aucun code exécutable** ne doit être persisté dans la Query.

      On vérifie donc désormais la propriété qui compte réellement :
        - `table` est la SEULE clé ;
        - c'est une simple CHAÎNE, jamais un contrôle de code.
    */
    const { q } = buildExecutor();
    expect(q.children.compType.getView()).toBe("grist");
    const comp = q.children.comp.toJsonValue() as Record<string, unknown>;
    expect(Object.keys(comp)).toEqual(["table"]);
    expect(typeof comp.table).toBe("string");
  });
});

// ---------------------------------------------------------------------------
describe("identifiant de section courante", () => {
  test("`CURRENT_SECTION` est explicite et reconnu", () => {
    expect(CURRENT_SECTION).toBe("@section");
    expect(isCurrentSection(CURRENT_SECTION)).toBe(true);
    expect(isCurrentSection("Projects")).toBe(false);
    expect(isCurrentSection("")).toBe(false);
  });
});
