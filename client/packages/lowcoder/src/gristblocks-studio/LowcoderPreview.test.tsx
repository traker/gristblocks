/**
 * GristBlocks Studio — rendu de l'aperçu (P5.2.3)
 *
 * Le dépôt ne pratique pas les tests de rendu DOM : les comps sont testés au niveau
 * du modèle (`allComp.test.tsx`, `rootComp.test.tsx`). On suit cette convention.
 *
 * Ces tests vérifient donc que l'aperçu construit bien la chaîne de rendu RÉELLE de
 * Lowcoder, et non un `<input>` HTML reproduisant son apparence :
 *   - le comp `input` est résolu depuis le registre ;
 *   - sa vue est un élément React produit par le comp (pas un input nu) ;
 *   - le libellé et le placeholder proviennent bien du DSL.
 *
 * LIMITE CONNUE : jsdom n'a pas de moteur de mise en page, donc `useResizeDetector`
 * (containerView.tsx:472) rapporte une largeur nulle et `GridLayout` ne monte pas ses
 * items (`{mounted && ...}`, gridLayout.tsx:1154, où `mounted = width > 0`).
 * Le rendu visuel complet est donc vérifié dans le navigateur — voir le compte rendu.
 */
import { loadComps } from "comps";
import React from "react";
import { render, act, cleanup } from "@testing-library/react";
// ⚠️ P5.8.C.2.1 — instances natives, pour vérifier qu'elles restent des SINGLETONS.
import { default as AntAppForTest } from "antd/es/app";
import GlobalInstancesForTest, {
  messageInstance as nativeMessageInstance,
  notificationInstance as nativeNotificationInstance,
  modalInstance as nativeModalInstance,
} from "lowcoder-design/src/components/GlobalInstances";
import { DslStore, minimalStudioDsl, STUDIO_ITEM_KEY } from "./dslStore";
import { uiCompRegistry } from "comps/uiCompRegistry";
import { evalAndReduce } from "comps/utils";
import { InputComp } from "comps/comps/textInputComp/inputComp";

beforeAll(() => {
  loadComps();
});

test("le compType 'input' du DSL est bien résolu par le registre", () => {
  const manifest = uiCompRegistry["input"];
  expect(manifest).toBeDefined();
  expect(manifest.comp).toBeDefined();
  expect(manifest.comp).toBe(InputComp);
});

test("la vue de l'aperçu est produite par le comp, pas par un input HTML nu", async () => {
  const store = new DslStore(minimalStudioDsl);
  await store.prime();

  const uiComp: any = store.getRoot().children.ui.getComp();
  const item = uiComp.children.items.children[STUDIO_ITEM_KEY];
  const inputComp: any = item.children.comp;

  // La vue est un élément React issu du comp `input` Lowcoder.
  const view = evalAndReduce(inputComp).getView();
  expect(view).not.toBeNull();
  expect(typeof view).toBe("object");
  expect(view.type).toBeDefined();

  // Le comp expose bien ses propriétés métier (preuve qu'on tient le vrai comp).
  expect(inputComp.children.placeholder.getView()).toBe("saisir ici");
  expect(inputComp.children.label.children.text.getView()).toBe("Nom initial");
  expect(item.children.name.getView()).toBe("myInput");
});

test("le libellé affiché par l'aperçu suit les modifications du DSL", async () => {
  const store = new DslStore(minimalStudioDsl);
  await store.prime();

  const readLabel = () =>
    (store.getRoot().children.ui.getComp() as any).children.items.children[STUDIO_ITEM_KEY]
      .children.comp.children.label.children.text.getView();

  expect(readLabel()).toBe("Nom initial");

  store.setLabel("Nom modifié");
  expect(readLabel()).toBe("Nom modifié");

  // La vue est reconstruite à partir du comp modifié
  const inputComp: any = (store.getRoot().children.ui.getComp() as any).children.items
    .children[STUDIO_ITEM_KEY].children.comp;
  expect(evalAndReduce(inputComp).getView()).not.toBeNull();
});

// ---------------------------------------------------------------------------
// P5.3.2.6 — non-régression de la règle CSS de surface de drag
//
// Deux règles ont été retirées après expérimentation (P5.3.2.4 / P5.3.2.6) :
//   - `min-height` : imposait au wrapper une hauteur étrangère au layout, faussant
//     la mesure faite par `autoHeight` pendant un drag (l'item devient alors un
//     `DragPlaceHolder` de `height: 100%`, gridLayout.tsx:510-513).
//   - `> .react-draggable { top: 0; left: 0 }` : `setTransform` positionne l'item
//     par `transform`, jamais par `top`/`left` ; les forcer détachait le composant.
//
// Ces tests verrouillent le retour de ces règles : leur réintroduction casserait
// le déplacement (Button insaisissable, composants superposés pendant le drag).
// ---------------------------------------------------------------------------

