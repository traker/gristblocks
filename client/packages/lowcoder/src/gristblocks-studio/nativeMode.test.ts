/**
 * GristBlocks Studio — P6.A.4-B5/B6 : mode natif.
 *
 * ## Ce que ces tests figent
 *
 * Décision P6.A.4 :
 *   - **strict (défaut)** : aucune expression, aucune navigation, aucun type
 *     natif (`image`, `link`, `rating`) ;
 *   - **mode natif** (`allowExpressionsIn`, activé par l'URL d'installation) :
 *     expressions + `goToURL` + types natifs, `runScript` TOUJOURS refusé.
 *
 * Le mode natif n'est **pas** un bac à sable : ces tests vérifient ce qu'il
 * ouvre, pas qu'il protège.
 */
import { loadComps } from "comps";
import { NameGenerator } from "comps/utils/nameGenerator";
import { defaultCollapsibleContainerData } from "comps/comps/containerComp/collapsibleContainerComp";
import { defaultListViewData } from "comps/comps/listViewComp/listViewComp";
import { defaultGridData } from "comps/comps/listViewComp/gridComp";
import { ALLOWED_NATIVE_COMPONENT_TYPES, assertDslAllowed, isNativeOnlyComponentType, allowedActions, NATIVE_ONLY_ACTIONS } from "@gristblocks/grist-bridge";

import { DslStore } from "./dslStore";

const STRICT = { allowExpressionsIn: false, allowQueriesIn: false } as const;
const NATIF = { allowExpressionsIn: true, allowQueriesIn: true } as const;

const ng = () => new NameGenerator();
const L = (i: string) => ({ i, x: 0, y: 0, w: 6, h: 6 });

const dslWith = (compType: string, comp: unknown) =>
  ({
    ui: {
      layout: { x: L("x") },
      items: { x: { compType, name: "x", comp } },
    },
  }) as any;

/** Handler `onEvent` minimal pour un bouton. */
const handler = (compType: string, comp: unknown) => ({
  name: "click",
  handler: {
    compType,
    comp,
    condition: "",
    slowdown: "debounce",
    delay: "",
  },
});

