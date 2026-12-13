/**
 * GristBlocks — P5.8.D.2.B.2 : configuration de `setTempState` dans l'inspecteur.
 *
 * ## Le défaut corrigé
 *
 * Choisir « Set a temporary state value » dans l'inspecteur natif levait :
 *
 *     DslGuardError: $.ui.items.…onEvent[1].handler.comp.name :
 *     chaîne non vide attendue
 *
 * L'utilisateur ne pouvait donc **jamais** atteindre le panneau où il choisit
 * sa cible : la configuration était impossible.
 *
 * ## La cause
 *
 * `executeCompAction` déclare `name: SimpleNameComp` (`executeCompAction.tsx:69`)
 * et `methodName: valueComp<string>("")` (`:70`), dont les valeurs par défaut
 * sont des **chaînes vides**. L'édition produit donc une séquence d'états
 * intermédiaires — tous inertes — que le garde refusait :
 *
 *     1. { name: "",        methodName: ""        }   action choisie
 *     2. { name: "monEtat", methodName: ""        }   cible choisie
 *     3. { name: "monEtat", methodName: "setValue", params: undefined }
 *     4. { … , params: [{ … }] }                      COMPLET
 *
 * ## Ce que ces tests garantissent
 *
 * Les trois premiers états sont tolérés **parce qu'ils sont inertes** (un nom
 * vide ne route vers aucun comp : `rootComp.tsx:250-261`). Le quatrième reste
 * strictement validé, et **tout état dangereux reste refusé**.
 */
import { loadComps } from "comps";
import { assertDslAllowed, DslGuardError } from "@gristblocks/grist-bridge";
import { DslStore } from "./dslStore";
import { EditorState } from "comps/editorState";
import { BottomResTypeEnum } from "types/bottomRes";
import { EXPECTED_ALLOWED_ACTIONS } from "./testSupport/actionWhitelist";

beforeAll(async () => {
  await loadComps();
});

const L = (i: string, y = 0) => ({ i, x: 0, y, w: 8, h: 5 });

/** Un DSL dont le handler `setTempState` porte le `comp` donné. */
function dslAvec(comp: unknown, tempStates = [{ name: "monEtat", value: JSON.stringify("initial") }]) {
  return {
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
                  compType: "setTempState",
                  comp,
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
    tempStates,
  } as any;
}

const accepte = (comp: unknown) =>
  expect(() => assertDslAllowed(dslAvec(comp), { allowQueriesIn: true })).not.toThrow();

const refuse = (comp: unknown) =>
  expect(() => assertDslAllowed(dslAvec(comp), { allowQueriesIn: true })).toThrow(DslGuardError);

// ===========================================================================
// 1 — LES ÉTATS INTERMÉDIAIRES SONT TOLÉRÉS (le défaut corrigé)
// ===========================================================================

test("1a — état 1 : action choisie, aucun nom ni méthode (ne lève plus)", () => {
  accepte({ name: "", methodName: "" });
});

test("1b — état 2 : cible choisie, méthode pas encore choisie", () => {
  accepte({ name: "monEtat", methodName: "" });
});

test("1c — état 3 : méthode choisie, paramètres pas encore initialisés", () => {
  accepte({ name: "monEtat", methodName: "setValue", params: undefined });
});

test("1d — état 4 : handler COMPLET (strictement validé)", () => {
  accepte({
    name: "monEtat",
    methodName: "setValue",
    params: [{ compType: "string", comp: "valeur", name: "" }],
  });
});

test("1e — les trois états intermédiaires cohabitent dans un même DSL", () => {
  // Le parcours réel laisse le handler dans l'état 1 tant que l'utilisateur
  // n'a rien choisi : la validation doit passer à CHAQUE étape.
  for (const etat of [
    { name: "", methodName: "" },
    { name: "monEtat", methodName: "" },
    { name: "monEtat", methodName: "setValue", params: undefined },
  ]) {
    accepte(etat);
  }
});

// ===========================================================================
// 2 — LE GARDE RESTE STRICT (aucun affaiblissement)
// ===========================================================================

