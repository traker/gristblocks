/**
 * P5.8.D.3.B.2 — ÉVÉNEMENTS natifs Table et Select.
 *
 * ## Ce que ce lot ajoute
 *
 * `ALLOWED_EVENTS` ne déclarait que `input` et `button`. **Tout** événement
 * Table ou Select était donc refusé, y compris les lectures pures — le message
 * était « aucun événement autorisé pour le type ».
 *
 * ## ⚠️ Le chemin RÉEL de modification d'`onEvent`
 *
 * `onEvent` n'est **pas** un `valueComp` : c'est une **liste**
 * (`eventHandlerControl.tsx:268` — `EventHandlerControl extends list(...)`).
 * L'action d'édition est donc **`pushAction`** (`generators/list.tsx:240-248`),
 * **pas** `dispatchChangeValueAction` — qui reste sans effet (mesuré).
 *
 * ## Ce que ce lot ne change PAS
 *
 * ⚠️ `ALLOWED_ACTIONS` reste `{empty, executeQuery, setTempState, message}`.
 * Autoriser un **événement** n'autorise **aucune action**.
 *
 * ## ⚠️ CHANGEMENT D'ATTENTE — P6.A.3-B2.
 *
 * `saveChanges` et `cancelChanges` étaient **exclus** au motif que
 * « `saveChanges` est le point d'ancrage sémantique d'une écriture Grist ».
 * C'était une **déduction sémantique**, pas une mesure : la vérification dans
 * le code (`tableCompView.tsx:271-278`, `:311`) montre que l'ÉVÉNEMENT ne fait
 * que (1) déclencher le handler de l'utilisateur et (2) vider le suivi des
 * modifications **LOCALES** (`dispatchClearChangeSet`) — **aucune écriture
 * Grist**. La **méthode** `saveChanges` (`tableComp.tsx:813`), qui persiste,
 * reste inatteignable : `executeComp` n'est pas dans `ALLOWED_ACTIONS`.
 *
 * ⚠️ `columnEdited` reste, lui, **exclu** : aucune émission trouvée, et c'est
 * le seul des trois dont l'exclusion n'a pas été levée par B2.
 */
import { loadComps } from "comps";
import { DslStore } from "./dslStore";

beforeAll(async () => {
  await loadComps();
});

const OPTIONS = { allowQueriesIn: true, allowExpressionsIn: true };

/** Les 12 événements Table autorisés par ce lot. */
const TABLE_EVENTS = [
  "rowSelectChange",
  "rowClick",
  "rowExpand",
  "rowShrink",
  "dataSearch",
  "download",
  "filterChange",
  "sortChange",
  "pageChange",
  "pageSizeChange",
  "refresh",
  "doubleClick",
] as const;

/** Les 3 événements Select autorisés par ce lot. */
const SELECT_EVENTS = ["change", "focus", "blur"] as const;

/**
 * Les 2 événements Table qui restent DÉLIBÉRÉMENT exclus.
 *
 * ⚠️ CHANGEMENT D'ATTENTE — P6.A.3-B2 : cette liste valait
 * `["saveChanges", "cancelChanges", "columnEdited"]`. `saveChanges` et
 * `cancelChanges` sont désormais AUTORISÉS (voir l'en-tête) ; `columnEdited`
 * reste exclu — aucune émission trouvée dans le code.
 */
const TABLE_EVENTS_EXCLUS = ["columnEdited"] as const;

/**
 * ⚠️ CHANGEMENT D'ATTENTE — P6.A.3-B2 : les 2 événements auparavant exclus.
 *
 * Ils vérifient maintenant l'ACCEPTATION et le round-trip, **sans** lever
 * aucune garantie : l'action reste bornée par `ALLOWED_ACTIONS` (voir la
 * section 3, qui vérifie toujours que `runScript` est refusé sur ces
 * événements comme sur les autres).
 */
const TABLE_EVENTS_WRITE_LIBERES = ["saveChanges", "cancelChanges"] as const;

// ===========================================================================
// Fixtures
// ===========================================================================

/** DSL minimal avec un composant et un `onEvent` optionnel. */
const dslAvec = (compType: string, onEvent?: unknown) =>
  ({
    ui: {
      layout: { x: { i: "x", x: 0, y: 0, w: 8, h: 20 } },
      items: { x: { compType, name: "x", comp: onEvent ? { onEvent } : {} } },
    },
    queries: [
      {
        compType: "grist",
        comp: { table: "Contacts" },
        id: "q1",
        name: "charge",
        order: 0,
        triggerType: "automatic",
      },
    ],
    tempStates: [{ name: "ts", value: '""' }],
  }) as any;

