/**
 * GristBlocks — P5.8.D.2.C.2.A : sélection de table pour les Queries `grist`.
 *
 * ## Ce que ce lot ajoute
 *
 * Une Query `grist` pouvait seulement lire la table de la **section courante**.
 * Elle peut désormais lire une table **explicitement nommée**, tout en
 * conservant `@section` par défaut.
 *
 * ## Chemin DSL
 *
 * ```json
 * { "compType": "grist", "comp": { "table": "Contacts" }, "name": "chargerContacts", … }
 * ```
 *
 * `comp.table` **absent** ou `""` → section courante (comportement historique).
 *
 * ## ⚠️ Pourquoi `valueComp` et non `StringControl`
 *
 * `StringControl` est un `codeControl` qui **évalue** son contenu — c'est ce qui
 * rend `JSONValue` dangereux (mesuré en B.3). Un nom de table ne doit pas
 * pouvoir exécuter quoi que ce soit : `valueComp` stocke la chaîne telle quelle.
 *
 * ## ⚠️ Forme vs existence
 *
 * Le garde valide une **forme** (chaîne, sans expression) ; Grist valide une
 * **existence**. Une table inconnue est donc acceptée au DSL et produit une
 * erreur **gérée** à l'exécution — sans faire planter le Studio.
 */
import { loadComps } from "comps";
import { DslStore } from "./dslStore";
import { assertDslAllowed, DslGuardError, __resetGristSubscriptionForTests } from "@gristblocks/grist-bridge";
// ⚠️ Réinitialisation de l'état de MODULE de `dataSource` — voir `afterEach`.
import { EditorState } from "comps/editorState";
import { BottomResTypeEnum } from "types/bottomRes";
import { EXPECTED_ALLOWED_ACTIONS } from "./testSupport/actionWhitelist";

beforeAll(async () => {
  await loadComps();
});

const L = (i: string) => ({ i, x: 0, y: 0, w: 8, h: 5 });

/** DSL : un Button + une Query `grist` dont on contrôle `comp`. */
const dslQuery = (comp: unknown, name = "chargerContacts") =>
  ({
    ui: {
      layout: { b: L("b") },
      items: { b: { compType: "button", name: "b", comp: { text: "x" } } },
    },
    queries: [
      { compType: "grist", comp, id: "q1", name, order: 1, triggerType: "manual" },
    ],
  } as any);

const accepte = (comp: unknown, opts: any = { allowQueriesIn: true }) =>
  expect(() => assertDslAllowed(dslQuery(comp), opts)).not.toThrow();

const refuse = (comp: unknown, opts: any = { allowQueriesIn: true }) =>
  expect(() => assertDslAllowed(dslQuery(comp), opts)).toThrow(DslGuardError);

// ===========================================================================
// 1 — CONTRAT DSL ET VALIDATION
// ===========================================================================

test("1a — `comp.table` valide est accepté", () => {
  accepte({ table: "Contacts" });
  accepte({ table: "Mes Contacts Étrangers" });
  accepte({ table: "Table_avec_underscores" });
});

test("1b — champ ABSENT et chaîne VIDE sont acceptés (= section courante)", () => {
  // ⚠️ Essentiel : une Query fraîchement créée a `table: ""`. La refuser
  // reproduirait le piège des états intermédiaires de `setTempState`.
  accepte({});
  accepte({ table: "" });
});

test("1c — une table INCONNUE (forme valide) est acceptée au DSL", () => {
  // ⚠️ Le garde valide une FORME, pas une EXISTENCE : le document Grist n'est
  // pas forcément chargé au moment de la validation.
  accepte({ table: "TableQuiNExistePas" });
});

test("1d — les valeurs d'un AUTRE TYPE sont refusées", () => {
  refuse({ table: 42 });
  refuse({ table: true });
  refuse({ table: {} });
  refuse({ table: [] });
  refuse({ table: null });
});

test("1e — une EXPRESSION dans le nom de table est refusée", () => {
  refuse({ table: "{{ Contacts }}" });
  refuse({ table: "{{" });
  refuse({ table: "}}" });
  refuse({ table: "Contacts {{ x }}" });
});

test("1f — le drapeau expérimental n'ouvre PAS `table`", () => {
  /*
    ⚠️ Garantie de sûreté : contrairement à `message.text`, `comp.table` n'est
    PAS dans `isExperimentalPath`. Un nom de table ne doit jamais pouvoir
    exécuter du JavaScript, quel que soit le drapeau.
  */
  for (const allowExpressionsIn of [false, true]) {
    expect(() =>
      assertDslAllowed(dslQuery({ table: "{{ Contacts }}" }), {
        allowQueriesIn: true,
        allowExpressionsIn,
      })
    ).toThrow(DslGuardError);
  }
});

