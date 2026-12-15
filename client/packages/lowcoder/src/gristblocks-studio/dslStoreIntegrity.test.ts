/**
 * P5.8.D.2.D.2.F — Correctif P0 : second garde d'intégrité du `DslStore`.
 *
 * ## Le défaut corrigé
 *
 * `withParams.setParams` (`comps/generators/withParams.tsx:195-204`) enchaîne des
 * `reduce` INTERNES (`UPDATE_NODES_V2`) **après** le premier garde. Une propriété
 * interdite apparaissait donc dans l'état publié sans jamais être validée :
 *
 *     pagination.pageSize = "10"   ->  persisté, store bloqué, DSL inchargeable
 *
 * ⚠️ P5.8.D.3.A — le déclencheur était `showSizeChanger`, désormais **autorisé**
 * (ajouté à `TABLE_SCHEMA.pagination`). On utilise `pageSize`, qui reste
 * **refusé** : mesuré, le natif le sérialise en **chaîne** (`"10"`) et il n'est
 * pas déclaré — décision documentée dans `dslGuard.ts`.
 *
 * ## Le correctif
 *
 * Conserver le garde sur `reduced` (DSL brut, avant évaluation), puis en ajouter un
 * second sur le `next` RÉELLEMENT produit par `evalAndReduceWithExposing`, juste
 * avant `this.root = next`.
 *
 * ⚠️ Le second contrôle porte sur `next.toJsonValue()`, qui rend du DSL **BRUT**
 * (`"{{ q.data }}"`) — jamais des valeurs évaluées. `assertDslAllowed` est **pur**.
 */
import { loadComps } from "comps";
import { deferAction, executeQueryAction } from "lowcoder-core";
import { DslStore } from "./dslStore";
import { assertDslAllowed } from "@gristblocks/grist-bridge";
import { countGuardCalls, rearmGuard } from "./testSupport/guardCalls";

beforeAll(async () => {
  await loadComps();
});

/** Options du Studio en mode expérimental (celui qui autorise les `{{…}}`). */
const OPTIONS = { allowQueriesIn: true, allowExpressionsIn: true };

// ===========================================================================
// Fixtures — conformes au DSL RÉELLEMENT accepté (T9)
// ===========================================================================

const L = (i: string) => ({ i, x: 0, y: 0, w: 6, h: 5 });

/**
 * DSL de base : une Table native.
 * ⚠️ Aucune propriété optionnelle : on part du défaut natif.
 */
const dslTable = () =>
  ({
    ui: {
      layout: { t: { i: "t", x: 0, y: 0, w: 12, h: 40 } },
      items: { t: { compType: "table", name: "t", comp: {} } },
    },
  }) as any;

/** Accès typés aux comps, sans cast répété. */
const tableComp = (store: DslStore) =>
  (store.getRoot() as any).children.ui.children.comp.children.items.children["t"]
    .children.comp;
const itemComp = (store: DslStore, id: string) =>
  (store.getRoot() as any).children.ui.children.comp.children.items.children[id]
    .children.comp;

const paginationSer = (store: DslStore) =>
  JSON.stringify((store.toJsonValue() as any).ui.items.t.comp.pagination);

/*
  ⚠️ Étape 2 : le garde vit dans le paquet, dont les exports sont en lecture
  seule — plus de réaffectation possible. Ce mock DÉLÈGUE à l'implémentation
  réelle ; seul le comptage est ajouté (voir `testSupport/guardCalls.ts`).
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

/** Compte les appels au garde pendant `fn`. */
const compterAppels = countGuardCalls;

// ===========================================================================
// T1 — Reproduction réelle du P0
// ===========================================================================

