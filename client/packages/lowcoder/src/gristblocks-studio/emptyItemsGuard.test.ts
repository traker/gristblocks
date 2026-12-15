/**
 * GristBlocks — P5.7.3.B : conteneur `ui.items` vide.
 *
 * ⚠️ Ce test reproduit le VÉRITABLE aller-retour natif :
 *
 *     emptyStudioDsl → RootComp → toJsonValue() → assertDslAllowed
 *
 * Il n'utilise PAS un objet fictif construit à la main : c'est la
 * sérialisation réelle de `RootComp` qui est vérifiée.
 */
jest.mock("rehype-raw", () => ({ __esModule: true, default: (o: unknown) => o }), {
  virtual: true,
});

import { loadComps } from "comps";
import { RootComp } from "comps/comps/rootComp";
import { evalAndReduceWithExposing } from "comps/utils";
import { assertDslAllowed, DslGuardError } from "@gristblocks/grist-bridge";
import { DslStore, emptyStudioDsl } from "./dslStore";

beforeAll(async () => {
  await loadComps();
});

/** Aller-retour natif réel : DSL → RootComp → toJsonValue(). */
function nativeRoundTrip(dsl: unknown): any {
  const root: any = evalAndReduceWithExposing(
    new RootComp({ value: JSON.parse(JSON.stringify(dsl)), dispatch: () => {} })
  );
  return root.toJsonValue();
}

// ---------------------------------------------------------------------------
describe("sérialisation native observée", () => {
  test("`emptyStudioDsl.ui.items` vaut bien {}", () => {
    expect(emptyStudioDsl.ui.items).toEqual({});
  });

  test("après aller-retour, la clé `items` est OMISE", () => {
    const j = nativeRoundTrip(emptyStudioDsl);
    expect(j.ui).toEqual({ layout: {} });
    expect(Object.prototype.hasOwnProperty.call(j.ui, "items")).toBe(false);
  });

  test("⚠️ un composant NON VIDE survit intégralement", () => {
    const dsl = {
      ui: {
        layout: { b1: { i: "b1", x: 0, y: 0, w: 6, h: 5 } },
        items: {
          b1: { compType: "button", name: "monBouton", comp: { text: "Coucou" } },
        },
      },
      settings: { title: "T", themeId: "default-theme-id" },
    };
    const j = nativeRoundTrip(dsl);
    // Aucune perte : la clé est là, le composant aussi.
    expect(Object.prototype.hasOwnProperty.call(j.ui, "items")).toBe(true);
    expect(j.ui.items.b1.comp.text).toBe("Coucou");
    expect(Object.keys(j.ui.items)).toHaveLength(1);
  });
});