test("1g — les AUTRES clés de `comp` restent refusées", () => {
  refuse({ table: "Contacts", autre: 1 });
  refuse({ query: "return 1" });
  refuse({ script: "alert(1)" });
  refuse({ sql: "SELECT * FROM x" });
  refuse({ headers: {} });
});

test("1h — un nom de table trop long est refusé", () => {
  refuse({ table: "x".repeat(300) });
});

// ===========================================================================
// 2 — PERSISTANCE
// ===========================================================================

test("2a — `table` est persisté dans le DSL", () => {
  const store = new DslStore(dslQuery({ table: "Contacts" }), { allowQueriesIn: true });
  const q: any = (store.toJsonValue() as any).queries[0];
  expect(q.comp.table).toBe("Contacts");
});

test("2b — `table` survit à la sauvegarde et au rechargement", () => {
  const store = new DslStore(dslQuery({ table: "Contacts" }), { allowQueriesIn: true });
  const sauvegarde = JSON.stringify(store.toJsonValue());

  const recharge = new DslStore(JSON.parse(sauvegarde), { allowQueriesIn: true });
  expect((recharge.toJsonValue() as any).queries[0].comp.table).toBe("Contacts");
  expect(JSON.stringify(recharge.toJsonValue())).toBe(sauvegarde);
});

test("2c — une interface ANCIENNE (sans `table`) se recharge sans migration", () => {
  // ⚠️ Rétro-compatibilité : le DSL historique n'a pas de clé `table`.
  const store = new DslStore(dslQuery({}), { allowQueriesIn: true });
  const q: any = (store.getRoot() as any).children.queries.children["0"];
  // Le contrôle rend `""` — donc la section courante.
  expect(q.children.comp.children.table.getView()).toBe("");
});

// ===========================================================================
// 3 — CRÉATION NATIVE ET SAISIE
// ===========================================================================

test("3 — une Query créée nativement peut recevoir une table", () => {
  const store = new DslStore(
    {
      ui: { layout: { b: L("b") }, items: { b: { compType: "button", name: "b", comp: { text: "x" } } } },
    } as any,
    { allowQueriesIn: true }
  );

  // 1. Création NATIVE (`extraInfo` OBLIGATOIRE : sans lui, compType = « js »).
  const es = new EditorState(store.getRoot(), () => {}, false);
  const id = (es.getBottomResListComp(BottomResTypeEnum.Query) as any).add(es, {
    compType: "grist",
  });
  expect(typeof id).toBe("string");

  // 2. Le champ `table` existe et vaut "" (donc section courante).
  const q: any = (store.getRoot() as any).children.queries.children["0"];
  expect(q.children.comp.children.table.getView()).toBe("");

  // 3. Saisie par le contrôle NATIF (`changeValueAction`).
  q.children.comp.children.table.dispatch(
    q.children.comp.children.table.changeValueAction("Contacts")
  );

  // 4. Persisté et conforme.
  expect((store.toJsonValue() as any).queries[0].comp.table).toBe("Contacts");
  expect(() => assertDslAllowed(store.toJsonValue(), { allowQueriesIn: true })).not.toThrow();
});

// ===========================================================================
// 4 — EXÉCUTION : la table configurée est réellement utilisée
// ===========================================================================

/**
 * SDK Grist MINIMAL, en **lecture seule**, avec réponse MUTABLE.
 *
 * ⚠️ Le format de `fetchTable` est celui de Grist : des COLONNES, **avec une
 * colonne `id`**. `gristColumnsToRows` déduit le nombre de lignes de
 * `data.id.length` (`gristTypes.ts:174`) : sans `id`, le résultat est vide.
 * (Piège rencontré lors de la sonde de fraîcheur.)
 */
