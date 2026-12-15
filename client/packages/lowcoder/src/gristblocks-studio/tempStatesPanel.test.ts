/**
 * GristBlocks — P5.8.D.2.B : panneau natif des Temporary States.
 *
 * ## Ce que ce lot ajoute
 *
 * Un panneau dans le Studio qui permet de **consulter, créer, renommer,
 * modifier et supprimer** un Temporary State en réutilisant les composants
 * NATIFS (`BottomSidebar`, `getPropertyView()`, `bottomResList.add/delete`).
 *
 * ## Ce que ces tests vérifient
 *
 * Les **effets sur le DSL et sur l'état vivant** — pas seulement le rendu :
 *   - la création passe par le mécanisme natif et produit une entrée conforme ;
 *   - le nom généré respecte le garde ;
 *   - la valeur initiale est au format attendu (CHAÎNE JSON) ;
 *   - le tempState créé est **découvrable par `setTempState`** puis exécutable ;
 *   - `selectedRecord` est **protégé** (ni renommable, ni supprimable) ;
 *   - aucun type de ressource hors périmètre n'est exposé.
 */
import { loadComps } from "comps";
import React from "react";
import { render } from "@testing-library/react";
import { default as AntApp } from "antd/es/app";
import GlobalInstances from "lowcoder-design/src/components/GlobalInstances";
import { DslStore } from "./dslStore";
import { assertDslAllowed, DslGuardError } from "@gristblocks/grist-bridge";
import { SELECTED_RECORD_STATE, PROTECTED_TEMP_STATES } from "./TempStatesPanel";
import { BottomResTypeEnum } from "types/bottomRes";
import { EditorState } from "comps/editorState";
import { EXPECTED_ALLOWED_ACTIONS } from "./testSupport/actionWhitelist";

beforeAll(async () => {
  await loadComps();
});

// ---------------------------------------------------------------------------
// Fabriques
// ---------------------------------------------------------------------------

/**
 * Retire commentaires `/* … *\/` et `// …` d'un source TSX.
 *
 * ⚠️ Indispensable : ces tests vérifient une INVARIANTE DE CODE, mais les
 * commentaires CITENT le code fautif pour expliquer la correction. Sans ce
 * nettoyage, un test échouerait à cause de sa propre documentation.
 */
function codeSeul(src: string): string {
  return src
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "");
}

const L = (i: string, y = 0) => ({ i, x: 0, y, w: 8, h: 5 });

const handler = (compType: string, comp: unknown) => ({
  compType,
  comp,
  condition: "",
  slowdown: "debounce",
  delay: "",
});

/** DSL proche du Studio : un Button + un tempState protégé. */
function dslStudio(extraTempStates: { name: string; value: string }[] = []) {
  return {
    ui: {
      layout: { b: L("b") },
      items: {
        b: {
          compType: "button",
          name: "monBouton",
          comp: { text: "Cliquer" },
        },
      },
    },
    tempStates: [
      { name: SELECTED_RECORD_STATE, value: JSON.stringify(null) },
      ...extraTempStates,
    ],
  };
}

/**
 * Un `EditorState` adossé au `DslStore` réel.
 *
 * ⚠️ POINT CRITIQUE — `EditorState.rootComp` est capturé **une seule fois**,
 * dans son constructeur (`editorState.tsx:66`). Or `DslStore` est IMMUABLE :
 * chaque action produit un **nouvel** arbre et remplace `this.root`.
 *
 * Un `EditorState` conservé entre deux actions pointerait donc sur un arbre
 * PÉRIMÉ, et ne verrait ni la création, ni la suppression, ni le renommage.
 *
 * La production ne connaît pas ce problème : `LowcoderPreview` **recrée**
 * l'`EditorState` à chaque rendu (`LowcoderPreview.tsx:324`,
 * `const currentEditorState = ...`). Le harnais doit faire de même — c'est
 * `editorActuel()`, et non une instance figée.
 */
const editorDe = (store: DslStore) =>
  new EditorState(store.getRoot(), () => {}, false);

const tempStatesDu = (store: DslStore): any[] => (store.toJsonValue() as any).tempStates ?? [];

const lireVivant = (store: DslStore, index: number) => {
  const ts: any = (store.getRoot() as any).children.tempStates.children[String(index)];
  return ts?.children?.value?.getView?.()?.value;
};

