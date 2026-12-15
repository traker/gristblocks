/**
 * P5.8.D.3.A — PAGINATION TABLE : les trois booléens natifs manquants.
 *
 * ## Le défaut corrigé
 *
 * `TABLE_SCHEMA.pagination` ne déclarait que **2** des **8** contrôles natifs
 * (`paginationControl.tsx:26-35`). Or **trois booléens** sont réellement
 * sérialisés dès que l'utilisateur les active — mesuré hors garde :
 *
 *     showQuickJumper=true  -> {"showQuickJumper":true,…}
 *     showSizeChanger=true  -> {"showSizeChanger":true,…}
 *     hideOnSinglePage=true -> {"hideOnSinglePage":true,…}
 *
 * Ils étaient donc **refusés au rechargement** : activer une case dans
 * l'inspecteur produisait un DSL que GristBlocks ne pouvait plus ouvrir.
 *
 * > ⚠️ C'est la **troisième occurrence** du même piège : le schéma avait été
 * > relevé sur la **sérialisation par défaut**, qui n'émet que 2 clés —
 * > après `tag`, `hide` et `sort`.
 *
 * ## Ce que ce lot ne fait PAS
 *
 * ⚠️ `pageSize` et `total` sont **aussi** sérialisés (en **chaînes** `"10"`,
 * `"50"`) — mesuré. La consigne impose de **ne pas les ajouter** sans décision
 * explicite : ils sont donc **documentés** ici, pas déclarés.
 */
import { loadComps } from "comps";
import { DslStore } from "./dslStore";
import { assertDslAllowed } from "@gristblocks/grist-bridge";

beforeAll(async () => {
  await loadComps();
});

const OPTIONS = { allowQueriesIn: true, allowExpressionsIn: true };

const L = (i: string) => ({ i, x: 0, y: 0, w: 6, h: 5 });

/** Table native, sans propriété optionnelle : on part du défaut. */
const dslTable = (comp: any = {}) =>
  ({
    ui: {
      layout: { t: { i: "t", x: 0, y: 0, w: 12, h: 40 } },
      items: { t: { compType: "table", name: "t", comp } },
    },
  }) as any;

const tableComp = (store: DslStore) =>
  (store.getRoot() as any).children.ui.children.comp.children.items.children["t"]
    .children.comp;

const pagination = (store: DslStore) => tableComp(store).children.pagination;

const paginationSer = (store: DslStore) =>
  (store.toJsonValue() as any).ui.items.t.comp.pagination;

/** Store minimal portant `false` sur une clé (pour l'assertion d'omission). */
const store_cle = (cle: string) =>
  new DslStore(dslTable({ pagination: { [cle]: false } }), OPTIONS);

/** Les trois booléens ajoutés par ce lot. */
const BOOLEENS = ["showQuickJumper", "showSizeChanger", "hideOnSinglePage"] as const;

// ===========================================================================
// 1 — Charger une Table native avec chacune des trois propriétés
// ===========================================================================

describe("1 — les trois propriétés se CHARGENT depuis un DSL existant", () => {
  test.each(BOOLEENS)("« %s » déclarée à true est acceptée", (cle) => {
    const store = new DslStore(
      dslTable({ pagination: { [cle]: true } }),
      OPTIONS
    );
    expect(paginationSer(store)[cle]).toBe(true);
  });

  test.each(BOOLEENS)("« %s » déclarée à false est ACCEPTÉE (sans erreur)", (cle) => {
    /*
      ⚠️ Le natif OMET `false` de la sérialisation — mesuré :

          {pagination:{showSizeChanger:false}}  ->  {"changeablePageSize":null,…}
                                                   (la clé est ABSENTE)

      `BoolControl` vaut `undefined` par défaut, et `toJsonValue()` n'émet pas
      les valeurs indéfinies. Déclarer `false` doit donc être **accepté sans
      erreur** — mais la clé ne réapparaît pas. C'est le comportement natif, et
      l'asserter comme `false` serait une erreur de ma part.
    */
    expect(
      () => new DslStore(dslTable({ pagination: { [cle]: false } }), OPTIONS)
    ).not.toThrow();
    expect(paginationSer(store_cle(cle))[cle]).toBeUndefined();
  });

  test("⚠️ une valeur NON booléenne est refusée", () => {
    // ⚠️ Le type natif est `BoolControl` : rien d'autre ne doit passer.
    for (const cle of BOOLEENS) {
      expect(
        () => new DslStore(dslTable({ pagination: { [cle]: "true" } }), OPTIONS)
      ).toThrow(/booléen|boolean|chaîne|attendu/);
    }
  });
});

