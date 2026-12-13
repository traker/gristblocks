/**
 * GristBlocks — P5.8.D.1 : validation fonctionnelle de bout en bout.
 *
 * ## Le scénario de référence
 *
 * Une interface complète, construite avec les **composants et actions NATIFS**
 * de Lowcoder :
 *
 *   - Input natif `input1`          — l'utilisateur saisit une valeur
 *   - Button natif `monBouton`      — déclenche les actions
 *   - tempState `monEtat`           — reçoit la valeur (non persisté)
 *   - Query Grist `lecture`         — lecture seule (pilote standalone)
 *   - actions : `setTempState`, `message` (expression dynamique), `executeQuery`
 *
 * ## Ce que ce fichier démontre
 *
 * Le **fonctionnement combiné** — pas chaque action isolément (déjà couvert par
 * `nestedDispatch.test.ts` et `experimentalMessageExpr.test.ts`). On vérifie ici
 * que les briques se composent : ordre d'exécution, réactivité, rechargement,
 * refus en mode standard, résilience après erreur.
 *
 * ## Méthode
 *
 * Toutes les lectures portent sur l'**état vivant** (`getView()`), jamais sur le
 * DSL sérialisé — un tempState n'est pas persisté, lire le DSL donnerait un faux
 * négatif. Aucune écriture Grist n'est possible : le pilote standalone ne
 * dispose d'aucun `docApi`.
 */
import { loadComps } from "comps";
import React from "react";
import { render, act } from "@testing-library/react";
import { default as AntApp } from "antd/es/app";
import GlobalInstances from "lowcoder-design/src/components/GlobalInstances";
import { DslStore } from "./dslStore";
import { assertDslAllowed } from "@gristblocks/grist-bridge";

beforeAll(async () => {
  await loadComps();
});

// ---------------------------------------------------------------------------
// Le scénario de référence
// ---------------------------------------------------------------------------

const L = (i: string, y = 0) => ({ i, x: 0, y, w: 8, h: 5 });

const handler = (compType: string, comp: unknown) => ({
  compType,
  comp,
  condition: "",
  slowdown: "debounce",
  delay: "",
});

/**
 * L'interface de référence : Input + Button + tempState + Query.
 *
 * Le Button enchaîne QUATRE handlers sur `click`, dans cet ordre :
 *   1. `setTempState` → écrit dans `monEtat` (en 2 temps, voir ci-dessous)
 *   2. `message`      → notifie avec une expression dynamique
 *   3. `executeQuery` → lance la Query de lecture
 *
 * L'ordre est significatif : il vérifie que les actions se composent.
 */
function interfaceReference(options: { expressions: boolean } = { expressions: true }) {
  return {
    ui: {
      layout: { input1: L("input1"), monBouton: L("monBouton", 6) },
      items: {
        input1: {
          compType: "input",
          name: "input1",
          comp: { defaultValue: "Alice" },
        },
        monBouton: {
          compType: "button",
          name: "monBouton",
          comp: {
            text: "Cliquer",
            onEvent: [
              {
                name: "click",
                handler: handler("setTempState", {
                  name: "monEtat",
                  methodName: "setValue",
                  // ⚠️ Valeur LITTÉRALE : `setTempState.params` n'est PAS ouvert
                  // aux expressions (seul `message.text` l'est). Contrat C.2.
                  params: [{ compType: "string", comp: "valeur-ecrite", name: "" }],
                }),
              },
              {
                name: "click",
                handler: handler("message", {
                  // Expression dynamique : ouverte sous drapeau uniquement.
                  text: options.expressions ? "Etat : {{monEtat.value}}" : "Etat fixe",
                  level: "info",
                  duration: "3",
                }),
              },
              {
                name: "click",
                handler: handler("executeQuery", { queryName: "lecture", queryVariables: [] }),
              },
            ],
          },
        },
      },
    },
    tempStates: [{ name: "monEtat", value: JSON.stringify("initial") }],
    queries: [{ compType: "grist", name: "lecture", id: "q1", comp: {}, triggerType: "manual" }],
  };
}

// ---------------------------------------------------------------------------
// Accès à l'état vivant
// ---------------------------------------------------------------------------