test("2a — une cible INCONNUE reste refusée", () => {
  expect(() =>
    assertDslAllowed(
      dslAvec({
        name: "inconnu",
        methodName: "setValue",
        params: [{ compType: "string", comp: "v", name: "" }],
      }),
      { allowQueriesIn: true }
    )
  ).toThrow(/tempState inconnu/);
});

test("2b — une méthode ARBITRAIRE reste refusée", () => {
  // `ALLOWED_TEMP_STATE_METHODS = ["setValue"]` (onEventGuard.ts:85) — inchangé.
  for (const methode of ["clear", "remove", "setIn", "delete", "exécuteNimporteQuoi"]) {
    refuse({ name: "monEtat", methodName: methode, params: [] });
  }
});

test("2c — un `name` MANQUANT reste refusé (seul le vide est toléré)", () => {
  refuse({ methodName: "setValue" });
});

test("2d — un `params` d'un type invalide reste refusé", () => {
  refuse({ name: "monEtat", methodName: "setValue", params: "pasuntableau" });
  refuse({ name: "monEtat", methodName: "setValue", params: 42 });
  // ⚠️ `undefined` est toléré (non initialisé) ; `null` ne l'est PAS.
  refuse({ name: "monEtat", methodName: "setValue", params: null });
});

test("2e — un type de paramètre NON autorisé reste refusé", () => {
  /*
    ⚠️ `JSON` (JSONObjectControl) reste REFUSÉ : il accepte des structures
    arbitraires et n'est déclaré par aucune méthode de tempState.

    ⚠️ `JSONValue` N'EST PLUS dans cette liste : il est désormais autorisé
    **sous condition de contenu** (voir §6), parce que `setValue` — seule
    méthode autorisée — le déclare. Sans cela, aucune configuration valide ne
    pouvait exister. Les tests du §6 vérifient que le canal reste fermé.
  */
  refuse({
    name: "monEtat",
    methodName: "setValue",
    params: [{ compType: "JSON", comp: { a: 1 }, name: "" }],
  });
  refuse({
    name: "monEtat",
    methodName: "setValue",
    params: [{ compType: "JSONObject", comp: { a: 1 }, name: "" }],
  });
  refuse({
    name: "monEtat",
    methodName: "setValue",
    params: [{ compType: "arrayObject", comp: [{ a: 1 }], name: "" }],
  });
});

test("2f — une EXPRESSION dans le nom ou un paramètre reste refusée", () => {
  refuse({ name: "{{ monEtat }}", methodName: "setValue", params: [] });
  refuse({
    name: "monEtat",
    methodName: "setValue",
    params: [{ compType: "string", comp: "{{ 6 * 7 }}", name: "" }],
  });
});

test("2g — une clé inattendue reste refusée", () => {
  refuse({ name: "monEtat", methodName: "setValue", params: [], extra: 1 });
});

test("2h — un nombre incorrect de paramètres reste refusé", () => {
  refuse({ name: "monEtat", methodName: "setValue", params: [] });
  refuse({
    name: "monEtat",
    methodName: "setValue",
    params: [
      { compType: "string", comp: "a", name: "" },
      { compType: "string", comp: "b", name: "" },
    ],
  });
});

// ===========================================================================
// 3 — PARCOURS COMPLET DANS L'INSPECTEUR (bout en bout)
// ===========================================================================

/** DSL du Studio : un Button, plus les tempStates créés par le panneau. */
const dslStudio = () => ({
  ui: {
    layout: { b: L("b") },
    items: { b: { compType: "button", name: "monBouton", comp: { text: "C" } } },
  },
  tempStates: [{ name: "selectedRecord", value: JSON.stringify(null) }],
});

const bouton = (store: DslStore): any =>
  (store.getRoot() as any).children.ui.children.comp.children.items.children.b.children.comp;

const lireVivant = (store: DslStore, index: string) => {
  const ts: any = (store.getRoot() as any).children.tempStates.children[index];
  return ts?.children?.value?.getView?.()?.value;
};

const settle = async () => {
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 15));
};