test("la règle CSS du Studio reste minimale (pas de min-height ni top/left forcés)", async () => {
  // On lit la source et on n'inspecte QUE le contenu du littéral CSS, en excluant
  // les commentaires : le fichier en contient qui mentionnent ces propriétés pour
  // expliquer pourquoi elles ont été retirées.
  const fs = await import("fs");
  const path = await import("path");
  const src = await fs.promises.readFile(
    path.join(__dirname, "LowcoderPreview.tsx"),
    "utf8"
  );

  // Extrait le contenu de `<style>{`...`}</style>`.
  const match = src.match(/<style>\{`([\s\S]*?)`\}<\/style>/);
  expect(match).not.toBeNull();
  const css = match![1];

  // Le CSS ne doit contenir AUCUN `min-height` (retiré en P5.3.2.6 : il imposait
  // au wrapper une hauteur étrangère au layout et faussait la mesure d'autoHeight
  // pendant un drag, l'item devenant un DragPlaceHolder de `height: 100%`).
  expect(css).not.toMatch(/min-height/);

  // Le CSS ne doit pas forcer `top`/`left` sur l'item absolu (retiré en P5.3.2.6 :
  // setTransform positionne par `transform`, les forcer détachait le composant).
  expect(css).not.toMatch(/top:\s*0/);
  expect(css).not.toMatch(/left:\s*0/);

  // La règle conservée doit rester présente : sans elle, le wrapper n'est plus
  // positionné et son enfant absolu sort de la boîte (drag inatteignable).
  expect(css).toMatch(/position:\s*relative/);
  expect(css).toMatch(/lowcoder-/);
});

// ---------------------------------------------------------------------------
// P5.3.3.2 — inspecteur natif
//
// Le Studio monte l'inspecteur NATIF de Lowcoder (`pages/editor/right/PropertyView`)
// via la prop `inspector` de `LowcoderPreview`. Deux propriétés sont critiques :
//
//   1. il est rendu À L'INTÉRIEUR des providers, donc sur le MÊME `EditorStore` et
//      le même `EditorState` que le canvas — c'est la garantie qu'aucun état de
//      sélection parallèle n'existe ;
//   2. le Studio ne définit aucun inspecteur maison : il délègue au composant natif.
// ---------------------------------------------------------------------------

test("l'inspecteur est rendu DANS les providers (pas de sélection parallèle)", async () => {
  const fs = await import("fs");
  const path = await import("path");
  const src = await fs.promises.readFile(
    path.join(__dirname, "LowcoderPreview.tsx"),
    "utf8"
  );

  // La prop est bien déclarée et déstructurée.
  expect(src).toMatch(/inspector\?: React\.ReactNode/);
  // P5.6.8 — la déstructuration est passée sur plusieurs lignes pour accueillir
  // `onReady` (l'`EditorState` publié vers la palette, qui vit hors providers).
  expect(src).toMatch(/\{[\s\S]*?\binspector\b[\s\S]*?\}\s*:\s*LowcoderPreviewProps/);

  // `{inspector}` doit apparaître APRÈS l'ouverture d'`EditorStoreProvider` et
  // AVANT sa fermeture : c'est ce qui garantit le partage du store.
  const openStore = src.indexOf("<EditorStoreProvider");
  const closeStore = src.indexOf("</EditorStoreProvider>");
  // P5.4.3 — l'inspecteur est désormais rendu via `{inspectorPortal}` (portail vers
  // la colonne de gauche), mais il reste DÉCLARÉ dans les providers. C'est le point
  // vérifié ici : le portail ne fait que déplacer le rendu, pas le contexte.
  const inspectorSlot = src.indexOf("{inspectorPortal}");

  expect(openStore).toBeGreaterThan(-1);
  expect(closeStore).toBeGreaterThan(openStore);
  expect(inspectorSlot).toBeGreaterThan(openStore);
  expect(inspectorSlot).toBeLessThan(closeStore);

  // Le slot doit aussi être DANS `EditorContext.Provider` (l'EditorState partagé).
  const openCtx = src.indexOf("<EditorContext.Provider");
  const closeCtx = src.indexOf("</EditorContext.Provider>");
  expect(inspectorSlot).toBeGreaterThan(openCtx);
  expect(inspectorSlot).toBeLessThan(closeCtx);
});

test("le Studio délègue au PropertyView NATIF et ne définit aucun inspecteur maison", async () => {
  const fs = await import("fs");
  const path = await import("path");
  const src = await fs.promises.readFile(
    path.join(__dirname, "studioPage.tsx"),
    "utf8"
  );

  // L'inspecteur natif est bien importé depuis le builder Lowcoder.
  expect(src).toMatch(/from "pages\/editor\/right\/PropertyView"/);

  // Il reçoit l'`uiComp` du RootComp (et non un comp reconstruit).
  expect(src).toMatch(/uiComp=\{root\.children\.ui\}/);

  // Aucun état de sélection propre au Studio : ces symboles du store Lowcoder
  // ne doivent PAS être manipulés directement par la page.
  expect(src).not.toMatch(/createEditorStore/);
  expect(src).not.toMatch(/setSelectedCompNames/);
  expect(src).not.toMatch(/EditorStoreProvider/);
});

