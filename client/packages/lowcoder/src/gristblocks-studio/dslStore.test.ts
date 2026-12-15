/**
 * GristBlocks Studio — tests de la couche DSL (P5.2.3)
 *
 * Vérifie le contrat du Studio sans passer par le DOM :
 *   - libellé initial chargé depuis le DSL minimal ;
 *   - modification par action interne Lowcoder ;
 *   - présence de la nouvelle valeur dans le DSL sérialisé ;
 *   - préservation des autres propriétés (layout, items, settings, placeholder).
 *
 * Ces tests ciblent `DslStore`, exactement la classe utilisée par la page Studio.
 */
import { loadComps } from "comps";
import {
  DslStore,
  minimalStudioDsl,
  STUDIO_ITEM_KEY,
  STUDIO_BUTTON_NAME,
  STUDIO_BUTTON_LABEL,
} from "./dslStore";
import { changeChildAction, customAction } from "lowcoder-core";
import { RootComp } from "comps/comps/rootComp";

beforeAll(async () => {
  await loadComps();
});

test("le DSL minimal contient un Input et un seul", () => {
  const store = new DslStore(minimalStudioDsl);
  const ui = (store.toJsonValue() as any).ui;

  expect(Object.keys(ui.items)).toEqual([STUDIO_ITEM_KEY]);
  expect(ui.items[STUDIO_ITEM_KEY].compType).toBe("input");
});

test("le libellé initial est celui du DSL", () => {
  const store = new DslStore(minimalStudioDsl);
  expect(store.getLabel()).toBe("Nom initial");
});

test("modifier le libellé par action Lowcoder met à jour le comp et le JSON", () => {
  const store = new DslStore(minimalStudioDsl);

  store.setLabel("Nom modifié");

  // En mémoire (composant Lowcoder vivant)
  expect(store.getLabel()).toBe("Nom modifié");

  // Dans le DSL sérialisé
  const json = store.toJsonValue() as any;
  expect(json.ui.items[STUDIO_ITEM_KEY].comp.label.text).toBe("Nom modifié");
  expect(JSON.stringify(json)).toContain("Nom modifié");
});

test("les autres propriétés du DSL restent inchangées", () => {
  const store = new DslStore(minimalStudioDsl);
  const before = store.toJsonValue() as any;

  store.setLabel("Nom modifié");
  const after = store.toJsonValue() as any;

  // Layout intégralement préservé
  expect(after.ui.layout).toEqual(before.ui.layout);
  expect(after.ui.layout[STUDIO_ITEM_KEY]).toEqual({
    i: STUDIO_ITEM_KEY,
    x: 0,
    y: 0,
    w: 12,
    h: 10,
  });

  // Autres propriétés de l'item préservées
  expect(after.ui.items[STUDIO_ITEM_KEY].name).toBe("myInput");
  expect(after.ui.items[STUDIO_ITEM_KEY].compType).toBe("input");
  expect(after.ui.items[STUDIO_ITEM_KEY].comp.defaultValue).toBe("valeur initiale");
  expect(after.ui.items[STUDIO_ITEM_KEY].comp.required).toBe(true);
  expect(after.settings).toEqual(before.settings);

  // Le placeholder, voisin du libellé, n'est pas touché
  expect(store.getPlaceholder()).toBe("saisir ici");
  expect(after.ui.items[STUDIO_ITEM_KEY].comp.placeholder).toBe("saisir ici");

  // Le libellé est le SEUL écart dans tout l'arbre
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
    ui: { items: { [STUDIO_ITEM_KEY]: { comp: { label: { text: "Nom modifié" } } } } },
  });
});

test("plusieurs modifications successives restent cohérentes", () => {
  const store = new DslStore(minimalStudioDsl);

  store.setLabel("Premier");
  store.setLabel("Second");
  store.setLabel("Final");

  expect(store.getLabel()).toBe("Final");
  expect((store.toJsonValue() as any).ui.items[STUDIO_ITEM_KEY].comp.label.text).toBe("Final");
});

// ---------------------------------------------------------------------------
// P5.2.4.3 — dispatch canvas → DslStore
//
// Le canvas ne construit pas ces actions à la main : il appelle le `dispatch` que
// Lowcoder a propagé depuis `RootComp` jusqu'à lui (wrapDispatch, multiBaseComp.tsx:37).
// On reproduit donc le chemin RÉEL : `root.children.ui.getComp()` -> `.children.items`
// -> `dispatch`, exactement le `props.dispatch` reçu par `containerView`.
// ---------------------------------------------------------------------------

