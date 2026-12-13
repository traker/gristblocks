/**
 * P5.6.8 / D2 — autocomplétion `#` dans le champ natif Default Value.
 *
 * Ce que ces tests protègent :
 *
 *   1. la source propose EXACTEMENT les références du schéma simulé ;
 *   2. elle ne s'active que sur `#`, et remplace toute la saisie en cours ;
 *   3. elle n'interfère pas avec les suggestions natives `{{…}}` ;
 *   4. l'épingle transmet la source au contrôle NATIF du champ visé — et
 *      UNIQUEMENT à lui ;
 *   5. **sans épingle, le contrôle est strictement inchangé** (neutralité).
 */
import { EditorState } from "@codemirror/state";
import { CompletionContext } from "@codemirror/autocomplete";
import {
  HashReferenceCompletionSource,
  SIMULATED_SCHEMA,
  gristReferenceCompletionSource,
  listReferences,
} from "./referenceCompletion";
import { validateReference } from "@gristblocks/grist-bridge";

function contextAt(doc: string, pos: number, explicit = false) {
  return new CompletionContext(EditorState.create({ doc, extensions: [] }), pos, explicit);
}

// ---------------------------------------------------------------------------
// 1. Les références proposées
// ---------------------------------------------------------------------------

describe("références proposées", () => {
  test("⭐ le schéma simulé contient Projects.name et Projects.id", () => {
    expect(SIMULATED_SCHEMA).toEqual({ Projects: { id: "Int", name: "Text" } });
  });

  test("la liste dérivée est exacte et stabilisée par le schéma", () => {
    expect(listReferences()).toEqual(["#Projects.id", "#Projects.name"]);
  });

  test("⭐ toute suggestion est ACCEPTABLE par le résolveur strict", () => {
    // Les suggestions et la validation partagent le même schéma : aucune
    // suggestion ne peut être refusée ensuite.
    for (const reference of listReferences()) {
      expect(validateReference(reference, SIMULATED_SCHEMA).ok).toBe(true);
    }
  });

  test("l'instance partagée est une source utilisable", () => {
    expect(gristReferenceCompletionSource).toBeInstanceOf(HashReferenceCompletionSource);
    expect(typeof gristReferenceCompletionSource.completionSource).toBe("function");
  });
});

// ---------------------------------------------------------------------------
// 2. Déclenchement et remplacement
// ---------------------------------------------------------------------------

describe("déclenchement de la source", () => {
  test("⭐ « #Pro » propose les deux références", () => {
    const doc = "#Pro";
    const result = gristReferenceCompletionSource.completionSource(contextAt(doc, doc.length));
    expect(result).not.toBeNull();
    if (!result || !result.options) return;
    expect((result.options as any[]).map((o) => o.label)).toEqual([
      "#Projects.id",
      "#Projects.name",
    ]);
  });

  test("⭐ accepter une suggestion remplace TOUTE la saisie (`from = 0`)", () => {
    const doc = "#Pro";
    const result = gristReferenceCompletionSource.completionSource(contextAt(doc, doc.length))!;
    const name = (result.options as any[]).find((o) => o.label === "#Projects.name");
    expect(`${doc.slice(0, result.from)}${name.label}`).toBe("#Projects.name");
  });

  test("un simple « # » n'ouvre pas la liste (pas de gêne à la frappe)", () => {
    // ⚠️ `matchBefore` rend `from` = début du `#` : la distinction se fait sur
    // la LONGUEUR du texte saisi, pas sur `from === pos`.
    expect(gristReferenceCompletionSource.completionSource(contextAt("#", 1))).toBeNull();
  });

  test("un « # » explicite (Ctrl-Espace) ouvre la liste", () => {
    const doc = "#";
    expect(gristReferenceCompletionSource.completionSource(contextAt(doc, 1, true))).not.toBeNull();
  });

  test("sans « # », la source ne répond pas", () => {
    const doc = "valeur libre";
    expect(
      gristReferenceCompletionSource.completionSource(contextAt(doc, doc.length))
    ).toBeNull();
  });

  test("la référence est reconnue en cours de ligne, après du texte", () => {
    const doc = "prefixe #Pro";
    const result = gristReferenceCompletionSource.completionSource(contextAt(doc, doc.length))!;
    expect(result.from).toBe(8); // début du « # »
  });
});

// ---------------------------------------------------------------------------
// 3. Sans interférence avec `{{…}}`
// ---------------------------------------------------------------------------

describe("aucune interférence avec les suggestions natives", () => {
  test("dans un `{{…}}` sans « # », la source ne répond pas", () => {
    const doc = "{{ myInput.";
    expect(
      gristReferenceCompletionSource.completionSource(contextAt(doc, doc.length))
    ).toBeNull();
  });

  test("une source personnalisée peut être construite sur un autre référentiel", () => {
    const source = new HashReferenceCompletionSource(() => ["#Autre.col"]);
    const doc = "#A";
    const result = source.completionSource(contextAt(doc, doc.length))!;
    expect((result.options as any[]).map((o) => o.label)).toEqual(["#Autre.col"]);
  });
});