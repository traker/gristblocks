/**
 * GristBlocks — P5.7.5.A : contrat de stockage des interfaces.
 *
 * ## Rôle
 *
 * **Lire et valider** les interfaces persistées dans la table interne Grist
 * `Gristblocks_Interfaces` — une ligne par interface, contenant le DSL
 * Lowcoder complet. Aucune écriture : ce lot est en lecture seule
 * (`assertDslAllowed` avant toute construction d'un `DslStore` reste la
 * frontière, posée par `dslStore.ts:188`).
 *
 * ## Le contrat d'une interface persistée
 *
 * | Colonne Grist  | Type Grist | Forme TypeScript                        |
 * |----------------|-----------|------------------------------------------|
 * | `Nom`          | Text      | `nom: string`                            |
 * | `Dsl`          | Text      | `dsl: string` — JSON du DSL, texte compact |
 * | `DateModif`    | DateTime  | `dateModif: string \| number \| null`    |
 * | `EstParDefaut` | Bool      | `estParDefaut: boolean`                  |
 * | `FormatVersion`| Int       | `formatVersion: number`                  |
 * | `Actions`      | Text      | `actions: GristWriteConfig` — règles d'écriture (P8), JSON validé ; **colonne additive**, absente des tables antérieures |
 *
 * `id` est l'identifiant de ligne Grist (rowId) : le nom n'est PAS
 * l'identifiant, il peut être dupliqué à la création (repli « nom (2) »).
 *
 * ⚠️ `Actions` n'est **pas** couverte par `FormatVersion` : elle décrit les
 * **effets** d'une interface (ce qu'un clic peut écrire), pas la forme de son
 * DSL. Une colonne absente signifie « aucune écriture », pas « version
 * ancienne ». Voir `gristWriteSchema.ts`.
 *
 * ## ⚠️ Le JSON invalide ne devient jamais un DSL vide
 *
 * Une ligne refusée (JSON invalide, version inconnue, garde DSL) produit une
 * entrée de `problems` et **ne porte JAMAIS de champ `dsl`** : un futur
 * chemin de sauvegarde ne peut donc pas confondre une ligne cassée avec un
 * contenu valide, ni la remplacer silencieusement par `emptyStudioDsl`. La
 * règle de sauvegarde est structurelle : **le contenu enregistré est
 * TOUJOURS la sérialisation du `DslStore` vivant** (`toJsonValue()`), et un
 * échec de garde à l'enregistrement lève — il ne substitute rien.
 *
 * ## Version de forme
 *
 * `FormatVersion` porte la version de la forme du contenu (le DSL), à la
 * manière de `LabelFormats.fromSettings` chez Publipostage-Plus, qui **refuse
 * explicitement une version inconnue** au lieu de parser au hasard. Une ligne
 * dont la version n'est pas `STORAGE_FORMAT_VERSION` est rendue en
 * `unsupported-version`, avec la valeur trouvée, et sans `dsl`.
 *
 * ## Ce que ce module ne fait PAS
 *
 * - aucune création de table, aucun `applyUserActions`, aucune migration,
 *   aucune question de consentement (socle d'écriture = lot suivant) ;
 * - aucun chargement automatique dans le Studio : le module est indépendant
 *   de React et des composants Lowcoder (il n'importe que `dslGuard`, pur) ;
 * - aucune décision de contexte : les capacités du garde
 *   (`allowExpressionsIn`/`allowQueriesIn`) sont passées par l'appelant, qui
 *   les déduit comme `studioPage.tsx` le fait pour `new DslStore(...)`.
 *
 * ## Exclusion des listes métier
 *
 * `INTERNAL_TABLES` suit la **discipline exhaustive** de Publipostage-Plus
 * (`grist-api.js:10-13`) : une liste exacte, qu'une nouvelle table interne
 * rejoint explicitement. Un préfixe (« tout `Gristblocks_*` ») masquerait
 * silencieusement une table métier mal nommée. Points d'intégration à venir
 * (au moment où chaque consommateur listera des tables) : la liste des
 * tables de la complétion `#`, les sélecteurs de table de `gristQuery` et du
 * mapping de colonnes — aucun d'eux n'est touché par ce lot.
 */

