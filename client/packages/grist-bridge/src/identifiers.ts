/**
 * GristBlocks — règles d'IDENTIFIANT, en un seul endroit.
 *
 * ## Pourquoi ce module
 *
 * Deux contrats exigent la même forme de nom, pour la même raison (un nom
 * d'événement est saisi à la main dans le DSL et doit correspondre exactement
 * à une déclaration) :
 *
 *   - les **règles d'écriture** (`gristWriteSchema.ts`) : nom de règle,
 *     nom de Query source ;
 *   - le **garde d'événements** (`onEventGuard.ts`) : nom porté par l'action
 *     `triggerHostEvent`.
 *
 * Les dupliquer ferait diverger les deux règles en silence : un nom accepté à
 * la déclaration mais refusé dans le DSL produirait un événement qui ne
 * déclenche jamais rien, sans message. Une seule implémentation, donc.
 *
 * ⚠️ Ce module est une FEUILLE : aucune dépendance.
 */

/** Longueur maximale d'un identifiant (nom de règle, nom de Query). */
export const MAX_IDENTIFIER_LENGTH = 64;

/**
 * Forme d'un identifiant : lettre ou `_`, puis lettres/chiffres/`_`.
 *
 * ⚠️ Volontairement stricte : c'est ce qui rend impossible un nom
 * « invisible » (espace final, caractère de contrôle) qui serait déclaré mais
 * jamais retrouvé.
 */
const IDENTIFIER_RE = /^[A-Za-z_][A-Za-z0-9_]*$/;

/** Vrai si la valeur peut servir d'identifiant de déclaration. */
export function isPlausibleIdentifier(value: unknown): boolean {
  return (
    typeof value === "string" &&
    value.length > 0 &&
    value.length <= MAX_IDENTIFIER_LENGTH &&
    IDENTIFIER_RE.test(value)
  );
}
