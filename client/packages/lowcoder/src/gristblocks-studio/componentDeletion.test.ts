/**
 * GristBlocks Studio — P6.C : suppression d'un composant.
 *
 * Le module ne fait que dispatcher l'action native `DELETE_COMP` sur les
 * composants sélectionnés. Ces tests figent : le filtrage des zones de saisie,
 * l'exclusion des hooks, et le vidage de la sélection.
 */
import type { EditorState } from "comps/editorState";
import {
  deleteSelectedComponents,
  isEditableKeyTarget,
  selectedComponentNames,
} from "./componentDeletion";

// ---------------------------------------------------------------------------
// isEditableKeyTarget — ne jamais supprimer pendant une saisie
// ---------------------------------------------------------------------------

describe("isEditableKeyTarget", () => {
  const el = (html: string): HTMLElement => {
    const host = document.createElement("div");
    host.innerHTML = html;
    document.body.appendChild(host);
    return host.firstElementChild as HTMLElement;
  };

  afterEach(() => {
    document.body.innerHTML = "";
  });

  test("champs de saisie : input, textarea, select", () => {
    expect(isEditableKeyTarget(el("<input />"))).toBe(true);
    expect(isEditableKeyTarget(el("<textarea></textarea>"))).toBe(true);
    expect(isEditableKeyTarget(el("<select></select>"))).toBe(true);
  });

  test("contenteditable (CodeMirror) et rôle textbox", () => {
    expect(isEditableKeyTarget(el('<div contenteditable="true"></div>'))).toBe(true);
    const editor = el('<div class="cm-editor"><div class="cm-content"></div></div>');
    expect(isEditableKeyTarget(editor.querySelector(".cm-content"))).toBe(true);
    expect(isEditableKeyTarget(el('<span role="textbox"></span>'))).toBe(true);
  });

  test("élément ordinaire : la suppression est autorisée", () => {
    expect(isEditableKeyTarget(el("<div></div>"))).toBe(false);
    expect(isEditableKeyTarget(document.body)).toBe(false);
  });

  test("cible absente ou non-élément : autorisée (aucun champ en cause)", () => {
    expect(isEditableKeyTarget(null)).toBe(false);
    expect(isEditableKeyTarget(document.createTextNode("x"))).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// deleteSelectedComponents — action native, hooks exclus
// ---------------------------------------------------------------------------

type FakeComp = {
  dispatch: jest.Mock;
  children: { name: { getView: () => string } };
};

function fakeComp(name: string): FakeComp {
  return { dispatch: jest.fn(), children: { name: { getView: () => name } } };
}

function fakeEditorState(selection: FakeComp[], hooks: FakeComp[] = []) {
  const selectedComps = () =>
    Object.fromEntries(selection.map((comp) => [comp.children.name.getView(), comp]));
  const state = {
    selectedComps,
    getHooksComp: () => ({ getView: () => hooks }),
    setSelectedCompNames: jest.fn(),
  };
  return { state: state as unknown as EditorState, selectedComps };
}

describe("deleteSelectedComponents", () => {
  test("⭐ dispatch DELETE_COMP sur chaque composant sélectionné et vide la sélection", () => {
    const a = fakeComp("bouton1");
    const b = fakeComp("input1");
    const { state } = fakeEditorState([a, b]);

    expect(selectedComponentNames(state)).toEqual(["bouton1", "input1"]);
    const deleted = deleteSelectedComponents(state);

    expect(deleted).toEqual(["bouton1", "input1"]);
    for (const comp of [a, b]) {
      expect(comp.dispatch).toHaveBeenCalledTimes(1);
      expect(comp.dispatch).toHaveBeenCalledWith(
        expect.objectContaining({ type: "DELETE_COMP", path: [], priority: "defer" })
      );
    }
    expect((state as any).setSelectedCompNames).toHaveBeenCalledWith(new Set());
  });

  test("⚠️ un HOOK sélectionné est ignoré (ni nommé, ni supprimé)", () => {
    const hook = fakeComp("urlParams");
    const ui = fakeComp("bouton1");
    const { state } = fakeEditorState([hook, ui], [hook]);

    expect(selectedComponentNames(state)).toEqual(["bouton1"]);
    expect(deleteSelectedComponents(state)).toEqual(["bouton1"]);
    expect(hook.dispatch).not.toHaveBeenCalled();
    expect(ui.dispatch).toHaveBeenCalledTimes(1);
  });

  test("aucune sélection : rien n'est dispatché, la sélection n'est pas touchée", () => {
    const { state } = fakeEditorState([]);
    expect(deleteSelectedComponents(state)).toEqual([]);
    expect((state as any).setSelectedCompNames).not.toHaveBeenCalled();
  });

  test("un composant sans nom exploitable est ignoré (défensif)", () => {
    const anonyme = { dispatch: jest.fn(), children: {} } as unknown as FakeComp;
    // ⚠️ Construit à la main : `fakeEditorState` indexe par nom.
    const state = {
      selectedComps: () => ({ x: anonyme }),
      getHooksComp: () => ({ getView: () => [] }),
      setSelectedCompNames: jest.fn(),
    } as unknown as EditorState;
    expect(selectedComponentNames(state)).toEqual([]);
    expect(deleteSelectedComponents(state)).toEqual([]);
    expect(anonyme.dispatch).not.toHaveBeenCalled();
  });
});
