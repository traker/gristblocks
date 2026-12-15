/**
 * GristBlocks — P5.2.2 : édition d'un arbre DSL complet
 *
 * Suite de P5.2.1 (test sur un InputComp isolé). Ici on valide la transition vers
 * le modèle réel d'une application GristBlocks :
 *
 *   1. chargement d'un DSL minimal contenant un Input dans ui.items ;
 *   2. modification du libellé par une action Lowcoder (aucune écriture JSON directe) ;
 *   3. sérialisation de l'arbre complet ;
 *   4. vérification que ui.layout, ui.items et les autres propriétés sont préservés.
 *
 * Chemin d'action réel (établi en P5.2.1) :
 *   RootComp -> ui -> items -> <clé> -> comp -> label -> text
 *
 * Contraintes respectées : aucun serveur, aucun Grist, aucune dépendance nouvelle.
 */
import { loadComps } from "comps";
import { RootComp } from "comps/comps/rootComp";
import { evalAndReduce } from "comps/utils";
import { changeValueAction, wrapChildAction } from "lowcoder-core";

beforeAll(async () => {
  await loadComps();
});

/** Clé technique de l'item dans ui.items / ui.layout (genRandomKey en production). */
const ITEM_KEY = "abc123";

/**
 * DSL minimal d'application : un seul Input, avec layout et settings.
 * Reproduit la forme réelle d'une application Lowcoder (cf. §4.3 de l'audit P5.1).
 */
const minimalAppDsl = {
  ui: {
    layout: {
      [ITEM_KEY]: { i: ITEM_KEY, x: 3, y: 7, w: 11, h: 13 },
    },
    items: {
      [ITEM_KEY]: {
        compType: "input",
        name: "myInput",
        comp: {
          defaultValue: "valeur initiale",
          label: { text: "Nom initial" },
          placeholder: "saisir ici",
          required: true,
        },
      },
    },
  },
  settings: {
    title: "GristBlocks test",
    themeId: "default-theme-id",
  },
};

test("arbre DSL complet : le libellé est modifié et le reste de l'arbre est préservé", () => {
  // --- 1. Chargement du DSL minimal ------------------------------------------------
  let root = new RootComp({ value: minimalAppDsl as any });
  root = evalAndReduce(root);

  const itemsKeys = Object.keys(root.children.ui.getComp()!.children.items.children);
  expect(itemsKeys).toEqual([ITEM_KEY]);

  // --- 2. Relevé de l'état initial ---------------------------------------------------
  const before = root.toJsonValue() as any;
  const initialLabel = root.children.ui
    .getComp()!
    .children.items.children[ITEM_KEY].children.comp.children.label.children.text.getView();
  expect(initialLabel).toBe("Nom initial");

  // --- 3. Modification du libellé par une action Lowcoder ----------------------------
  // Chemin complet depuis la racine.
  //
  // IMPORTANT — le chemin d'ACTION n'est pas le chemin JSON :
  // `ui` est un comp `withType(LayoutMap, "normal")` dont les enfants sont
  // `compType` et `comp` (uiComp.tsx:29). La forme plate `{ layout, items }` n'existe
  // qu'au niveau de la sérialisation : `toJsonValue()` l'aplatit (uiComp.tsx:43-50) et
  // `parseChildrenFromValue` la ré-enveloppe en lecture (uiComp.tsx:32-41).
  // Le chemin d'action réel comporte donc un segment `comp` supplémentaire.
  //
  //   RootComp -> ui -> comp -> items -> <clé> -> comp -> label -> text
  const action = wrapChildAction(
    "ui",
    wrapChildAction(
      "comp",
      wrapChildAction(
        "items",
        wrapChildAction(
          ITEM_KEY,
          wrapChildAction(
            "comp",
            wrapChildAction(
              "label",
              wrapChildAction("text", changeValueAction("Nom modifié", true))
            )
          )
        )
      )
    )
  );
  root = evalAndReduce(root.reduce(action));

  // --- 4. Vérification en mémoire ------------------------------------------------------
  const updatedLabel = root.children.ui
    .getComp()!
    .children.items.children[ITEM_KEY].children.comp.children.label.children.text.getView();
  expect(updatedLabel).toBe("Nom modifié");

  // --- 5. Sérialisation de l'arbre complet ---------------------------------------------
  const after = root.toJsonValue() as any;

  // (a) La modification a bien été portée dans le JSON sérialisé.
  expect(after.ui.items[ITEM_KEY].comp.label.text).toBe("Nom modifié");

  // (b) ui.layout est intégralement préservé.
  expect(after.ui.layout).toEqual(before.ui.layout);
  expect(after.ui.layout[ITEM_KEY]).toEqual({ i: ITEM_KEY, x: 3, y: 7, w: 11, h: 13 });

  // (c) Les autres propriétés de l'item sont préservées.
  expect(after.ui.items[ITEM_KEY].name).toBe("myInput");
  expect(after.ui.items[ITEM_KEY].compType).toBe("input");
  expect(after.ui.items[ITEM_KEY].comp.defaultValue).toBe("valeur initiale");
  expect(after.ui.items[ITEM_KEY].comp.placeholder).toBe("saisir ici");
  expect(after.ui.items[ITEM_KEY].comp.required).toBe(true);

  // (d) Les autres branches de la racine ne sont pas altérées.
  expect(after.settings.title).toBe("GristBlocks test");
  expect(after.settings.themeId).toBe("default-theme-id");

  // (e) Le libellé est le SEUL écart entre l'état initial et l'état final.
  const patch = (obj: any, base: any): any => {
    if (obj === null || typeof obj !== "object") return obj === base ? undefined : obj;
    if (base === null || typeof base !== "object") return obj;
    const out: any = {};
    new Set([...Object.keys(obj), ...Object.keys(base)]).forEach((k) => {
      const d = patch(obj[k], base[k]);
      if (d !== undefined) out[k] = d;
    });
    return Object.keys(out).length ? out : undefined;
  };
  expect(patch(after, before)).toEqual({
    ui: { items: { [ITEM_KEY]: { comp: { label: { text: "Nom modifié" } } } } },
  });
});
