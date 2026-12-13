/**
 * GristBlocks — P8 : EXÉCUTION d'un événement d'écriture, de bout en bout.
 *
 * ## Rôle
 *
 * Le chaînon entre le DSL et Grist : un **nom de règle** entre, une
 * écriture confirmée sort (ou un refus expliqué).
 *
 * ```
 * DslStore.dispatch  ──(triggerHostEvent)──▶  runner.handle("saveProject")
 *                                              1. config de l'interface
 *                                              2. ligne cible (selectedRecord)
 *                                              3. prepareWrite (pur)
 *                                              4. verrou anti-double-clic
 *                                              5. confirmation
 *                                              6. applyWrite (seul I/O)
 * ```
 *
 * ## ⚠️ Ce module n'invente aucune règle
 *
 * - la **forme** de la configuration est validée par `gristWriteSchema` (à la
 *   lecture du stockage) ;
 * - la **lecture** des valeurs est celle de `compRead` ;
 * - la **préparation** et la **coercition** sont celles de `gristWrite` ;
 * - la **confirmation** est fournie par l'appelant (dialogue), jamais décidée
 *   ici.
 *
 * Il ne reste que l'ordonnancement — c'est exactement ce qu'on veut d'un
 * connecteur.
 *
 * ## Périmètre v1 assumé
 *
 * Seule la source `selectedRecord` est résolue. Une règle `row` + `query` est
 * une déclaration **valide** mais **non exécutable** : on le dit (message
 * explicite) plutôt que de deviner une « ligne courante » de Query, qui
 * n'existe pas dans le modèle.
 */
import { readCompValue } from "./compRead";
import { getSelectedRecord } from "./dataSource";
import {
  applyWrite,
  createWriteGate,
  describePrepareFailure,
  prepareWrite,
  writeKey,
  type PreparedWrite,
  type WriteDocApi,
} from "./gristWrite";
import type { GristWriteConfig } from "./gristWriteSchema";

/** Ce que la personne voit avant d'écrire (le diff est calculable par l'appelant). */
export type WriteConfirmation = {
  readonly event: string;
  readonly table: string;
  readonly operation: "update" | "create";
  readonly recordId: number | null;
  readonly fields: Readonly<Record<string, unknown>>;
};

/** Issue d'un événement, telle qu'elle sera affichée. */
export type WriteRunnerOutcome =
  | {
      readonly status: "ok";
      readonly event: string;
      readonly table: string;
      readonly recordId: number | null;
    }
  | { readonly status: "cancelled"; readonly event: string }
  | { readonly status: "refused"; readonly event: string; readonly message: string }
  | { readonly status: "failed"; readonly event: string; readonly message: string };

/** Dépendances, toutes injectées : le runner est testable sans navigateur. */
export type WriteRunnerDeps = {
  /** Configuration de l'interface COURANTE — lue à chaque clic, jamais capturée. */
  readonly getConfig: () => GristWriteConfig;
  /** Racine du DSL vivant (pour lire les composants). */
  readonly getRoot: () => unknown;
  /** API d'écriture Grist, ou `null` hors widget. */
  readonly docApi: WriteDocApi | null;
  /** Dialogue de confirmation. Absent = aucune écriture possible (fail-closed). */
  readonly confirm?: (spec: WriteConfirmation) => Promise<boolean>;
  /** Issue à afficher (barre d'état). Appelée pour TOUTES les issues. */
  readonly onOutcome?: (outcome: WriteRunnerOutcome) => void;
  /** Appelée après une écriture réussie (réexécution des Queries). */
  readonly onWritten?: (outcome: WriteRunnerOutcome) => void;
  /** Type déclaré d'une colonne, si les métadonnées sont disponibles. */
  readonly columnType?: (table: string, column: string) => string | undefined;
};

/** Traduit un échec d'application en phrase pour la barre d'état. */
function messageOfFailure(
  status: "no-access" | "invalid-column" | "record-missing" | "unexpected",
  table: string,
  detail: string
): string {
  switch (status) {
    case "no-access":
      return `Droits insuffisants pour écrire dans « ${table} » : le widget utilise vos droits Grist.`;
    case "invalid-column":
      return `Écriture refusée par Grist (colonne) : ${detail}`;
    case "record-missing":
      return "La ligne visée n'existe plus dans le document (supprimée ou filtrée).";
    case "unexpected":
      return `Écriture impossible : ${detail}`;
  }
}

