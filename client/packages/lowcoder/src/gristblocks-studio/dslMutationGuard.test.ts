/**
 * GristBlocks Studio — tests de la protection des mutations (P5.5.5)
 *
 * Vérifie que `DslStore.applyAction` refuse un état non conforme **avant** de
 * l'évaluer, et conserve l'état précédent en cas de rejet.
 *
 * ## Ce que ces tests protègent
 *
 * L'audit P5.5.3 a démontré qu'une action native pouvait injecter une expression
 * `{{…}}`, ensuite évaluée par Lowcoder, sans passer par le garde du constructeur.
 * La protection repose sur la SÉPARATION de trois étapes dans `applyAction` :
 *
 *   1. `reduce`           (sans évaluation)
 *   2. `assertDslAllowed` (avant évaluation)
 *   3. `evalAndReduce`    (seulement si conforme)
 *
 * Le test le plus important est celui qui vérifie qu'une expression est rejetée
 * **sans avoir été évaluée** : la valeur rendue ne doit pas être le résultat du
 * calcul.
 *
 * Aucun code malveillant réel n'est exécuté : les cas interdits utilisent une
 * expression arithmétique inoffensive.
 */
import { DslStore, minimalStudioDsl, STUDIO_ITEM_KEY } from "./dslStore";
import { changeChildAction, changeValueAction, wrapChildAction } from "lowcoder-core";
import { loadComps } from "comps";
import { DslGuardError } from "@gristblocks/grist-bridge";

beforeAll(async () => {
  await loadComps();
});

/** Construit une action ciblant une propriété du comp en profondeur. */
const propertyAction = (path: string[], value: string) => {
  let action: any = changeValueAction(value, true);
  for (let i = path.length - 1; i >= 0; i--) {
    action = wrapChildAction(path[i], action);
  }
  return action;
};

const INPUT_LABEL = ["ui", "comp", "items", STUDIO_ITEM_KEY, "comp", "label", "text"];
const INPUT_PLACEHOLDER = ["ui", "comp", "items", STUDIO_ITEM_KEY, "comp", "placeholder"];

/** Exécute une action via le dispatch réel du store (chemin de production). */
const dispatch = (store: DslStore, action: any) => (store as any).applyAction(action);

/** Vue évaluée du label — révèle si une expression a été interprétée. */
const labelView = (store: DslStore): string =>
  store.getRoot().children.ui.children.comp.children.items.children[STUDIO_ITEM_KEY]
    .children.comp.children.label.children.text.getView();

// ---------------------------------------------------------------------------
// Cas acceptés
// ---------------------------------------------------------------------------

describe("mutations acceptées", () => {
  test("un label ordinaire est accepté", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();

    dispatch(store, propertyAction(INPUT_LABEL, "Mon libellé"));

    expect(store.getLabel()).toBe("Mon libellé");
  });

  test("un placeholder ordinaire est accepté", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();

    dispatch(store, propertyAction(INPUT_PLACEHOLDER, "saisir ici"));

    expect(store.getPlaceholder()).toBe("saisir ici");
  });

  test("le texte ordinaire d'un Button est accepté", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();
    store.addButton();

    const json = store.toJsonValue();
    const buttonKey = Object.keys(json.ui.items).find(
      (k) => json.ui.items[k].compType === "button"
    )!;
    const btnText = ["ui", "comp", "items", buttonKey, "comp", "text"];

    dispatch(store, propertyAction(btnText, "Envoyer"));

    const apres = store.toJsonValue();
    expect(apres.ui.items[buttonKey].comp.text).toBe("Envoyer");
  });

  test("l'ajout d'un Input initial est conservé", () => {
    const store = new DslStore(minimalStudioDsl);
    expect(store.getLabel()).toBe("Nom initial");
  });

  test("l'ajout d'un Button est conservé", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();

    store.addButton();

    const json = store.toJsonValue();
    expect(Object.keys(json.ui.items).length).toBe(2);
    expect(Object.values(json.ui.items).some((i: any) => i.compType === "button")).toBe(true);
  });

  test("plusieurs mutations légitimes restent cohérentes", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();

    store.setLabel("A");
    dispatch(store, propertyAction(INPUT_LABEL, "B"));
    store.addButton();
    dispatch(store, propertyAction(INPUT_LABEL, "C"));

    expect(store.getLabel()).toBe("C");
    expect(Object.keys(store.toJsonValue().ui.items).length).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// Cas rejetés — le cœur de la protection
// ---------------------------------------------------------------------------

describe("mutations rejetées avant évaluation", () => {
  test("une expression dans le label est rejetée", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();

    expect(() => dispatch(store, propertyAction(INPUT_LABEL, "{{ 6 * 7 }}"))).toThrow(
      DslGuardError
    );
  });

  test("l'expression est rejetée SANS avoir été évaluée", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();

    try {
      dispatch(store, propertyAction(INPUT_LABEL, "{{ 6 * 7 }}"));
    } catch {
      /* attendu */
    }

    // Si l'évaluation avait eu lieu, le label vaudrait "42".
    expect(labelView(store)).not.toBe("42");
    expect(store.getLabel()).toBe("Nom initial");
  });

  test("une expression dans le placeholder est rejetée", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();

    expect(() =>
      dispatch(store, propertyAction(INPUT_PLACEHOLDER, "{{ 1 + 1 }}"))
    ).toThrow(DslGuardError);
  });

  test("une expression dans le texte d'un Button est rejetée", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();
    store.addButton();

    const json = store.toJsonValue();
    const buttonKey = Object.keys(json.ui.items).find(
      (k) => json.ui.items[k].compType === "button"
    )!;
    const btnText = ["ui", "comp", "items", buttonKey, "comp", "text"];

    expect(() => dispatch(store, propertyAction(btnText, "{{ x }}"))).toThrow(DslGuardError);
  });

  test("une expression imbriquée dans une chaîne est rejetée", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();

    expect(() =>
      dispatch(store, propertyAction(INPUT_LABEL, "texte {{ x }} fin"))
    ).toThrow(DslGuardError);
  });
});

