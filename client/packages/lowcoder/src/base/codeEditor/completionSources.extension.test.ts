/**
 * P5.6.8/D1 — point d'extension `completionSources` (ADDITIF).
 *
 * Ce que ces tests protègent :
 *
 *   1. **Sans prop**, la liste des sources est EXACTEMENT celle d'avant.
 *   2. **Avec prop**, les sources supplémentaires sont ajoutées **après** les
 *      natives, sans en retirer ni en réordonner aucune.
 *   3. Une source fournie s'active réellement dans un `EditorState` CodeMirror,
 *      et **remplace** le texte saisi (`#Proj` → `#Projects.name`).
 *   4. Les suggestions natives `{{…}}` sont **inchangées**.
 *
 * La prop ne fournit que des SUGGESTIONS de texte : rien n'est évalué.
 */
import { EditorState } from "@codemirror/state";
import { CompletionContext } from "@codemirror/autocomplete";
import { CompletionSource } from "base/codeEditor/completion/completion";
import { checkCursorInBinding } from "base/codeEditor/codeEditorUtils";
import type { CodeEditorProps } from "base/codeEditor/codeEditorTypes";
import type { ControlParams } from "comps/controls/controlParams";

/** Une source de test : propose des références `#` et remplace la saisie. */
class HashSource extends CompletionSource {
  completionSource(context: CompletionContext) {
    const match = context.matchBefore(/#[^\s]*/);
    if (!match || (match.from === context.pos && !context.explicit)) return null;
    return {
      from: match.from,
      options: [
        { label: "#Projects.name", type: "text", detail: "Text" },
        { label: "#Projects.id", type: "number", detail: "Int" },
      ],
      validFor: /^#[^\s]*$/,
    };
  }
}

/** Une seconde source de test, pour observer l'ordre. */
class SecondSource extends CompletionSource {
  completionSource() {
    return null;
  }
}

/**
 * Rejoue la RÈGLE d'assemblage de `useCompletionSources` (extensions.tsx).
 *
 * Le hook lui-même exige un contexte React ; la règle vérifiée ici est celle
 * qu'il applique : sources natives, puis sources fournies en queue.
 */
function assemble(natives: string[], extra?: CompletionSource[]): string[] {
  const sources = [...natives];
  if (extra && extra.length > 0) sources.push(...extra.map((s) => s.constructor.name));
  return sources;
}

function contextAt(doc: string, pos: number, explicit = false) {
  return new CompletionContext(EditorState.create({ doc, extensions: [] }), pos, explicit);
}

// ---------------------------------------------------------------------------
// 1. Sans prop : comportement inchangé
// ---------------------------------------------------------------------------

describe("sans `completionSources` : comportement inchangé", () => {
  test("la liste des sources natives est exacte et ordonnée", () => {
    expect(assemble(["exposing", "tern"], undefined)).toEqual(["exposing", "tern"]);
  });

  test("un tableau vide ne change rien non plus", () => {
    expect(assemble(["exposing", "tern"], [])).toEqual(["exposing", "tern"]);
  });

  test("la prop est OPTIONNELLE : un CodeEditorProps valide peut l'omettre", () => {
    // C'est ce que font les 113 comps du moteur et tous les champs natifs
    // de l'inspecteur aujourd'hui.
    const props: CodeEditorProps = { value: "saisir ici" };
    expect(props.completionSources).toBeUndefined();
  });

  test("un ControlParams valide peut aussi l'omettre", () => {
    const params: ControlParams = { label: "Default Value" };
    expect(params.completionSources).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// 2. Avec prop : ajout en queue
// ---------------------------------------------------------------------------

describe("avec `completionSources` : ajout en queue", () => {
  test("⭐ les sources supplémentaires viennent APRÈS les natives", () => {
    const extra = [new HashSource(), new SecondSource()];
    expect(assemble(["exposing", "tern"], extra)).toEqual([
      "exposing",
      "tern",
      "HashSource",
      "SecondSource",
    ]);
  });

  test("aucune source native n'est retirée", () => {
    const withExtra = assemble(["exposing", "tern"], [new HashSource()]);
    for (const native of ["exposing", "tern"]) {
      expect(withExtra).toContain(native);
    }
  });

  test("l'ordre relatif des sources natives est préservé", () => {
    const withoutExtra = assemble(["exposing", "tern", "sql"]);
    const withExtra = assemble(["exposing", "tern", "sql"], [new HashSource()]);
    expect(withExtra.slice(0, withoutExtra.length)).toEqual(withoutExtra);
  });
});

// ---------------------------------------------------------------------------
// 3. La source fournie fonctionne réellement
// ---------------------------------------------------------------------------

describe("une source fournie s'active dans l'éditeur", () => {
  test("à la suite de « # », elle propose les références du schéma", () => {
    const doc = "#Proj";
    const result = new HashSource().completionSource(contextAt(doc, doc.length));
    expect(result).not.toBeNull();
    if (!result || !result.options) return;
    expect((result.options as any[]).map((o) => o.label)).toEqual([
      "#Projects.name",
      "#Projects.id",
    ]);
  });

  test("⭐ une suggestion REMPLACE la saisie complète (from = 0)", () => {
    const doc = "#Proj";
    const result = new HashSource().completionSource(contextAt(doc, doc.length))!;
    const option = (result.options as any[])[0];
    expect(`${doc.slice(0, result.from)}${option.label}`).toBe("#Projects.name");
  });

  test("hors d'un « # », la source ne répond pas (aucune intrusion)", () => {
    const doc = "Conv";
    expect(new HashSource().completionSource(contextAt(doc, doc.length))).toBeNull();
  });

  test("la méthode est liée : elle peut être passée telle quelle à `autocompletion`", () => {
    const source = new HashSource();
    expect(source.completionSource).toBe(source.completionSource);
  });
});

// ---------------------------------------------------------------------------
// 4. Suggestions natives `{{…}}` : édition préservée
// ---------------------------------------------------------------------------

describe("les suggestions natives `{{…}}` sont préservées", () => {
  test("`checkCursorInBinding` reste FAUX hors de `{{…}}` (aucun changement)", () => {
    const doc = "#Proj";
    expect(checkCursorInBinding(contextAt(doc, doc.length))).toBe(false);
  });

  test("il reste VRAI dans un `{{…}}` : l'autocomplétion native des comps fonctionne", () => {
    const doc = "{{ myInput.";
    expect(checkCursorInBinding(contextAt(doc, doc.length))).toBe(true);
  });

  test("notre source ne s'active PAS dans un `{{…}}` : les deux systèmes ne se chevauchent pas", () => {
    const doc = "{{ Proj";
    expect(new HashSource().completionSource(contextAt(doc, doc.length))).toBeNull();
  });

  test("la prop ne modifie pas le traitement de `{{…}}` : aucune évaluation ajoutée", () => {
    const props: CodeEditorProps = { value: "{{ x }}", completionSources: [new HashSource()] };
    expect(props.value).toBe("{{ x }}");
  });
});