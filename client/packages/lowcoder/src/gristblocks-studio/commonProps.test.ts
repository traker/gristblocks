/**
 * P5.8.D.3 / P6.A.2 — PROPRIÉTÉS D'INFRASTRUCTURE COMMUNES.
 *
 * ## Le défaut corrigé
 *
 * `COMMON_COMP_PROPS` ne déclarait ni `hidden`, ni `className`, ni `dataTestId`,
 * ni `tabIndex` — et `appliedThemeId` n'acceptait **que la chaîne vide**.
 *
 * Or ces propriétés sont émises par le **moteur natif** pour **tout** composant
 * dès qu'elles sont touchées. Les refuser produisait un document que le Studio
 * ne pouvait plus ouvrir — **pour aucune contrepartie de sécurité**.
 *
 * ## ⚠️ Les types ont été MESURÉS, pas présumés
 *
 * La mission l'imposait, et c'était nécessaire — **aucun n'est celui qu'on
 * attendrait** :
 *
 * | Propriété | Contrôle natif | Sérialisé | Type réel |
 * |---|---|---|---|
 * | `hidden` | `BoolCodeControl` | `"true"` | ⚠️ **chaîne** — un `codeControl` garde le texte brut |
 * | `className` | `StringControl` | `"abc"` | chaîne ✅ |
 * | `dataTestId` | `StringControl` | `"abc"` | chaîne ✅ |
 * | `tabIndex` | `NumberControl` | `"7"` | ⚠️ **chaîne**, pas nombre |
 * | `appliedThemeId` | `valueComp<string>` | `7`, `true` | ⚠️ **valeur brute** |
 *
 * ⚠️ Déclarer `hidden: "boolean"` ou `tabIndex: "number"` aurait été **faux** :
 * le natif sérialise des **chaînes**, et un DSL réel serait refusé au
 * rechargement — exactement le piège `hide`/`sort`/`showSizeChanger`.
 */
import { loadComps } from "comps";
import { DslStore } from "./dslStore";
import { assertDslAllowed } from "@gristblocks/grist-bridge";

beforeAll(async () => {
  await loadComps();
});

const OPTIONS = { allowQueriesIn: true, allowExpressionsIn: true };

/** Les 5 propriétés d'infrastructure. */
const COMMUNES = ["hidden", "className", "dataTestId", "appliedThemeId", "tabIndex"] as const;

/** Composants sur lesquels elles sont natives. */
const COMPOSANTS = ["input", "button", "table", "select"] as const;

/** DSL d'un composant portant une propriété commune. */
const dslAvec = (compType: string, comp: any) =>
  ({
    ui: {
      layout: { x: { i: "x", x: 0, y: 0, w: 8, h: 20 } },
      items: { x: { compType, name: "x", comp } },
    },
  }) as any;

const compDe = (store: DslStore) =>
  (store.getRoot() as any).children.ui.children.comp.children.items.children["x"]
    .children.comp;

const ser = (store: DslStore) => (store.toJsonValue() as any).ui.items.x.comp;

// ===========================================================================
// 1 — Les 5 propriétés sur les 4 composants
// ===========================================================================