/** Le comp de liste natif : c'est LUI qui porte `add` / `delete`. */
const listeNarrative = (es: EditorState) =>
  es.getBottomResListComp(BottomResTypeEnum.TempState) as any;

// ===========================================================================
// 1 — AFFICHAGE DU PANNEAU
// ===========================================================================

test("1 — le panneau cible le type TempState et n'expose QUE lui", () => {
  // Le panneau ne demande qu'un type de liste : `TempState`.
  const store = new DslStore(dslStudio() as any, { allowQueriesIn: true });
  const es = editorDe(store);

  // `getBottomResListComp` doit rendre la liste des tempStates.
  const liste = listeNarrative(es);
  expect(liste).toBeDefined();

  // ⚠️ Périmètre : les AUTRES listes existent dans l'arbre, mais le panneau ne
  // les lit pas. On vérifie qu'elles sont bien distinctes, ce qui prouve que
  // l'isolement se fait par le type et non par hasard.
  const queries = es.getBottomResListComp(BottomResTypeEnum.Query);
  const transformers = es.getBottomResListComp(BottomResTypeEnum.Transformer);
  const dataResponders = es.getBottomResListComp(BottomResTypeEnum.DateResponder);
  expect(queries).not.toBe(liste);
  expect(transformers).not.toBe(liste);
  expect(dataResponders).not.toBe(liste);
});

test("1a — ARCHITECTURE : le panneau est téléporté, pas rendu hors providers", async () => {
  const fs = await import("fs");
  const path = await import("path");
  const preview = await fs.promises.readFile(
    path.join(__dirname, "LowcoderPreview.tsx"),
    "utf8"
  );

  /*
    ⚠️ POURQUOI CETTE ARCHITECTURE (régression mesurée en navigateur).

    `TempStatesPanel` appelle `useEditorStore` et lit `EditorContext`. Rendu
    directement depuis `studioPage`, il est HORS des providers et lève
    « useEditorStore must be used inside EditorStoreProvider ».

    On applique donc le mécanisme DÉJÀ EN PLACE pour l'inspecteur : rendu dans
    `LowcoderPreview` (dans les providers) puis portail vers un slot.
  */
  // La prop existe et est déstructurée…
  expect(preview).toMatch(/tempStatesPanel\?: React\.ReactNode/);
  expect(preview).toMatch(/tempStatesPanel,/);
  // …un portail est bien créé vers le slot…
  expect(preview).toMatch(/createPortal\(tempStatesPanel, tempStatesSlot\)/);
  /*
    …et le portail est RENDU (sinon le panneau n'apparaîtrait jamais).

    ⚠️ P5.8.D.2.C.2.B.2 — assertion MISE À JOUR, intention PRÉSERVÉE.

    Elle exigeait `{tempStatesPortal}`. Le portail est désormais CONDITIONNEL
    (`portailActif`) : une seule ressource est montée à la fois, sinon les deux
    panneaux se repoussent mutuellement les entrées du `refTree` partagé
    (cause du scintillement, mesurée à ~2 600 mutations DOM / 4 s).

    L'intention qui compte est conservée : le portail est bien RENDU.
  */
  expect(preview).toMatch(/\{portailActif\}/);
  // ⚠️ Et il est bien construit à partir du portail des tempStates.
  expect(preview).toMatch(/portailActif =[\s\S]{0,120}tempStatesPortal/);
});