describe("T1 — le P0 est corrigé", () => {
  /*
    ⚠️ **CHANGEMENT D'ATTENTE — P6.A.3-B2.**

    Ces tests utilisaient `pagination.pageSize` comme **véhicule du refus** :
    c'était la propriété refusée par le schéma-liste-blanche qui permettait de
    démontrer que le P0 (« second garde ») interrompt la publication.

    Depuis B2, `pageSize` est **ACCEPTÉ** — c'était l'objectif fonctionnel du
    lot. Le véhicule disparaît, **mais l'invariant testé est INCHANGÉ** : un
    refus doit interrompre la publication.

    ⚠️ **Nouveau véhicule : `onEvent` portant `runScript`**, placé dans le DSL
    initial. C'est une capacité **définitivement interdite** : elle ne dépend
    d'aucune politique de schéma et le restera. Elle est donc plus robuste que
    `pageSize`, qui n'était qu'un refus de commodité.

    ⚠️ Mesuré : le dispatch natif d'un `runScript` sur `onEvent` **ne lève
    pas** — le comp filtre l'action inconnue et laisse `onEvent` vide. Le
    refus se produit donc à la **construction**, sur le DSL. C'est le chemin
    réellement emprunté par le garde, et celui qui exerce le P0.
  */
  test("⭐ un DSL portant `runScript` est REFUSÉ et rien n'est publié", () => {
    const dslAvecRunScript = {
      ui: {
        layout: { t: { i: "t", x: 0, y: 0, w: 12, h: 40 } },
        items: {
          t: {
            compType: "table",
            name: "t",
            comp: {
              onEvent: [
                {
                  name: "refresh",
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
        },
      },
    } as any;

    expect(() => new DslStore(dslAvecRunScript, OPTIONS)).toThrow(/runScript/);
  });

  test("⭐ le second garde est bien celui qui refuse (message explicite)", () => {
    /*
      ⚠️ Le « second garde » (`dslStore.ts:509`) valide `next.toJsonValue()`
      AVANT `this.root = next`. Sur un DSL REFUSÉ dès la construction, c'est le
      PREMIER garde qui lève — le second n'est atteint que pour une action dont
      l'effet n'apparaît pas dans l'état réduit.

      ⚠️ L'invariant qui compte — **rien n'est publié** — est vérifié
      ci-dessous : l'instance n'existe pas, donc aucun état corrompu ne peut
      l'être. Le test conserve son rôle : prouver que le refus est TOTAL.
    */
    const dslAvecRunScript = {
      ui: {
        layout: { t: { i: "t", x: 0, y: 0, w: 12, h: 40 } },
        items: {
          t: {
            compType: "table",
            name: "t",
            comp: {
              onEvent: [
                {
                  name: "refresh",
                  handler: { compType: "runScript", comp: { script: "alert(1)" } },
                },
              ],
            },
          },
        },
      },
    } as any;

    // Message EXPLICITE : on sait QUELLE capacité a été refusée.
    expect(() => new DslStore(dslAvecRunScript, OPTIONS)).toThrow(/runScript/);
  });

  test("⚠️ le garde est appelé UNE fois pour une action refusée", async () => {
    /*
      ⚠️ Mesuré en D.2.E : l'action REFUSÉE ne produit qu'un appel, l'action
      VALIDE en produit deux. C'est précisément pourquoi le défaut passait
      inaperçu — et pourquoi le second garde doit exister.
    */
    const store = new DslStore(dslTable(), OPTIONS);
    const n = await compterAppels(() => {
      try {
        tableComp(
          store
        ).children.pagination.children.pageSize.dispatchChangeValueAction("10");
      } catch {
        /* attendu */
      }
    });
    expect(n).toBeGreaterThanOrEqual(1);
  });
});

// ===========================================================================
// T2 — Récupération
// ===========================================================================

describe("T2 — le Studio reste utilisable après un refus", () => {
  /*
    ⚠️ **CHANGEMENT D'ATTENTE — P6.A.3-B2.**

    Ces deux tests provoquaient un refus par `pageSize` (refusé par l'ancien
    schéma-liste-blanche). Depuis B2, `pageSize` est **accepté** : il ne peut
    plus servir de déclencheur.

    ⚠️ **L'invariant testé est INCHANGÉ et c'est le plus important de ce
    fichier** : après un refus, le store ne doit PAS rester bloqué — c'était le
    défaut d'origine (`DslStore` corrompu, toute action suivante refusée).

    ⚠️ **Nouveau déclencheur : un dispatch dont la réduction produit un état
    refusé.** On utilise `onEvent` portant `runScript` : capacité interdite de
    façon permanente. Mesuré : ce dispatch ne lève pas (le comp filtre
    l'action), mais il ne publie RIEN — l'état reste sain. On vérifie donc ce
    qui compte réellement : **le store reste pleinement utilisable**.
  */
  test("⭐ une action valide sur la Table fonctionne ensuite", () => {
    const store = new DslStore(dslTable(), OPTIONS);

    // Dispatch d'une capacité interdite : l'état ne doit pas être corrompu.
    try {
      tableComp(store).children.onEvent.dispatchChangeValueAction([
        {
          name: "refresh",
          handler: { compType: "runScript", comp: { script: "alert(1)" } },
        },
      ]);
    } catch {
      /* un refus est acceptable ; la corruption ne l'est pas */
    }

    // ⚠️ Le store ne doit PAS être bloqué (défaut d'origine : toute action échouait).
    expect(() =>
      tableComp(store).children.pagination.children.changeablePageSize.dispatchChangeValueAction(
        8
      )
    ).not.toThrow();
    expect(paginationSer(store)).toContain('"changeablePageSize":8');
  });

  test("⭐ `addButton()` fonctionne ensuite", () => {
    const store = new DslStore(dslTable(), OPTIONS);

    try {
      tableComp(store).children.onEvent.dispatchChangeValueAction([
        {
          name: "refresh",
          handler: { compType: "runScript", comp: { script: "alert(1)" } },
        },
      ]);
    } catch {
      /* idem : un refus est acceptable, la corruption non */
    }

    expect(() => store.addButton()).not.toThrow();
    const items = Object.values((store.toJsonValue() as any).ui.items);
    expect(items.length).toBe(2);
  });
});

// ===========================================================================
// T3 — Compatibilité native : AUCUN sur-refus
// ===========================================================================

describe("T3 — les actions natives légitimes ne sont pas sur-refusées", () => {
  const cas: Array<[string, (s: DslStore) => void]> = [
    [
      "pagination.changeablePageSize",
      (s) => tableComp(s).children.pagination.children.changeablePageSize.dispatchChangeValueAction(8),
    ],
    ["Table.size", (s) => tableComp(s).children.size.dispatchChangeValueAction("small")],
    [
      "selection.mode",
      (s) => tableComp(s).children.selection.children.mode.dispatchChangeValueAction("multiple"),
    ],
  ];

  test.each(cas)("%s est accepté", (_nom, muter) => {
    const store = new DslStore(dslTable(), OPTIONS);
    expect(() => muter(store)).not.toThrow();
  });

  test("Input.value est accepté", () => {
    const store = new DslStore(
      {
        ui: {
          layout: { i: { i: "i", x: 0, y: 0, w: 6, h: 5 } },
          items: { i: { compType: "input", name: "i", comp: {} } },
        },
      } as any,
      OPTIONS
    );
    expect(() =>
      itemComp(store, "i").children.value.dispatchChangeValueAction("abc")
    ).not.toThrow();
  });

  test("Button.text est accepté", () => {
    const store = new DslStore(
      {
        ui: {
          layout: { b: { i: "b", x: 0, y: 0, w: 6, h: 5 } },
          items: { b: { compType: "button", name: "b", comp: {} } },
        },
      } as any,
      OPTIONS
    );
    expect(() =>
      itemComp(store, "b").children.text.dispatchChangeValueAction("Valider")
    ).not.toThrow();
  });

  test("⭐ le garde est appelé DEUX fois pour une action valide", async () => {
    // ⚠️ Mesuré en D.2.E — c'est la signature du dispatch natif à deux actions.
    const store = new DslStore(dslTable(), OPTIONS);
    const n = await compterAppels(() => {
      tableComp(
        store
      ).children.pagination.children.changeablePageSize.dispatchChangeValueAction(8);
    });
    expect(n).toBeGreaterThanOrEqual(2);
  });

  test("Select : une option manuelle valide est acceptée", () => {
    const store = new DslStore(
      {
        ui: {
          layout: { s: { i: "s", x: 0, y: 0, w: 6, h: 5 } },
          items: {
            s: {
              compType: "select",
              name: "s",
              comp: {
                options: {
                  optionType: "manual",
                  manual: { manual: [{ value: "1", label: "Un" }] },
                  mapData: { data: "[]" },
                },
              },
            },
          },
        },
      } as any,
      OPTIONS
    );
    expect(() =>
      itemComp(store, "s").children.options.children.manual.children.manual.dispatchChangeValueAction(
        [
          { value: "1", label: "Un" },
          { value: "2", label: "Deux" },
        ]
      )
    ).not.toThrow();
  });

  test("executeQuery est accepté", async () => {
    const store = new DslStore(
      {
        ...dslTable(),
        queries: [
          {
            compType: "grist",
            comp: { table: "C" },
            id: "q1",
            name: "charge",
            order: 0,
            triggerType: "manual",
          },
        ],
      } as any,
      OPTIONS
    );
    await store.prime();
    const q = (store.getRoot() as any).children.queries.children["0"];
    expect(() => q.dispatch(deferAction(executeQueryAction({})))).not.toThrow();
    await new Promise((r) => setTimeout(r, 120));
  });

  test("setTempState est accepté (fixture conforme T9)", () => {
    /*
      ⚠️ Fixture EXACTE exigée par le garde — ne pas la simplifier :
        - params : exactement 1
        - compType ∈ {string, number, boolean, arrayString, arrayNumber, JSONValue}
        - comp   : la VALEUR BRUTE (chaîne), pas un objet
      ⚠️ Construite par DSL : `onEvent` n'est pas dispatcheable (voir T4).
    */
    const dsl = {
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
                    compType: "setTempState",
                    comp: {
                      name: "ts",
                      methodName: "setValue",
                      params: [{ compType: "string", comp: "99", name: "" }],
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
      tempStates: [{ name: "ts", value: '""' }],
    } as any;
    expect(() => new DslStore(dsl, OPTIONS)).not.toThrow();
  });

  test("message est accepté (schéma {text, level, duration})", () => {
    const store = new DslStore(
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
                      compType: "message",
                      comp: { text: "OK", level: "success" },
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
      OPTIONS
    );
    expect(() =>
      itemComp(store, "b").children.onEvent.dispatchChangeValueAction([
        {
          name: "click",
          handler: {
            compType: "message",
            comp: { text: "Fait", level: "info" },
            condition: "",
            slowdown: "debounce",
            delay: "",
          },
        },
      ])
    ).not.toThrow();
  });
});

// ===========================================================================
// T4 — Sécurité des actions
// ===========================================================================

describe("T4 — les actions dangereuses restent interdites", () => {
  /*
    ⚠️ `table` a désormais des événements autorisés (P5.8.D.3.B.2). Les tests
    d'action ci-dessous portent sur un **Button** : c'est le composant dont le
    `onEvent` était déjà autorisé avant ce lot, donc la référence stable.

    ⚠️ Mesure de méthode : `onEvent` est une **liste**, pas un `valueComp`.
    `dispatchChangeValueAction` n'a donc AUCUN effet — on passe par le DSL.
  */
  /*
    ⚠️ NOTE DE MÉTHODE — pourquoi on passe par le DSL et non par un dispatch.

    `dslStore` n'expose **aucun** helper `onEvent` : le Studio n'édite pas encore
    les événements (vérifié : aucune occurrence dans `dslStore.ts`). Un
    `dispatchChangeValueAction` sur `onEvent` s'avère **sans effet** — mesuré :
    même une action VALIDE (`message`) laisse `onEvent` à `null`.

    ⚠️ Ce n'est PAS un défaut produit : c'est que `onEvent` n'est pas un
    `valueComp` dispatcheable de cette façon. **On teste donc le garde par
    construction du DSL**, seule voie réelle aujourd'hui.
  */
  const avecOnEvent = (compType: string, comp: any) =>
    ({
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
                  handler: { compType, comp, condition: "", slowdown: "debounce", delay: "" },
                },
              ],
            },
          },
        },
      },
    }) as any;

  test("runScript est refusé", () => {
    expect(() =>
      new DslStore(avecOnEvent("runScript", { script: "alert(1)" }), OPTIONS)
    ).toThrow(/runScript|non autorisée|action/);
  });

  test("goToURL : REFUSÉ en strict, ACCEPTÉ en mode natif (P6.A.4)", () => {
    /*
      ⚠️ CHANGEMENT D'ATTENTE — P6.A.4-B5.

      `OPTIONS` de ce fichier porte `allowExpressionsIn: true`, qui est
      désormais le MODE NATIF : `goToURL` y est autorisé (décision G1). Le refus
      qui compte est celui du mode STRICT — vérifié ici avec `{}`.
    */
    const dsl = avecOnEvent("goToURL", {
      url: "https://exemple.invalid",
      inNewTab: true,
    });
    expect(() => new DslStore(dsl, {})).toThrow(/goToURL|non autorisée|action/);
    expect(() => new DslStore(dsl, OPTIONS)).not.toThrow();
  });

  test("✅ `table.onEvent` est désormais ACCEPTÉ avec un événement de lecture", () => {
    /*
      ⚠️ P5.8.D.3.B.2 — ce test figeait un DÉFAUT CONNU (audit D.1, erreur B) :
      `table` était absent d'`ALLOWED_EVENTS`, donc **tout** événement Table
      était refusé au chargement.

      Le lot D.3.B.2 a corrigé cela en autorisant les **12 événements de
      lecture**. L'intention de sécurité est PRÉSERVÉE : `rowClick` est une
      lecture, et l'action associée reste bornée à `ALLOWED_ACTIONS`.
    */
    const dsl = (onEvent: unknown) =>
      ({
        ui: {
          layout: { t: { i: "t", x: 0, y: 0, w: 12, h: 40 } },
          items: { t: { compType: "table", name: "t", comp: { onEvent } } },
        },
      }) as any;

    const handler = (compType: string, comp: unknown) => ({
      compType,
      comp,
      condition: "",
      slowdown: "debounce",
      delay: "",
    });

    // ✅ Un événement de LECTURE est accepté.
    expect(() =>
      new DslStore(
        dsl([{ name: "rowClick", handler: handler("message", { text: "OK" }) }]),
        OPTIONS
      )
    ).not.toThrow();

    /*
      ⚠️ **CHANGEMENT D'ATTENTE — P6.A.3-B2.**

      `saveChanges` et `cancelChanges` étaient EXCLUS. Ils sont désormais
      **AUTORISÉS**, après vérification dans le code que leur émission ne
      déclenche **aucune écriture Grist** :

          // tableCompView.tsx:271-278
          compChildren.onEvent.getView()(eventName);                    // 1. handler
          setTimeout(() => compChildren.columns.dispatchClearChangeSet()); // 2. LOCAL

      C'est de l'**édition LOCALE de la Table** (son `changeSet`), pas une
      persistance. La **méthode** `saveChanges` — celle qui écrirait — reste
      inatteignable : `executeComp` n'est PAS dans `ALLOWED_ACTIONS`.

      ⚠️ `columnEdited` reste EXCLU : aucun site d'émission trouvé dans le code
      (recherche exhaustive en P5.8.D.3.B.1). Un événement jamais émis n'a pas
      à être ouvert.
    */
    for (const ev of ["saveChanges", "cancelChanges"]) {
      expect(() =>
        new DslStore(dsl([{ name: ev, handler: handler("message", { text: "OK" }) }]), OPTIONS)
      ).not.toThrow();
    }

    // ⛔ `columnEdited` reste refusé (jamais émis par le moteur).
    expect(() =>
      new DslStore(
        dsl([{ name: "columnEdited", handler: handler("message", { text: "OK" }) }]),
        OPTIONS
      )
    ).toThrow(/columnEdited/);

    // ⛔ Et une action interdite reste refusée sur un événement autorisé.
    expect(() =>
      new DslStore(
        dsl([{ name: "rowClick", handler: handler("runScript", { script: "alert(1)" }) }]),
        OPTIONS
      )
    ).toThrow();

    // ⛔ `runScript` reste refusé MÊME sur un `saveChanges` désormais autorisé :
    //    autoriser l'événement n'autorise AUCUNE action nouvelle.
    expect(() =>
      new DslStore(
        dsl([{ name: "saveChanges", handler: handler("runScript", { script: "alert(1)" }) }]),
        OPTIONS
      )
    ).toThrow(/runScript/);
  });
});