/**
 * `dispatch` réellement transmis au canvas.
 *
 * `AppLayoutComp.getView()` expose `dispatch` via `props` (SimpleContainerComp : le
 * builder passe `dispatch` dans les props, simpleContainerComp.tsx:21-26). Ce dispatch
 * est celui DU CONTENEUR : il préfixe déjà `ui.comp`. Le canvas appelle donc
 * `dispatch(changeChildAction("layout", ...))` et l'action atterrit sur `AppLayoutComp`.
 */
function canvasDispatch(store: DslStore) {
  const ui: any = store.getRoot().children.ui.getComp();
  return ui.dispatch as (action: any) => void;
}

/** Action de layout telle que produite par `onLayoutChange` (containerView.tsx:179). */
/**
 * Action de layout telle que produite par `onLayoutChange` (containerView.tsx:179).
 *
 * ⚠️ Le canvas envoie le layout **complet** (il provient de `getUILayout()`, qui
 * contient tous les items). `changeChildAction("layout", ...)` **remplace** la map
 * entière : envoyer un layout partiel supprimerait les entrées des autres
 * composants et casserait l'invariant `items`/`layout`. On fusionne donc avec le
 * layout courant du store, comme le fait réellement le canvas.
 */
function layoutAction(store: DslStore, x: number, y: number, w = 12, h = 10) {
  const current = (store.toJsonValue() as any).ui.layout;
  return changeChildAction(
    "layout",
    { ...current, [STUDIO_ITEM_KEY]: { i: STUDIO_ITEM_KEY, x, y, w, h } },
    true
  );
}

test("le dispatch du canvas met à jour les coordonnées du DSL", async () => {
  const store = new DslStore(minimalStudioDsl);
  await store.prime();

  const before = store.toJsonValue() as any;
  expect(before.ui.layout[STUDIO_ITEM_KEY]).toEqual({
    i: STUDIO_ITEM_KEY, x: 0, y: 0, w: 12, h: 10,
  });

  // Chemin réel : l'action part du dispatch propagé jusqu'au conteneur du canvas.
  canvasDispatch(store)(layoutAction(store, 3, 7) as any);

  const after = store.toJsonValue() as any;
  expect(after.ui.layout[STUDIO_ITEM_KEY].x).toBe(3);
  expect(after.ui.layout[STUDIO_ITEM_KEY].y).toBe(7);

  // Les autres propriétés du DSL sont inchangées.
  expect(after.ui.items[STUDIO_ITEM_KEY].comp.label.text).toBe(before.ui.items[STUDIO_ITEM_KEY].comp.label.text);
  expect(after.ui.items[STUDIO_ITEM_KEY].comp.placeholder).toBe("saisir ici");
  expect(after.ui.items[STUDIO_ITEM_KEY].name).toBe("myInput");
  expect(after.settings).toEqual(before.settings);
});

test("une modification ultérieure du label conserve les nouvelles coordonnées", async () => {
  const store = new DslStore(minimalStudioDsl);
  await store.prime();

  canvasDispatch(store)(layoutAction(store, 5, 9) as any);
  expect((store.toJsonValue() as any).ui.layout[STUDIO_ITEM_KEY].x).toBe(5);

  store.setLabel("Nom après déplacement");

  const after = store.toJsonValue() as any;
  expect(after.ui.items[STUDIO_ITEM_KEY].comp.label.text).toBe("Nom après déplacement");
  // Les coordonnées du drag sont préservées par l'édition du label.
  expect(after.ui.layout[STUDIO_ITEM_KEY]).toEqual({
    i: STUDIO_ITEM_KEY, x: 5, y: 9, w: 12, h: 10,
  });
});

test("plusieurs actions successives restent cohérentes", async () => {
  const store = new DslStore(minimalStudioDsl);
  await store.prime();

  const d = canvasDispatch(store);
  d(layoutAction(store, 1, 2) as any);
  d(layoutAction(store, 4, 6) as any);
  store.setLabel("Étape 2");
  d(layoutAction(store, 8, 11) as any);

  const after = store.toJsonValue() as any;
  expect(after.ui.layout[STUDIO_ITEM_KEY]).toEqual({
    i: STUDIO_ITEM_KEY, x: 8, y: 11, w: 12, h: 10,
  });
  expect(after.ui.items[STUDIO_ITEM_KEY].comp.label.text).toBe("Étape 2");
});