export type GristWriteRunner = {
  /** Traite un événement émis par le DSL. Ne lève jamais. */
  handle(name: string): Promise<WriteRunnerOutcome>;
};

/**
 * Construit le runner. **Un seul par session** : il porte le verrou
 * anti-double-soumission, qui doit être partagé entre toutes les interfaces.
 */
export function createGristWriteRunner(deps: WriteRunnerDeps): GristWriteRunner {
  const gate = createWriteGate();

  return {
    async handle(name: string): Promise<WriteRunnerOutcome> {
      const publish = (outcome: WriteRunnerOutcome): WriteRunnerOutcome => {
        try {
          deps.onOutcome?.(outcome);
        } catch {
          // Un affichage qui échoue ne doit pas perdre l'issue elle-même.
        }
        return outcome;
      };

      // 1. La règle existe-t-elle ?
      const config = deps.getConfig();
      const event = Object.prototype.hasOwnProperty.call(config.events, name)
        ? config.events[name]
        : undefined;
      if (!event) {
        return publish({
          status: "refused",
          event: name,
          message: `Aucune règle d'écriture pour « ${name} ».`,
        });
      }

      // 2. Source de ligne supportée ?
      if (event.record && event.record.kind === "row") {
        return publish({
          status: "refused",
          event: name,
          message:
            "Source « row » non supportée en v1 : utilisez « selectedRecord » " +
            "(la ligne sélectionnée dans Grist).",
        });
      }

      // 3. Ligne cible.
      let recordId: number | null = null;
      if (event.operation === "update") {
        const selected = getSelectedRecord();
        const id = selected ? selected.id : undefined;
        if (typeof id !== "number" || !Number.isInteger(id) || id <= 0) {
          return publish({
            status: "refused",
            event: name,
            message:
              "Aucune ligne Grist sélectionnée : choisissez une ligne avant d'enregistrer.",
          });
        }
        recordId = id;
      }

      // 4. Préparation (pure).
      const prepared = prepareWrite(config, name, recordId, {
        readValue: (component, property) => readCompValue(deps.getRoot(), component, property),
        ...(deps.columnType ? { columnType: deps.columnType } : {}),
      });
      if (prepared.status !== "ok") {
        return publish({
          status: "refused",
          event: name,
          message: `Écriture impossible : ${describePrepareFailure(prepared)}.`,
        });
      }

      // 5. Verrou anti-double-clic, partagé entre toutes les interfaces.
      const key = writeKey(prepared);
      if (!gate.tryAcquire(key)) {
        return publish({
          status: "refused",
          event: name,
          message: "Cette écriture est déjà en cours.",
        });
      }

      try {
        // 6. Confirmation — absente, elle INTERDIT l'écriture (fail-closed).
        if (event.confirm) {
          if (!deps.confirm) {
            return publish({
              status: "refused",
              event: name,
              message:
                "Confirmation indisponible : écriture refusée (aucune écriture sans confirmation).",
            });
          }
          const accepted = await deps.confirm({
            event: name,
            table: event.table,
            operation: event.operation,
            recordId: prepared.recordId,
            fields: prepared.fields,
          });
          if (!accepted) {
            return publish({ status: "cancelled", event: name });
          }
        }

        // 7. Écriture (seul I/O).
        const result = await applyWrite(deps.docApi, prepared as PreparedWrite);
        if (result.status !== "ok") {
          return publish({
            status: "failed",
            event: name,
            message: messageOfFailure(result.status, event.table, result.detail),
          });
        }

        const outcome: WriteRunnerOutcome = {
          status: "ok",
          event: name,
          table: event.table,
          recordId: result.recordId,
        };
        try {
          deps.onWritten?.(outcome);
        } catch {
          // Idem : la réexécution des Queries est un confort, pas le résultat.
        }
        return publish(outcome);
      } finally {
        gate.release(key);
      }
    },
  };
}