const refus = (fn: () => unknown): string | null => {
  try {
    fn();
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
};

beforeAll(() => {
  loadComps();
});

// ===========================================================================
// 1 — Les types natifs
// ===========================================================================

describe("1 — types natifs (image, link, rating)", () => {
  test("la liste est exactement image/link/rating, et ce sont des types natifs", () => {
    expect([...ALLOWED_NATIVE_COMPONENT_TYPES]).toEqual([
      "image",
      "link",
      "rating",
      // ⚠️ P7.9 — carrousel (mode natif seulement).
      "carousel",
      // ⚠️ P7.15 — médias HTML5 locaux.
      "gbAudio",
      "gbVideo",
    ]);
    for (const t of ALLOWED_NATIVE_COMPONENT_TYPES) {
      expect(isNativeOnlyComponentType(t)).toBe(true);
    }
  });

  for (const type of ["image", "link", "rating", "carousel", "gbAudio", "gbVideo"]) {
    test(`⛔ ${type} est REFUSÉ en strict`, () => {
      const msg = refus(() => assertDslAllowed(dslWith(type, {})));
      expect(msg).not.toBeNull();
      expect(msg).toContain("non autorisé");
    });

    test(`✅ ${type} est ACCEPTÉ en mode natif`, () => {
      expect(refus(() => assertDslAllowed(dslWith(type, {}), NATIF))).toBeNull();
    });
  }

  test("⛔ les composants hors liste restent refusés même en mode natif", () => {
    // ⚠️ P7 — le legacy `chart` reste refusé ; les types modernes
    // `barChart`/`lineChart`/`pieChart` sont des composants LOCAUX autorisés.
    for (const interdit of ["chart", "iframe", "custom", "module", "toast", "modal", "drawer"]) {
      const msg = refus(() => assertDslAllowed(dslWith(interdit, {}), NATIF));
      expect(msg).not.toBeNull();
      expect(msg).toContain("non autorisé");
    }
  });
});

// ===========================================================================
// 2 — goToURL
// ===========================================================================

describe("2 — goToURL", () => {
  const goto = (comp: unknown = { url: "https://example.test", inNewTab: true }) =>
    dslWith("button", { text: "Ouvrir", onEvent: [handler("goToURL", comp)] });

  test("la liste d'actions dépend du mode", () => {
    expect(allowedActions(false)).not.toContain("goToURL");
    expect(allowedActions(true)).toContain("goToURL");
    for (const a of NATIVE_ONLY_ACTIONS) {
      expect(allowedActions(false)).not.toContain(a);
    }
  });

  test("⛔ goToURL est REFUSÉ en strict (même URL statique)", () => {
    const msg = refus(() => assertDslAllowed(goto()));
    expect(msg).not.toBeNull();
    expect(msg).toContain("goToURL");
  });

  test("✅ goToURL statique est ACCEPTÉ en mode natif", () => {
    expect(refus(() => assertDslAllowed(goto(), NATIF))).toBeNull();
  });

  test("✅ goToURL avec URL en expression est ACCEPTÉ en mode natif", () => {
    expect(
      refus(() =>
        assertDslAllowed(goto({ url: "{{currentItem.url}}", inNewTab: true }), NATIF)
      )
    ).toBeNull();
  });

  test("⛔ goToURL : une clé hors forme est REFUSÉE en mode natif", () => {
    const msg = refus(() =>
      assertDslAllowed(goto({ url: "https://example.test", cible: "_top" }), NATIF)
    );
    expect(msg).not.toBeNull();
  });

  test("⛔ goToURL : `url` non chaîne refusée", () => {
    const msg = refus(() => assertDslAllowed(goto({ url: 42 }), NATIF));
    expect(msg).not.toBeNull();
  });

  test("⛔ goToURL : `query` mal formée refusée", () => {
    const msg = refus(() =>
      assertDslAllowed(goto({ url: "https://example.test", query: "a=1" }), NATIF)
    );
    expect(msg).not.toBeNull();
  });

  test("⛔ goToURL : `inNewTab` non booléen refusé", () => {
    const msg = refus(() =>
      assertDslAllowed(goto({ url: "https://example.test", inNewTab: "oui" }), NATIF)
    );
    expect(msg).not.toBeNull();
  });
});

// ===========================================================================
// 3 — runScript reste refusé, dans les DEUX modes
// ===========================================================================

describe("3 — runScript reste fermé", () => {
  for (const [nom, options] of [
    ["strict", STRICT],
    ["natif", NATIF],
  ] as const) {
    test(`⛔ runScript refusé en mode ${nom}`, () => {
      const dsl = dslWith("button", {
        text: "x",
        onEvent: [handler("runScript", { script: "alert(1)" })],
      });
      const msg = refus(() => assertDslAllowed(dsl, options));
      expect(msg).not.toBeNull();
      expect(msg).toContain("runScript");
    });
  }
});

// ===========================================================================
// 4 — Les conteneurs bloqués par les expressions, avec leur VRAI modèle
// ===========================================================================

describe("4 — conteneurs débloqués par le mode natif", () => {
  const cas = [
    ["collapsibleContainer", () => defaultCollapsibleContainerData("c", ng())],
    ["listView", () => defaultListViewData("c", ng())],
    ["grid", () => defaultGridData("c", ng())],
  ] as const;

  for (const [compType, make] of cas) {
    test(`⛔ ${compType} : REFUSÉ en strict`, () => {
      const msg = refus(() => assertDslAllowed(dslWith(compType, make()), STRICT));
      expect(msg).not.toBeNull();
    });

    test(`⭐ ${compType} : ACCEPTÉ et INSTANCIABLE en mode natif`, async () => {
      const dsl = dslWith(compType, make());
      expect(refus(() => assertDslAllowed(dsl, NATIF))).toBeNull();

      const store = new DslStore(dsl, NATIF);
      await store.prime();
      const serialise = store.getJsonString();
      expect(serialise.length).toBeGreaterThan(0);
      // Le DSL resérialisé reste valide dans le MÊME mode.
      expect(refus(() => assertDslAllowed(JSON.parse(serialise), NATIF))).toBeNull();
    });
  }
});

// ===========================================================================
// 5 — Le mode natif n'ouvre pas les expressions hors `comp`
// ===========================================================================

describe("5 — expressions hors `comp`", () => {
  test("⛔ une expression dans `settings` reste refusée en mode natif", () => {
    const dsl = {
      ...dslWith("button", { text: "x" }),
      settings: { title: "{{ 1+1 }}", themeId: "default-theme-id" },
    };
    const msg = refus(() => assertDslAllowed(dsl, NATIF));
    expect(msg).not.toBeNull();
    expect(msg).toMatch(/expression/i);
  });

  test("⛔ une expression dans `queries` reste refusée en mode natif", () => {
    const dsl = {
      ...dslWith("button", { text: "x" }),
      queries: [
        { compType: "grist", name: "q", comp: { table: "{{ x }}" }, triggerType: "manual" },
      ],
    };
    const msg = refus(() => assertDslAllowed(dsl, NATIF));
    expect(msg).not.toBeNull();
  });
});
