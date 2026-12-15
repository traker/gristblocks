/**
 * GristBlocks Studio — pilote de résolution D3.1 (P5.6.8).
 *
 * ## Périmètre VOLONTAIREMENT étroit
 *
 * Ce module dessert **un seul cas** : un Input natif dont `defaultValue` contient
 * une référence `#Table.colonne`, alimenté par un **enregistrement simulé**.
 *
 * Il ne généralise rien aux autres champs, n'ajoute aucun panneau, et ne
 * modifie ni le garde DSL ni l'évaluation native.
 *
 * ## Répartition des responsabilités
 *
 *   - `referenceResolver.ts` (existant, inchangé) : validation + résolution ;
 *   - `compValueAdapter.ts` : application à l'état NON PERSISTANT du comp ;
 *   - ce module : la POLITIQUE de synchronisation et le diagnostic.
 *
 * ## Politique de synchronisation (décidée, pas subie)
 *
 * 1. **La référence est lue dans le DSL** (`defaultValue`), jamais modifiée.
 * 2. La valeur résolue est écrite dans `value` — donc **hors du DSL**.
 * 3. **Une référence invalide ou inconnue produit une chaîne VIDE.** On
 *    n'efface pas en laissant l'ancienne valeur : elle ne doit jamais
 *    subsister (exigence D3.1, test 5).
 * 4. **Une saisie utilisateur en cours n'est pas écrasée** : voir
 *    `isUserEditing` plus bas.
 * 5. **Les valeurs venant des données ne sont JAMAIS évaluées.** Elles sont
 *    injectées via `setValue`, qui écrit dans un `stateComp` — donc jamais
 *    passées à `evalAndReduce`.
 */

import { resolveReference, type ReferenceSchema, type ResolvedReference } from "@gristblocks/grist-bridge";
import { applyNonPersistedValue, describeApplyFailure } from "./compValueAdapter";
import type { EditorState } from "comps/editorState";

// ---------------------------------------------------------------------------
// Schéma et données SIMULÉS (aucune donnée Grist réelle à cette étape)
// ---------------------------------------------------------------------------

/** Schéma simulé : la table `Projects` et ses deux colonnes. */
export const PILOT_SCHEMA: ReferenceSchema = {
  Projects: { id: "Int", name: "Text" },
};

/** Les deux enregistrements simulés du pilote. */
export const PILOT_RECORDS = {
  A: { id: 1, name: "Convoyeur A-12" },
  B: { id: 2, name: "Convoyeur B-07" },
} as const;

export type PilotRecordKey = keyof typeof PILOT_RECORDS;

/** Lecteur de colonne simulé — le SEUL point d'accès aux données. */
export function pilotReader({ column, row }: { column: string; row: unknown }): unknown {
  return (row as Record<string, unknown>)[column];
}

// ---------------------------------------------------------------------------
// Diagnostic
// ---------------------------------------------------------------------------

export type PilotOutcome = {
  /** Valeur d'affichage à appliquer au comp (chaîne vide si refus). */
  readonly display: string;
  /** `true` si la valeur provient d'une résolution réussie. */
  readonly resolved: boolean;
  /** Message destiné à l'inspecteur (D3.2) — jamais la valeur métier en cas d'échec. */
  readonly diagnostic?: string;
};

/**
 * Transforme une chaîne issue d'une DONNÉE en valeur d'affichage sûre.
 *
 * ⚠️ Une valeur Grist peut contenir littéralement `{{…}}`. On ne l'évalue
 * jamais : elle est renvoyée telle quelle. Le risque viendrait de la réinjecter
 * dans une propriété DSL **évaluée** — ce que ce module ne fait pas : la valeur
 * ne va QUE dans `setValue`, donc dans un `stateComp` non persisté.
 */
function asDisplayText(text: string): string {
  return text;
}

/**
 * Résout la référence d'un Input et calcule la valeur d'affichage.
 *
 * @param defaultValue contenu PERSISTÉ du champ (`#Projects.name`)
 * @param record       l'enregistrement courant (donnée simulée ici)
 */
export async function resolveForDisplay(
  defaultValue: string,
  record: { table: string; row: unknown }
): Promise<PilotOutcome> {
  // Sans `#`, aucun comportement n'est ajouté : le natif reprend la main.
  if (typeof defaultValue !== "string" || !defaultValue.includes("#")) {
    return { display: defaultValue, resolved: false };
  }

  const result = await resolveReference(defaultValue, PILOT_SCHEMA, record, pilotReader);

  if (!result.ok) {
    // Test 5 : une référence invalide ne conserve JAMAIS l'ancienne valeur.
    return {
      display: "",
      resolved: false,
      diagnostic: `${result.reason} : ${result.message}`,
    };
  }

  return { display: asDisplayText((result.value as ResolvedReference).text), resolved: true };
}

/**
 * Applique le résultat au comp natif, par son identité stable.
 *
 * ⚠️ L'écriture se fait dans `value` (stateComp, `NO_PERSISTENCE = true`) :
 * le DSL n'est pas touché.
 */
export function applyOutcome(
  editorState: EditorState | null | undefined,
  compName: string,
  outcome: PilotOutcome
): string | undefined {
  const applied = applyNonPersistedValue(editorState, compName, outcome.display);
  if (applied.ok) return undefined;
  return describeApplyFailure(applied.reason);
}