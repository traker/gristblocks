/**
 * GristBlocks — P5.6.8 / D3.2 : mode expérimental d'expressions `{{…}}`.
 *
 * ⚠️ Ce mode autorise l'exécution de JavaScript natif Lowcoder. Il est réservé
 * au développement local isolé, avec des données fictives.
 *
 * Ces tests vérifient surtout ce qu'il NE fait PAS : le garde standard reste
 * inchangé, et l'exception est strictement bornée.
 */
import { assertDslAllowed, DslGuardError, isExperimentalExpressionsAllowed, isExperimentalPath } from "@gristblocks/grist-bridge";

/** DSL minimal avec un Button portant une expression. */
const dslWithButtonText = (text: string) => ({
  ui: {
    layout: { b1: { i: "b1", x: 0, y: 0, w: 6, h: 5 } },
    items: {
      b1: { compType: "button", name: "submitButton", comp: { text } },
    },
  },
  settings: { title: "Test", themeId: "default-theme-id" },
});

const allowButtonText = { allowExpressionsIn: true };

// ---------------------------------------------------------------------------
describe("le garde STANDARD reste inchangé", () => {
  test("sans option, une expression dans le texte du Button est REJETÉE", () => {
    expect(() => assertDslAllowed(dslWithButtonText("Hello {{ User.name }}."))).toThrow(
      DslGuardError
    );
    expect(() => assertDslAllowed(dslWithButtonText("Hello {{ User.name }}."))).toThrow(
      /expression dynamique/
    );
  });

  test("sans option, une expression ailleurs reste rejetée", () => {
    const dsl = dslWithButtonText("ok");
    (dsl.ui.items.b1.comp as any).placeholder = "{{ x }}";
    expect(() => assertDslAllowed(dsl)).toThrow(/expression dynamique/);
  });

  test("un texte SANS expression passe, avec ou sans option", () => {
    expect(() => assertDslAllowed(dslWithButtonText("Hello."))).not.toThrow();
    expect(() => assertDslAllowed(dslWithButtonText("Hello."), allowButtonText)).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
describe("l'exception est strictement bornée", () => {
  test("elle autorise le texte du Button quand elle est fournie", () => {
    expect(() =>
      assertDslAllowed(dslWithButtonText("Hello {{ User.name }}."), allowButtonText)
    ).not.toThrow();
  });

  test("elle n'autorise PAS une expression dans une AUTRE propriété", () => {
    // `settings.title` n'est pas dans les chemins autorisés.
    const dsl = {
      ...dslWithButtonText("ok"),
      settings: { title: "{{ x }}", themeId: "default-theme-id" },
    };
    expect(() => assertDslAllowed(dsl, allowButtonText)).toThrow(/expression dynamique/);
  });

  test("elle n'autorise PAS une expression dans le comp d'un hook", () => {
    const dsl = {
      ...dslWithButtonText("ok"),
      hooks: [{ compType: "toast", name: "toast", comp: { title: "{{ x }}" } }],
    };
    expect(() => assertDslAllowed(dsl, allowButtonText)).toThrow(/expression dynamique/);
  });

  test("elle n'autorise PAS une expression dans `refTree`", () => {
    const dsl = { ...dslWithButtonText("ok"), refTree: { value: "{{ x }}" } };
    expect(() => assertDslAllowed(dsl, allowButtonText)).toThrow(/expression dynamique/);
  });

  /**
   * ⚠️ MISE À JOUR P5.7.4.C — la portée est passée de `.comp.text` à `comp.*`.
   *
   * Ce qui change : TOUS les champs de configuration d'un composant acceptent
   * désormais une expression (premier niveau ET imbriqués).
   *
   * Ce qui NE change PAS : le chemin doit viser `comp`, et rien d'autre.
   * L'identité du composant (`name`, `compType`), le conteneur, et tout ce qui
   * est hors `ui.items` restent refusés.
   */
  test("⚠️ `comp.*` est autorisé — premier niveau et imbriqué", () => {
    // Premier niveau.
    expect(isExperimentalPath("$.ui.items.b1.comp.text")).toBe(true);
    expect(isExperimentalPath("$.ui.items.b1.comp.defaultValue")).toBe(true);
    expect(isExperimentalPath("$.ui.items.b1.comp.placeholder")).toBe(true);
    // Imbriqué : autorisé depuis P5.7.4.C.
    expect(isExperimentalPath("$.ui.items.b1.comp.options.manual.manual")).toBe(true);
    expect(isExperimentalPath("$.ui.items.b1.comp.data.0.value")).toBe(true);
    // Plusieurs composants.
    expect(isExperimentalPath("$.ui.items.autre.comp.text")).toBe(true);
  });

  test("⚠️ tout ce qui n'est PAS sous `comp` reste refusé", () => {
    // Identité du composant : hors `comp`.
    expect(isExperimentalPath("$.ui.items.b1.name")).toBe(false);
    expect(isExperimentalPath("$.ui.items.b1.compType")).toBe(false);
    // Le composant entier, ou le conteneur.
    expect(isExperimentalPath("$.ui.items.b1")).toBe(false);
    expect(isExperimentalPath("$.ui.items")).toBe(false);
    // Hors `ui.items`.
    expect(isExperimentalPath("$.settings.title")).toBe(false);
    expect(isExperimentalPath("$.refTree.value")).toBe(false);
    expect(isExperimentalPath("$.preload.script")).toBe(false);
    expect(isExperimentalPath("$.ui.layout.b1.x")).toBe(false);
    // Un champ dont le nom COMMENCE par `comp` sans être `comp`.
    expect(isExperimentalPath("$.ui.items.b1.composant.text")).toBe(false);
  });

  test("les autres règles du garde restent actives en mode expérimental", () => {
    // Composant interdit : refusé même avec l'option.
    const dsl = dslWithButtonText("Hello {{ User.name }}.");
    dsl.ui.items.b1.compType = "iframe";
    expect(() => assertDslAllowed(dsl, allowButtonText)).toThrow();
  });
});

// ---------------------------------------------------------------------------
describe("activation du mode expérimental", () => {
  test("INACTIF sans paramètre d'URL", () => {
    expect(isExperimentalExpressionsAllowed("")).toBe(false);
    expect(isExperimentalExpressionsAllowed("?foo=bar")).toBe(false);
  });

  test("INACTIF avec une valeur autre que 1", () => {
    expect(isExperimentalExpressionsAllowed("?gbExperimentalExpressions=0")).toBe(false);
    expect(isExperimentalExpressionsAllowed("?gbExperimentalExpressions=true")).toBe(false);
  });

  test("ACTIF sur demande explicite", () => {
    expect(isExperimentalExpressionsAllowed("?gbExperimentalExpressions=1")).toBe(true);
  });

  test("ACTIF par la préférence locale (sans paramètre d'URL)", () => {
    localStorage.setItem("gbExperimentalExpressions", "1");
    try {
      expect(isExperimentalExpressionsAllowed()).toBe(true);
      // Le paramètre explicite reste prioritaire et ignore la préférence.
      expect(isExperimentalExpressionsAllowed("")).toBe(false);
    } finally {
      localStorage.removeItem("gbExperimentalExpressions");
    }
  });

  test("REFUSÉ si le SDK Grist est présent dans la page", () => {
    const original = (globalThis as any).window;
    (globalThis as any).window = { location: { search: "?gbExperimentalExpressions=1" }, grist: {} };
    try {
      expect(isExperimentalExpressionsAllowed()).toBe(false);
    } finally {
      (globalThis as any).window = original;
    }
  });
});