/**
 * DSL Table avec une Query — nécessaire pour `executeQuery`.
 * ⚠️ La Table porte déjà `onEvent`, mais c'est le rechargement qui nous intéresse.
 */
const dslTableAvecQuery = (onEvent: unknown) =>
  ({
    ui: {
      layout: { t: { i: "t", x: 0, y: 0, w: 12, h: 40 } },
      items: { t: { compType: "table", name: "t", comp: { onEvent } } },
    },
    queries: [
      {
        compType: "grist",
        comp: { table: "Contacts" },
        id: "q1",
        name: "charge",
        order: 0,
        triggerType: "automatic",
      },
    ],
    tempStates: [{ name: "ts", value: '""' }],
  }) as any;

/** Un handler conforme au schéma du garde. */
const handler = (compType: string, comp: unknown) => ({
  compType,
  comp,
  condition: "",
  slowdown: "debounce",
  delay: "",
});

/** Un `onEvent` à une entrée. */
const onEvent = (nom: string, compType: string, comp: unknown) => [
  { name: nom, handler: handler(compType, comp) },
];

const MESSAGE = ["message", { text: "OK", level: "success" }] as const;
const EMPTY = ["empty", {}] as const;
const EXECUTE_QUERY = ["executeQuery", {}] as const;
const SET_TEMP_STATE = [
  "setTempState",
  {
    name: "ts",
    methodName: "setValue",
    params: [{ compType: "string", comp: "99", name: "" }],
  },
] as const;

/** Accès au comp d'un item. */
const itemComp = (store: DslStore, id: string) =>
  (store.getRoot() as any).children.ui.children.comp.children.items.children[id]
    .children.comp;

const onEventSer = (store: DslStore, id: string) =>
  (store.toJsonValue() as any).ui.items[id].comp.onEvent;

// ===========================================================================
// 2 — Les 15 événements autorisés : round-trip complet
// ===========================================================================

describe("2 — les 15 événements autorisés passent le round-trip", () => {
  test.each(TABLE_EVENTS)("⭐ Table « %s » : accepté et conservé", (ev) => {
    const dsl = dslTableAvecQuery(onEvent(ev, MESSAGE[0], MESSAGE[1]));
    const store = new DslStore(dsl, OPTIONS);

    // 3. Sérialiser
    const ser = onEventSer(store, "t");
    expect(ser).toHaveLength(1);
    expect(ser[0].name).toBe(ev);

    // 5. Recharger
    const store2 = new DslStore(store.toJsonValue() as any, OPTIONS);

    // 6. Conserver le handler et ses paramètres
    const ser2 = onEventSer(store2, "t");
    expect(ser2[0].name).toBe(ev);
    expect(ser2[0].handler.compType).toBe("message");
    expect(ser2[0].handler.comp.text).toBe("OK");
    expect(ser2[0].handler.comp.level).toBe("success");
    // ⚠️ Les champs natifs du handler sont préservés eux aussi.
    expect(ser2[0].handler.condition).toBe("");
    expect(ser2[0].handler.slowdown).toBe("debounce");
    expect(ser2[0].handler.delay).toBe("");
  });

  test.each(SELECT_EVENTS)("⭐ Select « %s » : accepté et conservé", (ev) => {
    const dsl = dslAvec("select", onEvent(ev, MESSAGE[0], MESSAGE[1]));
    const store = new DslStore(dsl, OPTIONS);

    const ser = onEventSer(store, "x");
    expect(ser[0].name).toBe(ev);

    const store2 = new DslStore(store.toJsonValue() as any, OPTIONS);
    expect(onEventSer(store2, "x")[0].handler.compType).toBe("message");
  });

  test("⚠️ le DSL est stable : re-sérialiser donne le même résultat", () => {
    const dsl = dslTableAvecQuery(onEvent("rowClick", MESSAGE[0], MESSAGE[1]));
    const store = new DslStore(dsl, OPTIONS);
    const avant = JSON.stringify(onEventSer(store, "t"));
    const store2 = new DslStore(store.toJsonValue() as any, OPTIONS);
    expect(JSON.stringify(onEventSer(store2, "t"))).toBe(avant);
  });

  test("⭐ plusieurs événements sur le même composant", () => {
    const dsl = dslTableAvecQuery([
      { name: "rowClick", handler: handler(MESSAGE[0], MESSAGE[1]) },
      { name: "sortChange", handler: handler(EXECUTE_QUERY[0], EXECUTE_QUERY[1]) },
      { name: "pageChange", handler: handler(MESSAGE[0], MESSAGE[1]) },
    ]);
    const store = new DslStore(dsl, OPTIONS);
    expect(onEventSer(store, "t")).toHaveLength(3);
    const store2 = new DslStore(store.toJsonValue() as any, OPTIONS);
    expect(
      onEventSer(store2, "t").map((e: any) => e.name)
    ).toEqual(["rowClick", "sortChange", "pageChange"]);
  });
});

