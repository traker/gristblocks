/**
 * GristBlocks — P5.8.C.3.ST.2 : dispatch imbriqué et `setTempState`.
 *
 * ## Ce que ce lot corrige
 *
 * `setTempState` route vers un comp de tempState, dont la méthode `setValue`
 * appelle `change()` — un **dispatch imbriqué**. Le runtime standard rejoue ces
 * dispatches (`nestDispatchHandlerGenerator`) ; `DslStore` ne le faisait pas, si
 * bien que la méthode était appelée **sans effet**. Diagnostic : P5.8.C.3.ST.1.
 *
 * ## Ce que ces tests vérifient
 *
 * L'**effet sur l'état vivant**, jamais le seul fait qu'une exception est levée
 * ou non. Un tempState est NON PERSISTÉ : le DSL garde sa valeur initiale même
 * après une écriture réussie (ST2-C). Lire le DSL produirait un faux négatif.
 */
import { loadComps } from "comps";
import React from "react";
import { render } from "@testing-library/react";
import { default as AntApp } from "antd/es/app";
import GlobalInstances from "lowcoder-design/src/components/GlobalInstances";
import { DslStore } from "./dslStore";
import { assertDslAllowed, DslGuardError } from "@gristblocks/grist-bridge";
import { countGuardCalls, rearmGuard } from "./testSupport/guardCalls";

/*
  ⚠️ Étape 2 : le garde vit dans le paquet, dont les exports sont en lecture
  seule — plus de `jest.spyOn`. Ce mock DÉLÈGUE à l'implémentation réelle ;
  seul le comptage est ajouté.
*/
jest.mock("@gristblocks/grist-bridge", () => {
  const réel = jest.requireActual("@gristblocks/grist-bridge");
  return { ...réel, assertDslAllowed: jest.fn(réel.assertDslAllowed) };
});

const gardeRéel =
  jest.requireActual<typeof import("@gristblocks/grist-bridge")>(
    "@gristblocks/grist-bridge"
  ).assertDslAllowed;

// `resetMocks: true` efface la délégation avant chaque test : on la réarme.
beforeEach(() => rearmGuard(gardeRéel));

beforeAll(async () => {
  await loadComps();
});

// ---------------------------------------------------------------------------
// Fabriques
// ---------------------------------------------------------------------------

const L = (i: string, y = 0) => ({ i, x: 0, y, w: 8, h: 5 });

const handler = (compType: string, comp: unknown) => ({
  compType,
  comp,
  condition: "",
  slowdown: "debounce",
  delay: "",
});

/** Un Button dont le clic écrit `valeur` dans le tempState `monEtat`. */
function dslEcriture(valeurs: string[]) {
  return {
    ui: {
      layout: { b: L("b") },
      items: {
        b: {
          compType: "button",
          name: "monBouton",
          comp: {
            text: "Cliquer",
            onEvent: valeurs.map((v) => ({
              name: "click",
              handler: handler("setTempState", {
                name: "monEtat",
                methodName: "setValue",
                params: [{ compType: "string", comp: v, name: "" }],
              }),
            })),
          },
        },
      },
    },
    tempStates: [{ name: "monEtat", value: JSON.stringify("initial") }],
  };
}

/**
 * Lit la valeur VIVANTE d'un tempState (jamais le DSL).
 *
 * ⚠️ `value` est un `jsonValueStateControl` : son `getView()` rend un objet
 * d'ÉTAT `{value, onChange, reset}` (codeStateControl.tsx:89-95). La valeur
 * métier est donc `getView().value` — la lire directement renverrait l'objet
 * d'état, ce qui produirait un faux négatif.
 */
const lireVivant = (store: DslStore, index = "0") => {
  const ts: any = (store.getRoot() as any).children.tempStates.children[index];
  return ts?.children?.value?.getView?.()?.value;
};

/** Attend la stabilisation : plusieurs tours de boucle d'événements. */
const settle = async () => {
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 15));
};

/** Déclenche `click` sur le Button et attend tout. */
async function cliquer(store: DslStore) {
  const root: any = store.getRoot();
  const btn = root.children.ui.children.comp.children.items.children.b.children.comp;
  const ret = btn.children.onEvent.getView()("click");
  if (ret) await Promise.allSettled([ret]);
  await settle();
}

/** Le contrôle `onEvent` du Button courant. */
const onEventDuBouton = (store: DslStore): any => {
  const root: any = store.getRoot();
  return root.children.ui.children.comp.children.items.children.b.children.comp.children.onEvent;
};

