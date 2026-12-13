/**
 * GristBlocks — tests du binding déclaratif Input ↔ champ Grist (P5.6.4)
 *
 * ## Ce que ces tests protègent
 *
 * Le binding alimente un Input natif depuis un enregistrement simulé, via une
 * configuration **hors du DSL**. Deux propriétés doivent tenir :
 *
 *   1. **La valeur arrive** dans le composant, et survit aux changements d'enregistrement ;
 *   2. **Rien n'entre dans le DSL** — ni la valeur, ni la configuration.
 *
 * Le test le plus important est celui de non-interprétation : une chaîne
 * `"{{ 6 * 7 }}"` doit rester **littérale**. C'est la garantie qui rend ce chemin
 * compatible avec le garde, sans jamais l'assouplir.
 */
import { DslStore, minimalStudioDsl, STUDIO_ITEM_KEY } from "./dslStore";
import {
  applyInputValue,
  applyRecord,
  toInputText,
  demoInputBindings,
  demoRecords,
  type GristBlocksInputBinding,
} from "./inputBinding";
import { assertDslAllowed } from "@gristblocks/grist-bridge";
import { loadComps } from "comps";

beforeAll(async () => {
  await loadComps();
});

/**
 * Vue courante de l'Input du DSL minimal — la VALEUR seule.
 *
 * ⚠️ `value.getView()` ne retourne pas une chaîne mais un objet de contrôle
 * `{ value, reset, onChange }` (`codeStateControl.tsx:89-95`). C'est le contrat
 * d'un champ éditable : la valeur ET les moyens de la modifier. On ne teste ici
 * que la valeur.
 */
const inputView = (store: DslStore): string =>
  store.getRoot().children.ui.children.comp.children.items.children[STUDIO_ITEM_KEY]
    .children.comp.children.value.getView().value;

const BINDINGS: readonly GristBlocksInputBinding[] = [
  { component: "myInput", field: "nom" },
];

// ---------------------------------------------------------------------------
// 1. Conversion explicite en texte
// ---------------------------------------------------------------------------

describe("conversion explicite en texte", () => {
  test("une chaîne passe telle quelle", () => {
    expect(toInputText("Convoyeur A-12")).toBe("Convoyeur A-12");
  });

  test("un nombre devient sa représentation décimale", () => {
    expect(toInputText(42)).toBe("42");
    expect(toInputText(0)).toBe("0");
    expect(toInputText(-3.5)).toBe("-3.5");
  });

  test("un booléen devient 'true' ou 'false'", () => {
    expect(toInputText(true)).toBe("true");
    expect(toInputText(false)).toBe("false");
  });

  test("null et undefined deviennent une chaîne vide", () => {
    expect(toInputText(null)).toBe("");
    expect(toInputText(undefined)).toBe("");
  });

  test("⭐ aucun cas ne produit 'undefined' ou 'null' littéral", () => {
    // Régression classique : `String(undefined)` vaut "undefined".
    for (const v of [null, undefined, NaN, Infinity, {}, []]) {
      const texte = toInputText(v);
      expect(texte).not.toBe("undefined");
      expect(texte).not.toBe("null");
      expect(typeof texte).toBe("string");
    }
  });

  test("un objet ou un tableau ne produit pas de JSON dans le champ", () => {
    // Un Input destiné à l'utilisateur ne doit pas afficher `{"a":1}`.
    expect(toInputText({ a: 1 })).toBe("");
    expect(toInputText([1, 2])).toBe("");
  });

  test("un nombre non fini devient une chaîne vide", () => {
    expect(toInputText(NaN)).toBe("");
    expect(toInputText(Infinity)).toBe("");
  });
});

// ---------------------------------------------------------------------------
// 2. Application d'un enregistrement
// ---------------------------------------------------------------------------