test("le store notifie ses abonnés à chaque changement", async () => {
  const store = new DslStore(minimalStudioDsl);
  await store.prime();

  const seen: any[] = [];
  const unsubscribe = store.subscribe((root) => {
    seen.push((root.toJsonValue() as any).ui.layout[STUDIO_ITEM_KEY].x);
  });

  canvasDispatch(store)(layoutAction(store, 2, 2) as any);
  store.setLabel("peu importe");
  canvasDispatch(store)(layoutAction(store, 6, 6) as any);

  expect(seen).toEqual([2, 2, 6]);

  unsubscribe();
  canvasDispatch(store)(layoutAction(store, 9, 9) as any);
  expect(seen).toEqual([2, 2, 6]); // plus de notification après désabonnement
});

// ---------------------------------------------------------------------------
// P5.3.1 — ajout d'un Button via `simpleContainerAddAction`
//
// L'ajout doit passer par l'action interne Lowcoder, jamais par une écriture
// directe dans `toJsonValue().ui.items` / `ui.layout`.
// ---------------------------------------------------------------------------

/** Retrouve la clé technique du Button (générée aléatoirement par l'action). */
function buttonKey(store: DslStore): string | undefined {
  const items = (store.toJsonValue() as any).ui.items;
  return Object.keys(items).find((k) => items[k].name === STUDIO_BUTTON_NAME);
}

test("le DSL initial contient toujours un seul Input", () => {
  const store = new DslStore(minimalStudioDsl);
  const items = (store.toJsonValue() as any).ui.items;
  expect(Object.keys(items)).toEqual([STUDIO_ITEM_KEY]);
  expect(items[STUDIO_ITEM_KEY].compType).toBe("input");
});

test("addButton() ajoute un second composant, sans toucher à l'Input", async () => {
  const store = new DslStore(minimalStudioDsl);
  await store.prime();

  const before = store.toJsonValue() as any;
  const inputBefore = JSON.parse(JSON.stringify(before.ui.items[STUDIO_ITEM_KEY]));

  store.addButton();

  const after = store.toJsonValue() as any;
  const keys = Object.keys(after.ui.items);

  // Deux composants distincts, avec des clés distinctes.
  expect(keys).toHaveLength(2);
  expect(new Set(keys).size).toBe(2);
  expect(keys).toContain(STUDIO_ITEM_KEY);

  // L'Input est intégralement préservé.
  expect(after.ui.items[STUDIO_ITEM_KEY]).toEqual(inputBefore);
  expect(after.ui.layout[STUDIO_ITEM_KEY]).toEqual(before.ui.layout[STUDIO_ITEM_KEY]);

  // Le Button a le bon compType, un nom distinct et son libellé initial.
  const key = buttonKey(store)!;
  expect(key).toBeDefined();
  expect(key).not.toBe(STUDIO_ITEM_KEY);
  const button = after.ui.items[key];
  expect(button.compType).toBe("button");
  expect(button.name).toBe(STUDIO_BUTTON_NAME);
  expect(button.name).not.toBe(after.ui.items[STUDIO_ITEM_KEY].name);
  expect(button.comp.text).toBe(STUDIO_BUTTON_LABEL);

  // Le Button possède une entrée de layout valide et cohérente.
  const layout = after.ui.layout[key];
  expect(layout).toBeDefined();
  expect(layout.i).toBe(key); // invariant : layout[k].i === k
  expect(typeof layout.x).toBe("number");
  expect(typeof layout.y).toBe("number");
  expect(layout.w).toBeGreaterThan(0);
  expect(layout.h).toBeGreaterThan(0);
  // Les clés de layout et d'items restent strictement alignées.
  expect([...Object.keys(after.ui.layout)].sort()).toEqual([...keys].sort());
});

test("le Button est positionné sous l'Input, sans superposition", async () => {
  const store = new DslStore(minimalStudioDsl);
  await store.prime();

  const inputLayoutBefore = (store.toJsonValue() as any).ui.layout[STUDIO_ITEM_KEY];
  store.addButton();

  const after = store.toJsonValue() as any;
  const key = buttonKey(store)!;
  const buttonLayout = after.ui.layout[key];

  // Le layout de l'Input n'a pas bougé…
  expect(after.ui.layout[STUDIO_ITEM_KEY]).toEqual(inputLayoutBefore);
  // …et le Button démarre au bas de l'Input.
  expect(buttonLayout.y).toBeGreaterThanOrEqual(
    inputLayoutBefore.y + inputLayoutBefore.h
  );
});