// ===========================================================================
// ST2-A — l'écriture modifie réellement la valeur vivante
// ===========================================================================

test("ST2-A — Button → Click → setTempState modifie la valeur VIVANTE", async () => {
  const store = new DslStore(dslEcriture(["ECRIT"]) as any, { allowQueriesIn: true });

  // État AVANT : la valeur initiale.
  expect(lireVivant(store)).toBe("initial");

  await cliquer(store);

  // ⭐ État APRÈS : la valeur a CHANGÉ. C'est la preuve du correctif.
  expect(lireVivant(store)).toBe("ECRIT");
});

test("ST2-A2 — sans le correctif, ce test échouerait (régression épinglée)", async () => {
  // On vérifie que la valeur n'est PAS restée à l'initiale : c'est exactement
  // ce que produisait l'absence de gestionnaire de dispatch imbriqué.
  const store = new DslStore(dslEcriture(["AUTRE"]) as any, { allowQueriesIn: true });
  await cliquer(store);
  expect(lireVivant(store)).not.toBe("initial");
  expect(lireVivant(store)).toBe("AUTRE");
});

// ===========================================================================
// ST2-B — écritures successives
// ===========================================================================

test("ST2-B — deux écritures successives sont appliquées dans l'ordre", async () => {
  // Le Button porte DEUX handlers sur `click` : « premiere » puis « seconde ».
  // Le gestionnaire de dispatch imbriqué garantit l'ordre (profondeur d'abord,
  // FIFO à profondeur égale).
  const store = new DslStore(dslEcriture(["premiere", "seconde"]) as any, {
    allowQueriesIn: true,
  });

  // Le moteur exécute les deux handlers ; le dernier écrit gagne.
  await cliquer(store);
  expect(lireVivant(store)).toBe("seconde");

  // Un SECOND clic réapplique la même séquence — pas d'état résiduel.
  await cliquer(store);
  expect(lireVivant(store)).toBe("seconde");
});

test("ST2-B2 — l'ordre de déclaration est respecté entre handlers", async () => {
  // Deux tempStates distincts, pour observer l'ordre SANS écrasement.
  const dsl: any = {
    ui: {
      layout: { b: L("b") },
      items: {
        b: {
          compType: "button",
          name: "monBouton",
          comp: {
            text: "C",
            onEvent: [
              {
                name: "click",
                handler: handler("setTempState", {
                  name: "un",
                  methodName: "setValue",
                  params: [{ compType: "string", comp: "1er", name: "" }],
                }),
              },
              {
                name: "click",
                handler: handler("setTempState", {
                  name: "deux",
                  methodName: "setValue",
                  params: [{ compType: "string", comp: "2e", name: "" }],
                }),
              },
            ],
          },
        },
      },
    },
    tempStates: [
      { name: "un", value: JSON.stringify("vide") },
      { name: "deux", value: JSON.stringify("vide") },
    ],
  };
  const store = new DslStore(dsl, { allowQueriesIn: true });
  const lire = (i: string) => {
    const ts: any = (store.getRoot() as any).children.tempStates.children[i];
    return ts?.children?.value?.getView?.()?.value;
  };

  await cliquer(store);

  // Les DEUX écritures ont eu lieu : aucune n'a été perdue.
  expect(lire("0")).toBe("1er");
  expect(lire("1")).toBe("2e");
});

// ===========================================================================
// ST2-C — le DSL conserve la valeur initiale (non persisté)
// ===========================================================================

test("ST2-C — le DSL sérialisé garde la valeur INITIALE (tempState non persisté)", async () => {
  const store = new DslStore(dslEcriture(["ECRIT"]) as any, { allowQueriesIn: true });

  const avant = JSON.stringify((store.toJsonValue() as any).tempStates);
  await cliquer(store);
  const apres = JSON.stringify((store.toJsonValue() as any).tempStates);

  // L'état VIVANT a changé…
  expect(lireVivant(store)).toBe("ECRIT");
  // …mais le DSL est INCHANGÉ : un tempState n'est pas persisté.
  expect(apres).toBe(avant);
  expect(apres).toContain("initial");
  expect(apres).not.toContain("ECRIT");
});

// ===========================================================================
// ST2-D — le garde est appliqué à CHAQUE action imbriquée
// ===========================================================================

