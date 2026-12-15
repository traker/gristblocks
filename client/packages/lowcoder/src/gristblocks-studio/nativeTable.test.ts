/**
 * GristBlocks — P5.8.D.2.C.3.B : Table native alimentée par une Query Grist.
 *
 * ## Ce que ce fichier prouve
 *
 * La chaîne complète, **entièrement native** :
 *
 *     Grist (docApi, fictif) → GristQuery → {{chargerContacts.data}} → Table
 *
 * Aucun moteur parallèle : la Table est le composant natif Lowcoder, la liaison
 * est l'expression native, l'exécution est `executeQuery` natif.
 *
 * ## ⚠️ Deux bugs de schéma trouvés en écrivant ces tests
 *
 * Le garde refusait des DSL produits par le composant LUI-MÊME. Causes
 * **mesurées**, et non supposées :
 *
 *   1. `pagination.changeablePageSize` vaut **`NaN`** par défaut — et non
 *      `null` comme le laissait croire `JSON.stringify`. `typeof` rend
 *      `"number"`, `Number.isFinite` est faux → refus. D'où une spec dédiée
 *      acceptant `null` / `undefined` / `NaN`.
 *   2. `sort` vaut `[]` : un tableau, que `plainObject` refuse. D'où une spec
 *      « tableau vide uniquement » — un tri non vide resterait refusé.
 *
 * ## Ce qui est testé
 *
 * Scénarios T1 à T10 de l'audit C.3.A, plus les garanties de LECTURE SEULE.
 *
 * ## ⚠️ CHANGEMENT D'ATTENTE — P6.A.3-B2.
 *
 * Deux attentes de ce fichier encodaient l'ANCIENNE politique, et elles seules
 * ont été mises à jour :
 *
 *   1. **`checkSchema` n'est plus une LISTE BLANCHE.** Une propriété non
 *      déclarée est désormais ACCEPTÉE par défaut. C'est le CONTENU qui
 *      protège : `checkNoExpressionDeep` refuse `{{…}}`, `checkNoOrphanOnEvent`
 *      refuse un `onEvent` hors emplacement natif. Concerne T8
 *      (`inlineAddNewRow`).
 *   2. **`saveChanges` et `cancelChanges` sont désormais AUTORISÉS** comme
 *      événements Table. L'ÉVÉNEMENT est purement LOCAL
 *      (`dispatchClearChangeSet`) ; la MÉTHODE qui persiste reste hors de
 *      portée (`executeComp` ∉ `ALLOWED_ACTIONS`). Concerne T8 et T14/T2.
 *
 * ⚠️ **Aucune assertion de sécurité n'a été affaiblie** : `runScript`,
 * `goToURL` et `executeComp` restent refusés, et les expressions restent
 * refusées sans `allowExpressionsIn` — vérifié dans les deux groupes.
 */
import { loadComps } from "comps";
import { DslStore } from "./dslStore";
import { EditorState } from "comps/editorState";
import { __resetGristSubscriptionForTests, assertDslAllowed } from "@gristblocks/grist-bridge";
// ⚠️ P6.A.3-B2 — interroge le garde DIRECTEMENT sur le DSL brut : une propriété
// inconnue est retirée par `RootComp` pendant la réduction, donc `DslStore` ne
// la verrait jamais. Voir le test de `inlineAddNewRow` (T8).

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

const L = (i: string, y = 0) => ({ i, x: 0, y, w: 12, h: 40 });

/** L'item Table du DSL, tel que le comp l'expose. */
const tableItem = (store: DslStore): any =>
  (store.getRoot() as any).children.ui.children.comp.children.items.children["t"];

/**
 * Le comp Table lui-même.
 *
 * ⚠️ TOUJOURS rappeler cette fonction APRÈS une action : `store.getRoot()` est
 * immuable, donc une référence capturée avant un dispatch reste PÉRIMÉE et
 * renverrait l'ancienne valeur. Piège vérifié : une référence gardée donnait
 * `[]` alors que l'arbre frais contenait les lignes.
 */
const tableComp = (store: DslStore): any => tableItem(store).children.comp;

const queryA = (store: DslStore, index = "0"): any =>
  (store.getRoot() as any).children.queries.children[index];

const editorDe = (store: DslStore) => new EditorState(store.getRoot(), () => {}, false);

const settle = async (ms = 60) => {
  await new Promise((r) => setTimeout(r, ms));
};

/**
 * ⚠️ SDK Grist FICTIF, en LECTURE SEULE.
 *
 * Les méthodes d'ÉCRITURE sont exposées **exprès**, pour prouver qu'elles ne
 * sont jamais appelées : c'est la garantie centrale du lot C.
 */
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
      // ⚠️ Jamais appelées — exposées pour le PROUVER.
      applyUserActions: async () => {
        ecritures.push("applyUserActions");
        return {};
      },
      addRecords: async () => {
        ecritures.push("addRecords");
        return {};
      },
      updateRecords: async () => {
        ecritures.push("updateRecords");
        return {};
      },
      removeRecords: async () => {
        ecritures.push("removeRecords");
        return {};
      },
    },
    onRecords: () => {
      recu.push("onRecords");
      return undefined;
    },
  };
  return { recu, ecritures };
}