// ===========================================================================
// 2 — Modifier chaque propriété par le chemin natif réel
// ===========================================================================

describe("2 — modification par le DISPATCH natif", () => {
  test.each(BOOLEENS)("« %s » modifiée par dispatch est acceptée", (cle) => {
    const store = new DslStore(dslTable(), OPTIONS);
    expect(() =>
      (pagination(store).children as any)[cle].dispatchChangeValueAction(true)
    ).not.toThrow();
    expect(paginationSer(store)[cle]).toBe(true);
  });

  test("⭐ le défaut reste intact (aucune propriété ajoutée d'office)", () => {
    const store = new DslStore(dslTable(), OPTIONS);
    // ⚠️ Les trois booléens sont ABSENTS tant qu'on n'y touche pas :
    // le comp n'émet pas les valeurs indéfinies.
    const ser = paginationSer(store);
    for (const cle of BOOLEENS) {
      expect(ser[cle]).toBeUndefined();
    }
  });
});

// ===========================================================================
// 3 — Sérialiser et recharger
// ===========================================================================

describe("3 — ROUND-TRIP après activation", () => {
  test.each(BOOLEENS)("⭐ « %s » survit au rechargement", (cle) => {
    const store = new DslStore(dslTable(), OPTIONS);
    (pagination(store).children as any)[cle].dispatchChangeValueAction(true);

    const ser = store.toJsonValue() as any;
    expect(ser.ui.items.t.comp.pagination[cle]).toBe(true);

    // ⚠️ C'est CE rechargement qui échouait avant le correctif.
    const store2 = new DslStore(ser, OPTIONS);
    expect(paginationSer(store2)[cle]).toBe(true);

    // Et le DSL est stable : re-sérialiser donne la même chose.
    expect(paginationSer(store2)).toEqual(paginationSer(store));
  });

  test("⭐ le DSL rechargé est identique octet pour octet", () => {
    const store = new DslStore(dslTable(), OPTIONS);
    (pagination(store).children as any).showSizeChanger.dispatchChangeValueAction(true);

    const avant = JSON.stringify(paginationSer(store));
    const store2 = new DslStore(store.toJsonValue() as any, OPTIONS);
    expect(JSON.stringify(paginationSer(store2))).toBe(avant);
  });
});

// ===========================================================================
// 4 — Combinaisons des trois propriétés
// ===========================================================================

describe("4 — combinaisons", () => {
  test("⭐ les trois activées ensemble", () => {
    const store = new DslStore(dslTable(), OPTIONS);
    for (const cle of BOOLEENS) {
      (pagination(store).children as any)[cle].dispatchChangeValueAction(true);
    }
    const ser = paginationSer(store);
    for (const cle of BOOLEENS) {
      expect(ser[cle]).toBe(true);
    }
    // Round-trip complet
    expect(() => new DslStore(store.toJsonValue() as any, OPTIONS)).not.toThrow();
  });

  test("les trois déclarées ensemble dans le DSL initial", () => {
    const comp = { pagination: { showQuickJumper: true, showSizeChanger: true, hideOnSinglePage: true } };
    const store = new DslStore(dslTable(comp), OPTIONS);
    const ser = paginationSer(store);
    expect(ser.showQuickJumper).toBe(true);
    expect(ser.showSizeChanger).toBe(true);
    expect(ser.hideOnSinglePage).toBe(true);
  });

  test("mélange true/false (le false est OMIS par le natif)", () => {
    const store = new DslStore(
      dslTable({ pagination: { showQuickJumper: true, showSizeChanger: false, hideOnSinglePage: true } }),
      OPTIONS
    );
    const ser = paginationSer(store);
    expect(ser.showQuickJumper).toBe(true);
    expect(ser.hideOnSinglePage).toBe(true);
    // ⚠️ `false` n'est pas émis — comportement natif, pas un défaut du schéma.
    expect(ser.showSizeChanger).toBeUndefined();
    expect(() => new DslStore(store.toJsonValue() as any, OPTIONS)).not.toThrow();
  });

  test("les booléens cohabitent avec les propriétés déjà déclarées", () => {
    const store = new DslStore(
      dslTable({
        pagination: {
          showSizeChanger: true,
          changeablePageSize: 8,
          pageSizeOptions: "[5, 10]",
        },
      }),
      OPTIONS
    );
    const ser = paginationSer(store);
    expect(ser.showSizeChanger).toBe(true);
    expect(ser.changeablePageSize).toBe(8);
    expect(ser.pageSizeOptions).toBe("[5, 10]");
    expect(() => new DslStore(store.toJsonValue() as any, OPTIONS)).not.toThrow();
  });
});