// ---------------------------------------------------------------------------
describe("le garde accepte l'état sérialisé", () => {
  test("⚠️ l'aller-retour RÉEL passe le garde", () => {
    const j = nativeRoundTrip(emptyStudioDsl);
    /*
      ⚠️ MISE À JOUR P5.8.3 — `emptyStudioDsl` déclare désormais une Query
      `currentTable` (pour que `{{ currentTable.data }}` soit proposé par
      l'autocomplétion dans toute interface). Le garde exige donc
      `allowQueriesIn`, exactement comme `DslStore` le fournit.
    */
    expect(() => assertDslAllowed(j, { allowQueriesIn: true })).not.toThrow();
  });

  test("⚠️ SANS `allowQueriesIn`, le DSL par défaut est REFUSÉ", () => {
    // La protection reste entière : la Query n'est pas tolérée par défaut.
    const j = nativeRoundTrip(emptyStudioDsl);
    expect(() => assertDslAllowed(j)).toThrow(/queries.*pas autorisé/);
  });

  test("`ui.items: {}` explicite est accepté", () => {
    expect(() =>
      assertDslAllowed({
        ui: { layout: {}, items: {} },
        settings: { title: "T", themeId: "default-theme-id" },
      })
    ).not.toThrow();
  });

  test("`ui.items` absent est accepté", () => {
    expect(() =>
      assertDslAllowed({
        ui: { layout: {} },
        settings: { title: "T", themeId: "default-theme-id" },
      })
    ).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
describe("les valeurs INVALIDES restent refusées", () => {
  const base = () => ({
    ui: { layout: {}, items: undefined as unknown },
    settings: { title: "T", themeId: "default-theme-id" },
  });

  test("`null` est refusé", () => {
    const d = base();
    d.ui.items = null;
    expect(() => assertDslAllowed(d)).toThrow(/objet « items » attendu/);
  });

  test("un tableau est refusé", () => {
    const d = base();
    d.ui.items = [];
    expect(() => assertDslAllowed(d)).toThrow(/objet « items » attendu/);
  });

  test("chaîne, nombre et booléen sont refusés", () => {
    for (const v of ["", "texte", 0, 42, true, false]) {
      const d = base();
      d.ui.items = v;
      expect(() => assertDslAllowed(d)).toThrow(DslGuardError);
    }
  });

  test("un composant interdit reste refusé (liste blanche)", () => {
    expect(() =>
      assertDslAllowed({
        ui: {
          layout: {},
          items: { x: { compType: "typeInterdit", name: "x", comp: {} } },
        },
        settings: { title: "T", themeId: "default-theme-id" },
      })
    ).toThrow(/type de composant non autorisé/);
  });

  test("un composant distant reste refusé", () => {
    expect(() =>
      assertDslAllowed({
        ui: {
          layout: {},
          items: { x: { compType: "button#remote", name: "x", comp: {} } },
        },
        settings: { title: "T", themeId: "default-theme-id" },
      })
    ).toThrow(/distant|non autorisé/);
  });
});

// ---------------------------------------------------------------------------
describe("aucune généralisation aux autres champs", () => {
  const base = (ui: unknown) => ({
    ui,
    settings: { title: "T", themeId: "default-theme-id" },
  });

  test("`ui.layout` ABSENT reste refusé (la tolérance est locale à items)", () => {
    expect(() => assertDslAllowed(base({ items: {} }))).toThrow(/layout/);
  });

  test("`settings` reste OPTIONNEL (comportement inchangé, non touché)", () => {
    // ⚠️ `settings` est optionnel dans le garde (`dslGuard.ts:852`) : la
    // tolérance accordée à `ui.items` ne l'a pas modifié. On vérifie
    // seulement que ce champ garde SA règle — pas qu'il en ait une nouvelle.
    expect(() => assertDslAllowed({ ui: { layout: {} } })).not.toThrow();
    // En revanche, un `settings` PRÉSENT mais malformé est refusé.
    expect(() =>
      assertDslAllowed({ ui: { layout: {} }, settings: "texte" })
    ).toThrow(/objet « settings » attendu|settings/);
  });

  test("une clé `ui` inconnue reste refusée", () => {
    expect(() =>
      assertDslAllowed(base({ layout: {}, items: {}, autre: 1 }))
    ).toThrow(/clé « ui » inconnue/);
  });

  test("les restrictions `queries` / `tempStates` / expressions sont intactes", () => {
    const avec = (extra: Record<string, unknown>) => ({
      ui: { layout: {} },
      settings: { title: "T", themeId: "default-theme-id" },
      ...extra,
    });

    // `queries` sans `allowQueriesIn` (le message a changé en D2.A, la
    // garantie est identique).
    expect(() =>
      assertDslAllowed(avec({ queries: [{ compType: "grist", name: "q", comp: {} }] }))
    ).toThrow(/pas autorisé/);

    // `tempStates` malformé.
    expect(() => assertDslAllowed(avec({ tempStates: [{ name: "User", value: "{bad" }] }))).toThrow();

    // `refTree` avec expression.
    expect(() => assertDslAllowed(avec({ refTree: { value: "{{ x }}" } }))).toThrow(
      /expression dynamique/
    );
  });
});

// ---------------------------------------------------------------------------
describe("DslStore : la première action native ne lève plus", () => {
  test("⚠️ construction + prime + action réelle, sans DslGuardError", async () => {
    // ⚠️ `allowQueriesIn` requis depuis que le DSL par défaut porte une Query.
    const store: any = new DslStore(emptyStudioDsl as any, { allowQueriesIn: true });
    await store.prime();

    // L'état réduit qui faisait lever le garde.
    const reduit = store.root.toJsonValue();
    expect(() => assertDslAllowed(reduit, { allowQueriesIn: true })).not.toThrow();

    // Une action native réelle : c'est `applyAction` qui revalide.
    expect(() => {
      store.root.dispatch(
        (store.root.children.settings as any).changeChildAction("title", "Nouveau titre")
      );
    }).not.toThrow();
  });
});