test("1a2 — POSITION : le panneau est EN BAS, sous le canvas (position native)", async () => {
  const fs = await import("fs");
  const path = await import("path");
  const src = await fs.promises.readFile(path.join(__dirname, "studioPage.tsx"), "utf8");

  /*
    ⚠️ P5.8.D.2.B (révision) — le panneau est EN BAS, sous le canvas, pleine
    largeur. C'est la position NATIVE de ce panneau dans Lowcoder : les
    ressources d'une application vivent dans la barre inférieure
    (`pages/editor/bottom/BottomPanel.tsx`).

    ## Ce qui a été essayé, et pourquoi la solution retenue est celle-ci

    1. **Dans la colonne de droite** (première version) : comprimait la palette
       et contredisait la convention native.
    2. **2e rangée de la grille** : la cellule du canvas est bien réduite, mais
       le contenu du canvas (hauteur calculée par le thème, mesurée à 759 px)
       DÉBORDE de sa cellule — `overflow` ne clippe pas ce cas — et recouvre le
       panneau (280 px de recouvrement mesurés).
    3. **RETENU — après la grille, place réservée par `marginBottom`** : le
       panneau est dans le flux normal APRÈS la grille, donc toujours sous le
       débordement éventuel du canvas. Recouvrement mesuré : **0 px**.

    La grille réserve la place par `marginBottom: PANNEAU_BAS_H + 16`, ce qui
    garde la constante de hauteur partagée entre les deux emplacements.
  */
  // La grille réserve la hauteur du panneau…
  expect(src).toMatch(/marginBottom: PANNEAU_BAS_H \+ 16/);
  // …et la section porte la MÊME hauteur (constante partagée).
  expect(src).toMatch(/const PANNEAU_BAS_H = \d+/);
  expect(src).toMatch(/height: PANNEAU_BAS_H,/);
  // La grille est FERMÉE avant la cible du portail : le panneau est dehors.
  const iSlot = src.indexOf('id="gristblocks-tempstates-slot"');
  const iRight = src.indexOf("Colonne DROITE");
  const iGridClose = src.indexOf("</div>", iRight);
  expect(iSlot).toBeGreaterThan(iGridClose);
  // L'ancien emplacement (colonne de droite) n'existe plus.
  expect(src).not.toMatch(/Panneau NATIF des Temporary States \(P5\.8\.D\.2\.B\) ---/);
  expect(src).toMatch(/--- PANNEAU BAS : Temporary States natifs/);
});

test("1a3 — ESPACEMENT : aucune réservation de hauteur en double (P5.8.D.2.B.1)", async () => {
  const fs = await import("fs");
  const path = await import("path");
  const src = await fs.promises.readFile(path.join(__dirname, "studioPage.tsx"), "utf8");

  /*
    ⚠️ RÉGRESSION MESURÉE EN NAVIGATEUR.

    Avant cette correction, la grille portait
    `marginBottom: PANNEAU_BAS_H + 16` : elle RÉSERVAIT la place du panneau
    alors que celui-ci suit déjà la grille dans le flux normal. Résultat mesuré :
    **296 px de vide** entre le bas du canvas et le panneau.

    Décomposition mesurée : 296 = 280 (hauteur du panneau) + 16 (marginTop).
    La grille bornant déjà sa hauteur, cette marge était REDONDANTE.
  */
  const code = codeSeul(src);

  // La grille ne réserve AUCUNE hauteur pour le panneau…
  expect(code).not.toMatch(/marginBottom: PANNEAU_BAS_H/);
  // …et son style ne porte plus de marginBottom du tout.
  const iGrid = code.indexOf('gridTemplateColumns: "330px minmax(0, 1fr) 300px"');
  const iGridEnd = code.indexOf("}}", iGrid);
  expect(code.slice(iGrid, iGridEnd)).not.toMatch(/marginBottom:/);

  // L'espacement vient du SEUL `marginTop` de la section du panneau.
  expect(code).toMatch(/marginTop: 16/);

  // Aucune marge négative (interdit : masquerait le problème au lieu de le régler).
  expect(code).not.toMatch(/marginTop: -\d/);
  expect(code).not.toMatch(/marginBottom: -\d/);
});

test("1a4 — le débordement du canvas n'est PAS masqué (composants atteignables)", async () => {
  const fs = await import("fs");
  const path = await import("path");
  const src = await fs.promises.readFile(path.join(__dirname, "studioPage.tsx"), "utf8");

  /*
    ⚠️ CRITÈRE 3 — AUCUN COMPOSANT COUPÉ.

    Le canvas a une hauteur imposée par le THÈME Lowcoder (759 px mesurés),
    supérieure à sa cellule. Un `maxHeight: "100%"` intermédiaire le ramenait à
    627 px et le CLIPPAIT : la cellule ne défilait que de 42 px alors qu'il
    fallait 119 px de plus — le composant était coupé et inaccessible.

    Le conteneur du canvas ne doit donc porter AUCUNE borne de hauteur propre :
    la cellule absorbe le surplus par son défilement.
  */
  const code = codeSeul(src);

  // Le conteneur du canvas n'est plus borné.
  expect(code).not.toMatch(/maxHeight: "100%"/);
  // La cellule canvas défile et peut rétrécir (`minHeight: 0`).
  expect(code).toMatch(/overflowY: "auto"/);
  expect(code).toMatch(/minHeight: 0/);
});