test("les actions existantes fonctionnent toujours après l'ajout du Button", async () => {
  const store = new DslStore(minimalStudioDsl);
  await store.prime();
  store.addButton();

  // Édition du label de l'Input
  store.setLabel("Nom après ajout");
  expect(store.getLabel()).toBe("Nom après ajout");
  expect(store.getPlaceholder()).toBe("saisir ici");

  // Déplacement de l'Input via le dispatch réel du canvas
  canvasDispatch(store)(layoutAction(store, 2, 4) as any);

  const after = store.toJsonValue() as any;
  expect(after.ui.layout[STUDIO_ITEM_KEY]).toEqual({
    i: STUDIO_ITEM_KEY, x: 2, y: 4, w: 12, h: 10,
  });
  expect(after.ui.items[STUDIO_ITEM_KEY].comp.label.text).toBe("Nom après ajout");

  // Le Button est toujours là, intact.
  const key = buttonKey(store)!;
  expect(key).toBeDefined();
  expect(after.ui.items[key].comp.text).toBe(STUDIO_BUTTON_LABEL);
  expect(Object.keys(after.ui.items)).toHaveLength(2);
});

test("toJsonValue() reste cohérent après plusieurs actions successives", async () => {
  const store = new DslStore(minimalStudioDsl);
  await store.prime();

  store.addButton();
  store.setLabel("Étape 1");
  canvasDispatch(store)(layoutAction(store, 1, 3) as any);
  store.addButton(); // second ajout : doit rester cohérent

  const after = store.toJsonValue() as any;
  const keys = Object.keys(after.ui.items);

  // Deux Inputs ? Non : deux Buttons ajoutés portent le même nom, mais les clés
  // techniques restent distinctes — c'est le comportement de l'action Lowcoder.
  expect(keys.length).toBeGreaterThanOrEqual(3);
  // `sort()` mute le tableau : on compare deux copies triées distinctes.
  expect([...Object.keys(after.ui.layout)].sort()).toEqual([...keys].sort());

  // Toutes les entrées de layout respectent l'invariant i === clé.
  keys.forEach((k) => {
    expect(after.ui.layout[k].i).toBe(k);
  });

  // L'Input est toujours intact et modifié comme attendu.
  expect(after.ui.items[STUDIO_ITEM_KEY].compType).toBe("input");
  expect(after.ui.items[STUDIO_ITEM_KEY].comp.label.text).toBe("Étape 1");
  expect(after.ui.items[STUDIO_ITEM_KEY].comp.placeholder).toBe("saisir ici");
});

// ---------------------------------------------------------------------------
// P5.3.2 — noms uniques et rendu de plusieurs composants
// ---------------------------------------------------------------------------

/** Noms de tous les composants présents dans `ui.items`. */
function itemNames(store: DslStore): string[] {
  return Object.values((store.toJsonValue() as any).ui.items).map(
    (i: any) => i.name
  );
}

test("trois ajouts produisent des noms uniques", async () => {
  const store = new DslStore(minimalStudioDsl);
  await store.prime();

  store.addButton();
  store.addButton();
  store.addButton();

  const names = itemNames(store);

  // Les noms attendus, plus l'Input initial.
  //
  // Comparaison TRIÉE : `itemNames` lit `Object.values(ui.items)`, dont l'ordre n'est
  // pas garanti pour des clés générées aléatoirement (`genRandomKey`). Le test vérifie
  // l'ENSEMBLE des noms produits, pas leur ordre d'insertion — asserter l'ordre le
  // rendait instable selon l'ordre d'exécution des suites.
  expect([...names].sort()).toEqual([
    "myInput",
    "submitButton",
    "submitButton2",
    "submitButton3",
  ].sort());
  // Unicité stricte : aucun doublon.
  expect(new Set(names).size).toBe(names.length);
});

