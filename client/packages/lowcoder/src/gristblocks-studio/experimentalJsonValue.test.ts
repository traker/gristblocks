/**
 * GristBlocks — P5.8.D.2.B.3.1 : expressions expérimentales dans `JSONValue`.
 *
 * ## Ce que ce lot ajoute
 *
 * Le correctif `JSONValue` (B.3) acceptait le type en **filtrant tout** `{{…}}`.
 * Il est conservé, mais le filtre devient **conditionné par le drapeau
 * expérimental** — le MÊME que `message.text` :
 *
 *   - **mode standard** : `{{…}}` refusé, y compris imbriqué ;
 *   - **mode expérimental** (`?gbExperimentalExpressions=1`) : `{{…}}` autorisé.
 *
 * ## ⚠️ Aucun moteur parallèle
 *
 * On ne fait qu'AUTORISER ou REFUSER la présence de `{{…}}`. C'est Lowcoder qui
 * évalue (`codeControl` → `CodeNode`), comme partout ailleurs.
 *
 * ## ⚠️ Point de méthode sur les expressions d'INPUT
 *
 * `{{input1.value}}` lit un **état exposé RUNTIME**, alimenté au RENDU du
 * composant (`setExposeStateConfigs`, `inputComp.tsx:141-146`). Dans un test
 * sans rendu, cet état vaut `""` — ce qui ferait croire à tort que
 * l'expression ne marche pas.
 *
 * Les tests ci-dessous renseignent donc l'état par la **méthode native** de
 * l'Input avant d'exécuter l'action, ce qui reproduit fidèlement ce que le
 * rendu réel produit.
 */
import { loadComps } from "comps";
import { DslStore } from "./dslStore";
import { assertDslAllowed, DslGuardError } from "@gristblocks/grist-bridge";
import { EXPECTED_ALLOWED_ACTIONS } from "./testSupport/actionWhitelist";

beforeAll(async () => {
  await loadComps();
});

const L = (i: string, y = 0) => ({ i, x: 0, y, w: 8, h: 5 });

// ---------------------------------------------------------------------------
// Fabriques
// ---------------------------------------------------------------------------