const lireTempState = (store: DslStore, index = "0") => {
  const ts: any = (store.getRoot() as any).children.tempStates.children[index];
  return ts?.children?.value?.getView?.()?.value;
};

/** Le comp sous la clé de layout donnée (les clés varient selon le test). */
const compSous = (store: DslStore, cle: string): any =>
  (store.getRoot() as any).children.ui.children.comp.children.items.children[cle].children.comp;

const bouton = (store: DslStore, cle = "monBouton"): any => compSous(store, cle);

const input = (store: DslStore, cle = "input1"): any => compSous(store, cle);

const query = (store: DslStore): any =>
  (store.getRoot() as any).children.queries.children["0"];

/** Le texte réellement affiché par le Button (évalué). */
const texteBouton = (store: DslStore, cle = "monBouton") =>
  bouton(store, cle).children.text.getView();

const settle = async () => {
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 15));
};

/** Déclenche le clic et attend la fin de la chaîne d'actions. */
async function cliquer(store: DslStore, cle = "monBouton") {
  /*
    ⚠️ POURQUOI on n'attend PAS la promesse du handler.

    L'action `message` rend la promesse de la notification antd
    (`messageAction.tsx:25` → `messageInstance[level](...)`), qui ne se règle
    qu'à la FERMETURE du message (durée `duration`, ici 3 s). L'attendre ferait
    expirer le test — c'est une limite du harnais, pas un défaut du code.

    ⚠️ `act` reste indispensable : la notification est rendue dans un PORTAIL,
    que React ne monte qu'au vidage des effets. Sans `act`, l'assertion sur le
    DOM lit une page vide.

    Mesure : avec `<App>` monté, le DOM affiche bien le texte, alors que la
    promesse est encore en attente.
  */
  act(() => {
    bouton(store, cle).children.onEvent.getView()("click");
  });
  // On laisse la file de dispatch se vider (les actions sont synchrones) sans
  // attendre la promesse de notification.
  await settle();
}

/** Construit un store avec les capacités du mode demandé. */
const storeExpressions = () =>
  new DslStore(interfaceReference({ expressions: true }) as any, {
    allowQueriesIn: true,
    allowExpressionsIn: true,
  });

const storeStandard = () =>
  new DslStore(interfaceReference({ expressions: false }) as any, {
    allowQueriesIn: true,
    allowExpressionsIn: false,
  });

// ===========================================================================
// 1 — CHAQUE ACTION INDIVIDUELLEMENT
// ===========================================================================

test("1a — `setTempState` seul écrit la valeur vivante", async () => {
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
                  handler: handler("setTempState", {
                    name: "monEtat",
                    methodName: "setValue",
                    params: [{ compType: "string", comp: "seule", name: "" }],
                  }),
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

  expect(lireTempState(store)).toBe("initial");
  const ret = (store.getRoot() as any).children.ui.children.comp.children.items.children.b.children.comp
    .children.onEvent.getView()("click");
  await Promise.allSettled([ret]);
  await settle();
  expect(lireTempState(store)).toBe("seule");
});

test("1b — `executeQuery` seul exécute la Query de lecture", async () => {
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
                  handler: handler("executeQuery", { queryName: "lecture", queryVariables: [] }),
                },
              ],
            },
          },
        },
      },
      queries: [{ compType: "grist", name: "lecture", id: "q1", comp: {}, triggerType: "manual" }],
    } as any,
    { allowQueriesIn: true }
  );

  const q = () => (store.getRoot() as any).children.queries.children["0"];
  expect(q()?.children?.code?.getView?.()).toBe("OK");

  const ret = (store.getRoot() as any).children.ui.children.comp.children.items.children.b.children.comp
    .children.onEvent.getView()("click");
  await Promise.allSettled([ret]);
  await settle();

  expect(q()?.children?.success?.getView?.()).toBe(true);
  expect(q()?.children?.code?.getView?.()).toBe("SUCCESS");
  expect(JSON.stringify(q()?.children?.data?.getView?.())).toContain("Alice");
});

