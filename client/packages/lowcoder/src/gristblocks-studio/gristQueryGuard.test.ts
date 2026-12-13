/**
 * GristBlocks — P5.7.2 C2 : garde et type de Query `grist`.
 *
 * Vérifie que `queries` n'est accepté qu'en mode expérimental, uniquement pour
 * le type `grist`, et que ce type ne peut porter AUCUNE configuration
 * exécutable.
 */
jest.mock("rehype-raw", () => ({ __esModule: true, default: (o: unknown) => o }), {
  virtual: true,
});

import { assertDslAllowed, DslGuardError, ALLOWED_QUERY_COMP_CONFIG, ALLOWED_QUERY_COMP_TYPES, isAllowedQueryCompType } from "@gristblocks/grist-bridge";


/**
 * ⚠️ MISE À JOUR P5.7.3.D2.A — les deux capacités sont désormais DISTINCTES.
 *
 * `allowQueriesIn` autorise la présence de `queries` ; `allowExpressionsIn`
 * autorise les `{{…}}`. Ce fichier teste les QUERIES : il utilise donc
 * `allowQueriesIn`, et garde `allowExpressionsIn` pour les cas qui en ont
 * besoin.
 */
const WIDGET = { allowQueriesIn: true } as const;
const EXPERIMENTAL = { allowQueriesIn: true, allowExpressionsIn: true } as const;

/** DSL minimal valide, avec les queries fournies. */
const dslWith = (queries: unknown) => ({
  ui: {
    layout: { b1: { i: "b1", x: 0, y: 0, w: 6, h: 5 } },
    items: { b1: { compType: "button", name: "b", comp: { text: "ok" } } },
  },
  settings: { title: "T", themeId: "default-theme-id" },
  queries,
});

const gristQuery = (over: Record<string, unknown> = {}) => ({
  compType: "grist",
  name: "demoUsers",
  id: "q1",
  comp: {},
  triggerType: "automatic",
  ...over,
});

// ---------------------------------------------------------------------------
describe("liste blanche : un seul type autorisé", () => {
  test("`grist` est le seul type autorisé", () => {
    expect(Array.from(ALLOWED_QUERY_COMP_TYPES)).toEqual(["grist"]);
    expect(isAllowedQueryCompType("grist")).toBe(true);
  });

  test("les types EXÉCUTABLES restent refusés", () => {
    for (const t of ["js", "alasql", "restApi", "graphql", "sql", "mongo"]) {
      expect(isAllowedQueryCompType(t)).toBe(false);
    }
  });

  test("`grist` n'accepte QU'UNE clé : `table` — et aucun code", () => {
    /*
      ⚠️ P5.8.D.2.C.2.A — assertion MISE À JOUR, intention PRÉSERVÉE.

      Elle vérifiait qu'AUCUNE clé n'était acceptée. Le lot de sélection de
      table ouvre `table`, ce qui rend l'ancienne attente fausse — mais
      l'intention reste : **aucune configuration exécutable**.

      On vérifie donc la propriété qui compte : une SEULE clé ouverte, et
      c'est un nom de table, pas un contrôle de code.
    */
    expect(Array.from(ALLOWED_QUERY_COMP_CONFIG.grist)).toEqual(["table"]);
    // ⚠️ Aucune clé pouvant porter du code ou une structure arbitraire.
    for (const interdit of ["js", "script", "sql", "code", "function", "query", "headers"]) {
      expect(Array.from(ALLOWED_QUERY_COMP_CONFIG.grist)).not.toContain(interdit);
    }
  });
});