function installerSdk(recu: string[], reponsesInitiales?: Record<string, unknown[]>) {
  const reponses: Record<string, unknown[]> = reponsesInitiales ?? {
    Contacts: [{ nom: "Alice" }],
    Projets: [{ nom: "Section" }],
  };
  let abonnements = 0;

  const colonnes = (rows: unknown[]) => {
    const cols: Record<string, unknown[]> = { id: rows.map((_, i) => i + 1) };
    for (const r of rows as Record<string, unknown>[]) {
      for (const k of Object.keys(r)) (cols[k] ??= []).push(r[k]);
    }
    return cols;
  };

  (globalThis as any).grist = {
    ready: async () => {},
    // ⚠️ La table de la SECTION est `Projets` : elle DIFFÈRE de `Contacts`,
    //    ce qui rend la sélection de table observable.
    getSelectedTableId: () => "Projets",
    docApi: {
      listTables: async () => Object.keys(reponses),
      fetchTable: async (t: string) => {
        recu.push("fetchTable:" + t);
        if (t.startsWith("_grist")) return {};
        return colonnes(reponses[t] ?? []);
      },
    },
    /*
      ⚠️ `onRecords` ne pousse RIEN immédiatement : en production le flux est
      ASYNCHRONE. Pousser de façon synchrone ferait retourner `lastSnapshot`
      avant d'atteindre la lecture ciblée, et masquerait le chemin vérifié ici.
    */
    onRecords: (_cb: (rows: unknown[]) => void) => {
      abonnements += 1;
      recu.push("onRecords");
      return undefined;
    },
  };

  return {
    /** Change la réponse de `fetchTable` pour une table (fraîcheur). */
    setReponse: (table: string, rows: unknown[]) => {
      reponses[table] = rows;
    },
    getAbonnements: () => abonnements,
  };
}

/** Exécute la Query par le chemin NATIF (`getTypeSafeView`). */
async function executer(comp: unknown) {
  const store = new DslStore(dslQuery(comp), { allowQueriesIn: true });
  await store.prime();
  const q: any = (store.getRoot() as any).children.queries.children["0"];
  try {
    return await q.getTypeSafeView()({ queryId: "q1" }, undefined);
  } catch (e) {
    return { error: (e as Error).message };
  }
}

/**
 * ⚠️ ISOLATION OBLIGATOIRE — état au niveau MODULE dans `dataSource.ts`.
 *
 * `dataSource.ts` maintient un état partagé par TOUT le fichier de test :
 * `sdkSubscribed`, `tablesSubscribed`, `lastSnapshot`, `consumers`. Le SDK Grist
 * ne permet AUCUN désabonnement (`gristTypes.ts:13`).
 *
 * Sans remise à zéro, le premier test qui s'abonne empêche tous les tests
 * suivants d'appeler `onRecords` : `ensureSdkSubscription` sort immédiatement.
 *
 * ⚠️ DÉFAUT MESURÉ : `4c` passait **seul** mais échouait dans la suite. C'était
 * donc un défaut d'ISOLATION DES TESTS, pas de code de production.
 *
 * Le module expose `__resetGristSubscriptionForTests()` à cette fin exacte.
 * (`jest.resetModules()` a été essayé : il ne suffit pas, car `DslStore`
 * conserve une référence au module déjà évalué ; `jest.isolateModulesAsync`
 * casse l'identité des classes de comps — mesuré aussi.)
 */
afterEach(() => {
  delete (globalThis as any).grist;
  __resetGristSubscriptionForTests();
});

test("4a — une table CONFIGURÉE est LUE via `fetchTable`", async () => {
  const recu: string[] = [];
  installerSdk(recu);
  const res: any = await executer({ table: "Contacts" });

  /*
    ⚠️ CORRECTION DE CONCEPTION — mesurée, pas supposée.

    J'avais d'abord fait porter la table à `onRecords` (`options.table`). Un
    test EXISTANT l'a détecté : `onRecords` ne rend AUCUN désabonnement
    (`gristTypes.ts:13`), donc s'abonner par table **fuiterait définitivement**
    (`dataSource.test.ts: « deux INSTANCES de source partagent le même
    abonnement SDK »`, qui exige `abonnements === 1`).

    Le module conserve donc UN SEUL abonnement — celui de la section — et c'est
    la LECTURE qui porte la table : `fetchTable("Contacts")`.

    ⚠️ On vérifie donc `fetchTable:Contacts`, et non plus `onRecords:Contacts`.
  */
  expect(recu).toContain("fetchTable:Contacts");
  expect(res.success).toBe(true);
});

test("4b — SANS table : le comportement historique est préservé", async () => {
  const recu: string[] = [];
  installerSdk(recu);
  const res: any = await executer({});

  // ⚠️ Aucune option passée : appel identique à l'historique.
  expect(recu).toContain("onRecords");
  // ⚠️ Aucune table explicite : la lecture vise la SECTION.
  expect(recu).toContain("fetchTable:Projets");
  expect(res.success).toBe(true);
});

test("4c — `table: \"\"` équivaut à l'absence de table", async () => {
  const recu: string[] = [];
  installerSdk(recu);
  const res: any = await executer({ table: "" });
  // ⚠️ `""` = section courante : on lit `Projets`, la table de la section.
  expect(recu).toContain("fetchTable:Projets");
  expect(res.success).toBe(true);
});

