/**
 * GristBlocks — P8 : noms de règles exposés à l'INSPECTEUR des composants.
 *
 * ## Le problème résolu
 *
 * Le nom d'une règle était saisi **deux fois** : une fois dans l'action
 * `triggerHostEvent` d'un composant, une fois dans le panneau « Écriture ». Deux
 * saisies libres pour la même valeur, c'est une faute de frappe garantie — et un
 * bouton qui ne fait rien, sans message.
 *
 * Ce module est le **pont** : le Studio publie les noms déclarés, la liste
 * déroulante du composant les lit. Même patron que la navigation entre
 * interfaces (`interfaceBridge` + `interfaceSelectControl`).
 *
 * ## ⚠️ Une VALEUR + un ABONNEMENT, pas une fonction de lecture
 *
 * Première version : le pont stockait une fonction relue à chaque rendu. Un
 * inspecteur **déjà ouvert** ne se rafraîchissait donc jamais quand une règle
 * était créée dans le panneau — il fallait le fermer et le rouvrir.
 *
 * On stocke maintenant la **valeur** et on notifie les abonnés :
 *
 *     setRuleNames([...])  →  abonnés (les listes déroulantes) re-rendus
 *
 * L'identité du tableau est stable entre deux publications, ce qui rend la
 * lecture compatible avec `useSyncExternalStore` (qui compare par référence).
 *
 * ## ⚠️ Ce que ce pont ne fait PAS
 *
 * - il ne persiste rien ;
 * - il n'impose pas la valeur : un nom absent de la liste reste affichable et
 *   conservé (sinon ouvrir l'inspecteur réinitialiserait une configuration
 *   ancienne en silence) ;
 * - il ne lève jamais.
 *
 * Module PUR : aucune dépendance, aucun React.
 */

/** Liste vide partagée — identité stable, indispensable à `useSyncExternalStore`. */
const EMPTY: readonly string[] = Object.freeze([]);

let names: readonly string[] = EMPTY;
const listeners = new Set<() => void>();

/** Publie les noms déclarés (tableau stable) et réveille les abonnés. */
export function setRuleNames(next: readonly string[]): void {
  names = Array.isArray(next) ? next : EMPTY;
  for (const listener of Array.from(listeners)) {
    try {
      listener();
    } catch {
      // Un abonné défaillant ne doit pas empêcher les autres de se rafraîchir.
    }
  }
}

/** Noms déclarés, tels que les voit l'inspecteur. Identité STABLE entre publications. */
export function getRuleNames(): readonly string[] {
  return names;
}

/** Abonnement aux changements de liste. Rend la fonction de désabonnement. */
export function subscribeRuleNames(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

/** Remet le pont à zéro — RÉSERVÉ AUX TESTS. */
export function __resetRuleNamesForTests(): void {
  names = EMPTY;
  listeners.clear();
}