describe("application d'un enregistrement", () => {
  test("une colonne présente alimente l'Input", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();

    applyRecord(store.getRoot(), { nom: "Convoyeur A-12" }, BINDINGS);

    expect(inputView(store)).toBe("Convoyeur A-12");
  });

  test("une colonne absente laisse une valeur vide", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();

    const res = applyRecord(store.getRoot(), {}, BINDINGS);

    expect(inputView(store)).toBe("");
    expect(res.applied).toBe(1); // binding résolu, valeur vide
  });

  test("une valeur null laisse une valeur vide", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();

    applyRecord(store.getRoot(), { nom: null }, BINDINGS);

    expect(inputView(store)).toBe("");
  });

  test("une valeur numérique est convertie", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();

    applyRecord(store.getRoot(), { nom: 42 }, BINDINGS);

    expect(inputView(store)).toBe("42");
  });

  test("⭐ une chaîne ressemblant à une expression reste LITTÉRALE", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();

    applyRecord(store.getRoot(), { nom: "{{ 6 * 7 }}" }, BINDINGS);

    // Si l'expression était interprétée, la vue vaudrait "42".
    expect(inputView(store)).toBe("{{ 6 * 7 }}");
    expect(inputView(store)).not.toBe("42");
  });

  test("plusieurs changements successifs d'enregistrement", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();

    const vues: string[] = [];
    for (const record of demoRecords) {
      applyRecord(store.getRoot(), record, demoInputBindings);
      vues.push(inputView(store));
    }

    expect(vues).toEqual(["Convoyeur A-12", "Pompe P-08", "CVC H-03"]);
    expect(new Set(vues).size).toBe(3);
  });

  test("l'application notifie les abonnés du store", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();

    const notifie = jest.fn();
    store.subscribe(notifie);

    applyRecord(store.getRoot(), { nom: "X" }, BINDINGS);

    expect(notifie).toHaveBeenCalled();
  });
});

// ---------------------------------------------------------------------------
// 3. Composant inexistant — échec explicite, jamais silencieux
// ---------------------------------------------------------------------------