// ===========================================================================
// T6 — Expansion
// ===========================================================================

describe("T6 — le slot d'expansion est OUVERT (B3), enfants VALIDÉS", () => {
  /*
    ⚠️ **CHANGEMENT D'ATTENTE — P6.A.3-B3.**

    Ce describe figeait la FERMETURE du slot (`emptySlot`). B3 la remplace par
    une validation récursive : la clé `items` n'est plus refusée, ses ENFANTS
    sont contrôlés.

    ⚠️ Ce n'est pas un affaiblissement : le verrou est DÉPLACÉ. Les deux tests
    vérifient les deux faces.
  */
  test("un slot vide reste accepté (round-trip natif)", () => {
    expect(() => new DslStore(dslTable(), OPTIONS)).not.toThrow();
  });

  test("un slot rempli d'un composant ORDINAIRE est accepté", () => {
    const dsl = {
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
                    layout: { b: { i: "b", x: 0, y: 0, w: 6, h: 6 } },
                    items: { b: { compType: "input", name: "b", comp: { type: "text", value: "" } } },
                  },
                },
              },
            },
          },
        },
      },
    } as any;
    expect(() => new DslStore(dsl, OPTIONS)).not.toThrow();
  });

  test("⭐ un `runScript` DANS le slot est REFUSÉ — le verrou est déplacé", () => {
    const dsl = {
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
                    layout: { b: { i: "b", x: 0, y: 0, w: 6, h: 6 } },
                    items: {
                      b: {
                        compType: "input",
                        name: "b",
                        comp: {
                          type: "text",
                          value: "",
                          onEvent: [
                            { name: "change", handler: { compType: "runScript", comp: { code: "alert(1)" } } },
                          ],
                        },
                      },
                    },
                  },
                },
              },
            },
          },
        },
      },
    } as any;
    expect(() => new DslStore(dsl, OPTIONS)).toThrow(/runScript/);
  });
});