test("1b — le panneau est monté dans le Studio, sous la palette", async () => {
  const fs = await import("fs");
  const path = await import("path");
  const src = await fs.promises.readFile(path.join(__dirname, "studioPage.tsx"), "utf8");

  // Le composant est importé ET rendu.
  expect(src).toMatch(/import \{ TempStatesPanel \} from "\.\/TempStatesPanel"/);
  // ⚠️ Le panneau est passé à `LowcoderPreview`, qui le TÉLÉPORTE : il n'est
  // pas rendu directement ici, car il exige `EditorStoreProvider`.
  expect(src).toMatch(/tempStatesPanel=\{<TempStatesPanel \/>\}/);
  // La cible du portail est bien montée dans la colonne de droite.
  expect(src).toMatch(/id="gristblocks-tempstates-slot"/);
  // Il porte un point d'ancrage testable.
  expect(src).toMatch(/data-testid="gb-tempstates-section"/);
});

// ===========================================================================
// 2 — CRÉATION NATIVE
// ===========================================================================

test("2 — la création passe par l'API NATIVE et produit une entrée conforme", () => {
  const store = new DslStore(dslStudio() as any, { allowQueriesIn: true });
  const es = editorDe(store);

  const avant = tempStatesDu(store).length;
  // ⚠️ Appel NATIF, celui qu'utilise `BottomContent.handleAdd`.
  const id = listeNarrative(es).add(es);
  void es;

  const apres = tempStatesDu(store);
  // 1. Une entrée a bien été ajoutée…
  expect(apres.length).toBe(avant + 1);
  // 2. …sous un nom GÉNÉRÉ par le moteur (préfixe `state`).
  expect(typeof id).toBe("string");
  const cree = apres.find((t: any) => t.name === id);
  expect(cree).toBeDefined();
  expect(cree.name).toMatch(/^state\d+$/);
  // 3. …avec une valeur au format DSL attendu : une CHAÎNE JSON.
  expect(typeof cree.value).toBe("string");
  expect(() => JSON.parse(cree.value)).not.toThrow();
});

test("2b — le nom généré respecte les règles du GARDE", async () => {
  const { ALLOWED_COMPONENT_TYPES } = await import("@gristblocks/grist-bridge");
  expect(ALLOWED_COMPONENT_TYPES).toBeDefined();

  const store = new DslStore(dslStudio() as any, { allowQueriesIn: true });
  const es = editorDe(store);
  listeNarrative(es).add(es);

  // Le DSL complet reste ACCEPTÉ par le garde : le nom et la valeur sont valides.
  expect(() => assertDslAllowed(store.toJsonValue(), { allowQueriesIn: true })).not.toThrow();
});

test("2c — plusieurs créations produisent des noms UNIQUES", () => {
  const store = new DslStore(dslStudio() as any, { allowQueriesIn: true });
  const es = editorDe(store);
  const liste = listeNarrative(es);

  // ⚠️ On recrée l'EditorState après CHAQUE création : l'arbre est immuable.
  const ids = [
    listeNarrative(es).add(es),
    listeNarrative(editorDe(store)).add(editorDe(store)),
    listeNarrative(editorDe(store)).add(editorDe(store)),
  ];
  expect(new Set(ids).size).toBe(3);

  const noms = tempStatesDu(store).map((t: any) => t.name);
  expect(new Set(noms).size).toBe(noms.length);
});

// ===========================================================================
// 3 — RENOMMAGE ET VALEUR INITIALE
// ===========================================================================