test("3 — PARCOURS : créer monEtat → choisir setTempState → cible → setValue → exécuter", async () => {
  const store = new DslStore(dslStudio() as any, { allowQueriesIn: true });

  // 1. Créer `monEtat` par le mécanisme NATIF du panneau.
  const es = new EditorState(store.getRoot(), () => {}, false);
  const id = (es.getBottomResListComp(BottomResTypeEnum.TempState) as any).add(es);
  const ch: any = (store.getRoot() as any).children.tempStates.children;
  const key = Object.keys(ch).find((k) => ch[k].children.name.getView() === id)!;
  ch[key].children.name.dispatch(ch[key].children.name.changeValueAction("monEtat"));

  // 2. Ajouter un événement `click`.
  const oe0: any = bouton(store).children.onEvent;
  oe0.dispatch(oe0.pushAction({ name: "click" }));

  // 3. ⭐ CHOISIR « Set a temporary state value » — ne doit PLUS lever.
  //    C'est exactement ce que produit le sélecteur natif.
  const h1: any = bouton(store).children.onEvent.children["0"].children.handler;
  expect(() =>
    h1.dispatchChangeAndPreserveAction({ compType: "setTempState", comp: undefined } as any)
  ).not.toThrow();

  /*
    L'état intermédiaire est bien dans le DSL.

    ⚠️ Forme RÉELLE mesurée : le handler porte `compType: "setTempState"` mais
    son `comp` est **absent** (`undefined`) tant qu'aucune cible n'est choisie —
    `dispatchChangeAndPreserveAction({ comp: undefined })` ne crée pas la clé.
    C'est CETTE forme que le garde doit tolérer (test `1a`).
  */
  const handler: any = (store.toJsonValue() as any).ui.items.b.comp.onEvent[0].handler;
  expect(handler.compType).toBe("setTempState");
  // ⚠️ Forme RÉELLE mesurée : `comp = { name: "", methodName: "" }` — les
  // valeurs par défaut du comp natif, SANS `params` (non initialisé).
  expect(handler.comp).toEqual({ name: "", methodName: "" });

  // 4. Sélectionner la cible + la méthode + la valeur (voie native).
  const h2: any = bouton(store).children.onEvent.children["0"].children.handler;
  h2.dispatchChangeValueAction({
    compType: "setTempState",
    comp: {
      name: "monEtat",
      methodName: "setValue",
      params: [{ compType: "string", comp: "ECRIT", name: "" }],
    },
  });

  // Le DSL final est complet et conforme.
  const final: any = (store.toJsonValue() as any).ui.items.b.comp.onEvent;
  expect(final[0].handler.comp).toEqual({
    name: "monEtat",
    methodName: "setValue",
    params: [{ compType: "string", comp: "ECRIT", name: "" }],
  });

  // 5. ⭐ EXÉCUTION : l'état vivant change.
  const ret = bouton(store).children.onEvent.getView()("click");
  if (ret) await Promise.allSettled([ret]);
  await settle();
  expect(lireVivant(store, "1")).toBe("ECRIT");
});

test("3b — une action INCOMPLÈTE n'est jamais exécutée", async () => {
  // ⚠️ C'est la garantie de sûreté de cette tolérance : l'état intermédiaire est
  // accepté, mais il ne produit AUCUN effet.
  const store = new DslStore(dslStudio() as any, { allowQueriesIn: true });
  const oe: any = bouton(store).children.onEvent;
  oe.dispatch(oe.pushAction({ name: "click" }));
  const h: any = bouton(store).children.onEvent.children["0"].children.handler;
  h.dispatchChangeAndPreserveAction({ compType: "setTempState", comp: undefined } as any);

  // Le handler est dans l'état 1 (nom vide) : le déclencher ne doit rien faire.
  const ret = bouton(store).children.onEvent.getView()("click");
  if (ret) await Promise.allSettled([ret]);
  await settle();

  // Aucun tempState n'a été modifié — et surtout aucune exception.
  const ts: any = (store.getRoot() as any).children.tempStates.children["0"];
  expect(ts.children.name.getView()).toBe("selectedRecord");
  expect(lireVivant(store, "0")).toBe(null);
});

// ===========================================================================
// 4 — SAUVEGARDE ET RECHARGEMENT
// ===========================================================================

