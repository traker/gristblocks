/**
 * GristBlocks — P8 / tranche A : LECTURE de la valeur d'un composant.
 *
 * ## Rôle
 *
 * Rendre la valeur **courante** d'un composant du DSL, pour la transmettre à un
 * enregistrement Grist. C'est le symétrique exact de `compValueAdapter.ts`, qui
 * ne sait qu'**écrire** (`:114-116`).
 *
 * ## ⚠️ Pourquoi ce module est séparé de `compValueAdapter`
 *
 * `compValueAdapter` importe `lowcoder-core` (pour `customAction`) et le TYPE
 * `EditorState`. L'exécuteur d'écriture (`gristWrite.ts`) doit rester **sans
 * dépendance Lowcoder** : c'est la condition pour qu'il parte tel quel dans le
 * dépôt séparé (état des lieux §11, tranche 1 autonome).
 *
 * Ce module n'importe donc **rien** : ni `lowcoder-core`, ni l'éditeur. Il lit un
 * arbre par sa forme, pas par son type nominal — ce qui le rend utilisable avec
 * un `RootComp` réel comme avec une forme simulée en test.
 *
 * ## La forme lue (relevée, pas devinée)
 *
 * C'est exactement ce que faisait la génération 1 dans
 * `appView/AppViewInstance.tsx:288-309` :
 *
 *     root.children.ui.getAllCompItems()          // items de layout
 *       → item.children.name.getView() === nom
 *       → item.children.comp.children.value.getView().value     (état)
 *       → item.children.comp.exposingValues[property]           (exposé)
 *
 * `getAllCompItems()` est l'API native (`comps/comps/uiComp.tsx:71`), qui
 * parcourt elle-même les conteneurs imbriqués : aucun parcours manuel.
 *
 * ## Ce que ce module ne fait pas
 *
 *   - il n'évalue rien : il lit une valeur **déjà** calculée par le moteur ;
 *   - il n'écrit rien ;
 *   - il ne connaît ni Grist ni les Queries ;
 *   - il ne LÈVE jamais : un arbre absent est un refus typé.
 */

/**
 * Pourquoi une lecture a échoué.
 *
 * Les trois cas sont **distincts** à dessein : un diagnostic d'écriture doit
 * pouvoir dire « le composant n'existe pas » sans le confondre avec « le
 * composant existe mais n'a pas cette valeur ».
 */
export type CompReadFailure = "no-tree" | "comp-not-found" | "no-value";

/** Résultat d'une lecture — jamais une exception. */
export type CompReadResult =
  | { readonly ok: true; readonly value: unknown }
  | { readonly ok: false; readonly reason: CompReadFailure };

/** Forme minimale d'un contrôle porteur d'une vue. */
type ControlLike = { getView?: () => unknown };

/** Forme minimale d'un comp natif, telle qu'on la lit. */
type CompLike = {
  children?: Record<string, ControlLike | undefined>;
  exposingValues?: Record<string, unknown>;
};

/** Forme minimale d'un item de layout (`GridItemComp`). */
type ItemLike = {
  children?: {
    name?: ControlLike;
    comp?: CompLike;
  };
};

/** Extrait la table des items de l'arbre, si elle est exploitable. */
function readItems(root: unknown): Record<string, unknown> | undefined {
  const ui = (root as { children?: { ui?: { getAllCompItems?: () => unknown } } })
    ?.children?.ui;
  if (!ui || typeof ui.getAllCompItems !== "function") return undefined;

  try {
    const items = ui.getAllCompItems();
    if (!items || typeof items !== "object") return undefined;
    return items as Record<string, unknown>;
  } catch {
    // Un arbre en cours de réduction ne doit pas faire tomber l'appelant.
    return undefined;
  }
}

/** Nom du composant porté par un item, ou `undefined`. */
function itemName(item: ItemLike): unknown {
  const nameControl = item?.children?.name;
  if (!nameControl || typeof nameControl.getView !== "function") return undefined;
  try {
    return nameControl.getView();
  } catch {
    return undefined;
  }
}

