/**
 * GristBlocks — P6.D : historique du canvas (Ctrl+Z / Ctrl+Maj+Z).
 *
 * ## Pourquoi ce module
 *
 * Lowcoder gère l'annulation via `EditorHistory` (`util/editoryHistory.ts`),
 * alimenté par `CompContainer` dans la page ÉDITEUR. Le Studio n'a pas de
 * `CompContainer` : il conduit le `DslStore`. On réutilise donc le
 * `HistoryManager` NATIF (`util/historyManager.ts`) et des comps racine
 * antérieurs, déjà valides — pas une pile de JSON rejouée.
 *
 * ## ⚠️ Choix mesurables
 *
 * - **Une entrée par geste, pas par dispatch** : `onRoot` est appelé à chaque
 *   remplacement de la racine (drag = dizaines d'appels). L'ajout est
 *   **regroupé** (350 ms) comme `EditorHistory.debounceAdd` (300 ms). `undo()`
 *   force l'ajout en attente (`flush`) pour qu'un Ctrl+Z immédiat fonctionne.
 * - **Dédoublonnage** : un remplacement qui ne change PAS le DSL sérialisé
 *   (même `toJsonValue`) n'entre pas dans l'historique.
 * - **Aucune ré-entrée** : pendant `apply`, `onRoot` est ignoré — sinon
 *   l'annulation s'ajouterait elle-même et le rétablissement serait perdu.
 * - La restauration passe par `DslStore.replaceRoot`, qui **applique la garde**
 *   avant publication.
 */

import _ from "lodash";
import type { RootComp } from "comps/comps/rootComp";
import { HistoryManager } from "util/historyManager";
import type { DslStore } from "./dslStore";

/**
 * Empreinte de comparaison du DSL.
 *
 * ⚠️ `refTree` est un arbre de RÉFÉRENCES DÉRIVÉ, recalculé à l'évaluation.
 * Restaurer une racine antérieure le fait recalculer : sans l'exclure, la
 * restauration produisait un « changement » fantôme qui s'ajoutait à
 * l'historique et **annulait le rétablissement** (mesuré : redo perdu après
 * chaque Ctrl+Z). Ce n'est pas une édition de la personne : on l'ignore.
 */
function historyFingerprint(value: unknown): string {
  if (value && typeof value === "object") {
    const { refTree: _refTree, ...rest } = value as Record<string, unknown>;
    return JSON.stringify(rest);
  }
  return JSON.stringify(value);
}

/** Résultat d'un pas d'historique, pour le message de barre. */
export type HistoryStep = "done" | "empty";

export class StudioHistory {
  private readonly store: DslStore;
  /** 100 états, comme `EditorHistory` (`editoryHistory.ts:127`). */
  private readonly history = new HistoryManager<RootComp>(100);
  /** Vrai pendant la restauration : `onRoot` ne doit rien enregistrer. */
  private applying = false;
  /** Dernier état à ajouter (regroupement des changements d'un même geste). */
  private pending: RootComp | null = null;
  /** JSON du dernier état connu, pour dédoublonner. */
  private lastDsl: string;

  constructor(store: DslStore) {
    this.store = store;
    const root = store.getRoot();
    this.lastDsl = historyFingerprint(root.toJsonValue());
    // L'état initial est le premier point d'historique.
    this.history.add(root);
  }

  /**
   * Appelé par `DslStore.subscribe` à chaque remplacement de la racine.
   * Pendant un `apply`, l'événement est ignoré (voir en-tête).
   */
  readonly onRoot = (root: RootComp): void => {
    if (this.applying) return;
    const dsl = historyFingerprint(root.toJsonValue());
    if (dsl === this.lastDsl) return;
    this.lastDsl = dsl;
    this.pending = root;
    this.debouncedAdd();
  };

  private readonly debouncedAdd = _.debounce(() => {
    const root = this.pending;
    this.pending = null;
    if (root) this.history.add(root);
  }, 350);

  /** Ajoute immédiatement l'état en attente (avant un pas d'historique). */
  private flush(): void {
    this.debouncedAdd.flush();
  }

  undo(): HistoryStep {
    this.flush();
    const previous = this.history.last();
    if (!previous) return "empty";
    this.apply(previous);
    return "done";
  }

  redo(): HistoryStep {
    this.flush();
    const next = this.history.next();
    if (!next) return "empty";
    this.apply(next);
    return "done";
  }

  private apply(comp: RootComp): void {
    this.applying = true;
    try {
      this.store.replaceRoot(comp);
      this.lastDsl = historyFingerprint(comp.toJsonValue());
      this.pending = null;
    } finally {
      this.applying = false;
    }
  }

  /** Annule l'ajout en attente (démontage / changement de store). */
  dispose(): void {
    this.debouncedAdd.cancel();
  }
}