test("l'unicité des noms résiste à des ajouts répétés", async () => {
  const store = new DslStore(minimalStudioDsl);
  await store.prime();

  for (let i = 0; i < 6; i += 1) {
    store.addButton();
  }

  const names = itemNames(store);
  expect(names).toHaveLength(7); // 1 Input + 6 Buttons
  expect(new Set(names).size).toBe(7);

  /*
    ⚠️ P5.8.D.2.C.4.C — comparaison INDÉPENDANTE DE L'ORDRE.

    L'assertion précédente faisait `names.slice(1)` et exigeait
    `submitButton, submitButton2, …` **dans cet ordre**. Elle échouait ~1 fois
    sur 8 — y compris **le test exécuté seul**.

    ## Cause démontrée (audit C.4.C)

    `itemNames` lit `Object.values(ui.items)`, et ces clés sont produites par
    `genRandomKey()` (`comps/utils/idGenerator.ts:1-3`) :

        Math.floor(Math.random() * 0xffffffff).toString(16)

    Une clé **entièrement numérique** (~2,35 % des tirages) est un « array
    index » au sens ECMAScript : `Object.keys` l'énumère **AVANT** les autres,
    quel que soit l'ordre d'insertion. Le premier Button passait alors devant
    l'Input, et `slice(1)` décalait tout.

    ## Ce que le test veut réellement prouver

    **L'unicité** des noms après ajouts répétés — pas un ordre d'énumération,
    qui n'est **contractuel nulle part**. On compare donc l'ENSEMBLE, comme le
    fait déjà le test « trois ajouts produisent des noms uniques » (l. 382).

    ⚠️ L'ensemble attendu est **exactement** celui d'avant : les 6 `submitButton`
    plus `myInput`. Aucune assertion n'est affaiblie — `toHaveLength(7)` et
    l'unicité stricte restent.
  */
  expect([...names].sort()).toEqual(
    [
      "myInput",
      "submitButton",
      "submitButton2",
      "submitButton3",
      "submitButton4",
      "submitButton5",
      "submitButton6",
    ].sort()
  );
});

test("ui.items et ui.layout restent cohérents après plusieurs ajouts", async () => {
  const store = new DslStore(minimalStudioDsl);
  await store.prime();

  store.addButton();
  store.addButton();

  const after = store.toJsonValue() as any;
  const itemKeys = Object.keys(after.ui.items);
  const layoutKeys = Object.keys(after.ui.layout);

  // Mêmes clés des deux côtés, et invariant layout[k].i === k.
  expect([...layoutKeys].sort()).toEqual([...itemKeys].sort());
  itemKeys.forEach((k) => {
    expect(after.ui.layout[k].i).toBe(k);
    expect(after.ui.layout[k].w).toBeGreaterThan(0);
    expect(after.ui.layout[k].h).toBeGreaterThan(0);
  });

  // Les Buttons sont empilés sans se superposer à l'Input.
  const inputLayout = after.ui.layout[STUDIO_ITEM_KEY];
  const buttonLayouts = itemKeys
    .filter((k) => k !== STUDIO_ITEM_KEY)
    .map((k) => after.ui.layout[k]);
  buttonLayouts.forEach((l: any) => {
    expect(l.y).toBeGreaterThanOrEqual(inputLayout.y + inputLayout.h);
  });
});

test("les composants sont conservés après des actions ultérieures", async () => {
  const store = new DslStore(minimalStudioDsl);
  await store.prime();

  store.addButton();
  store.addButton();

  // Actions sur l'Input après les ajouts.
  store.setLabel("Après ajouts");
  canvasDispatch(store)(layoutAction(store, 1, 1) as any);

  const after = store.toJsonValue() as any;
  /*
    ⚠️ P5.8.D.2.C.4.C — même correctif que le test précédent.

    Cette assertion était **la plus fragile des deux** : MESURÉ, 4 échecs sur 40
    exécutions. Même cause — une clé numérique glisse un Button devant `myInput`.

    On compare l'ENSEMBLE des noms : l'intention du test est de vérifier que les
    composants sont **conservés** après des actions ultérieures, pas leur ordre
    d'énumération.
  */
  expect([...itemNames(store)].sort()).toEqual(
    ["myInput", "submitButton", "submitButton2"].sort()
  );
  expect(after.ui.items[STUDIO_ITEM_KEY].comp.label.text).toBe("Après ajouts");
  // Les deux Buttons ont toujours leur entrée de layout.
  const buttonKeys = Object.keys(after.ui.items).filter(
    (k) => k !== STUDIO_ITEM_KEY
  );
  expect(buttonKeys).toHaveLength(2);
  buttonKeys.forEach((k) => {
    expect(after.ui.layout[k]).toBeDefined();
    expect(after.ui.items[k].comp.text).toBe(STUDIO_BUTTON_LABEL);
  });
});

test("addButton() notifie les abonnés du store", async () => {
  const store = new DslStore(minimalStudioDsl);
  await store.prime();

  let notifications = 0;
  const unsubscribe = store.subscribe(() => {
    notifications += 1;
  });

  store.addButton();
  store.addButton();

  // Une notification par ajout : c'est ce qui déclenche le rendu React.
  expect(notifications).toBe(2);

  unsubscribe();
  store.addButton();
  expect(notifications).toBe(2); // plus de notification après désabonnement
});