// ===========================================================================
// 2bis — Le chemin RÉEL : `pushAction`
// ===========================================================================

describe("2bis — modification par `pushAction` (chemin natif réel)", () => {
  test("⭐ `pushAction` ajoute un handler et le DSL est rechargé", () => {
    /*
      ⚠️ `onEvent` est une LISTE : `dispatchChangeValueAction` n'a AUCUN effet
      (mesuré). Le chemin réel est `pushAction`.
    */
    const store = new DslStore(dslTableAvecQuery([]), OPTIONS);
    const oh = () => itemComp(store, "t").children.onEvent;

    expect(() =>
      oh().dispatch(oh().pushAction({ name: "rowClick", handler: handler(MESSAGE[0], MESSAGE[1]) }))
    ).not.toThrow();

    const ser = onEventSer(store, "t");
    expect(ser).toHaveLength(1);
    expect(ser[0].name).toBe("rowClick");

    // Round-trip après modification DYNAMIQUE
    const store2 = new DslStore(store.toJsonValue() as any, OPTIONS);
    expect(onEventSer(store2, "t")[0].name).toBe("rowClick");
  });

  test("⚠️ `pushAction` accepte désormais `saveChanges` — mais refuse les actions interdites", () => {
    /*
      ⚠️ CHANGEMENT D'ATTENTE — P6.A.3-B2.

      Ce test s'intitulait « `pushAction` sur un événement EXCLU est refusé » et
      attendait `/saveChanges/`. `saveChanges` est **désormais autorisé** : le
      push réussit et publie le handler.

      ⚠️ L'invariant de sécurité est CONSERVÉ, et même renforcé : la preuve
      n'est plus le NOM de l'événement mais l'**ACTION** — qui reste bornée par
      `ALLOWED_ACTIONS`. On vérifie donc que `runScript`, qui est la capacité
      exécutable, reste refusé même poussé sur ce nouvel événement.
    */
    const store = new DslStore(dslTableAvecQuery([]), OPTIONS);
    const oh = () => itemComp(store, "t").children.onEvent;

    // ✅ L'événement est accepté…
    expect(() =>
      oh().dispatch(
        oh().pushAction({ name: "saveChanges", handler: handler(MESSAGE[0], MESSAGE[1]) })
      )
    ).not.toThrow();
    expect(onEventSer(store, "t")).toHaveLength(1);
    expect(onEventSer(store, "t")[0].name).toBe("saveChanges");

    // ⛔ …mais AUCUNE action interdite ne passe par lui.
    const store2 = new DslStore(dslTableAvecQuery([]), OPTIONS);
    const oh2 = () => itemComp(store2, "t").children.onEvent;
    const avant2 = JSON.stringify(store2.toJsonValue());
    expect(() =>
      oh2().dispatch(
        oh2().pushAction({
          name: "saveChanges",
          handler: handler("runScript", { script: "alert(1)" }),
        })
      )
    ).toThrow(/runScript/);

    // ⚠️ Protections P0 : rien n'a été publié.
    expect(JSON.stringify(store2.toJsonValue())).toBe(avant2);
  });

  test("⚠️ `dispatchChangeValueAction` reste SANS effet sur onEvent", () => {
    /*
      ⚠️ Ce test documente la raison pour laquelle le lot impose `pushAction`.
      Il ne teste PAS un défaut produit : `onEvent` est une liste, et une liste
      ne se remplace pas par une valeur.
    */
    const store = new DslStore(dslTableAvecQuery([]), OPTIONS);
    itemComp(store, "t").children.onEvent.dispatchChangeValueAction([
      { name: "rowClick", handler: handler(MESSAGE[0], MESSAGE[1]) },
    ]);
    /*
      ⚠️ Aucune entrée n'a été ajoutée. L'`onEvent` vierge vaut `undefined`
      (le comp n'émet pas de liste vide) — et non `[]`. J'avais écrit
      l'assertion inverse : corrigée.
    */
    expect(onEventSer(store, "t")).toBeUndefined();
  });
});