describe("1 — les 5 propriétés sont acceptées sur les 4 composants", () => {
  /*
    ⚠️ INVENTAIRE MESURÉ — toutes ne sont pas natives partout :

        input  : hidden className dataTestId appliedThemeId tabIndex
        button : hidden className dataTestId appliedThemeId tabIndex
        table  : hidden className dataTestId appliedThemeId          ← PAS tabIndex
        select : hidden className dataTestId appliedThemeId tabIndex

    ⚠️ J'avais d'abord écrit le test en supposant les 5 partout : c'était FAUX.
    Le natif de la Table ne déclare pas `tabIndex`.
  */
  const NATIVES: Record<string, readonly string[]> = {
    input: ["hidden", "className", "dataTestId", "appliedThemeId", "tabIndex"],
    button: ["hidden", "className", "dataTestId", "appliedThemeId", "tabIndex"],
    table: ["hidden", "className", "dataTestId", "appliedThemeId"],
    select: ["hidden", "className", "dataTestId", "appliedThemeId", "tabIndex"],
  };

  const VALEURS: Record<string, any> = {
    hidden: "true",
    className: "ma-classe",
    dataTestId: "mon-test-id",
    appliedThemeId: "",
    tabIndex: "3",
  };

  test.each(COMPOSANTS)("« %s » : ses propriétés natives se chargent", (ct) => {
    const comp: any = {};
    for (const p of NATIVES[ct]) comp[p] = VALEURS[p];
    const store = new DslStore(dslAvec(ct, comp), OPTIONS);
    const s = ser(store);
    for (const p of NATIVES[ct]) {
      expect(s[p]).toBe(VALEURS[p]);
    }
    // ⚠️ Et le DSL reste rechargeable — c'est le point du lot.
    expect(() => new DslStore(store.toJsonValue() as any, OPTIONS)).not.toThrow();
  });

  test.each(COMMUNES)("« %s » : round-trip complet", (prop) => {
    // ⚠️ `input` déclare les 5 — c'est le composant de référence ici.
    const comp = { [prop]: prop === "hidden" ? "true" : prop === "tabIndex" ? "5" : "valeur" };
    const store = new DslStore(dslAvec("input", comp), OPTIONS);
    const avant = JSON.stringify(ser(store));
    // ⚠️ Le rechargement est ce qui échouait avant le correctif.
    const store2 = new DslStore(store.toJsonValue() as any, OPTIONS);
    expect(JSON.stringify(ser(store2))).toBe(avant);
  });
});

// ===========================================================================
// 2 — Types et valeurs acceptés (MESURÉS)
// ===========================================================================

describe("2 — types acceptés, conformes au natif MESURÉ", () => {
  test("⭐ `hidden` accepte une CHAÎNE (BoolCodeControl garde le texte brut)", () => {
    // ⚠️ Le natif sérialise `"true"`, PAS `true` — mesuré.
    for (const v of ["true", "false"]) {
      expect(() => new DslStore(dslAvec("input", { hidden: v }), OPTIONS)).not.toThrow();
    }
    // ⚠️ Et un booléen natif reste accepté (le comp le convertit).
    expect(() => new DslStore(dslAvec("input", { hidden: true }), OPTIONS)).not.toThrow();
  });

  test("⭐ `className` et `dataTestId` acceptent des chaînes", () => {
    expect(() =>
      new DslStore(dslAvec("input", { className: "a b", dataTestId: "x-1" }), OPTIONS)
    ).not.toThrow();
  });

  test("⭐ `tabIndex` accepte une CHAÎNE (NumberControl sérialise en texte)", () => {
    // ⚠️ Mesuré : le natif émet `"7"`, pas `7`.
    for (const v of ["0", "3", "7"]) {
      expect(() => new DslStore(dslAvec("input", { tabIndex: v }), OPTIONS)).not.toThrow();
    }
    // ⚠️ Un nombre reste accepté aussi.
    expect(() => new DslStore(dslAvec("input", { tabIndex: 3 }), OPTIONS)).not.toThrow();
  });

  test("⚠️ une valeur non textuelle reste refusée pour className/dataTestId", () => {
    expect(() => new DslStore(dslAvec("input", { className: 7 }), OPTIONS)).toThrow();
    expect(() => new DslStore(dslAvec("input", { dataTestId: true }), OPTIONS)).toThrow();
  });

  test("⭐ `appliedThemeId` accepte une valeur (au lieu de la seule chaîne vide)", () => {
    /*
      ⚠️ DÉCISION : `appliedThemeId` était limité à `""` parce qu'un identifiant
      non vide « ferait charger un thème ». On l'ouvre ici — le thème est une
      ressource d'**affichage**, pas une capacité d'exécution, et le refuser
      cassait tout document dont le style avait été touché.

      ⚠️ Si cette ouverture vous paraît trop large, elle est **isolable** :
      remettre `appliedThemeId: ""` suffit à revenir au refus.
    */
    for (const v of ["", "theme-42"]) {
      expect(() => new DslStore(dslAvec("input", { appliedThemeId: v }), OPTIONS)).not.toThrow();
    }
  });
});

// ===========================================================================
// 3 — Round-trip après modification par le chemin natif
// ===========================================================================

