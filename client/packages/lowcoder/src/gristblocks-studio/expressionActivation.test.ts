/**
 * GristBlocks — P5.7.3.D2.A : capacités indépendantes et activation explicite.
 *
 * ⚠️ Cette suite documente un CHANGEMENT DE RÈGLE assumé :
 *
 *   AVANT : la présence de `window.grist` refusait les expressions.
 *   APRÈS : seule l'activation explicite par URL compte.
 *
 * Le refus par défaut est conservé ; c'est l'environnement qui ne bloque plus.
 * Cette activation fait exécuter du JavaScript natif Lowcoder dans une page à
 * accès complet — usage de DÉVELOPPEMENT, non publiable en l'état.
 */
jest.mock("rehype-raw", () => ({ __esModule: true, default: (o: unknown) => o }), {
  virtual: true,
});

import { assertDslAllowed, isExperimentalExpressionsAllowed, ALLOWED_QUERY_COMP_TYPES } from "@gristblocks/grist-bridge";
import { PILOT_QUERY_DSL, PILOT_QUERY_ONLY_DSL } from "./studioPage";

type AnyWin = Record<string, unknown>;
const win = () => window as unknown as AnyWin;

const setSdk = (present: boolean) => {
  if (present) win().grist = { onRecords: () => undefined };
  else delete win().grist;
};

/** Contexte widget : Queries seules, expressions NON activées. */
const QUERIES_ONLY = { allowQueriesIn: true } as const;
/** Contexte complet : les deux capacités. */
const BOTH = { allowQueriesIn: true, allowExpressionsIn: true } as const;

afterEach(() => setSdk(false));

// ---------------------------------------------------------------------------
describe("1 & 2 & 3. activation explicite des expressions", () => {
  test("1. SANS activation : interdites, standalone comme widget", () => {
    setSdk(false);
    expect(isExperimentalExpressionsAllowed("")).toBe(false);

    setSdk(true);
    expect(isExperimentalExpressionsAllowed("")).toBe(false);
  });

  test("2. AVEC activation en standalone : autorisées", () => {
    setSdk(false);
    expect(isExperimentalExpressionsAllowed("?gbExperimentalExpressions=1")).toBe(true);
  });

  test("3. ⚠️ AVEC activation DANS le widget Grist : autorisées", () => {
    setSdk(true);
    // C'est le changement : le SDK n'entraîne plus un refus automatique.
    expect(isExperimentalExpressionsAllowed("?gbExperimentalExpressions=1")).toBe(true);
  });

  test("la valeur doit être exactement `1`", () => {
    setSdk(true);
    for (const v of ["0", "true", "yes", ""]) {
      expect(isExperimentalExpressionsAllowed(`?gbExperimentalExpressions=${v}`)).toBe(
        false
      );
    }
  });

  test("aucune dépendance à la présence du SDK", () => {
    const url = "?gbExperimentalExpressions=1&gbWidget=1";
    setSdk(false);
    const sansSdk = isExperimentalExpressionsAllowed(url);
    setSdk(true);
    const avecSdk = isExperimentalExpressionsAllowed(url);
    expect(sansSdk).toBe(avecSdk);
    expect(sansSdk).toBe(true);
  });
});

// ---------------------------------------------------------------------------
describe("4 & 5. Queries indépendantes des expressions", () => {
  const dsl = (over: Record<string, unknown> = {}) => ({
    ui: { layout: {}, items: {} },
    queries: [{ compType: "grist", name: "demoUsers", id: "q1", comp: {} }],
    settings: { title: "T", themeId: "default-theme-id" },
    ...over,
  });

  test("4. Query `grist` acceptée SANS les expressions", () => {
    expect(() => assertDslAllowed(dsl(), QUERIES_ONLY)).not.toThrow();
  });

  test("4b. Query `grist` refusée SANS `allowQueriesIn`, même avec expressions", () => {
    expect(() =>
      assertDslAllowed(dsl(), { allowExpressionsIn: true })
    ).toThrow(/pas autorisé/);
  });

  test("5. Queries JavaScript et SQL toujours interdites", () => {
    for (const t of ["js", "alasql", "sql", "mysql", "restApi", "graphql"]) {
      expect(() =>
        assertDslAllowed(
          { ...dsl(), queries: [{ compType: t, name: "q", comp: {} }] },
          BOTH
        )
      ).toThrow(/type de Query non autorisé/);
    }
    // Et la liste blanche n'a pas été élargie.
    expect(Array.from(ALLOWED_QUERY_COMP_TYPES)).toEqual(["grist"]);
  });
});