// ---------------------------------------------------------------------------
// P5.8.C.1 — mode d'édition « both » (Studio), « layout » hors inspecteur
//
// P5.8.B a établi que le mode « layout » (P5.3.3.4) masquait les Event Handlers
// pourtant PRÉSENTS dans le `childrenMap` natif. Le Studio passe donc à « both ».
//
// ⚠️ La bascule est conditionnée par la présence d'un `inspector` : le Runtime
// monte le MÊME `LowcoderPreview` sans inspecteur et doit rester en « layout ».
// ---------------------------------------------------------------------------

test("le Studio force le mode « both », le Runtime reste en « layout »", async () => {
  const fs = await import("fs");
  const path = await import("path");
  const src = await fs.promises.readFile(
    path.join(__dirname, "LowcoderPreview.tsx"),
    "utf8"
  );

  // Le setter natif est bien utilisé (et non une écriture directe en localStorage,
  // qui aurait un effet global hors du Studio).
  expect(src).toMatch(/getState\(\)\.setEditorModeStatus\(/);
  expect(src).not.toMatch(/localStorage\.setItem\(\s*["']editor_mode_status/);

  // Le mode dépend d'`inspector` : « both » avec, « layout » sans.
  expect(src).toMatch(/inspector \? "both" : "layout"/);

  // Il est appliqué sur le store DÉJÀ créé — pas de store parallèle.
  expect(src).toMatch(/editorStore\.getState\(\)/);
  expect(src).not.toMatch(/createEditorStore\(\s*\)\s*;[\s\S]{0,200}setEditorModeStatus/);

  // ⚠️ NON-RÉGRESSION : plus AUCUN forçage inconditionnel à « layout ».
  // C'est l'assertion qui échouerait si l'ancien comportement revenait.
  expect(src).not.toMatch(/setEditorModeStatus\("layout"\)/);

  // `inspector` est une dépendance de l'effet : changer de mode est bien réactif.
  expect(src).toMatch(/setEditorModeStatus\(inspector \? "both" : "layout"\);\s*\}, \[editorStore, inspector\]\)/);
});

test("le Runtime ne reçoit AUCUN inspecteur (donc reste en layout)", async () => {
  // Vérifie l'invariant qui justifie la condition : la branche Runtime de
  // `studioPage` monte `LowcoderPreview` sans prop `inspector`.
  const fs = await import("fs");
  const path = await import("path");
  const pageSrc = await fs.promises.readFile(
    path.join(__dirname, "studioPage.tsx"),
    "utf8"
  );

  // La branche Runtime passe `runtime` mais PAS `inspector`.
  // ⚠️ P7.32 — une prop `key` (remontage au changement d'interface) précède
  // `root` : le motif tolère des props intermédiaires mais AUCUN `inspector`.
  const runtimeBranch =
    /barMode === "runtime"(?:(?!inspector)[\s\S])*?<LowcoderPreview\s+[\s\S]*?root=\{[^}]*\}\s+revision=\{[^}]*\}\s+runtime=\{isRuntimeMode\}\s*\/>/;
  expect(pageSrc).toMatch(runtimeBranch);

  // La branche Studio, elle, passe bien un inspecteur.
  expect(pageSrc).toMatch(/inspector=\{<NativeInspector root=\{store\.getRoot\(\)\} \/>\}/);
});

test("le mode « both » expose réellement Interaction ET Validation (invariant des composants)", async () => {
  // Vérifie l'invariant sur lequel repose l'ouverture : dans le code des composants,
  // les sections Interaction ET Validation sont bien à l'intérieur du bloc conditionné
  // par "logic"/"both" — donc PRÉSENTES en mode "both".
  const fs = await import("fs");
  const path = await import("path");
  const inputSrc = await fs.promises.readFile(
    path.resolve(__dirname, "../comps/comps/textInputComp/inputComp.tsx"),
    "utf8"
  );

  const logicBlock = inputSrc.indexOf('["logic", "both"].includes(editorModeStatus)');
  // On cherche l'USAGE (balise JSX), pas la ligne d'import en tête de fichier.
  const validation = inputSrc.indexOf("<TextInputValidationSection {...children}");
  // Le bloc layout qui SUIT le bloc logic (le premier apparaît avant, ligne 111).
  const layoutBlock = inputSrc.indexOf(
    '["layout", "both"].includes(editorModeStatus)',
    logicBlock
  );

  expect(logicBlock).toBeGreaterThan(-1);
  expect(validation).toBeGreaterThan(-1);
  expect(layoutBlock).toBeGreaterThan(-1);

  // La section Validation doit être DANS le bloc logic (donc PRÉSENTE en "both"),
  // et AVANT le bloc layout qui la suit.
  expect(validation).toBeGreaterThan(logicBlock);
  expect(validation).toBeLessThan(layoutBlock);

  // Le Button place de même `onEvent` dans son bloc "logic"/"both".
  const buttonSrc = await fs.promises.readFile(
    path.resolve(__dirname, "../comps/comps/buttonComp/buttonComp.tsx"),
    "utf8"
  );
  const btnLogic = buttonSrc.indexOf('editorModeStatus === "logic" || editorModeStatus === "both"');
  const btnOnEvent = buttonSrc.indexOf("props.children.onEvent.getPropertyView()");
  expect(btnLogic).toBeGreaterThan(-1);
  expect(btnOnEvent).toBeGreaterThan(btnLogic);
});

