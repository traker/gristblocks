/**
 * GristBlocks — P5.7.3.B / P5.7.5.C : frontière Grist (`gristHost`).
 *
 * ⚠️ MISE À JOUR P5.7.5.C — la règle a été INVERSÉE sur décision explicite.
 *
 * Avant : le widget exigeait un marqueur explicite (`gbWidget=1` ou
 * `window.__GRISTBLOCKS_WIDGET__`), tout le reste étant standalone.
 *
 * Maintenant : le contrat WIDGET est le DÉFAUT. Seul `?demo=1` déclare le
 * standalone de démonstration. Le SDK reste nécessaire (sans lui, aucun hôte
 * n'est joignable), mais il ne suffit plus à trancher — c'est `?demo=1` qui
 * tranche, dans l'autre sens.
 */
jest.mock("rehype-raw", () => ({ __esModule: true, default: (o: unknown) => o }), {
  virtual: true,
});

import {
  DEMO_FLAG,
  WIDGET_MARKER,
  initGristHost,
  isGristWidgetContext,
  setEditOptionsHandler,
  __resetGristHostForTests,
} from "./gristHost";

type AnyWin = Record<string, unknown>;

const win = () => window as unknown as AnyWin;

/** Pose un SDK factice, avec compteur d'appels à `ready`. */
function setSdk(opts: { failing?: boolean } = {}): { appels: unknown[] } {
  const appels: unknown[] = [];
  win().grist = {
    ready: (o: unknown) => {
      appels.push(o);
      if (opts.failing) return Promise.reject(new Error("refusé"));
      return Promise.resolve();
    },
  };
  return { appels };
}

function clearContext() {
  delete win().grist;
  delete win()[WIDGET_MARKER];
}

beforeEach(() => {
  __resetGristHostForTests();
  clearContext();
});
afterEach(() => {
  __resetGristHostForTests();
  clearContext();
});

// ---------------------------------------------------------------------------
describe("critère de contexte", () => {
  test("SDK absent → jamais un widget", () => {
    expect(isGristWidgetContext("")).toBe(false);
    expect(isGristWidgetContext(`?${DEMO_FLAG}=1`)).toBe(false);
  });

  test("⚠️ SDK PRÉSENT, sans `?demo=1` → WIDGET (c'est le DÉFAUT)", () => {
    setSdk();
    // C'est LE changement P5.7.5.C : le contrat widget est le mode normal.
    expect(isGristWidgetContext("")).toBe(true);
    // Les paramètres injectés par Grist ne changent rien non plus.
    expect(isGristWidgetContext("?access=full&readonly=false&culture=fr-FR")).toBe(
      true
    );
    // Et l'ancienne clé reste acceptée, sans effet.
    expect(isGristWidgetContext("?gbWidget=1")).toBe(true);
  });

  test("SDK présent + marqueur global → widget (marqueur historique)", () => {
    setSdk();
    win()[WIDGET_MARKER] = true;
    expect(isGristWidgetContext("")).toBe(true);
  });

  test("⚠️ `?demo=1` → standalone, MÊME avec SDK et marqueur", () => {
    setSdk();
    expect(isGristWidgetContext(`?${DEMO_FLAG}=1`)).toBe(false);
    win()[WIDGET_MARKER] = true;
    expect(isGristWidgetContext(`?${DEMO_FLAG}=1`)).toBe(false);
  });

  test("le paramètre de démonstration exige la valeur exacte `1`", () => {
    setSdk();
    // Toute autre valeur laisse le contrat widget s'appliquer.
    expect(isGristWidgetContext(`?${DEMO_FLAG}=0`)).toBe(true);
    expect(isGristWidgetContext(`?${DEMO_FLAG}=true`)).toBe(true);
    expect(isGristWidgetContext("?autre=1")).toBe(true);
  });

  test("un SDK sans `ready` exploitable n'est pas un hôte", () => {
    win().grist = { autre: 1 };
    expect(isGristWidgetContext("")).toBe(false);

    win().grist = { ready: "pas une fonction" };
    expect(isGristWidgetContext("")).toBe(false);
  });
});