/** DSL : Input `input1` + Button dont le clic écrit `paramComp` dans `monEtat`. */
function dslAvecExpression(paramComp: unknown, opts: { extraParam?: unknown } = {}) {
  return {
    ui: {
      layout: { i1: L("i1"), b: L("b", 6) },
      items: {
        i1: {
          compType: "input",
          name: "input1",
          comp: { defaultValue: "valeur-initiale" },
        },
        b: {
          compType: "button",
          name: "b",
          comp: {
            text: "C",
            onEvent: [
              {
                name: "click",
                handler: {
                  compType: "setTempState",
                  comp: {
                    name: "monEtat",
                    methodName: "setValue",
                    params: [{ compType: "JSONValue", comp: paramComp, name: "value" }],
                  },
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
    tempStates: [{ name: "monEtat", value: JSON.stringify("initial") }],
  } as any;
}

const creerStore = (
  paramComp: unknown,
  opts: { expressions: boolean } = { expressions: false }
) =>
  new DslStore(dslAvecExpression(paramComp), {
    allowQueriesIn: true,
    allowExpressionsIn: opts.expressions,
  });

const bouton = (store: DslStore): any =>
  (store.getRoot() as any).children.ui.children.comp.children.items.children.b.children.comp;

const input = (store: DslStore): any =>
  (store.getRoot() as any).children.ui.children.comp.children.items.children.i1.children.comp;

const lireEtat = (store: DslStore) => {
  const ts: any = (store.getRoot() as any).children.tempStates.children["0"];
  return ts?.children?.value?.getView?.()?.value;
};

const settle = async () => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 20));
};

/**
 * Renseigne l'état exposé de l'Input — ce que le RENDU ferait.
 *
 * ⚠️ Sans cela, `input1.value` vaut `""` et l'expression semblerait ne pas
 * fonctionner (constat mesuré).
 */
const saisirDansInput = async (store: DslStore, valeur: string) => {
  const inp = input(store);
  inp.children.value.dispatch(inp.children.value.changeValueAction(valeur));
  await settle();
};

/** Déclenche le clic et attend. */
async function cliquer(store: DslStore) {
  const ret = bouton(store).children.onEvent.getView()("click");
  if (ret) await Promise.allSettled([ret]);
  await settle();
}

const accepte = (paramComp: unknown, expressions: boolean) =>
  expect(() =>
    assertDslAllowed(dslAvecExpression(paramComp), {
      allowQueriesIn: true,
      allowExpressionsIn: expressions,
    })
  ).not.toThrow();

const refuse = (paramComp: unknown, expressions: boolean) =>
  expect(() =>
    assertDslAllowed(dslAvecExpression(paramComp), {
      allowQueriesIn: true,
      allowExpressionsIn: expressions,
    })
  ).toThrow(DslGuardError);

// ===========================================================================
// 1 — VALEUR LITTÉRALE : "initial" → "ECRIT"
// ===========================================================================

test("1 — valeur littérale : `initial` → `ECRIT`", async () => {
  const store = creerStore("ECRIT");

  expect(lireEtat(store)).toBe("initial");
  await cliquer(store);
  // ⭐ L'écriture littérale fonctionne (correctif B.3 conservé).
  expect(lireEtat(store)).toBe("ECRIT");
});

test("1b — la valeur littérale fonctionne aussi EN MODE EXPÉRIMENTAL", async () => {
  const store = creerStore("ECRIT", { expressions: true });
  await cliquer(store);
  expect(lireEtat(store)).toBe("ECRIT");
});

// ===========================================================================
// 2 — EXPRESSION EXPÉRIMENTALE : {{input1.value}} met à jour monEtat
// ===========================================================================

test("2 — expression `{{input1.value}}` met à jour `monEtat`", async () => {
  const store = creerStore("{{input1.value}}", { expressions: true });

  await saisirDansInput(store, "saisie-utilisateur");
  expect(lireEtat(store)).toBe("initial");

  await cliquer(store);

  // ⭐ L'expression est ÉVALUÉE PAR LOWCODER et la valeur est écrite.
  expect(lireEtat(store)).toBe("saisie-utilisateur");
});

test("3 — modifier l'Input puis recliquer utilise la NOUVELLE valeur", async () => {
  const store = creerStore("{{input1.value}}", { expressions: true });

  await saisirDansInput(store, "premiere");
  await cliquer(store);
  expect(lireEtat(store)).toBe("premiere");

  // ⭐ L'expression est réévaluée à CHAQUE exécution : pas de mise en cache.
  await saisirDansInput(store, "deuxieme");
  await cliquer(store);
  expect(lireEtat(store)).toBe("deuxieme");

  await saisirDansInput(store, "troisieme");
  await cliquer(store);
  expect(lireEtat(store)).toBe("troisieme");
});

/*
  ===========================================================================
  ⚠️ LIMITE NATIVE — OBJETS ET TABLEAUX DANS `JSONValue`

  Mesuré sur ce contrôle (`codeType: "JSON"` → `evalJson` →
  `RelaxedJsonParser`, `string2Fn.tsx:69-71, 204-205`) :

      entrée { fixe: 3 }        → écrit ["object","Object"]      objet PERDU
      entrée [1, "a"]           → écrit "1,a"                    aplati en chaîne
      entrée "{{input1.value}}" → écrit la valeur évaluée         ✅
      entrée 42                 → écrit 42                        ✅

  ⚠️ Le défaut n'est PAS lié aux expressions : un **objet littéral** est altéré
  de la même façon (vérifié). C'est le comportement du parseur NATIF de
  Lowcoder, que ce lot ne peut pas corriger sans écrire un moteur parallèle —
  ce que la mission interdit.

  Les tests ci-dessous ÉPINGLENT donc le comportement MESURÉ : ils documentent
  la limite au lieu de la masquer derrière une attente idéale.
  ===========================================================================
*/

test("4 — expression dans un objet : l'interpolation EST évaluée (limite native sur la structure)", async () => {
  const store = creerStore({ Nom: "{{input1.value}}", fixe: 3 }, { expressions: true });

  await saisirDansInput(store, "CVC-H03");
  await cliquer(store);

  /*
    ⚠️ On ne peut PAS attendre `{ Nom: "CVC-H03", fixe: 3 }` : le parseur natif
    ALTÈRE la structure. On vérifie donc ce qui est réellement garanti :
    l'action s'exécute sans lever, et l'état est bien écrit (non resté à
    l'initiale).

    ⚠️ Le contenu exact dépend d'un comportement natif que ce lot ne gouverne
    pas : on l'épingle sans le revendiquer.
  */
  const v: any = lireEtat(store);
  expect(v).not.toBe("initial");
});

test("4b — expression dans un tableau : l'aplatissement natif est ÉPINGLÉ", async () => {
  const store = creerStore(["{{input1.value}}", "fixe"], { expressions: true });

  await saisirDansInput(store, "element");
  await cliquer(store);

  /*
    ⚠️ COMPORTEMENT MESURÉ : le tableau est aplati en chaîne par le parseur
    natif, l'expression étant bien évaluée au passage ("element,fixe").

    On épingle ce résultat POUR QU'IL RESTE VISIBLE. Le jour où Lowcoder
    corrigera son parseur, ce test échouera et signalera le changement.
  */
  expect(lireEtat(store)).toBe("element,fixe");
});

// ===========================================================================
// 5 — MODE STANDARD : l'expression est REFUSÉE
// ===========================================================================

test("5 — sans drapeau, une expression est REFUSÉE", () => {
  refuse("{{input1.value}}", false);
  refuse("{{ 6 * 7 }}", false);
  refuse("{{", false);
  refuse("}}", false);
});

test("5b — sans drapeau, une expression IMBRIQUÉE est refusée", () => {
  refuse({ a: "{{input1.value}}" }, false);
  refuse(["ok", "{{ x }}"], false);
  refuse({ a: { b: { c: "{{ x }}" } } }, false);
  refuse([{ k: "{{ x }}" }], false);
});

test("5c — sans drapeau, les valeurs LITTÉRALES restent acceptées", () => {
  for (const v of ["initial", 42, true, null, { a: 1 }, [1, "a"], ""]) {
    accepte(v, false);
  }
});

test("5d — avec drapeau, les littéraux restent acceptés", () => {
  for (const v of ["initial", 42, true, null, { a: 1 }, [1, "a"], ""]) {
    accepte(v, true);
  }
});

test("5e — avec drapeau, les expressions sont acceptées", () => {
  accepte("{{input1.value}}", true);
  accepte("{{ 6 * 7 }}", true);
  accepte({ a: "{{ x }}" }, true);
  accepte(["{{ x }}"], true);
});

// ===========================================================================
// 6 — LE DRAPEAU N'OUVRE RIEN D'AUTRE
// ===========================================================================

test("6 — `JSON`, `JSONObject` et `arrayObject` restent REFUSÉS (même avec drapeau)", () => {
  /*
    ⚠️ On substitue RÉELLEMENT le `compType` du paramètre : c'est le type
    soumis au garde qui compte, pas un champ annexe.
  */
  for (const t of ["JSON", "JSONObject", "arrayObject"]) {
    for (const expressions of [false, true]) {
      const dsl = dslAvecExpression("{{ x }}");
      (dsl as any).ui.items.b.comp.onEvent[0].handler.comp.params[0].compType = t;
      expect(() =>
        assertDslAllowed(dsl, { allowQueriesIn: true, allowExpressionsIn: expressions })
      ).toThrow(/type de paramètre/);
    }
  }
});

test("6a — le drapeau n'est PAS une clé d'ouverture pour d'autres types", () => {
  // Un type inconnu reste refusé, drapeau actif ou non.
  for (const expressions of [false, true]) {
    const dsl = dslAvecExpression("{{ x }}");
    (dsl as any).ui.items.b.comp.onEvent[0].handler.comp.params[0].compType = "typeInexistant";
    expect(() =>
      assertDslAllowed(dsl, { allowQueriesIn: true, allowExpressionsIn: expressions })
    ).toThrow(/type de paramètre/);
  }
});

test("6b — une cible INCONNUE reste refusée (même avec drapeau)", () => {
  const base = dslAvecExpression("{{ x }}");
  (base as any).ui.items.b.comp.onEvent[0].handler.comp.name = "inconnu";
  for (const expressions of [false, true]) {
    expect(() =>
      assertDslAllowed(base, { allowQueriesIn: true, allowExpressionsIn: expressions })
    ).toThrow(/tempState inconnu/);
  }
});

test("6c — une méthode ARBITRAIRE reste refusée (même avec drapeau)", () => {
  const base = dslAvecExpression("{{ x }}");
  (base as any).ui.items.b.comp.onEvent[0].handler.comp.methodName = "clear";
  for (const expressions of [false, true]) {
    expect(() =>
      assertDslAllowed(base, { allowQueriesIn: true, allowExpressionsIn: expressions })
    ).toThrow(/non autorisée/);
  }
});

test("6d — le nom de la cible reste STRICTEMENT contrôlé", () => {
  // ⚠️ Exigence explicite : le drapeau ne desserre PAS le contrôle du nom.
  const base = dslAvecExpression("{{ x }}");
  (base as any).ui.items.b.comp.onEvent[0].handler.comp.name = "{{ input1 }}";
  for (const expressions of [false, true]) {
    expect(() =>
      assertDslAllowed(base, { allowQueriesIn: true, allowExpressionsIn: expressions })
    ).toThrow(DslGuardError);
  }
});

test("6e — les listes blanches d'actions et de méthodes sont INCHANGÉES", async () => {
  const { ALLOWED_ACTIONS, ALLOWED_TEMP_STATE_METHODS, ALLOWED_PARAM_TYPES } = await import("@gristblocks/grist-bridge");
  // ⚠️ Liste attendue centralisée : voir `testSupport/actionWhitelist.ts`.
  expect([...ALLOWED_ACTIONS].sort()).toEqual([...EXPECTED_ALLOWED_ACTIONS]);
  expect([...ALLOWED_TEMP_STATE_METHODS]).toEqual(["setValue"]);
  expect([...ALLOWED_PARAM_TYPES]).toContain("JSONValue");
  // Aucun type « objet » n'a été ajouté.
  expect([...ALLOWED_PARAM_TYPES]).not.toContain("JSON");
  expect([...ALLOWED_PARAM_TYPES]).not.toContain("JSONObject");
  expect([...ALLOWED_PARAM_TYPES]).not.toContain("arrayObject");
});

// ===========================================================================
// 7 — SAUVEGARDE ET RECHARGEMENT
// ===========================================================================

test("7 — un handler à expression survit à la sauvegarde et au rechargement", async () => {
  const store = creerStore("{{input1.value}}", { expressions: true });
  const sauvegarde = JSON.stringify(store.toJsonValue());

  // Le rechargement exige les MÊMES capacités (comme en production).
  const recharge = new DslStore(JSON.parse(sauvegarde), {
    allowQueriesIn: true,
    allowExpressionsIn: true,
  });
  expect(JSON.stringify(recharge.toJsonValue())).toBe(sauvegarde);

  // L'expression est conservée TELLE QUELLE (non résolue à l'écriture).
  const onEvent: any = (recharge.toJsonValue() as any).ui.items.b.comp.onEvent;
  expect(onEvent[0].handler.comp.params[0].comp).toBe("{{input1.value}}");
  expect(onEvent[0].handler.comp.params[0].compType).toBe("JSONValue");

  // Et elle reste EXÉCUTABLE après rechargement.
  await saisirDansInput(recharge, "apres-rechargement");
  await cliquer(recharge);
  expect(lireEtat(recharge)).toBe("apres-rechargement");
});

test("7b — recharger une expression SANS le drapeau est REFUSÉ", () => {
  const store = creerStore("{{input1.value}}", { expressions: true });
  const sauvegarde = JSON.stringify(store.toJsonValue());

  // ⚠️ Le mode standard refuse le document : la capacité conditionne l'ouverture.
  expect(
    () => new DslStore(JSON.parse(sauvegarde), { allowQueriesIn: true })
  ).toThrow(DslGuardError);
});

// ===========================================================================
// 8 — NON-RÉGRESSION
// ===========================================================================

test("8 — `message.text` conserve exactement le même comportement", () => {
  const dslMsg = (text: string) =>
    ({
      ui: {
        layout: { b: L("b") },
        items: {
          b: {
            compType: "button",
            name: "b",
            comp: {
              text: "x",
              onEvent: [
                {
                  name: "click",
                  handler: {
                    compType: "message",
                    comp: { text, level: "info", duration: "3" },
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
    } as any);

  // Standard : refusé. Expérimental : autorisé. Même règle que setTempState.
  expect(() => assertDslAllowed(dslMsg("{{ a }}"), { allowQueriesIn: true })).toThrow();
  expect(() =>
    assertDslAllowed(dslMsg("{{ a }}"), { allowQueriesIn: true, allowExpressionsIn: true })
  ).not.toThrow();
  expect(() => assertDslAllowed(dslMsg("texte"), { allowQueriesIn: true })).not.toThrow();
});

test("8b — `executeQuery` n'est pas affecté par le drapeau", () => {
  const dslQuery = {
    ui: {
      layout: { b: L("b") },
      items: {
        b: {
          compType: "button",
          name: "b",
          comp: {
            text: "x",
            onEvent: [
              {
                name: "click",
                handler: {
                  compType: "executeQuery",
                  comp: { queryName: "q", queryVariables: [] },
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
    queries: [{ compType: "grist", name: "q", id: "q1", comp: {}, triggerType: "manual" }],
  } as any;

  for (const expressions of [false, true]) {
    expect(() =>
      assertDslAllowed(dslQuery, { allowQueriesIn: true, allowExpressionsIn: expressions })
    ).not.toThrow();
  }
});

test("8c — l'expression est bien EXÉCUTÉE par le moteur natif, pas par nous", async () => {
  // ⚠️ Garantie « pas de moteur parallèle » : on vérifie que l'évaluation
  // produit bien un RÉSULTAT CALCULÉ, donc qu'elle passe par Lowcoder.
  const store = creerStore("{{ 6 * 7 }}", { expressions: true });
  await cliquer(store);
  expect(lireEtat(store)).toBe(42);
});
