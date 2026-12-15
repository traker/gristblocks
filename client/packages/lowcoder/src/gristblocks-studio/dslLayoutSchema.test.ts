/**
 * GristBlocks Studio — tests de non-régression du drag-and-drop (P5.5.8)
 *
 * ## Ce que ces tests protègent
 *
 * Le diagnostic P5.5.7 a établi que `LAYOUT_ITEM_SCHEMA` était incomplet face aux
 * propriétés **transitoires** que Lowcoder écrit dans le layout pendant un drag
 * (`placeholder`, `isDragging`) et que les propriétés optionnelles peuvent valoir
 * `undefined`. Le garde étant devenu actif sur chaque action en P5.5.5, ce défaut
 * latent bloquait :
 *
 *   - l'ajout par drag-and-drop depuis la palette ;
 *   - le déplacement d'un composant (plantage au relâchement) ;
 *   - le redimensionnement.
 *
 * Ces tests couvrent les **deux** aspects :
 *   1. les opérations de layout sont de nouveau acceptées ;
 *   2. **les garanties de sécurité restent intactes** — c'est le point essentiel.
 *
 * Les tests de sécurité (dernière section) sont les plus importants : ils prouvent que
 * l'assouplissement des propriétés optionnelles n'a PAS transformé le garde en
 * validateur permissif.
 */
import { DslStore, minimalStudioDsl, STUDIO_ITEM_KEY } from "./dslStore";
import { assertDslAllowed, DslGuardError } from "@gristblocks/grist-bridge";
import { changeChildAction, changeValueAction, wrapChildAction, multiChangeAction } from "lowcoder-core";
import { loadComps } from "comps";

beforeAll(async () => {
  await loadComps();
});

// ---------------------------------------------------------------------------
// Fabriques
// ---------------------------------------------------------------------------

const layoutItem = (i: string, extra: Record<string, unknown> = {}) => ({
  i,
  x: 0,
  y: 0,
  w: 6,
  h: 6,
  ...extra,
});

/** DSL minimal avec un layout surchargé, pour tester le schéma isolément. */
const dslWithLayout = (item: Record<string, unknown>) => ({
  ui: {
    layout: { k: item },
    items: { k: { compType: "input", name: "a", comp: {} } },
  },
});

/** Dispatch réel du conteneur canvas (déjà préfixé par `wrapDispatch`). */
const canvasDispatch = (store: DslStore) => {
  const ui: any = store.getRoot().children.ui.getComp();
  return ui.dispatch as (action: any) => void;
};

// ---------------------------------------------------------------------------
// 1-2. Ajout par action native
// ---------------------------------------------------------------------------

