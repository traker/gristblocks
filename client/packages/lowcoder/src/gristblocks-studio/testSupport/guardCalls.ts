/**
 * GristBlocks — étape 2 de la scission : compter les appels au garde du DSL.
 *
 * ## Pourquoi ce module existe
 *
 * Deux suites mesurent le **nombre d'appels** à `assertDslAllowed` (une action
 * refusée doit être gardée une fois, un dispatch imbriqué au moins deux fois).
 * Elles instruments le module exporté, d'abord par réaffectation, puis par
 * `jest.spyOn`.
 *
 * Depuis que les modules vivent dans `@gristblocks/grist-bridge`, les exports
 * d'un module ES sont des **accesseurs en lecture seule** :
 *
 *     TypeError: Cannot set property assertDslAllowed of [object Object]
 *                which has only a getter
 *     TypeError: Cannot redefine property: assertDslAllowed
 *
 * On passe donc par le mock que `jest.mock` a posé dans le fichier de test :
 * il **délègue à l'implémentation réelle**, seul le comptage est ajouté.
 *
 * ## ⚠️ Le piège `resetMocks`
 *
 * La configuration partagée active `resetMocks: true` : entre deux tests, le
 * mock est remis à zéro, ce qui **efface l'implémentation déléguée**. Le garde
 * ne refuse alors plus rien, et les tests qui attendent un refus passent au
 * vert pour la mauvaise raison (ou échouent en cascade). D'où `rearm()`, à
 * appeler dans un `beforeEach`, qui s'exécute APRÈS la remise à zéro.
 */

/** Nom du module tel que `jest.mock` l'a enregistré dans le fichier appelant. */
const PAQUET = "@gristblocks/grist-bridge";

/** Le mock du garde, posé par `jest.mock(PAQUET, …)` dans le fichier de test. */
function garde(): jest.Mock {
  return (jest.requireMock(PAQUET) as { assertDslAllowed: jest.Mock }).assertDslAllowed;
}

/**
 * Réarme la délégation vers l'implémentation réelle.
 *
 * @param reel `assertDslAllowed` obtenu via `jest.requireActual(PAQUET)`.
 */
export function rearmGuard(reel: (...args: never[]) => unknown): void {
  garde().mockImplementation(reel as never);
}

/** Remet le compteur à zéro. */
export function resetGuardCalls(): void {
  garde().mockClear();
}

/** Nombre d'appels depuis la dernière remise à zéro. */
export function guardCalls(): number {
  return garde().mock.calls.length;
}

/** Compte les appels au garde pendant `fn`. */
export async function countGuardCalls(fn: () => void | Promise<void>): Promise<number> {
  resetGuardCalls();
  await fn();
  return guardCalls();
}