import {
  DslGuardError,
  DslGuardOptions,
  assertDslAllowed,
} from "./dslGuard";
import type { GristColumnData } from "./gristTypes";
import {
  EMPTY_WRITE_CONFIG,
  GristWriteError,
  parseGristWriteConfig,
  type GristWriteConfig,
} from "./gristWriteSchema";

/*
  ⚠️ La table interne et son garde vivent désormais dans `internalTables.ts`,
  une feuille SANS dépendance : `gristWriteSchema` en a besoin pour refuser une
  cible interne, et ce module-ci décode la colonne `Actions` produite par ce
  schéma. Les garder ici créerait un CYCLE d'imports.

  On les ré-exporte pour que les appelants existants (et leurs tests) restent
  valides : un seul point de vérité, aucune rupture d'API.
*/
import {
  INTERFACES_TABLE,
  INTERNAL_TABLES,
  isInternalTableName,
} from "./internalTables";

export { INTERFACES_TABLE, INTERNAL_TABLES, isInternalTableName };

/**
 * Version de forme du contenu stocké (colonne `FormatVersion`).
 *
 * Elle avance SEULEMENT quand la forme du DSL stocké change de contrat
 * (nouvelle clé racine, nouveau champ d'interface obligatoire) — jamais pour
 * un simple contenu nouveau.
 */
export const STORAGE_FORMAT_VERSION = 1;

/** Colonnes attendues dans `Gristblocks_Interfaces` (référence pour l'écriture à venir). */
export const INTERFACE_COLUMNS: readonly string[] = [
  "Nom",
  "Dsl",
  "DateModif",
  "EstParDefaut",
  "FormatVersion",
  /*
    ⚠️ P8 — colonne ADDITIVE : les tables existantes ne l'ont pas.

    Son absence est un état normal (aucune règle d'écriture), pas une erreur.
    Aucun bump de `FormatVersion` : cette colonne décrit les EFFETS d'une
    interface, pas la forme de son DSL — deux aspects indépendants.
  */
  "Actions",
];

/** Une interface persistée et validée, prête à être chargée dans un `DslStore`. */
export interface PersistedInterface {
  /** Identifiant de ligne Grist (rowId), jamais le nom. */
  readonly id: number;
  /** Nom d'affichage, tel que stocké (peut être vide, peut être dupliqué). */
  readonly nom: string;
  /** JSON du DSL, texte compact. Validé par la garde à la lecture. */
  readonly dsl: string;
  /**
   * Date de dernière modification, TELLE QUE Grist la rend (secondes en
   * nombre, ou chaîne ISO) : toute comparaison de conflit futur passe par le
   * même canal des deux côtés (leçon Publipostage-Plus, `sameDateModif`).
   */
  readonly dateModif: string | number | null;
  /** Modèle par défaut du document (au plus un côté écriture, non garanti ici). */
  readonly estParDefaut: boolean;
  /** Version de forme du contenu, lue telle quelle (connue = `STORAGE_FORMAT_VERSION`). */
  readonly formatVersion: number;
  /**
   * Règles d'écriture déclarées (P8), déjà validées et normalisées.
   *
   * `EMPTY_WRITE_CONFIG` quand la colonne est absente, vide ou illisible :
   * l'interface reste **chargeable et éditable**, mais **aucune écriture**
   * n'est possible (fail-closed sur l'effet, pas sur le contenu).
   */
  readonly actions: GristWriteConfig;
  /**
   * Message expliquant pourquoi `Actions` n'a pas pu être décodé, ou `null`.
   *
   * ⚠️ Une règle d'écriture invalide ne rend PAS la ligne illisible. Refuser
   * l'interface entière empêcherait l'auteur de la corriger depuis le Studio —
   * le remède serait pire que le mal. On charge, on signale, on n'écrit pas.
   */
  readonly actionsProblem: string | null;
}

/** Une ligne qui n'a pas pu être validée, et pourquoi — sans jamais porter de `dsl`. */
export type InterfaceProblem =
  | {
      readonly kind: "invalid-row";
      readonly nom: string;
      readonly detail: string;
    }
  | {
      readonly kind: "invalid-json";
      readonly nom: string;
      readonly detail: string;
    }
  | {
      readonly kind: "unsupported-version";
      readonly nom: string;
      readonly found: unknown;
    }
  | {
      readonly kind: "dsl-rejected";
      readonly nom: string;
      readonly message: string;
      readonly path: string;
    };

