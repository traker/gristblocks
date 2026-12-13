/**
 * GristBlocks — P5.8.D.2.C.2.B : panneau natif des Queries.
 *
 * ## Ce que ce lot ajoute
 *
 * Un panneau dans le Studio pour **créer, renommer, configurer et supprimer**
 * une Query Grist, en réutilisant les composants NATIFS (`BottomSidebar`,
 * `getPropertyView()`, `bottomResList.add/delete`).
 *
 * ## ⚠️ Le piège central : `compType`
 *
 * `QueryListComp.add()` fait `compType = extraInfo?.compType || "js"`
 * (`queryComp.tsx:784`). **Sans `extraInfo`, la Query créée est de type `js`** —
 * refusée par le garde, et porteuse de JavaScript persisté.
 *
 * C'est le point le plus fragile du panneau, et le premier test le vérifie.
 */
import { loadComps } from "comps";
import React from "react";
import { render } from "@testing-library/react";
import { default as AntApp } from "antd/es/app";
import GlobalInstances from "lowcoder-design/src/components/GlobalInstances";
import { DslStore } from "./dslStore";
import { assertDslAllowed, DslGuardError, __resetGristSubscriptionForTests } from "@gristblocks/grist-bridge";
import { EditorState } from "comps/editorState";
import { BottomResTypeEnum } from "types/bottomRes";
import { QUERY_COMP_TYPE } from "./QueriesPanel";
// ⚠️ État au niveau MODULE dans `dataSource.ts` (`sdkSubscribed`, `lastSnapshot`,
// `consumers`) : sans remise à zéro, le premier test qui s'abonne empêche les
// suivants d'observer leur propre abonnement — défaut rencontré en C.2.A.1.
import { EXPECTED_ALLOWED_ACTIONS } from "./testSupport/actionWhitelist";

beforeAll(async () => {
  await loadComps();
});

const L = (i: string, y = 0) => ({ i, x: 0, y, w: 8, h: 5 });

/** DSL du Studio : un Button, plus les Queries créées par le panneau. */
const dslStudio = (queries: unknown[] = []) =>
  ({
    ui: {
      layout: { b: L("b") },
      items: {
        b: {
          compType: "button",
          name: "b",
          comp: { text: "C" },
        },
      },
    },
    ...(queries.length > 0 ? { queries } : {}),
  } as any);

const bouton = (store: DslStore): any =>
  (store.getRoot() as any).children.ui.children.comp.children.items.children.b.children.comp;

const queryA = (store: DslStore, index = "0"): any =>
  (store.getRoot() as any).children.queries.children[index];

const lireEtat = (store: DslStore, index = "0") =>
  queryA(store, index).children.data?.getView?.();

const listeQueries = (store: DslStore): any[] => (store.toJsonValue() as any).queries ?? [];

const editorDe = (store: DslStore) => new EditorState(store.getRoot(), () => {}, false);

/** Le comp de liste natif : c'est LUI qui porte `add` / `delete`. */
const listeNative = (es: EditorState) =>
  es.getBottomResListComp(BottomResTypeEnum.Query) as any;

const settle = async () => {
  for (let i = 0; i < 8; i++) await new Promise((r) => setTimeout(r, 20));
};

// ===========================================================================
// 1 — CRÉATION NATIVE `grist` (le piège `js`)
// ===========================================================================

test("1 — la création passe par `{ compType: \"grist\" }` et NON `js`", () => {
  const store = new DslStore(dslStudio(), { allowQueriesIn: true });
  const es = editorDe(store);

  const id = listeNative(es).add(es, { compType: QUERY_COMP_TYPE });

  const q = listeQueries(store)[0];
  // ⭐ Le point critique : le type est `grist`, pas le défaut `js`.
  expect(q.compType).toBe("grist");
  expect(q.compType).not.toBe("js");
  expect(typeof id).toBe("string");
  expect(q.name).toBe(id);
});

