/**
 * GristBlocks Studio — P5.7.2 : définition des Queries autorisées.
 *
 * ## Rôle
 *
 * Ce module est le **point unique** qui dit quels types de Query le Studio
 * accepte. Il est consommé par :
 *
 *   - `dslGuard.ts` — validation du DSL, AVANT instanciation ;
 *   - `LowcoderPreview.tsx` — sélection des vues à monter.
 *
 * ## ⚠️ Pourquoi une liste blanche et pas une liste noire
 *
 * Une liste noire laisserait passer tout type ajouté au registre Lowcoder
 * (`queryConstants.ts:40-79`), y compris ceux exécutés par un **backend**
 * (`POST /api/query/execute`) ou portant du **JavaScript persisté**.
 *
 * La liste est donc **par inclusion** : tout type absent est refusé.
 *
 * ## Types REFUSÉS, et pourquoi
 *
 * | Type | Raison du refus |
 * |---|---|
 * | `js` | `FunctionControl` : JavaScript persisté dans le DSL, compilé et exécuté |
 * | `alasql` | `sql` est un `codeControl` (accepte `{{…}}`) ; `alasql` embarque un moteur `LOCALSTORAGE` |
 * | `restApi`, `graphql`, `sql`, `mongo`, `redis`, `es`, `smtp`… | Exécution par le backend Lowcoder — inexistant dans le Studio standalone |
 * | `library`, `plugin` | Catalogue distant / plugins serveur |
 *
 * ## État actuel
 *
 * **Aucun type n'est encore autorisé.** Le futur `GristQuery` (P5.7.1 §8) sera
 * ajouté ici lorsqu'il existera. Tant que l'ensemble est vide, le montage des
 * queries ne monte rien — c'est volontaire.
 */

/**
 * Types de Query que le Studio accepte dans le DSL ET monte.
 *
 * ⚠️ **VIDE par construction.** Un type n'y entre qu'après avoir établi :
 *   1. qu'il n'exécute ni JavaScript ni SQL persisté ;
 *   2. qu'il fonctionne sans backend Lowcoder ;
 *   3. qu'il n'accède à aucune ressource du navigateur (stockage, réseau).
 */
export const ALLOWED_QUERY_COMP_TYPES: ReadonlySet<string> = new Set<string>([
  /**
   * P5.7.2 C2 — type GristBlocks client-side.
   *
   * Autorisé parce qu'il satisfait les trois critères exigés :
   *   1. **aucun JavaScript ni SQL persisté** : son `childrenMap` est VIDE ;
   *   2. **aucun backend** : `getView()` rend une constante, sans appel ;
   *   3. **aucune ressource du navigateur** : ni stockage, ni réseau, ni Grist.
   */
  "grist",
]);

/**
 * Champs de Query acceptés par le garde DSL.
 *
 * La forme est celle relevée sur `QueryListComp.toJsonValue()` :
 *
 * ```
 * { compType, comp, id, name, order, datasourceId, triggerType, onEvent,
 *   notification, timeout, confirmationModal, variables, periodic,
 *   periodicTime, cancelPrevious, depQueryName, delayTime }
 * ```
 *
 * ⚠️ `comp` est le seul champ dont la forme dépend du TYPE de query ; il est
 * validé par un schéma dédié, vide tant qu'aucun type n'est autorisé.
 */
export const ALLOWED_QUERY_FIELDS: readonly string[] = [
  "compType",
  "comp",
  "id",
  "name",
  "order",
  "datasourceId",
  "triggerType",
  "onEvent",
  "notification",
  "timeout",
  "confirmationModal",
  "variables",
  "periodic",
  "periodicTime",
  "cancelPrevious",
  "depQueryName",
  "delayTime",
] as const;

/**
 * Vrai si ce type de Query peut être monté et exécuté par le Studio.
 *
 * Utilisé par `LowcoderPreview` **avant** le montage, et par le garde DSL
 * **avant** l'instanciation.
 */
export function isAllowedQueryCompType(compType: unknown): boolean {
  return typeof compType === "string" && ALLOWED_QUERY_COMP_TYPES.has(compType);
}