test("4d — une table INEXISTANTE produit un résultat GÉRÉ, sans crash", async () => {
  const recu: string[] = [];
  installerSdk(recu);

  // ⚠️ Grist ne connaît pas cette table : `fetchTable` et le flux rendent vide.
  const res: any = await executer({ table: "TableQuiNExistePas" });

  // Le Studio ne plante pas : la Query rend un résultat exploitable.
  expect(res.error).toBeUndefined();
  expect(res.success).toBe(true);
  expect(Array.isArray(res.data)).toBe(true);
});

test("4e — l'exécution passe par l'adaptateur Grist existant", async () => {
  const recu: string[] = [];
  installerSdk(recu);
  await executer({ table: "Contacts" });

  // ⚠️ Le préchauffage de typage est le signe que le chemin Grist est bien pris.
  expect(recu).toContain("fetchTable:_grist_Tables");
});

test("4f — `executeQuery` déclenche bien la Query et l'état natif suit", async () => {
  const recu: string[] = [];
  installerSdk(recu);

  const store = new DslStore(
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
                    comp: { queryName: "chargerContacts", queryVariables: [] },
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
    { allowQueriesIn: true }
  );

  // La découverte par le sélecteur natif.
  const es = new EditorState(store.getRoot(), () => {}, false);
  const noms = Object.values(es.getQueriesComp().getView()).map((i: any) =>
    i.children.name.getView()
  );
  expect(noms).toContain("chargerContacts");

  // Le déclenchement.
  const btn: any = (store.getRoot() as any).children.ui.children.comp.children.items.children.b
    .children.comp;
  const ret = btn.children.onEvent.getView()("click");
  if (ret) await Promise.allSettled([ret]);
  for (let i = 0; i < 10; i++) await new Promise((r) => setTimeout(r, 20));

  // ⚠️ Les états NATIFS restent disponibles.
  const q: any = (store.getRoot() as any).children.queries.children["0"];
  expect(q.children.code?.getView?.()).toBe("SUCCESS");
  // La table configurée a bien été lue.
  expect(recu).toContain("fetchTable:Contacts");
});

// ===========================================================================
// 4g — FRAÎCHEUR DES LECTURES (P5.8.D.2.C.2.A.1)
//
// ⚠️ DÉFAUT MESURÉ PUIS CORRIGÉ.
//
// `dataSource.ts` garde `lastSnapshot`, un cache de MODULE alimenté par
// `onRecords` — donc par le flux de la SECTION. Il était rendu SANS CONDITION,
// y compris pour une table explicite. Conséquence mesurée :
//
//     exec1 (Contacts) → ["Alice"]      puis lastSnapshot = ["Alice"]
//     la source change → Bob
//     exec2 (Contacts) → ["Alice"]      ← ANCIEN : `fetchTable` jamais rappelé
//     autre source (Projets) → ["Alice"] ← recevait le cache d'une AUTRE table
//
// La correction rend l'intention EXPLICITE (`tableIsExplicit`) : une table
// choisie par l'auteur est toujours relue ; le cache ne sert que la section.
// ===========================================================================

test("4g — une table explicite est RELUE à chaque exécution (Alice → Bob)", async () => {
  const recu: string[] = [];
  const sdk = installerSdk(recu, { Contacts: [{ nom: "Alice" }] });

  const store = new DslStore(dslQuery({ table: "Contacts" }), { allowQueriesIn: true });
  await store.prime();
  const q: any = () => (store.getRoot() as any).children.queries.children["0"];

  // 1. Première exécution → Alice.
  const r1: any = await q().getTypeSafeView()({ queryId: "q1" }, undefined);
  expect(r1.data).toEqual([{ id: 1, nom: "Alice" }]);

  // 2. La source change.
  sdk.setReponse("Contacts", [{ nom: "Bob" }]);

  // 3. Deuxième exécution → doit voir Bob, PAS Alice.
  const r2: any = await q().getTypeSafeView()({ queryId: "q1" }, undefined);
  expect(r2.data).toEqual([{ id: 1, nom: "Bob" }]);
  expect(JSON.stringify(r2.data)).not.toContain("Alice");

  // ⚠️ La preuve que la lecture a bien eu lieu à nouveau.
  const lectures = recu.filter((r) => r === "fetchTable:Contacts");
  expect(lectures.length).toBeGreaterThanOrEqual(2);
});