/** Résultat d'une lecture complète de la table des interfaces. */
export type InterfacesReadResult =
  | {
      readonly status: "ok";
      readonly interfaces: readonly PersistedInterface[];
      readonly problems: readonly InterfaceProblem[];
    }
  | { readonly status: "table-missing" }
  | { readonly status: "empty" }
  | { readonly status: "access-error"; readonly detail: string };

/**
 * ⚠️ P6.A.5 — traduction d'un `problem` en phrase lisible pour la barre.
 *
 * Avant : une table dont la seule ligne était refusée produisait une liste
 * vide **sans explication** — l'utilisateur voyait « Aucune interface
 * enregistrée » alors que sa ligne existait, refusée par le garde. Le détail
 * restait dans `problems`, que le Studio n'affichait pas.
 *
 * Rend une proposition à concaténer après « Interface « nom » ».
 */
export function describeInterfaceProblem(problem: InterfaceProblem): string {
  switch (problem.kind) {
    case "invalid-row":
      return `illisible : ${problem.detail}`;
    case "invalid-json":
      return `au JSON invalide : ${problem.detail}`;
    case "unsupported-version":
      return `dont la version de forme n'est pas prise en charge (${JSON.stringify(
        problem.found
      )})`;
    case "dsl-rejected":
      return `refusée par la garde : ${problem.message}${
        // ⚠️ Le message du garde porte DÉJÀ le chemin (`[DSL refusé] <path> : …`).
        // On ne l'ajoute que s'il manque, pour éviter le doublon en fin de ligne.
        problem.path && !problem.message.includes(problem.path)
          ? ` (${problem.path})`
          : ""
      }`;
  }
}

/** Lecture de la table, au sens du SDK (extension minimale de `docApi`). */
export interface InterfacesDocApi {
  listTables(): Promise<readonly string[]>;
  fetchTable(tableId: string): Promise<GristColumnData>;
}

const MAX_DETAIL_CHARS = 300;

function detailOf(error: unknown): string {
  const text = error instanceof Error ? error.message : String(error);
  return text.length > MAX_DETAIL_CHARS ? text.slice(0, MAX_DETAIL_CHARS) : text;
}

/**
 * Forme d'une ligne brute, avant validation. `nom` sert de libellé aux
 * problèmes ; faute de colonne lisible, « ? ».
 */
interface RawRowView {
  readonly nom: string;
  readonly nomRaw: unknown;
  readonly dslRaw: unknown;
  readonly dateModifRaw: unknown;
  readonly estParDefautRaw: unknown;
  readonly formatVersionRaw: unknown;
  readonly actionsRaw: unknown;
  readonly hasNomColumn: boolean;
}

/** Colonne absente du format colonnaire : la valeur se lit `undefined` (jamais une erreur à elle seule). */
function columnValue(raw: GristColumnData | null, column: string, index: number): unknown {
  const values = raw ? raw[column] : undefined;
  return Array.isArray(values) ? values[index] : undefined;
}

function buildRawRowView(raw: GristColumnData | null, index: number): RawRowView {
  const nomRaw = columnValue(raw, "Nom", index);
  return {
    nom: typeof nomRaw === "string" ? nomRaw : "?",
    nomRaw,
    dslRaw: columnValue(raw, "Dsl", index),
    dateModifRaw: columnValue(raw, "DateModif", index),
    estParDefautRaw: columnValue(raw, "EstParDefaut", index),
    formatVersionRaw: columnValue(raw, "FormatVersion", index),
    actionsRaw: columnValue(raw, "Actions", index),
    hasNomColumn: Array.isArray(raw && raw["Nom"]),
  };
}

/** Booléens acceptés dans `EstParDefaut` : Bool Grist, au pire 0/1 (anciens documents). */
function coerceBoolean(value: unknown): boolean | undefined {
  if (typeof value === "boolean") return value;
  if (value === 1) return true;
  if (value === 0) return false;
  return undefined;
}

/**
 * Décode une ligne vers sa forme typée, ou produit le problème qui l'explique.
 *
 * ⚠️ INVARIANT : tout retour de problème est **exempt de `dsl`** — la ligne
 * cassée ne peut pas ressembler à un contenu valide (cf. en-tête de module).
 */