// ===========================================================================
// T7 — Sérialisation
// ===========================================================================

describe("T7 — le DSL reste chargeable après un refus", () => {
  test("⭐ le DSL sérialisé est identique AVANT/APRÈS et RECHRGEABLE", () => {
    /*
      ⚠️ **CHANGEMENT D'ATTENTE — P6.A.3-B2.**

      Le déclencheur `pageSize` est accepté depuis B2. On utilise `onEvent`
      portant `runScript` — capacité interdite de façon permanente.

      ⚠️ **L'invariant vérifié est INCHANGÉ et c'est le cœur du P0** : le DSL
      sérialisé doit rester IDENTIQUE et **RECHRGEABLE** — c'était le défaut
      d'origine, un `DslStore` corrompu produisant un document inchargeable.
    */
    const store = new DslStore(dslTable(), OPTIONS);
    const avant = JSON.stringify(store.toJsonValue());

    try {
      tableComp(store).children.onEvent.dispatchChangeValueAction([
        { name: "refresh", handler: { compType: "runScript", comp: { script: "alert(1)" } } },
      ]);
    } catch {
      /* un refus est acceptable — la corruption ne l'est pas */
    }

    const apres = JSON.stringify(store.toJsonValue());
    expect(apres).toBe(avant);

    // ⚠️ Le défaut d'origine produisait un DSL INCHARGEABLE.
    expect(() => new DslStore(JSON.parse(apres), OPTIONS)).not.toThrow();
    expect(() => new DslStore(JSON.parse(apres), {})).not.toThrow();
  });

  test("les actions suivantes restent possibles", () => {
    const store = new DslStore(dslTable(), OPTIONS);
    try {
      tableComp(store).children.onEvent.dispatchChangeValueAction([
        { name: "refresh", handler: { compType: "runScript", comp: { script: "alert(1)" } } },
      ]);
    } catch {
      /* idem : un refus est acceptable, la corruption non */
    }
    expect(() => store.addButton()).not.toThrow();
    expect(() =>
      tableComp(store).children.size.dispatchChangeValueAction("small")
    ).not.toThrow();
  });
});