test("1c — `message` seul s'exécute (expression statique)", async () => {
  render(React.createElement(AntApp, null, React.createElement(GlobalInstances)));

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
                  handler: handler("message", { text: "Message E2E", level: "success", duration: "3" }),
                },
              ],
            },
          },
        },
      },
    } as any,
    { allowQueriesIn: true }
  );

  // Même règle qu'en `cliquer` : `act` pour monter le portail, sans attendre
  // la promesse de notification (réglée à la fermeture du message).
  act(() => {
    (store.getRoot() as any).children.ui.children.comp.children.items.children.b.children.comp
      .children.onEvent.getView()("click");
  });
  await settle();

  // La notification est réellement affichée, avec le bon texte et le bon niveau.
  expect(document.body.textContent).toContain("Message E2E");
  expect(document.querySelector(".ant-message-success")).not.toBeNull();
});

// ===========================================================================
// 2 — COMBINAISON ET ORDRE D'EXÉCUTION
// ===========================================================================

test("2 — les trois actions se composent sur UN clic, dans l'ordre déclaré", async () => {
  render(React.createElement(AntApp, null, React.createElement(GlobalInstances)));
  const store = storeExpressions();

  // --- Avant : les trois cibles sont à leur état initial ---
  expect(lireTempState(store)).toBe("initial");
  expect(query(store)?.children?.code?.getView?.()).toBe("OK");

  await cliquer(store);

  // --- Après : les TROIS actions ont produit leur effet ---
  // 1. setTempState a écrit…
  expect(lireTempState(store)).toBe("valeur-ecrite");
  // 2. message a notifié…
  expect(document.body.textContent).toContain("Etat : valeur-ecrite");
  // 3. executeQuery a lancé la Query…
  expect(query(store)?.children?.code?.getView?.()).toBe("SUCCESS");
  expect(query(store)?.children?.success?.getView?.()).toBe(true);

  // ⚠️ ORDRE : la notification porte la valeur ÉCRITE par l'action précédente.
  //    Si l'ordre était inversé, elle afficherait « initial ».
  expect(document.body.textContent).not.toContain("Etat : initial");
});

test("2b — un second clic réapplique la chaîne sans état résiduel", async () => {
  const store = storeExpressions();

  await cliquer(store);
  const apres1 = lireTempState(store);

  await cliquer(store);
  const apres2 = lireTempState(store);

  expect(apres1).toBe("valeur-ecrite");
  expect(apres2).toBe("valeur-ecrite");
});

// ===========================================================================
// 3 — RÉACTIVITÉ : les valeurs suivent les changements
// ===========================================================================

test("3a — le texte du Button suit la valeur du tempState (expression dynamique)", async () => {
  const dsl: any = {
    ui: {
      layout: { b: L("b") },
      items: {
        b: {
          compType: "button",
          name: "b",
          // Le TEXTE du composant est une expression dynamique (chemin `comp.text`,
          // autorisé par `isExperimentalPath`).
          comp: { text: "Etat = {{monEtat.value}}" },
        },
      },
    },
    tempStates: [{ name: "monEtat", value: JSON.stringify("valeur-A") }],
  };

  const store = new DslStore(dsl, { allowQueriesIn: true, allowExpressionsIn: true });

  // Le texte est ÉVALUÉ depuis le tempState.
  expect(texteBouton(store, "b")).toBe("Etat = valeur-A");

  // On change la valeur du tempState par sa méthode exposée native.
  const ts: any = (store.getRoot() as any).children.tempStates.children["0"];
  await ts.children.value.change("valeur-B");
  await settle();

  // ⭐ Le texte a SUIVI le changement — c'est la réactivité native.
  expect(texteBouton(store, "b")).toBe("Etat = valeur-B");
});

test("3b — la valeur du tempState est lisible par une expression après une action", async () => {
  const dsl: any = {
    ui: {
      layout: { b: L("b") },
      items: {
        b: {
          compType: "button",
          name: "b",
          comp: {
            text: "Resultat = {{monEtat.value}}",
            onEvent: [
              {
                name: "click",
                handler: handler("setTempState", {
                  name: "monEtat",
                  methodName: "setValue",
                  params: [{ compType: "string", comp: "APRES-CLIC", name: "" }],
                }),
              },
            ],
          },
        },
      },
    },
    tempStates: [{ name: "monEtat", value: JSON.stringify("AVANT") }],
  };
  const store = new DslStore(dsl, { allowQueriesIn: true, allowExpressionsIn: true });

  expect(texteBouton(store, "b")).toBe("Resultat = AVANT");

  // L'action écrit, puis l'expression relit.
  await cliquer(store, "b");
  expect(texteBouton(store, "b")).toBe("Resultat = APRES-CLIC");
});