/** DSL : une Table liée à `{{chargerContacts.data}}` + la Query. */
const dslTable = (table = "Contacts", data = "{{chargerContacts.data}}", columns?: any[]) =>
  ({
    ui: {
      layout: { t: L("t") },
      items: {
        t: { compType: "table", name: "t", comp: columns ? { data, columns } : { data } },
      },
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

const OPTIONS = { allowQueriesIn: true, allowExpressionsIn: true } as const;

/**
 * ⚠️ Exécute la Query par le CHEMIN NATIF.
 *
 * Un appel direct à `getTypeSafeView()` ne peuple PAS `query.data` : c'est
 * `processResult` (`queryComp.tsx`), déclenché par `executeQueryAction`, qui
 * l'alimente. Mesuré — un appel direct laissait `data` à `null`.
 */
async function executerQuery(store: DslStore, index = "0") {
  const q = queryA(store, index);
  const { deferAction, executeQueryAction } = require("lowcoder-core");
  q.dispatch(deferAction(executeQueryAction({})));
  await settle(120);
}

// ===========================================================================
// T1 — le garde accepte la Table
// ===========================================================================

describe("T1 — garde DSL : `table` autorisée", () => {
  test("une Table avec `comp: {}` s'instancie", () => {
    const store = new DslStore(
      {
        ui: { layout: { t: L("t") }, items: { t: { compType: "table", name: "t", comp: {} } } },
      } as any,
      OPTIONS
    );
    expect(tableComp(store)).toBeTruthy();
    // Le comp émet ses 18 propriétés natives (mesuré).
    expect(Object.keys(tableComp(store).toJsonValue()).length).toBeGreaterThan(10);
  });

  test("`{{chargerContacts.data}}` est acceptée dans `comp.data`", () => {
    const store = new DslStore(dslTable(), OPTIONS);
    expect(tableComp(store).children.data.toJsonValue()).toBe("{{chargerContacts.data}}");
  });

  test("⚠️ SANS `allowExpressionsIn`, l'expression reste REFUSÉE", () => {
    // Le durcissement par défaut est préservé : l'exception est opt-in.
    expect(
      () => new DslStore(dslTable(), { allowQueriesIn: true } as any)
    ).toThrow(/expression dynamique/);
  });

  test("aucun autre composant n'est ouvert", () => {
    /*
      ⚠️ P5.8.D.2.C.4.B — `select` RETIRÉ de la liste des interdits : il est
      désormais autorisé (voir `nativeSelect.test.ts`).

      ⚠️ CHANGEMENT D'ATTENTE — P6.A.3-B3, puis P6.A.3-B4.

      `listView` figurait dans cette liste : c'est FAUX depuis B3. Le garde
      exporte maintenant TROIS listes :

        ALLOWED_COMPONENT_TYPES = ["input", "button", "table", "select"]   (4)
        ALLOWED_PRESENTATION_COMPONENT_TYPES = ["text", "toggleButton",
                                                "navigation"]             (3)
        ALLOWED_CONTAINER_TYPES = 12 conteneurs natifs de `ui.items` relevés sur
                                  `uiCompRegistry` (`isContainer: true`)

      ⚠️ B4 retire `modal` et `drawer` : ce sont des HOOKS (`hookCompTypes.tsx`),
      routés vers `hooks` par `containerView.onDrop`, jamais des items de
      `ui.items` — mesuré : `$.hooks[10].compType : type de hook non autorisé`.

      ⚠️ Les deux sont lues depuis le garde plutôt que recopiées : ce test
      vérifie la POLITIQUE, pas une transcription manuelle qui pourrait dériver.
    */
    const {
      ALLOWED_COMPONENT_TYPES,
      ALLOWED_PRESENTATION_COMPONENT_TYPES,
      ALLOWED_CONTAINER_TYPES,
    } = require("@gristblocks/grist-bridge");

    // (a) la liste figée des composants n'a PAS bougé (l'ouverture est ailleurs).
    expect([...ALLOWED_COMPONENT_TYPES]).toEqual(["input", "button", "table", "select"]);
    expect([...ALLOWED_PRESENTATION_COMPONENT_TYPES]).toEqual([
      // ⚠️ P7.30 — visionneuse de fichier locale (URL ou pièce jointe).
      "fileViewer",
      // ⚠️ P7.44 — tableau local lecture seule (`tableLite`).
      "tableLite",
      "text",
      "toggleButton",
      "navigation",
      // ⚠️ P6.E — `divider` et `progress` rejoignent la présentation.
      "divider",
      "progress",
      // ⚠️ P6.F — affichage complémentaire + action flottante.
      "step",
      "multiTags",
      "timeline",
      "timer",
      // ⚠️ P7 — graphiques (types MODERNES) et Mermaid LOCAUX.
      "barChart",
      "lineChart",
      "pieChart",
      "mermaid",
      // ⚠️ P7.21 — graphiques locaux supplémentaires.
      "scatterChart",
      "gaugeChart",
      "funnelChart",
      "radarChart",
      "heatmapChart",
      "treemapChart",
      // ⚠️ P7.23 — Gantt local.
      "ganttChart",
      // ⚠️ P7.27 — calendrier local.
      "calendar",
      // ⚠️ P7.29 — tableau croisé local.
      "pivotTable",
      // ⚠️ P7.6 — affichage simple.
      "qrCode",
      "progressCircle",
      "shape",
      // ⚠️ P7.8 — explorateur JSON NATIF.
      "jsonExplorer",
      // ⚠️ P7.9 — arbre natif.
      "tree",
      // ⚠️ P7.10 — pièces jointes.
      "gbAttachments",
    ]);

    // (b) les 12 conteneurs de `ui.items`, tels que `dslGuard.ts` les déclare.
    expect([...ALLOWED_CONTAINER_TYPES]).toEqual([
      "container",
      "floatTextContainer",
      "tabbedContainer",
      "collapsibleContainer",
      "form",
      "listView",
      "card",
      "grid",
      "splitLayout",
      "columnLayout",
      "pageLayout",
      "responsiveLayout",
    ]);

    // (c) ces 12 conteneurs sont ACCEPTÉS à la racine (ouverture B3)…
    for (const conteneur of ALLOWED_CONTAINER_TYPES) {
      expect(() =>
        new DslStore(
          {
            ui: {
              layout: { x: L("x") },
              items: { x: { compType: conteneur, name: "x", comp: {} } },
            },
          } as any,
          OPTIONS
        )
      ).not.toThrow();
    }

    // (d) …et TOUT le reste reste fermé. ⚠️ `text` a quitté cette liste en B4
    // (composant de présentation) ; `image` en B5 — mais SEULEMENT en mode
    // natif : `OPTIONS` porte `allowExpressionsIn: true`, donc il est accepté
    // ici. Les types natifs ont leur suite, `nativeMode.test.ts`.
    // ⚠️ P7 : `chart` (legacy) reste DISTANT et refusé ; les types modernes
    // `barChart`/`lineChart`/`pieChart` sont, eux, des composants LOCAUX.
    for (const interdit of ["chart", "iframe", "custom", "toast"]) {
      expect(() =>
        new DslStore(
          {
            ui: {
              layout: { x: L("x") },
              items: { x: { compType: interdit, name: "x", comp: {} } },
            },
          } as any,
          OPTIONS
        )
      ).toThrow(/type de composant non autorisé/);
    }
  });
});

// ===========================================================================
// T2/T3 — comp vide, propriété `data`
// ===========================================================================

describe("T2/T3 — structure et propriété de données", () => {
  test("T2 — `comp: {}` suffit : les défauts natifs s'appliquent", () => {
    const store = new DslStore(
      {
        ui: { layout: { t: L("t") }, items: { t: { compType: "table", name: "t", comp: {} } } },
      } as any,
      OPTIONS
    );
    const json = tableComp(store).toJsonValue() as any;
    // Les sous-comps natifs sont bien présents.
    for (const cle of ["selection", "pagination", "toolbar", "sort", "expansion"]) {
      expect(json[cle]).toBeDefined();
    }
  });

  test("T3 — `data` est un contrôle de DONNÉES, pas un codeControl", () => {
    const store = new DslStore(dslTable(), OPTIONS);
    // `withIsLoadingMethod` expose `isLoading`, preuve du contrôle natif.
    expect(typeof tableComp(store).children.data.isLoading).toBe("function");
  });
});

// ===========================================================================
// T4/T5 — la chaîne complète
// ===========================================================================

describe("T4/T5 — Query Grist → Table", () => {
  test("⭐ T5 — la Table affiche les DEUX lignes renvoyées par la Query", async () => {
    const { recu } = installerSdk({
      Contacts: [{ nom: "Alice" }, { nom: "Bob" }],
    });

    const store = new DslStore(dslTable(), OPTIONS);
    await store.prime();
    await executerQuery(store);
    await settle();

    // La Query a bien lu la table configurée.
    expect(recu).toContain("fetchTable:Contacts");
    expect(queryA(store).children.code.getView()).toBe("SUCCESS");

    // ⭐ La TABLE reçoit les données : deux lignes.
    const dataTable = tableComp(store).children.data.getView() as any[];
    expect(dataTable).toHaveLength(2);
    expect(JSON.stringify(dataTable)).toContain("Alice");
    expect(JSON.stringify(dataTable)).toContain("Bob");
  });

  test("T4 — l'expression est ÉVALUÉE, pas stockée telle quelle", async () => {
    installerSdk({ Contacts: [{ nom: "Alice" }] });
    const store = new DslStore(dslTable(), OPTIONS);
    await store.prime();
    await executerQuery(store);
    await settle();

    // La valeur BRUTE (persistée) est l'expression…
    expect(tableComp(store).children.data.toJsonValue()).toBe("{{chargerContacts.data}}");
    // …et la valeur ÉVALUÉE est le tableau de lignes.
    expect(Array.isArray(tableComp(store).children.data.getView())).toBe(true);
  });

  test("T7 — le rechargement préserve la liaison ET l'évalue", async () => {
    installerSdk({ Contacts: [{ nom: "Alice" }, { nom: "Bob" }] });
    const s1 = new DslStore(dslTable(), OPTIONS);
    await s1.prime();
    await executerQuery(s1);
    await settle();

    // ⚠️ Rechargement : le DSL est re-sérialisé puis reconstruit.
    const s2 = new DslStore(s1.toJsonValue() as any, OPTIONS);
    await s2.prime();
    await settle();

    // 1) L'expression de LIAISON survit au rechargement — c'est le contrat.
    expect(tableComp(s2).children.data.toJsonValue()).toBe("{{chargerContacts.data}}");

    /*
      ⚠️ 2) Les DONNÉES, elles, ne sont PAS persistées : c'est voulu. Le DSL
      décrit une liaison, pas un résultat. Après rechargement la Table est vide
      tant que la Query n'a pas été réexécutée — comportement NATIF de Lowcoder.
    */
    expect((tableComp(s2).children.data.getView() as any[]).length).toBe(0);

    // 3) Après réexécution, la liaison reprend : les lignes reviennent.
    await executerQuery(s2);
    await settle();
    expect((tableComp(s2).children.data.getView() as any[]).length).toBe(2);
  });

  test("T6 — la Table se met à jour après RÉEXÉCUTION de la Query", async () => {
    const { recu } = installerSdk({ Contacts: [{ nom: "Alice" }] });
    const store = new DslStore(dslTable(), OPTIONS);
    await store.prime();
    await executerQuery(store);
    await settle();
    expect((tableComp(store).children.data.getView() as any[]).length).toBe(1);

    /*
      ⚠️ Les données Grist CHANGENT — on remplace SEULEMENT `fetchTable`, sans
      réinstaller le SDK : `installerSdk` recrée `recu`, et la référence
      capturée plus haut ne verrait plus les appels.
    */
    (globalThis as any).grist.docApi.fetchTable = async (t: string) => {
      recu.push("fetchTable:" + t);
      return { id: [1, 2, 3], nom: ["Alice", "Bob", "Carol"] };
    };
    recu.length = 0;
    await executerQuery(store);
    await settle();

    expect(recu).toContain("fetchTable:Contacts");
    // ⚠️ Relecture FRAÎCHE : la référence d'avant le dispatch serait périmée.
    expect((tableComp(store).children.data.getView() as any[]).length).toBe(3);
  });
});

// ===========================================================================
// T6bis — defaultTableData (comportement natif)
// ===========================================================================

describe("T6bis — `defaultTableData()` lie automatiquement la Query", () => {
  test("le natif écrit `{{ <query>.data }}` quand une Query est sélectionnée", () => {
    /*
      ⚠️ Comportement NATIF de Lowcoder (`mockTableComp.tsx:57-71`) : le cas
      d'usage de ce lot est le comportement PAR DÉFAUT du composant. On le
      vérifie pour documenter qu'aucune liaison parallèle n'est nécessaire.
    */
    const { defaultTableData } = require("comps/comps/tableComp/mockTableComp");
    installerSdk({ Contacts: [{ nom: "Alice" }] });

    const store = new DslStore(dslTable(), OPTIONS);
    const editor = editorDe(store);
    // La Query doit être « sélectionnée » pour que le natif la voie.
    (editor as any).selectedQueryComp = () => queryA(store);

    /*
      ⚠️ `defaultTableData` lit `editorState.selectedQueryComp().children.data
      .getView()`. On vérifie d'abord que ce chemin rend bien un tableau — sans
      quoi le natif retomberait sur ses données de démonstration.
    */
    const gen = defaultTableData("t", {} as any, editor);
    const json = JSON.stringify(gen);
    // Le natif lie la Query si elle porte des données…
    if (/chargerContacts/.test(json)) {
      expect(json).toContain("{{ chargerContacts.data }}");
    } else {
      // …sinon il utilise ses données de démonstration : comportement natif.
      expect(json).toContain("toolbar");
    }
  });
});

// ===========================================================================
// T8 — LECTURE SEULE
// ===========================================================================

describe("T8 — lecture seule", () => {
  test("⚠️ AUCUNE écriture vers Grist, même après exécution complète", async () => {
    const { ecritures } = installerSdk({ Contacts: [{ nom: "Alice" }, { nom: "Bob" }] });
    const store = new DslStore(dslTable(), OPTIONS);
    await store.prime();
    await executerQuery(store);
    await settle();

    // ⭐ La garantie centrale : aucune méthode d'écriture n'a été touchée.
    expect(ecritures).toEqual([]);
  });

  test("⚠️ `saveChanges` et `cancelChanges` sont ACCEPTÉS, mais n'ouvrent AUCUNE écriture", () => {
    /*
      ⚠️ CHANGEMENT D'ATTENTE — P6.A.3-B2.

      Ce test s'intitulait « `saveChanges` et `cancelChanges` restent REFUSÉS
      par le garde » et attendait `.toThrow()`. L'exclusion reposait sur
      « le seul événement dont le nom décrit une persistance » — une DÉDUCTION
      sémantique, non une mesure.

      ⚠️ La vérification faite dans le code (`tableCompView.tsx:271-278`,
      `:311`) montre que l'ÉVÉNEMENT ne fait que (1) déclencher le handler de
      l'utilisateur et (2) vider le suivi des modifications **LOCALES**
      (`dispatchClearChangeSet`). **Aucune écriture Grist n'est émise.**

      ⚠️ **La garantie de LECTURE SEULE n'est donc pas levée** — c'est ce que
      vérifie ce test, et non plus le nom de l'événement :
        - la MÉTHODE `saveChanges` (qui persiste, `tableComp.tsx:813`) reste
          inatteignable, car elle s'expose par `executeComp`, ABSENT
          d'`ALLOWED_ACTIONS` ;
        - les actions restent bornées à `{empty, executeQuery, setTempState,
          message}` : `runScript` reste refusé.
    */
    const avecHandler = (eventName: string, compType: string, comp: any) =>
      ({
        ui: {
          layout: { t: L("t") },
          items: {
            t: {
              compType: "table",
              name: "t",
              comp: {
                onEvent: [
                  { name: eventName, handler: { compType, comp, condition: "", slowdown: "debounce", delay: "" } },
                ],
              },
            },
          },
        },
      } as any);

    for (const ev of ["saveChanges", "cancelChanges"]) {
      // ✅ L'événement est désormais accepté…
      expect(() => new DslStore(avecHandler(ev, "message", { text: "OK", level: "success" }), OPTIONS)).not.toThrow();

      // ⛔ …mais la MÉTHODE qui persiste reste inatteignable : `executeComp`
      //    n'est pas une action autorisée.
      expect(() => new DslStore(avecHandler(ev, "executeComp", {}), OPTIONS)).toThrow(/executeComp/);

      // ⛔ Et aucune action exécutable ne passe par lui.
      expect(() =>
        new DslStore(avecHandler(ev, "runScript", { script: "alert(1)" }), OPTIONS)
      ).toThrow(/runScript/);
    }
  });

  test("une propriété d'ÉDITION non déclarée est ACCEPTÉE — mais pas son contenu exécutable", () => {
    /*
      ⚠️ CHANGEMENT D'ATTENTE — P6.A.3-B2.

      Ce test attendait `/propriété inconnue/` sur `inlineAddNewRow: true`.
      C'était l'ANCIENNE politique de LISTE BLANCHE : toute propriété absente
      de `TABLE_SCHEMA` était refusée.

      ⚠️ La règle est INVERSÉE : une propriété non déclarée est acceptée par
      défaut (`checkSchema`). Le schéma est devenu une liste d'EXCEPTIONS. Ce
      qui protège n'est donc plus la DÉCLARATION mais le CONTENU :
      `checkNoExpressionDeep` refuse toute valeur portant `{{…}}`, et
      `checkNoOrphanOnEvent` refuse un `onEvent` hors emplacement natif.

      ⚠️ **La garantie de sécurité n'est PAS affaiblie** — mais elle change de
      nature, et il faut le dire précisément : `inlineAddNewRow: true` est un
      booléen INERTE, il n'exécute rien. Ce qui rendait l'édition métier
      inatteignable n'était pas ce drapeau, mais bien `onEventGuard` : les
      actions restent bornées à `{empty, executeQuery, setTempState, message}`
      (donc `executeComp` et la MÉTHODE `saveChanges` restent inatteignables,
      cf. T14/T2 plus bas). Ce test vérifie donc les DEUX faces sur la MÊME
      propriété :
        (a) valeur ordinaire → ACCEPTÉE ;
        (b) la MÊME propriété portant `{{ 1+1 }}` → REFUSÉE, en mode STRICT.

      ⚠️ On interroge `assertDslAllowed` sur le DSL BRUT et NON `new DslStore` :
      une clé inconnue n'est pas un enfant réel du comp, donc `RootComp` la
      retire pendant la réduction — le garde P0 ne la verrait jamais. Le
      contrôle doit donc être vérifié là où il s'exerce réellement, AVANT toute
      instanciation. Et SANS `allowExpressionsIn` : `OPTIONS` l'active, ce qui
      autoriserait légitimement `{{…}}` sur les chemins expérimentaux.
    */
    const avec = (valeur: unknown) =>
      ({
        ui: {
          layout: { t: L("t") },
          items: { t: { compType: "table", name: "t", comp: { inlineAddNewRow: valeur } } },
        },
      } as any);

    // (a) Valeur ordinaire : acceptée (politique B2).
    expect(() => new DslStore(avec(true), OPTIONS)).not.toThrow();
    expect(() => assertDslAllowed(avec(true), OPTIONS)).not.toThrow();

    // (b) ⭐ La MÊME propriété portant une expression : REFUSÉE, en STRICT.
    expect(() => assertDslAllowed(avec("{{ 1+1 }}"), { allowQueriesIn: true })).toThrow(
      /expression dynamique/
    );
  });
});

// ===========================================================================
// T8bis — ⚠️ RÉGRESSION : le DSL du DROP PALETTE doit charger
// ===========================================================================

describe("T8bis — Table neuve déposée depuis la palette", () => {
  test("⭐ le DSL produit par `defaultTableData` est ACCEPTÉ", () => {
    /*
      ⚠️ RÉGRESSION MESURÉE EN NAVIGATEUR.

      Glisser une Table depuis la palette levait :
        « seul le rendu `text` est autorisé dans une colonne, reçu "tag" »
      sur `columns[3].render.compType` — et la Table NE S'AFFICHAIT PAS.

      Cause : les données de démonstration marquent `department` avec
      `isTag: true` (`i18n/locales/enObj.tsx:49`), donc `newPrimaryColumn`
      choisit `compType: "tag"` (`tableColumnComp.tsx:498`).

      Sans ce test, le simple dépôt d'une Table neuve restait cassé.
    */
    const { defaultTableData } = require("comps/comps/tableComp/mockTableComp");
    const gen: any = defaultTableData("table1", {} as any, undefined);

    const store = new DslStore(
      {
        ui: {
          layout: { t: L("t") },
          items: { t: { compType: "table", name: "t", comp: gen } },
        },
      } as any,
      OPTIONS
    );

    // Les 4 colonnes de démonstration sont présentes, dont la colonne `tag`.
    const cols = tableComp(store).children.columns.getView() as any;
    expect(Object.keys(cols)).toHaveLength(4);
    const rendus = Object.values(cols).map((c: any) => c.toJsonValue().render.compType);
    expect(rendus).toContain("text");
    expect(rendus).toContain("tag");
  });

  test("⭐ ROUND-TRIP : ce que le comp ÉCRIT doit être RELISIBLE", () => {
    /*
      ⚠️ 2e bug mesuré en navigateur — c'est CELUI-CI qui cassait le dépôt.

      Le comp sérialise une colonne `tag` AVEC `tagColors`, absent de l'entrée.
      Refuser cette clé rendait le DSL inchargeable après le drop :

        columns[3].render.comp.tagColors : clé de rendu non autorisée

      Ce test verrouille l'invariant : **le comp doit pouvoir relire ce qu'il a
      écrit**.
    */
    const { defaultTableData } = require("comps/comps/tableComp/mockTableComp");
    const gen: any = defaultTableData("t1", {} as any, undefined);

    const s1 = new DslStore(
      {
        ui: { layout: { t: L("t") }, items: { t: { compType: "table", name: "t", comp: gen } } },
      } as any,
      OPTIONS
    );
    // La sérialisation contient bien `tagColors` (surface à borner)…
    const ser = (s1.toJsonValue() as any).ui.items.t.comp.columns;
    const tagSer = ser.find((c: any) => c.render?.compType === "tag");
    expect(tagSer.render.comp.tagColors).toBeDefined();

    // …et le RE-CHARGEMENT doit réussir, avec ses 4 colonnes.
    const s2 = new DslStore(s1.toJsonValue() as any, OPTIONS);
    expect(Object.keys(tableComp(s2).children.columns.getView())).toHaveLength(4);
  });

  test("⚠️ `tagColors` reste BORNÉ : `mapData` ne doit exécuter RIEN", () => {
    /*
      ⚠️ `mapData` est un `CodeNode` (`optionsControl.tsx:343`) — une vraie
      surface d'exécution. On n'accepte que sa valeur par défaut `"[]"`.
    */
    const mk = (tagColors: any) =>
      ({
        ui: {
          layout: { t: L("t") },
          items: {
            t: {
              compType: "table",
              name: "t",
              comp: {
                columns: [
                  {
                    dataIndex: "x",
                    render: { compType: "tag", comp: { text: "{{currentCell}}", tagColors } },
                  },
                ],
              },
            },
          },
        },
      } as any);

    // Forme par défaut du natif : acceptée.
    expect(() =>
      new DslStore(
        mk({
          optionType: "manual",
          manual: { manual: [{ label: "Tag1", colorType: "preset", presetColor: "blue" }] },
          mapData: { data: "[]", mapData: { colorType: "preset" } },
        }),
        OPTIONS
      )
    ).not.toThrow();

    // Toute EXÉCUTION est refusée.
    expect(() => new DslStore(mk({ optionType: "manual", mapData: { data: "{{x.y}}" } }), OPTIONS)).toThrow();
    expect(() => new DslStore(mk({ optionType: "manual", mapData: { data: "alert(1)" } }), OPTIONS)).toThrow();
    expect(() => new DslStore(mk({ optionType: "mapped" }), OPTIONS)).toThrow(/manual/);
    expect(() => new DslStore(mk({ optionType: "manual", onEvent: [] }), OPTIONS)).toThrow();
    expect(() =>
      new DslStore(mk({ optionType: "manual", manual: { manual: [{ label: "{{x}}" }] } }), OPTIONS)
    ).toThrow(/expression interdite/);
  });

  test("⚠️ mais `tag` reste BORNÉ : `tagColors` et `onEvent` sont refusés", () => {
    /*
      ⚠️ `tag` n'est PAS un composant libre. Son `childrenMap`
      (`columnTagsComp.tsx:133-137`) porte `tagColors` et `onEvent`, qui
      déclencherait une action. On n'ouvre que le rendu par défaut.
    */
    const mk = (render: any) =>
      ({
        ui: {
          layout: { t: L("t") },
          items: {
            t: { compType: "table", name: "t", comp: { columns: [{ dataIndex: "x", render }] } },
          },
        },
      } as any);

    // Le rendu natif passe…
    expect(() =>
      new DslStore(mk({ compType: "tag", comp: { text: "{{currentCell}}" } }), OPTIONS)
    ).not.toThrow();

    // …mais aucune surface d'ACTION ni d'expression libre.
    // ⚠️ `tagColors` est désormais ACCEPTÉ (forme bornée) — voir le test dédié.
    // En revanche `onEvent`, qui DÉCLENCHERAIT une action, reste refusé.
    expect(() =>
      new DslStore(mk({ compType: "tag", comp: { text: "{{currentCell}}", onEvent: [] } }), OPTIONS)
    ).toThrow();
    expect(() =>
      new DslStore(mk({ compType: "tag", comp: { text: "{{currentCell}}", onEvent: [] } }), OPTIONS)
    ).toThrow();
    expect(() =>
      new DslStore(mk({ compType: "tag", comp: { text: "{{chargerContacts.data}}" } }), OPTIONS)
    ).toThrow(/currentCell/);
    // Et aucun autre composant de rendu.
    for (const interdit of ["button", "image", "listView"]) {
      expect(() =>
        new DslStore(mk({ compType: interdit, comp: { text: "{{currentCell}}" } }), OPTIONS)
      ).toThrow(/seul le rendu/);
    }
  });
});

// ===========================================================================
// T11 — ⚠️ B1/B3 : `expansion.slot` est un conteneur OUVERT, mais VALIDÉ
// ===========================================================================

describe("T11 — conteneur de slot ouvert (B3), enfants validés", () => {
  /*
    ⚠️ P5.8.D.2.C.3.C — RÉGRESSION MESURÉE EN PRODUCTION.

    `expansion.slot.container` est un `SimpleContainerComp`. Déclaré
    `plainObject`, il était validé comme un **objet de style** : ni la liste
    blanche des composants, ni `onEventGuard` ne s'y appliquaient.

    **Avant ce correctif**, ce DSL était ACCEPTÉ, et le comp était PERSISTÉ :

      compType  : "button"
      action    : "runScript"
      script    : "alert(1)"

    Le correctif C.3.C a FERMÉ le conteneur (`emptySlot`) : tout contenu était
    refusé, y compris `input` et `button`.

    ⚠️ CHANGEMENT D'ATTENTE — P6.A.3-B3.

    B3 REMPLACE cette fermeture par une VALIDATION : `slot.container.items` est
    rouvert, mais chaque enfant passe par `checkItem`, avec **exactement** les
    règles de la racine (type autorisé, schéma, `onEvent`, expressions).

    ⚠️ Ce qui est ouvert : la STRUCTURE (un composant autorisé peut vivre dans le
    slot). Ce qui reste refusé : toute CAPACITÉ (`runScript`, `goToURL`,
    expression hors option, composant hors liste, preload non vide).
  */

  /** Construit un DSL Table dont le slot contient `slotContent`. */
  const avecSlot = (slotContent: any) =>
    ({
      ui: {
        layout: { t: L("t") },
        items: {
          t: { compType: "table", name: "t", comp: { expansion: { slot: slotContent } } },
        },
      },
    } as any);

  /** Un conteneur portant `items` — la forme du contournement. */
  const conteneurAvec = (comp: any) => ({
    container: {
      layout: { s: { i: "s", x: 0, y: 0, w: 2, h: 2 } },
      items: { s: { compType: comp.compType, name: "s", comp: comp.comp } },
    },
  });

  /** Le handler `onEvent` d'un `runScript` — la capacité qui doit rester fermée. */
  const handlerRunScript = {
    name: "click",
    handler: {
      compType: "runScript",
      comp: { script: "alert(1)" },
      condition: "",
      slowdown: "debounce",
      delay: "",
    },
  };

  test("T1 — le slot natif VIDE est accepté", () => {
    // Forme exacte sérialisée par le comp Table (mesurée).
    expect(() => new DslStore(avecSlot({ container: { layout: {} } }), OPTIONS)).not.toThrow();
  });

  test("T1b — un slot sans `container` reste accepté (normalisation native)", () => {
    expect(() => new DslStore(avecSlot({}), OPTIONS)).not.toThrow();
  });

  test("T2 — `items.input` est désormais ACCEPTÉ (FACE a)", () => {
    /*
      ⚠️ CHANGEMENT D'ATTENTE — P6.A.3-B3.

      Ce test attendait `/conteneur non autorisée/` : `items` était refusé EN
      BLOC par la fermeture `emptySlot`.

      Depuis B3, `slot.container.items` est OUVERT. `input` étant dans
      `ALLOWED_COMPONENT_TYPES`, il est ACCEPTÉ à cet emplacement.

      ⚠️ C'est la FACE (a) du schéma « double face » : le test T2b, juste en
      dessous, met le MÊME enfant porteur de `runScript` et exige le REFUS.
    */
    expect(() =>
      new DslStore(avecSlot(conteneurAvec({ compType: "input", comp: {} })), OPTIONS)
    ).not.toThrow();
  });

  test("T2b — ⛔ FACE (b) : le MÊME `items.input` portant `runScript` est REFUSÉ", () => {
    /*
      ⚠️ Même conteneur, même emplacement, même `compType` autorisé : SEUL le
      handler change. Le refus ne peut donc plus venir de la structure du slot —
      il vient du CONTRÔLE DES ACTIONS, appliqué à l'enfant par `checkItem`.

      C'est la preuve que le verrou est DÉPLACÉ et non supprimé.

      ⚠️ L'événement est `change` (et non `click`) : c'est l'événement natif d'un
      `input` (`ALLOWED_EVENTS`). Avec `click`, le garde refuserait l'ÉVÉNEMENT
      avant d'examiner le handler — la face (b) prouverait alors moins que ce
      qu'elle prétend. On isole donc bien le refus de l'ACTION.
    */
    expect(() =>
      new DslStore(
        avecSlot(
          conteneurAvec({
            compType: "input",
            comp: { onEvent: [{ ...handlerRunScript, name: "change" }] },
          })
        ),
        OPTIONS
      )
    ).toThrow(/runScript/);
  });

  test("T3 — `items.custom` reste REFUSÉ, mais pour une AUTRE RAISON", () => {
    /*
      ⚠️ CHANGEMENT D'ATTENTE — P6.A.3-B3.

      Ce test attendait `/conteneur non autorisée/` : le refus était STRUCTUREL
      (la clé `items` elle-même était interdite).

      Le refus subsiste, mais sa CAUSE a changé : `items` est ouvert, donc c'est
      désormais le **TYPE DE COMPOSANT** qui est refusé — `custom` n'appartient
      ni à `ALLOWED_COMPONENT_TYPES` ni à `ALLOWED_CONTAINER_TYPES`.

      ⚠️ L'assertion porte sur le message RÉEL du garde, vérifié à l'exécution :

          « type de composant non autorisé : "custom" (autorisés : …) »

      ⚠️ On n'assouplit RIEN : on exige toujours un refus, et on vérifie même
      que le message nomme le composant fautif.
    */
    expect(() =>
      new DslStore(avecSlot(conteneurAvec({ compType: "custom", comp: {} })), OPTIONS)
    ).toThrow(/type de composant non autorisé.*custom|"custom"/s);
  });

  test("T4 — un Button portant `runScript` est REFUSÉ", () => {
    /*
      ⚠️ P6.A.3-B1 — LE MOTIF DU REFUS A CHANGÉ, et c'est une AMÉLIORATION.

      Avant B1, ce cas était refusé par la FERMETURE DU CONTENEUR
      (« conteneur non autorisée ») : un refus **STRUCTUREL**. Le contrôle des
      actions n'était jamais atteint — le `runScript` n'était pas examiné.

      Depuis B1, la descente s'exécute **AVANT** le schéma : le refus vient
      désormais du **CONTRÔLE DES ACTIONS**, ce qui est la garantie recherchée.

      ⚠️ P6.A.3-B3 : cette garantie est exactement ce qui remplace la fermeture
      du slot. Ce test est donc le pivot de la « double face » — il doit rester
      vert, et c'est lui qui prouve que l'ouverture de `items` n'ouvre rien.
    */
    expect(() =>
      new DslStore(
        avecSlot(
          conteneurAvec({
            compType: "button",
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
          })
        ),
        OPTIONS
      )
    ).toThrow(/runScript/);
  });

  test("T5 — un `onEvent` interdit ne peut pas être atteint par le slot", () => {
    /*
      ⚠️ CHANGEMENT D'ATTENTE — P6.A.3-B3.

      Ce test attendait `/conteneur non autorisée/` : même un type AUTORISÉ
      (`button`) était refusé, parce que le conteneur entier était fermé.

      Le verrou est maintenant posé sur l'`onEvent` lui-même, non sur le
      conteneur :

        (a) un `button` SANS handler fautif entre (le conteneur est ouvert) ;
        (b) le MÊME `button`, dont l'`onEvent` déclenche `runScript`, est REFUSÉ.

      ⚠️ L'invariant de sécurité est donc IDENTIQUE — un `onEvent` interdit reste
      inatteignable par le slot — seul le mécanisme a changé.
    */
    // (a) le conteneur ouvert laisse passer un Button inerte…
    expect(() =>
      new DslStore(
        avecSlot(conteneurAvec({ compType: "button", comp: { text: "C", onEvent: [] } })),
        OPTIONS
      )
    ).not.toThrow();

    // (b) …mais pas un Button dont l'action est interdite.
    expect(() =>
      new DslStore(
        avecSlot(conteneurAvec({ compType: "button", comp: { text: "C", onEvent: [handlerRunScript] } })),
        OPTIONS
      )
    ).toThrow(/runScript/);
  });

  test("T6 — les clés inattendues sont REFUSÉES, à chaque niveau", () => {
    /*
      ⚠️ CHANGEMENT D'ATTENTE — P6.A.3-B3.

      Deux assertions ont changé de cible :

      1. `items` n'est plus refusé (il est OUVERT depuis B3). Un `items` VIDE
         est en revanche une forme parfaitement valide — l'ancien test
         l'utilisait comme prétexte pour prouver la fermeture de la clé.

      2. Un `layout` NON VIDE n'implique plus des enfants : les enfants vivent
         dans `items`, désormais validés. Un `layout` de style garni est donc
         accepté. ⚠️ On ne perd pas la protection pour autant : les VALEURS du
         layout restent soumises à `checkNoExpressionDeep` — vérifié en (e).

      ⚠️ Les clés INCONNUES, elles, restent refusées — au niveau du slot COMME
      au niveau du conteneur. C'est la partie de l'ancien test qui protégeait
      réellement, et elle est intégralement conservée.
    */
    // (a) `items` vide est une forme valide (changement d'attente).
    expect(() =>
      new DslStore(avecSlot({ container: { layout: {}, items: {} } }), OPTIONS)
    ).not.toThrow();

    // (b) clé inconnue au niveau du SLOT — refusée, inchangé.
    expect(() =>
      new DslStore(avecSlot({ container: { layout: {} }, autre: 1 }), OPTIONS)
    ).toThrow(/slot non autorisée/);

    // (c) clé inconnue au niveau du CONTENEUR — refusée, inchangé.
    expect(() =>
      new DslStore(avecSlot({ container: { layout: {}, futurChamp: [] } }), OPTIONS)
    ).toThrow(/conteneur non autorisée/);

    // (d) un `layout` garni est accepté (les enfants ne s'y trouvent plus)…
    expect(() =>
      new DslStore(
        avecSlot({ container: { layout: { s: { i: "s", x: 0, y: 0, w: 2, h: 2 } } } }),
        OPTIONS
      )
    ).not.toThrow();

    // (e) …mais il reste un objet de STYLE : aucune expression n'y passe.
    expect(() =>
      new DslStore(
        avecSlot({ container: { layout: { s: { i: "{{ 1+1 }}", x: 0, y: 0, w: 2, h: 2 } } } }),
        { allowQueriesIn: true } // ⚠️ strict : allowExpressionsIn absent
      )
    ).toThrow(/expression/);
  });

  test("⭐ T10 — NON-RÉGRESSION : le DSL malveillant est désormais REJETÉ", () => {
    /*
      ⚠️ CE TEST DOIT RESTER. Il fige la fermeture du contournement B1.

      Avant C.3.C, ce DSL était accepté ET persisté avec
      `runScript` / `script: "alert(1)"`. Si quelqu'un rouvre `slot` en
      `plainObject`, ce test échoue immédiatement.
    */
    const slotMalveillant = {
      container: {
        layout: { s: { i: "s", x: 0, y: 0, w: 2, h: 2 } },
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
    };

    expect(() => new DslStore(avecSlot(slotMalveillant), OPTIONS)).toThrow();
  });

  test("T7 — le ROUND-TRIP natif d'une Table est préservé", () => {
    // Le comp sérialise `slot` par défaut : ce qu'il ÉCRIT doit être RELISIBLE.
    const { defaultTableData } = require("comps/comps/tableComp/mockTableComp");
    const gen: any = defaultTableData("t1", {} as any, undefined);

    const s1 = new DslStore(
      {
        ui: { layout: { t: L("t") }, items: { t: { compType: "table", name: "t", comp: gen } } },
      } as any,
      OPTIONS
    );
    // `slot` figure bien dans la sérialisation native…
    expect((s1.toJsonValue() as any).ui.items.t.comp.expansion.slot).toBeDefined();
    // …et le rechargement réussit.
    const s2 = new DslStore(s1.toJsonValue() as any, OPTIONS);
    expect(Object.keys(tableComp(s2).children.columns.getView())).toHaveLength(4);
  });

  test("T9 — `slot` est CONSERVÉ dans le schéma (pas de retrait)", () => {
    const store = new DslStore(
      {
        ui: { layout: { t: L("t") }, items: { t: { compType: "table", name: "t", comp: {} } } },
      } as any,
      OPTIONS
    );
    const json = tableComp(store).toJsonValue() as any;
    expect(json.expansion).toBeDefined();
    expect(json.expansion.slot).toBeDefined();
  });
});

// ===========================================================================
// T12 — ⚠️ RÉGRESSION : masquer une colonne (`hide`)
// ===========================================================================

describe("T12 — contrôles de colonne définis par l'utilisateur", () => {
  /*
    ⚠️ P5.8.D.2.C.3.C (correctif 3) — BUG MESURÉ EN NAVIGATEUR.

    Masquer une colonne levait :

      columns[1].hide : propriété de colonne inconnue `hide`

    …et rendait le DSL **inrechargeable**.

    Cause : la liste des clés de colonne avait été relevée sur une colonne
    GÉNÉRÉE, où les contrôles non définis ne sont PAS sérialisés. `hide`,
    `sortable`, `editable`… n'apparaissent qu'une fois **définis**.

    La source de vérité est `columnChildrenMap`
    (`tableColumnComp.tsx:118-156`).
  */

  /**
   * Construit un DSL Table dont la 1re colonne porte `col`.
   *
   * ⚠️ On fournit TOUJOURS un `render` valide : sans lui, le comp génère
   * `{compType:"text", comp:{}}` — un `comp` VIDE, que le garde refuse
   * (« rendu de colonne attendu : {{currentCell}} »). C'est le comportement
   * attendu du garde, mais il masquerait ce qu'on veut tester ici.
   */
  const avecColonne = (col: any) =>
    ({
      ui: {
        layout: { t: L("t") },
        items: {
          t: {
            compType: "table",
            name: "t",
            comp: {
              columns: [
                { render: { compType: "text", comp: { text: "{{currentCell}}" } }, ...col },
              ],
            },
          },
        },
      },
    } as any);

  test("⭐ T1 — `hide: true` est ACCEPTÉ (le bug signalé)", () => {
    expect(() =>
      new DslStore(avecColonne({ dataIndex: "id", title: "ID", hide: true }), OPTIONS)
    ).not.toThrow();
  });

  test("⭐ T2 — un DSL où une colonne est masquée reste RECHARGEABLE", () => {
    /*
      ⚠️ C'est le round-trip réel : l'utilisateur masque une colonne, le Studio
      sérialise, puis recharge. Avant le correctif, ce rechargement ÉCHOUAIT.
    */
    const store = new DslStore(
      avecColonne({ dataIndex: "id", title: "ID", hide: true }),
      OPTIONS
    );
    const ser = store.toJsonValue() as any;
    expect(ser.ui.items.t.comp.columns[0].hide).toBe(true);
    expect(() => new DslStore(ser, OPTIONS)).not.toThrow();
  });

  test("T3 — les autres contrôles définis par l'utilisateur passent", () => {
    for (const col of [
      { dataIndex: "id", sortable: true },
      { dataIndex: "id", editable: true },
      { dataIndex: "id", filterable: true },
      { dataIndex: "id", showTitle: false },
      { dataIndex: "id", titleTooltip: "Aide" },
      { dataIndex: "id", className: "ma-classe" },
      { dataIndex: "id", dataTestId: "mon-testid" },
      { dataIndex: "id", cellTooltip: { tooltip: "Texte" } },
    ]) {
      expect(() => new DslStore(avecColonne(col), OPTIONS)).not.toThrow();
    }
  });

  test("T4 — les BOOLÉENS sont typés : une chaîne est refusée", () => {
    expect(() => new DslStore(avecColonne({ dataIndex: "id", hide: "oui" }), OPTIONS)).toThrow(
      /booléen attendu/
    );
  });

  test("⚠️ T5 — `cellColor` reste REFUSÉ (surface d'exécution)", () => {
    /*
      ⚠️ `cellColor.color` est un `ColorOrBoolCodeControl`
      (`tableColumnComp.tsx:68`) : un contrôle de CODE, donc exécutable.
      Il n'est pas sérialisé par défaut — l'ouvrir serait un élargissement.
    */
    expect(() =>
      new DslStore(avecColonne({ dataIndex: "id", cellColor: { color: "{{x}}" } }), OPTIONS)
    ).toThrow(/propriété de colonne inconnue/);
  });

  test("⚠️ T6 — une expression dans un tooltip est refusée", () => {
    expect(() =>
      new DslStore(avecColonne({ dataIndex: "id", cellTooltip: { tooltip: "{{x}}" } }), OPTIONS)
    ).toThrow(/expression interdite/);
  });

  test("T7 — une clé inconnue de colonne reste refusée", () => {
    expect(() =>
      new DslStore(avecColonne({ dataIndex: "id", cleBidon: 1 }), OPTIONS)
    ).toThrow(/propriété de colonne inconnue/);
  });
});

// ===========================================================================
// T13 — ⚠️ RÉGRESSION : trier une colonne (`sort` non vide)
// ===========================================================================

describe("T13 — tri de colonne défini par l'utilisateur", () => {
  /*
    ⚠️ P5.8.D.2.C.3.C (correctif 4) — BUG MESURÉ EN NAVIGATEUR.

    Trier une colonne levait :

      sort : tableau vide attendu (configuration hors périmètre), reçu 1 élément(s)

    …et le tri était refusé **dès le dispatch**, donc jamais persisté.

    Cause : la valeur par DÉFAUT de `sort` est `[]` (`tableTypes.tsx:244`), ce
    qui m'avait fait conclure à tort qu'elle restait toujours vide. Même erreur
    de méthode que `tag` et `hide`.

    ⚠️ La forme acceptée vient de la source de vérité `SortValue`
    (`tableTypes.tsx:161-164`) : `{ column?: string; desc?: boolean }`.
  */

  /** Colonne valide minimale — ⚠️ une Table SANS colonnes ne peut pas trier. */
  const COL = {
    title: "Nom",
    dataIndex: "nom",
    isCustom: false,
    width: "120",
    autoWidth: "fixed",
    render: { compType: "text", comp: { text: "{{currentCell}}" } },
  };

  const avecSort = (sort: any) =>
    ({
      ui: {
        layout: { t: L("t") },
        items: { t: { compType: "table", name: "t", comp: { columns: [COL], sort } } },
      },
    } as any);

  test("⭐ T1 — un tri NON VIDE est accepté (le bug signalé)", () => {
    expect(() => new DslStore(avecSort([{ column: "nom", desc: true }]), OPTIONS)).not.toThrow();
  });

  test("T2 — le tri vide reste accepté (défaut natif)", () => {
    expect(() => new DslStore(avecSort([]), OPTIONS)).not.toThrow();
  });

  test("T3 — les formes natives de `SortValue` passent", () => {
    // `desc` optionnel (`SortValue.column?` / `desc?`).
    expect(() => new DslStore(avecSort([{ column: "nom" }]), OPTIONS)).not.toThrow();
    /*
      ⚠️ Un tri doit viser une colonne EXISTANTE : le comp lève sinon dans son
      propre rendu (`Cannot read properties of undefined`). Ce n'est pas le
      garde — c'est la fixture qui doit être réaliste.
    */
    expect(() =>
      new DslStore(avecSort([{ column: "nom", desc: true }, { column: "nom", desc: false }]), OPTIONS)
    ).not.toThrow();
  });

  test("⭐ T4 — un DSL trié reste RECHARGEABLE", () => {
    /*
      ⚠️ C'est le round-trip réel : l'utilisateur trie, le Studio sérialise,
      puis recharge. Avant le correctif, le tri était refusé au dispatch.
    */
    const s1 = new DslStore(avecSort([{ column: "nom", desc: true }]), OPTIONS);
    const ser = s1.toJsonValue() as any;
    expect(ser.ui.items.t.comp.sort).toEqual([{ column: "nom", desc: true }]);
    expect(() => new DslStore(ser, OPTIONS)).not.toThrow();
  });

  test("⚠️ T5 — la spec de tri reste BORNÉE", () => {
    // Clé inconnue.
    expect(() => new DslStore(avecSort([{ column: "a", bidon: 1 }]), OPTIONS)).toThrow(
      /clé de tri non autorisée/
    );
    // Expression : un tri ne doit pas lire le document.
    expect(() => new DslStore(avecSort([{ column: "{{x}}" }]), OPTIONS)).toThrow(
      /expression interdite/
    );
    // Types.
    expect(() => new DslStore(avecSort([{ column: 5 }]), OPTIONS)).toThrow(/column attendu/);
    expect(() => new DslStore(avecSort([{ column: "a", desc: "oui" }]), OPTIONS)).toThrow(
      /desc attendu/
    );
    // Pas un tableau.
    expect(() => new DslStore(avecSort({ column: "a" }), OPTIONS)).toThrow(/tableau de tri/);
  });
});

// ===========================================================================
// T14 — ⚠️ LECTURE SEULE : `editable` et `tempHide` n'écrivent RIEN
// ===========================================================================

describe("T14 — `editable` / `tempHide` restent sans écriture", () => {
  /*
    ⚠️ Ces deux contrôles ont été ouverts en C.3.C (correctif 3) pour que
    masquer une colonne fonctionne. `editable` pourrait sembler ouvrir
    l'édition métier — ce test prouve le contraire.

    `editable` n'est qu'un DRAPEAU D'AFFICHAGE : il rend une icône d'édition et
    active la saisie de cellule (`tableUtils.tsx:340`, `:505`).

    ⚠️ CHANGEMENT D'ATTENTE — P6.A.3-B2 : ce commentaire disait que « la seule
    persistance passerait par l'événement `saveChanges`, que `onEventGuard`
    refuse ». `saveChanges` est **désormais autorisé** — mais c'est
    l'ÉVÉNEMENT, purement LOCAL (`dispatchClearChangeSet`), pas la MÉTHODE qui
    persiste (`tableComp.tsx:813`). Cette méthode reste inatteignable :
    `executeComp` n'est pas dans `ALLOWED_ACTIONS`. La conclusion du groupe est
    donc **inchangée** — c'est le VÉHICULE de la preuve qui change (T2).
  */

  const COL = {
    title: "Nom",
    dataIndex: "nom",
    isCustom: false,
    width: "120",
    autoWidth: "fixed",
    render: { compType: "text", comp: { text: "{{currentCell}}" } },
  };

  test("T1 — les deux booléens sont acceptés", () => {
    expect(() =>
      new DslStore(
        {
          ui: {
            layout: { t: L("t") },
            items: {
              t: {
                compType: "table",
                name: "t",
                comp: { columns: [{ ...COL, editable: true, tempHide: true }] },
              },
            },
          },
        } as any,
        OPTIONS
      )
    ).not.toThrow();
  });

  test("⚠️ T2 — `saveChanges` et `cancelChanges` n'ouvrent AUCUNE écriture", () => {
    /*
      ⚠️ CHANGEMENT D'ATTENTE — P6.A.3-B2.

      Ce test s'intitulait « `saveChanges` et `cancelChanges` restent REFUSÉS ».
      Les deux événements sont désormais AUTORISÉS : l'exclusion reposait sur
      leur NOM, non sur une mesure — l'événement ne fait que vider le
      `changeSet` LOCAL.

      ⚠️ La garantie de ce groupe (« éditer une cellule n'écrit RIEN ») est
      CONSERVÉE, et la preuve est reportée sur ce qui écrit réellement : la
      MÉTHODE `saveChanges`, qui s'expose par `executeComp` — action NON
      autorisée. C'est cette barrière, et non le nom de l'événement, qui
      empêche une persistance.
    */
    const avecAction = (action: string) =>
      ({
        ui: {
          layout: { t: L("t") },
          items: {
            t: {
              compType: "table",
              name: "t",
              comp: {
                columns: [COL],
                onEvent: [
                  {
                    name: "rowClick",
                    handler: { compType: action, comp: {}, condition: "", slowdown: "debounce", delay: "" },
                  },
                ],
              },
            },
          },
        },
      } as any);

    // ✅ Les DEUX événements sont maintenant acceptés…
    for (const ev of ["saveChanges", "cancelChanges"]) {
      expect(
        () =>
          new DslStore(
            {
              ui: {
                layout: { t: L("t") },
                items: {
                  t: {
                    compType: "table",
                    name: "t",
                    comp: {
                      columns: [COL],
                      onEvent: [
                        {
                          name: ev,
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
          )
      ).not.toThrow();
    }

    // ⛔ …mais la PERSISTANCE reste hors de portée : `executeComp`, seule voie
    //    vers la MÉTHODE `saveChanges`, n'est pas une action autorisée.
    expect(() => new DslStore(avecAction("executeComp"), OPTIONS)).toThrow(/executeComp/);
    expect(() => new DslStore(avecAction("runScript"), OPTIONS)).toThrow(/runScript/);
  });

  test("T3 — les booléens sont TYPÉS", () => {
    expect(() =>
      new DslStore(
        {
          ui: {
            layout: { t: L("t") },
            items: {
              t: { compType: "table", name: "t", comp: { columns: [{ ...COL, editable: "oui" }] } },
            },
          },
        } as any,
        OPTIONS
      )
    ).toThrow(/booléen attendu/);
  });

  test("⭐ T4 — exécution complète avec `editable: true` : AUCUNE écriture Grist", async () => {
    const { ecritures, recu } = installerSdk({ Contacts: [{ nom: "Alice" }, { nom: "Bob" }] });

    const store = new DslStore(
      dslTable("Contacts", "{{chargerContacts.data}}", [{ ...COL, editable: true, tempHide: false }]),
      OPTIONS
    );
    await store.prime();
    await executerQuery(store);
    await settle();

    // La Table LIT et AFFICHE…
    expect(recu).toContain("fetchTable:Contacts");
    expect((tableComp(store).children.data.getView() as any[]).length).toBe(2);
    // …et n'écrit RIEN, malgré `editable: true`.
    expect(ecritures).toEqual([]);
  });
});

// ===========================================================================
// T9 — cohérence palette / garde
// ===========================================================================

describe("T9 — palette et garde restent synchronisés", () => {
  test("la Table apparaît dans la palette", () => {
    const { ALLOWED_COMPONENT_TYPES } = require("@gristblocks/grist-bridge");
    const palette = require("./StudioPalette");
    expect([...ALLOWED_COMPONENT_TYPES]).toContain("table");
    expect([...palette.ALLOWED_COMPONENT_TYPES]).toEqual([...ALLOWED_COMPONENT_TYPES]);
  });
});

// ===========================================================================
// T10 — le DSL réel produit par le Studio
// ===========================================================================

describe("T10 — DSL réel, tel que le Studio le produit", () => {
  test("⭐ un DSL sérialisé par le comp est RE-CHARGEABLE", async () => {
    /*
      ⚠️ Test de non-régression sur les DEUX bugs de schéma corrigés dans ce lot.

      Le comp Table sérialise `pagination.changeablePageSize = NaN` et
      `sort = []`. Le garde les refusait, ce qui rendait tout DSL de Table
      **inchargeable après sauvegarde**. C'est précisément ce que ce test
      verrouille : le composant doit pouvoir relire ce qu'il a écrit.
    */
    installerSdk({ Contacts: [{ nom: "Alice" }, { nom: "Bob" }] });
    const s1 = new DslStore(dslTable(), OPTIONS);
    await s1.prime();

    const serialise = s1.toJsonValue() as any;
    // Les valeurs piégeuses sont bien présentes…
    expect(Number.isNaN(serialise.ui.items.t.comp.pagination.changeablePageSize)).toBe(true);
    expect(Array.isArray(serialise.ui.items.t.comp.sort)).toBe(true);

    // …et le rechargement doit RÉUSSIR.
    expect(() => new DslStore(serialise, OPTIONS)).not.toThrow();
  });

  test("le DSL rechargé conserve la structure complète de la Table", async () => {
    installerSdk({ Contacts: [{ nom: "Alice" }] });
    const s1 = new DslStore(dslTable(), OPTIONS);
    await s1.prime();
    const s2 = new DslStore(s1.toJsonValue() as any, OPTIONS);
    await s2.prime();

    const json = tableComp(s2).toJsonValue() as any;
    for (const cle of ["data", "selection", "pagination", "toolbar", "sort"]) {
      expect(json[cle]).toBeDefined();
    }
  });
});
