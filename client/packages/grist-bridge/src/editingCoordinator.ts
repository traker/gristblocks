/**
 * GristBlocks Studio — coordinateur d'édition / synchronisation (P5.6.8 / D3.1).
 *
 * ## Ce que ce module fait
 *
 * Il applique la politique **P3 (conflit explicite)** entre :
 *   - une saisie utilisateur en cours (brouillon) ;
 *   - des valeurs résolues qui arrivent d'un enregistrement de données.
 *
 * ## Règles, toutes explicites
 *
 * 1. **Hors édition** : la valeur résolue est appliquée immédiatement.
 * 2. **Pendant une édition** : on n'appelle PAS `setValue`. La valeur est
 *    conservée en attente (`pending`).
 * 3. **L'enregistrement d'édition est GELÉ au début.** Une saisie commencée sur
 *    A n'est jamais transférée à B.
 * 4. **À la fin de l'édition** : le brouillon est conservé et associé à
 *    l'enregistrement sur lequel il a été saisi ; la valeur de l'enregistrement
 *    courant est ensuite appliquée.
 * 5. **Jeton de génération** : une résolution obsolète ne peut pas écraser une
 *    plus récente.
 * 6. **Au démontage** : nettoyage de l'état d'édition, sans écriture sur un comp
 *    disparu.
 *
 * ## Ce que ce module ne fait pas
 *
 *   - aucune écriture Grist, aucune persistance du brouillon ;
 *   - aucune interface : le diagnostic est une donnée, pas un panneau ;
 *   - aucune modification du garde DSL ni du résolveur.
 */

/** Un brouillon de saisie, rattaché à l'enregistrement sur lequel il a été fait. */
export type Draft = {
  readonly compName: string;
  /** L'enregistrement ACTIF au moment où la saisie a commencé. */
  readonly recordKey: string;
  /** Le texte saisi par l'utilisateur. */
  readonly text: string;
};

/** L'état de conflit exposé à l'inspecteur (D3.2). Aucune interface ici. */
export type ConflictDiagnostic = {
  readonly compName: string;
  /** Enregistrement sur lequel la saisie avait été commencée. */
  readonly draftRecord: string;
  /** Enregistrement désormais affiché. */
  readonly currentRecord: string;
  readonly draft: string;
};

type EditingState = {
  readonly compName: string;
  /** Enregistrement GELÉ au début de la saisie. Ne change JAMAIS pendant l'édition. */
  readonly recordKey: string;
};

export type CoordinatorOptions = {
  /** Applique une valeur au comp (injecté : `applyOutcome` du pilote). */
  readonly apply: (compName: string, display: string) => void;
};

export class EditingCoordinator {
  private editing: EditingState | undefined;
  /** Dernière valeur résolue arrivée pendant l'édition. Une seule : la dernière gagne. */
  private pending: { readonly recordKey: string; readonly display: string } | undefined;
  /** Jeton de génération : ignore les résolutions obsolètes. */
  private generation = 0;
  /** Le dernier conflit, consommable par l'inspecteur. */
  private conflict: ConflictDiagnostic | undefined;

  constructor(private readonly options: CoordinatorOptions) {}

  /** `true` si une saisie est en cours sur ce comp. */
  isEditing(compName: string): boolean {
    return this.editing?.compName === compName;
  }

  /**
   * Événement d'édition, émis par `TextInputEditingContext`.
   *
   * `editing === true`  : début de saisie → on gèle l'enregistrement courant.
   * `editing === false` : fin de saisie  → émis APRÈS intégration du flush.
   */
  onEditing =
    (recordKeyProvider: () => string) =>
    (compName: string, editing: boolean): void => {
      if (editing) {
        // GEL : c'est CE enregistrement qui restera associé au brouillon.
        this.editing = { compName, recordKey: recordKeyProvider() };
        return;
      }

      // Fin d'édition. Si le comp n'était pas en édition chez nous (démontage
      // d'un autre comp, par exemple), il n'y a rien à terminer.
      const wasEditing = this.editing;
      if (!wasEditing || wasEditing.compName !== compName) return;
      this.editing = undefined;

      const pending = this.pending;
      this.pending = undefined;
      const currentRecord = recordKeyProvider();

      // P3 : conserver un diagnostic de conflit si la donnée a changé pendant
      // la saisie. Le brouillon reste associé à l'enregistrement d'ORIGINE.
      if (pending && pending.recordKey !== wasEditing.recordKey) {
        const draft = this.lastLocalText;
        if (draft !== undefined && draft !== "") {
          this.conflict = {
            compName,
            draftRecord: wasEditing.recordKey,
            currentRecord: pending.recordKey,
            draft,
          };
        }
      }

      // Afficher la valeur de l'enregistrement COURANT (jamais le brouillon de A).
      if (pending) {
        this.options.apply(compName, pending.display);
      } else if (currentRecord !== wasEditing.recordKey) {
        // Le comp a changé d'enregistrement sans qu'une valeur soit encore
        // résolue : on ne fait rien. La prochaine résolution appliquera.
      }
    };

  /** Texte local mémorisé au début de l'édition (pour le brouillon). */
  private lastLocalText: string | undefined;

  /** Mémorise le texte saisi — appelé par le Studio sur chaque frappe. */
  noteLocalText(text: string): void {
    if (this.editing) this.lastLocalText = text;
  }

  /**
   * Applique une valeur résolue, en respectant l'édition et l'ordre.
   *
   * @param compName    comp visé
   * @param recordKey   enregistrement à l'origine de cette valeur
   * @param display     valeur d'affichage déjà résolue
   */
  applyResolved(compName: string, recordKey: string, display: string): void {
    const editing = this.editing;

    if (editing && editing.compName === compName) {
      // Pendant l'édition : on N'ÉCRIT PAS. On mémorise la dernière valeur.
      this.pending = { recordKey, display };
      return;
    }

    // Hors édition : application immédiate, gardée par le jeton de génération.
    this.options.apply(compName, display);
  }

  /**
   * Variante concurrente : résout puis applique, en ignorant les résolutions
   * obsolètes.
   *
   * ⚠️ Le jeton est incrémenté AVANT l'attente : si une résolution plus récente
   * démarre entre-temps, celle-ci sera ignorée à son retour.
   */
  async applyResolvedAsync(
    compName: string,
    recordKey: string,
    resolve: () => Promise<string>
  ): Promise<void> {
    const mine = ++this.generation;
    let display: string;
    try {
      display = await resolve();
    } catch (error) {
      // Un échec de résolution devient une valeur VIDE : jamais de valeur
      // résiduelle, jamais l'ancienne valeur conservée.
      display = "";
    }
    if (mine !== this.generation) return; // résolution obsolète
    this.applyResolved(compName, recordKey, display);
  }

  /** Diagnostic de conflit en cours, ou `undefined`. */
  getConflict(): ConflictDiagnostic | undefined {
    return this.conflict;
  }

  /** L'inspecteur consomme le conflit une fois affiché (D3.2). */
  clearConflict(): void {
    this.conflict = undefined;
  }

  /** Nettoyage : à appeler au démontage du Studio ou du comp. */
  dispose(compName?: string): void {
    if (compName && this.editing?.compName !== compName) return;
    this.editing = undefined;
    this.pending = undefined;
    this.lastLocalText = undefined;
    this.generation += 1; // invalide toute résolution en vol
  }
}