/**
 * GristBlocks — P5.7.3.D2.A : découplage `allowQueriesIn` / `allowExpressionsIn`.
 *
 * ⚠️ Le point central : autoriser la PRÉSENCE d'une Query n'autorise AUCUN
 * JavaScript. Les deux capacités étaient confondues, ce qui interdisait toute
 * Query dans le widget Grist, où les expressions sont légitimement refusées.
 */
jest.mock("rehype-raw", () => ({ __esModule: true, default: (o: unknown) => o }), {
  virtual: true,
});

import { assertDslAllowed, DslGuardError, ALLOWED_QUERY_COMP_TYPES } from "@gristblocks/grist-bridge";

/** Contexte widget : Queries autorisées, expressions REFUSÉES. */
const WIDGET = { allowQueriesIn: true } as const;
/** Contexte expérimental : les deux. */
const EXPERIMENTAL = { allowQueriesIn: true, allowExpressionsIn: true } as const;

const base = (over: Record<string, unknown> = {}) => ({
  ui: {
    layout: { b1: { i: "b1", x: 0, y: 0, w: 6, h: 5 } },
    items: { b1: { compType: "button", name: "b", comp: { text: "ok" } } },
  },
  settings: { title: "T", themeId: "default-theme-id" },
  ...over,
});

const gristQuery = (over: Record<string, unknown> = {}) => ({
  compType: "grist",
  name: "demoUsers",
  id: "demoUsers",
  comp: {},
  triggerType: "automatic",
  ...over,
});