test("1b — SANS `extraInfo`, la création produit bien `js` (le piège est réel)", () => {
  /*
    ⚠️ Ce test DOCUMENTE le piège, il ne le valide pas.

    Il prouve que l'oubli de `extraInfo` mène à `js` — donc que la garde du
    panneau (`QUERY_COMP_TYPE`) est NÉCESSAIRE. Si un jour Lowcoder change son
    défaut, ce test échouera et signalera que la protection peut être revue.
  */
  const store = new DslStore(dslStudio(), { allowQueriesIn: true });
  const es = editorDe(store);

  expect(() => listeNative(es).add(es)).toThrow(DslGuardError);
});

test("1c — le nom généré est valide et unique", () => {
  const store = new DslStore(dslStudio(), { allowQueriesIn: true });
  const liste = listeNative(editorDe(store));

  const ids = [
    liste.add(editorDe(store), { compType: QUERY_COMP_TYPE }),
    liste.add(editorDe(store), { compType: QUERY_COMP_TYPE }),
    liste.add(editorDe(store), { compType: QUERY_COMP_TYPE }),
  ];
  expect(new Set(ids).size).toBe(3);

  const noms = listeQueries(store).map((q: any) => q.name);
  expect(new Set(noms).size).toBe(noms.length);
  // Et le DSL complet reste conforme.
  expect(() => assertDslAllowed(store.toJsonValue(), { allowQueriesIn: true })).not.toThrow();
});

test("1d — la Query créée est IMMÉDIATEMENT reconnue par dslGuard", () => {
  const store = new DslStore(dslStudio(), { allowQueriesIn: true });
  listeNative(editorDe(store)).add(editorDe(store), { compType: QUERY_COMP_TYPE });

  // ⚠️ Aucun état intermédiaire invalide : la Query naît conforme.
  expect(() => assertDslAllowed(store.toJsonValue(), { allowQueriesIn: true })).not.toThrow();
});

test("1e — la Query apparaît dans les ressources natives (`getQueriesComp`)", () => {
  const store = new DslStore(dslStudio(), { allowQueriesIn: true });
  const id = listeNative(editorDe(store)).add(editorDe(store), { compType: QUERY_COMP_TYPE });

  const noms = Object.values(editorDe(store).getQueriesComp().getView()).map((i: any) =>
    i.children.name.getView()
  );
  expect(noms).toContain(id);
});

test("1f — aucun champ ni type non autorisé n'est ajouté", () => {
  const store = new DslStore(dslStudio(), { allowQueriesIn: true });
  listeNative(editorDe(store)).add(editorDe(store), { compType: QUERY_COMP_TYPE });

  const q: any = listeQueries(store)[0];
  // ⚠️ La configuration du type `grist` se limite à `table` (C.2.A).
  expect(Object.keys(q.comp)).toEqual(["table"]);
  expect(q.compType).toBe("grist");
});

// ===========================================================================
// 2 — REJET DE `js` ET DES AUTRES TYPES
// ===========================================================================

test("2 — les types non autorisés restent REFUSÉS par le garde", () => {
  for (const type of ["js", "alasql", "restApi", "streamApi", "mysql"]) {
    const dsl: any = dslStudio([
      { compType: type, comp: {}, id: "q1", name: "q", order: 1, triggerType: "manual" },
    ]);
    expect(() => assertDslAllowed(dsl, { allowQueriesIn: true })).toThrow(DslGuardError);
  }
});

test("2b — le panneau n'expose QUE `grist`", async () => {
  const fs = await import("fs");
  const path = await import("path");
  const src = await fs.promises.readFile(path.join(__dirname, "QueriesPanel.tsx"), "utf8");

  /*
    ⚠️ On analyse le CODE SEUL : les commentaires CITENT les types interdits
    pour expliquer le piège. Sans ce nettoyage, le test échouerait à cause de sa
    propre documentation (même leçon que D.2.B.1).
  */
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");

  // Le type est passé EXPLICITEMENT à `add`.
  expect(code).toMatch(/add\(editorState, \{ compType: QUERY_COMP_TYPE \}\)/);
  expect(code).toMatch(/export const QUERY_COMP_TYPE = "grist"/);
  // Aucun autre type n'est créable.
  for (const interdit of ["alaslay", "restApi", "streamApi", '"js"']) {
    expect(code).not.toContain(interdit.replace("alaslay", "alasql"));
  }
});

