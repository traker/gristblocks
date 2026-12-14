/**
 * GristBlocks — P5.7.5.C : logique de session du bandeau (pur, hors React).
 *
 * ## Rôle
 *
 * Rassembler TOUTE la décision du bandeau dans un module **testable sans
 * composant** : capacités du garde, choix de l'interface de démarrage,
 * détection de modifications non enregistrées (DSL **et** nom, décision D1),
 * et passage du DSL stocké à la garde avant construction du `DslStore`.
 *
 * ## Ce que ce module ne fait PAS
 *
 * - il ne construit PAS le `DslStore` (la construction reste dans la page :
 *   elle a besoin de `loadComps()` et de `prime()`) — il **valide** le DSL et
 *   rend la valeur prête, la garde étant appliquée ici ET à la construction
 *   (`dslStore.ts:188`) ;
 * - il n'écrit jamais : la sauvegarde passe par `interfacesWrite` (P5.7.5.B).
 *
 * ## Clés d'URL (partagées avec `studioPage.tsx`, dupliquées ici à dessein)
 *
 * Importer `studioPage` créerait un cycle (studioPage → interfaceBar →
 * interfaceSession) ; les clés sont donc relues ici, avec la MÊME
 * sémantique que le Studio pose aujourd'hui (décision P5.7.5.C) :
 *   - (défaut, sans paramètre)        → contrat WIDGET : stockage, Queries ;
 *   - `?demo=1`                       → standalone de DÉMONSTRATION :
 *                                       pilotes historiques, aucune écriture ;
 *   - `gbExperimentalExpressions=1`   → expressions expérimentales ;
 *   - `gbPilotQuery=1`                → démonstration de Query (standalone).
 *
 * `gbWidget=1` reste accepté sans effet : le mode widget est le défaut.
 */

import { DslGuardOptions, assertDslAllowed } from "./dslGuard";
import type { PersistedInterface } from "./interfacesStore";

/** Clés d'URL partagées avec `studioPage.tsx` (cf. en-tête). */
const URL_KEYS = {
  demo: "demo",
  experimentalExpressions: "gbExperimentalExpressions",
  pilotQuery: "gbPilotQuery",
} as const;

function urlFlag(search: string, key: string): boolean {
  return new URLSearchParams(search).get(key) === "1";
}

/**
 * Capacités du garde pour CETTE page, selon la même règle que le Studio
 * (décision P5.7.5.C) : le contrat WIDGET est le défaut — les Queries y sont
 * admises — et `?demo=1` bascule en standalone de démonstration, où les
 * Queries ne sont admises que si le mode expérimental (ou le pilote de
 * Query) est explicitement activé. Les expressions, elles, restent
 * uniquement en mode expérimental explicite.
 */
export function deriveGuardCapabilities(search?: string): DslGuardOptions {
  const explicit = search !== undefined;
  const query: string = explicit
    ? search ?? ""
    : typeof window !== "undefined"
      ? window.location.search
      : "";
  /*
    ⚠️ P7.16 — le mode expressions peut aussi venir d'une PRÉFÉRENCE LOCALE
    (`localStorage.gbExperimentalExpressions = "1"`), posée par le bandeau du
    Studio. Un `search` explicite (tests) reste pur : la préférence est
    ignorée.
  */
  const stored = (() => {
    if (explicit) return false;
    try {
      return (
        typeof localStorage !== "undefined" &&
        localStorage.getItem("gbExperimentalExpressions") === "1"
      );
    } catch {
      return false;
    }
  })();
  const experimental = urlFlag(query, URL_KEYS.experimentalExpressions) || stored;
  const demo = urlFlag(query, URL_KEYS.demo);
  return {
    allowExpressionsIn: experimental,
    /*
      ⚠️ `allowQueriesIn` est TOUJOURS vrai ici — et ce n'est pas un
      affaiblissement.

      La capacité ne borne que la PRÉSENCE des Queries ; leurs types restent
      bornés par `querySchema` (aucun JavaScript, aucun SQL) et les expressions
      par `allowExpressionsIn`.

      La condition précédente (`!demo || …`) rendait le mode autonome
      INUTILISABLE : `?demo=1` refusait le DSL de départ du Studio, qui déclare
      une Query `grist` (`currentTable`, P5.8.2) pour proposer `selectedRecord`
      à l'autocomplétion. Mesuré : `$.queries : « queries » n'est pas autorisé`,
      page blanche.

      Conséquence assumée : `demo` n'influe plus que sur le contrat widget
      (`isWidgetContext`), pas sur la capacité des Queries.
    */
    allowQueriesIn: true,
  };
}

