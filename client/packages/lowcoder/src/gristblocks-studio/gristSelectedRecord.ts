/**
 * GristBlocks — ligne sélectionnée dans Grist, côté COMPOSANT.
 *
 * ## Ce que ce module expose
 *
 * Une source virtuelle `selectedRecord` (proposée dans le sélecteur de Query) et
 * le hook `useGristSelectedRecord()` qui la lit.
 *
 * ## ⚠️ P8 — ce hook n'ouvre PLUS d'abonnement SDK
 *
 * ### Le défaut corrigé
 *
 * Chaque appel de `grist.onRecord()` **ajoute** un abonné définitivement : le
 * SDK ne rend aucun désabonnement (`gristTypes.ts:11-19`, mesuré). Le hook en
 * posait un **par instance montée**, et il est appelé inconditionnellement par
 * six composants (`gbChartComp`, `gbTableLiteComp`, `gbAttachmentsComp`,
 * `gbFileViewerComp`, `gbCalendarComp`, `gbGanttComp`) — y compris quand la
 * source n'est pas `selectedRecord`.
 *
 * Chaque changement d'interface démonte et remonte ces composants : la liste
 * d'abonnés ne faisait donc que **croître**, alors que `dataSource.ts` avait
 * précisément été écrit pour n'en poser qu'un (`dataSource.ts:331-339`).
 *
 * ### La règle maintenant appliquée
 *
 * Ce hook consomme le **registre partagé** de `dataSource` :
 *
 *     dataSource.subscribeToSelection(cb)   → retrait LOGIQUE (Set.delete)
 *     dataSource.getSelectedRecord()        → dernière sélection reçue
 *
 * Un seul `onRecord` SDK pour tout le module, et le « désabonnement » rendu par
 * le hook est réel du point de vue du registre. Les six composants n'ont pas
 * changé : leur API est identique.
 *
 * ### ⚠️ Ce qui change pour l'appelant
 *
 * Rien, sauf deux détails à connaître :
 *   - la valeur passe par la **même normalisation** que le reste de la couche
 *     (`undefined` → `null`, `dataSource.ts:372`) : il n'y a plus deux formes
 *     pour le même enregistrement ;
 *   - `fetchSelectedRecord()` n'est plus appelé. Il ne servait qu'à amorcer le
 *     premier rendu, alors que Grist pousse toujours une sélection à
 *     l'initialisation du widget (constat documenté, `dataSource.ts:361-364`).
 *     Un composant monté avant la première notification affiche donc `null`
 *     pendant ce court instant, puis la valeur — jamais une valeur périmée.
 */
import { useEffect, useState } from "react";
import { getSelectedRecord, subscribeToSelection, type GristBlocksRow } from "@gristblocks/grist-bridge";

/** Identifiant de la source virtuelle dans `dataQuery`. */
export const SELECTED_RECORD = "selectedRecord";

/**
 * Ligne Grist sélectionnée, ou `null` tant qu'aucune n'est arrivée.
 *
 * Le composant se **réabonne au registre partagé** à chaque montage : c'est un
 * abonnement logique, sans coût côté SDK.
 */
export function useGristSelectedRecord(): Record<string, unknown> | null {
  /*
    ⚠️ Initialisation PARESSEUSE depuis l'état courant : un composant monté
    APRÈS la notification (changement d'interface, ajout de composant) voit
    immédiatement la sélection déjà connue, au lieu d'attendre la suivante.
  */
  const [record, setRecord] = useState<GristBlocksRow | null>(() => getSelectedRecord());

  useEffect(() => {
    // Re-synchronise au montage : la valeur a pu changer entre le rendu
    // initial et l'effet (notification asynchrone).
    setRecord(getSelectedRecord());
    return subscribeToSelection((next) => setRecord(next));
  }, []);

  return record;
}

/** Lignes pour une source `selectedRecord` (vide tant qu'aucune ligne n'est choisie). */
export function selectedRecordRows(record: Record<string, unknown> | null): unknown[] {
  return record ? [record] : [];
}