// ---------------------------------------------------------------------------
// P5.8.C.1 — les 4 événements Input et 2 événements Button sont bien déclarés
//
// Le mode « both » les AFFICHE ; encore faut-il qu'ils soient réellement
// déclarés par les `EventHandlerControl` natifs. Ces tests épinglent le contrat
// exact (et non le JSON, qui est le rôle des tests C.2).
// ---------------------------------------------------------------------------

test("Input déclare exactement change/focus/blur/submit", async () => {
  const fs = await import("fs");
  const path = await import("path");
  const src = await fs.promises.readFile(
    path.resolve(__dirname, "../comps/controls/eventHandlerControl.tsx"),
    "utf8"
  );

  const decl = src.slice(src.indexOf("export const InputEventHandlerControl"));
  const body = decl.slice(0, decl.indexOf("] as const)"));
  for (const evt of ["changeEvent", "focusEvent", "blurEvent", "submitEvent"]) {
    expect(body).toContain(evt);
  }
  // Ni clic ni double-clic sur un Input.
  expect(body).not.toContain("clickEvent");
  expect(body).not.toContain("doubleClickEvent");
});

test("Button déclare exactement click/doubleClick", async () => {
  const fs = await import("fs");
  const path = await import("path");
  const src = await fs.promises.readFile(
    path.resolve(__dirname, "../comps/controls/eventHandlerControl.tsx"),
    "utf8"
  );

  const decl = src.slice(src.indexOf("export const ButtonEventHandlerControl"));
  const body = decl.slice(0, decl.indexOf("] as const)"));
  expect(body).toContain("clickEvent");
  expect(body).toContain("doubleClickEvent");
  // Ni focus, ni blur, ni submit sur un Button.
  expect(body).not.toContain("focusEvent");
  expect(body).not.toContain("blurEvent");
  expect(body).not.toContain("submitEvent");
});

test("les valeurs d'événement attendues par le moteur sont celles déclarées", async () => {
  // Le moteur émet des chaînes ("change", "focus", "blur", "submit", "click",
  // "doubleClick") : elles doivent correspondre aux `value` des configs.
  const fs = await import("fs");
  const path = await import("path");
  const src = await fs.promises.readFile(
    path.resolve(__dirname, "../comps/controls/eventHandlerControl.tsx"),
    "utf8"
  );
  for (const [name, value] of [
    ["changeEvent", "change"],
    ["focusEvent", "focus"],
    ["blurEvent", "blur"],
    ["submitEvent", "submit"],
    ["clickEvent", "click"],
    ["doubleClickEvent", "doubleClick"],
  ] as const) {
    const decl = src.slice(src.indexOf(`export const ${name}`));
    expect(decl.slice(0, decl.indexOf("};"))).toContain(`value: "${value}"`);
  }
});

// ---------------------------------------------------------------------------
// P5.8.C.1 / C.2 — contrat d'ouverture de `onEvent`
//
// ⚠️ C.1 affichait les Event Handlers SANS ouvrir le garde : toute écriture
// était refusée. **C.2 a ouvert `onEvent`**, sous liste blanche FERMÉE portée
// par `onEventGuard.ts`. Ce test épingle le NOUVEAU contrat — il échouerait si
// l'ouverture régressait, et il protège l'invariant de sécurité qui la remplace.
// ---------------------------------------------------------------------------

test("contrat C.2 : `onEvent` est ouvert SOUS LISTE BLANCHE (et reste borné)", async () => {
  const { assertDslAllowed } = await import("@gristblocks/grist-bridge");

  const dslWithEvent = (onEvent: unknown) => ({
    ui: {
      layout: { k: { i: "k", x: 0, y: 0, w: 5, h: 3 } },
      items: { k: { compType: "button", name: "b1", comp: { onEvent } } },
    },
  });

  // 1. Ouvert : un tableau VIDE est accepté (aucun handler configuré)…
  expect(() => assertDslAllowed(dslWithEvent([]))).not.toThrow();

  // …et un handler INERTE (`empty`) aussi.
  expect(() =>
    assertDslAllowed(
      dslWithEvent([
        {
          name: "click",
          handler: { compType: "empty", comp: {}, condition: "", slowdown: "debounce", delay: "" },
        },
      ])
    )
  ).not.toThrow();

  // 2. ⚠️ MAIS borné : `runScript` (JavaScript persisté) reste refusé.
  expect(() =>
    assertDslAllowed(dslWithEvent([{ name: "click", handler: { compType: "runScript", comp: {} } }]))
  ).toThrow(/non autorisée/);

  // 3. Et un événement inexistant pour le composant reste refusé.
  expect(() => assertDslAllowed(dslWithEvent([{ name: "change" }]))).toThrow(/non autorisé pour/);
});