// ===========================================================================
// 3 — Sécurité
// ===========================================================================

describe("3 — les événements EXCLUS restent refusés (P6.A.3-B2)", () => {
  /*
    ⚠️ CHANGEMENT D'ATTENTE — P6.A.3-B2.

    Ce groupe figeait le refus de TROIS événements : `saveChanges`,
    `cancelChanges` et `columnEdited`. Les deux premiers sont désormais
    AUTORISÉS (voir l'en-tête du fichier : l'événement est purement LOCAL).

    ⚠️ Ce groupe n'est PAS supprimé pour autant : `columnEdited` reste exclu,
    et c'est le refus qui est vérifié ici — l'exclusion tient toujours.
  */
  test.each(TABLE_EVENTS_EXCLUS)("⛔ Table « %s » est refusé", (ev) => {
    expect(
      () => new DslStore(dslTableAvecQuery(onEvent(ev, MESSAGE[0], MESSAGE[1])), OPTIONS)
    ).toThrow(new RegExp(ev));
  });

  test("⭐ `columnEdited` est refusé aussi par `pushAction`", () => {
    /*
      ⚠️ CHANGEMENT D'ATTENTE — P6.A.3-B2 : ce test portait sur `saveChanges`,
      désormais autorisé. Le report sur `columnEdited` conserve exactement le
      même invariant — le refus est appliqué au DISPATCH, pas seulement au
      chargement.
    */
    const store = new DslStore(dslTableAvecQuery([]), OPTIONS);
    const oh = () => itemComp(store, "t").children.onEvent;
    expect(() =>
      oh().dispatch(oh().pushAction({ name: "columnEdited", handler: handler(EMPTY[0], EMPTY[1]) }))
    ).toThrow();
  });

  test.each(TABLE_EVENTS_WRITE_LIBERES)(
    "⭐ Table « %s » : désormais ACCEPTÉ, sans lever le bornage des actions",
    (ev) => {
      /*
        ⚠️ CHANGEMENT D'ATTENTE — P6.A.3-B2.

        Ces deux événements étaient refusés (`/saveChanges/`). L'exclusion
        reposait sur leur NOM, non sur une mesure : vérification faite dans le
        code, l'événement ne fait que vider le `changeSet` LOCAL
        (`dispatchClearChangeSet`). Le round-trip est donc vérifié ici.

        ⚠️ La garantie qui compte n'est PAS l'événement mais l'ACTION : le
        second bloc prouve que `runScript` reste refusé, y compris porté par
        l'événement qui vient d'être ouvert.
      */
      const dsl = dslTableAvecQuery(onEvent(ev, MESSAGE[0], MESSAGE[1]));
      const store = new DslStore(dsl, OPTIONS);

      // 1. Accepté et conservé.
      const ser = onEventSer(store, "t");
      expect(ser).toHaveLength(1);
      expect(ser[0].name).toBe(ev);

      // 2. Rechargeable.
      const store2 = new DslStore(store.toJsonValue() as any, OPTIONS);
      expect(onEventSer(store2, "t")[0].name).toBe(ev);
      expect(onEventSer(store2, "t")[0].handler.compType).toBe("message");

      // 3. ⛔ Aucune action interdite n'est ouverte par cet événement.
      expect(
        () => new DslStore(dslTableAvecQuery(onEvent(ev, "runScript", { script: "alert(1)" })), OPTIONS)
      ).toThrow(/runScript/);
      /*
        ⚠️ CHANGEMENT D'ATTENTE — P6.A.4-B5.

        `OPTIONS` porte `allowExpressionsIn: true` = mode natif. `goToURL` y est
        désormais AUTORISÉ (décision G1) ; il reste refusé en strict (voir
        `describe 3`).
      */
      expect(
        () =>
          new DslStore(
            dslTableAvecQuery(onEvent(ev, "goToURL", { url: "https://exemple.invalid", inNewTab: true })),
            OPTIONS
          )
      ).not.toThrow();

      // 4. ⛔ Et l'ÉCRITURE Grist reste inatteignable : `executeComp` — seule
      //    surface qui expose la MÉTHODE `saveChanges` (`tableComp.tsx:813`) —
      //    n'est pas dans `ALLOWED_ACTIONS`.
      expect(
        () => new DslStore(dslTableAvecQuery(onEvent(ev, "executeComp", {})), OPTIONS)
      ).toThrow(/executeComp/);
    }
  );
});