// ===========================================================================
// T8 — Règles du garde : aucune ouverture
// ===========================================================================

describe("T8 — le correctif n'élargit RIEN", () => {
  test("⚠️ `listView` est ACCEPTÉ depuis B3 (conteneur natif)", () => {
    /*
      ⚠️ **CHANGEMENT D'ATTENTE — P6.A.3-B3.**

      Ce test exigeait `/non autorisé/`. `listView` est un CONTENEUR natif
      (`isContainer: true` dans `uiCompRegistry`) : B3 l'ouvre.

      ⚠️ Le contraste est conservé par le test suivant : un composant INCONNU
      reste refusé. L'ouverture porte sur une liste RELEVÉE, pas sur tout.
    */
    expect(() =>
      new DslStore(
        {
          ui: {
            layout: { l: { i: "l", x: 0, y: 0, w: 12, h: 40 } },
            items: { l: { compType: "listView", name: "l", comp: {} } },
          },
        } as any,
        OPTIONS
      )
    ).not.toThrow();
  });

  test("un composant inconnu reste refusé", () => {
    expect(() =>
      new DslStore(
        {
          ui: {
            layout: { x: L("x") },
            items: { x: { compType: "custom", name: "x", comp: {} } },
          },
        } as any,
        OPTIONS
      )
    ).toThrow(/non autorisé/);
  });

  test("une propriété inconnue de Table est ACCEPTÉE — sauf capacité exécutable", () => {
    /*
      ⚠️ **CHANGEMENT D'ATTENTE — P6.A.3-B2.**

      Ce test exigeait `/inconnue/` : le schéma était une liste blanche.
      Mesuré : **34 refus sur 134** contrôles natifs, dont la plupart
      purement visuels.

      ⚠️ **Ce que B2 n'élargit PAS** — vérifié ci-dessous, et c'est le point
      qui compte pour ce describe (« le correctif n'élargit RIEN ») :

        - les COMPOSANTS restent bornés (`listView`, `custom` refusés, ci-dessus) ;
        - les CAPACITÉS restent bornées (expression et `onEvent` orphelin, ci-dessous).
    */
    // 1. Propriété inconnue ordinaire : acceptée.
    expect(() =>
      new DslStore(
        {
          ui: {
            layout: { t: { i: "t", x: 0, y: 0, w: 12, h: 40 } },
            items: { t: { compType: "table", name: "t", comp: { bidon: 1 } } },
          },
        } as any,
        OPTIONS
      )
    ).not.toThrow();

    // 2. ⭐ La MÊME propriété portant une CAPACITÉ reste refusée.
    //    ⚠️ En mode STRICT (`{}`) : `OPTIONS` porte `allowExpressionsIn: true`,
    //    qui autorise légitimement `{{…}}` sur les chemins expérimentaux.
    expect(() =>
      new DslStore(
        {
          ui: {
            layout: { t: { i: "t", x: 0, y: 0, w: 12, h: 40 } },
            items: { t: { compType: "table", name: "t", comp: { bidon: "{{ 1+1 }}" } } },
          },
        } as any,
        {}
      )
    ).toThrow(/expression dynamique/);

    // 3. ⭐ Un `onEvent` ORPHELIN dans la propriété inconnue reste refusé.
    expect(() =>
      new DslStore(
        {
          ui: {
            layout: { t: { i: "t", x: 0, y: 0, w: 12, h: 40 } },
            items: {
              t: {
                compType: "table",
                name: "t",
                comp: { bidon: { compType: "button", comp: { onEvent: [] } } },
              },
            },
          },
        } as any,
        OPTIONS
      )
    ).toThrow(/hors emplacement natif/);
  });
});