describe("composant inexistant", () => {
  test("une référence orpheline est signalée, sans plantage", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();

    const res = applyRecord(
      store.getRoot(),
      { nom: "X" },
      [{ component: "composantQuiNExistePas", field: "nom" }]
    );

    expect(res.applied).toBe(0);
    expect(res.unresolved).toEqual(["composantQuiNExistePas"]);
  });

  test("applyInputValue renvoie false sur un composant inconnu", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();

    expect(applyInputValue(store.getRoot(), "inexistant", "X")).toBe(false);
  });

  test("un binding orphelin n'empêche pas les autres de s'appliquer", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();

    const res = applyRecord(
      store.getRoot(),
      { nom: "Valide" },
      [
        { component: "inexistant", field: "nom" },
        { component: "myInput", field: "nom" },
      ]
    );

    expect(res.applied).toBe(1);
    expect(res.unresolved).toEqual(["inexistant"]);
    expect(inputView(store)).toBe("Valide");
  });

  test("aucune exception n'est levée sur un composant inexistant", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();

    expect(() =>
      applyRecord(store.getRoot(), { nom: "X" }, [{ component: "zzz", field: "nom" }])
    ).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// 4. SÉCURITÉ — rien n'entre dans le DSL
// ---------------------------------------------------------------------------

describe("garanties de sécurité", () => {
  test("⭐ la valeur n'est PAS persistée dans le DSL", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();

    applyRecord(store.getRoot(), { nom: "Convoyeur A-12" }, BINDINGS);

    const dsl = store.toJsonValue();
    // `value` est un stateComp : jamais sérialisé.
    expect(dsl.ui.items[STUDIO_ITEM_KEY].comp.value).toBe("");
  });

  test("⭐ `defaultValue` n'est PAS modifié", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();

    const avant = store.toJsonValue().ui.items[STUDIO_ITEM_KEY].comp.defaultValue;
    applyRecord(store.getRoot(), { nom: "Convoyeur A-12" }, BINDINGS);
    const apres = store.toJsonValue().ui.items[STUDIO_ITEM_KEY].comp.defaultValue;

    expect(apres).toBe(avant);
  });

  test("⭐ le DSL reste acceptable par le garde après application", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();

    applyRecord(store.getRoot(), { nom: "{{ 6 * 7 }}" }, BINDINGS);

    expect(() => assertDslAllowed(store.toJsonValue())).not.toThrow();
  });

  test("⭐ le DSL est byte-identique avant et après application", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();

    const avant = JSON.stringify(store.toJsonValue());
    applyRecord(store.getRoot(), { nom: "Convoyeur A-12" }, BINDINGS);
    const apres = JSON.stringify(store.toJsonValue());

    // L'application ne touche QUE le stateComp `value`, jamais le DSL sérialisé.
    expect(apres).toBe(avant);
  });

  test("⭐ la configuration de démonstration ne contient aucune valeur d'enregistrement", () => {
    // Elle ne doit contenir que des RÉFÉRENCES (composant, champ).
    for (const binding of demoInputBindings) {
      expect(Object.keys(binding).sort()).toEqual(["component", "field"]);
      for (const valeur of Object.values(binding)) {
        // Aucune valeur ne doit ressembler à une donnée métier.
        expect(valeur).not.toContain("Convoyeur");
        expect(valeur).not.toContain("Pompe");
      }
    }
  });

  test("⭐ les composants interdits restent refusés", () => {
    expect(() =>
      assertDslAllowed({
        ui: {
          layout: { k: { i: "k", x: 0, y: 0, w: 6, h: 6 } },
          items: { k: { compType: "iframe", name: "x", comp: {} } },
        },
      })
    ).toThrow(/non autorisé/);
  });

  test("⭐ les handlers sont bornés (P5.8.C.2) — une action dangereuse reste refusée", () => {
    // ⚠️ P5.8.C.2 a ouvert `onEvent` sous liste blanche FERMÉE (`onEventGuard.ts`).
    // L'invariant de sécurité n'est donc plus « onEvent est refusé » mais
    // « une action hors liste blanche est refusée » — ce qui protège tout autant.
    expect(() =>
      assertDslAllowed({
        ui: {
          layout: { k: { i: "k", x: 0, y: 0, w: 6, h: 6 } },
          items: {
            k: { compType: "input", name: "x", comp: { onEvent: [{ name: "click" }] } },
          },
        },
      })
    ).toThrow(/non autorisé pour « input »/);

    // Une action hors liste blanche reste refusée.
    expect(() =>
      assertDslAllowed({
        ui: {
          layout: { k: { i: "k", x: 0, y: 0, w: 6, h: 6 } },
          items: {
            k: {
              compType: "input",
              name: "x",
              comp: {
                onEvent: [
                  { name: "change", handler: { compType: "goToURL", comp: { url: "https://x" } } },
                ],
              },
            },
          },
        },
      })
    ).toThrow(/non autorisée/);
  });
});

// ---------------------------------------------------------------------------
// 5. Non-régression des opérations Studio
// ---------------------------------------------------------------------------

describe("non-régression des opérations Studio", () => {
  test("addButton() fonctionne toujours après un binding", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();

    applyRecord(store.getRoot(), { nom: "X" }, BINDINGS);
    store.addButton();

    expect(Object.keys(store.toJsonValue().ui.items).length).toBe(2);
  });

  test("setLabel() fonctionne toujours après un binding", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();

    applyRecord(store.getRoot(), { nom: "X" }, BINDINGS);
    store.setLabel("Après binding");

    expect(store.getLabel()).toBe("Après binding");
  });

  test("le binding et l'édition du label sont indépendants", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();

    store.setLabel("Libellé édité");
    applyRecord(store.getRoot(), { nom: "Valeur liée" }, BINDINGS);

    // Le libellé (persisté) et la valeur (stateComp) ne se contaminent pas.
    expect(store.getLabel()).toBe("Libellé édité");
    expect(inputView(store)).toBe("Valeur liée");
  });
});