describe("3 — actions interdites", () => {
  const interdites: Array<[string, unknown]> = [
    ["runScript", { script: "alert(1)" }],
    ["actionInconnue", {}],
  ];

  test.each(interdites)("⛔ « %s » refusée sur un événement Table autorisé", (ct, comp) => {
    expect(
      () => new DslStore(dslTableAvecQuery(onEvent("rowClick", ct, comp)), OPTIONS)
    ).toThrow();
  });

  test.each(interdites)("⛔ « %s » refusée sur un événement Select autorisé", (ct, comp) => {
    expect(
      () => new DslStore(dslAvec("select", onEvent("change", ct, comp)), OPTIONS)
    ).toThrow();
  });

  /*
    ⚠️ P6.A.4-B5 — `goToURL` n'est plus dans la liste ci-dessus : il est
    autorisé en MODE NATIF (`OPTIONS`). On vérifie ici qu'il reste refusé dans
    le mode STRICT, sur les deux composants concernés.
  */
  test("⛔ `goToURL` refusée en strict (Table)", () => {
    expect(
      () =>
        new DslStore(
          dslTableAvecQuery(onEvent("rowClick", "goToURL", { url: "https://exemple.invalid", inNewTab: true })),
          { allowQueriesIn: true }
        )
    ).toThrow(/goToURL/);
  });

  test("⛔ `goToURL` refusée en strict (Select)", () => {
    expect(
      () =>
        new DslStore(
          dslAvec("select", onEvent("change", "goToURL", { url: "https://exemple.invalid", inNewTab: true })),
          // ⚠️ `allowQueriesIn` seulement : le fixture porte `queries`, et le
          // refus testé est celui de `goToURL` (mode strict, sans expressions).
          { allowQueriesIn: true }
        )
    ).toThrow(/goToURL/);
  });

  test("⭐ `runScript` par `pushAction` est refusé (Table)", () => {
    const store = new DslStore(dslTableAvecQuery([]), OPTIONS);
    const avant = JSON.stringify(store.toJsonValue());
    const oh = () => itemComp(store, "t").children.onEvent;
    expect(() =>
      oh().dispatch(
        oh().pushAction({ name: "rowClick", handler: handler("runScript", { script: "alert(1)" }) })
      )
    ).toThrow();
    expect(JSON.stringify(store.toJsonValue())).toBe(avant);
  });
});

describe("3 — les 4 actions AUTORISÉES fonctionnent sur Table et Select", () => {
  const actions = [
    ["empty", EMPTY],
    ["message", MESSAGE],
    ["executeQuery", EXECUTE_QUERY],
    ["setTempState", SET_TEMP_STATE],
  ] as const;

  test.each(actions)("Table + « %s »", (_nom, [ct, comp]) => {
    const dsl = dslTableAvecQuery(onEvent("rowClick", ct, comp));
    const store = new DslStore(dsl, OPTIONS);
    const ser = onEventSer(store, "t");
    expect(ser[0].handler.compType).toBe(ct);
    // Round-trip
    const store2 = new DslStore(store.toJsonValue() as any, OPTIONS);
    expect(onEventSer(store2, "t")[0].handler.compType).toBe(ct);
  });

  test.each(actions)("Select + « %s »", (_nom, [ct, comp]) => {
    const dsl = dslAvec("select", onEvent("change", ct, comp));
    const store = new DslStore(dsl, OPTIONS);
    expect(onEventSer(store, "x")[0].handler.compType).toBe(ct);
    const store2 = new DslStore(store.toJsonValue() as any, OPTIONS);
    expect(onEventSer(store2, "x")[0].handler.compType).toBe(ct);
  });

  test("⭐ `executeQuery` ne peut viser qu'une query Grist EN LECTURE", () => {
    /*
      ⚠️ Le seul type de query autorisé est `grist` (`querySchema.ts:44-54`), et
      son implémentation n'appelle que `fetchTable` / `onRecords` — **aucune**
      occurrence d'`applyUserActions`, `updateRecord`, `addRecord` ou
      `deleteRecord` (mesuré). Une écriture métier Grist est donc INATTEIGNABLE.
    */
    const dsl = dslTableAvecQuery(onEvent("rowClick", EXECUTE_QUERY[0], EXECUTE_QUERY[1]));
    const store = new DslStore(dsl, OPTIONS);
    const ser = store.toJsonValue() as any;
    // La query déclarée est bien de type `grist`, en lecture.
    expect(ser.queries[0].compType).toBe("grist");
    expect(ser.queries[0].comp.table).toBe("Contacts");
  });
});