function decodeRow(
  raw: GristColumnData | null,
  index: number,
  guardOptions?: DslGuardOptions
): { readonly value: Omit<PersistedInterface, "id"> } | { readonly problem: InterfaceProblem } {
  const row = buildRawRowView(raw, index);

  if (typeof row.nomRaw !== "string") {
    return {
      problem: { kind: "invalid-row", nom: row.nom, detail: "« Nom » doit être une chaîne" },
    };
  }
  const nom = row.nomRaw;

  if (typeof row.dslRaw !== "string") {
    return {
      problem: { kind: "invalid-row", nom, detail: "« Dsl » doit être une chaîne (JSON du DSL)" },
    };
  }

  const dateModif = row.dateModifRaw;
  if (dateModif != null && typeof dateModif !== "string" && typeof dateModif !== "number") {
    return {
      problem: {
        kind: "invalid-row",
        nom,
        detail: "« DateModif » doit être une date (nombre de secondes ou chaîne) ou null",
      },
    };
  }

  const estParDefaut = coerceBoolean(row.estParDefautRaw);
  if (estParDefaut === undefined) {
    return {
      problem: {
        kind: "invalid-row",
        nom,
        detail: "« EstParDefaut » doit être un booléen (ou 0/1)",
      },
    };
  }

  const formatVersion = row.formatVersionRaw;
  if (typeof formatVersion !== "number" || !Number.isFinite(formatVersion)) {
    return {
      problem: {
        kind: "invalid-row",
        nom,
        detail: `« FormatVersion » doit être un nombre, reçu ${JSON.stringify(formatVersion) ?? "undefined"}`,
      },
    };
  }
  if (formatVersion !== STORAGE_FORMAT_VERSION) {
    // Rejet EXPLICITE de la version inconnue : jamais un parse « au hasard ».
    return { problem: { kind: "unsupported-version", nom, found: formatVersion } };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(row.dslRaw);
  } catch (error) {
    return {
      problem: { kind: "invalid-json", nom, detail: detailOf(error) },
    };
  }

  // La validation du garde est faite ICI, à la lecture, avec les capacités de
  // l'appelant — et le restera à la construction par `DslStore` (dslStore.ts:188).
  try {
    assertDslAllowed(parsed, guardOptions);
  } catch (error) {
    if (error instanceof DslGuardError) {
      return { problem: { kind: "dsl-rejected", nom, message: error.message, path: error.path } };
    }
    return { problem: { kind: "dsl-rejected", nom, message: detailOf(error), path: "$" } };
  }

  /*
    ⚠️ P8 — la colonne `Actions` est décodée ICI, avec la même exigence que le
    DSL : validation par un schéma dédié, jamais d'interprétation au hasard.

    ⚠️ MAIS un refus n'invalide PAS la ligne — contrairement au DSL. Un DSL
    refusé est un contenu qu'on ne peut pas exécuter en confiance ; une règle
    d'écriture refusée est un EFFET qu'on refuse simplement d'exercer. Rendre
    l'interface illisible priverait l'auteur du seul endroit où la corriger.
  */
  const decodedActions = decodeActions(row.actionsRaw);

  return {
    value: {
      nom,
      dsl: row.dslRaw,
      dateModif: dateModif ?? null,
      estParDefaut,
      formatVersion,
      actions: decodedActions.actions,
      actionsProblem: decodedActions.problem,
    },
  };
}

/**
 * Décode la colonne `Actions` : config validée, ou vide + problème expliqué.
 *
 * Trois états normaux donnent une config vide **sans problème** : colonne
 * absente (table antérieure), `null` (cellule vide), chaîne vide.
 */
function decodeActions(raw: unknown): {
  readonly actions: GristWriteConfig;
  readonly problem: string | null;
} {
  if (raw === undefined || raw === null) {
    return { actions: EMPTY_WRITE_CONFIG, problem: null };
  }
  if (typeof raw === "string" && raw.trim() === "") {
    return { actions: EMPTY_WRITE_CONFIG, problem: null };
  }
  if (typeof raw !== "string") {
    return {
      actions: EMPTY_WRITE_CONFIG,
      problem: `« Actions » doit être une chaîne JSON, reçu ${typeof raw}`,
    };
  }

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (error) {
    return { actions: EMPTY_WRITE_CONFIG, problem: `« Actions » JSON invalide : ${detailOf(error)}` };
  }

  try {
    return { actions: parseGristWriteConfig(parsed), problem: null };
  } catch (error) {
    if (error instanceof GristWriteError) {
      return { actions: EMPTY_WRITE_CONFIG, problem: error.message };
    }
    return {
      actions: EMPTY_WRITE_CONFIG,
      problem: `« Actions » refusée : ${detailOf(error)}`,
    };
  }
}