// ---------------------------------------------------------------------------
// Conservation de l'état précédent
// ---------------------------------------------------------------------------

describe("état précédent préservé après rejet", () => {
  test("le label reste inchangé après un rejet", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();

    store.setLabel("Valeur valide");
    expect(store.getLabel()).toBe("Valeur valide");

    try {
      dispatch(store, propertyAction(INPUT_LABEL, "{{ 6 * 7 }}"));
    } catch {
      /* attendu */
    }

    expect(store.getLabel()).toBe("Valeur valide");
  });

  test("le DSL complet reste identique après un rejet", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();
    store.addButton();

    const avant = JSON.stringify(store.toJsonValue());

    try {
      dispatch(store, propertyAction(INPUT_LABEL, "{{ 6 * 7 }}"));
    } catch {
      /* attendu */
    }

    expect(JSON.stringify(store.toJsonValue())).toBe(avant);
  });

  test("les abonnés ne sont pas notifiés lors d'un rejet", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();

    const notifie = jest.fn();
    store.subscribe(notifie);

    try {
      dispatch(store, propertyAction(INPUT_LABEL, "{{ 6 * 7 }}"));
    } catch {
      /* attendu */
    }

    expect(notifie).not.toHaveBeenCalled();
  });

  test("le store reste utilisable après un rejet", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();

    try {
      dispatch(store, propertyAction(INPUT_LABEL, "{{ x }}"));
    } catch {
      /* attendu */
    }

    // Une mutation légitime doit continuer de fonctionner.
    dispatch(store, propertyAction(INPUT_LABEL, "Après rejet"));
    expect(store.getLabel()).toBe("Après rejet");
  });
});

// ---------------------------------------------------------------------------
// Non-régression des opérations Studio
// ---------------------------------------------------------------------------

describe("non-régression des opérations Studio", () => {
  test("addButton() fonctionne toujours", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();
    store.addButton();
    expect(Object.keys(store.toJsonValue().ui.items).length).toBe(2);
  });

  test("setLabel() fonctionne toujours", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();
    store.setLabel("Nouveau");
    expect(store.getLabel()).toBe("Nouveau");
  });

  test("le déplacement (action de layout) est accepté", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();

    // Action de layout telle que produite par `onLayoutChange`
    // (containerView.tsx:179 → changeChildAction("layout", ...)).
    //
    // ⚠️ Elle est émise par le conteneur, donc le chemin réel comporte le niveau
    // `ui` en plus : `ui` → `layout`. On envoie le layout COMPLET, car
    // `changeChildAction` remplace la map entière (un layout partiel casserait
    // l'invariant `items`/`layout`).
    const current = store.toJsonValue().ui.layout;
    const newLayout = {
      ...current,
      [STUDIO_ITEM_KEY]: { i: STUDIO_ITEM_KEY, x: 2, y: 3, w: 6, h: 8 },
    };
    // Le `dispatch` du conteneur est DÉJÀ préfixé par son chemin (`wrapDispatch`) :
    // l'action porte donc seulement `layout`. On passe par ce dispatch, comme
    // `containerView` le fait réellement — et non par `applyAction` directement.
    const ui: any = store.getRoot().children.ui.getComp();
    (ui.dispatch as (a: any) => void)(changeChildAction("layout", newLayout as any, true));

    const layout = store.toJsonValue().ui.layout[STUDIO_ITEM_KEY];
    expect(layout).toEqual({ i: STUDIO_ITEM_KEY, x: 2, y: 3, w: 6, h: 8 });
  });

  test("le DSL produit reste conforme au garde", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();
    store.addButton();
    store.setLabel("OK");

    // Le garde du constructeur doit accepter l'état courant.
    expect(() => new DslStore(store.toJsonValue())).not.toThrow();
  });
});
