/**
 * GristBlocks — P6.C : suppression d'un composant dans le canvas.
 *
 * ## Pourquoi ce module
 *
 * Lowcoder supprime un composant par `GridCompOperator.deleteComp`
 * (`gridCompOperator.ts:244`), déclenché par les raccourcis Delete/Backspace de
 * l'ÉDITEUR (`editorHotKeys.tsx:87`). Le Studio ne monte pas cet éditeur : la
 * suppression n'existait donc pas. On réutilise l'ACTION native
 * (`deleteCompAction`), pas une autre mécanique.
 *
 * ## ⚠️ Ce que ce module ne fait PAS
 *
 * - Il ne supprime **jamais** un hook : le Studio n'édite pas les hooks
 *   (`ui_jarvis`-like defaults) et leur suppression passe par un autre chemin
 *   (`hooksComp.deleteAction`). Les hooks sélectionnés sont ignorés.
 * - Il n'affiche **aucun message** : c'est l'appelant qui décide (et le Studio
 *   n'a pas d'historique Ctrl+Z, contrairement au toast natif).
 * - Il ne valide rien : la suppression traverse le `dispatch` du `DslStore`,
 *   donc la garde P0 s'applique comme pour toute autre action.
 */

import { deferAction, deleteCompAction } from "lowcoder-core";
import type { EditorState } from "comps/editorState";

/**
 * ⚠️ Cibles où Delete/Backspace ne doivent PAS supprimer : champs de saisie,
 * éditeurs CodeMirror de l'inspecteur, zones contenteditable.
 */
const EDITABLE_SELECTOR =
  "input, textarea, select, [contenteditable='true'], .cm-editor, [role='textbox']";

/** Vrai si le focus est dans une zone de saisie (ou un éditeur). */
export function isEditableKeyTarget(target: EventTarget | null): boolean {
  if (!target || typeof (target as Element).closest !== "function") return false;
  return Boolean((target as Element).closest(EDITABLE_SELECTOR));
}

/** Un composant sélectionné, avec son nom d'exposition. */
interface SelectedComponent {
  readonly comp: { dispatch(action: unknown): void };
  readonly name: string;
}

/**
 * Les composants de `ui.items` sélectionnés (hooks exclus).
 *
 * ⚠️ `selectedComps()` couvre l'arbre entier, y compris les hooks de la racine.
 * On écarte ceux qui apparaissent dans `getHooksComp()` : les supprimer par
 * `item.dispatch` ne fonctionne pas et n'est pas du périmètre du Studio.
 */
function selectedUiComponents(editorState: EditorState): SelectedComponent[] {
  let hooks: readonly unknown[] = [];
  try {
    hooks = editorState.getHooksComp().getView();
  } catch {
    hooks = [];
  }
  const selected = editorState.selectedComps();
  const result: SelectedComponent[] = [];
  for (const comp of Object.values(selected) as unknown[]) {
    if (hooks.includes(comp)) continue;
    const item = comp as {
      dispatch?: (action: unknown) => void;
      children?: { name?: { getView?: () => unknown } };
    };
    const name = item.children?.name?.getView?.();
    if (typeof item.dispatch !== "function" || typeof name !== "string") continue;
    result.push({ comp: { dispatch: item.dispatch.bind(item) }, name });
  }
  return result;
}

/** Noms des composants supprimables sélectionnés (hooks exclus). */
export function selectedComponentNames(editorState: EditorState): string[] {
  return selectedUiComponents(editorState).map((entry) => entry.name);
}

/**
 * Supprime les composants sélectionnés et vide la sélection.
 * Rend les noms effectivement supprimés (vide si rien n'était sélectionné).
 *
 * ⚠️ Une action `DELETE_COMP` est dispatchée PAR composant, comme le fait
 * Lowcoder (`deferAction(deleteCompAction())`) : chaque dispatch traverse le
 * `DslStore`, déclenche la garde, et l'état final est validé avant publication.
 */
export function deleteSelectedComponents(editorState: EditorState): string[] {
  const targets = selectedUiComponents(editorState);
  if (targets.length === 0) return [];
  for (const target of targets) {
    target.comp.dispatch(deferAction(deleteCompAction()));
  }
  editorState.setSelectedCompNames(new Set());
  return targets.map((target) => target.name);
}