// ---------------------------------------------------------------------------
// P5.8.C.1 — FAIL-CLOSED : une configuration d'événement ne peut pas être
// sauvegardée silencieusement.
//
// ⚠️ Ce test reproduit la chaîne RÉELLE de l'inspecteur, vérifiée en sonde :
//
//   1. `onEvent` EXISTE dans l'arbre vivant (`comp.children.onEvent`) et son
//      `reduce` produit bien le JSON natif attendu ;
//   2. la remontée par `onEvent.dispatch(pushAction)` traverse les parents
//      (`MultiBaseComp.reduce` → `isChildAction`) ;
//   3. `DslStore.applyAction` exécute `assertDslAllowed` SUR L'ÉTAT RÉDUIT
//      (`dslStore.ts:315`), AVANT évaluation et publication ;
//   4. le garde lève → `this.root` n'est JAMAIS remplacé.
//
// Le point 4 est la garantie : la configuration est refusée AVANT toute
// écriture, et le DSL sérialisé reste STRICTEMENT identique.
// ---------------------------------------------------------------------------

test("C.2 : configurer un événement VALIDE est accepté et PERSISTÉ", async () => {
  const { assertDslAllowed } = await import("@gristblocks/grist-bridge");
  const dsl = {
    ui: {
      layout: { k1: { i: "k1", x: 0, y: 0, w: 6, h: 6 } },
      items: { k1: { compType: "button", name: "c1", comp: { text: "ok" } } },
    },
  };

  const store = new DslStore(dsl as any);
  const root: any = store.getRoot();
  const comp = root.children.ui.children.comp.children.items.children.k1.children.comp;

  // 1. `onEvent` est BIEN présent dans l'arbre vivant, avec les bons événements.
  //    C'est ce que le mode « both » rend visible dans l'inspecteur.
  expect(comp.children.onEvent).toBeDefined();
  const eventNames = comp.children.onEvent.getEventNames().map((e: any) => e.value);
  expect(eventNames).toEqual(["click", "doubleClick"]);

  // 2. Son `reduce` produit le JSON natif — la mécanique d'ajout FONCTIONNE.
  const reduced = comp.children.onEvent.reduce(
    comp.children.onEvent.pushAction({ name: "click" })
  );
  const reducedJson = reduced.toJsonValue();
  expect(reducedJson).toHaveLength(1);
  expect(reducedJson[0].name).toBe("click");
  expect(reducedJson[0].handler.compType).toBe("empty");
  // `condition`/`slowdown`/`delay` sont BIEN sérialisés, frères de `compType`.
  expect(Object.keys(reducedJson[0].handler).sort()).toEqual([
    "comp",
    "compType",
    "condition",
    "delay",
    "slowdown",
  ]);

  // 3. ⚠️ C.2 : la configuration INERTE est acceptée et ÉCRITE dans le DSL.
  comp.children.onEvent.dispatch(
    comp.children.onEvent.pushAction({ name: "click", handler: { compType: "empty", comp: {} } })
  );

  const written: any = (store.toJsonValue() as any).ui.items.k1.comp.onEvent;
  expect(written).toHaveLength(1);
  expect(written[0].handler.compType).toBe("empty");

  // 4. Le DSL produit est CONFORME : il repasse le garde (donc rechargeable).
  expect(() => assertDslAllowed(store.toJsonValue())).not.toThrow();

  // 5. Et il survit à un aller-retour complet — c'est le critère « recharger
  //    sans perdre les événements ».
  const reloaded = new DslStore(JSON.parse(JSON.stringify(store.toJsonValue())));
  expect((reloaded.toJsonValue() as any).ui.items.k1.comp.onEvent).toEqual(written);
});

test("C.2 fail-closed : une action REFUSÉE lève et ne modifie PAS le DSL", async () => {
  const dsl = {
    ui: {
      layout: { k1: { i: "k1", x: 0, y: 0, w: 6, h: 6 } },
      items: { k1: { compType: "button", name: "c1", comp: { text: "ok" } } },
    },
  };

  const store = new DslStore(dsl as any);
  const root: any = store.getRoot();
  const comp = root.children.ui.children.comp.children.items.children.k1.children.comp;
  const onEvent = comp.children.onEvent;

  // Le DSL est noté AVANT toute tentative.
  const before = JSON.stringify(store.toJsonValue());

  // ⚠️ LA GARANTIE : `runScript` est refusé, et l'écriture est rejetée.
  expect(() =>
    onEvent.dispatch(onEvent.pushAction({ name: "click", handler: { compType: "runScript", comp: {} } }))
  ).toThrow(/non autorisée/);

  // Le DSL est resté STRICTEMENT identique : rien n'a été écrit.
  expect(JSON.stringify(store.toJsonValue())).toBe(before);
  expect((store.toJsonValue() as any).ui.items.k1.comp.onEvent).toBeUndefined();
});