/**
 * Décode la table au format colonnaire de `docApi.fetchTable` vers des
 * interfaces typées.
 *
 * L'appelant fournit le rowId de chaque ligne via la colonne `id` ; une ligne
 * sans `id` lisible est invalid-row (un id non entier ne peut pas référencer
 * une ligne).
 */
/**
 * Propose un nom LIBRE pour une nouvelle interface.
 *
 * ⚠️ Le nom était codé en dur (« Interface 1 ») : dès la seconde création, le
 * `<select>` affichait deux entrées identiques, indistinguables.
 *
 * Le premier numéro libre est proposé : « Interface 1 », « Interface 2 »… Un
 * nom libéré (interface supprimée) est donc RÉUTILISÉ — c'est le comportement
 * attendu d'une numérotation « premier trou ».
 *
 * ⚠️ La comparaison est EXACTE, pas insensible à la casse : « interface 1 » et
 * « Interface 1 » sont deux noms différents, et Grist les accepte comme tels.
 */
export function nextAvailableName(
  existantes: readonly { readonly nom: string }[]
): string {
  const pris = new Set(existantes.map((i) => i.nom));
  for (let n = 1; ; n++) {
    const candidat = `Interface ${n}`;
    if (!pris.has(candidat)) return candidat;
  }
}

export function decodeInterfacesTable(
  raw: GristColumnData | null,
  guardOptions?: DslGuardOptions
): InterfacesReadResult {
  const ids = raw && Array.isArray(raw.id) ? raw.id : null;
  if (!ids || ids.length === 0) {
    return { status: "empty" };
  }

  const interfaces: PersistedInterface[] = [];
  const problems: InterfaceProblem[] = [];

  for (let index = 0; index < ids.length; index++) {
    const id = ids[index];
    if (typeof id !== "number" || !Number.isInteger(id) || id <= 0) {
      const nom = buildRawRowView(raw, index).nom;
      problems.push({
        kind: "invalid-row",
        nom,
        detail: `identifiant de ligne illisible : ${JSON.stringify(id) ?? "undefined"}`,
      });
      continue;
    }

    const decoded = decodeRow(raw, index, guardOptions);
    if ("problem" in decoded) {
      problems.push(decoded.problem);
      continue;
    }
    // Le rowId vient de la colonne `id`, pas de l'index.
    interfaces.push({ ...decoded.value, id });
  }

  return { status: "ok", interfaces, problems };
}

/**
 * Lit `Gristblocks_Interfaces` : présence dans `listTables` d'abord (sans
 * elle, `fetchTable` ne peut pas distinguer « absente » d'« illisible »),
 * puis lecture, puis décodage.
 *
 * Aucune écriture, aucune création : une table absente est un état normal
 * (première ouverture du document), rendu tel quel.
 */
export async function loadInterfaces(
  docApi: InterfacesDocApi,
  options?: {
    readonly guardOptions?: DslGuardOptions;
  }
): Promise<InterfacesReadResult> {
  let tableList: readonly string[];
  try {
    tableList = await docApi.listTables();
  } catch (error) {
    return { status: "access-error", detail: detailOf(error) };
  }
  if (!tableList.includes(INTERFACES_TABLE)) {
    return { status: "table-missing" };
  }

  let raw: GristColumnData | null;
  try {
    raw = await docApi.fetchTable(INTERFACES_TABLE);
  } catch (error) {
    return { status: "access-error", detail: detailOf(error) };
  }
  if (!raw || typeof raw !== "object") {
    // Table lisible mais sans contenu exploitable : traitée comme vide. Une
    // illisibilité réelle est un rejet de la promesse, pas une valeur nulle.
    return { status: "empty" };
  }

  return decodeInterfacesTable(raw, options && options.guardOptions);
}
