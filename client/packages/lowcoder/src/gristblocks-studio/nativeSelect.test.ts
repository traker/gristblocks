/**
 * GristBlocks — P5.8.D.2.C.4.B : Select natif alimenté par une Query Grist.
 *
 * ## Ce que ce fichier prouve
 *
 *     Grist (docApi, fictif) → GristQuery → {{chargerContacts.data}}
 *                           → options.mapData → Select natif
 *
 * Aucun moteur de mapping : `options.mapData` est le mécanisme **natif**
 * (`optionsControl.tsx:274-301`), qui expose `withContext(["item","i"])`.
 *
 * ## ⚠️ Le piège que ces tests doivent attraper
 *
 * Le défaut du Select sérialise `mapData: { data: "[]" }` **sans** le mappage.
 * Les branches `manual` et `mapData` **coexistent** : `manual` reste sérialisé
 * même quand `optionType` vaut `"map"` (mesuré en C.4.A).
 *
 * C'est la configuration qui a produit **trois bugs** en C.3.B/C.3.C (`tag`,
 * `hide`, `sort`) : une spec validée sur le seul défaut refuse l'usage réel.
 * Le test **T3** existe pour ça.
 */
import { loadComps } from "comps";
import { DslStore } from "./dslStore";
import { RootComp } from "comps/comps/rootComp";
import { evalAndReduceWithExposing } from "comps/utils";
import { deferAction, executeQueryAction } from "lowcoder-core";
import { __resetGristSubscriptionForTests } from "@gristblocks/grist-bridge";

beforeAll(async () => {
  await loadComps();
});

afterEach(() => {
  delete (globalThis as any).grist;
  __resetGristSubscriptionForTests();
});

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

const L = (i: string, y = 0) => ({ i, x: 0, y, w: 6, h: 5 });

const OPTIONS = { allowQueriesIn: true, allowExpressionsIn: true } as const;

/** DSL minimal d'un Select, avec un `comp` donné. */
const dslSelect = (comp: any) => ({
  ui: {
    layout: { s: L("s") },
    items: { s: { compType: "select", name: "s", comp } },
  },
});

/** Le comp Select dans un store. */
const selectComp = (store: DslStore): any =>
  (store.getRoot() as any).children.ui.children.comp.children.items.children["s"].children.comp;

/** Racine construite SANS le garde — pour observer le natif. */
const rootSansGarde = (dsl: any) =>
  evalAndReduceWithExposing(new RootComp({ value: dsl, dispatch: () => {} } as any) as any);

const optionsDe = (root: any): any =>
  (root as any).children.ui.children.comp.children.items.children["s"].children.comp.children.options;

// ---------------------------------------------------------------------------
// Fixtures NATIVES — mesurées en C.4.A
// ---------------------------------------------------------------------------

/**
 * F1 — défaut natif (`comp: {}`).
 *
 * ⚠️ `mapData` est présent mais **vide** : `{ data: "[]" }`, sans `mapData`.
 */
const F1 = {
  optionType: "manual",
  manual: {
    manual: [
      { value: "1", label: "Option 1" },
      { value: "2", label: "Option 2" },
    ],
  },
  mapData: { data: "[]" },
};

/**
 * F2 — mode `map` sur une Query Grist.
 *
 * ⚠️ **Les DEUX branches coexistent** : `manual` reste sérialisé. C'est le
 * point que la spec doit accepter sans le conditionner à `optionType`.
 */
const F2 = {
  optionType: "map",
  manual: {
    manual: [
      { value: "1", label: "Option 1" },
      { value: "2", label: "Option 2" },
    ],
  },
  mapData: {
    data: "{{ chargerContacts.data }}",
    mapData: { value: "{{ item.nom }}", label: "{{ item.nom }}" },
  },
};

/** DSL complet : Select mappé + Query Grist. */
const dslSelectQuery = (options: any, table = "Contacts") =>
  ({
    ui: {
      layout: { s: L("s") },
      items: { s: { compType: "select", name: "s", comp: { options } } },
    },
    queries: [
      {
        compType: "grist",
        comp: { table },
        id: "q1",
        name: "chargerContacts",
        order: 1,
        triggerType: "manual",
      },
    ],
  } as any);

