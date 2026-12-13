/**
 * GristBlocks — P5.6.8 / D3.1 : neutralité de l'extension d'édition.
 *
 * Vérifie qu'en l'ABSENCE de `TextInputEditingContext`, les Input natifs
 * conservent exactement leur comportement d'origine.
 *
 * Le test porte sur le code source de l'extension, car la neutralité y est
 * STRUCTURELLE : tous les appels au canal sont optionnels (`?.`), et le
 * `handleBlur` sort immédiatement quand le contexte est absent.
 */
import * as fs from "fs";
import * as path from "path";

const readSource = (rel: string) =>
  fs.readFileSync(path.join(__dirname, rel), "utf8");

describe("neutralité Lowcoder hors contexte GristBlocks", () => {
  const src = readSource("../comps/comps/textInputComp/textInputConstants.tsx");

  test("le contexte d'édition est OPTIONNEL et vaut undefined par défaut", () => {
    // `createContext<... | undefined>(undefined)` : sans fournisseur, undefined.
    expect(src).toMatch(
      /export const TextInputEditingContext = React\.createContext<[\s\S]*?\| undefined>\(\s*undefined\s*\)/
    );
  });

  test("TOUS les appels au canal sont optionnels (aucun appel inconditionnel)", () => {
    // On isole les INVOCATIONS réelles : `ref.current?.(...)`.
    // L'assignation (`ref.current = ...`) et la garde (`!ref.current`) ne sont
    // pas des appels et ne doivent pas être comptées.
    const appels = src.match(/onEditingChangeRef\.current\s*\??\.\s*\(/g) ?? [];
    expect(appels.length).toBe(3); // handleChange, handleBlur, cleanup

    // Aucune invocation ne doit être inconditionnelle : toutes portent `?.`.
    const inconditionnels = appels.filter((a) => !a.includes("?."));
    expect(inconditionnels).toEqual([]);
  });

  test("handleBlur sort AVANT tout traitement quand le contexte est absent", () => {
    // `if (!wasEditing || !onEditingChangeRef.current) return;` — la garde
    // protège la suite : sans abonné, rien n'est exécuté.
    expect(src).toMatch(
      /if \(!wasEditing \|\| !onEditingChangeRef\.current\) return;/
    );
  });

  test("le chemin natif de handleBlur est INCHANGÉ et dans le même ordre", () => {
    const iFlush = src.indexOf("debouncedOnChangeRef.current.flush?.()");
    const iTouch = src.indexOf("touchRef.current = false;");
    const iBlur = src.indexOf('propsRef.current.onEvent("blur")');
    const iGarde = src.indexOf(
      "if (!wasEditing || !onEditingChangeRef.current) return;"
    );
    // Les trois opérations natives existent et précèdent la garde GristBlocks.
    expect(iFlush).toBeGreaterThan(-1);
    expect(iTouch).toBeGreaterThan(iFlush);
    expect(iBlur).toBeGreaterThan(iTouch);
    expect(iGarde).toBeGreaterThan(iBlur);
  });

  test("handleChange notifie APRÈS avoir posé touchRef (comportement natif préservé)", () => {
    const iTouch = src.indexOf("touchRef.current = true;");
    const iNotify = src.indexOf(
      "onEditingChangeRef.current?.(compNameRef.current, true)"
    );
    const iDebounce = src.indexOf(
      "debouncedOnChangeRef.current?.(value, propsRef.current.value);"
    );
    expect(iTouch).toBeGreaterThan(-1);
    expect(iNotify).toBeGreaterThan(iTouch);
    expect(iDebounce).toBeGreaterThan(iNotify);
  });

  test("aucun composant GristBlocks n'est importé par le moteur", () => {
    // L'extension ne dépend d'AUCUN module du Studio : elle est autonome.
    expect(src).not.toMatch(/from "\.\.\/\.\.\/\.\.\/gristblocks-studio/);
    expect(src).not.toMatch(/from "gristblocks-studio/);
  });

  test("le suivi de promesse ne modifie pas le résultat du debounce", () => {
    // `onChange` est appelé EXACTEMENT comme avant ; seul son retour est lu.
    expect(src).toMatch(
      /const ret = propsRef\.current\.value\.onChange\(value\) as unknown;/
    );
    // Et le résultat n'est utilisé que pour la promesse, jamais pour la valeur.
    expect(src).toMatch(
      /lastChangeRef\.current = ret instanceof Promise \? ret : undefined;/
    );
  });
});