// ---------------------------------------------------------------------------
describe("6. Query + expression : les DEUX capacités sont requises", () => {
  const dslAvecExpression = () => ({
    ui: {
      layout: { b1: { i: "b1", x: 0, y: 0, w: 6, h: 5 } },
      items: {
        b1: { compType: "button", name: "b", comp: { text: "Hello {{ demoUsers.data[0].name }}." } },
      },
    },
    queries: [{ compType: "grist", name: "demoUsers", id: "q1", comp: {} }],
    settings: { title: "T", themeId: "default-theme-id" },
  });

  test("⚠️ REFUSÉ avec les Queries seules (expression présente)", () => {
    expect(() => assertDslAllowed(dslAvecExpression(), QUERIES_ONLY)).toThrow(
      /expression dynamique/
    );
  });

  test("⚠️ REFUSÉ avec les expressions seules (Query présente)", () => {
    expect(() =>
      assertDslAllowed(dslAvecExpression(), { allowExpressionsIn: true })
    ).toThrow(/pas autorisé/);
  });

  test("ACCEPTÉ avec les DEUX capacités", () => {
    expect(() => assertDslAllowed(dslAvecExpression(), BOTH)).not.toThrow();
  });

  test("REFUSÉ sans aucune capacité", () => {
    expect(() => assertDslAllowed(dslAvecExpression())).toThrow();
  });

  test("l'exception d'expression reste bornée à `comp.text`", () => {
    const d = dslAvecExpression();
    (d.settings as Record<string, unknown>).title = "{{ x }}";
    expect(() => assertDslAllowed(d, BOTH)).toThrow(/expression dynamique/);
  });
});

// ---------------------------------------------------------------------------
describe("7. aucun changement du DSL pendant l'évaluation", () => {
  test("le DSL du pilote complet est inchangé après validation", () => {
    const copie = JSON.parse(JSON.stringify(PILOT_QUERY_DSL));
    const avant = JSON.stringify(copie);

    expect(() => assertDslAllowed(copie, BOTH)).not.toThrow();
    expect(JSON.stringify(copie)).toBe(avant);
  });

  test("le DSL « Query seule » passe avec `allowQueriesIn` SEUL", () => {
    const copie = JSON.parse(JSON.stringify(PILOT_QUERY_ONLY_DSL));
    const avant = JSON.stringify(copie);

    expect(() => assertDslAllowed(copie, QUERIES_ONLY)).not.toThrow();
    expect(JSON.stringify(copie)).toBe(avant);
  });

  /**
   * ⚠️ MISE À JOUR — les composants du pilote ont été RETIRÉS (canvas vide).
   *
   * `PILOT_QUERY_DSL` ne contient donc PLUS d'expression : il est désormais
   * acceptable avec `allowQueriesIn` seul. La garantie testée est que le
   * pilote reste SANS expression — ce qui est plus strict que l'ancienne
   * assertion, puisqu'on vérifie l'absence plutôt que le refus.
   */
  test("⚠️ le pilote COMPLET ne contient AUCUNE expression", () => {
    const valeurs: string[] = [];
    const collecte = (v: unknown): void => {
      if (typeof v === "string") valeurs.push(v);
      else if (Array.isArray(v)) v.forEach(collecte);
      else if (v && typeof v === "object") Object.values(v).forEach(collecte);
    };
    collecte(PILOT_QUERY_DSL);

    for (const v of valeurs) {
      expect(v).not.toContain("{{");
      expect(v).not.toContain("}}");
    }
    // Et il passe donc avec les seules Queries activées.
    expect(() => assertDslAllowed(PILOT_QUERY_DSL, QUERIES_ONLY)).not.toThrow();
  });

  test("`PILOT_QUERY_ONLY_DSL` ne contient AUCUNE expression", () => {
    // ⚠️ On inspecte les VALEURS, pas la sérialisation JSON : `}}` y apparaît
    // comme simple accolade fermante, ce qui fausserait le test.
    const valeurs: string[] = [];
    const collecte = (v: unknown): void => {
      if (typeof v === "string") valeurs.push(v);
      else if (Array.isArray(v)) v.forEach(collecte);
      else if (v && typeof v === "object") Object.values(v).forEach(collecte);
    };
    collecte(PILOT_QUERY_ONLY_DSL);

    for (const v of valeurs) {
      expect(v).not.toContain("{{");
      expect(v).not.toContain("}}");
    }
    // Et le canvas est bien vide.
    expect(PILOT_QUERY_ONLY_DSL.ui.items).toEqual({});
    expect(PILOT_QUERY_ONLY_DSL.ui.layout).toEqual({});
  });
});