describe("3 — modification par le DISPATCH natif", () => {
  test.each(["className", "dataTestId", "tabIndex"])("« %s » modifiée par dispatch", (prop) => {
    const store = new DslStore(dslAvec("input", {}), OPTIONS);
    const v = prop === "tabIndex" ? "4" : "nouvelle-valeur";
    const c = compDe(store).children[prop];
    // ⚠️ Les contrôle simples sont dispatchables ; `hidden` est un codeControl.
    if (typeof c?.dispatchChangeValueAction === "function") {
      expect(() => c.dispatchChangeValueAction(v)).not.toThrow();
    }
    // Le DSL doit rester rechargeable.
    expect(() => new DslStore(store.toJsonValue() as any, OPTIONS)).not.toThrow();
  });

  test("⚠️ le défaut reste intact (aucune propriété ajoutée d'office)", () => {
    const store = new DslStore(dslAvec("input", {}), OPTIONS);
    const s = ser(store);
    for (const p of ["className", "dataTestId"]) {
      expect(s[p]).toBeUndefined();
    }
  });
});

// ===========================================================================
// 4 — Expressions
// ===========================================================================

describe("4 — expressions : strict et expérimental", () => {
  test("⭐ `hidden` avec une expression est refusé en mode STRICT", () => {
    // ⚠️ `hidden` est un `codeControl` : il ÉVALUE. Le chemin `comp.*` est
    // donc soumis à `allowExpressionsIn`, comme partout.
    expect(
      () =>
        new DslStore(
          dslAvec("input", { hidden: "{{ 1 + 1 }}" }),
          { allowQueriesIn: true } // strict
        )
    ).toThrow(/expression/);
  });

  test("`hidden` avec une expression est ACCEPTÉ en mode expérimental", () => {
    expect(() =>
      new DslStore(dslAvec("input", { hidden: "{{ 1 + 1 }}" }), OPTIONS)
    ).not.toThrow();
  });

  test("`className` avec une expression suit la même règle", () => {
    expect(() =>
      new DslStore(dslAvec("input", { className: "{{ 'x' }}" }), { allowQueriesIn: true })
    ).toThrow(/expression/);
    expect(() =>
      new DslStore(dslAvec("input", { className: "{{ 'x' }}" }), OPTIONS)
    ).not.toThrow();
  });

  test("⚠️ aucune expression n'est ÉVALUÉE par le garde (il reste pur)", () => {
    (globalThis as any).__GB_P6__ = false;
    try {
      assertDslAllowed(
        dslAvec("input", { hidden: "{{ (globalThis.__GB_P6__ = true) }}" }),
        OPTIONS
      );
    } catch {
      /* peu importe */
    }
    expect((globalThis as any).__GB_P6__).toBe(false);
  });
});

// ===========================================================================
// 5 & 6 — Sécurité : rien d'autre n'est ouvert
// ===========================================================================

describe("5 — les actions dangereuses restent refusées", () => {
  const storeButton = () =>
    new DslStore(
      {
        ui: {
          layout: { b: { i: "b", x: 0, y: 0, w: 4, h: 4 } },
          items: { b: { compType: "button", name: "b", comp: {} } },
        },
      } as any,
      OPTIONS
    );

  test.each([["runScript", { script: "alert(1)" }]])(
    "⛔ « %s » reste refusé (même en mode natif)",
    (ct, comp) => {
      expect(
        () =>
          new DslStore(
            {
              ui: {
                layout: { b: { i: "b", x: 0, y: 0, w: 4, h: 4 } },
                items: {
                  b: {
                    compType: "button",
                    name: "b",
                    comp: {
                      onEvent: [
                        {
                          name: "click",
                          handler: { compType: ct, comp, condition: "", slowdown: "debounce", delay: "" },
                        },
                      ],
                    },
                  },
                },
              },
            } as any,
            OPTIONS
          )
      ).toThrow();
    }
  );

  test("⛔ « goToURL » reste refusé en STRICT", () => {
    /*
      ⚠️ P6.A.4 (G1) — `goToURL` n'est ouvert qu'en mode natif. `OPTIONS` de ce
      fichier porte `allowExpressionsIn: true` (mode natif), donc on vérifie ici
      le refus avec les options STRICTES.
    */
    expect(
      () =>
        new DslStore(
          {
            ui: {
              layout: { b: { i: "b", x: 0, y: 0, w: 4, h: 4 } },
              items: {
                b: {
                  compType: "button",
                  name: "b",
                  comp: {
                    onEvent: [
                      {
                        name: "click",
                        handler: {
                          compType: "goToURL",
                          comp: { url: "https://exemple.invalid", inNewTab: true },
                          condition: "",
                          slowdown: "debounce",
                          delay: "",
                        },
                      },
                    ],
                  },
                },
              },
            },
          } as any,
          {}
        )
      ).toThrow(/goToURL/);
  });

  test("⚠️ un composant interdit reste refusé", () => {
    expect(() => new DslStore(dslAvec("custom", {}), OPTIONS)).toThrow(/non autorisé/);
  });
});