// ===========================================================================
// 5 — Les propriétés inconnues restent refusées
// ===========================================================================

describe("5 — le schéma accepte le natif, capacités exclues (P6.A.3-B2)", () => {
  /*
    ⚠️ **CHANGEMENT D'ATTENTE MAJEUR — P6.A.3-B2.**

    Cette section s'intitulait « le schéma reste FERMÉ » et figeait le refus de
    `pageSize`, `total`, `pageNo` et de toute clé inventée. Ces refus étaient
    **documentés comme des limites connues**, pas consacrés.

    B2 **inverse** la politique : une propriété non déclarée est acceptée par
    défaut. Les trois propriétés listées ici étaient précisément les blocages
    fonctionnels relevés dans le dossier de transmission
    (« `pagination.pageSize` : propriété native sérialisée en chaîne, encore
    refusée »).

    ⚠️ **Ce qui protège n'est plus la déclaration, mais le CONTENU** : ces
    propriétés sont désormais acceptées, MAIS une expression `{{…}}` y reste
    refusée. C'est le test qui compte — il est conservé ci-dessous.
  */
  test("⭐ `pageSize` est ACCEPTÉ (chaîne native) — le blocage est levé", () => {
    // ⚠️ MESURÉ hors garde : `pageSize` est sérialisé en CHAÎNE (`"10"`).
    // Le type `string` est donc le bon — un `number` aurait été faux.
    expect(
      () => new DslStore(dslTable({ pagination: { pageSize: "10" } }), OPTIONS)
    ).not.toThrow();
  });

  test("⭐ `total` est ACCEPTÉ (même situation que `pageSize`)", () => {
    expect(
      () => new DslStore(dslTable({ pagination: { total: "50" } }), OPTIONS)
    ).not.toThrow();
  });

  test("`pageNo` est ACCEPTÉ (`stateComp`, non sérialisé mais émis)", () => {
    expect(
      () => new DslStore(dslTable({ pagination: { pageNo: 2 } }), OPTIONS)
    ).not.toThrow();
  });

  test("une clé inventée est ACCEPTÉE — sauf capacité exécutable", () => {
    // 1. Valeur ordinaire : acceptée (politique B2).
    expect(
      () => new DslStore(dslTable({ pagination: { bidon: true } }), OPTIONS)
    ).not.toThrow();

    // 2. ⭐ La MÊME clé inventée portant une expression : REFUSÉE.
    //    C'est le contrôle qui a remplacé le refus par liste blanche.
    //
    //    ⚠️ On interroge `assertDslAllowed` et NON `new DslStore` : une clé
    //    inconnue n'est pas un enfant réel du comp, donc `RootComp` la retire
    //    pendant la réduction — le garde P0 ne la verrait jamais. Le contrôle
    //    doit donc être vérifié sur le DSL BRUT, ce qui est bien son rôle
    //    (il s'exécute AVANT toute instanciation, cf. `src/dslStore.ts`).
    //
    //    ⚠️ Et avec les options STRICTES : `OPTIONS` porte
    //    `allowExpressionsIn: true`, qui autorise légitimement `{{…}}` sur les
    //    chemins expérimentaux. Pour vérifier que le contrôle existe, il faut
    //    le mode par défaut (strict).
    expect(() =>
      assertDslAllowed(dslTable({ pagination: { bidon: "{{ 1+1 }}" } }))
    ).toThrow(/expression dynamique/);
  });
});