/** SDK Grist FICTIF, lecture seule. */
function installerSdk(reponses: Record<string, Record<string, unknown>[]>) {
  const recu: string[] = [];
  const ecritures: string[] = [];
  (globalThis as any).window = globalThis;
  (globalThis as any).grist = {
    ready: async () => {},
    getSelectedTableId: () => "Contacts",
    docApi: {
      listTables: async () => Object.keys(reponses),
      fetchTable: async (t: string) => {
        recu.push("fetchTable:" + t);
        if (t.startsWith("_grist")) return {};
        const rows = reponses[t] ?? [];
        const cols: Record<string, unknown[]> = { id: rows.map((_, i) => i + 1) };
        for (const r of rows) for (const k of Object.keys(r)) (cols[k] ??= []).push(r[k]);
        return cols;
      },
      applyUserActions: async () => { ecritures.push("applyUserActions"); return {}; },
      addRecords: async () => { ecritures.push("addRecords"); return {}; },
      updateRecords: async () => { ecritures.push("updateRecords"); return {}; },
      removeRecords: async () => { ecritures.push("removeRecords"); return {}; },
    },
    onRecords: () => { recu.push("onRecords"); return undefined; },
  };
  return { recu, ecritures };
}

/**
 * ⚠️ Exécute la Query par le CHEMIN NATIF et RÉÉVALUE la racine.
 *
 * `getTypeSafeView()` seul **ne peuple pas** `query.data` (mesuré en C.4.A :
 * reste `null`). Seul `executeQueryAction` suivi d'une réévaluation expose
 * les données — c'est la voie que le store emprunte réellement.
 */
async function executerEtReevaluer(store: DslStore) {
  const q: any = (store.getRoot() as any).children.queries.children["0"];
  q.dispatch(deferAction(executeQueryAction({})));
  await new Promise((r) => setTimeout(r, 150));
}

// ===========================================================================
// T1 — Select natif par défaut
// ===========================================================================

describe("T1 — Select natif par défaut", () => {
  test("`comp: {}` s'instancie", () => {
    const store = new DslStore(dslSelect({}) as any, OPTIONS);
    expect(selectComp(store)).toBeTruthy();
    // Les 21 propriétés natives sont présentes (inventaire C.4.A).
    const json = selectComp(store).toJsonValue() as any;
    // ⚠️ On vérifie les clés RÉELLEMENT sérialisées par le défaut (mesuré) :
    // `toJsonValue()` omet les valeurs indéfinies — leçon de `hide`/`sort`.
    for (const cle of ["options", "value", "defaultValue", "label", "showSearch"]) {
      expect(json[cle]).toBeDefined();
    }
  });

  test("le défaut F1 est accepté et rechargé", () => {
    const s1 = new DslStore(dslSelect({ options: F1 }) as any, OPTIONS);
    const ser = s1.toJsonValue() as any;
    expect(ser.ui.items.s.comp.options.optionType).toBe("manual");
    expect(() => new DslStore(ser, OPTIONS)).not.toThrow();
  });
});

// ===========================================================================
// T2 — Options manuelles
// ===========================================================================

describe("T2 — options manuelles", () => {
  test("trois options manuelles sont acceptées", () => {
    const options = {
      optionType: "manual",
      manual: {
        manual: [
          { value: "a", label: "A" },
          { value: "b", label: "B" },
          { value: "c", label: "C" },
        ],
      },
      mapData: { data: "[]" },
    };
    expect(() => new DslStore(dslSelect({ options }) as any, OPTIONS)).not.toThrow();
  });

  test("une option porte value/label et les drapeaux natifs", () => {
    const options = {
      optionType: "manual",
      manual: { manual: [{ value: "a", label: "A", disabled: false, hidden: false }] },
      mapData: { data: "[]" },
    };
    expect(() => new DslStore(dslSelect({ options }) as any, OPTIONS)).not.toThrow();
  });
});

// ===========================================================================
// T3 — ⭐ ROUND-TRIP du mode `map`, branches simultanées
// ===========================================================================

