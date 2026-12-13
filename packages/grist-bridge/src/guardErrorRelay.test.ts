/**
 * GristBlocks Studio — P6.A.5 : relais des refus du garde.
 *
 * Le défaut mesuré : un dépôt refusé lève `DslGuardError` dans le gestionnaire
 * natif, l'erreur part en console, la barre d'état reste vide.
 *
 * Ces tests portent sur la TRADUCTION (fonctions pures). L'affichage réel est
 * vérifié dans le navigateur (rapport P6.A.5).
 */
import {
  GUARD_ERROR_PREFIX,
  guardErrorToBarMessage,
  isGuardError,
} from "./guardErrorRelay";

/** Erreur qui imite `DslGuardError` sans dépendre du module du garde. */
const dslError = (message: string): Error => {
  const e = new Error(`${GUARD_ERROR_PREFIX} ${message}`);
  e.name = "DslGuardError";
  return e;
};

describe("isGuardError", () => {
  test("reconnaît une Error de nom DslGuardError", () => {
    expect(isGuardError(dslError("$.a : refus"))).toBe(true);
  });

  test("reconnaît une Error portant le préfixe, même sans le bon nom", () => {
    expect(isGuardError(new Error(`${GUARD_ERROR_PREFIX} $.a : refus`))).toBe(true);
  });

  test("reconnaît une chaîne portant le préfixe", () => {
    expect(isGuardError(`${GUARD_ERROR_PREFIX} $.a : refus`)).toBe(true);
  });

  test("ignore une erreur quelconque", () => {
    expect(isGuardError(new Error("TypeError: x is undefined"))).toBe(false);
    expect(isGuardError("boom")).toBe(false);
    expect(isGuardError(null)).toBe(false);
    expect(isGuardError(undefined)).toBe(false);
    expect(isGuardError(42)).toBe(false);
  });
});

describe("guardErrorToBarMessage", () => {
  test("rend un message de barre à partir d'une DslGuardError", () => {
    const message = guardErrorToBarMessage(dslError('$.ui.items.x : clé inconnue « foo »'));
    expect(message).not.toBeNull();
    expect(message).toContain("Action refusée par le garde");
    // Le préfixe technique est retiré, le détail (dont le chemin) est conservé.
    expect(message).not.toContain(GUARD_ERROR_PREFIX);
    expect(message).toContain("$.ui.items.x");
  });

  test("fonctionne aussi avec la forme chaîne", () => {
    const message = guardErrorToBarMessage(`${GUARD_ERROR_PREFIX} $.queries : refus`);
    expect(message).toBe("Action refusée par le garde — $.queries : refus");
  });

  test("rend null pour une erreur hors garde (rien à afficher)", () => {
    expect(guardErrorToBarMessage(new Error("TypeError"))).toBeNull();
    expect(guardErrorToBarMessage("boom")).toBeNull();
    expect(guardErrorToBarMessage(null)).toBeNull();
  });
});