describe("3 — autres protections conservées", () => {
  test("un composant interdit reste refusé", () => {
    expect(
      () =>
        new DslStore(
          {
            ui: {
              layout: { x: { i: "x", x: 0, y: 0, w: 6, h: 5 } },
              items: { x: { compType: "custom", name: "x", comp: {} } },
            },
          } as any,
          OPTIONS
        )
    ).toThrow(/non autorisé/);
  });

  test("`listView` est désormais ACCEPTÉ (conteneur natif B3), le verrou est ailleurs", () => {
    /*
      ⚠️ CHANGEMENT D'ATTENTE — P6.A.3-B3.

      Ce test attendait `toThrow()` : `listView` était HORS liste blanche.

      Depuis B3, `ALLOWED_CONTAINER_TYPES` autorise 14 conteneurs natifs relevés
      sur `uiCompRegistry` (`isContainer: true`), dont `listView`. Il est
      désormais ACCEPTÉ — mais cette ouverture n'ouvre AUCUNE capacité : ses
      ENFANTS sont validés par `checkItem`/`checkChildren`.

      ⚠️ FACE (a) : le conteneur vide entre. La FACE (b) juste en dessous place
      un `runScript` dans ses enfants et exige le REFUS.
    */
    expect(
      () =>
        new DslStore(
          {
            ui: {
              layout: { x: { i: "x", x: 0, y: 0, w: 6, h: 5 } },
              items: { x: { compType: "listView", name: "x", comp: {} } },
            },
          } as any,
          OPTIONS
        )
    ).not.toThrow();
  });

  test("⛔ FACE (b) — un `runScript` imbriqué dans `listView` reste REFUSÉ", () => {
    // ⚠️ Le `listView` est ACCEPTÉ, mais son enfant ne l'est pas : même
    // propriétaire de conteneur, contenu fautif refusé.
    expect(
      () =>
        new DslStore(
          {
            ui: {
              layout: { x: { i: "x", x: 0, y: 0, w: 6, h: 5 } },
              items: {
                x: {
                  compType: "listView",
                  name: "x",
                  comp: {
                    items: {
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
                    },
                  },
                },
              },
            },
          } as any,
          OPTIONS
        )
    ).toThrow(/runScript/);
  });

  test("⚠️ `expansion.slot.container.items` est OUVERT — un enfant ordinaire entre", () => {
    /*
      ⚠️ CHANGEMENT D'ATTENTE — P6.A.3-B3.

      Ce test attendait `toThrow(/items/)` : la clé `items` était refusée EN
      BLOC, y compris vide, par la fermeture `emptySlot` posée en B1
      (P5.8.D.2.C.3.C).

      Depuis B3, `slot.container.{layout, items}` est la forme ACCEPTÉE — c'est
      la forme que le comp Table sérialise lui-même. Le verrou n'est pas retiré,
      il est DÉPLACÉ : chaque enfant de `items` est validé par `checkItem`.

      ⚠️ FACE (a) : l'enfant ordinaire entre. La FACE (b), ci-dessous, place un
      `runScript` dans cet emplacement et exige le REFUS.
    */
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
                          layout: {},
                          items: { s: { compType: "input", name: "s", comp: {} } },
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
    ).not.toThrow();
  });

  test("⛔ FACE (b) — le MÊME slot portant `runScript` reste REFUSÉ", () => {
    // ⚠️ Même emplacement, même conteneur : seul le handler change. Le refus ne
    // vient plus de la clé `items`, mais du CONTRÔLE DES ACTIONS.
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
                          layout: {},
                          items: {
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
                          },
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
    ).toThrow(/runScript/);
  });

  test("une expression interdite reste refusée en mode strict", () => {
    expect(
      () =>
        new DslStore(
          {
            ui: {
              layout: { x: { i: "x", x: 0, y: 0, w: 6, h: 5 } },
              items: {
                x: {
                  compType: "select",
                  name: "x",
                  comp: { onEvent: onEvent("change", "message", { text: "{{ 1+1 }}", level: "info" }) },
                },
              },
            },
          } as any,
          { allowQueriesIn: true } // ⚠️ strict : allowExpressionsIn absent
        )
    ).toThrow(/expression/);
  });

  test("les expressions expérimentales conservent leur comportement", () => {
    // ⚠️ `message.text` est le SEUL champ où le drapeau s'applique.
    const dsl = dslAvec("select", onEvent("change", "message", { text: "{{ 'ok' }}", level: "info" }));
    expect(() => new DslStore(dsl, OPTIONS)).not.toThrow();
    const store = new DslStore(dsl, OPTIONS);
    expect(onEventSer(store, "x")[0].handler.comp.text).toBe("{{ 'ok' }}");
  });
});