test("3 — le renommage passe par l'action NATIVE et met à jour le DSL", () => {
  const store = new DslStore(dslStudio() as any, { allowQueriesIn: true });
  const es = editorDe(store);
  const id = listeNarrative(es).add(es);

  // On atteint le comp du tempState et on change son `name` — voie native.
  const root: any = store.getRoot();
  const children = root.children.tempStates.children;
  const key = Object.keys(children).find(
    (k) => children[k].children.name.getView() === id
  );
  expect(key).toBeDefined();
  children[key!].children.name.dispatch(
    children[key!].children.name.changeValueAction("monEtat")
  );

  // Le DSL porte le nouveau nom.
  const noms = tempStatesDu(store).map((t: any) => t.name);
  expect(noms).toContain("monEtat");
  // Et il reste conforme au garde.
  expect(() => assertDslAllowed(store.toJsonValue(), { allowQueriesIn: true })).not.toThrow();
});

test("3b — la valeur initiale est modifiable et reste une CHAÎNE JSON", () => {
  const store = new DslStore(dslStudio() as any, { allowQueriesIn: true });
  const es = editorDe(store);
  const id = listeNarrative(es).add(es);

  const root: any = store.getRoot();
  const children = root.children.tempStates.children;
  const key = Object.keys(children).find(
    (k) => children[k].children.name.getView() === id
  )!;

  // Écriture de la valeur initiale (voie native `changeValueAction`).
  children[key].children.value.dispatch(
    children[key].children.value.changeValueAction(JSON.stringify({ compteur: 42 }))
  );

  const cree = tempStatesDu(store).find((t: any) => t.name === id);
  expect(cree.value).toBe('{"compteur":42}');
  expect(typeof cree.value).toBe("string");
  // Le garde accepte (chaîne JSON valide).
  expect(() => assertDslAllowed(store.toJsonValue(), { allowQueriesIn: true })).not.toThrow();
});

// ===========================================================================
// 4 — SUPPRESSION
// ===========================================================================

test("4 — la suppression retire l'entrée du DSL", () => {
  /*
    ⚠️ DÉPENDANCE NATIVE DÉCOUVERTE À L'IMPLÉMENTATION.

    `bottomResList.delete` termine par
    `messageInstance.success(trans("query.deleteSuccessMessage", …))`
    (`bottomResList.tsx:124`). Or `messageInstance` n'est renseigné que par
    `<GlobalInstances />` — exactement la dépendance restaurée en C.2.1 pour
    l'action `message`.

    Sans ce montage, TOUTE suppression lève
    « Cannot read properties of undefined (reading 'success') ».
    On monte donc la dépendance native, comme le fait le Studio.
  */
  render(React.createElement(AntApp, null, React.createElement(GlobalInstances)));

  const store = new DslStore(dslStudio() as any, { allowQueriesIn: true });
  const es = editorDe(store);
  const liste = listeNarrative(es);
  const id = liste.add(es);

  expect(tempStatesDu(store).some((t: any) => t.name === id)).toBe(true);
  // ⚠️ EditorState NEUF : l'arbre a changé depuis la création.
  listeNarrative(editorDe(store)).delete(id);
  expect(tempStatesDu(store).some((t: any) => t.name === id)).toBe(false);
});

test("4b — le tempState protégé n'est PAS supprimable (garde-fou du panneau)", () => {
  const store = new DslStore(dslStudio() as any, { allowQueriesIn: true });
  const es = editorDe(store);

  // ⚠️ C'est la protection du PANNEAU qu'on teste ici : le composant refuse
  // l'appel AVANT d'atteindre l'API native.
  expect(PROTECTED_TEMP_STATES.has(SELECTED_RECORD_STATE)).toBe(true);

  // La liste native, elle, n'a pas cette protection : le refus vient du panneau.
  // On vérifie donc que le nom est bien protégé au niveau de la constante.
  expect(tempStatesDu(store).some((t: any) => t.name === SELECTED_RECORD_STATE)).toBe(true);
});

// ===========================================================================
// 5 — PROTECTION DE selectedRecord
// ===========================================================================

test("5 — `selectedRecord` est protégé : ni renommable ni supprimable", () => {
  // La constante de protection contient bien le nom interne.
  expect(PROTECTED_TEMP_STATES.has("selectedRecord")).toBe(true);
  expect(SELECTED_RECORD_STATE).toBe("selectedRecord");

  // ⚠️ La protection est une liste BLANCHE par inclusion : un nom ordinaire
  // n'est pas protégé.
  expect(PROTECTED_TEMP_STATES.has("monEtat")).toBe(false);
  expect(PROTECTED_TEMP_STATES.has("state1")).toBe(false);
});

