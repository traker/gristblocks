/**
 * GristBlocks Studio — source d'autocomplétion des références `#` (P5.6.8 / D2)
 *
 * ## Rôle
 *
 * Proposer, **dans le champ natif de l'inspecteur Lowcoder**, les références de
 * données disponibles — aujourd'hui `#Projects.name` et `#Projects.id`.
 *
 * La source s'insère dans la liste d'autocomplétion **native** de CodeMirror via
 * le point d'extension `completionSources` posé en D1. Elle ne remplace ni
 * n'altère les sources existantes : elle ne répond que sur un `#`.
 *
 * ## Ce qu'elle est — et n'est pas
 *
 * - C'est une source de **texte** : elle propose des libellés. Rien n'est évalué.
 * - Elle ne résout **aucune** valeur : `#Projects.name` reste une référence
 *   textuelle dans le DSL (résolution = étape D3, hors périmètre).
 * - Elle ne contacte **aucune** API Grist : le schéma est **simulé**, explicite,
 *   et fourni ici.
 *
 * ## Le schéma est la source de vérité des suggestions
 *
 * Les suggestions sont dérivées du MÊME schéma que celui qu'utilisera la
 * validation (`referenceResolver.validateReference`). Il n'existe donc pas de
 * liste « proposable » distincte de la liste « acceptable » : une suggestion
 * faite est nécessairement une référence valide.
 */
import type { CompletionContext } from "@codemirror/autocomplete";
import { CompletionSource } from "base/codeEditor/completion/completion";
import type { ReferenceSchema } from "@gristblocks/grist-bridge";

/**
 * Schéma simulé minimal de l'étape.
 *
 * ⚠️ Noms de **tables réelles** au sens du résolveur (`#Projects`), pas de
 * champs logiques mappés par Grist. Aucune relation `Ref` / `RefList`.
 */
export const SIMULATED_SCHEMA: ReferenceSchema = {
  Projects: { id: "Int", name: "Text" },
};

/** Préfixe qui déclenche les suggestions. */
export const REFERENCE_PREFIX = "#";

/**
 * Toutes les références proposables, dérivées du schéma.
 *
 * `Projects` → `#Projects.id`, `#Projects.name`. L'ordre suit le schéma, pour
 * que la liste reste stable d'une frappe à l'autre.
 */
export function listReferences(schema: ReferenceSchema = SIMULATED_SCHEMA): string[] {
  const references: string[] = [];
  for (const [table, columns] of Object.entries(schema)) {
    for (const column of Object.keys(columns)) {
      references.push(`#${table}.${column}`);
    }
  }
  return references;
}

/**
 * Source d'autocomplétion native des références GristBlocks.
 *
 * ## Pourquoi le remplacement part de `#` et non du mot saisi
 *
 * Le contexte CodeMirror est analysé avec `matchBefore` sur un motif `#` suivi de
 * tout caractère non blanc ; il rend
 * `#` et tout ce qui suit **sans espace**. `from` est donc le début du `#` :
 * accepter une suggestion **remplace toute la référence en cours** (`#Pro` →
 * `#Projects.name`), au lieu de la concaténer.
 *
 * ## Quand elle ne répond PAS
 *
 * - pas de `#` dans le texte courant → `null` (la main passe aux sources natives) ;
 * - curseur juste après le `#` sans saisie et sans déclenchement explicite →
 *   `null` : on n'ouvre pas la liste sur un simple `#` collé, pour ne pas
 *   gêner la frappe libre.
 */
export class HashReferenceCompletionSource extends CompletionSource {
  /** Le référentiel de références proposées (injectable pour les tests). */
  private readonly getReferences: () => string[];

  constructor(getReferences: () => string[] = () => listReferences()) {
    super();
    this.getReferences = getReferences;
  }

  completionSource(context: CompletionContext) {
    const match = context.matchBefore(/#[^\s]*/);
    if (!match) return null;
    // ⚠️ `matchBefore` rend TOUJOURS `from` = début du `#` : comparer
    // `from === pos` ne distingue pas « # » seul de « #Pro ». Le critère est la
    // LONGUEUR saisie. Un simple `#` n'ouvre pas la liste, pour ne pas gêner la
    // frappe libre ; un déclenchement explicite (Ctrl-Espace) l'ouvre.
    if (match.text.length <= 1 && !context.explicit) return null;

    const options = this.getReferences().map((reference) => ({
      label: reference,
      type: "text",
      detail: "référence Grist",
    }));
    if (options.length === 0) return null;

    return {
      from: match.from,
      options,
      validFor: /^#[^\s]*$/,
    };
  }
}

/** Instance partagée : une source par éditeur serait du gaspillage. */
export const gristReferenceCompletionSource = new HashReferenceCompletionSource();