// ---------------------------------------------------------------------------
// P6.D — replaceRoot : restauration d'une racine antérieure (annuler/rétablir)
// ---------------------------------------------------------------------------

test("replaceRoot : remplace la racine, notifie une fois, refuse l'identique", () => {
  const store = new DslStore(minimalStudioDsl);
  const premiere = store.getRoot();
  store.addButton();
  const seconde = store.getRoot();
  expect(seconde).not.toBe(premiere);

  const vues: unknown[] = [];
  const unsubscribe = store.subscribe((root) => vues.push(root));

  expect(store.replaceRoot(premiere)).toBe(true);
  expect(store.getRoot()).toBe(premiere);
  expect(vues).toEqual([premiere]);

  // Déjà racine : aucune notification.
  expect(store.replaceRoot(premiere)).toBe(false);
  expect(vues).toHaveLength(1);

  unsubscribe();
});

test("⚠️ replaceRoot : la garde s'applique AVANT publication", () => {
  const store = new DslStore(minimalStudioDsl);
  const avant = store.getRoot();
  /*
    ⚠️ Le constructeur de `DslStore` refuse déjà cette DSL : on construit donc
    la racine directement (sans garde) pour vérifier que `replaceRoot` REFUSE
    lui aussi de la publier.
  */
  const interdite = new RootComp({
    value: {
      ...minimalStudioDsl,
      settings: { ...(minimalStudioDsl as any).settings, title: "{{ 1 + 1 }}" },
    },
    dispatch: () => {},
  } as any);

  expect(() => store.replaceRoot(interdite)).toThrow();
  expect(store.getRoot()).toBe(avant); // rien n'a été publié
});


// ---------------------------------------------------------------------------
// P8 — événement d'hôte (`triggerHostEvent` → `gristblocks_host_event`)
// ---------------------------------------------------------------------------

describe("DslStore — sink d'événements d'hôte (P8)", () => {
  const hostEvent = (name: string) =>
    customAction({ type: "gristblocks_host_event", name }, false);

  test("l'événement est transmis à l'hôte, SANS être réduit", () => {
    const recus: string[] = [];
    const store = new DslStore(minimalStudioDsl, undefined, {
      onHostEvent: (name) => recus.push(name),
    });
    const avant = store.getJsonString();

    store.getRoot().dispatch(hostEvent("saveProject"));

    expect(recus).toEqual(["saveProject"]);
    // ⚠️ Le DSL est INTOUCHÉ : un événement est une intention, pas un état.
    expect(store.getJsonString()).toBe(avant);
  });

  test("aucune notification aux abonnés (rien n'a changé)", () => {
    let notifications = 0;
    const store = new DslStore(minimalStudioDsl, undefined, {
      onHostEvent: () => undefined,
    });
    store.subscribe(() => {
      notifications += 1;
    });

    store.getRoot().dispatch(hostEvent("saveProject"));

    expect(notifications).toBe(0);
  });

  test("sans sink, l'événement est simplement ignoré (aucune levée)", () => {
    const store = new DslStore(minimalStudioDsl);
    const avant = store.getJsonString();

    expect(() => store.getRoot().dispatch(hostEvent("saveProject"))).not.toThrow();
    expect(store.getJsonString()).toBe(avant);
  });

  test("un sink qui lève ne casse pas le dispatch", () => {
    const store = new DslStore(minimalStudioDsl, undefined, {
      onHostEvent: () => {
        throw new Error("hôte en panne");
      },
    });

    expect(() => store.getRoot().dispatch(hostEvent("saveProject"))).not.toThrow();
  });

  test("une action ORDINAIRE passe toujours par la réduction", () => {
    const recus: string[] = [];
    const store = new DslStore(minimalStudioDsl, undefined, {
      onHostEvent: (name) => recus.push(name),
    });

    store.setLabel("Renommé");

    expect(recus).toEqual([]);
    expect(store.getJsonString()).toContain("Renommé");
  });

  test("les événements successifs sont transmis dans l'ordre", () => {
    const recus: string[] = [];
    const store = new DslStore(minimalStudioDsl, undefined, {
      onHostEvent: (name) => recus.push(name),
    });

    store.getRoot().dispatch(hostEvent("a"));
    store.getRoot().dispatch(hostEvent("b"));

    expect(recus).toEqual(["a", "b"]);
  });
});