test("4h — un troisième changement est également vu (pas de cache figé)", async () => {
  const recu: string[] = [];
  const sdk = installerSdk(recu, { Contacts: [{ nom: "Alice" }] });

  const store = new DslStore(dslQuery({ table: "Contacts" }), { allowQueriesIn: true });
  await store.prime();
  const q: any = () => (store.getRoot() as any).children.queries.children["0"];

  await q().getTypeSafeView()({ queryId: "q1" }, undefined);
  sdk.setReponse("Contacts", [{ nom: "Bob" }]);
  const r2: any = await q().getTypeSafeView()({ queryId: "q1" }, undefined);
  expect(r2.data).toEqual([{ id: 1, nom: "Bob" }]);

  sdk.setReponse("Contacts", [{ nom: "Carol" }]);
  const r3: any = await q().getTypeSafeView()({ queryId: "q1" }, undefined);
  expect(r3.data).toEqual([{ id: 1, nom: "Carol" }]);
});

test("4i — l'abonnement `onRecords` reste UNIQUE malgré plusieurs exécutions", async () => {
  const recu: string[] = [];
  const sdk = installerSdk(recu, { Contacts: [{ nom: "Alice" }] });

  const store = new DslStore(dslQuery({ table: "Contacts" }), { allowQueriesIn: true });
  await store.prime();
  const q: any = () => (store.getRoot() as any).children.queries.children["0"];

  // ⚠️ Trois exécutions, et une SECONDE source sur une AUTRE table.
  for (let i = 0; i < 3; i++) {
    await q().getTypeSafeView()({ queryId: "q1" }, undefined);
  }
  const autre = new DslStore(dslQuery({ table: "Projets" }, "autre"), { allowQueriesIn: true });
  await autre.prime();
  const qa: any = (autre.getRoot() as any).children.queries.children["0"];
  await qa.getTypeSafeView()({ queryId: "q1" }, undefined);

  // ⚠️ Contrainte du SDK : `onRecords` ne se désabonne pas. Un abonnement par
  //    table fuiterait donc définitivement. On en exige UN SEUL.
  expect(sdk.getAbonnements()).toBe(1);
});

test("4j — `@section` conserve le cache du flux (comportement historique)", async () => {
  const recu: string[] = [];
  const sdk = installerSdk(recu, { Projets: [{ nom: "Section" }] });

  /*
    ⚠️ `createGristDataSource("Projets")` SANS `explicit` a la sémantique de la
    SECTION — c'est l'usage de `studioPage.tsx:978`, où `"Projects"` désigne la
    table de la section, pas une cible distincte.
  */
  const { createGristDataSource } = await import("@gristblocks/grist-bridge");
  const s = createGristDataSource("Projets");
  const r1 = await s.fetchRows();
  expect(r1).toEqual([{ id: 1, nom: "Section" }]);
  expect(sdk.getAbonnements()).toBe(1);
});

// ===========================================================================
// 5 — SÉCURITÉ
// ===========================================================================

test("5a — aucun chemin d'écriture Grist n'est utilisé", async () => {
  const recu: string[] = [];
  installerSdk(recu);
  await executer({ table: "Contacts" });

  // ⚠️ Seules des lectures ont été appelées.
  const interdits = ["applyUserActions", "AddRecord", "UpdateRecord", "RemoveRecord"];
  for (const i of interdits) {
    expect(recu.some((r) => r.includes(i))).toBe(false);
  }
  // Et le SDK simulé n'expose AUCUNE méthode d'écriture.
  expect((globalThis as any).grist.docApi.applyUserActions).toBeUndefined();
});

test("5b — les listes blanches restent inchangées", async () => {
  const { ALLOWED_QUERY_COMP_TYPES, ALLOWED_QUERY_COMP_CONFIG } = await import("@gristblocks/grist-bridge");
  expect([...ALLOWED_QUERY_COMP_TYPES]).toEqual(["grist"]);
  // ⚠️ Une SEULE clé ouverte, et c'est un nom — pas du code.
  expect([...ALLOWED_QUERY_COMP_CONFIG.grist]).toEqual(["table"]);

  const { ALLOWED_ACTIONS, ALLOWED_TEMP_STATE_METHODS } = await import("@gristblocks/grist-bridge");
  // ⚠️ Liste attendue centralisée : voir `testSupport/actionWhitelist.ts`.
  expect([...ALLOWED_ACTIONS].sort()).toEqual([...EXPECTED_ALLOWED_ACTIONS]);
  expect([...ALLOWED_TEMP_STATE_METHODS]).toEqual(["setValue"]);
});

test("5c — d'autres types de Query restent refusés", () => {
  for (const compType of ["js", "alasql", "restApi", "streamApi"]) {
    const dsl: any = dslQuery({});
    dsl.queries[0].compType = compType;
    expect(() => assertDslAllowed(dsl, { allowQueriesIn: true })).toThrow(DslGuardError);
  }
});
