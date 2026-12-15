/**
 * GristBlocks — P6.A.3-B2 : NON-RÉGRESSION des comportements mesurés.
 *
 * ## Rôle
 *
 * Ces tests **figent** les comportements que B2 a introduits et que le rapport
 * a mesurés **sans les protéger par un test**. Ils répondent à une question
 * précise : *si quelqu'un touche à `checkSchema` demain, qu'est-ce qui doit
 * casser pour l'avertir ?*
 *
 * ## ⚠️ Ce que ces tests ne sont PAS
 *
 * Ce ne sont **pas** des tests de sécurité au sens production : B2 n'est pas
 * une validation de sécurité. Ils constatent un **état de développement
 * transitoire**, explicitement accepté comme tel.
 *
 * ## Les trois comportements figés
 *
 * 1. **`select.options`** — la forme native est un OBJET imbriqué
 *    (`{optionType, manual, mapData}`), pas un tableau. Une liste d'options
 *    non vide est acceptée.
 * 2. **Conteneur sous propriété non déclarée** — accepté s'il ne contient que
 *    des composants ordinaires ; ses **capacités** restent refusées.
 * 3. **`expansion.slot` (propriété DÉCLARÉE)** — la fermeture `emptySlot`
 *    reste active. C'est la distinction qui compte : B2 ouvre le défaut, pas
 *    les emplacements déclarés.
 */
import { loadComps } from "comps";
import { assertDslAllowed, DslGuardError } from "@gristblocks/grist-bridge";

beforeAll(async () => {
  await loadComps();
});

// ===========================================================================
// Aides
// ===========================================================================

/** Un composant à la racine de `ui.items`. */
const dsl = (compType: string, comp: unknown) =>
  ({
    ui: {
      layout: { a: { i: "a", h: 4, w: 4, x: 0, y: 0 } },
      items: { a: { compType, comp, name: "a" } },
    },
  }) as any;

