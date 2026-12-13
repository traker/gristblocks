/**
 * GristBlocks — P8 : qui déclenche quoi.
 *
 * Le test qui compte : une **faute de frappe** entre le nom saisi dans le bouton
 * et le nom de la règle doit être DÉTECTÉE. C'était le trou fonctionnel : le
 * bouton ne faisait rien, sans aucun message.
 */
import {
  collectHostEventUsages,
  declaredRuleNames,
  rulesWithoutTrigger,
  triggersOf,
  usagesWithoutRule,
} from "./hostEventUsage";

// ---------------------------------------------------------------------------
// Fabriques
// ---------------------------------------------------------------------------

/** DSL minimal : un bouton qui émet `rule` sur `click`. */
function dslWithButton(rule: string | null, component = "submitButton") {
  return {
    ui: {
      layout: { k1: { i: "k1", x: 0, y: 0, w: 4, h: 4 } },
      items: {
        k1: {
          compType: "button",
          name: component,
          comp: {
            text: "Enregistrer",
            onEvent: [
              {
                name: "click",
                handler: {
                  compType: "triggerHostEvent",
                  comp: rule === null ? {} : { name: rule },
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
  };
}

/**
 * ⚠️ Les diagnostics prennent des NOMS, pas une configuration : ils doivent
 * fonctionner pendant la saisie, quand la règle n'est pas encore valide.
 */
const NOMS = ["saveProject", "createProject"];

// ---------------------------------------------------------------------------
// Relevé
// ---------------------------------------------------------------------------

describe("collectHostEventUsages", () => {
  test("relève le nom, le composant et l'événement", () => {
    const usages = collectHostEventUsages(dslWithButton("saveProject"));
    expect(usages).toEqual([
      { component: "submitButton", event: "click", rule: "saveProject" },
    ]);
  });

  test("ignore un handler non configuré (nom vide)", () => {
    expect(collectHostEventUsages(dslWithButton(null))).toEqual([]);
    expect(collectHostEventUsages(dslWithButton(""))).toEqual([]);
  });

  test("ignore les autres actions", () => {
    const dsl = {
      ui: {
        items: {
          k1: {
            name: "b1",
            comp: {
              onEvent: [
                { name: "click", handler: { compType: "executeQuery", comp: { queryName: "q1" } } },
                { name: "click", handler: { compType: "message", comp: {} } },
              ],
            },
          },
        },
      },
    };
    expect(collectHostEventUsages(dsl)).toEqual([]);
  });

  test("relève plusieurs déclencheurs, sur plusieurs composants", () => {
    const dsl = {
      ui: {
        items: {
          k1: {
            name: "b1",
            comp: {
              onEvent: [{ name: "click", handler: { compType: "triggerHostEvent", comp: { name: "saveProject" } } }],
            },
          },
          k2: {
            name: "b2",
            comp: {
              onEvent: [{ name: "doubleClick", handler: { compType: "triggerHostEvent", comp: { name: "createProject" } } }],
            },
          },
        },
      },
    };
    const usages = collectHostEventUsages(dsl);
    expect(usages).toEqual([
      { component: "b1", event: "click", rule: "saveProject" },
      { component: "b2", event: "doubleClick", rule: "createProject" },
    ]);
  });

  test("défensif : DSL absent ou inattendu", () => {
    expect(collectHostEventUsages(undefined)).toEqual([]);
    expect(collectHostEventUsages({})).toEqual([]);
    expect(collectHostEventUsages({ ui: { items: null } })).toEqual([]);
    expect(collectHostEventUsages({ ui: { items: { k: null } } })).toEqual([]);
  });

  test("utilise la clé d'item comme nom de repli", () => {
    const dsl = {
      ui: {
        items: {
          sansNom: {
            comp: {
              onEvent: [{ name: "click", handler: { compType: "triggerHostEvent", comp: { name: "saveProject" } } }],
            },
          },
        },
      },
    };
    expect(collectHostEventUsages(dsl)[0].component).toBe("sansNom");
  });
});

// ---------------------------------------------------------------------------
// Diagnostics croisés
// ---------------------------------------------------------------------------

describe("usagesWithoutRule — la faute de frappe", () => {
  test("⭐ un nom mal orthographié est DÉTECTÉ", () => {
    const usages = collectHostEventUsages(dslWithButton("saveProjet"));
    const manquants = usagesWithoutRule(usages, NOMS);
    expect(manquants).toHaveLength(1);
    expect(manquants[0].rule).toBe("saveProjet");
  });

  test("un nom correct ne remonte rien", () => {
    const usages = collectHostEventUsages(dslWithButton("saveProject"));
    expect(usagesWithoutRule(usages, NOMS)).toEqual([]);
  });

  test("sans règle déclarée, tout déclenchement est orphelin", () => {
    expect(usagesWithoutRule(collectHostEventUsages(dslWithButton("saveProject")), [])).toHaveLength(1);
  });
});

describe("rulesWithoutTrigger — la règle morte", () => {
  test("une règle que personne n'émet est signalée", () => {
    const usages = collectHostEventUsages(dslWithButton("saveProject"));
    expect(rulesWithoutTrigger(NOMS, usages)).toEqual(["createProject"]);
  });

  test("aucune règle morte quand tout est branché", () => {
    const dsl = {
      ui: {
        items: {
          k1: { name: "b1", comp: { onEvent: [{ name: "click", handler: { compType: "triggerHostEvent", comp: { name: "saveProject" } } }] } },
          k2: { name: "b2", comp: { onEvent: [{ name: "click", handler: { compType: "triggerHostEvent", comp: { name: "createProject" } } }] } },
        },
      },
    };
    expect(rulesWithoutTrigger(NOMS, collectHostEventUsages(dsl))).toEqual([]);
  });
});

describe("triggersOf — qui déclenche cette règle", () => {
  test("rend les déclencheurs d'une règle, dans l'ordre du DSL", () => {
    const dsl = {
      ui: {
        items: {
          k1: { name: "b1", comp: { onEvent: [{ name: "click", handler: { compType: "triggerHostEvent", comp: { name: "saveProject" } } }] } },
          k2: { name: "b2", comp: { onEvent: [{ name: "click", handler: { compType: "triggerHostEvent", comp: { name: "createProject" } } }] } },
        },
      },
    };
    const usages = collectHostEventUsages(dsl);
    expect(triggersOf(usages, "saveProject").map((u) => u.component)).toEqual(["b1"]);
    expect(triggersOf(usages, "inconnue")).toEqual([]);
  });
});


describe("declaredRuleNames", () => {
  test("nettoie, écarte les vides et déduplique", () => {
    expect(declaredRuleNames([" saveProject ", "", "   ", "saveProject", "autre"]))
      .toEqual(["saveProject", "autre"]);
  });

  test("un brouillon vide ne déclare rien", () => {
    expect(declaredRuleNames([])).toEqual([]);
  });
});