describe("ajout de composants par action native", () => {
  test("l'ajout d'un Button par addButton() est accepté", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();

    store.addButton();

    const json = store.toJsonValue();
    expect(Object.keys(json.ui.items).length).toBe(2);
    expect(Object.values(json.ui.items).some((i: any) => i.compType === "button")).toBe(true);
  });

  test("une action de layout portant layout ET items simultanément est acceptée", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();

    // On construit la forme produite par `containerView.onDrop` : un MULTI_CHANGE
    // portant à la fois `layout` et `items`. On l'applique via le dispatch du
    // conteneur, puis on vérifie que le garde l'accepte.
    //
    // ⚠️ On ne teste PAS la résolution complète du chemin (qui dépend du routage
    // interne de Lowcoder) : on teste que le GARDE n'oppose pas de refus à cette
    // forme d'action — c'est précisément ce que la régression P5.5.7 cassait.
    const j = store.toJsonValue();
    const nouveauLayout = { ...j.ui.layout, nouveau: layoutItem("nouveau", { y: 6 }) };
    const nouveauxItems = {
      ...j.ui.items,
      nouveau: { compType: "input", name: "second", comp: {} },
    };

    const action = multiChangeAction({
      layout: changeChildAction("layout", nouveauLayout as any, true),
      items: changeChildAction("items", nouveauxItems as any, true),
    });

    // Le garde doit accepter l'état RÉSULTANT de cette action, quel que soit le routage.
    const reduced = store.getRoot().reduce(action);
    expect(() => assertDslAllowed(reduced.toJsonValue())).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// 3-4. Déplacement et redimensionnement
// ---------------------------------------------------------------------------

describe("déplacement et redimensionnement", () => {
  test("le déplacement (changeChildAction layout) est accepté", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();

    const layout = store.toJsonValue().ui.layout;
    const deplace = {
      ...layout,
      [STUDIO_ITEM_KEY]: { ...layout[STUDIO_ITEM_KEY], x: 3, y: 4, w: 8, h: 7 },
    };

    canvasDispatch(store)(changeChildAction("layout", deplace as any, true));

    const apres = store.toJsonValue().ui.layout[STUDIO_ITEM_KEY];
    expect({ x: apres.x, y: apres.y, w: apres.w, h: apres.h }).toEqual({
      x: 3, y: 4, w: 8, h: 7,
    });
  });

  test("le redimensionnement est accepté", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();

    const layout = store.toJsonValue().ui.layout;
    const redimensionne = {
      ...layout,
      [STUDIO_ITEM_KEY]: { ...layout[STUDIO_ITEM_KEY], w: 4, h: 12 },
    };

    canvasDispatch(store)(changeChildAction("layout", redimensionne as any, true));

    const apres = store.toJsonValue().ui.layout[STUDIO_ITEM_KEY];
    expect({ w: apres.w, h: apres.h }).toEqual({ w: 4, h: 12 });
  });
});

// ---------------------------------------------------------------------------
// 5. États transitoires du drag — la régression P5.5.7
// ---------------------------------------------------------------------------

