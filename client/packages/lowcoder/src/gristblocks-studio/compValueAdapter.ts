/**
 * GristBlocks Studio — adaptateur d'application de valeur résolue (P5.6.8 / D3.1).
 *
 * ## Rôle
 *
 * Appliquer une **valeur d'affichage résolue** à l'état NON PERSISTANT d'un
 * composant natif Lowcoder, à partir de l'identité stable de ce composant.
 *
 * Ce module est le **seul endroit** qui sait comment atteindre un comp natif
 * depuis GristBlocks. Aucun autre fichier du Studio ne parcourt l'arbre.
 *
 * ## ⚠️ Pourquoi PAS `comp.children.value.setValue(...)`
 *
 * Première tentative, **fausse** : `setValue` n'existe PAS comme méthode JS sur
 * le contrôle. Il est créé par `withMethodExposingBase`
 * (`withMethodExposing.tsx:23-54`) comme **méthode exposée**, invoquée par une
 * ACTION :
 *
 *     executeMethod(action) {
 *       const method = this.getMethodConfigInfo().find(m => m.method.name === action.value.methodName);
 *       result = method.execute(this, action.value.params);   // ← setValue passe par ici
 *     }
 *
 * Le chemin natif est donc celui de `ExecuteCompAction`
 * (`executeCompAction.tsx:107-118`) :
 *
 *     dispatch(routeByNameAction(name, customAction({ type: "execute", methodName, params }, false)))
 *
 * ⚠️ **Le dispatch doit être celui du `RootComp`**, PAS celui du comp visé.
 * `ROUTE_BY_NAME` est traité par `RootComp.reduce` (`rootComp.tsx:250-258`),
 * qui résout lui-même le comp par son nom :
 *
 *     if (action.type === CompActionTypes.ROUTE_BY_NAME) {
 *       const comp = this.findCompByName(action.name);
 *       if (comp) handlePromiseAndDispatch(action, comp.dispatch, action.action);
 *     }
 *
 * Dispatcher sur le comp lui-même ferait « réussir » l'appel sans aucun effet :
 * l'action ne remonterait jamais jusqu'à la racine.
 *
 * `editDSL: false` → **aucune écriture dans le DSL**. C'est exactement ce que
 * D3.1 exige.
 *
 * ## Ce que ce module ne fait pas
 *
 *   - il n'évalue rien : la valeur est transmise comme DONNÉE ;
 *   - il ne crée aucun comp, aucun store, aucun état parallèle ;
 *   - il ne décide pas QUAND synchroniser (c'est le coordinateur) ;
 *   - il ne touche ni au garde DSL ni à l'évaluation native.
 */
import { customAction } from "lowcoder-core";
import type { EditorState } from "comps/editorState";

/** Identité stable d'un composant dans le DSL (son `name`). */
export type CompName = string;

/** Résultat d'une tentative d'application. */
export type ApplyValueResult =
  | { ok: true }
  | { ok: false; reason: "comp-not-found" | "no-dispatch" | "no-exposing-value" };

/** Forme minimale du comp natif, telle qu'on la lit. */
type NativeCompLike = {
  dispatch?: (action: unknown) => unknown;
  children?: Record<string, unknown>;
};

/**
 * Extrait le comp Lowcoder sous-jacent à un `GridItemComp`.
 *
 * `getUICompByName` (`editorState.tsx:158`) rend un `GridItemComp` ; le comp
 * réel est `item.children.comp`. Aucun parcours d'arbre : l'API native
 * `getAllCompItems()` fait déjà le travail.
 */
function underlyingComp(item: unknown): NativeCompLike | undefined {
  const children = (item as { children?: Record<string, unknown> })?.children;
  const comp = children?.comp;
  if (comp && typeof comp === "object" && "children" in comp) {
    return comp as NativeCompLike;
  }
  return undefined;
}

/**
 * Applique `value` à l'état non persistant du champ `value` du comp `compName`.
 *
 * @param editorState l'`EditorState` du canvas (source d'identité native)
 * @param compName    le `name` du comp (« input1 »)
 * @param value       la valeur d'AFFICHAGE (jamais écrite dans le DSL)
 */
export function applyNonPersistedValue(
  editorState: EditorState | null | undefined,
  compName: CompName,
  value: string
): ApplyValueResult {
  if (!editorState) return { ok: false, reason: "comp-not-found" };

  const item = editorState.getUICompByName(compName);
  if (!item) return { ok: false, reason: "comp-not-found" };

  const comp = underlyingComp(item);
  if (!comp) return { ok: false, reason: "comp-not-found" };

  // Le contrôle d'état : c'est LUI qui porte `setValue` (voir l'en-tête).
  const stateControl = comp.children?.value as
    | { executeMethod?: (action: unknown) => boolean }
    | undefined;
  if (!stateControl || typeof stateControl.executeMethod !== "function") {
    return { ok: false, reason: "no-exposing-value" };
  }

  // ✅ Voie NATIVE : on invoque la méthode exposée du contrôle d'état, comme le
  // ferait un événement Lowcoder. `editDSL: false` → le DSL n'est pas touché.
  stateControl.executeMethod(
    customAction({ type: "execute", methodName: "setValue", params: [value] }, false)
  );

  return { ok: true };
}

/**
 * Description stable d'un refus, pour le diagnostic (D3.2) — jamais la valeur.
 */
export function describeApplyFailure(
  reason: Exclude<ApplyValueResult, { ok: true }>["reason"]
): string {
  switch (reason) {
    case "comp-not-found":
      return "composant introuvable";
    case "no-exposing-value":
      return "champ d'état absent";
    case "no-dispatch":
      return "composant sans dispatch";
  }
}