/**
 * Vrai si la page est en contrat WIDGET — le DÉFAUT (décision P5.7.5.C).
 * `?demo=1` bascule en standalone de démonstration (pilotes, aucune
 * écriture). `gbWidget=1` reste accepté sans effet.
 */
export function isWidgetContext(
  search: string = typeof window !== "undefined" ? window.location.search : ""
): boolean {
  return !urlFlag(search, URL_KEYS.demo);
}

/**
 * L'interface de démarrage : celle marquée par défaut, sinon la première,
 * sinon aucune (état vide explicite — jamais de création automatique).
 */
export function pickStartupInterface(
  interfaces: readonly PersistedInterface[]
): PersistedInterface | null {
  const byDefault = interfaces.find((i) => i.estParDefaut);
  return byDefault ?? interfaces[0] ?? null;
}

/** État de référence d'une interface : ce qui a été chargé ou sauvegardé. */
export interface SavedState {
  /** Nom tel qu'enregistré (baseline du suivi de modifications, décision D1). */
  readonly nom: string;
  /** DSL tel qu'enregistré (JSON compact), ou null tant que rien n'existe côté stockage. */
  readonly dslJson: string | null;
  /**
   * ⚠️ P6.B — `DateModif` lu au chargement (ou relu après la dernière
   * sauvegarde). Sert à DÉTECTER un conflit : si la ligne stockée porte une
   * autre date au moment d'enregistrer, l'écriture est refusée et la personne
   * choisit (écraser / recharger / annuler).
   *
   * `null` : date inconnue (relecture impossible) → pas de vérification.
   */
  readonly dateModif: string | number | null;
}

/** État courant de l'écran : nom en attente (D1) + DSL vivant sérialisé. */
export interface CurrentState {
  readonly nom: string;
  readonly dslJson: string | null;
}

/**
 * Modifications non enregistrées — couvre le DSL **et** le nom (décision D1).
 *
 * - aucun état de référence (`saved` null : interface créée à l'écran, pas
 *   encore enregistrée) → sale dès qu'il y a un contenu quelconque ;
 * - comparaison stricte des deux champs, l'un après l'autre.
 */
export function isInterfaceDirty(current: CurrentState, saved: SavedState | null): boolean {
  if (!saved) return current.nom !== "" || current.dslJson !== null;
  return current.nom !== saved.nom || current.dslJson !== saved.dslJson;
}

/**
 * Passe le DSL stocké par la garde, AVANT toute construction de `DslStore`.
 *
 * Rend la valeur prête pour `new DslStore(value, capabilities)` (qui
 * revalidera : la garde reste la frontière, posée deux fois par deux
 * couches distinctes), ou le refus explicite — jamais de repli.
 */
export function parseDslForStore(
  dslJson: string,
  capabilities: DslGuardOptions
): { readonly ok: true; readonly value: unknown } | { readonly ok: false; readonly message: string; readonly path: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(dslJson);
  } catch (error) {
    return {
      ok: false,
      path: "Dsl",
      message: error instanceof Error ? error.message : String(error),
    };
  }
  try {
    assertDslAllowed(parsed, capabilities);
  } catch (error) {
    return {
      ok: false,
      path: "$",
      message: error instanceof Error ? error.message : String(error),
    };
  }
  return { ok: true, value: parsed };
}

/** L'action en attente derrière le dialogue « modifications non enregistrées ». */
export type PendingNavigation =
  | { readonly kind: "switch"; readonly interfaceId: number }
  | { readonly kind: "runtime" };

/**
 * Décision D3 : après un échec de sauvegarde, la navigation est ANNULÉE et
 * les modifications préservées — le dialogue se referme, la navigation ne
 * part pas. (La règle est triviale ; elle est nommée pour être testée et
 * pour que le bandeau n'en réinvente pas une autre.)
 */
export function afterSaveFailure(pending: PendingNavigation | null): "stay" {
  void pending;
  return "stay";
}