// ---------------------------------------------------------------------------
describe("initialisation", () => {
  test("standalone (`?demo=1`) : `ready()` n'est JAMAIS appelé", async () => {
    const { appels } = setSdk();
    const r = await initGristHost(`?${DEMO_FLAG}=1`);
    expect(r).toBe(false);
    expect(appels).toHaveLength(0);
  });

  test("widget (défaut) : `ready({requiredAccess:'full'})` appelé UNE fois", async () => {
    const { appels } = setSdk();
    const r = await initGristHost("");
    expect(r).toBe(true);
    expect(appels).toHaveLength(1);
    expect(appels[0]).toMatchObject({ requiredAccess: "full" });
    // ⚠️ P7.18 — « Open configuration » est branché dès le ready.
    expect(typeof (appels[0] as any).onEditOptions).toBe("function");
  });

  test("appels répétés : `ready()` reste unique (mémoïsation)", async () => {
    const { appels } = setSdk();
    await initGristHost("");
    await initGristHost("");
    await initGristHost("");
    expect(appels).toHaveLength(1);
  });

  test("un REJET de l'hôte ne produit NI exception NI rejection non gérée", async () => {
    setSdk({ failing: true });

    /*
      ⚠️ Ce test a changé de sens avec P5.7.3.B.

      Avant, `ready()` était `await`é : un rejet rendait `false`. Depuis que
      l'appel est traité SANS attendre une promesse (le SDK réel rend
      `undefined`), l'appel EST émis dès lors que le contexte est reconnu —
      donc le résultat est `true`, même si l'hôte refuse ensuite.

      Ce qui reste garanti, et que ce test vérifie :
        - aucune exception ne remonte ;
        - aucune rejection NON GÉRÉE ne fait tomber le processus.
    */
    const rejets: unknown[] = [];
    const onRejet = (r: unknown) => rejets.push(r);
    process.on("unhandledRejection", onRejet);

    await expect(initGristHost("")).resolves.toBe(true);
    // Laisse le microtask du rejet se propager s'il n'était pas capté.
    await new Promise((r) => setTimeout(r, 20));

    process.off("unhandledRejection", onRejet);
    expect(rejets).toHaveLength(0);
  });

  test("aucun accès réseau, stockage ou donnée dans le module", async () => {
    const fs = await import("fs");
    const path = await import("path");
    const src = fs.readFileSync(path.join(__dirname, "gristHost.ts"), "utf8");
    const code = src
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/\/\/[^\n]*/g, "");

    expect(code).not.toMatch(/\bfetch\s*\(/);
    expect(code).not.toMatch(/localStorage|IndexedDB|sessionStorage/);
    // Aucune donnée : ni fetchTable, ni fetchSelectedTable, ni onRecord.
    expect(code).not.toMatch(/fetchTable|fetchSelectedTable|onRecord|onRecords/);
    expect(code).not.toMatch(/docApi/);
  });
});

// ---------------------------------------------------------------------------
describe("mode expérimental et SDK", () => {
  /**
   * ⚠️ MISE À JOUR P5.7.3.D2.A — la règle a changé, sur décision explicite.
   *
   * Avant : la présence de `window.grist` refusait le mode expérimental, ce qui
   * interdisait toute démonstration d'expression sur des données Grist, même
   * fictives.
   *
   * Maintenant : seule l'activation EXPLICITE compte. Le refus par défaut est
   * conservé, mais l'environnement ne bloque plus.
   *
   * ⚠️ Conséquence assumée : dans un widget Grist, cette option fait exécuter
   * du JavaScript natif Lowcoder dans une page qui détient un accès complet au
   * document. Réservé au développement, pas publié.
   */
  test("avec activation explicite, le mode est autorisé MÊME si le SDK est là", async () => {
    const { isExperimentalExpressionsAllowed } = await import("./dslGuard");
    setSdk();
    expect(isExperimentalExpressionsAllowed("?gbExperimentalExpressions=1")).toBe(true);
  });

  test("sans activation explicite, le mode reste REFUSÉ", async () => {
    const { isExperimentalExpressionsAllowed } = await import("./dslGuard");
    setSdk();
    expect(isExperimentalExpressionsAllowed("")).toBe(false);
    expect(isExperimentalExpressionsAllowed("?gbExperimentalExpressions=0")).toBe(false);
  });

  test("l'activation explicite fonctionne aussi sans SDK (standalone)", async () => {
    const { isExperimentalExpressionsAllowed } = await import("./dslGuard");
    expect(isExperimentalExpressionsAllowed("?gbExperimentalExpressions=1")).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// ⚠️ P7.18 — « Open configuration » : handler onEditOptions
// ---------------------------------------------------------------------------

describe("onEditOptions", () => {
  test("ready() reçoit onEditOptions et appelle le handler enregistré", async () => {
    const appels: any[] = [];
    win().grist = {
      ready: (o: any) => {
        appels.push(o);
        return Promise.resolve();
      },
    };
    let appelsHandler = 0;
    setEditOptionsHandler(() => {
      appelsHandler += 1;
    });
    await initGristHost("");
    expect(typeof appels[0]?.onEditOptions).toBe("function");
    appels[0].onEditOptions();
    expect(appelsHandler).toBe(1);
    setEditOptionsHandler(null);
  });
});