// ===========================================================================
// 3 — RENOMMAGE, CONFIGURATION, SUPPRESSION
// ===========================================================================

test("3 — renommage en `chargerContacts`", () => {
  const store = new DslStore(dslStudio(), { allowQueriesIn: true });
  const id = listeNative(editorDe(store)).add(editorDe(store), { compType: QUERY_COMP_TYPE });

  const ch: any = (store.getRoot() as any).children.queries.children;
  const key = Object.keys(ch).find((k) => ch[k].children.name.getView() === id)!;
  ch[key].children.name.dispatch(ch[key].children.name.changeValueAction("chargerContacts"));

  expect(listeQueries(store)[0].name).toBe("chargerContacts");
  expect(() => assertDslAllowed(store.toJsonValue(), { allowQueriesIn: true })).not.toThrow();
});

test("3b — configuration de la table via le contrôle NATIF", () => {
  const store = new DslStore(dslStudio(), { allowQueriesIn: true });
  listeNative(editorDe(store)).add(editorDe(store), { compType: QUERY_COMP_TYPE });

  // La table démarre à "" → section courante.
  const table = () => queryA(store).children.comp.children.table;
  expect(table().getView()).toBe("");

  table().dispatch(table().changeValueAction("Contacts"));
  expect(listeQueries(store)[0].comp.table).toBe("Contacts");
});

test("3c — la table peut être modifiée ULTÉRIEUREMENT", () => {
  const store = new DslStore(dslStudio(), { allowQueriesIn: true });
  listeNative(editorDe(store)).add(editorDe(store), { compType: QUERY_COMP_TYPE });
  const table = () => queryA(store).children.comp.children.table;

  table().dispatch(table().changeValueAction("Contacts"));
  expect(listeQueries(store)[0].comp.table).toBe("Contacts");

  // ⚠️ Retour à la section : `""` reste accepté.
  table().dispatch(table().changeValueAction(""));
  expect(listeQueries(store)[0].comp.table).toBe("");
});

test("3d — suppression retire la Query du DSL", () => {
  /*
    ⚠️ DÉPENDANCE NATIVE : `QueryListComp.delete` termine par
    `messageInstance.success(...)` (`queryComp.tsx:904`). Or `messageInstance`
    n'est renseigné que par `<GlobalInstances />` — même dépendance que pour les
    Temporary States (D.2.B) et l'action `message` (C.2.1).

    Sans ce montage, toute suppression lève.
  */
  render(React.createElement(AntApp, null, React.createElement(GlobalInstances)));

  const store = new DslStore(dslStudio(), { allowQueriesIn: true });
  const liste = listeNative(editorDe(store));
  const id = liste.add(editorDe(store), { compType: QUERY_COMP_TYPE });
  expect(listeQueries(store).some((q: any) => q.name === id)).toBe(true);

  listeNative(editorDe(store)).delete(id);
  expect(listeQueries(store).some((q: any) => q.name === id)).toBe(false);
});

// ===========================================================================
// 4 — EXÉCUTION via `executeQuery`
// ===========================================================================

/** SDK Grist fictif, LECTURE SEULE, avec réponse mutable. */
function installerSdk(recu: string[], reponses: Record<string, unknown[]>) {
  let abonnements = 0;
  const ecritures: string[] = [];
  (globalThis as any).grist = {
    ready: async () => {},
    getSelectedTableId: () => "Projets",
    docApi: {
      listTables: async () => Object.keys(reponses),
      fetchTable: async (t: string) => {
        recu.push("fetchTable:" + t);
        if (t.startsWith("_grist")) return {};
        const rows = (reponses[t] ?? []) as Record<string, unknown>[];
        const cols: Record<string, unknown[]> = { id: rows.map((_, i) => i + 1) };
        for (const r of rows) for (const k of Object.keys(r)) (cols[k] ??= []).push(r[k]);
        return cols;
      },
      // ⚠️ Exposées pour PROUVER qu'elles ne sont jamais appelées.
      applyUserActions: async () => { ecritures.push("applyUserActions"); return {}; },
      addRecords: async () => { ecritures.push("addRecords"); return {}; },
      updateRecords: async () => { ecritures.push("updateRecords"); return {}; },
      removeRecords: async () => { ecritures.push("removeRecords"); return {}; },
    },
    onRecords: () => { abonnements += 1; recu.push("onRecords"); return undefined; },
  };
  return { abonnements: () => abonnements, ecritures };
}

