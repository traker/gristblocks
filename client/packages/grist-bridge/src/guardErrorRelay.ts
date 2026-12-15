/**
 * GristBlocks — P6.A.5 : relais des refus du garde vers la barre d'état.
 *
 * ## Le problème
 *
 * Un dépôt refusé (`DslGuardError`) est levé **dans un gestionnaire d'événement
 * natif** (`containerView.onDrop` → `dispatch` → `DslStore.applyAction`). Il
 * remonte jusqu'à `window` et devient un `pageerror` **visible en console
 * seulement** : la barre d'état du Studio ne dit rien, l'utilisateur voit un
 * drag qui « ne fait rien ».
 *
 * Mesuré en B3/B4 : `DslGuardError: type de composant non autorisé : "text"` en
 * console, barre vide.
 *
 * ## Ce module
 *
 * Il ne CATCH pas l'erreur (le garde doit continuer à lever, le dispatch natif
 * à rejeter ses promesses). Il **traduit** l'erreur observée sur `window` en un
 * message de barre lisible. Fonctions pures → testables sans DOM.
 */

/** Préfixe de toutes les erreurs du garde (`DslGuardError`). */
export const GUARD_ERROR_PREFIX = "[DSL refusé]";

/**
 * Vrai si la valeur observée vient du garde DSL.
 *
 * ⚠️ On reconnaît **deux formes**, parce que les deux existent à l'exécution :
 *   - une instance `Error` de nom `DslGuardError` (cas normal) ;
 *   - une chaîne portant le préfixe (erreur déjà stringifiée par un
 *     intermédiaire, ou relancée par du code natif).
 */
export function isGuardError(value: unknown): boolean {
  if (typeof value === "string") return value.includes(GUARD_ERROR_PREFIX);
  if (value instanceof Error) {
    return value.name === "DslGuardError" || value.message.includes(GUARD_ERROR_PREFIX);
  }
  return false;
}

/**
 * Traduit une erreur du garde en message de barre d'état.
 *
 * Rend `null` si ce n'est pas une erreur du garde — l'appelant ne doit rien
 * afficher dans ce cas (une erreur applicative n'est pas un refus DSL).
 */
export function guardErrorToBarMessage(value: unknown): string | null {
  if (!isGuardError(value)) return null;
  const raw = typeof value === "string" ? value : (value as Error).message;
  const detail = raw.startsWith(GUARD_ERROR_PREFIX)
    ? raw.slice(GUARD_ERROR_PREFIX.length).trim()
    : raw.trim();
  return `Action refusée par le garde — ${detail}`;
}