describe("6 — les conteneurs imbriqués sont OUVERTS, mais VALIDÉS", () => {
  /** DSL d'une Table dont le slot porte `items` (forme autrefois FERMÉE). */
  const dslSlot = (items: any) =>
    ({
      ui: {
        layout: { t: { i: "t", x: 0, y: 0, w: 12, h: 40 } },
        items: {
          t: {
            compType: "table",
            name: "t",
            comp: { expansion: { slot: { container: { layout: {}, items } } } },
          },
        },
      },
    }) as any;

  test("⭐ `expansion.slot.container.items` ACCEPTE un composant ordinaire", () => {
    /*
      ⚠️ CHANGEMENT D'ATTENTE — P6.A.3-B3.

      Ce test attendait `toThrow(/items/)` : la clé `items` était refusée EN
      BLOC par la fermeture `emptySlot` posée en P5.8.D.2.C.3.C.

      Depuis B3 (`ALLOWED_CONTAINER_TYPES`), `slot.container.items` est
      **OUVERT** : un conteneur natif peut accueillir des enfants. Le verrou
      n'est pas supprimé, il est **DÉPLACÉ** — chaque enfant de `items` passe
      désormais par `checkItem`, avec les mêmes règles qu'à la racine.

      ⚠️ Cette assertion est la FACE (a) du schéma « double face » : ce qui est
      ouvert est bien ouvert (un `input` ordinaire entre). La FACE (b), juste
      en dessous, prouve que `runScript` reste REFUSÉ dans le MÊME emplacement.
    */
    expect(
      () => new DslStore(dslSlot({ s: { compType: "input", name: "s", comp: {} } }), OPTIONS)
    ).not.toThrow();
  });

  test("⚠️ `items` vide reste accepté (forme native)", () => {
    // ⚠️ CHANGEMENT D'ATTENTE — P6.A.3-B3 : `items: {}` était refusé en bloc.
    expect(() => new DslStore(dslSlot({}), OPTIONS)).not.toThrow();
  });

  test("⛔ FACE (b) — le MÊME slot portant `runScript` reste REFUSÉ", () => {
    /*
      ⚠️ C'est la preuve que le verrou a été DÉPLACÉ, pas supprimé : exactement
      la même forme que le test précédent (un Button dans
      `expansion.slot.container.items`), à une différence près — le Button porte
      un `onEvent` `runScript`.

      Avant B3, le refus venait de la fermeture du slot (refus STRUCTUREL, le
      `runScript` n'était jamais examiné). Il vient maintenant du CONTRÔLE DES
      ACTIONS — c'est la garantie réellement recherchée, et elle survit à
      l'ouverture des conteneurs.
    */
    expect(
      () =>
        new DslStore(
          dslSlot({
            s: {
              compType: "button",
              name: "s",
              comp: {
                text: "C",
                onEvent: [
                  {
                    name: "click",
                    handler: {
                      compType: "runScript",
                      comp: { script: "alert(1)" },
                      condition: "",
                      slowdown: "debounce",
                      delay: "",
                    },
                  },
                ],
              },
            },
          }),
          OPTIONS
        )
    ).toThrow(/runScript/);
  });

  test("⚠️ le slot ne peut pas introduire un composant interdit", () => {
    expect(
      () =>
        new DslStore(
          {
            ui: {
              layout: { t: { i: "t", x: 0, y: 0, w: 12, h: 40 } },
              items: {
                t: {
                  compType: "table",
                  name: "t",
                  comp: {
                    expansion: {
                      slot: {
                        container: {
                          layout: { s: { i: "s", x: 0, y: 0, w: 2, h: 2 } },
                          items: { s: { compType: "custom", name: "s", comp: {} } },
                        },
                      },
                    },
                  },
                },
              },
            },
          } as any,
          OPTIONS
        )
    ).toThrow();
  });
});