describe("T3 — round-trip du mode `map`", () => {
  test("⭐ T3a — sérialisation native : les DEUX branches sont conservées", () => {
    /*
      ⚠️ Le point central : `manual` reste sérialisé même en mode `map`.
      Une spec qui n'accepterait que la branche du `optionType` courant
      échouerait ici — c'est le bug `sort`/`hide` transposé.
    */
    const store = new DslStore(dslSelect({ options: F2 }) as any, OPTIONS);
    const ser = selectComp(store).toJsonValue() as any;
    expect(ser.options.optionType).toBe("map");
    expect(ser.options.manual.manual).toHaveLength(2);          // ← branche manual
    expect(ser.options.mapData.data).toBe("{{ chargerContacts.data }}");  // ← branche map
    expect(ser.options.mapData.mapData.value).toBe("{{ item.nom }}");
  });

  test("⭐ T3b — le garde ACCEPTE le DSL sérialisé (rechargement)", () => {
    const s1 = new DslStore(dslSelect({ options: F2 }) as any, OPTIONS);
    const ser = s1.toJsonValue() as any;
    // ⚠️ Le round-trip réel : relire ce qu'on vient d'écrire.
    expect(() => new DslStore(ser, OPTIONS)).not.toThrow();
  });

  test("⭐ T3c — `optionType: \"map\"` est CONSERVÉ après rechargement", () => {
    const s1 = new DslStore(dslSelect({ options: F2 }) as any, OPTIONS);
    const s2 = new DslStore(s1.toJsonValue() as any, OPTIONS);
    expect(selectComp(s2).children.options.children.optionType.getView()).toBe("map");
  });

  test("⭐ T3d — aucune propriété autorisée n'est PERDUE", () => {
    const s1 = new DslStore(dslSelect({ options: F2 }) as any, OPTIONS);
    const avant = JSON.stringify(selectComp(s1).toJsonValue());
    const s2 = new DslStore(s1.toJsonValue() as any, OPTIONS);
    const apres = JSON.stringify(selectComp(s2).toJsonValue());
    expect(apres).toBe(avant);
  });

  test("T3e — round-trip STRUCTUREL vérifié hors garde", () => {
    // Confirme que le natif lui-même ne perd rien (indépendant du garde).
    const r1 = rootSansGarde(dslSelect({ options: F2 }));
    const avant = JSON.stringify(optionsDe(r1).toJsonValue());
    const r2 = rootSansGarde((r1 as any).toJsonValue());
    const apres = JSON.stringify(optionsDe(r2).toJsonValue());
    expect(apres).toBe(avant);
    expect(optionsDe(r2).children.optionType.getView()).toBe("map");
  });
});

// ===========================================================================
// T4 — Query Grist → options natives
// ===========================================================================

describe("T4 — Query Grist alimente les options", () => {
  test("⭐ les lignes Grist deviennent des options (exécution RÉELLE)", async () => {
    const { recu } = installerSdk({
      Contacts: [{ nom: "Alice" }, { nom: "Bob" }],
    });

    // ⚠️ On utilise le chemin du store pour bénéficier de la réévaluation.
    const store = new DslStore(dslSelectQuery(F2), OPTIONS);
    await store.prime();
    await executerEtReevaluer(store);

    expect(recu).toContain("fetchTable:Contacts");

    /*
      ⚠️ On lit la racine VIVANTE du store, pas une reconstruction depuis
      `toJsonValue()` : les données de Query vivent dans la couche d'exposition
      et **ne sont pas persistées**. Reconstruire donnerait `[]` — piège mesuré.
    */
    const options = selectComp(store).children.options.getView() as any[];
    expect(options.map((o: any) => o.value)).toEqual(["Alice", "Bob"]);
    expect(options.map((o: any) => o.label)).toEqual(["Alice", "Bob"]);
  });

  test("T4b — l'expression est ÉVALUÉE, pas stockée telle quelle", async () => {
    installerSdk({ Contacts: [{ nom: "Alice" }] });
    const store = new DslStore(dslSelectQuery(F2), OPTIONS);
    await store.prime();

    // Valeur BRUTE (persistée) = l'expression…
    expect(selectComp(store).children.options.children.mapData.children.data.toJsonValue()).toBe(
      "{{ chargerContacts.data }}"
    );
    // …et les options restent vides tant que la Query n'a pas tourné.
    expect((selectComp(store).children.options.getView() as any[]).length).toBe(0);
    await executerEtReevaluer(store);
    // ⚠️ Racine VIVANTE : la Query n'est pas persistée dans le DSL.
    expect((selectComp(store).children.options.getView() as any[]).length).toBe(1);
  });
});

