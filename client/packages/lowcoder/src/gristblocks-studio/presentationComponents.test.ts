/**
 * GristBlocks Studio — P6.A.3-B4 : composants de présentation.
 *
 * ## Ce que ce lot ouvre, et pourquoi
 *
 * Les modèles par défaut des conteneurs embarquent des composants qui
 * n'étaient pas dans la liste blanche. Mesuré en B3 : 9 conteneurs sur 14 ne
 * pouvaient pas être déposés depuis la palette. B4 ouvre les trois types
 * réellement présents dans ces modèles :
 *
 *     text        → container, floatTextContainer, form
 *     toggleButton→ collapsibleContainer (avec text)
 *     navigation  → pageLayout
 *
 * ## ⚠️ Ce que ce lot ne fait PAS
 *
 * - Il n'ouvre PAS `image`, `link`, `rating` : `listView` et `grid` restent
 *   refusés, leurs modèles portant des expressions ET `goToURL`.
 * - Il n'ouvre PAS `modal`/`drawer` : ce sont des hooks Lowcoder, jamais des
 *   items de `ui.items` (mesuré : le dépôt produit `$.hooks[10].compType`).
 * - Il n'ouvre aucune expression, aucune action : `checkNoExpressionDeep` et
 *   `ALLOWED_ACTIONS` sont inchangés.
 */
import { NameGenerator } from "comps/utils/nameGenerator";
import { loadComps } from "comps";
import { defaultContainerData } from "comps/comps/containerComp/containerComp";
import { defaultContainerData as defaultFloatTextData } from "comps/comps/containerComp/textContainerComp";
import { defaultCollapsibleContainerData } from "comps/comps/containerComp/collapsibleContainerComp";
import { defaultPageLayoutData } from "comps/comps/containerComp/pageLayoutComp";
import { defaultFormData } from "comps/comps/formComp/formComp";
import { defaultListViewData } from "comps/comps/listViewComp/listViewComp";
import { defaultGridData } from "comps/comps/listViewComp/gridComp";
import { ALLOWED_PRESENTATION_COMPONENT_TYPES, assertDslAllowed, isContainerType } from "@gristblocks/grist-bridge";
import { DslStore } from "./dslStore";

/** Options par défaut : mode strict (aucune expression, aucune query). */
const OPTIONS = { allowExpressionsIn: false, allowQueriesIn: false };

const ng = () => new NameGenerator();

// ⚠️ Le registre des comps doit être chargé AVANT toute construction de
// `DslStore` : sans lui, `uiCompRegistry` est vide et `GridItemComp` ne sait
// pas instancier le comp (erreur `children.comp.exposingInfo is not a function`).
beforeAll(() => {
  loadComps();
});

const L = (i: string) => ({ i, x: 0, y: 0, w: 6, h: 6 });

/** DSL racine avec UN item, au compType et au comp donnés. */
const dslWith = (compType: string, comp: unknown) =>
  ({
    ui: {
      layout: { x: L("x") },
      items: { x: { compType, name: "x", comp } },
    },
  }) as any;

/** Une action `message` (autorisée) portée par l'événement `nom`. */
const message = (nom: string) => [
  {
    name: nom,
    handler: {
      compType: "message",
      comp: { text: "OK", level: "success" },
      condition: "",
      slowdown: "debounce",
      delay: "",
    },
  },
];

/** Une action `runScript` (interdite). */
const runScript = (nom: string) => [
  {
    name: nom,
    handler: {
      compType: "runScript",
      comp: { script: "alert(1)" },
      condition: "",
      slowdown: "debounce",
      delay: "",
    },
  },
];

/** Une action `goToURL` (interdite). */
const goToURL = (nom: string) => [
  {
    name: nom,
    handler: {
      compType: "goToURL",
      comp: { url: "https://example.test", inNewTab: true },
      condition: "",
      slowdown: "debounce",
      delay: "",
    },
  },
];