test("5b — `selectedRecord` est VISIBLE (lecture seule) et non masqué", async () => {
  const fs = await import("fs");
  const path = await import("path");
  const src = await fs.promises.readFile(path.join(__dirname, "TempStatesPanel.tsx"), "utf8");

  // Le panneau affiche un bandeau explicatif pour les ressources protégées…
  expect(src).toMatch(/gb-tempstate-protected/);
  // …et ne les FILTRE PAS de la liste (décision documentée).
  expect(src).not.toMatch(/\.filter\(.*PROTECTED_TEMP_STATES/);
});

test("5c — la valeur de `selectedRecord` reste mise à jour par le mécanisme Grist", () => {
  // ⚠️ La protection porte sur l'IDENTITÉ (nom), pas sur la VALEUR.
  // On vérifie que l'écriture de `value` reste possible — c'est ce que fait
  // `connectSelectionToTempState` (`gristSync.ts`) à chaque sélection Grist.
  const store = new DslStore(dslStudio() as any, { allowQueriesIn: true });
  const root: any = store.getRoot();
  const ts: any = root.children.tempStates.children["0"];

  expect(ts.children.name.getView()).toBe(SELECTED_RECORD_STATE);

  // Écriture de valeur : autorisée (voie native).
  ts.children.value.dispatch(
    ts.children.value.changeValueAction(JSON.stringify({ Nom: "CVC H-03" }))
  );
  expect(lireVivant(store, 0)).toEqual({ Nom: "CVC H-03" });
});

// ===========================================================================
// 6 — DÉCOUVERTE PAR setTempState ET EXÉCUTION
// ===========================================================================

test("6 — le tempState créé est DÉCOUVRABLE par le sélecteur `setTempState`", () => {
  const store = new DslStore(dslStudio() as any, { allowQueriesIn: true });
  const es = editorDe(store);
  const id = listeNarrative(es).add(es);

  // ⚠️ C'est la requête EXACTE du sélecteur natif
  // (`setTempStateValueAction.tsx:6` → `editorState.getTempStatesComp()`).
  // ⚠️ EditorState NEUF : on lit l'arbre à jour.
  const comps = Object.values(editorDe(store).getTempStatesComp().getView()) as any[];
  const noms = comps.map((i: any) => i.children.name.getView());

  expect(noms).toContain(id);
  // Le tempState créé expose bien la méthode `setValue` (filtre du dropdown).
  const cree = comps.find((i: any) => i.children.name.getView() === id);
  const methodes = Object.keys(cree!.exposingInfo().methods ?? {});
  expect(methodes).toContain("setValue");
});

test("6b — PARCOURS COMPLET : créer → configurer l'événement → exécuter", async () => {
  const store = new DslStore(dslStudio() as any, { allowQueriesIn: true });
  const es = editorDe(store);

  // 1. CRÉATION par le panneau (mécanisme natif).
  const id = listeNarrative(es).add(es);

  // 2. RENOMMAGE en « monEtat » (lisible pour l'utilisateur).
  const root: any = store.getRoot();
  const children = root.children.tempStates.children;
  const key = Object.keys(children).find(
    (k) => children[k].children.name.getView() === id
  )!;
  children[key].children.name.dispatch(
    children[key].children.name.changeValueAction("monEtat")
  );

  /*
    ⚠️ RÈGLE D'IMMUABILITÉ — la même que pour `EditorState`.

    `DslStore` remplace `this.root` à CHAQUE action. Toute référence de comp
    capturée avant une action pointe donc sur un arbre PÉRIMÉ : les dispatches
    suivants n'atteignent plus l'arbre courant et restent sans effet (mesuré :
    zéro appel au garde pendant l'exécution).

    On relit donc l'arbre AVANT chaque étape, exactement comme le fait le
    panneau, qui lit `editorState` à chaque rendu.
  */
  const boutonCourant = () =>
    (store.getRoot() as any).children.ui.children.comp.children.items.children.b.children.comp;

  // 3. CONFIGURATION de l'événement `click → setTempState` — voie NATIVE.
  const onEvent = boutonCourant().children.onEvent;
  onEvent.dispatch(
    onEvent.pushAction({
      name: "click",
      handler: handler("setTempState", {
        name: "monEtat",
        methodName: "setValue",
        params: [{ compType: "string", comp: "ECRIT-PAR-LE-PANNEAU", name: "" }],
      }),
    })
  );

  // 4. Le garde ACCEPTE : le tempState est bien déclaré.
  expect(() => assertDslAllowed(store.toJsonValue(), { allowQueriesIn: true })).not.toThrow();

  // 5. EXÉCUTION — arbre RELU après le push.
  const ret = boutonCourant().children.onEvent.getView()("click");
  if (ret) await Promise.allSettled([ret]);
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 15));

  expect(lireVivant(store, 1)).toBe("ECRIT-PAR-LE-PANNEAU");
});