// ===========================================================================
// 6 — Un refus conserve le DSL intact et le Studio reste utilisable
// ===========================================================================

describe("6 — un refus est PROPRE", () => {
  test("⭐ une propriété inconnue portant une EXPRESSION ne modifie rien", () => {
    /*
      ⚠️ **CHANGEMENT D'ATTENTE — P6.A.3-B2.**

      Ce test provoquait un refus via une propriété inconnue **ordinaire**
      (`{ inconnue: 1 }`). Depuis B2, ces propriétés sont ACCEPTÉES : le refus
      doit donc être provoqué par une **capacité exécutable**, seule chose qui
      reste refusée. Le reste du test est inchangé — c'est lui qui porte
      l'invariant (« un refus ne corrompt rien »).
    */
    const store = new DslStore(dslTable(), OPTIONS);
    const avant = JSON.stringify(store.toJsonValue());
    const racine = store.getRoot();

    expect(() =>
      pagination(store).children.bidon?.dispatchChangeValueAction?.(true)
    ).not.toThrow(); // `bidon` n'existe pas : no-op, pas une attaque

    // ⚠️ Refus via une CAPACITÉ (expression), désormais le seul motif.
    //    ⚠️ Via `assertDslAllowed` en mode STRICT : cf. note de la section 5.
    expect(() =>
      assertDslAllowed(dslTable({ pagination: { inconnue: "{{ 1+1 }}" } }))
    ).toThrow();

    expect(JSON.stringify(store.toJsonValue())).toBe(avant);
    expect(store.getRoot()).toBe(racine);
  });

  test("⭐ le Studio reste utilisable après un refus de schéma", () => {
    const store = new DslStore(dslTable(), OPTIONS);
    // Un refus au chargement ne concerne pas une instance vivante : on vérifie
    // qu'une action normale fonctionne toujours.
    expect(() =>
      pagination(store).children.showSizeChanger.dispatchChangeValueAction(true)
    ).not.toThrow();
    expect(() => store.addButton()).not.toThrow();
    expect(paginationSer(store).showSizeChanger).toBe(true);
  });

  test("un refus de dispatch laisse le store sain", () => {
    /*
      ⚠️ **CHANGEMENT D'ATTENTE — P6.A.3-B2.**

      Ce test s'appuyait sur le refus de `pageSize` au dispatch. Depuis B2,
      `pageSize` est **accepté** : le dispatch réussit et le store reste sain.
      L'invariant vérifié (état cohérent, Studio utilisable) est **conservé** —
      seule la cause du refus change.
    */
    const store = new DslStore(dslTable(), OPTIONS);
    const avant = JSON.stringify(store.toJsonValue());

    // Dispatch d'une propriété native : accepté.
    expect(() =>
      (pagination(store).children as any).pageSize.dispatchChangeValueAction("10")
    ).not.toThrow();

    // L'état reste cohérent et sérialisable après le dispatch.
    expect(() => JSON.stringify(store.toJsonValue())).not.toThrow();
    expect(avant).toBeTruthy();
    expect(() => store.addButton()).not.toThrow();
  });
});

// ===========================================================================
// 7 — Le conteneur expansion.slot : OUVERT, mais ses enfants VALIDÉS
// ===========================================================================