// ---------------------------------------------------------------------------
describe("1. Queries interdites sans `allowQueriesIn`", () => {
  test("option absente → refusé", () => {
    expect(() => assertDslAllowed(base({ queries: [gristQuery()] }))).toThrow(
      /queries.*pas autorisé/
    );
  });

  test("option explicitement fausse → refusé", () => {
    expect(() =>
      assertDslAllowed(base({ queries: [gristQuery()] }), { allowQueriesIn: false })
    ).toThrow(/pas autorisé/);
  });

  test("⚠️ `allowExpressionsIn` SEUL ne suffit PLUS à autoriser les Queries", () => {
    // C'est le découplage : l'ancienne dépendance est rompue.
    expect(() =>
      assertDslAllowed(base({ queries: [gristQuery()] }), { allowExpressionsIn: true })
    ).toThrow(/pas autorisé/);
  });

  test("7. un DSL SANS Query reste accepté, avec ou sans option", () => {
    expect(() => assertDslAllowed(base())).not.toThrow();
    expect(() => assertDslAllowed(base(), WIDGET)).not.toThrow();
    expect(() => assertDslAllowed(base(), EXPERIMENTAL)).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
describe("2. Query `grist` autorisée avec `allowQueriesIn` seul", () => {
  test("Query valide acceptée SANS expressions", () => {
    expect(() => assertDslAllowed(base({ queries: [gristQuery()] }), WIDGET)).not.toThrow();
  });

  test("`grist` reste le SEUL type autorisé", () => {
    expect(Array.from(ALLOWED_QUERY_COMP_TYPES)).toEqual(["grist"]);
  });

  test("plusieurs Queries `grist` valides acceptées", () => {
    expect(() =>
      assertDslAllowed(
        base({ queries: [gristQuery(), gristQuery({ name: "autre", id: "q2" })] }),
        WIDGET
      )
    ).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
describe("3. Les expressions restent REFUSÉES dans cette configuration", () => {
  test("⚠️ `{{…}}` dans un composant est refusé malgré `allowQueriesIn`", () => {
    const dsl = base({ queries: [gristQuery()] });
    (dsl.ui.items.b1.comp as Record<string, unknown>).text = "Hello {{ x }}";
    expect(() => assertDslAllowed(dsl, WIDGET)).toThrow(/expression dynamique/);
  });

  test("`{{…}}` dans `settings` reste refusé", () => {
    const dsl = base({ queries: [gristQuery()] });
    (dsl.settings as Record<string, unknown>).title = "{{ x }}";
    expect(() => assertDslAllowed(dsl, WIDGET)).toThrow(/expression dynamique/);
  });

  test("`{{…}}` dans `refTree` reste refusé", () => {
    const dsl = base({ queries: [gristQuery()], refTree: { value: "{{ x }}" } });
    expect(() => assertDslAllowed(dsl, WIDGET)).toThrow(/expression dynamique/);
  });

  test("8. le standalone expérimental autorise toujours les expressions", () => {
    const dsl = base({ queries: [gristQuery()] });
    (dsl.ui.items.b1.comp as Record<string, unknown>).text = "Hello {{ x }}";
    expect(() => assertDslAllowed(dsl, EXPERIMENTAL)).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
describe("4 & 5. Types exécutables toujours refusés", () => {
  test("4. une Query JavaScript (`js`) est refusée", () => {
    expect(() =>
      assertDslAllowed(base({ queries: [gristQuery({ compType: "js" })] }), WIDGET)
    ).toThrow(/type de Query non autorisé/);
  });

  test("5. une Query SQL (`alasql`, `sql`) est refusée", () => {
    for (const t of ["alasql", "sql", "mysql", "postgres"]) {
      expect(() =>
        assertDslAllowed(base({ queries: [gristQuery({ compType: t })] }), WIDGET)
      ).toThrow(/type de Query non autorisé/);
    }
  });

  test("un type de Query inconnu est refusé", () => {
    expect(() =>
      assertDslAllowed(base({ queries: [gristQuery({ compType: "inconnu" })] }), WIDGET)
    ).toThrow(/type de Query non autorisé/);
  });
});

// ---------------------------------------------------------------------------
describe("6. Configuration exécutable toujours refusée", () => {
  test("⚠️ un champ `script` / `sql` / `code` dans `comp` est refusé", () => {
    for (const champ of ["script", "sql", "code", "fn", "params", "config"]) {
      expect(() =>
        assertDslAllowed(
          base({ queries: [gristQuery({ comp: { [champ]: "x" } })] }),
          WIDGET
        )
      ).toThrow(/configuration .* non autorisée/);
    }
  });

  test("les déclencheurs additionnels restent refusés", () => {
    for (const champ of ["onEvent", "periodic", "depQueryName", "delayTime"]) {
      expect(() =>
        assertDslAllowed(
          base({ queries: [gristQuery({ [champ]: champ === "periodic" ? true : "x" })] }),
          WIDGET
        )
      ).toThrow(/déclencheur/);
    }
  });

  test("une clé inconnue de Query reste refusée", () => {
    expect(() =>
      assertDslAllowed(base({ queries: [gristQuery({ extra: 1 })] }), WIDGET)
    ).toThrow(/clé « extra » inconnue/);
  });
});

// ---------------------------------------------------------------------------
describe("non-régression : la Query n'innocente PAS le composant", () => {
  test("⚠️ Query `grist` + composant avec expression → REFUSÉ", () => {
    /*
      Le test le plus important du découplage : la présence d'une Query
      parfaitement valide ne doit PAS rendre acceptable un composant qui
      contient une expression interdite.
    */
    const dsl = base({ queries: [gristQuery()] });
    (dsl.ui.items.b1.comp as Record<string, unknown>).text =
      "Hello {{ demoUsers.data[0].nom }}";

    expect(() => assertDslAllowed(dsl, WIDGET)).toThrow(/expression dynamique/);

    // Le refus porte bien sur le composant, pas sur la Query.
    try {
      assertDslAllowed(dsl, WIDGET);
    } catch (e) {
      expect(e).toBeInstanceOf(DslGuardError);
      expect(String(e)).toMatch(/\$\.ui\.items\.b1\.comp\.text/);
    }
  });

  test("⚠️ l'inverse : la Query reste validée pour ses PROPRES règles", () => {
    // Une Query malformée échoue même avec un composant parfaitement valide.
    expect(() =>
      assertDslAllowed(base({ queries: [gristQuery({ comp: { script: "x" } })] }), WIDGET)
    ).toThrow(/configuration .* non autorisée/);
  });
});

// ---------------------------------------------------------------------------
describe("9. la validation ne MODIFIE pas le DSL", () => {
  test("le DSL est inchangé après validation", () => {
    const dsl = base({ queries: [gristQuery()] });
    const avant = JSON.stringify(dsl);

    assertDslAllowed(dsl, WIDGET);

    expect(JSON.stringify(dsl)).toBe(avant);
    expect(dsl.queries).toHaveLength(1);
    expect(dsl.ui.items.b1.comp.text).toBe("ok");
  });

  test("un DSL refusé n'est pas non plus altéré", () => {
    const dsl = base({ queries: [gristQuery({ compType: "js" })] });
    const avant = JSON.stringify(dsl);

    expect(() => assertDslAllowed(dsl, WIDGET)).toThrow();
    expect(JSON.stringify(dsl)).toBe(avant);
  });
});

// ---------------------------------------------------------------------------
describe("structure `queries` toujours contrôlée sans expressions", () => {
  test("`queries` non-tableau refusé", () => {
    expect(() => assertDslAllowed(base({ queries: {} }), WIDGET)).toThrow(/tableau/);
  });

  test("nom vide ou dupliqué refusé", () => {
    expect(() =>
      assertDslAllowed(base({ queries: [gristQuery({ name: "" })] }), WIDGET)
    ).toThrow(/chaîne non vide/);
    expect(() =>
      assertDslAllowed(
        base({ queries: [gristQuery(), gristQuery({ id: "q2" })] }),
        WIDGET
      )
    ).toThrow(/dupliqué/);
  });

  test("`comp` non-objet refusé", () => {
    expect(() =>
      assertDslAllowed(base({ queries: [gristQuery({ comp: "texte" })] }), WIDGET)
    ).toThrow(/objet attendu/);
  });
});