// ===========================================================================
// 4 — Intégrité DslStore
// ===========================================================================

describe("4 — intégrité : un refus ne corrompt rien", () => {
  test("⭐ `pushAction` refusé : DSL et racine inchangés", () => {
    /*
      ⚠️ CHANGEMENT D'ATTENTE — P6.A.3-B2.

      Ce test utilisait `saveChanges` comme VÉHICULE du refus. Depuis B2,
      `saveChanges` est **accepté** : il n'y a plus de refus, donc plus rien à
      démontrer — l'invariant (« un refus ne corrompt rien ») serait perdu.

      ⚠️ **Nouveau véhicule : `runScript`.** C'est une capacité
      **définitivement interdite** — elle ne dépend d'aucune politique de
      schéma ni de liste d'événements, et le restera. Elle est donc un véhicule
      plus ROBUSTE que `saveChanges`, qui n'était qu'un refus de commodité.

      ⚠️ Ce qui est vérifié est IDENTIQUE : la publication est interrompue, le
      DSL ne bouge pas, la racine n'est pas réassignée.
    */
    const store = new DslStore(dslTableAvecQuery([]), OPTIONS);
    const avant = JSON.stringify(store.toJsonValue());
    const racine = store.getRoot();
    const oh = () => itemComp(store, "t").children.onEvent;

    try {
      oh().dispatch(
        oh().pushAction({
          name: "rowClick",
          handler: handler("runScript", { script: "alert(1)" }),
        })
      );
    } catch {
      /* attendu */
    }

    expect(JSON.stringify(store.toJsonValue())).toBe(avant);
    expect(store.getRoot()).toBe(racine);
    // Aucune publication d'un handler interdit
    expect(JSON.stringify(store.toJsonValue())).not.toContain("runScript");
  });

  test("⭐ une action valide reste possible après un refus", () => {
    /*
      ⚠️ CHANGEMENT D'ATTENTE — P6.A.3-B2 : le refus était provoqué par
      `saveChanges` (désormais accepté). Il l'est par `runScript`, et le compte
      de handlers reste **1** — un seul push a réellement publié.
    */
    const store = new DslStore(dslTableAvecQuery([]), OPTIONS);
    const oh = () => itemComp(store, "t").children.onEvent;
    try {
      oh().dispatch(
        oh().pushAction({
          name: "rowClick",
          handler: handler("runScript", { script: "alert(1)" }),
        })
      );
    } catch {
      /* attendu */
    }
    // ⚠️ Le store ne doit PAS être bloqué (protections P0).
    expect(() =>
      oh().dispatch(oh().pushAction({ name: "rowClick", handler: handler(MESSAGE[0], MESSAGE[1]) }))
    ).not.toThrow();
    expect(onEventSer(store, "t")).toHaveLength(1);
  });

  test("⭐ le DSL reste rechargeable après un refus", () => {
    /*
      ⚠️ CHANGEMENT D'ATTENTE — P6.A.3-B2 : le refus était provoqué par
      `cancelChanges` (désormais accepté). Reporté sur `runScript` — l'invariant
      vérifié (« un refus n'a rien corrompu ») est inchangé.
    */
    const store = new DslStore(dslTableAvecQuery([]), OPTIONS);
    const oh = () => itemComp(store, "t").children.onEvent;
    try {
      oh().dispatch(
        oh().pushAction({
          name: "rowClick",
          handler: handler("runScript", { script: "alert(1)" }),
        })
      );
    } catch {
      /* attendu */
    }
    expect(() => new DslStore(store.toJsonValue() as any, OPTIONS)).not.toThrow();

    /*
      ⚠️ Recharger SANS options refuse `queries` — c'est voulu (`checkQueries`
      exige `allowQueriesIn`). On vérifie donc le cas sans options sur un DSL
      **sans** queries : le point est que le refus n'a rien corrompu.
    */
    const sansQueries = new DslStore(dslAvec("table"), OPTIONS).toJsonValue() as any;
    delete sansQueries.queries;
    delete sansQueries.tempStates;
    expect(() => new DslStore(sansQueries, {})).not.toThrow();
  });
});

