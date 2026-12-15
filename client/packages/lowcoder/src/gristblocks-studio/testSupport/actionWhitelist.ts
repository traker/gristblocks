/**
 * GristBlocks — liste blanche des actions, attendue par les tests.
 *
 * ## Pourquoi ce fichier existe
 *
 * Cinq suites figeaient la MÊME liste (`ALLOWED_ACTIONS`) en dur, avec la même
 * intention : « aucune action n'a été ouverte en douce ». Chaque ajout
 * volontaire demandait donc cinq modifications identiques — et un oubli
 * produisait cinq échecs dont un seul était lisible.
 *
 * La liste attendue vit ici, une seule fois. Les suites l'importent, et
 * conservent chacune **leur** raison de vérifier (temporary states, queries,
 * inspecteur, JSON expérimental…). L'invariant garde sa force : la comparaison
 * reste EXHAUSTIVE, donc tout ajout non déclaré ici fait échouer les tests.
 *
 * ⚠️ Fichier de support, PAS un test : le nommer `*.test.ts` le ferait exécuter
 * par Jest (et échouer, faute de test).
 *
 * ## Journal des ajouts
 *
 * | Date | Action | Motif |
 * |---|---|---|
 * | P5.8.C.3 | `message` | notification native, sans effet sur les données |
 * | P8 | `triggerHostEvent` | émet un NOM ; l'écriture est décidée hors du DSL |
 */

/** Les actions autorisées, triées, telles que les tests les attendent. */
export const EXPECTED_ALLOWED_ACTIONS: readonly string[] = [
  "empty",
  "executeQuery",
  "message",
  "setTempState",
  "triggerHostEvent",
];

/**
 * Verbes qu'aucune action du DSL ne doit jamais porter.
 *
 * ⚠️ La liste blanche peut grandir ; cette liste-là ne doit pas. C'est la
 * seconde moitié de l'invariant, et elle est vérifiée dans les mêmes suites.
 */
export const FORBIDDEN_ACTION_NAMES: readonly string[] = [
  "AddRecord",
  "UpdateRecord",
  "RemoveRecord",
  "BulkAddRecord",
  "BulkUpdateRecord",
  "applyUserActions",
  "executeComp",
  "runScript",
];