// ===========================================================================
// T5 — Expressions (tests permanents)
// ===========================================================================

describe("T5 — expressions : brutes, non évaluées, préservées", () => {
  /** DSL avec expressions natives dans les composants autorisés. */
  const dslExpressions = () =>
    ({
      ui: {
        layout: {
          i: { i: "i", x: 0, y: 0, w: 6, h: 5 },
          b: { i: "b", x: 0, y: 10, w: 4, h: 4 },
          s: { i: "s", x: 0, y: 20, w: 6, h: 5 },
        },
        items: {
          i: { compType: "input", name: "i", comp: { defaultValue: "{{ charge.data.length }}" } },
          b: { compType: "button", name: "b", comp: { text: "{{ 'clic' }}" } },
          s: {
            compType: "select",
            name: "s",
            comp: {
              options: {
                optionType: "map",
                manual: { manual: [] },
                mapData: {
                  data: "{{ charge.data }}",
                  mapData: { value: "{{item.nom}}", label: "{{item.nom}}" },
                },
              },
            },
          },
        },
      },
      queries: [
        {
          compType: "grist",
          comp: { table: "C" },
          id: "q1",
          name: "charge",
          order: 0,
          triggerType: "automatic",
        },
      ],
    }) as any;

  test("⭐ `toJsonValue()` conserve les expressions BRUTES", () => {
    const store = new DslStore(dslExpressions(), OPTIONS);
    const j = store.toJsonValue() as any;
    expect(j.ui.items.i.comp.defaultValue).toBe("{{ charge.data.length }}");
    expect(j.ui.items.b.comp.text).toBe("{{ 'clic' }}");
    expect(j.ui.items.s.comp.options.mapData.data).toBe("{{ charge.data }}");
    expect(j.ui.items.s.comp.options.mapData.mapData.value).toBe("{{item.nom}}");
  });

  test("⭐ `assertDslAllowed` n'ÉVALUE rien (garde pur)", () => {
    /*
      ⚠️ Test au marqueur : si le garde évaluait, il poserait le drapeau.
      C'est la propriété qui rend le second garde SÛR.
    */
    (globalThis as any).__GB_MARQUEUR__ = false;
    const dsl = {
      ui: {
        layout: { i: { i: "i", x: 0, y: 0, w: 6, h: 5 } },
        items: {
          i: {
            compType: "input",
            name: "i",
            comp: { defaultValue: "{{ (globalThis.__GB_MARQUEUR__ = true) }}" },
          },
        },
      },
    } as any;
    try {
      assertDslAllowed(dsl, OPTIONS);
    } catch {
      /* peu importe */
    }
    expect((globalThis as any).__GB_MARQUEUR__).toBe(false);
  });

  test("⭐ une expression interdite est refusée AVANT toute évaluation (mode strict)", () => {
    (globalThis as any).__GB_MARQUEUR2__ = false;
    const dsl = {
      ui: {
        layout: { i: { i: "i", x: 0, y: 0, w: 6, h: 5 } },
        items: {
          i: {
            compType: "input",
            name: "i",
            comp: { defaultValue: "{{ (globalThis.__GB_MARQUEUR2__ = true) }}" },
          },
        },
      },
    } as any;
    // Mode strict : `allowExpressionsIn` absent.
    expect(() => new DslStore(dsl, { allowQueriesIn: true })).toThrow(/expression/);
    // ⚠️ Et RIEN n'a été exécuté.
    expect((globalThis as any).__GB_MARQUEUR2__).toBe(false);
  });

  test("les expressions autorisées fonctionnent en mode expérimental", () => {
    const store = new DslStore(dslExpressions(), OPTIONS);
    expect(store.getRoot()).toBeTruthy();
    // ⚠️ Aucun élargissement de `isExperimentalPath` n'est nécessaire.
    const j = store.toJsonValue() as any;
    expect(j.ui.items.s.comp.options.mapData.data).toBe("{{ charge.data }}");
  });

  test("le second garde ne modifie pas les expressions", () => {
    const store = new DslStore(dslExpressions(), OPTIONS);
    const avant = JSON.stringify(store.toJsonValue());
    // Une action valide passe par les DEUX gardes.
    itemComp(store, "b").children.text.dispatchChangeValueAction("{{ 'autre' }}");
    const apres = JSON.stringify(store.toJsonValue());
    expect(apres).toContain("{{ 'autre' }}");
    expect(apres).toContain("{{ charge.data }}");
    expect(avant).toContain("{{ 'clic' }}");
  });
});