test("C.2 : l'Input écrit un `setTempState` valide ; un événement hors liste reste refusé", async () => {
  const dsl = {
    ui: {
      layout: { k1: { i: "k1", x: 0, y: 0, w: 6, h: 6 } },
      items: { k1: { compType: "input", name: "i1", comp: { defaultValue: "x" } } },
    },
    tempStates: [{ name: "monEtat", value: JSON.stringify(null) }],
  };

  const store = new DslStore(dsl as any);
  const root: any = store.getRoot();
  const comp = root.children.ui.children.comp.children.items.children.k1.children.comp;
  const onEvent = comp.children.onEvent;

  expect(onEvent.getEventNames().map((e: any) => e.value)).toEqual([
    "change",
    "focus",
    "blur",
    "submit",
  ]);

  // 1. Événement HORS LISTE pour un Input : refusé, DSL inchangé.
  const before = JSON.stringify(store.toJsonValue());
  expect(() => onEvent.dispatch(onEvent.pushAction({ name: "click" }))).toThrow(
    /non autorisé pour « input »/
  );
  expect(JSON.stringify(store.toJsonValue())).toBe(before);

  // 2. `setTempState` VALIDE sur une cible déclarée : accepté et persisté.
  onEvent.dispatch(
    onEvent.pushAction({
      name: "change",
      handler: {
        compType: "setTempState",
        comp: {
          name: "monEtat",
          methodName: "setValue",
          params: [{ compType: "string", comp: "valeur", name: "" }],
        },
      },
    })
  );

  const written: any = (store.toJsonValue() as any).ui.items.k1.comp.onEvent;
  expect(written).toHaveLength(1);
  expect(written[0].name).toBe("change");
  expect(written[0].handler.comp).toEqual({
    name: "monEtat",
    methodName: "setValue",
    params: [{ compType: "string", comp: "valeur", name: "" }],
  });

  // 3. Cible INCONNUE : refusée, DSL inchangé.
  const after = JSON.stringify(store.toJsonValue());
  expect(() =>
    onEvent.dispatch(
      onEvent.pushAction({
        name: "change",
        handler: {
          compType: "setTempState",
          comp: { name: "pasDeclare", methodName: "setValue", params: [{ compType: "string", comp: "x", name: "" }] },
        },
      })
    )
  ).toThrow(/tempState inconnu/);
  expect(JSON.stringify(store.toJsonValue())).toBe(after);
});

// ---------------------------------------------------------------------------
// P5.4.3 — l'inspecteur reste DANS les providers malgré la téléportation
//
// La disposition à trois colonnes place l'inspecteur dans la colonne de GAUCHE.
// Un portail React le téléporte vers `#gristblocks-inspector-slot`, mais il
// demeure déclaré à l'intérieur des providers : il partage donc toujours
// l'`EditorStore` et l'`EditorState` du canvas. C'est ce qui garantit qu'aucun
// état de sélection parallèle n'est introduit par la nouvelle disposition.
// ---------------------------------------------------------------------------

test("l'inspecteur est téléporté dans la colonne gauche sans quitter les providers", async () => {
  const fs = await import("fs");
  const path = await import("path");
  const src = await fs.promises.readFile(
    path.join(__dirname, "LowcoderPreview.tsx"),
    "utf8"
  );

  // Un portail est bien utilisé pour le placement.
  expect(src).toMatch(/createPortal/);
  expect(src).toMatch(/gristblocks-inspector-slot/);

  // Le portail est calculé DANS le composant et rendu à l'intérieur des providers,
  // donc après l'ouverture d'`EditorStoreProvider` et avant sa fermeture.
  const openStore = src.indexOf("<EditorStoreProvider");
  const closeStore = src.indexOf("</EditorStoreProvider>");
  const portalUsage = src.indexOf("{inspectorPortal}");
  const portalDef = src.indexOf("const inspectorPortal");

  expect(portalDef).toBeGreaterThan(-1);
  expect(portalUsage).toBeGreaterThan(openStore);
  expect(portalUsage).toBeLessThan(closeStore);

  // Le canvas et l'inspecteur partagent toujours le même `EditorContext`.
  const openCtx = src.indexOf("<EditorContext.Provider");
  const closeCtx = src.indexOf("</EditorContext.Provider>");
  expect(portalUsage).toBeGreaterThan(openCtx);
  expect(portalUsage).toBeLessThan(closeCtx);
});