/**
 * Lit `property` sur le composant `componentName`.
 *
 * @param root          la racine du DSL (un `RootComp` en production)
 * @param componentName le `name` stable du composant (« requestOwner »)
 * @param property      `"value"` pour l'état, sinon un nom exposé
 *
 * ## ⚠️ `"value"` n'est pas un exposé comme un autre
 *
 * L'état d'un composant vit dans son contrôle `value` (un `stateComp`), qui
 * n'apparaît PAS dans `exposingValues` avec la même forme : on le lit par
 * `getView().value`, exactement comme la génération 1. Les autres propriétés
 * sont lues dans `exposingValues`, déjà résolu par le moteur.
 *
 * ## ⚠️ « pas de valeur » ≠ « valeur vide »
 *
 * Si le contrôle existe, la valeur rendue peut être `""`, `null` ou `undefined`
 * — c'est une donnée, et l'appelant décide. `no-value` ne signifie qu'une
 * chose : **ce composant n'expose pas cette propriété**.
 */
export function readCompValue(
  root: unknown,
  componentName: string,
  property: string
): CompReadResult {
  if (typeof componentName !== "string" || componentName.length === 0) {
    return { ok: false, reason: "comp-not-found" };
  }
  if (typeof property !== "string" || property.length === 0) {
    return { ok: false, reason: "no-value" };
  }

  const items = readItems(root);
  if (!items) return { ok: false, reason: "no-tree" };

  let item: ItemLike | undefined;
  for (const candidate of Object.values(items)) {
    if (itemName(candidate as ItemLike) === componentName) {
      item = candidate as ItemLike;
      break;
    }
  }
  if (!item) return { ok: false, reason: "comp-not-found" };

  const comp = item.children?.comp;
  if (!comp || typeof comp !== "object") return { ok: false, reason: "comp-not-found" };

  if (property === "value") {
    const valueControl = comp.children?.value;
    if (!valueControl || typeof valueControl.getView !== "function") {
      return { ok: false, reason: "no-value" };
    }
    let view: unknown;
    try {
      view = valueControl.getView();
    } catch {
      return { ok: false, reason: "no-value" };
    }
    if (!view || typeof view !== "object") return { ok: false, reason: "no-value" };
    return { ok: true, value: (view as { value?: unknown }).value };
  }

  const exposed = comp.exposingValues;
  if (!exposed || !Object.prototype.hasOwnProperty.call(exposed, property)) {
    return { ok: false, reason: "no-value" };
  }
  return { ok: true, value: exposed[property] };
}

/**
 * Description stable d'un refus, pour le diagnostic — **jamais** la valeur.
 *
 * Même doctrine que `describeApplyFailure` (`compValueAdapter.ts:124-135`) : un
 * message utilisateur ne doit pas divulguer le contenu d'un champ.
 */
export function describeCompReadFailure(reason: CompReadFailure): string {
  switch (reason) {
    case "no-tree":
      return "arbre de composants indisponible";
    case "comp-not-found":
      return "composant introuvable";
    case "no-value":
      return "propriété absente sur le composant";
  }
}


/**
 * Noms des composants **saisissables** : ceux qui portent un contrôle d'état
 * `value` — donc ceux qu'une règle d'écriture peut lire.
 *
 * ## Pourquoi cette fonction existe
 *
 * Le panneau d'écriture doit proposer les composants RÉELS de l'interface, pas
 * une liste devinée. Lire l'arbre garantit qu'un nom proposé est un nom
 * utilisable : proposer un composant sans état produirait une règle qui échoue
 * à l'exécution (« propriété absente »).
 *
 * Rend les noms **triés** et **sans doublon** (un composant peut apparaître
 * dans plusieurs conteneurs ; `getAllCompItems` les aplatit déjà, mais un nom
 * dupliqué dans le DSL ne doit pas produire deux entrées).
 *
 * ⚠️ Un arbre indisponible rend un tableau VIDE, jamais une erreur : appeler
 * cette fonction avant le premier rendu est normal.
 */
export function listCompNamesWithValue(root: unknown): string[] {
  const items = readItems(root);
  if (!items) return [];

  const names = new Set<string>();
  for (const candidate of Object.values(items)) {
    const item = candidate as ItemLike;
    const name = itemName(item);
    if (typeof name !== "string" || name.length === 0) continue;

    const valueControl = item?.children?.comp?.children?.value;
    if (valueControl && typeof valueControl.getView === "function") {
      names.add(name);
    }
  }
  return Array.from(names).sort((a, b) => a.localeCompare(b, "fr"));
}