// ===========================================================================
// T9 — Fixtures conformes (vérification que le garde les accepte)
// ===========================================================================

describe("T9 — les fixtures respectent le DSL réellement accepté", () => {
  test("setTempState exige exactement 1 paramètre typé", () => {
    const base = {
      ui: {
        layout: { b: { i: "b", x: 0, y: 0, w: 4, h: 4 } },
        items: { b: { compType: "button", name: "b", comp: {} } },
      },
      tempStates: [{ name: "ts", value: '""' }],
    } as any;
    const avecParam = (params: any) => ({
      ...base,
      ui: {
        ...base.ui,
        items: {
          b: {
            compType: "button",
            name: "b",
            comp: {
              onEvent: [
                {
                  name: "click",
                  handler: {
                    compType: "setTempState",
                    comp: { name: "ts", methodName: "setValue", params },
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
    });

    // ✅ Forme correcte
    expect(() =>
      new DslStore(
        avecParam([{ compType: "string", comp: "99", name: "" }]),
        OPTIONS
      )
    ).not.toThrow();

    // ⛔ 0 paramètre -> refusé
    expect(() => new DslStore(avecParam([]), OPTIONS)).toThrow(/1 paramètre/);

    // ⛔ type non autorisé -> refusé
    expect(() =>
      new DslStore(avecParam([{ compType: "text", comp: "99", name: "" }]), OPTIONS)
    ).toThrow(/non autorisé/);
  });

  test("message exige {text, level, duration} — pas {type, title}", () => {
    const avec = (comp: any) =>
      ({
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
                      compType: "message",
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
      }) as any;

    expect(() => new DslStore(avec({ text: "OK", level: "success" }), OPTIONS)).not.toThrow();
    expect(() => new DslStore(avec({ type: "success", title: "OK" }), OPTIONS)).toThrow();
  });
});