// ---------------------------------------------------------------------------
describe("`queries` sans `allowQueriesIn`", () => {
  test("REFUSÉ sans option", () => {
    expect(() => assertDslAllowed(dslWith([gristQuery()]))).toThrow(DslGuardError);
    expect(() => assertDslAllowed(dslWith([gristQuery()]))).toThrow(/pas autorisé/);
  });

  test("⚠️ REFUSÉ avec `allowExpressionsIn` SEUL (capacités découplées)", () => {
    // Changement P5.7.3.D2.A : les expressions n'autorisent plus implicitement
    // la présence de Queries. Le refus porte sur la clé, pas sur le contenu.
    expect(() =>
      assertDslAllowed(dslWith([gristQuery()]), { allowExpressionsIn: true })
    ).toThrow(/pas autorisé/);
  });

  test("accepté AVEC l'option", () => {
    expect(() => assertDslAllowed(dslWith([gristQuery()]), WIDGET)).not.toThrow();
  });

  test("`queries` absent reste accepté, avec ou sans option", () => {
    expect(() => assertDslAllowed(dslWith(undefined))).not.toThrow();
    expect(() => assertDslAllowed(dslWith(undefined), WIDGET)).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
describe("structure d'une Query", () => {
  test("un type non autorisé est refusé", () => {
    expect(() =>
      assertDslAllowed(dslWith([gristQuery({ compType: "js" })]), WIDGET)
    ).toThrow(/type de Query non autorisé/);
  });

  test("une clé inconnue est refusée", () => {
    expect(() =>
      assertDslAllowed(dslWith([gristQuery({ extra: 1 })]), WIDGET)
    ).toThrow(/clé « extra » inconnue/);
  });

  test("un nom vide ou dupliqué est refusé", () => {
    expect(() =>
      assertDslAllowed(dslWith([gristQuery({ name: "" })]), WIDGET)
    ).toThrow(/chaîne non vide/);
    expect(() =>
      assertDslAllowed(
        dslWith([gristQuery(), gristQuery({ id: "q2" })]),
        EXPERIMENTAL
      )
    ).toThrow(/dupliqué/);
  });

  test("`queries` doit être un tableau", () => {
    expect(() => assertDslAllowed(dslWith({}), WIDGET)).toThrow(/tableau/);
  });
});

// ---------------------------------------------------------------------------
describe("aucune configuration exécutable", () => {
  test("une clé dans `comp` est REFUSÉE (configuration vide)", () => {
    for (const bad of ["script", "sql", "code", "fn"]) {
      expect(() =>
        assertDslAllowed(dslWith([gristQuery({ comp: { [bad]: "x" } })]), WIDGET)
      ).toThrow(/configuration .* non autorisée/);
    }
  });

  test("un `comp` non-objet est refusé", () => {
    expect(() =>
      assertDslAllowed(dslWith([gristQuery({ comp: "texte" })]), WIDGET)
    ).toThrow(/objet attendu/);
  });

  test("les déclencheurs additionnels non nécessaires sont refusés", () => {
    for (const field of ["periodic", "depQueryName", "delayTime"]) {
      expect(() =>
        assertDslAllowed(
          dslWith([gristQuery({ [field]: field === "periodic" ? true : "x" })]),
          EXPERIMENTAL
        )
      ).toThrow(/déclencheur .* non autorisé/);
    }
  });

  test("`onEvent` non vide est refusé", () => {
    expect(() =>
      assertDslAllowed(dslWith([gristQuery({ onEvent: [{}] })]), WIDGET)
    ).toThrow(/onEvent/);
  });

  test("`triggerType: automatic` reste accepté (exécution initiale)", () => {
    expect(() =>
      assertDslAllowed(dslWith([gristQuery({ triggerType: "automatic" })]), WIDGET)
    ).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
describe("non-régression du garde", () => {
  test("`settings` et `refTree` restent protégés", () => {
    const dsl: any = dslWith([gristQuery()]);
    dsl.settings.title = "{{ x }}";
    expect(() => assertDslAllowed(dsl, EXPERIMENTAL)).toThrow(/expression dynamique/);

    const dsl2: any = dslWith([gristQuery()]);
    dsl2.refTree = { value: "{{ x }}" };
    expect(() => assertDslAllowed(dsl2, EXPERIMENTAL)).toThrow(/expression dynamique/);
  });

  test("`tempStates` reste validé (D3.2)", () => {
    const dsl: any = dslWith([gristQuery()]);
    dsl.tempStates = [{ name: "User", value: "{invalid" }];
    expect(() => assertDslAllowed(dsl, EXPERIMENTAL)).toThrow(/JSON invalide/);
  });

  test("le texte du Button reste refusé sans option", () => {
    const dsl: any = dslWith(undefined);
    dsl.ui.items.b1.comp.text = "{{ demoUsers.data[0].name }}";
    // Sans expressions : refusé.
    expect(() => assertDslAllowed(dsl)).toThrow(/expression dynamique/);
    // ⚠️ Et TOUJOURS refusé en contexte widget (Queries seules).
    expect(() => assertDslAllowed(dsl, WIDGET)).toThrow(/expression dynamique/);
  });
});