/** Capture le refus, ou `null` si accepté. */
function refus(fn: () => void): string | null {
  try {
    fn();
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

/**
 * ⚠️ Forme NATIVE d'`options`, relevée sur `toJsonValue()` du Select :
 *
 *     {"optionType":"manual","manual":{"manual":[{value,label},…]},"mapData":{"data":"[]"}}
 *
 * Un tableau nu (`[{value,label}]`) est REFUSÉ — la forme compte.
 */
const OPTIONS_NATIVES = {
  optionType: "manual",
  manual: {
    manual: [
      { value: "1", label: "Option 1" },
      { value: "2", label: "Option 2" },
    ],
  },
  mapData: { data: "[]" },
};

/** Un conteneur à trois niveaux, tel qu'un slot le sérialise. */
const conteneur = (items: Record<string, unknown>) => ({
  container: { layout: {}, items },
});

/** Un composant ordinaire, sans capacité exécutable. */
const INPUT_ORDINAIRE = { compType: "input", comp: { type: "text", value: "" }, name: "b" };

// ===========================================================================
// 1 — select.options : forme native
// ===========================================================================

describe("1 — `select.options` forme native", () => {
  test("une liste d'options natives NON VIDE est acceptée", () => {
    /*
      ⚠️ Le rapport mesurait l'acceptation de la sérialisation complète, mais
      aucun test ne figeait la forme d'`options`. Celui-ci le fait.

      La forme testée est celle que le comp produit réellement — un OBJET
      imbriqué. C'est `manual.manual` qui porte la liste, pas `options`.
    */
    expect(refus(() => assertDslAllowed(dsl("select", { options: OPTIONS_NATIVES })))).toBeNull();
  });

  test("la liste d'options contient bien les 2 entrées attendues (forme, pas vide)", () => {
    // Garde-fou : si la fixture devenait vide, le test ci-dessus serait creux.
    expect(OPTIONS_NATIVES.manual.manual.length).toBe(2);
    expect(OPTIONS_NATIVES.optionType).toBe("manual");
  });

  test("⚠️ un TABLEAU nu est refusé — la forme native est un objet", () => {
    const msg = refus(() =>
      assertDslAllowed(dsl("select", { options: [{ value: "1", label: "Option 1" }] }))
    );
    expect(msg).not.toBeNull();
    expect(msg).toContain("options attendues");
  });

  test("une expression DANS une option est refusée (capacité)", () => {
    const avecExpr = {
      ...OPTIONS_NATIVES,
      manual: { manual: [{ value: "1", label: "{{ 1+1 }}" }] },
    };
    const msg = refus(() => assertDslAllowed(dsl("select", { options: avecExpr })));
    expect(msg).not.toBeNull();
    expect(msg).toContain("expression dynamique");
  });

  test("une expression dans `mapData.data` est refusée (chemin natif de liaison)", () => {
    const avecExpr = { ...OPTIONS_NATIVES, mapData: { data: "{{ q.data }}" } };
    const msg = refus(() => assertDslAllowed(dsl("select", { options: avecExpr })));
    expect(msg).not.toBeNull();
    expect(msg).toContain("expression dynamique");
  });
});

// ===========================================================================
// 2 — Conteneur sous propriété NON DÉCLARÉE
// ===========================================================================

describe("2 — conteneur sous propriété non déclarée (état transitoire B2)", () => {
  test("un conteneur ne portant que des composants ORDINAIRES est accepté", () => {
    /*
      ⚠️ **CHANGEMENT DE COMPORTEMENT ASSUMÉ — P6.A.3-B2.**

      `emptySlot` est une règle de SCHÉMA : elle ne s'applique qu'aux
      propriétés déclarées. Une propriété NON déclarée portant un conteneur
      échappe donc à cette fermeture.

      ⚠️ Ce test **constate** cet état transitoire, il ne le consacre pas. Il
      devra être mis à jour par B3, qui traitera l'ouverture des conteneurs.
    */
    expect(
      refus(() =>
        assertDslAllowed(dsl("input", { type: "text", value: "", slot: conteneur({ b: INPUT_ORDINAIRE }) }))
      )
    ).toBeNull();
  });

  test("⭐ le MÊME conteneur portant `runScript` est REFUSÉ (capacité)", () => {
    /*
      ⚠️ C'est le test qui compte : l'ouverture structurelle ne doit PAS ouvrir
      les capacités. Le refus vient du contrôle des actions, pas du conteneur.
    */
    const avecRunScript = conteneur({
      b: {
        compType: "input",
        comp: {
          type: "text",
          value: "",
          onEvent: [{ name: "change", handler: { compType: "runScript", comp: { code: "alert(1)" } } }],
        },
        name: "b",
      },
    });
    const msg = refus(() =>
      assertDslAllowed(dsl("input", { type: "text", value: "", slot: avecRunScript }))
    );
    expect(msg).not.toBeNull();
    expect(msg).toContain("runScript");
  });

  test("⭐ le MÊME conteneur portant une expression interdite est REFUSÉ", () => {
    const avecExpr = conteneur({
      b: { compType: "input", comp: { type: "text", value: "{{ 1+1 }}" }, name: "b" },
    });
    const msg = refus(() =>
      assertDslAllowed(dsl("input", { type: "text", value: "", slot: avecExpr }))
    );
    expect(msg).not.toBeNull();
    expect(msg).toContain("expression dynamique");
  });

  test("un `onEvent` orphelin dans ce conteneur est REFUSÉ", () => {
    const avecOrphelin = conteneur({
      b: { compType: "input", comp: { type: "text", value: "" }, name: "b", onEvent: [] },
    });
    const msg = refus(() =>
      assertDslAllowed(dsl("input", { type: "text", value: "", slot: avecOrphelin }))
    );
    expect(msg).not.toBeNull();
    expect(msg).toContain("hors emplacement natif");
  });
});

// ===========================================================================
// 3 — Slot Table DÉCLARÉ : fermeture préservée
// ===========================================================================

describe("3 — `expansion.slot` : OUVERT en B3, enfants VALIDÉS", () => {
  /*
    ⚠️ **CHANGEMENT D'ATTENTE — P6.A.3-B3.**

    En B2, ce describe figeait la FERMETURE du slot Table (spec `emptySlot`).
    B3 la remplace par une **validation récursive des enfants** : la clé `items`
    n'est plus refusée en bloc, chaque enfant est contrôlé.

    ⚠️ La protection n'est pas levée, elle est DÉPLACÉE. Les deux tests
    ci-dessous vérifient les DEUX faces : ouverture des composants ordinaires,
    refus des capacités.
  */
  test("un slot Table (vide ou rempli d'un composant ordinaire) est ACCEPTÉ", () => {
    expect(
      refus(() => assertDslAllowed(dsl("table", { expansion: { slot: { container: { layout: {}, items: {} } } } })))
    ).toBeNull();

    expect(
      refus(() => assertDslAllowed(dsl("table", { expansion: { slot: conteneur({ b: INPUT_ORDINAIRE }) } })))
    ).toBeNull();
  });

  test("⭐ le MÊME slot portant `runScript` est REFUSÉ — le verrou est déplacé", () => {
    const avecRunScript = conteneur({
      b: {
        compType: "input",
        comp: {
          type: "text",
          value: "",
          onEvent: [{ name: "change", handler: { compType: "runScript", comp: { code: "alert(1)" } } }],
        },
        name: "b",
      },
    });
    const msg = refus(() =>
      assertDslAllowed(dsl("table", { expansion: { slot: avecRunScript } }))
    );
    expect(msg).not.toBeNull();
    expect(msg).toContain("runScript");
  });
});

// ===========================================================================
// 4 — Contrats des requêtes, datasources et structure racine
// ===========================================================================

describe("4 — contrats requêtes / datasources / racine préservés", () => {
  test("`queries` sans `allowQueriesIn` est refusé (contrat inchangé)", () => {
    const avecQuery = {
      ...dsl("input", { type: "text", value: "" }),
      queries: [{ compType: "grist", name: "q", comp: {} }],
    };
    expect(refus(() => assertDslAllowed(avecQuery))).toMatch(/pas autorisé/);
  });

  test("`queries` avec `allowQueriesIn` est accepté", () => {
    const avecQuery = {
      ...dsl("input", { type: "text", value: "" }),
      queries: [{ compType: "grist", name: "q", comp: {} }],
    };
    expect(refus(() => assertDslAllowed(avecQuery, { allowQueriesIn: true }))).toBeNull();
  });

  test("une requête JavaScript est refusée MÊME avec `allowQueriesIn`", () => {
    const avecJs = {
      ...dsl("input", { type: "text", value: "" }),
      queries: [{ compType: "javascript", name: "q", comp: {} }],
    };
    expect(refus(() => assertDslAllowed(avecJs, { allowQueriesIn: true }))).not.toBeNull();
  });

  test("une clé racine inconnue reste refusée", () => {
    const avecCle = { ...dsl("input", { type: "text", value: "" }), cleRacineInconnue: 1 };
    expect(refus(() => assertDslAllowed(avecCle))).toContain("clé racine inconnue");
  });

  test("`preload.script` non vide reste refusé", () => {
    const avecPreload = {
      ...dsl("input", { type: "text", value: "" }),
      preload: { script: "alert(1)" },
    };
    const msg = refus(() => assertDslAllowed(avecPreload));
    expect(msg).not.toBeNull();
    expect(msg).toContain("preload");
  });

  test("`preload` vide reste accepté (forme native normale)", () => {
    const vide = { ...dsl("input", { type: "text", value: "" }), preload: { script: "", css: "" } };
    expect(refus(() => assertDslAllowed(vide))).toBeNull();
  });

  test("les deux gardes lèvent bien une `DslGuardError` (type unique)", () => {
    expect(() => assertDslAllowed(dsl("input", { type: "text", value: "{{1+1}}" }))).toThrow(DslGuardError);
  });
});