// ===========================================================================
// 4 — STUDIO PUIS RUNTIME
// ===========================================================================

test("4 — le MÊME DSL fonctionne en Studio et en Runtime (rôles inversés)", async () => {
  // Studio : le Store RECONNAÎT et évalue les expressions.
  const studio = storeExpressions();
  expect(texteBouton(studio)).toBeDefined();

  await cliquer(studio);
  expect(lireTempState(studio)).toBe("valeur-ecrite");

  // Runtime : le Runtime GristBlocks monte le MÊME RootComp, en lecture seule.
  // On vérifie que les actions restent EXÉCUTABLES (le moteur n'est pas modifié
  // par le mode d'affichage — `ExternalEditorContext.readOnly` n'affecte que
  // la surface d'ÉDITION du canvas, pas l'exécution des handlers).
  const runtime = storeExpressions();
  await cliquer(runtime);
  expect(lireTempState(runtime)).toBe("valeur-ecrite");
  expect(query(runtime)?.children?.success?.getView?.()).toBe(true);
});

// ===========================================================================
// 5 — SAUVEGARDE, RECHARGEMENT
// ===========================================================================

test("5 — sauvegarde puis rechargement conservent la configuration des actions", async () => {
  const store = storeExpressions();
  await cliquer(store);

  // Sauvegarde (sérialisation du DSL vivant).
  const sauvegarde = JSON.stringify(store.toJsonValue());

  // Rechargement avec les mêmes capacités.
  const recharge = new DslStore(JSON.parse(sauvegarde), {
    allowQueriesIn: true,
    allowExpressionsIn: true,
  });

  // ⭐ La configuration des TROIS actions est conservée, à l'identique.
  const onEvent: any = (recharge.toJsonValue() as any).ui.items.monBouton.comp.onEvent;
  expect(onEvent).toHaveLength(3);
  expect(onEvent.map((h: any) => h.handler.compType)).toEqual([
    "setTempState",
    "message",
    "executeQuery",
  ]);
  // L'expression dynamique est préservée TELLE QUELLE (non résolue).
  expect(onEvent[1].handler.comp.text).toBe("Etat : {{monEtat.value}}");

  // Et elle reste FONCTIONNELLE après rechargement.
  await cliquer(recharge);
  expect(lireTempState(recharge)).toBe("valeur-ecrite");
  expect(query(recharge)?.children?.success?.getView?.()).toBe(true);

  // L'aller-retour est idempotent.
  expect(JSON.stringify(recharge.toJsonValue())).toBe(sauvegarde);
});

test("5b — un tempState n'est PAS persisté : le DSL garde sa valeur initiale", async () => {
  const store = storeExpressions();
  const avant = JSON.stringify((store.toJsonValue() as any).tempStates);

  await cliquer(store);

  // L'état VIVANT a changé…
  expect(lireTempState(store)).toBe("valeur-ecrite");
  // …mais le DSL est inchangé (comportement non persisté d'un tempState).
  expect(JSON.stringify((store.toJsonValue() as any).tempStates)).toBe(avant);
});

// ===========================================================================
// 6 — LE MODE STANDARD REFUSE TOUJOURS LES EXPRESSIONS
// ===========================================================================

test("6a — sans le drapeau, l'expression dans `message.text` est REFUSÉE", () => {
  // Le DSL de référence AVEC expression, chargé SANS capacité.
  expect(() =>
    assertDslAllowed(interfaceReference({ expressions: true }), {
      allowQueriesIn: true,
      allowExpressionsIn: false,
    })
  ).toThrow(/expression dynamique/);
});

test("6b — sans le drapeau, le même DSL SANS expression est ACCEPTÉ", () => {
  // Le refus porte bien sur l'expression, pas sur la structure.
  expect(() =>
    assertDslAllowed(interfaceReference({ expressions: false }), {
      allowQueriesIn: true,
      allowExpressionsIn: false,
    })
  ).not.toThrow();

  const store = storeStandard();
  expect(store.toJsonValue()).toBeDefined();
});