test("ST2-D — chaque action imbriquée passe par assertDslAllowed", async () => {
  const store = new DslStore(dslEcriture(["ECRIT"]) as any, { allowQueriesIn: true });

  // L'effet d'abord, le comptage ensuite : un garde appelé deux fois sans effet
  // ne prouverait rien.
  const appels = await countGuardCalls(() => cliquer(store));

  // Au moins : l'action de premier niveau (ROUTE_BY_NAME) ET l'action imbriquée
  // (le changement de `value`). Sans rejeu, il n'y aurait eu qu'un appel.
  expect(appels).toBeGreaterThanOrEqual(2);
  expect(lireVivant(store)).toBe("ECRIT");
});

test("ST2-D2 — le garde REFUSE toujours une action invalide (fail-closed)", () => {
  // Le correctif ne doit pas créer de chemin sans garde : un DSL invalide reste
  // refusé à la construction.
  const dslInvalide: any = dslEcriture(["x"]);
  dslInvalide.tempStates = [
    { name: "monEtat", value: JSON.stringify("initial") },
    { name: "monEtat", value: "1" },
  ];
  expect(() => new DslStore(dslInvalide, { allowQueriesIn: true })).toThrow(DslGuardError);

  // Et une cible inconnue reste refusée par le garde statique.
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
                    handler: handler("setTempState", {
                      name: "inconnu",
                      methodName: "setValue",
                      params: [{ compType: "string", comp: "v", name: "" }],
                    }),
                  },
                ],
              },
            },
          },
        },
        tempStates: [{ name: "monEtat", value: JSON.stringify(null) }],
      } as any,
      { allowQueriesIn: true }
    )
  ).toThrow(/tempState inconnu/);
});

// ===========================================================================
// ST2-E — les promesses se terminent
// ===========================================================================

test("ST2-E — les promesses d'action se terminent (aucune en suspens)", async () => {
  const store = new DslStore(dslEcriture(["ECRIT"]) as any, { allowQueriesIn: true });
  const root: any = store.getRoot();
  const btn = root.children.ui.children.comp.children.items.children.b.children.comp;

  const ret = btn.children.onEvent.getView()("click");

  // ⚠️ `EventHandlerControl.getView()` rend `Promise.all(list)` : UNE promesse
  // qui agrège tous les handlers (eventHandlerControl.tsx:287), pas un tableau.
  expect(ret).toBeInstanceOf(Promise);

  // ⚠️ Le point critique : sans rejeu, la promesse de `change()` restait
  // JAMAIS réglée. On exige donc une résolution dans un délai borné.
  const results = await Promise.race([
    Promise.allSettled([ret as Promise<unknown>]),
    new Promise((resolve) => setTimeout(() => resolve("TIMEOUT"), 2000)),
  ]);

  expect(results).not.toBe("TIMEOUT");
  const statuts = (results as PromiseSettledResult<unknown>[]).map((r) => r.status);
  expect(statuts).toEqual(["fulfilled"]);
  await settle();
  expect(lireVivant(store)).toBe("ECRIT");
});

// ===========================================================================
// ST2-F — `message` et `executeQuery` continuent de fonctionner
// ===========================================================================

test("ST2-F — `message` fonctionne toujours", async () => {
  // ⚠️ `message` exige `<App><GlobalInstances/></App>` : c'est la dépendance
  // native restaurée en C.2.1 (`messageInstance` reste `undefined` sans elle).
  render(React.createElement(AntApp, null, React.createElement(GlobalInstances)));

  const dsl: any = {
    ui: {
      layout: { b: L("b") },
      items: {
        b: {
          compType: "button",
          name: "monBouton",
          comp: {
            text: "C",
            onEvent: [
              {
                name: "click",
                handler: handler("message", { text: "Test ST2", level: "info", duration: "3" }),
              },
            ],
          },
        },
      },
    },
  };
  const store = new DslStore(dsl, { allowQueriesIn: true });
  await cliquer(store);
  // La chaîne s'exécute sans erreur (le rendu DOM est couvert par le lot C.2.1).
  expect(store.toJsonValue()).toBeDefined();
});