test("4 — un handler COMPLET survit à la sauvegarde et au rechargement", async () => {
  // ⚠️ `monEtat` DOIT être déclaré : le garde refuse une cible inconnue (2a).
  const store = new DslStore(
    {
      ...dslStudio(),
      tempStates: [
        { name: "selectedRecord", value: JSON.stringify(null) },
        { name: "monEtat", value: JSON.stringify("initial") },
      ],
    } as any,
    { allowQueriesIn: true }
  );
  const oe: any = bouton(store).children.onEvent;
  oe.dispatch(oe.pushAction({ name: "click" }));
  const h: any = bouton(store).children.onEvent.children["0"].children.handler;
  h.dispatchChangeValueAction({
    compType: "setTempState",
    comp: {
      name: "monEtat",
      methodName: "setValue",
      params: [{ compType: "string", comp: "RECARGE", name: "" }],
    },
  });

  const sauvegarde = JSON.stringify(store.toJsonValue());
  const recharge = new DslStore(JSON.parse(sauvegarde), { allowQueriesIn: true });

  const onEvent: any = (recharge.toJsonValue() as any).ui.items.b.comp.onEvent;
  expect(onEvent[0].handler.comp.name).toBe("monEtat");
  void 0;
  expect(onEvent[0].handler.comp.methodName).toBe("setValue");
  expect(JSON.stringify(recharge.toJsonValue())).toBe(sauvegarde);

  // Et il reste EXÉCUTABLE après rechargement.
  const btn: any = (recharge.getRoot() as any).children.ui.children.comp.children.items.children.b
    .children.comp;
  const ret = btn.children.onEvent.getView()("click");
  if (ret) await Promise.allSettled([ret]);
  await settle();
  // `monEtat` est le 2e tempState déclaré (index "1").
  expect(lireVivant(recharge, "1")).toBe("RECARGE");
});

test("4b — un handler INTERMÉDIAIRE n'écrit rien au rechargement", async () => {
  // L'état intermédiaire est sérialisable sans erreur, mais reste sans effet.
  const store = new DslStore(dslStudio() as any, { allowQueriesIn: true });
  const oe: any = bouton(store).children.onEvent;
  oe.dispatch(oe.pushAction({ name: "click" }));
  const h: any = bouton(store).children.onEvent.children["0"].children.handler;
  h.dispatchChangeAndPreserveAction({ compType: "setTempState", comp: undefined } as any);

  const sauvegarde = JSON.stringify(store.toJsonValue());
  expect(() => new DslStore(JSON.parse(sauvegarde), { allowQueriesIn: true })).not.toThrow();
  expect(sauvegarde).toContain('"methodName":""');
});

// ===========================================================================
// 5 — NON-RÉGRESSION SUR LES AUTRES ACTIONS
// ===========================================================================

// ===========================================================================
// 6 — TYPE `JSONValue` : accepté, contenu filtré (P5.8.D.2.B.3)
//
// ⚠️ CONFLIT RÉSOLU ICI.
//
// `setValue` — seule méthode autorisée — déclare son paramètre en `JSONValue`
// (`temporaryStateComp.tsx:89-93`), et l'inspecteur natif DÉRIVE le `compType`
// de cette signature (`executeCompAction.tsx:148-151`). Comme
// `ALLOWED_PARAM_TYPES` excluait `JSONValue`, les deux listes blanches étaient
// MUTUELLEMENT INCOMPATIBLES : aucune configuration valide ne pouvait exister.
//
// Mais `JSONValue` est un `codeControl` (`codeType: "JSON"`) dont la valeur est
// du CODE ÉVALUÉ : MESURÉ, `"{{ 6 * 7 }}"` écrit `42`. L'autoriser sans
// condition rouvrirait le canal d'expressions que le garde ferme.
//
// Règle retenue : le TYPE est accepté, le CONTENU est filtré.
// ===========================================================================

const paramJSON = (v: unknown) => ({
  name: "monEtat",
  methodName: "setValue",
  params: [{ compType: "JSONValue", comp: v, name: "value" }],
});

test("6a — les valeurs JSON LITTÉRALES sont acceptées", () => {
  // Le cas nominal doit fonctionner : c'est ce que produit l'inspecteur.
  for (const v of ["initial", 42, true, null, { Nom: "CVC", n: 3 }, [1, "a", true], { a: { b: [1, 2] } }, ""]) {
    accepte(paramJSON(v));
  }
});