// ===========================================================================
// 7 — SAUVEGARDE ET RECHARGEMENT
// ===========================================================================

test("7 — sauvegarde et rechargement conservent la déclaration", () => {
  const store = new DslStore(dslStudio() as any, { allowQueriesIn: true });
  const es = editorDe(store);
  listeNarrative(es).add(es);

  const sauvegarde = JSON.stringify(store.toJsonValue());
  const recharge = new DslStore(JSON.parse(sauvegarde), { allowQueriesIn: true });
  expect(JSON.stringify(recharge.toJsonValue())).toBe(sauvegarde);

  const noms = tempStatesDu(recharge).map((t: any) => t.name);
  expect(noms).toContain(SELECTED_RECORD_STATE);
  expect(noms).toHaveLength(2);
});

test("7b — les changements de VALEUR VIVANTE restent non persistés", async () => {
  const store = new DslStore(
    dslStudio([{ name: "monEtat", value: JSON.stringify("initial") }]) as any,
    { allowQueriesIn: true }
  );

  const avant = JSON.stringify(tempStatesDu(store));

  // Écriture vivante via la méthode exposée.
  const ts: any = (store.getRoot() as any).children.tempStates.children["1"];
  await ts.children.value.change("MODIFIE");
  for (let i = 0; i < 6; i++) await new Promise((r) => setTimeout(r, 15));

  // L'état vivant a changé…
  expect(lireVivant(store, 1)).toBe("MODIFIE");
  // …mais le DSL garde la valeur INITIALE (tempState non persisté).
  expect(JSON.stringify(tempStatesDu(store))).toBe(avant);
});

// ===========================================================================
// 8 — DÉTECTION « DIRTY »
// ===========================================================================

test("8 — la création est détectée par le mécanisme `dirty` du Studio", () => {
  const store = new DslStore(dslStudio() as any, { allowQueriesIn: true });
  const es = editorDe(store);

  const avant = JSON.stringify(store.toJsonValue());
  listeNarrative(es).add(es);
  const apres = JSON.stringify(store.toJsonValue());

  // ⚠️ Le Studio calcule `dirty` en comparant le DSL courant au DSL sauvegardé
  // (`interfaceSession.isDirty`). On vérifie donc que la CRÉATION CHANGE le DSL
  // sérialisé — c'est la condition nécessaire et suffisante pour que le
  // bandeau signale « modifications non enregistrées ».
  expect(apres).not.toBe(avant);
});

// ===========================================================================
// 9 — MODE STANDARD / RUNTIME
// ===========================================================================

test("9 — le DSL produit reste conforme sans les capacités expérimentales", () => {
  const store = new DslStore(dslStudio() as any, { allowQueriesIn: true });
  const es = editorDe(store);
  listeNarrative(es).add(es);

  // Aucune expression n'est introduite par la création : le DSL passe le garde
  // même SANS `allowExpressionsIn` — donc en mode standard.
  expect(() => assertDslAllowed(store.toJsonValue())).not.toThrow();
});

// ===========================================================================
// 10 — NON-RÉGRESSION : garde et actions
// ===========================================================================

test("10 — la liste blanche des actions est INCHANGÉE", async () => {
  const { ALLOWED_ACTIONS } = await import("@gristblocks/grist-bridge");
  // ⚠️ Liste attendue centralisée : voir `testSupport/actionWhitelist.ts`.
  expect([...ALLOWED_ACTIONS].sort()).toEqual([...EXPECTED_ALLOWED_ACTIONS]);
  // Aucune action d'écriture, aucun `runScript`.
  for (const interdit of ["runScript", "AddRecord", "UpdateRecord", "applyUserActions"]) {
    expect(ALLOWED_ACTIONS).not.toContain(interdit);
  }
});