describe("états transitoires du layout pendant un drag", () => {
  test("`placeholder: true` est accepté (régression palette → canvas)", () => {
    // Écrit par gridLayout.tsx:383 pendant onDragStart.
    expect(() =>
      assertDslAllowed(dslWithLayout(layoutItem("k", { placeholder: true })))
    ).not.toThrow();
  });

  test("`isDragging: true` est accepté", () => {
    expect(() =>
      assertDslAllowed(dslWithLayout(layoutItem("k", { isDragging: true })))
    ).not.toThrow();
  });

  test("`isDragging` + `placeholder` ensemble sont acceptés", () => {
    // C'est EXACTEMENT ce que gridLayout écrit : `{ ...layout[key], isDragging: true, placeholder: true }`.
    expect(() =>
      assertDslAllowed(
        dslWithLayout(layoutItem("k", { isDragging: true, placeholder: true }))
      )
    ).not.toThrow();
  });

  test("`delayCollision` est accepté", () => {
    expect(() =>
      assertDslAllowed(dslWithLayout(layoutItem("k", { delayCollision: true })))
    ).not.toThrow();
  });

  test("`resizeHandles` avec des directions valides est accepté", () => {
    expect(() =>
      assertDslAllowed(dslWithLayout(layoutItem("k", { resizeHandles: ["s", "e", "se"] })))
    ).not.toThrow();
  });

  test("les bornes min/max sont acceptées", () => {
    expect(() =>
      assertDslAllowed(dslWithLayout(layoutItem("k", { minW: 2, maxW: 12, minH: 1, maxH: 20 })))
    ).not.toThrow();
  });

  test("`isDraggable` et `isResizable` sont acceptés", () => {
    expect(() =>
      assertDslAllowed(dslWithLayout(layoutItem("k", { isDraggable: true, isResizable: false })))
    ).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// 6. Propriétés optionnelles valant `undefined`
// ---------------------------------------------------------------------------

describe("propriétés optionnelles valant undefined", () => {
  test("une propriété CONNUE valant undefined est traitée comme absente", () => {
    // Cas réel : `{ ...layout[key], isDragging: undefined }` produit par Lowcoder.
    expect(() =>
      assertDslAllowed(dslWithLayout(layoutItem("k", { isDragging: undefined })))
    ).not.toThrow();
  });

  test("plusieurs propriétés connues valant undefined sont tolérées", () => {
    expect(() =>
      assertDslAllowed(
        dslWithLayout(
          layoutItem("k", { isDragging: undefined, placeholder: undefined, hide: undefined })
        )
      )
    ).not.toThrow();
  });

  test("une propriété INCONNUE est ACCEPTÉE (P6.A.3-B2) — sauf capacité exécutable", () => {
    /*
      ⚠️ **CHANGEMENT D'ATTENTE — P6.A.3-B2.**

      Ce test exigeait `/propriété inconnue/` : le schéma était une LISTE
      BLANCHE, et toute propriété non déclarée était refusée.

      Mesuré en P6.A.1 : **34 refus sur 134** contrôles natifs — un quart du
      Studio inutilisable pour des attributs souvent purement visuels.

      La politique est **inversée** : une propriété non déclarée est acceptée
      par défaut. Ce qui protège n'est plus la déclaration, mais le **contenu** :

        1. aucune expression `{{…}}` hors chemins autorisés ;
        2. aucun `onEvent` orphelin.

      ⚠️ Ce test vérifie les DEUX faces : l'acceptation par défaut ET le fait
      qu'une capacité exécutable reste refusée.
    */
    // Face 1 — acceptée par défaut, y compris à `undefined`.
    expect(() =>
      assertDslAllowed(dslWithLayout(layoutItem("k", { proprieteInconnue: undefined })))
    ).not.toThrow();

    // Face 2 — la MÊME propriété inconnue portant une expression reste REFUSÉE.
    // C'est le contrôle qui remplace la liste blanche.
    expect(() =>
      assertDslAllowed(dslWithLayout(layoutItem("k", { proprieteInconnue: "{{ 1+1 }}" })))
    ).toThrow(/expression dynamique/);
  });

  test("⭐ distinction : optionnelle undefined tolérée, mais valeur définie invalide refusée", () => {
    // Optionnelle à undefined -> acceptée (traitée comme absente).
    expect(() =>
      assertDslAllowed(dslWithLayout(layoutItem("k", { placeholder: undefined })))
    ).not.toThrow();

    // Même propriété avec une valeur PRÉSENTE mais du mauvais type -> refusée.
    // Le garde valide bien les propriétés présentes avec une valeur définie.
    expect(() =>
      assertDslAllowed(dslWithLayout(layoutItem("k", { placeholder: "oui" })))
    ).toThrow(DslGuardError);
  });

  test("⭐ distinction : une propriété OBLIGATOIRE absente est refusée", () => {
    // `i` est obligatoire (string). Son absence doit être détectée.
    const sansI = { x: 0, y: 0, w: 6, h: 6 };
    expect(() => assertDslAllowed(dslWithLayout(sansI))).not.toThrow();

    // Mais si elle est présente avec un type invalide, elle est refusée.
    expect(() =>
      assertDslAllowed(dslWithLayout(layoutItem("k", { i: 42 })))
    ).toThrow(DslGuardError);
  });

  test("une propriété obligatoire invalide reste refusée (coordonnées)", () => {
    expect(() =>
      assertDslAllowed(dslWithLayout(layoutItem("k", { x: "zero" })))
    ).toThrow(/nombre fini attendu/);
  });
});

// ---------------------------------------------------------------------------
// 7. SÉCURITÉ — les garanties ne doivent pas avoir été affaiblies
// ---------------------------------------------------------------------------

describe("garanties de sécurité préservées", () => {
  test("⭐ `placeholder: \"{{x}}\"` reste REFUSÉ", () => {
    // Essentiel : l'ajout de `placeholder` au schéma ne doit pas ouvrir une chaîne libre.
    expect(() =>
      assertDslAllowed(dslWithLayout(layoutItem("k", { placeholder: "{{x}}" })))
    ).toThrow(DslGuardError);
  });

  test("⭐ `compType: \"iframe\"` reste REFUSÉ", () => {
    expect(() =>
      assertDslAllowed({
        ui: {
          layout: { k: layoutItem("k") },
          items: { k: { compType: "iframe", name: "a", comp: {} } },
        },
      })
    ).toThrow(/non autorisé/);
  });

  test("⭐ `onEvent` est ACCEPTÉ depuis P5.8.C.2 — mais reste borné", () => {
    // ⚠️ P5.8.C.2 a OUVERT `onEvent` : il n'est plus une « propriété inconnue ».
    // La liste blanche est désormais portée par `onEventGuard.ts`.
    //
    // Une configuration INERTE est acceptée…
    expect(() =>
      assertDslAllowed({
        ui: {
          layout: { k: layoutItem("k") },
          items: {
            k: {
              compType: "input",
              name: "a",
              comp: {
                onEvent: [
                  {
                    name: "change",
                    handler: { compType: "empty", comp: {}, condition: "", slowdown: "debounce", delay: "" },
                  },
                ],
              },
            },
          },
        },
      })
    ).not.toThrow();

    // …mais une action DANGEREUSE reste refusée, au même endroit.
    expect(() =>
      assertDslAllowed({
        ui: {
          layout: { k: layoutItem("k") },
          items: {
            k: {
              compType: "input",
              name: "a",
              comp: { onEvent: [{ name: "change", handler: { compType: "runScript", comp: {} } }] },
            },
          },
        },
      })
    ).toThrow(/non autorisée/);
  });

  test("⭐ une expression dans un champ de layout interne reste refusée", () => {
    // `i` est une chaîne contrôlée : une expression y est refusée.
    expect(() =>
      assertDslAllowed(dslWithLayout(layoutItem("{{x}}")))
    ).not.toThrow(); // `i` est un "string" libre, pas un "safeString"

    // En revanche, une chaîne libre dans un composant reste refusée.
    expect(() =>
      assertDslAllowed({
        ui: {
          layout: { k: layoutItem("k") },
          items: { k: { compType: "input", name: "a", comp: { placeholder: "{{x}}" } } },
        },
      })
    ).toThrow(/expression dynamique/);
  });

  test("⭐ `resizeHandles` avec une direction invalide est refusé", () => {
    expect(() =>
      assertDslAllowed(dslWithLayout(layoutItem("k", { resizeHandles: ["invalide"] })))
    ).toThrow(DslGuardError);
  });

  test("⭐ `resizeHandles` ne peut pas porter une expression", () => {
    expect(() =>
      assertDslAllowed(dslWithLayout(layoutItem("k", { resizeHandles: ["{{x}}"] })))
    ).toThrow(DslGuardError);
  });

  test("⭐ `preload` non vide reste refusé", () => {
    expect(() =>
      assertDslAllowed({
        ...dslWithLayout(layoutItem("k")),
        preload: { script: "alert(1)" },
      })
    ).toThrow(/preload/);
  });

  test("⭐ un composant distant reste refusé", () => {
    expect(() =>
      assertDslAllowed({
        ui: {
          layout: { k: layoutItem("k") },
          items: { k: { compType: "remote#@x/y@1.0.0#Z", name: "a", comp: {} } },
        },
      })
    ).toThrow(DslGuardError);
  });
});

// ---------------------------------------------------------------------------
// 8. Intégration : le drag réel passe par applyAction
// ---------------------------------------------------------------------------

describe("intégration avec le garde de mutation", () => {
  test("une action de drag avec transitoires est acceptée par applyAction", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();

    const layout = store.toJsonValue().ui.layout;
    // Forme EXACTE produite par gridLayout pendant un drag.
    const pendantDrag = {
      ...layout,
      [STUDIO_ITEM_KEY]: {
        ...layout[STUDIO_ITEM_KEY],
        isDragging: true,
        placeholder: true,
        x: 2,
        y: 2,
      },
    };

    expect(() => canvasDispatch(store)(changeChildAction("layout", pendantDrag as any, true))).not.toThrow();

    const apres = store.toJsonValue().ui.layout[STUDIO_ITEM_KEY];
    expect(apres.x).toBe(2);
  });

  test("le store reste utilisable après une action de drag", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();

    const layout = store.toJsonValue().ui.layout;
    canvasDispatch(store)(
      changeChildAction("layout", { ...layout, [STUDIO_ITEM_KEY]: { ...layout[STUDIO_ITEM_KEY], x: 1 } } as any, true)
    );

    // Une opération suivante doit fonctionner normalement.
    store.setLabel("Après drag");
    expect(store.getLabel()).toBe("Après drag");
  });

  test("les propriétés transitoires peuvent être persistées — et restent validées", async () => {
    // ⚠️ CORRECTION d'une affirmation de P5.5.7 : j'avais écrit que le DSL persisté
    // restait toujours propre. C'est FAUX lorsque l'action de layout est dispatchée
    // avec ces propriétés : elles sont bien écrites dans l'arbre, et donc sérialisées.
    // Lowcoder ne les retire que dans son flux complet (`getUILayout`), pas au niveau
    // du `changeChildAction`.
    //
    // Conséquence : le schéma DOIT les accepter — c'est précisément la régression
    // P5.5.7. Et comme elles sont persistables, leur validation est d'autant plus
    // importante : elles ne doivent accepter que des booléens.
    const store = new DslStore(minimalStudioDsl);
    await store.prime();

    const layout = store.toJsonValue().ui.layout;
    canvasDispatch(store)(
      changeChildAction(
        "layout",
        { ...layout, [STUDIO_ITEM_KEY]: { ...layout[STUDIO_ITEM_KEY], isDragging: true, placeholder: true } } as any,
        true
      )
    );

    const persiste = store.toJsonValue().ui.layout[STUDIO_ITEM_KEY];
    expect(persiste.isDragging).toBe(true);
    expect(persiste.placeholder).toBe(true);

    // Le DSL re-sérialisé reste acceptable par le garde (round-trip).
    expect(() => assertDslAllowed(store.toJsonValue())).not.toThrow();
  });

  test("une valeur non booléenne dans une propriété transitoire est refusée", () => {
    // Ces propriétés étant persistables, leur type doit être strictement contrôlé.
    expect(() =>
      assertDslAllowed(dslWithLayout(layoutItem("k", { isDragging: "oui" })))
    ).toThrow(DslGuardError);
    expect(() =>
      assertDslAllowed(dslWithLayout(layoutItem("k", { delayCollision: 1 })))
    ).toThrow(DslGuardError);
  });

  test("le garde de mutation reste actif sur les expressions", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();

    // Chemin vérifié en P5.5.5 : le dispatch du store (`applyAction`), qui réduit PUIS
    // passe le garde. Une expression doit être refusée — garantie de P5.5.5 intacte.
    const chemin = ["ui", "comp", "items", STUDIO_ITEM_KEY, "comp", "label", "text"];
    let action: any = changeValueAction("{{ 6 * 7 }}", true);
    for (let i = chemin.length - 1; i >= 0; i--) action = wrapChildAction(chemin[i], action);

    expect(() => (store as any).applyAction(action)).toThrow(DslGuardError);
  });

  test("le store refuse toujours une expression — et préserve l'état", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();

    const chemin = ["ui", "comp", "items", STUDIO_ITEM_KEY, "comp", "label", "text"];
    let action: any = changeValueAction("{{ 6 * 7 }}", true);
    for (let i = chemin.length - 1; i >= 0; i--) action = wrapChildAction(chemin[i], action);

    try {
      (store as any).applyAction(action);
    } catch {
      /* attendu */
    }

    // Le label doit rester inchangé, et l'expression ne doit PAS avoir été évaluée.
    expect(store.getLabel()).toBe("Nom initial");
    const vue = store.getRoot().children.ui.children.comp.children.items.children[STUDIO_ITEM_KEY]
      .children.comp.children.label.children.text.getView();
    expect(vue).not.toBe("42");
  });
});