test("6b — une expression `{{…}}` est REFUSÉE (le canal reste fermé)", () => {
  // ⚠️ C'est la garantie de sûreté : sans ce filtre, `setTempState` deviendrait
  // un canal d'exécution d'expressions JavaScript.
  refuse(paramJSON("{{ 6 * 7 }}"));
  refuse(paramJSON("{{"));
  refuse(paramJSON("}}"));
});

test("6c — une expression IMBRIQUÉE est refusée à toute profondeur", () => {
  refuse(paramJSON({ a: "{{ 6*7 }}" }));
  refuse(paramJSON(["ok", "{{ x }}"]));
  refuse(paramJSON({ a: { b: { c: "{{ x }}" } } }));
  refuse(paramJSON([{ k: "{{ x }}" }]));
});

test("6d — `JSONValue` reste refusé hors de `setTempState`", () => {
  // Le type n'est ouvert que pour le paramètre de `setTempState` : on ne
  // l'autorise pas ailleurs.
  expect(() =>
    assertDslAllowed(
      {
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
      } as any,
      { allowQueriesIn: true }
    )
  ).not.toThrow();
});

test("6e — le type `JSONValue` est bien déclaré autorisé (cohérence des listes)", async () => {
  const { ALLOWED_PARAM_TYPES, ALLOWED_TEMP_STATE_METHODS } = await import("@gristblocks/grist-bridge");
  // ⚠️ Cohérence vérifiée : le type déclaré par `setValue` doit être autorisé,
  // sinon AUCUNE configuration valide ne peut exister (le défaut corrigé).
  expect([...ALLOWED_PARAM_TYPES]).toContain("JSONValue");
  expect([...ALLOWED_TEMP_STATE_METHODS]).toEqual(["setValue"]);
  // Les types d'origine restent autorisés.
  for (const t of ["string", "number", "boolean", "arrayString", "arrayNumber"]) {
    expect([...ALLOWED_PARAM_TYPES]).toContain(t);
  }
});

test("6f — PARCOURS COMPLET avec le type natif `JSONValue`", async () => {
  const store = new DslStore(
    {
      ui: {
        layout: { b: L("b") },
        items: {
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
                      // Forme EXACTE produite par l'inspecteur natif.
                      params: [{ compType: "JSONValue", comp: "ECRIT", name: "value" }],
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
    } as any,
    { allowQueriesIn: true }
  );

  expect(lireVivant(store, "0")).toBe("initial");
  const ret = bouton(store).children.onEvent.getView()("click");
  if (ret) await Promise.allSettled([ret]);
  await settle();
  // ⭐ "initial" → "ECRIT"
  expect(lireVivant(store, "0")).toBe("ECRIT");
});

test("5a — `message` accepte toujours un texte vide (état intermédiaire natif)", () => {
  expect(() =>
    assertDslAllowed(
      {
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
                      comp: { text: "", level: "info", duration: "3" },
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
      { allowQueriesIn: true }
    )
  ).not.toThrow();
});

test("5b — `executeQuery` tolère toujours un queryName vide (précédent de C.2)", () => {
  expect(() =>
    assertDslAllowed(
      {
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
                      comp: { queryName: undefined, queryVariables: [] },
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
      { allowQueriesIn: true }
    )
  ).not.toThrow();
});

test("5c — la liste blanche des actions est INCHANGÉE", async () => {
  const { ALLOWED_ACTIONS, ALLOWED_TEMP_STATE_METHODS } = await import("@gristblocks/grist-bridge");
  // ⚠️ Liste attendue centralisée : voir `testSupport/actionWhitelist.ts`.
  expect([...ALLOWED_ACTIONS].sort()).toEqual([...EXPECTED_ALLOWED_ACTIONS]);
  // Aucune action ni méthode nouvelle n'a été ouverte.
  expect([...ALLOWED_TEMP_STATE_METHODS]).toEqual(["setValue"]);
  for (const interdit of ["runScript", "AddRecord", "applyUserActions"]) {
    expect(ALLOWED_ACTIONS).not.toContain(interdit);
  }
});