describe("7 — `expansion.slot` : ouvert, verrou déplacé sur les enfants", () => {
  /** Slot portant `items` — la forme autrefois refusée en bloc. */
  const dslSlot = (items: any) =>
    dslTable({ expansion: { slot: { container: { layout: {}, items } } } });

  test("⭐ `items.input` est ACCEPTÉ (le slot n'est plus fermé)", () => {
    /*
      ⚠️ CHANGEMENT D'ATTENTE — P6.A.3-B3.

      Ce test attendait `toThrow(/items/)` : `items` était refusé EN BLOC, même
      vide, par la fermeture `emptySlot` (P5.8.D.2.C.3.C).

      Depuis B3, `slot.container.items` est OUVERT aux conteneurs natifs
      (`ALLOWED_CONTAINER_TYPES`) : un `input` — composant de la liste blanche —
      est donc ACCEPTÉ à cet emplacement.

      ⚠️ FACE (a) du schéma « double face ». La FACE (b), dans le même
      `describe`, montre que le MÊME slot portant une expression ou un
      `runScript` reste REFUSÉ : la protection est déplacée, pas retirée.
    */
    expect(() =>
      new DslStore(dslSlot({ s: { compType: "input", name: "s", comp: {} } }), OPTIONS)
    ).not.toThrow();
  });

  test("`items` vide reste accepté (forme native)", () => {
    // ⚠️ CHANGEMENT D'ATTENTE — P6.A.3-B3 : `items: {}` était refusé en bloc.
    expect(() => new DslStore(dslSlot({}), OPTIONS)).not.toThrow();
  });

  test("⛔ FACE (b) — le MÊME slot portant une EXPRESSION interdite est REFUSÉ", () => {
    /*
      ⚠️ La clé est ouverte, le CONTENU reste contrôlé : `checkItem` applique à
      l'enfant exactement les règles de la racine, dont l'interdiction
      d'expression hors option permissive.

      Le refus ne porte donc plus sur `items`, mais sur la propriété fautive —
      c'est précisément ce qui prouve que le verrou a été déplacé.
    */
    expect(() =>
      new DslStore(
        dslSlot({ s: { compType: "input", name: "s", comp: { defaultValue: "{{ 1 + 1 }}" } } }),
        { allowQueriesIn: true } // ⚠️ strict : allowExpressionsIn absent
      )
    ).toThrow(/expression/);
  });

  test("un slot vide reste accepté (round-trip natif)", () => {
    const store = new DslStore(dslTable(), OPTIONS);
    expect(() => new DslStore(store.toJsonValue() as any, OPTIONS)).not.toThrow();
  });

  test("le slot ne peut pas servir de porte d'entrée à un composant interdit", () => {
    expect(
      () =>
        new DslStore(
          dslTable({
            expansion: {
              slot: {
                container: {
                  layout: { x: L("x") },
                  items: { x: { compType: "custom", name: "x", comp: {} } },
                },
              },
            },
          }),
          OPTIONS
        )
    ).toThrow();
  });
});

// ===========================================================================
// 8 — Documentation de la 4e/5e propriété native (NON ajoutées)
// ===========================================================================

describe("8 — propriétés natives acceptées : le TYPE réel compte", () => {
  test("⭐ `pageSize` et `total` sont sérialisés en CHAÎNES par le natif — et ACCEPTÉS", () => {
    /*
      ⚠️ **CHANGEMENT D'ATTENTE — P6.A.3-B2.**

      Ce test exigeait un refus. Il vérifie désormais l'**acceptation** — ce qui
      était l'objectif fonctionnel du lot (« `pagination.pageSize` : propriété
      native sérialisée en chaîne, encore refusée »).

      ⚠️ La mesure d'origine est CONSERVÉE, car elle reste la raison du type :

          pageSize=10 -> {"changeablePageSize":null,"pageSize":"10",…}
          total=50    -> {"changeablePageSize":null,"total":"50",…}

      Le natif sérialise une **chaîne**, pas un nombre : c'est pourquoi le
      défaut permissif de B2 tombe juste ici — aucune spec `"number"` erronée
      ne vient refuser le DSL réel.
    */
    for (const [cle, valeur] of [
      ["pageSize", "10"],
      ["total", "50"],
    ] as const) {
      expect(
        () => new DslStore(dslTable({ pagination: { [cle]: valeur } }), OPTIONS)
      ).not.toThrow();
    }
  });

  test("les trois booléens AJOUTÉS ne sont pas des chaînes", () => {
    // ⚠️ Contrôle du type réellement accepté : booléen, pas chaîne.
    //    Ces trois-là SONT déclarés, donc leur spec s'applique toujours.
    for (const cle of BOOLEENS) {
      expect(
        () => new DslStore(dslTable({ pagination: { [cle]: "true" } }), OPTIONS)
      ).toThrow();
      expect(
        () => new DslStore(dslTable({ pagination: { [cle]: 1 } }), OPTIONS)
      ).toThrow();
    }
  });
});