afterEach(() => {
  delete (globalThis as any).grist;
  __resetGristSubscriptionForTests();
});

/** DSL complet : Button avec `executeQuery` + une Query `chargerContacts`. */
const dslExecution = (table: string) =>
  ({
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
        comp: { table },
        id: "q1",
        name: "chargerContacts",
        order: 1,
        triggerType: "manual",
      },
    ],
  } as any);

test("4 — `executeQuery` déclenche la Query et rend la table configurée", async () => {
  const recu: string[] = [];
  installerSdk(recu, { Contacts: [{ nom: "Alice" }], Projets: [{ nom: "Section" }] });

  const store = new DslStore(dslExecution("Contacts"), { allowQueriesIn: true });
  await store.prime();

  // La découverte par le sélecteur natif.
  const noms = Object.values(editorDe(store).getQueriesComp().getView()).map((i: any) =>
    i.children.name.getView()
  );
  expect(noms).toContain("chargerContacts");

  const ret = bouton(store).children.onEvent.getView()("click");
  if (ret) await Promise.allSettled([ret]);
  await settle();

  // ⭐ Résultat de la table configurée, PAS de la section.
  expect(JSON.stringify(lireEtat(store))).toContain("Alice");
  expect(JSON.stringify(lireEtat(store))).not.toContain("Section");
  // États natifs disponibles.
  expect(queryA(store).children.code.getView()).toBe("SUCCESS");
});

test("4b — une Query ciblant `@section` fonctionne (table vide)", async () => {
  const recu: string[] = [];
  installerSdk(recu, { Contacts: [{ nom: "Alice" }], Projets: [{ nom: "Section" }] });

  const store = new DslStore(dslExecution(""), { allowQueriesIn: true });
  await store.prime();

  const ret = bouton(store).children.onEvent.getView()("click");
  if (ret) await Promise.allSettled([ret]);
  await settle();

  // ⚠️ Table vide → lecture de la SECTION (`Projets`).
  expect(JSON.stringify(lireEtat(store))).toContain("Section");
  expect(queryA(store).children.code.getView()).toBe("SUCCESS");
});

test("4c — aucune écriture Grist, et un seul abonnement", async () => {
  const recu: string[] = [];
  const sdk = installerSdk(recu, { Contacts: [{ nom: "Alice" }] });

  const store = new DslStore(dslExecution("Contacts"), { allowQueriesIn: true });
  await store.prime();
  const ret = bouton(store).children.onEvent.getView()("click");
  if (ret) await Promise.allSettled([ret]);
  await settle();

  expect(sdk.ecritures).toEqual([]);
  expect(sdk.abonnements()).toBe(1);
});

test("4d — pas de fuite d'abonnement sur plusieurs créations et exécutions", async () => {
  const recu: string[] = [];
  const sdk = installerSdk(recu, { Contacts: [{ nom: "Alice" }] });

  const store = new DslStore(dslStudio(), { allowQueriesIn: true });
  const liste = listeNative(editorDe(store));
  for (let i = 0; i < 3; i++) {
    liste.add(editorDe(store), { compType: QUERY_COMP_TYPE });
  }
  await store.prime();

  // Exécuter les trois.
  for (let i = 0; i < 3; i++) {
    const q: any = (store.getRoot() as any).children.queries.children[String(i)];
    await q.getTypeSafeView()({ queryId: "q" + i }, undefined);
  }
  expect(sdk.abonnements()).toBe(1);
});

// ===========================================================================
// 5 — PERSISTANCE
// ===========================================================================