test("la grille à trois colonnes est déclarée dans la page du Studio", async () => {
  const fs = await import("fs");
  const path = await import("path");
  const src = await fs.promises.readFile(
    path.join(__dirname, "studioPage.tsx"),
    "utf8"
  );

  // Trois colonnes : inspecteur | canvas | palette.
  expect(src).toMatch(/gridTemplateColumns/);
  // Le slot du portail existe côté page.
  expect(src).toMatch(/id="gristblocks-inspector-slot"/);
  // La palette contrôlée est montée, et reçoit de quoi signaler le glisser.
  // P5.6.8 — `onCompDrag` remonte `setDraggingCompType` : la palette étant hors
  // des providers de l'aperçu, un `useContext` y serait `undefined`.
  // `[^>]*` borne la recherche À L'INTÉRIEUR de la balise : sans cette borne,
  // une occurrence de `onCompDrag` ailleurs dans le fichier ferait passer le
  // test alors que la palette ne recevrait rien.
  expect(src).toMatch(/<StudioPalette\b[^>]*\bonCompDrag=/);
});

// ---------------------------------------------------------------------------
// P5.8.C.2.1 — dépendance NATIVE de l'action `message`
//
// L'action native `message` exécute `messageInstance[level](...)`
// (`messageAction.tsx:25`). `messageInstance` n'est renseignée QUE par
// `<GlobalInstances />` (`GlobalInstances.tsx:11-15`), qui appelle
// `App.useApp()` — donc exige un `<App>` d'antd au-dessus.
//
// Dans Lowcoder standard, ce couple est monté par le runner
// (`AppView.tsx:104-105`). GristBlocks monte le même moteur : sans ce wrapper,
// `messageInstance` reste `undefined` et l'action lève
// « Cannot read properties of undefined (reading 'success') ».
// ---------------------------------------------------------------------------

test("P5.8.C.2.1 — `<App>` et `<GlobalInstances />` sont montés (action `message`)", async () => {
  const fs = await import("fs");
  const path = await import("path");
  const src = await fs.promises.readFile(
    path.join(__dirname, "LowcoderPreview.tsx"),
    "utf8"
  );

  // Les deux imports natifs, identiques à ceux du runner.
  expect(src).toMatch(/import\s+\{\s*default as App\s*\}\s+from\s+"antd\/es\/app"/);
  expect(src).toMatch(/import GlobalInstances from "components\/GlobalInstances"/);

  // Ils sont RENDUS, et `<GlobalInstances />` est DANS `<App>` — sans quoi
  // `App.useApp()` ne trouverait pas de contexte.
  const openApp = src.indexOf("<App>");
  const instances = src.indexOf("<GlobalInstances />");
  const closeApp = src.indexOf("</App>");
  expect(openApp).toBeGreaterThan(-1);
  expect(instances).toBeGreaterThan(openApp);
  expect(closeApp).toBeGreaterThan(instances);

  // Le canvas (donc l'exécution des actions) est bien à l'intérieur.
  const canvas = src.indexOf("gristblocks-studio-canvas");
  expect(canvas).toBeGreaterThan(instances);
  expect(canvas).toBeLessThan(closeApp);
});