/**
 * Configuration acceptée pour chaque type de Query autorisé.
 *
 * ## ⚠️ P5.8.D.2.C.2.A — `grist` accepte désormais UNE clé : `table`
 *
 * Elle était vide. On l'ouvre à **un seul** champ, et la garantie d'origine est
 * préservée — voici pourquoi.
 *
 * ### Pourquoi `table` est nécessaire
 *
 * Sans elle, une Query `grist` lit **toujours** la section courante
 * (`CURRENT_SECTION`) : impossible de choisir sa table, alors que
 * `createGristDataSource(table)` (`dataSource.ts:443`) accepte déjà ce
 * paramètre.
 *
 * ### Pourquoi elle ne rouvre PAS la surface d'attaque
 *
 * Le critère qui justifiait la liste vide reste le même : **aucun code
 * persisté**. `table` est un `valueComp<string>` (`gristQuery.tsx`), donc une
 * chaîne **stockée telle quelle, jamais évaluée** — contrairement à
 * `StringControl` (un `codeControl`) qu'utilisent `js` et `alasql`.
 *
 *   - `js` → `FunctionControl` : **du JavaScript** dans le document ;
 *   - `alasql` → `ParamsStringControl` : **du SQL** dans le document ;
 *   - `grist.table` → **un nom**, qui ne peut désigner qu'une table du document
 *     courant, en **lecture seule** (`fetchRows`).
 *
 * ### Contrôles appliqués (voir `dslGuard.ts`)
 *
 *   - type : **chaîne** uniquement ;
 *   - **aucune** interpolation `{{…}` — y compris sous le drapeau expérimental,
 *     qui n'ouvre **pas** ce champ ;
 *   - longueur bornée ;
 *   - toute autre clé de `comp` reste **refusée**.
 */
export const ALLOWED_QUERY_COMP_CONFIG: Readonly<Record<string, readonly string[]>> = {
  grist: ["table"],
};

/**
 * Longueur maximale d'un nom de table Grist.
 *
 * ⚠️ P5.8.D.2.C.2.A — borne de sûreté.
 *
 * Un nom de table est un identifiant, pas un document : au-delà de cette
 * longueur, ce n'est plus un nom plausible. Grist lui-même limite les
 * identifiants bien en deçà, mais on ne s'appuie pas sur cette limite pour
 * refuser : c'est une borne **locale**, explicite et testable.
 */
export const MAX_TABLE_NAME_LENGTH = 200;

/**
 * Vrai si la valeur peut être un nom de table Grist **syntaxiquement**.
 *
 * ## ⚠️ Ce que cette fonction NE dit PAS
 *
 * Elle ne dit **pas** que la table existe. Un nom valide ici peut désigner une
 * table absente du document : c'est l'exécution qui le révélera, par une erreur
 * **gérée** (`success: false`), sans faire planter le Studio.
 *
 * La distinction est essentielle : le garde valide une **forme**, Grist valide
 * une **existence**. On ne peut pas connaître les tables accessibles au moment
 * de la validation du DSL — le document n'est pas forcément chargé.
 *
 * ## Règles
 *
 *   - chaîne non vide après `trim` ;
 *   - pas d'interpolation `{{…}}` (une expression n'est pas un nom) ;
 *   - longueur bornée.
 *
 * Aucune restriction sur les caractères : Grist autorise espaces, accents et
 * ponctuation dans les noms de table, et un refus trop strict empêcherait de
 * désigner des tables parfaitement légitimes.
 */
export function isPlausibleTableName(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (trimmed.length === 0) return false;
  if (trimmed.length > MAX_TABLE_NAME_LENGTH) return false;
  // Une expression n'est jamais un nom de table — aucune dérogation, même
  // expérimentale (contrairement à `message.text`).
  if (trimmed.includes("{{") || trimmed.includes("}}")) return false;
  return true;
}

/**
 * Champs d'une Query qui doivent rester à leur valeur par défaut dans ce
 * pilote : tout déclencheur additionnel élargirait la surface sans nécessité.
 *
 * `triggerType` en est exclu : c'est lui qui produit l'exécution initiale.
 */
export const PILOT_QUERY_FORBIDDEN_FIELDS: readonly string[] = [
  "onEvent",
  "periodic",
  "periodicTime",
  "depQueryName",
  "delayTime",
] as const;