test("5 — création, renommage et table survivent au rechargement", () => {
  const store = new DslStore(dslStudio(), { allowQueriesIn: true });
  const id = listeNative(editorDe(store)).add(editorDe(store), { compType: QUERY_COMP_TYPE });

  const ch: any = (store.getRoot() as any).children.queries.children;
  const key = Object.keys(ch).find((k) => ch[k].children.name.getView() === id)!;
  ch[key].children.name.dispatch(ch[key].children.name.changeValueAction("chargerContacts"));
  const table = () => queryA(store).children.comp.children.table;
  table().dispatch(table().changeValueAction("Contacts"));

  const sauvegarde = JSON.stringify(store.toJsonValue());
  const recharge = new DslStore(JSON.parse(sauvegarde), { allowQueriesIn: true });

  const q: any = (recharge.toJsonValue() as any).queries[0];
  expect(q.name).toBe("chargerContacts");
  expect(q.comp.table).toBe("Contacts");
  expect(q.compType).toBe("grist");
  expect(JSON.stringify(recharge.toJsonValue())).toBe(sauvegarde);
});

test("5b — la référence dans `executeQuery` survit au rechargement", () => {
  const store = new DslStore(dslExecution("Contacts"), { allowQueriesIn: true });
  const sauvegarde = JSON.stringify(store.toJsonValue());
  const recharge = new DslStore(JSON.parse(sauvegarde), { allowQueriesIn: true });

  const onEvent: any = (recharge.toJsonValue() as any).ui.items.b.comp.onEvent;
  expect(onEvent[0].handler.comp.queryName).toBe("chargerContacts");
  // Et la cible existe toujours.
  expect((recharge.toJsonValue() as any).queries[0].name).toBe("chargerContacts");
});

test("5c — une Query ANCIENNE (sans `comp.table`) se recharge sans migration", async () => {
  const store = new DslStore(
    dslStudio([
      { compType: "grist", comp: {}, id: "q1", name: "ancienne", order: 1, triggerType: "manual" },
    ]),
    { allowQueriesIn: true }
  );
  // Le contrôle rend `""` → section courante.
  expect(queryA(store).children.comp.children.table.getView()).toBe("");
});

// ===========================================================================
// 6 — INTÉGRATION VISUELLE
// ===========================================================================

test("6 — le panneau est monté, avec un sélecteur de ressource partagé", async () => {
  const fs = await import("fs");
  const path = await import("path");
  const src = await fs.promises.readFile(path.join(__dirname, "studioPage.tsx"), "utf8");

  // Le panneau est passé à `LowcoderPreview` (rendu dans les providers).
  expect(src).toMatch(/queriesPanel=\{<QueriesPanel \/>\}/);
  // La cible du portail existe.
  expect(src).toMatch(/id="gristblocks-queries-slot"/);
  // ⚠️ Les DEUX panneaux partagent la MÊME hauteur : aucune réservation en plus.
  expect(src).toMatch(/const PANNEAU_BAS_H = \d+/);
  // Le sélecteur d'onglets.
  expect(src).toMatch(/gb-tab-tempstates/);
  expect(src).toMatch(/gb-tab-queries/);
});

test("6b — aucune hauteur réservée en double, aucune marge négative", async () => {
  const fs = await import("fs");
  const path = await import("path");
  const src = await fs.promises.readFile(path.join(__dirname, "studioPage.tsx"), "utf8");

  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
  // ⚠️ Leçon de D.2.B.1 : pas de réservation redondante.
  expect(code).not.toMatch(/marginBottom: PANNEAU_BAS_H/);
  expect(code).not.toMatch(/marginTop: -\d/);
  expect(code).not.toMatch(/marginBottom: -\d/);
});