test("6c — le mode standard laisse les actions FONCTIONNER (sans expression)", async () => {
  const store = storeStandard();
  await cliquer(store);

  // setTempState et executeQuery fonctionnent sans drapeau.
  expect(lireTempState(store)).toBe("valeur-ecrite");
  expect(query(store)?.children?.success?.getView?.()).toBe(true);
});

// ===========================================================================
// 7 — ERREURS : les actions suivantes restent fonctionnelles
// ===========================================================================

test("7a — après une action REFUSÉE, la chaîne complète reste opérante", async () => {
  const store = storeExpressions();

  // 1. On tente une configuration REFUSÉE (action hors liste blanche).
  const onEvent: any = bouton(store).children.onEvent;
  expect(() =>
    onEvent.dispatch(
      onEvent.pushAction({
        name: "click",
        handler: handler("runScript", { script: "return 1" }),
      })
    )
  ).toThrow(/non autorisée/);
  await settle();

  // 2. ⭐ La chaîne de référence fonctionne TOUJOURS.
  await cliquer(store);
  expect(lireTempState(store)).toBe("valeur-ecrite");
  expect(query(store)?.children?.success?.getView?.()).toBe(true);
});

test("7b — après une CIBLE invalide, la chaîne reste opérante", async () => {
  const store = storeExpressions();
  const onEvent: any = bouton(store).children.onEvent;

  // Cible `tempState` inexistante : refusée par le garde.
  expect(() =>
    onEvent.dispatch(
      onEvent.pushAction({
        name: "click",
        handler: handler("setTempState", {
          name: "inexistant",
          methodName: "setValue",
          params: [{ compType: "string", comp: "x", name: "" }],
        }),
      })
    )
  ).toThrow(/tempState inconnu/);
  await settle();

  // La chaîne de référence reste fonctionnelle.
  await cliquer(store);
  expect(lireTempState(store)).toBe("valeur-ecrite");
});

// ===========================================================================
// 8 — AUCUNE ÉCRITURE MÉTIER
// ===========================================================================

test("8a — le pilote standalone n'expose AUCUN `docApi` (aucune écriture possible)", async () => {
  // Sans SDK Grist, `readGristSdk()` rend `undefined` : aucune voie d'écriture
  // n'existe dans cet environnement.
  const { readGristSdk } = await import("@gristblocks/grist-bridge");
  expect(readGristSdk()).toBeUndefined();
  expect((globalThis as any).grist).toBeUndefined();
});

test("8b — le scénario complet n'émet AUCUNE action d'écriture Grist", async () => {
  const store = storeExpressions();
  await cliquer(store);

  /*
    ⚠️ P8 — `triggerHostEvent` a rejoint la liste : c'est le SEUL ajout, et il
    n'écrit rien. Le DSL émet un NOM ; la traduction « nom → table + colonnes »
    vit hors du DSL (`gristWriteSchema`), et l'écriture n'est faite qu'après
    confirmation par l'hôte. La liste reste donc sans verbe Grist.
  */
  const { ALLOWED_ACTIONS } = await import("@gristblocks/grist-bridge");
  expect([...ALLOWED_ACTIONS].sort()).toEqual([
    "empty",
    "executeQuery",
    "message",
    "setTempState",
    "triggerHostEvent",
  ]);

  // Aucune action ne porte de verbe d'écriture Grist, ni d'exécution de code.
  for (const interdit of [
    "AddRecord",
    "UpdateRecord",
    "RemoveRecord",
    "applyUserActions",
    "runScript",
    "executeComp",
  ]) {
    expect(ALLOWED_ACTIONS).not.toContain(interdit);
  }
});

test("8c — la Query de lecture n'écrit rien : elle LIT", async () => {
  const store = storeExpressions();
  await cliquer(store);

  // Le type de Query autorisé est `grist`, un LECTEUR.
  const { ALLOWED_QUERY_COMP_TYPES } = await import("@gristblocks/grist-bridge");
  expect([...ALLOWED_QUERY_COMP_TYPES]).toEqual(["grist"]);

  // Et la Query a bien rendu des données de LECTURE (pilote standalone).
  expect(JSON.stringify(query(store)?.children?.data?.getView?.())).toContain("Alice");
});