// ===========================================================================
// 5 — Compatibilité
// ===========================================================================

describe("5 — compatibilité", () => {
  test("Input : les 4 événements restent autorisés", () => {
    for (const ev of ["change", "focus", "blur", "submit"]) {
      expect(
        () => new DslStore(dslAvec("input", onEvent(ev, MESSAGE[0], MESSAGE[1])), OPTIONS)
      ).not.toThrow();
    }
  });

  test("Button : les 2 événements restent autorisés", () => {
    for (const ev of ["click", "doubleClick"]) {
      expect(
        () => new DslStore(dslAvec("button", onEvent(ev, MESSAGE[0], MESSAGE[1])), OPTIONS)
      ).not.toThrow();
    }
  });

  test("⚠️ un événement d'Input reste refusé sur une Table", () => {
    // ⚠️ La liste est PAR TYPE : pas de fuite entre composants.
    expect(
      () => new DslStore(dslTableAvecQuery(onEvent("submit", MESSAGE[0], MESSAGE[1])), OPTIONS)
    ).toThrow(/submit/);
  });

  test("⚠️ un événement de Table reste refusé sur un Select", () => {
    expect(
      () => new DslStore(dslAvec("select", onEvent("rowClick", MESSAGE[0], MESSAGE[1])), OPTIONS)
    ).toThrow(/rowClick/);
  });

  test("Table avec GristQuery : la query reste lisible", () => {
    const store = new DslStore(
      dslTableAvecQuery(onEvent("rowClick", EXECUTE_QUERY[0], EXECUTE_QUERY[1])),
      OPTIONS
    );
    const ser = store.toJsonValue() as any;
    expect(ser.queries[0].name).toBe("charge");
  });

  test("Select avec options natives : inchangé", () => {
    const dsl = {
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
              onEvent: onEvent("change", MESSAGE[0], MESSAGE[1]),
            },
          },
        },
      },
    } as any;
    const store = new DslStore(dsl, OPTIONS);
    const ser = store.toJsonValue() as any;
    expect(ser.ui.items.s.comp.options.manual.manual).toHaveLength(1);
    expect(ser.ui.items.s.comp.onEvent[0].name).toBe("change");
  });

  test("Temporary States : `setTempState` fonctionne via un événement Table", () => {
    const dsl = dslTableAvecQuery(
      onEvent("rowClick", SET_TEMP_STATE[0], SET_TEMP_STATE[1])
    );
    const store = new DslStore(dsl, OPTIONS);
    const ser = onEventSer(store, "t");
    expect(ser[0].handler.comp.params).toHaveLength(1);
    expect(ser[0].handler.comp.params[0].comp).toBe("99");
  });

  test("⚠️ la pagination n'est pas affectée par ce lot", () => {
    // Les 3 booléens ajoutés en D.3.A restent fonctionnels.
    const dsl = {
      ui: {
        layout: { t: { i: "t", x: 0, y: 0, w: 12, h: 40 } },
        items: {
          t: {
            compType: "table",
            name: "t",
            comp: { pagination: { showSizeChanger: true }, onEvent: onEvent("pageChange", MESSAGE[0], MESSAGE[1]) },
          },
        },
      },
    } as any;
    const store = new DslStore(dsl, OPTIONS);
    const ser = store.toJsonValue() as any;
    expect(ser.ui.items.t.comp.pagination.showSizeChanger).toBe(true);
    expect(ser.ui.items.t.comp.onEvent[0].name).toBe("pageChange");
  });
});