test("6d — les DEUX portails relisent leur cible (régression : panneau vide)", async () => {
  const fs = await import("fs");
  const path = await import("path");
  const src = await fs.promises.readFile(path.join(__dirname, "LowcoderPreview.tsx"), "utf8");

  /*
    ⚠️ RÉGRESSION MESURÉE, puis corrigée.

    `studioPage` ne monte que la cible de l'onglet ACTIF : changer d'onglet
    DÉTRUIT le nœud cible et en crée un AUTRE. Les portails résolvaient leur
    cible une seule fois, au montage — ils gardaient donc une référence vers un
    élément détaché, et React y écrivait dans le vide.

    Mesure en navigateur AVANT correction :

        montage initial        → 93 nœuds
        clic « Queries »       → 93 nœuds
        retour sur TS          →  0 nœud     ← VIDE, définitivement

    ⚠️ La cause profonde est l'ORDRE DES EFFETS : React exécute les effets des
    ENFANTS avant ceux du PARENT. `studioPage` (parent) monte la cible ;
    `LowcoderPreview` (enfant) la cherche — une recherche synchrone unique peut
    donc tomber trop tôt. Le correctif réessaie sur quelques images.

    ⚠️ Ce test verrouille la SYMÉTRIE : les deux portails doivent suivre le
    même modèle. C'est son absence qui avait laissé le défaut se produire côté
    Temporary States, alors qu'il était déjà corrigé côté Queries.
  */
  const portails = src.match(/document\.getElementById\("gristblocks-(tempstates|queries)-slot"\)/g) ?? [];
  expect(portails.length).toBe(2);

  // ⚠️ Les deux doivent réessayer (et non tenter une seule fois).
  const reessais = src.match(/essais\+\+ < 10/g) ?? [];
  expect(reessais.length).toBe(2);

  // ⚠️ Et les deux doivent dépendre de l'onglet actif.
  const deps = src.match(/\}, \[activeResourceTab\]\)/g) ?? [];
  expect(deps.length).toBe(2);
});

test("6c — une SEULE cible de ressource est montée à la fois", async () => {
  const fs = await import("fs");
  const path = await import("path");
  const src = await fs.promises.readFile(path.join(__dirname, "studioPage.tsx"), "utf8");

  /*
    ⚠️ P5.8.D.2.C.2.B.2 — assertion INVERSÉE, et c'est délibéré.

    C.2.B montait LES DEUX panneaux (l'un en `display: none`) pour préserver
    l'état local. C'était la cause du scintillement : les deux exécutent l'effet
    de synchronisation de `BottomSidebar` sur le MÊME `refTree` partagé, et se
    repoussaient mutuellement les ressources (mesuré : 4 entrées pour 2
    ressources, ~2 600 mutations DOM en 4 s).

    On ne monte donc QUE l'onglet actif — ce qui est aussi l'invariant natif
    (Lowcoder ne monte qu'un seul `BottomSidebar`, `BottomContent.tsx:139`).

    ⚠️ La sélection n'est PAS perdue : elle vit dans l'`EditorStore`, pas dans
    l'état local du panneau.
  */
  // Montage conditionnel, et PLUS de `display: none` sur les cibles.
  expect(src).toMatch(/resourceTab === "tempStates" &&/);
  expect(src).toMatch(/resourceTab === "queries" &&/);
  expect(src).not.toMatch(/display: resourceTab === "tempStates"/);
});

// ===========================================================================
// 7 — SÉCURITÉ
// ===========================================================================

test("7 — les listes blanches restent inchangées", async () => {
  const { ALLOWED_QUERY_COMP_TYPES, ALLOWED_QUERY_COMP_CONFIG } = await import("@gristblocks/grist-bridge");
  const { ALLOWED_ACTIONS, ALLOWED_TEMP_STATE_METHODS } = await import("@gristblocks/grist-bridge");

  expect([...ALLOWED_QUERY_COMP_TYPES]).toEqual(["grist"]);
  expect([...ALLOWED_QUERY_COMP_CONFIG.grist]).toEqual(["table"]);
  // ⚠️ Liste attendue centralisée : voir `testSupport/actionWhitelist.ts`.
  expect([...ALLOWED_ACTIONS].sort()).toEqual([...EXPECTED_ALLOWED_ACTIONS]);
  expect([...ALLOWED_TEMP_STATE_METHODS]).toEqual(["setValue"]);
});

test("7b — le drapeau expérimental ne rend pas le nom de table exécutable", () => {
  const dsl = dslExecution("{{ Contacts }}");
  for (const allowExpressionsIn of [false, true]) {
    expect(() =>
      assertDslAllowed(dsl, { allowQueriesIn: true, allowExpressionsIn })
    ).toThrow(DslGuardError);
  }
});