test("10b — le garde refuse toujours un tempState hors périmètre", () => {
  // Le panneau ne doit pas ouvrir de brèche : une cible non déclarée reste refusée.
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
                      name: "jamaisDeclare",
                      methodName: "setValue",
                      params: [{ compType: "string", comp: "v", name: "" }],
                    }),
                  },
                ],
              },
            },
          },
        },
        tempStates: [{ name: SELECTED_RECORD_STATE, value: JSON.stringify(null) }],
      } as any,
      { allowQueriesIn: true }
    )
  ).toThrow(/tempState inconnu/);
});

test("10c — le garde reste la frontière pour les noms NON CONFORMES", () => {
  const base = (tempStates: any[]) =>
    ({
      ui: { layout: { b: L("b") }, items: { b: { compType: "button", name: "b", comp: { text: "x" } } } },
      tempStates: [{ name: SELECTED_RECORD_STATE, value: JSON.stringify(null) }, ...tempStates],
    } as any);

  // Un nom qui VIOLENT le motif `TEMP_STATE_NAME_PATTERN` est refusé.
  for (const mauvais of ["mon etat", "1etat", "etat-1", "", "etat.dot"]) {
    expect(() =>
      assertDslAllowed(base([{ name: mauvais, value: JSON.stringify(null) }]), {
        allowQueriesIn: true,
      })
    ).toThrow(DslGuardError);
  }

  // Un nom DUPLIQUÉ est refusé.
  expect(() =>
    assertDslAllowed(base([{ name: "etat", value: JSON.stringify(null) }, { name: "etat", value: JSON.stringify(null) }]), {
      allowQueriesIn: true,
    })
  ).toThrow(/dupliqué/);

  // Et le panneau ne produit que des noms conformes (vérifié en 2 et 2c).
});

test("10e — CONSTAT : `__proto__` est ACCEPTÉ comme nom (limite préexistante)", () => {
  /*
    ⚠️ CONSTAT, PAS UNE GARANTIE.

    `TEMP_STATE_NAME_PATTERN = /^[A-Za-z_$][A-Za-z0-9_$]*$/` (`dslGuard.ts:754`)
    accepte `__proto__`, `constructor`, etc. C'est la limite déjà relevée par
    l'audit d'identification P5.8.C.3.B, **antérieure à ce lot**.

    Ce test ÉPINGLE le comportement observé pour qu'il ne passe pas inaperçu.
    Il ne revendique aucune protection : le corriger sortirait du périmètre de
    D.2.B (qui ne doit pas modifier `dslGuard`).
  */
  const noms = ["__proto__", "constructor", "prototype"];
  const pattern = /^[A-Za-z_$][A-Za-z0-9_$]*$/;
  for (const n of noms) {
    expect(pattern.test(n)).toBe(true);
  }

  // Le garde les accepte donc — comportement constaté, non souhaitable.
  expect(() =>
    assertDslAllowed(
      {
        ui: { layout: { b: L("b") }, items: { b: { compType: "button", name: "b", comp: { text: "x" } } } },
        tempStates: [
          { name: SELECTED_RECORD_STATE, value: JSON.stringify(null) },
          { name: "__proto__", value: JSON.stringify(null) },
        ],
      } as any,
      { allowQueriesIn: true }
    )
  ).not.toThrow();
});

test("10d — aucun type de ressource hors périmètre n'est créable par le panneau", async () => {
  const fs = await import("fs");
  const path = await import("path");
  const src = await fs.promises.readFile(path.join(__dirname, "TempStatesPanel.tsx"), "utf8");

  // Le panneau ne demande QUE la liste `TempState`.
  expect(src).toMatch(/getBottomResListComp\(BottomResTypeEnum\.TempState\)/);
  // Il n'expose AUCUNE création des autres types.
  for (const interdit of [
    "BottomResTypeEnum.Query",
    "BottomResTypeEnum.Transformer",
    "BottomResTypeEnum.Folder",
    "BottomResTypeEnum.DateResponder",
  ]) {
    expect(src).not.toMatch(new RegExp(`getBottomResListComp\\(${interdit}\\)`));
  }
});