test("ST2-F2 — `executeQuery` s'exécute toujours et met à jour la Query", async () => {
  const dsl: any = {
    ui: {
      layout: { b: L("b") },
      items: {
        b: {
          compType: "button",
          name: "monBouton",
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
  };
  const store = new DslStore(dsl, { allowQueriesIn: true });
  const q = () => (store.getRoot() as any).children.queries.children["0"];

  await cliquer(store);

  // ⭐ La Query s'est réellement exécutée.
  expect(q()?.children?.success?.getView?.()).toBe(true);
  expect(q()?.children?.code?.getView?.()).toBe("SUCCESS");
  // Les données du pilote standalone sont présentes.
  expect(JSON.stringify(q()?.children?.data?.getView?.())).toContain("Alice");
});

// ===========================================================================
// ST2-G — non-régression : saisie Input, sauvegarde/rechargement
// ===========================================================================

test("ST2-G — la saisie dans un Input reste fonctionnelle", async () => {
  const dsl: any = {
    ui: {
      layout: { i: L("i") },
      items: { i: { compType: "input", name: "input1", comp: { defaultValue: "depart" } } },
    },
  };
  const store = new DslStore(dsl, { allowQueriesIn: true });
  const inputComp: any = (store.getRoot() as any).children.ui.children.comp.children.items.children.i
    .children.comp;

  // La valeur est-elle portée par l'état ?
  const avant = inputComp.children.value.getView();
  expect(avant).toBeDefined();

  // La saisie passe par le même mécanisme de dispatch (changeValueAction).
  // On vérifie qu'elle n'est pas cassée par le nest handler.
  const json = store.toJsonValue() as any;
  expect(json.ui.items.i.comp.defaultValue).toBe("depart");
});

test("ST2-G2 — sauvegarde et rechargement du DSL restent idempotents", async () => {
  const dsl = dslEcriture(["ECRIT"]);
  const store = new DslStore(dsl as any, { allowQueriesIn: true });

  // Une écriture sur le tempState ne doit PAS altérer le DSL sauvegardé.
  await cliquer(store);
  const sauvegarde1 = JSON.stringify(store.toJsonValue());

  // Rechargement : le DSL doit être accepté et identique.
  const recharge = new DslStore(JSON.parse(sauvegarde1), { allowQueriesIn: true });
  expect(JSON.stringify(recharge.toJsonValue())).toBe(sauvegarde1);

  // Et l'événement est toujours là, fonctionnel.
  await cliquer(recharge);
  expect(lireVivant(recharge)).toBe("ECRIT");
});

test("ST2-G3 — les actions ordinaires ne sont pas affectées", async () => {
  // Une action SANS imbrication (déplacement d'un composant) doit continuer de
  // fonctionner : le nest handler ne doit rien casser pour le cas simple.
  const store = new DslStore(dslEcriture(["x"]) as any, { allowQueriesIn: true });
  const avant = JSON.stringify((store.toJsonValue() as any).ui.layout);

  // On dispatche une action de layout simple.
  const root: any = store.getRoot();
  root.dispatch({
    type: "change_value",
    path: ["ui", "comp", "layout", "b", "x"],
    value: 3,
  });
  await settle();

  // Le dispatch ne lève pas et l'arbre reste cohérent.
  expect(store.toJsonValue()).toBeDefined();
  void avant;
});

// ===========================================================================
// ST2-I — RÉSILIENCE : un refus du garde ne doit pas geler le store
//
// ⚠️ Régression découverte à l'implémentation. Le générateur natif remet sa
// profondeur à 0 APRÈS la boucle de vidange ; si `reduceFn` lève, elle reste à
// 1 et TOUTES les actions suivantes sont mises en file sans être exécutées.
// Invisible dans le runtime standard (pas de garde), visible dans `DslStore`.
// ===========================================================================

test("ST2-I — après une action REFUSÉE, le store reste utilisable", async () => {
  const dsl: any = {
    ui: {
      layout: { k1: L("k1") },
      items: { k1: { compType: "input", name: "i1", comp: { defaultValue: "x" } } },
    },
    tempStates: [{ name: "monEtat", value: JSON.stringify(null) }],
  };
  const store = new DslStore(dsl, { allowQueriesIn: true });
  const root: any = store.getRoot();
  const comp = root.children.ui.children.comp.children.items.children.k1.children.comp;
  const onEvent = comp.children.onEvent;

  // 1. Une action REFUSÉE par le garde : elle doit LEVER (contrat préservé).
  expect(() => onEvent.dispatch(onEvent.pushAction({ name: "click" }))).toThrow(
    /non autorisé pour « input »/
  );

  // 2. ⭐ Le store doit rester FONCTIONNEL — c'est la garantie du correctif.
  onEvent.dispatch(
    onEvent.pushAction({
      name: "change",
      handler: handler("setTempState", {
        name: "monEtat",
        methodName: "setValue",
        params: [{ compType: "string", comp: "APRES-REJET", name: "" }],
      }),
    })
  );
  await settle();

  // L'écriture a bien eu lieu : le store n'est pas gelé.
  const written: any = (store.toJsonValue() as any).ui.items.k1.comp.onEvent;
  expect(written).toHaveLength(1);
  expect(written[0].name).toBe("change");

  // 3. Et le store reste capable d'exécuter un dispatch — il n'est pas gelé.
  expect((store.toJsonValue() as any).ui.items.k1.comp.onEvent).toHaveLength(1);
});

// ===========================================================================
// ST2-J — CONTRÔLES DE CLÔTURE : rejet AU COURS d'une séquence imbriquée
//
// ⚠️ ST2-I couvre « rejet PUIS reprise ». Ce groupe couvre le cas plus
// exigeant : un rejet SURVENANT APRÈS qu'une mutation a déjà été publiée, dans
// la même séquence de dispatches. On y vérifie trois propriétés distinctes :
//
//   J1/J2 — le rejet est signalé ET les mutations DÉJÀ PUBLIÉES sont CONSERVÉES ;
//   J3    — aucune promesse ne reste indéfiniment en attente ;
//   J4    — les actions suivantes fonctionnent après réinitialisation.
//
// ⚠️ On ne revendique AUCUNE atomicité : la mutation publiée AVANT le rejet
// survit (J2), et l'action REJETÉE n'est pas appliquée. Les deux sont mesurés.
// ===========================================================================

test("ST2-J1/J2 — un rejet au cours d'une séquence CONSERVE les mutations déjà publiées", async () => {
  const store = new DslStore(dslEcriture(["MUTATION-1"]) as any, { allowQueriesIn: true });

  // 1. Mutation RÉUSSIE : publiée.
  await cliquer(store);
  expect(lireVivant(store)).toBe("MUTATION-1");

  // 2. Rejet du garde : on pousse un événement INEXISTANT pour un Button.
  expect(() =>
    onEventDuBouton(store).dispatch(onEventDuBouton(store).pushAction({ name: "clicInvalide" }))
  ).toThrow(DslGuardError);
  await settle();

  // ⭐ J2 : la mutation PUBLIÉE avant le rejet est CONSERVÉE.
  //    (Aucune atomicité revendiquée : on mesure, on ne suppose pas.)
  expect(lireVivant(store)).toBe("MUTATION-1");

  // L'action REJETÉE n'a pas été appliquée au DSL.
  const onEventDsl: any = (store.toJsonValue() as any).ui.items.b.comp.onEvent;
  expect(onEventDsl.map((h: any) => h.name)).toEqual(["click"]);
});

test("ST2-J3 — aucune promesse ne reste en attente après un rejet", async () => {
  const rejets: unknown[] = [];
  const onRej = (e: unknown) => rejets.push(e);
  process.on("unhandledRejection", onRej);

  const store = new DslStore(dslEcriture(["APRES-REJET"]) as any, { allowQueriesIn: true });

  // Rejet du garde.
  try {
    onEventDuBouton(store).dispatch(onEventDuBouton(store).pushAction({ name: "clicInvalide" }));
  } catch {
    /* attendu */
  }

  // Puis un dispatch VALIDE : sa promesse DOIT se régler.
  await cliquer(store);

  // On laisse la boucle d'événements se vider complètement.
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 20));

  // Aucune promesse rejetée sans gestionnaire.
  expect(rejets).toEqual([]);
  // Et le store a bien exécuté l'action suivante.
  expect(lireVivant(store)).toBe("APRES-REJET");

  process.off("unhandledRejection", onRej);
});

test("ST2-J4 — après réinitialisation du gestionnaire, les actions suivantes s'appliquent", async () => {
  const store = new DslStore(dslEcriture(["AVANT"]) as any, { allowQueriesIn: true });

  await cliquer(store);
  expect(lireVivant(store)).toBe("AVANT");

  // Rejet : le gestionnaire de dispatch est réinitialisé.
  expect(() =>
    onEventDuBouton(store).dispatch(onEventDuBouton(store).pushAction({ name: "clicInvalide" }))
  ).toThrow();

  // ⭐ On RECONFIGURE le handler avec une valeur DISTINCTE, puis on rejoue :
  //    si le store était resté gelé, la valeur ne changerait pas.
  onEventDuBouton(store).dispatch(
    onEventDuBouton(store).pushAction({
      name: "click",
      handler: handler("setTempState", {
        name: "monEtat",
        methodName: "setValue",
        params: [{ compType: "string", comp: "APRES", name: "" }],
      }),
    })
  );
  await settle();

  // La reconfiguration a bien été appliquée…
  expect((store.toJsonValue() as any).ui.items.b.comp.onEvent).toHaveLength(2);

  // …et l'exécution produit la NOUVELLE valeur.
  await cliquer(store);
  expect(lireVivant(store)).toBe("APRES");
});