/** Exécute et rend `null` si accepté, le message sinon. */
const refus = (fn: () => unknown): string | null => {
  try {
    fn();
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
};

/** Premier item d'une carte `toSimpleContainerData` (header/footer). */
const itemOf = (data: any, where: "header" | "footer" = "header") => {
  const simple = data.container[where];
  const items = Object.values(simple.items) as any[];
  return items[0];
};

// ===========================================================================
// 1 — La liste de présentation
// ===========================================================================

describe("1 — liste de présentation", () => {
  test("les types ouverts sont text, toggleButton, navigation + divider/progress (P6.E)", () => {
    expect([...ALLOWED_PRESENTATION_COMPONENT_TYPES]).toEqual([
      // ⚠️ P7.30 — visionneuse de fichier locale (URL ou pièce jointe).
      "fileViewer",
      // ⚠️ P7.44 — tableau local lecture seule (`tableLite`).
      "tableLite",
      "text",
      "toggleButton",
      "navigation",
      // ⚠️ P6.E — affichage pur, mesurés sans expression dans leur modèle.
      "divider",
      "progress",
      // ⚠️ P6.F — affichage complémentaire + action flottante.
      "step",
      "multiTags",
      "timeline",
      "timer",
      // ⚠️ P7 — graphiques (types MODERNES) et Mermaid LOCAUX.
      "barChart",
      "lineChart",
      "pieChart",
      "mermaid",
      // ⚠️ P7.21 — graphiques locaux supplémentaires.
      "scatterChart",
      "gaugeChart",
      "funnelChart",
      "radarChart",
      "heatmapChart",
      "treemapChart",
      // ⚠️ P7.23 — Gantt local.
      "ganttChart",
      // ⚠️ P7.27 — calendrier local.
      "calendar",
      // ⚠️ P7.29 — tableau croisé local.
      "pivotTable",

      // ⚠️ P7.6 — affichage simple.
      "qrCode",
      "progressCircle",
      "shape",
      // ⚠️ P7.8 — explorateur JSON NATIF.
      "jsonExplorer",
      // ⚠️ P7.9 — arbre natif.
      "tree",
      // ⚠️ P7.10 — pièces jointes.
      "gbAttachments",
    ]);
  });

  test("aucun de ces types n'est un conteneur (ils n'accueillent pas d'enfants)", () => {
    for (const t of ALLOWED_PRESENTATION_COMPONENT_TYPES) {
      expect(isContainerType(t)).toBe(false);
    }
  });

  test("modal et drawer ne sont plus des conteneurs de `ui.items` (hooks)", () => {
    // Mesuré : le dépôt les route vers `hooks`, où le garde les refuse.
    for (const hook of ["modal", "drawer"]) {
      const msg = refus(() => assertDslAllowed(dslWith(hook, {})));
      expect(msg).not.toBeNull();
      expect(msg).toContain("non autorisé");
    }
  });
});

// ===========================================================================
// 2 — Les comps RÉELS des modèles par défaut sont acceptés
// ===========================================================================

describe("2 — comps réels des modèles par défaut", () => {
  test("le `text` d'en-tête d'un container est accepté seul", () => {
    const item = itemOf(defaultContainerData("c", ng()));
    expect(item.compType).toBe("text");
    expect(refus(() => assertDslAllowed(dslWith("text", item.comp)))).toBeNull();
  });

  test("le `toggleButton` d'un collapsible est accepté seul", () => {
    const item = itemOf(defaultCollapsibleContainerData("c", ng()));
    // Le header porte text PUIS toggleButton : on prend le second.
    const items = Object.values((defaultCollapsibleContainerData("c", ng()) as any).container.header.items) as any[];
    const toggle = items.find((i) => i.compType === "toggleButton");
    expect(toggle).toBeDefined();
    expect(refus(() => assertDslAllowed(dslWith("toggleButton", toggle.comp)))).toBeNull();
    expect(item).toBeDefined();
  });

  test("la `navigation` d'un pageLayout est acceptée seule", () => {
    const item = itemOf(defaultPageLayoutData("c", ng()));
    expect(item.compType).toBe("navigation");
    expect(refus(() => assertDslAllowed(dslWith("navigation", item.comp)))).toBeNull();
  });
});

// ===========================================================================
// 3 — Les conteneurs débloqués par B4, avec leur VRAI modèle
// ===========================================================================

describe("3 — conteneurs débloqués (vrai modèle par défaut)", () => {
  const cas = [
    ["container", () => defaultContainerData("c", ng())],
    ["floatTextContainer", () => defaultFloatTextData("c", ng())],
    ["form", () => defaultFormData("c", ng())],
    ["pageLayout", () => defaultPageLayoutData("c", ng())],
  ] as const;

  for (const [compType, make] of cas) {
    test(`⭐ ${compType} : le modèle par défaut est ACCEPTÉ (dépôt possible)`, async () => {
      const dsl = dslWith(compType, make());
      expect(refus(() => assertDslAllowed(dsl))).toBeNull();

      // Et il est réellement instanciable : le comp natif le normalise.
      const store = new DslStore(dsl, OPTIONS);
      await store.prime();
      expect(store.getJsonString().length).toBeGreaterThan(0);
    });
  }
});

// ===========================================================================
// 4 — Ce qui reste REFUSÉ, et pourquoi
// ===========================================================================

describe("4 — conteneurs encore bloqués (documenté, hors B4)", () => {
  test("collapsibleContainer : refusé par l'EXPRESSION de son modèle", () => {
    const msg = refus(() => assertDslAllowed(dslWith("collapsibleContainer", defaultCollapsibleContainerData("c", ng()))));
    expect(msg).not.toBeNull();
    // `showBody: "{{collapsibleToggle…}}"` — expression refusée en strict.
    expect(msg).toMatch(/expression|showBody/i);
  });

  test("listView : refusé (expressions + goToURL dans son modèle)", () => {
    const msg = refus(() => assertDslAllowed(dslWith("listView", defaultListViewData("c", ng()))));
    expect(msg).not.toBeNull();
  });

  test("grid : refusé (même famille que listView)", () => {
    const msg = refus(() => assertDslAllowed(dslWith("grid", defaultGridData("c", ng()))));
    expect(msg).not.toBeNull();
  });
});

// ===========================================================================
// 5 — Expressions : le strict est INCHANGÉ
// ===========================================================================

describe("5 — expressions", () => {
  test("⛔ `text` portant `{{…}}` est refusé en strict", () => {
    const msg = refus(() => assertDslAllowed(dslWith("text", { text: "{{ 1 + 1 }}" })));
    expect(msg).not.toBeNull();
    expect(msg).toMatch(/expression/i);
  });

  test("`text` portant `{{…}}` est accepté en expérimental", () => {
    expect(
      refus(() =>
        assertDslAllowed(dslWith("text", { text: "{{ 1 + 1 }}" }), { allowExpressionsIn: true })
      )
    ).toBeNull();
  });

  test("⚠️ le DÉFAUT NATIF de `text` est refusé — d'où la valeur initiale de la palette", () => {
    /*
      ⚠️ `textComp.tsx:142-145` : le défaut est
      `"### 👋 Hello, {{currentUser.name}}"`. Il est REFUSÉ en strict, donc le
      dépôt d'un `text` depuis la palette échouerait sans la `compInitialValue`
      posée par `StudioPalette` (`INITIAL_COMP_VALUES`). Ce test fige la raison
      de cette exception — si le défaut natif change, il le signale.
    */
    const msg = refus(() =>
      assertDslAllowed(dslWith("text", { text: "### 👋 Hello, {{currentUser.name}}" }))
    );
    expect(msg).not.toBeNull();
    expect(msg).toMatch(/expression/i);
  });

  test("⛔ une expression dans un conteneur DÉBLOQUÉ reste refusée", () => {
    const dsl = dslWith("container", defaultContainerData("c", ng()));
    (dsl.ui.items.x.comp as any).container.header.items[
      Object.keys((dsl.ui.items.x.comp as any).container.header.items)[0]
    ].comp.text = "{{ constructor.constructor('alert(1)')() }}";
    const msg = refus(() => assertDslAllowed(dsl));
    expect(msg).not.toBeNull();
    expect(msg).toMatch(/expression/i);
  });
});

// ===========================================================================
// 6 — Événements : liste blanche, actions bornées
// ===========================================================================

describe("6 — événements des composants de présentation", () => {
  test("`text` : clic + message ACCEPTÉ", () => {
    expect(refus(() => assertDslAllowed(dslWith("text", { text: "Bonjour", onEvent: message("click") })))).toBeNull();
  });

  test("⛔ `text` : clic + runScript REFUSÉ", () => {
    const msg = refus(() => assertDslAllowed(dslWith("text", { text: "x", onEvent: runScript("click") })));
    expect(msg).not.toBeNull();
    expect(msg).toContain("runScript");
  });

  test("⛔ `text` : événement non déclaré (`focus`) REFUSÉ", () => {
    const msg = refus(() => assertDslAllowed(dslWith("text", { text: "x", onEvent: message("focus") })));
    expect(msg).not.toBeNull();
    expect(msg).toMatch(/événement|event/i);
  });

  test("`toggleButton` : `change` + message ACCEPTÉ", () => {
    expect(
      refus(() => assertDslAllowed(dslWith("toggleButton", { value: "true", onEvent: message("change") })))
    ).toBeNull();
  });

  test("⛔ `toggleButton` : `change` + goToURL REFUSÉ", () => {
    const msg = refus(() => assertDslAllowed(dslWith("toggleButton", { value: "true", onEvent: goToURL("change") })));
    expect(msg).not.toBeNull();
    expect(msg).toContain("goToURL");
  });

  test("`navigation` : `click` + message ACCEPTÉ", () => {
    expect(
      refus(() => assertDslAllowed(dslWith("navigation", { logoUrl: "", items: [], onEvent: message("click") })))
    ).toBeNull();
  });

  test("⛔ `navigation` : `click` + runScript REFUSÉ", () => {
    const msg = refus(() =>
      assertDslAllowed(dslWith("navigation", { logoUrl: "", items: [], onEvent: runScript("click") }))
    );
    expect(msg).not.toBeNull();
    expect(msg).toContain("runScript");
  });
});

// ===========================================================================
// 7 — Imbrication : un conteneur débloqué valide ses enfants
// ===========================================================================

describe("7 — imbrication", () => {
  test("un `container` avec un `text` et un `toggleButton` est accepté", () => {
    const dsl = dslWith("container", {
      container: {
        layout: {
          t: { i: "t", x: 0, y: 0, w: 12, h: 5 },
          b: { i: "b", x: 0, y: 5, w: 12, h: 5 },
        },
        items: {
          t: { compType: "text", name: "t", comp: { text: "Titre" } },
          b: { compType: "toggleButton", name: "b", comp: { value: "true" } },
        },
      },
    });
    expect(refus(() => assertDslAllowed(dsl))).toBeNull();
  });

  test("⛔ le MÊME conteneur avec `runScript` reste refusé", () => {
    const dsl = dslWith("container", {
      container: {
        layout: { b: { i: "b", x: 0, y: 0, w: 12, h: 5 } },
        items: {
          b: { compType: "toggleButton", name: "b", comp: { value: "true", onEvent: runScript("change") } },
        },
      },
    });
    const msg = refus(() => assertDslAllowed(dsl));
    expect(msg).not.toBeNull();
    expect(msg).toContain("runScript");
  });
});