// ===========================================================================
// T5 — expressions : strict vs expérimental
// ===========================================================================

describe("T5 — expressions", () => {
  test("⭐ le mapping est REFUSÉ en mode strict", () => {
    expect(
      () => new DslStore(dslSelect({ options: F2 }) as any, { allowQueriesIn: true } as any)
    ).toThrow(/expression dynamique/);
  });

  test("le mapping est ACCEPTÉ en mode expérimental", () => {
    expect(() => new DslStore(dslSelect({ options: F2 }) as any, OPTIONS)).not.toThrow();
  });

  test("le défaut F1 passe dans les DEUX modes", () => {
    // Aucune expression dans le défaut : il ne doit dépendre d'aucune option.
    expect(() => new DslStore(dslSelect({ options: F1 }) as any, { allowQueriesIn: true } as any)).not.toThrow();
    expect(() => new DslStore(dslSelect({ options: F1 }) as any, OPTIONS)).not.toThrow();
  });
});

// ===========================================================================
// T5bis — ⚠️ RÉGRESSION : le mapping exige le flag expérimental
// ===========================================================================

describe("T5bis — le mapping est GATED par `allowExpressionsIn`", () => {
  /*
    ⚠️ RÉGRESSION SIGNALÉE EN NAVIGATEUR.

    Mapper `options.mapData.data` sur `{{currentTable.data}}` levait :

      options.mapData.data : expression dynamique « {{…}} » interdite

    **Ce n'est PAS un bug** : `options.mapData.data` est un chemin `comp.*`,
    donc soumis à `allowExpressionsIn`. Et `deriveGuardCapabilities`
    (`interfaceSession.ts:55-63`) ne l'accorde qu'avec le flag d'URL :

      ?gbExperimentalExpressions=1

    Sans le flag, le refus est **le comportement voulu** — c'est la politique
    d'expressions existante, que ce lot n'élargit pas.

    ⚠️ Ce test fige la frontière : si quelqu'un « corrige » un jour ce refus en
    autorisant les expressions par défaut, il échouera.
  */

  /** Le DSL exact rapporté en navigateur. */
  const dslRapport = {
    ui: {
      layout: { s: L("s") },
      items: {
        s: {
          compType: "select",
          name: "s",
          comp: {
            options: {
              optionType: "map",
              manual: { manual: [{ value: "1", label: "Option 1" }] },
              mapData: {
                data: "{{currentTable.data}}",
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
        comp: { table: "" },
        id: "currentTable",
        name: "currentTable",
        order: 0,
        triggerType: "automatic",
      },
    ],
  } as any;

  test("⚠️ SANS le flag : le mapping est REFUSÉ (comportement voulu)", () => {
    expect(() => new DslStore(dslRapport, { allowQueriesIn: true } as any)).toThrow(
      /expression dynamique/
    );
  });

  test("AVEC le flag : le mapping est ACCEPTÉ", () => {
    expect(() => new DslStore(dslRapport, OPTIONS)).not.toThrow();
  });

  test("le DÉFAUT du Select passe sans le flag (aucune expression)", () => {
    // ⚠️ Un Select non mappé doit rester utilisable en mode strict.
    const sansExpression = {
      ui: {
        layout: { s: L("s") },
        items: { s: { compType: "select", name: "s", comp: { options: F1 } } },
      },
    } as any;
    expect(() => new DslStore(sansExpression, { allowQueriesIn: true } as any)).not.toThrow();
  });
});

// ===========================================================================
// T4bis — ⭐ chaîne fonctionnelle COMPLÈTE (avec le flag)
// ===========================================================================

describe("T4bis — options, sélection et valeur exposée", () => {
  /*
    ⚠️ Le mapping exige `allowExpressionsIn` (voir T5bis et §8bis du rapport),
    soit `?gbExperimentalExpressions=1` côté Studio.
  */

  test("⭐ T4bis-1 — les options sont chargées depuis la Query", async () => {
    installerSdk({ Contacts: [{ nom: "Alice" }, { nom: "Bob" }] });
    const store = new DslStore(dslSelectQuery(F2), OPTIONS);
    await store.prime();
    await executerEtReevaluer(store);

    const options = selectComp(store).children.options.getView() as any[];
    expect(options.map((o: any) => o.value)).toEqual(["Alice", "Bob"]);
  });

  test("⭐ T4bis-2 — la sélection produit une VALEUR EXPOSÉE", async () => {
    installerSdk({ Contacts: [{ nom: "Alice" }, { nom: "Bob" }] });
    const store = new DslStore(dslSelectQuery(F2), OPTIONS);
    await store.prime();
    await executerEtReevaluer(store);

    // Sélection, comme le ferait le composant natif.
    selectComp(store).children.value.dispatchChangeValueAction("Bob");

    /*
      ⚠️ Relecture FRAÎCHE : `getRoot()` est immuable.
      ⚠️ `value.getView()` rend un WRAPPER `{value, onChange, reset}` — la
      valeur sélectionnée est dans `.value`. Ne pas confondre avec
      `exposingValues.value`, qui porte la chaîne directement.
    */
    const sel = selectComp(store);
    expect(sel.children.value.getView().value).toBe("Bob");
    // Et la valeur EXPOSÉE, telle qu'une propriété la lirait.
    expect(sel.exposingValues.value).toBe("Bob");
  });

  test("T4bis-3 — les propriétés exposées du Select sont disponibles", async () => {
    /*
      ⚠️ `value` est un `stringExposingStateControl` : il expose la sélection
      sous forme de CHAÎNE, exploitable dans une propriété ou un `tempState`.
    */
    installerSdk({ Contacts: [{ nom: "Alice" }] });
    const store = new DslStore(dslSelectQuery(F2), OPTIONS);
    await store.prime();
    const sel = selectComp(store);
    sel.children.value.dispatchChangeValueAction("Alice");
    const exposing = selectComp(store).exposingValues ?? {};
    /*
      ⚠️ Liste RELEVÉE par mesure, et non supposée : le Select expose 6 clés.
      `selectedLabel` n'en fait PAS partie (contrairement à ce que j'avais
      supposé) — c'est `value` qui porte la chaîne sélectionnée.
    */
    for (const cle of ["value", "inputValue", "invalid", "selectedIndex", "hidden", "disabled"]) {
      expect(exposing[cle]).toBeDefined();
    }
    expect(exposing.value).toBe("Alice");
  });

  test("⭐ T4bis-4 — ROUND-TRIP après CONFIGURATION du mapping", () => {
    /*
      ⚠️ On part du DÉFAUT puis on configure — c'est ce que fait l'inspecteur.
      Un test partant d'un DSL déjà mappé ne prouverait pas la même chose : le
      défaut sérialise `mapData: {data:"[]"}` **sans** mappage, et une spec
      validée sur ce seul défaut refuserait l'usage réel (leçon `hide`/`sort`).
    */
    const s1 = new DslStore(
      {
        ui: { layout: { s: L("s") }, items: { s: { compType: "select", name: "s", comp: {} } } },
        queries: [
          {
            compType: "grist",
            comp: { table: "Contacts" },
            id: "q1",
            name: "chargerContacts",
            order: 1,
            triggerType: "manual",
          },
        ],
      } as any,
      OPTIONS
    );

    // Configuration par dispatch, comme l'inspecteur natif.
    const md: any = selectComp(s1).children.options.children.mapData;
    md.children.data.dispatchChangeValueAction("{{chargerContacts.data}}");
    md.children.mapData.children.value.dispatchChangeValueAction("{{item.nom}}");
    md.children.mapData.children.label.dispatchChangeValueAction("{{item.nom}}");

    const avant = JSON.stringify(selectComp(s1).children.options.toJsonValue());

    // Rechargement.
    const s2 = new DslStore(s1.toJsonValue() as any, OPTIONS);
    const apres = JSON.stringify(selectComp(s2).children.options.toJsonValue());

    expect(apres).toBe(avant);
    expect(selectComp(s2).children.options.children.mapData.children.data.toJsonValue()).toBe(
      "{{chargerContacts.data}}"
    );
  });
});

// ===========================================================================
// T6 — propriétés inconnues et valeurs mal typées
// ===========================================================================

describe("T6 — propriétés inconnues : ACCEPTÉES si sans expression", () => {
  test("propriété inconnue du Select : acceptée sans expression, refusée avec", () => {
    /*
      ⚠️ CHANGEMENT D'ATTENTE — P6.A.3-B2.

      Ce test attendait `/inconnue/` : c'était l'ANCIENNE politique de LISTE
      BLANCHE, où toute propriété absente de `SELECT_SCHEMA` était refusée.

      ⚠️ La règle est INVERSÉE : une propriété non déclarée est ACCEPTÉE PAR
      DÉFAUT. Ce qui protège n'est plus le schéma mais le CONTENU — la valeur
      passe par `checkNoExpressionDeep`.

      On vérifie donc les DEUX faces sur la MÊME propriété inconnue :
        (a) valeur ordinaire → ACCEPTÉE ;
        (b) `{{ 1+1 }}` → REFUSÉE, SANS `allowExpressionsIn: true`.
    */
    expect(() => new DslStore(dslSelect({ cleBidon: 1 }) as any, OPTIONS)).not.toThrow();
    expect(
      () =>
        new DslStore(dslSelect({ cleBidon: "{{ 1+1 }}" }) as any, {
          allowQueriesIn: true,
        } as any)
    ).toThrow(/expression dynamique/);
  });

  test("propriété inconnue dans `options`", () => {
    const options = { ...F1, cleBidon: 1 };
    expect(() => new DslStore(dslSelect({ options }) as any, OPTIONS)).toThrow(/inconnue|non autorisée/);
  });

  test("clé inconnue dans une option", () => {
    const options = {
      optionType: "manual",
      manual: { manual: [{ value: "a", label: "A", cleBidon: 1 }] },
      mapData: { data: "[]" },
    };
    expect(() => new DslStore(dslSelect({ options }) as any, OPTIONS)).toThrow(/inconnue|non autorisée/);
  });

  test("`optionType` invalide", () => {
    const options = { ...F1, optionType: "bidon" };
    expect(() => new DslStore(dslSelect({ options }) as any, OPTIONS)).toThrow(/optionType|autoris/);
  });

  test("valeurs MAL TYPÉES", () => {
    // `showSearch` doit être un booléen.
    expect(() => new DslStore(dslSelect({ showSearch: "oui" }) as any, OPTIONS)).toThrow();
    // `allowClear` idem.
    expect(() => new DslStore(dslSelect({ allowClear: "oui" }) as any, OPTIONS)).toThrow();
    // Une option doit être un objet.
    const bad = { optionType: "manual", manual: { manual: ["pasUnObjet"] }, mapData: { data: "[]" } };
    expect(() => new DslStore(dslSelect({ options: bad }) as any, OPTIONS)).toThrow();
  });
});

// ===========================================================================
// T7 — `runScript` refusé
// ===========================================================================

describe("T7 — surfaces d'exécution refusées", () => {
  /*
    ⚠️ P6.A.3-B2 — la politique a changé, PAS l'objectif de ce groupe.

    Ce qui est refusé n'est plus « la propriété absente du schéma », mais
    « la propriété portant une expression ». Les cas ci-dessous vérifient donc
    que le refus tient toujours — sur le CONTENU.
  */
  test("⭐ `runScript` dans un `onEvent` du Select est REFUSÉ", () => {
    expect(
      () =>
        new DslStore(
          dslSelect({
            onEvent: [
              {
                name: "change",
                handler: {
                  compType: "runScript",
                  comp: { script: "alert(1)" },
                  condition: "",
                  slowdown: "debounce",
                  delay: "",
                },
              },
            ],
          }) as any,
          OPTIONS
        )
    ).toThrow();
  });

  test("⚠️ `customRule` est ACCEPTÉ sans expression, mais REFUSÉ dès qu'il en porte une", () => {
    /*
      ⚠️ CHANGEMENT D'ATTENTE — P6.A.3-B2.

      Ce test attendait `/inconnue/` : `customRule` était refusé parce qu'il
      était ABSENT de `SELECT_SCHEMA` (politique de liste blanche).

      ⚠️ Sous B2, une propriété non déclarée est acceptée — donc `customRule`
      SANS expression est désormais ACCEPTÉ. Ce qui le protège n'est plus son
      absence du schéma, mais le CONTENU.

      ⚠️ `CustomRuleControl extends StringControl` = `codeControl` : il ÉVALUE
      son contenu (audit C.4.A §7bis). Le refus qui COMPTE est donc conservé,
      et il est même renforcé : il ne dépend plus d'une déclaration de schéma
      qu'on pourrait rouvrir par inadvertance.

      ⚠️ L'assertion d'exécution n'est PAS affaiblie : elle est reformulée sur
      le discriminant réel (présence de `{{…}}`), sans `allowExpressionsIn`.
    */
    // (a) Sans expression : accepté (nouvelle politique).
    expect(() => new DslStore(dslSelect({ customRule: "regle statique" }) as any, OPTIONS)).not.toThrow();

    // (b) ⚠️ AVEC expression : TOUJOURS refusé — et SANS option permissive.
    expect(
      () =>
        new DslStore(dslSelect({ customRule: "{{ 1 }}" }) as any, {
          allowQueriesIn: true,
        } as any)
    ).toThrow(/expression dynamique/);
  });

  test("⚠️ `viewRef` est ACCEPTÉ s'il est vide (jamais persisté)", () => {
    /*
      ⚠️ CHANGEMENT D'ATTENTE — P6.A.3-B2.

      Ce test attendait `/inconnue/` : `viewRef` était refusé comme propriété
      non déclarée.

      ⚠️ Sous B2, une propriété non déclarée est acceptée si son contenu est
      inerte. `viewRef` a `NO_PERSISTENCE = true` et `toJsonValue()` rend `{}`
      (audit C.4.A §7ter) : sa forme vide ne transporte aucune capacité.

      ⚠️ Le contrôle de CONTENU reste appliqué : une valeur portant `{{…}}`
      serait refusée — c'est ce que vérifie la seconde assertion.
    */
    expect(() => new DslStore(dslSelect({ viewRef: {} }) as any, OPTIONS)).not.toThrow();
    expect(
      () =>
        new DslStore(dslSelect({ viewRef: { value: "{{ x }}" } }) as any, {
          allowQueriesIn: true,
        } as any)
    ).toThrow(/expression dynamique/);
  });

  test("`inputValue` (état de recherche) est ACCEPTÉ s'il est sans expression", () => {
    /*
      ⚠️ CHANGEMENT D'ATTENTE — P6.A.3-B2.

      Ce test attendait `/inconnue/`. `inputValue` est un `stateComp` (état de
      recherche) : il n'est pas une capacité exécutable, et sous B2 il est
      ACCEPTÉ.

      ⚠️ Le contrôle de contenu s'applique toujours : une expression y est
      refusée sans option permissive.
    */
    expect(() => new DslStore(dslSelect({ inputValue: "abc" }) as any, OPTIONS)).not.toThrow();
    expect(
      () =>
        new DslStore(dslSelect({ inputValue: "{{ x }}" }) as any, {
          allowQueriesIn: true,
        } as any)
    ).toThrow(/expression dynamique/);
  });
});

// ===========================================================================
// T8 — non-régression Input / Button / Table
// ===========================================================================

describe("T8 — non-régression", () => {
  const mk = (compType: string, comp: any) =>
    ({
      ui: { layout: { x: L("x") }, items: { x: { compType, name: "x", comp } } },
    } as any);

  test("Input, Button et Table conservent leurs comportements", () => {
    expect(() => new DslStore(mk("input", { defaultValue: "a" }), OPTIONS)).not.toThrow();
    expect(() => new DslStore(mk("input", { defaultValue: "{{x}}" }), OPTIONS)).not.toThrow();
    expect(() =>
      new DslStore(mk("input", { defaultValue: "{{x}}" }), { allowQueriesIn: true } as any)
    ).toThrow(/expression dynamique/);
    expect(() => new DslStore(mk("button", { text: "C" }), OPTIONS)).not.toThrow();
    expect(() => new DslStore(mk("table", {}), OPTIONS)).not.toThrow();
  });

  test("les composants hors liste blanche restent refusés", () => {
    /*
      ⚠️ CHANGEMENT D'ATTENTE — P6.A.3-B3.

      Ce test refusait `listView` au même titre que `chart`/`iframe`/`custom`.
      Depuis B3, `listView` est un CONTENEUR natif autorisé (`ALLOWED_CONTAINER_TYPES`,
      relevé sur `uiCompRegistry` avec `isContainer: true`) : il n'est plus dans
      la même catégorie.

      ⚠️ La liste est donc recentrée sur ce qui reste RÉELLEMENT hors liste —
      et la dernière ligne vérifie la source de vérité exportée par le garde,
      pour que ce test ne puisse pas dériver silencieusement de la politique.
    */
    // ⚠️ P6.A.3-B4 — `text` n'est plus un interdit : il est ouvert comme
    // composant de présentation (avec `toggleButton` et `navigation`), parce
    // que les modèles par défaut des conteneurs l'embarquent. Voir
    // `presentationComponents.test.ts` pour ses garanties.
    // ⚠️ P6.A.4-B5 — `image` quitte cette liste : il est ouvert en MODE NATIF
    // (et `OPTIONS` est le mode natif ici). Il reste refusé en strict — voir
    // `nativeMode.test.ts`.
    // ⚠️ P7 — `chart` (legacy) reste DISTANT et refusé ; les types modernes
    // `barChart`/`lineChart`/`pieChart` sont, eux, des composants LOCAUX.
    for (const interdit of ["chart", "iframe", "custom", "toast"]) {
      expect(() => new DslStore(mk(interdit, {}), OPTIONS)).toThrow(/non autorisé/);
    }

    // ⚠️ `text` est désormais ACCEPTÉ (comp vide : le comp natif normalise).
    expect(() => new DslStore(mk("text", {}), OPTIONS)).not.toThrow();

    // ⚠️ `listView` n'est plus un « interdit » : il est validé comme conteneur.
    expect(() => new DslStore(mk("listView", {}), OPTIONS)).not.toThrow();

    // ⚠️ Source de vérité : ni `listView`, ni les autres interdits ne figurent
    // dans `ALLOWED_COMPONENT_TYPES` figée.
    const { ALLOWED_COMPONENT_TYPES } = require("@gristblocks/grist-bridge");
    expect([...ALLOWED_COMPONENT_TYPES]).toEqual(["input", "button", "table", "select"]);
    for (const interdit of ["chart", "iframe", "custom", "listView"]) {
      expect([...ALLOWED_COMPONENT_TYPES]).not.toContain(interdit);
    }
  });

  test("⛔ le déplacement du verrou : un conteneur autorisé n'ouvre AUCUNE action", () => {
    /*
      ⚠️ P6.A.3-B3 — « double face » : la même forme qui vient d'être ACCEPTÉE
      (un `listView` vide) est refusée dès qu'un `runScript` est placé dans ses
      enfants. C'est la preuve que l'ouverture des conteneurs a déplacé le
      verrou vers `checkItem`/`checkChildren`, et ne l'a pas retiré.
    */
    const avecEnfant = (enfantComp: any) =>
      mk("listView", { items: { s: { compType: "button", name: "s", comp: enfantComp } } });

    // (a) le conteneur accepte un enfant ordinaire…
    expect(() =>
      new DslStore(avecEnfant({ text: "C" }) as any, OPTIONS)
    ).not.toThrow();

    // (b) …mais refuse le MÊME emplacement portant `runScript`.
    expect(() =>
      new DslStore(
        avecEnfant({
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
        }) as any,
        OPTIONS
      )
    ).toThrow(/runScript/);
  });
});