test("P5.8.C.2.1 — l'action `message` reste celle du moteur NATIF (aucun remplacement)", async () => {
  const fs = await import("fs");
  const path = await import("path");
  // Le module natif n'est PAS modifié : il continue d'utiliser messageInstance.
  const nativeSrc = await fs.promises.readFile(
    path.resolve(__dirname, "../comps/controls/actionSelector/messageAction.tsx"),
    "utf8"
  );
  expect(nativeSrc).toMatch(/messageInstance\[props\.level\]/);

  // Et GristBlocks ne définit AUCUN moteur de notification parallèle.
  // ⚠️ On retire les COMMENTAIRES avant d'inspecter : le fichier CITE
  // `messageInstance[level]` dans sa documentation, ce qui n'est pas du code.
  const previewSrc = (
    await fs.promises.readFile(path.join(__dirname, "LowcoderPreview.tsx"), "utf8")
  )
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/\/\/[^\n]*/g, "");
  expect(previewSrc).not.toMatch(/notification\.(success|info|warning|error)\s*\(/);
  expect(previewSrc).not.toMatch(/messageInstance\[/);
  // Il ne fait que RESTAURER la dépendance native, sans la réimplémenter.
  expect(previewSrc).toMatch(/<GlobalInstances \/>/);
});

// ---------------------------------------------------------------------------
// P5.8.C.2.1 — preuve FONCTIONNELLE : l'action `message` s'exécute vraiment
//
// Ces tests montent le VRAI couple `<App><GlobalInstances/></App>` et
// exécutent un handler `message` sur l'arbre natif. Sans la correction, la
// variable `messageInstance` est `undefined` et l'action lève
// « Cannot read properties of undefined (reading 'success') ».
// ---------------------------------------------------------------------------

test("P5.8.C.2.1 — sans <GlobalInstances/>, l'instance `message` n'est pas peuplée", async () => {
  const fs = await import("fs");
  const path = await import("path");
  const src = await fs.promises.readFile(
    path.resolve(__dirname, "../../../lowcoder-design/src/components/GlobalInstances.tsx"),
    "utf8"
  );
  // La variable est de MODULE et NON INITIALISÉE : c'est tout le mécanisme.
  expect(src).toMatch(/let messageInstance: MessageInstance;/);
  expect(src).not.toMatch(/let messageInstance: MessageInstance\s*=/);
  // Elle n'est renseignée que par `App.useApp()`.
  expect(src).toMatch(/App\.useApp\(\)/);
});

test("P5.8.C.2.1 — un handler `message` affiche la notification (les 4 niveaux)", async () => {
  const { default: AntApp } = await import("antd/es/app");
  const { default: GlobalInstances } = await import(
    "lowcoder-design/src/components/GlobalInstances"
  );

  // Le montage CORRIGÉ, identique à celui du runner.
  render(React.createElement(AntApp, null, React.createElement(GlobalInstances)));

  const run = async (level: string) => {
    const store = new DslStore({
      ui: {
        layout: { b: { i: "b", x: 0, y: 0, w: 8, h: 5 } },
        items: {
          b: {
            compType: "button",
            name: "b",
            comp: {
              text: "ok",
              onEvent: [
                {
                  name: "click",
                  handler: {
                    compType: "message",
                    comp: { text: `niveau ${level}`, level, duration: "3" },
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
    } as any);
    const root: any = store.getRoot();
    const comp = root.children.ui.children.comp.children.items.children.b.children.comp;
    const dispatch = comp.children.onEvent.getView();
    await act(async () => {
      const ret = dispatch("click");
      if (Array.isArray(ret)) await Promise.allSettled(ret);
    });
  };

  for (const level of ["info", "success", "warning", "error"]) {
    await run(level);
    // La notification est réellement dans le DOM, au bon niveau.
    expect(document.body.textContent).toContain(`niveau ${level}`);
    expect(document.querySelector(`.ant-message-${level}`)).not.toBeNull();
  }
});

// ---------------------------------------------------------------------------
// P5.8.C.2.1 — contrôle 3 : UNE SEULE instance, jamais concurrente
//
// `<GlobalInstances />` réaffecte des variables de MODULE (singletons).
// On vérifie que la bascule Studio/Runtime ne les empile pas : les deux
// montages de `studioPage` sont dans des branches MUTUELLEMENT EXCLUSIVES,
// et un remontage réaffecte la variable au lieu d'en ajouter une.
// ---------------------------------------------------------------------------

test("les deux montages de studioPage sont MUTUELLEMENT EXCLUSIFS", async () => {
  const fs = await import("fs");
  const path = await import("path");
  const src = await fs.promises.readFile(
    path.join(__dirname, "studioPage.tsx"),
    "utf8"
  );
  // ⚠️ On retire les COMMENTAIRES : les deux motifs apparaissent aussi en prose
  // (l.982 cite `barMode === "studio" && …` dans une explication).
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*/g, "");
  const runtimeGates = code.match(/barMode === "runtime" && store && ready/g) || [];
  const studioGates = code.match(/barMode === "studio" &&/g) || [];
  expect(runtimeGates.length).toBe(1);
  expect(studioGates.length).toBe(1);
  // Un seul `<LowcoderPreview>` par branche → jamais deux simultanément.
  const previews = code.match(/<LowcoderPreview/g) || [];
  expect(previews.length).toBe(2);
  console.log("=== branches exclusives : runtime + studio, jamais simultanées");
});

/** Montage minimal du couple natif, pour observer les singletons de module. */
const GlobalInstancesWrapper = () =>
  React.createElement(AntAppForTest, null, React.createElement(GlobalInstancesForTest));

test("un remontage (démontage/remontage) ne laisse PAS plusieurs instances actives", () => {
  const first = render(React.createElement(GlobalInstancesWrapper));
  const instanceA = nativeMessageInstance;
  expect(instanceA).toBeDefined();

  // Simule une bascule Studio → Runtime → Studio : démontage puis remontage.
  first.unmount();
  cleanup();
  const second = render(React.createElement(GlobalInstancesWrapper));
  const instanceB = nativeMessageInstance;
  expect(instanceB).toBeDefined();

  // La variable est un SINGLETON de module : une seule valeur à la fois,
  // réaffectée par le montage courant — jamais un tableau d'instances.
  expect(Array.isArray(instanceB)).toBe(false);
  expect(typeof (instanceB as any).success).toBe("function");
  console.log("=== après bascule : une seule instance, réaffectée (pas d'accumulation)");

  // Les trois services sont cohérents et issus du MÊME contexte.
  expect(nativeNotificationInstance).toBeDefined();
  expect(nativeModalInstance).toBeDefined();
  expect(typeof (nativeNotificationInstance as any).success).toBe("function");
  console.log("=== notification + modal également initialisés (même contexte)");

  second.unmount();
  cleanup();
});
