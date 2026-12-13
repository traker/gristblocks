/**
 * GristBlocks — P5.7.5.B : création consentie et sauvegarde manuelle des interfaces.
 *
 * ## Rôle
 *
 * **Écrire** dans `Gristblocks_Interfaces` — et rien d'autre :
 *   - `ensureInterfacesTable` : création de la table, uniquement après une
 *     action explicite de la personne ET son consentement ;
 *   - `createInterface` / `saveInterface` : un enregistrement = **un seul
 *     lot** `applyUserActions` cohérent (écriture de la ligne +, le cas
 *     échéant, remise à faux des autres modèles par défaut dans le MÊME lot) ;
 *   - `serializeLiveDsl` : la seule voie de sérialisation autorisée —
 *     `toJsonValue()` du `DslStore` vivant, validé par la garde AVANT écriture.
 *
 * ## Frontières posées par le lot
 *
 * - ⚠️ P6.B — suppression et « modèle par défaut » sont implémentés ;
 *   la duplication et l'export/import passent par `createInterface` (l'import
 *   est validé par `interfaceTransfer.ts`) ; le **conflit** `DateModif` est
 *   détecté dans `saveInterface` ;
 * - pas d'auto-save, aucune migration (les colonnes sont complètes dès
 *   l'`AddTable`) ;
 * - jamais d'écriture dans une table métier : les seules actions émises
 *   visent `INTERFACES_TABLE` ;
 * - pas de UI : les hooks de consentement sont posés par la couche
 *   d'interface (future), qui seul décide de ce qu'est « l'action explicite ».
 *
 * ## ⚠️ Consentement : fail-closed (différence assumée avec Publipostage-Plus)
 *
 * Chez Publipostage-Plus, un module essayé sans hooks (`grist-api.js:88-89`)
 * est traité comme consenti. Ici l'inverse : **sans hooks posés, la création
 * est refusée** (`consent-required`) — le lot n'a pas d'interface pour poser
 * la question, et la contrainte est « uniquement après une action explicite
 * et son consentement ». Une fois accordé, l'accord vaut pour la session
 * (relecture inutile) ; un refus n'est jamais gardé, il est ré-examiné au
 * prochain geste de la personne.
 *
 * ## ⚠️ Rien ne remplace jamais un contenu
 *
 * - la garde est appliquée sur le DSL AVANT toute écriture : un DSL invalide,
 *   incompatible ou refusé ne part jamais dans Grist ;
 * - les écritures ne visent QUE la ligne concernée (AddRecord/UpdateRecord) :
 *   les interfaces déjà stockées restent intactes si une écriture échoue —
 *   `applyUserActions` est transactionnel côté Grist (le lot est appliqué en
 *   bloc ou pas du tout) ;
 * - aucune substitution par un DSL vide, jamais, sur aucun chemin.
 */

import { DslGuardError, DslGuardOptions, assertDslAllowed } from "./dslGuard";
import {
  INTERFACES_TABLE,
  InterfacesDocApi,
  InterfacesReadResult,
  PersistedInterface,
  loadInterfaces,
} from "./interfacesStore";
import { INTERFACES_ACTIONS_COLUMN } from "./internalTables";
import {
  GristWriteError,
  assertGristWritesAllowed,
  type GristWriteConfig,
} from "./gristWriteSchema";

/** Colonnes de la table, dans l'ordre de leur création. */
export const INTERFACE_TABLE_COLUMNS: ReadonlyArray<{ id: string; type: string }> = [
  { id: "Nom", type: "Text" },
  { id: "Dsl", type: "Text" },
  { id: "DateModif", type: "DateTime" },
  { id: "EstParDefaut", type: "Bool" },
  { id: "FormatVersion", type: "Int" },
  /*
    ⚠️ P8 — colonne ADDITIVE, présente dès la CRÉATION de la table mais
    ajoutée à la demande sur une table antérieure (`ensureActionsColumn`).
    Son absence n'est jamais une erreur : c'est « aucune écriture ».
  */
  { id: INTERFACES_ACTIONS_COLUMN, type: "Text" },
];

/** Version de forme écrite sur chaque ligne (celle du module de lecture). */
export { STORAGE_FORMAT_VERSION } from "./interfacesStore";

/** Actions Grist du sous-ensemble réellement émis par ce module. */
export type GristAction =
  | ["AddTable", string, Array<{ id: string; type: string }>]
  | ["AddColumn", string, string, { readonly type: string }]
  | ["AddRecord", string, null, Record<string, unknown>]
  | ["UpdateRecord", string, number, Record<string, unknown>]
  | ["RemoveRecord", string, number];

/** Réponse d'`applyUserActions` : seul `retValues` est consommé (rowId créé). */
export interface GristApplyResponse {
  readonly retValues?: readonly unknown[];
}

/** API d'écriture minimale, au-dessus de l'API de lecture de P5.7.5.A. */
export interface InterfacesWriteDocApi extends InterfacesDocApi {
  applyUserActions(actions: readonly GristAction[]): Promise<GristApplyResponse>;
}

/** Hooks de consentement, posés par la couche d'interface. */
export interface InterfacesConsentHooks {
  /** Pose la question à la personne ; vrai seulement si elle accepte. */
  ask(): Promise<boolean>;
  /** Compteur de gestes de la personne (clic, touche) — un refus « date ». */
  gesture(): number;
}

let consentHooks: InterfacesConsentHooks | null = null;
let consentGrantedThisSession = false;
let consentAsking: Promise<boolean> | null = null;
let declinedAtGesture: number | null = null;

/** Pose (ou retire) les hooks de consentement. Réservé à la couche d'interface et aux tests. */
export function setInterfacesTableConsent(hooks: InterfacesConsentHooks | null): void {
  consentHooks = hooks;
  if (hooks === null) {
    consentGrantedThisSession = false;
    consentAsking = null;
    declinedAtGesture = null;
  }
}

/** Réinitialise l'état de consentement (isolation de tests) : hooks compris. */
export function resetInterfacesWriteState(): void {
  setInterfacesTableConsent(null);
}

/**
 * Décision de consentement pour la CRÉATION de la table.
 *
 * Retourne `{ granted, asked }` : `asked` quand la question a attendu la
 * réponse de la personne — pendant ce temps, le document a pu changer (une
 * autre fenêtre a pu créer la table), d'où la relecture qui suit.
 */
async function tableCreationConsent(): Promise<{ granted: boolean; asked: boolean }> {
  if (consentGrantedThisSession) return { granted: true, asked: false };
  // Fail-closed : sans hooks, personne ne peut consentir — pas de création.
  const hooks = consentHooks;
  if (!hooks) return { granted: false, asked: false };
  if (!consentAsking) {
    // Un refus n'est jamais gardé : un NOUVEAU geste de la personne repose
    // la question ; sans geste depuis le refus, il est refusé sans re-demander.
    if (declinedAtGesture !== null && hooks.gesture() === declinedAtGesture) {
      return { granted: false, asked: false };
    }
    consentAsking = (async () => {
      let granted = false;
      try {
        granted = (await hooks.ask()) === true;
      } catch {
        // Une question qui échoue ne vaut pas un accord.
        granted = false;
      }
      if (granted) consentGrantedThisSession = true;
      else declinedAtGesture = hooks.gesture();
      return granted;
    })().finally(() => {
      consentAsking = null;
    });
  }
  return { granted: await consentAsking, asked: true };
}

/** Résultat d'une écriture — chaque issue est explicite, aucune n'est silencieuse. */
export type InterfaceWriteResult =
  | { readonly status: "created"; readonly tableCreated: boolean; readonly id: number; readonly dateModif: string | number | null }
  | { readonly status: "saved"; readonly id: number; readonly dateModif: string | number | null }
  | { readonly status: "deleted"; readonly id: number }
  | { readonly status: "default-set"; readonly id: number }
  | {
      readonly status: "conflict";
      readonly id: number;
      readonly currentDateModif: string | number | null;
    }
  | { readonly status: "consent-required" }
  | { readonly status: "consent-declined" }
  | { readonly status: "table-missing" }
  | { readonly status: "row-missing"; readonly id: number }
  | { readonly status: "access-error"; readonly detail: string }
  | { readonly status: "dsl-rejected"; readonly message: string; readonly path: string }
  | { readonly status: "actions-rejected"; readonly message: string; readonly path: string }
  | { readonly status: "unexpected-response"; readonly detail: string };

/** Entrée d'écriture : le DSL est déjà sérialisé, la garde tranche avant toute écriture. */
export interface InterfaceWriteInput {
  readonly nom: string;
  /** JSON du DSL, tel que produit par `serializeLiveDsl`. */
  readonly dslJson: string;
  readonly estParDefaut: boolean;
  /**
   * ⚠️ P8 — règles d'écriture sérialisées (`serializeWriteActions`).
   *
   * ## Optionnelle, et CONSERVATRICE par construction
   *
   * - `undefined` : la colonne n'est **pas incluse** dans le lot. Sur une mise
   *   à jour, Grist laisse la valeur stockée intacte ; sur une création, elle
   *   reste vide. Aucune règle n'est donc jamais effacée par un enregistrement
   *   qui ne parle pas d'écriture (le cas de tous les appelants actuels).
   * - renseignée : la valeur est écrite telle quelle.
   *
   * Ce n'est pas une commodité : c'est ce qui permet d'ajouter la colonne
   * **sans toucher** aux appelants existants, et sans risque de perte
   * silencieuse le jour où l'interface d'édition arrivera.
   */
  readonly actionsJson?: string;
}

/**
 * Sérialise le `DslStore` vivant — **la seule voie de sérialisation du
 * stockage**. `store` est pris par sa forme minimale (`{ toJsonValue() }`)
 * : aucune dépendance au moteur de composants, mais la règle est celle du
 * lot — on enregistre l'état VIVANT, jamais une constante, jamais un repli.
 *
 * La garde est appliquée ICI, sur la valeur à écrire, avant tout contact
 * avec Grist. Un refus lève : l'appelant n'écrit rien.
 */
export function serializeLiveDsl(
  store: { toJsonValue(): unknown },
  guardOptions?: DslGuardOptions
): string {
  const value = store.toJsonValue();
  assertDslAllowed(value, guardOptions);
  return JSON.stringify(value);
}

/** Parse + garde sur un DSL sérialisé ; rend l'objet validé ou le problème du refus. */
function validateDslJson(
  dslJson: string,
  guardOptions?: DslGuardOptions
): { readonly ok: true; readonly parsed: unknown } | { readonly ok: false; readonly message: string; readonly path: string } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(dslJson);
  } catch (error) {
    return {
      ok: false,
      message: error instanceof Error ? error.message : String(error),
      path: "Dsl",
    };
  }
  try {
    assertDslAllowed(parsed, guardOptions);
  } catch (error) {
    if (error instanceof DslGuardError) {
      return { ok: false, message: error.message, path: error.path };
    }
    return { ok: false, message: error instanceof Error ? error.message : String(error), path: "$" };
  }
  return { ok: true, parsed };
}

/** Message d'erreur borné, pour les diagnostics qui ne remontent pas un statut. */
function messageOf(error: unknown): string {
  return accessErrorOf(error).detail;
}

/**
 * Valide des règles d'écriture SÉRIALISÉES, avant tout contact avec Grist.
 *
 * ⚠️ P8 — symétrie avec `validateDslJson` : ce qui entre dans le stockage est
 * validé **à l'écriture** autant qu'à la lecture. Sans cela, une règle
 * malformée serait enregistrée puis relue comme « illisible » — c'est-à-dire
 * désactivée **silencieusement**, exactement ce que la doctrine du dossier
 * interdit.
 *
 * `undefined` = pas de règle : rien à valider (et rien ne sera écrit).
 */
function validateActionsJson(
  actionsJson: string | undefined
): { readonly ok: true } | { readonly ok: false; readonly message: string; readonly path: string } {
  if (actionsJson === undefined) return { ok: true };

  let parsed: unknown;
  try {
    parsed = JSON.parse(actionsJson);
  } catch (error) {
    return {
      ok: false,
      message: `JSON d'écriture invalide : ${messageOf(error)}`,
      path: INTERFACES_ACTIONS_COLUMN,
    };
  }

  try {
    assertGristWritesAllowed(parsed);
  } catch (error) {
    if (error instanceof GristWriteError) {
      return { ok: false, message: error.message, path: error.path };
    }
    return { ok: false, message: messageOf(error), path: INTERFACES_ACTIONS_COLUMN };
  }
  return { ok: true };
}

function accessErrorOf(error: unknown): { readonly status: "access-error"; readonly detail: string } {
  return {
    status: "access-error",
    detail: error instanceof Error ? error.message : String(error),
  };
}

/**
 * Relit la table et rend les interfaces ; `missing` distingue « table
 * absente » (état normal avant première création) d'une erreur d'accès,
 * propagée telle quelle.
 */
type ExistingRows =
  | { readonly missing: true }
  | { readonly missing: false; readonly interfaces: readonly PersistedInterface[] };

async function readInterfacesOrNull(
  docApi: InterfacesWriteDocApi,
  options?: { readonly guardOptions?: DslGuardOptions }
): Promise<ExistingRows | InterfaceWriteResult> {
  let read: InterfacesReadResult;
  try {
    /*
      ⚠️ `guardOptions` DOIT être transmis.

      `decodeRow` valide chaque DSL stocké par `assertDslAllowed`
      (`interfacesStore.ts:288`). Sans les capacités de l'appelant, un DSL
      parfaitement légitime est REFUSÉ : tout DSL contenant `queries` exige
      `allowQueriesIn`, et toute expression `allowExpressionsIn`.

      Constat : une interface enregistrée par « Créer une interface » devenait
      INTROUVABLE à l'enregistrement suivant — le garde rejetait son propre DSL,
      la ligne était écartée, et le message parlait d'une interface « qui
      n'existe plus dans le document » alors qu'elle était intacte.
    */
    read = await loadInterfaces(
      docApi,
      options?.guardOptions ? { guardOptions: options.guardOptions } : undefined
    );
  } catch (error) {
    return accessErrorOf(error);
  }
  switch (read.status) {
    case "table-missing":
      return { missing: true };
    case "empty":
      return { missing: false, interfaces: [] };
    case "access-error":
      return read;
    case "ok":
      return { missing: false, interfaces: read.interfaces };
    default: {
      // État nouveau du module de lecture : refusé, pas ignoré. La garde
      // d'exhaustivité fait échouer la COMPILATION si un statut apparaît
      // dans la lecture sans être géré ici.
      const impossible: never = read;
      void impossible;
      return { status: "unexpected-response", detail: "état de lecture non géré par le module d'écriture" };
    }
  }
}

/**
 * ⚠️ P6.B — compare deux `DateModif` de façon TOLÉRANTE.
 *
 * Grist `fetchTable` rend un `DateTime` en **secondes** (nombre) ; le stub de
 * test et certains canaux rendent une chaîne ISO. La même valeur peut donc
 * arriver sous deux formes. On normalise en secondes avant comparaison.
 *
 * ⚠️ `null`/`undefined` ne sont PAS comparés : une date inconnue n'est pas un
 * conflit (l'appelant n'a rien à comparer).
 */
export function sameDateModif(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  const na = modifSeconds(a);
  const nb = modifSeconds(b);
  return na !== null && nb !== null && na === nb;
}

function modifSeconds(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    // > 1e11 : millisecondes → secondes. Sinon déjà en secondes (Grist).
    return Math.floor(value > 1e11 ? value / 1000 : value);
  }
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Date.parse(value);
    return Number.isNaN(parsed) ? null : Math.floor(parsed / 1000);
  }
  return null;
}

/**
 * ⚠️ P6.B — lit la table SANS passer par la garde.
 *
 * `loadInterfaces` écarte les lignes dont le DSL est refusé : s'en servir pour
 * supprimer ou changer de modèle par défaut rendrait ces lignes **insupprimables**
 * (« introuvable » alors qu'elles existent). Ici on ne lit que `id` et
 * `EstParDefaut` — aucune donnée métier, aucun DSL.
 */
type RawRows =
  | { readonly missing: true }
  | {
      readonly missing: false;
      readonly ids: readonly number[];
      readonly columns: Record<string, unknown[]>;
    };

async function readRawRows(
  docApi: InterfacesWriteDocApi
): Promise<RawRows | { readonly status: "access-error"; readonly detail: string }> {
  try {
    const tables = await docApi.listTables();
    if (!tables.includes(INTERFACES_TABLE)) return { missing: true };
    const raw = await docApi.fetchTable(INTERFACES_TABLE);
    const idColumn = raw && Array.isArray((raw as Record<string, unknown>).id)
      ? ((raw as Record<string, unknown>).id as unknown[])
      : [];
    const ids = idColumn.filter(
      (value): value is number =>
        typeof value === "number" && Number.isInteger(value) && value > 0
    );
    return {
      missing: false,
      ids,
      columns: (raw ?? {}) as Record<string, unknown[]>,
    };
  } catch (error) {
    return accessErrorOf(error);
  }
}

/**
 * PLANIFIE la présence de la table — création CONSENTIE seulement, **sans
 * écrire** : l'action `AddTable` éventuelle est rendue à l'appelant, qui la
 * place dans le MÊME lot que l'écriture de la ligne (un enregistrement = un
 * seul `applyUserActions`, du premier comme des suivants).
 *
 * Séquence anti-course de Publipostage-Plus (`grist-api.js:102-118`) :
 * liste lue → si absente, consentement → **relecture de la liste après la
 * question** (une autre fenêtre a pu créer la table pendant l'attente, et
 * Grist nommerait la seconde `Gristblocks_Interfaces_2`).
 */
async function planInterfacesTable(
  docApi: InterfacesWriteDocApi
): Promise<{ readonly addTable?: GristAction } | InterfaceWriteResult> {
  let tables: readonly string[];
  try {
    tables = await docApi.listTables();
  } catch (error) {
    return accessErrorOf(error);
  }
  if (tables.includes(INTERFACES_TABLE)) return {};

  const consent = await tableCreationConsent();
  if (!consent.granted) {
    return consent.asked || declinedAtGesture !== null
      ? { status: "consent-declined" }
      : { status: "consent-required" };
  }

  try {
    tables = await docApi.listTables();
  } catch (error) {
    return accessErrorOf(error);
  }
  // Création concurrente pendant la question : la table existe déjà, on
  // n'en crée PAS une seconde (Grist la nommerait `…_2`).
  if (tables.includes(INTERFACES_TABLE)) return {};

  return { addTable: ["AddTable", INTERFACES_TABLE, INTERFACE_TABLE_COLUMNS.slice()] };
}

/** Colonnes d'écriture d'une ligne, sans `EstParDefaut` (traité dans le lot). */
function rowColumns(input: InterfaceWriteInput): Record<string, unknown> {
  const columns: Record<string, unknown> = {
    Nom: input.nom,
    Dsl: input.dslJson,
    DateModif: new Date().toISOString(),
    FormatVersion: 1,
  };
  /*
    ⚠️ Clé OMISE quand `actionsJson` est indéfinie — c'est la garantie de
    conservation (`InterfaceWriteInput.actionsJson`). Ne JAMAIS écrire `null`
    ici : cela effacerait une configuration existante.
  */
  if (input.actionsJson !== undefined) {
    columns[INTERFACES_ACTIONS_COLUMN] = input.actionsJson;
  }
  return columns;
}

/**
 * Sérialise des règles d'écriture pour le stockage.
 *
 * La garde du schéma est appliquée **sur la valeur à écrire**, comme
 * `serializeLiveDsl` le fait pour le DSL : un refus lève, l'appelant n'écrit
 * rien. La configuration passée est déjà typée, mais rien n'empêche un
 * appelant de la fabriquer à la main — la validation reste donc nécessaire.
 */
export function serializeWriteActions(config: GristWriteConfig): string {
  assertGristWritesAllowed(config);
  return JSON.stringify(config);
}

/**
 * S'assure que la colonne `Actions` existe sur une table DÉJÀ créée.
 *
 * ## Pourquoi une action séparée, et non le même lot
 *
 * Le lot d'enregistrement est celui de la **ligne** ; celui-ci modifie le
 * **schéma**. Les mélanger rendrait ambigu le diagnostic d'échec (« la ligne
 * n'est pas passée » ou « la migration n'est pas passée » ?) et ferait échouer
 * l'enregistrement entier pour un problème de colonne. Deux étapes, deux
 * responsabilités — la seconde reste idempotente.
 *
 * ⚠️ Coût : une lecture de table, uniquement quand l'auteur déclare des règles
 * d'écriture. Le chemin sans écriture ne paie rien.
 */
async function ensureActionsColumn(
  docApi: InterfacesWriteDocApi
): Promise<{ readonly ok: true } | { readonly ok: false; readonly detail: string }> {
  let raw: Record<string, unknown> | null;
  try {
    raw = (await docApi.fetchTable(INTERFACES_TABLE)) as unknown as Record<string, unknown>;
  } catch (error) {
    return { ok: false, detail: messageOf(error) };
  }
  if (raw && Array.isArray(raw[INTERFACES_ACTIONS_COLUMN])) return { ok: true };

  try {
    await docApi.applyUserActions([
      ["AddColumn", INTERFACES_TABLE, INTERFACES_ACTIONS_COLUMN, { type: "Text" }],
    ]);
  } catch (error) {
    return { ok: false, detail: messageOf(error) };
  }
  return { ok: true };
}

/**
 * Relit le `DateModif` réellement stocké après l'écriture, plutôt que de se
 * fier à la chaîne ISO envoyée (leçon Publipostage-Plus
 * `readBackDateModif`) : toute comparaison future de conflit comparera des
 * valeurs lues par le même canal des deux côtés.
 */
async function readBackDateModif(
  docApi: InterfacesWriteDocApi,
  rowId: number,
  fallback: string | number | null
): Promise<string | number | null> {
  try {
    const raw = await docApi.fetchTable(INTERFACES_TABLE);
    const ids = Array.isArray(raw && raw.id) ? (raw.id as unknown[]) : [];
    const index = ids.indexOf(rowId);
    const value = index === -1 || !raw.DateModif ? undefined : raw.DateModif[index];
    return value == null ? fallback : (value as string | number);
  } catch {
    // Défensif : un échec de relecture ne fait pas échouer une écriture réussie.
    return fallback;
  }
}

/** Le rowId créé : la DERNIÈRE valeur numérique positive de `retValues` (AddTable n'en produit pas). */
function rowIdOf(response: GristApplyResponse): number | undefined {
  const values = response && response.retValues ? response.retValues : [];
  for (let i = values.length - 1; i >= 0; i--) {
    const value = values[i];
    if (typeof value === "number" && Number.isInteger(value) && value > 0) return value;
  }
  return undefined;
}

/**
 * Crée une interface (nouvelle ligne). Crée la table au besoin, uniquement
 * avec le consentement de la personne.
 *
 * **Un seul lot** pour tout l'enregistrement : `AddTable` (si la table
 * n'existe pas encore) + `AddRecord` +, si `estParDefaut`, la remise à faux
 * des autres modèles par défaut — dans le MÊME `applyUserActions`.
 */
export async function createInterface(
  docApi: InterfacesWriteDocApi,
  input: InterfaceWriteInput,
  options?: { readonly guardOptions?: DslGuardOptions }
): Promise<InterfaceWriteResult> {
  // La garde AVANT tout le reste : un DSL refusé ne déclenche même pas la
  // question de consentement.
  const guard = validateDslJson(input.dslJson, options && options.guardOptions);
  if (!guard.ok) {
    return { status: "dsl-rejected", message: guard.message, path: guard.path };
  }

  // Règles d'écriture : même exigence, même moment — avant toute I/O.
  const actionsGuard = validateActionsJson(input.actionsJson);
  if (!actionsGuard.ok) {
    return { status: "actions-rejected", message: actionsGuard.message, path: actionsGuard.path };
  }

  const planned = await planInterfacesTable(docApi);
  if ("status" in planned) return planned;

  /*
    ⚠️ P8 — deux cas distincts :
      - le lot crée la table : `AddTable` porte DÉJÀ la colonne `Actions` ;
      - la table existe : il faut s'assurer que la colonne est là, sinon
        `AddRecord` échouerait sur une colonne inconnue.
  */
  if (input.actionsJson !== undefined && !planned.addTable) {
    const ensured = await ensureActionsColumn(docApi);
    if (!ensured.ok) return { status: "access-error", detail: ensured.detail };
  }

  const existing = await readInterfacesOrNull(docApi, options);
  if ("status" in existing) return existing;
  // Table absente à la lecture : le lot qui suit crée la table ET la ligne —
  // il n'y a donc aucun modèle par défaut déjà stocké à remettre à faux.
  const currentRows: readonly PersistedInterface[] = existing.missing ? [] : existing.interfaces;

  const actions: GristAction[] = [];
  if (planned.addTable) actions.push(planned.addTable);
  actions.push(["AddRecord", INTERFACES_TABLE, null, {
    ...rowColumns(input),
    EstParDefaut: input.estParDefaut,
  }]);
  if (input.estParDefaut) {
    // Un seul modèle par défaut : les autres repassent à faux DANS LE MÊME LOT.
    currentRows.forEach((row) => {
      if (row.estParDefaut) actions.push(["UpdateRecord", INTERFACES_TABLE, row.id, { EstParDefaut: false }]);
    });
  }

  let response: GristApplyResponse;
  try {
    response = await docApi.applyUserActions(actions);
  } catch (error) {
    return accessErrorOf(error);
  }
  const newId = rowIdOf(response);
  if (newId === undefined) {
    // Réponse inattendue : ne rien annoncer comme créé (l'écriture a pu
    // s'appliquer côté Grist — c'est une perte de trace assumée, pas un
    // succès inventé).
    return { status: "unexpected-response", detail: "AddRecord sans rowId dans retValues" };
  }

  const dateModif = await readBackDateModif(docApi, newId, null);
  return { status: "created", tableCreated: Boolean(planned.addTable), id: newId, dateModif };
}

/**
 * Met à jour une interface existante. La table doit déjà exister : un save
 * ne crée JAMAIS la table en silence.
 *
 * Un seul lot : `UpdateRecord` (+, si `estParDefaut`, la remise à faux des
 * autres modèles par défaut, dans le MÊME `applyUserActions`).
 */
export async function saveInterface(
  docApi: InterfacesWriteDocApi,
  id: number,
  input: InterfaceWriteInput,
  options?: {
    readonly guardOptions?: DslGuardOptions;
    /**
     * ⚠️ P6.B — `DateModif` lu au chargement (ou après la dernière
     * sauvegarde). Si la ligne a changé depuis, l'écriture est REFUSÉE
     * (`problem: conflict`) : on n'écrase pas silencieusement le travail d'un
     * autre utilisateur.
     *
     * `undefined` ou `null` : pas de vérification (compatibilité ascendante —
     * l'appelant ne connaît pas la date).
     */
    readonly expectedDateModif?: string | number | null;
    /** Écriture forcée après un conflit accepté par la personne. */
    readonly force?: boolean;
  }
): Promise<InterfaceWriteResult> {
  const guard = validateDslJson(input.dslJson, options && options.guardOptions);
  if (!guard.ok) {
    return { status: "dsl-rejected", message: guard.message, path: guard.path };
  }

  const actionsGuard = validateActionsJson(input.actionsJson);
  if (!actionsGuard.ok) {
    return { status: "actions-rejected", message: actionsGuard.message, path: actionsGuard.path };
  }

  const existing = await readInterfacesOrNull(docApi, options);
  if ("status" in existing) return existing;
  if (existing.missing) {
    // Pas de création silencieuse de table sur un enregistrement : la voie
    // de création est explicite (createInterface, avec consentement).
    return { status: "table-missing" };
  }

  const target = existing.interfaces.find((row) => row.id === id);
  if (!target) {
    return { status: "row-missing", id };
  }

  /*
    ⚠️ P8 — même logique qu'à la création, sauf que la table existe toujours
    ici (un save ne la crée jamais) : la colonne doit être assurée dès que
    l'appelant parle d'écriture.
  */
  if (input.actionsJson !== undefined) {
    const ensured = await ensureActionsColumn(docApi);
    if (!ensured.ok) return { status: "access-error", detail: ensured.detail };
  }

  /*
    ⚠️ P6.B — CONFLIT : la ligne a-t-elle changé depuis notre lecture ?

    La comparaison porte sur le `DateModif` RELU par le même canal des deux
    côtés (`fetchTable` → `loadInterfaces` / `readBackDateModif`). On compare
    de façon tolérante (secondes Grist vs ISO) via `sameDateModif`.

    ⚠️ On n'écrit RIEN en cas de conflit : la ligne stockée reste intacte, le
    travail local reste en mémoire, et l'appelant décide (écraser / recharger /
    annuler). `force` n'est posé qu'après un choix explicite.
  */
  const expected = options?.expectedDateModif;
  if (
    options?.force !== true &&
    expected !== undefined &&
    expected !== null &&
    !sameDateModif(target.dateModif, expected)
  ) {
    return { status: "conflict", id, currentDateModif: target.dateModif };
  }

  const actions: GristAction[] = [["UpdateRecord", INTERFACES_TABLE, id, {
    ...rowColumns(input),
    EstParDefaut: input.estParDefaut,
  }]];
  if (input.estParDefaut) {
    existing.interfaces.forEach((row) => {
      if (row.estParDefaut && row.id !== id) {
        actions.push(["UpdateRecord", INTERFACES_TABLE, row.id, { EstParDefaut: false }]);
      }
    });
  }

  let response: GristApplyResponse;
  try {
    response = await docApi.applyUserActions(actions);
  } catch (error) {
    return accessErrorOf(error);
  }
  if (!response || typeof response !== "object") {
    return { status: "unexpected-response", detail: "réponse d'UpdateRecord non objet" };
  }

  const sentAt = new Date().toISOString();
  const dateModif = await readBackDateModif(docApi, id, sentAt);
  return { status: "saved", id, dateModif };
}

/**
 * ⚠️ P6.B — SUPPRIME une interface (une ligne).
 *
 * - Table absente → `table-missing` ; ligne absente → `row-missing`.
 * - **Une seule action** `RemoveRecord`, jamais un lot ambigu.
 * - La lecture des lignes se fait SANS la garde (`readRawRows`) : une ligne
 *   dont le DSL est refusé reste **supprimable**, sinon elle serait
 *   insupprimable depuis l'UI.
 * - Si la ligne supprimée était le modèle par défaut, aucune autre ne le
 *   devient automatiquement : le sélecteur affiche simplement l'absence
 *   d'étoile. Promouvoir silencieusement une autre interface changerait un
 *   choix que la personne n'a pas fait.
 */
export async function deleteInterface(
  docApi: InterfacesWriteDocApi,
  id: number
): Promise<InterfaceWriteResult> {
  const raw = await readRawRows(docApi);
  if ("status" in raw) return raw;
  if (raw.missing) return { status: "table-missing" };
  if (!raw.ids.includes(id)) return { status: "row-missing", id };

  try {
    await docApi.applyUserActions([["RemoveRecord", INTERFACES_TABLE, id]]);
  } catch (error) {
    return accessErrorOf(error);
  }
  return { status: "deleted", id };
}

/**
 * ⚠️ P6.B — DÉFINIT l'interface « par défaut ».
 *
 * Un seul lot : la cible passe à vrai et **toutes les autres** à faux, dans le
 * même `applyUserActions` (un seul modèle par défaut, atomique).
 *
 * ⚠️ `DateModif` n'est PAS modifié : choisir un défaut ne change pas le
 * contenu de l'interface. Un conflit de sauvegarde ne doit donc pas être
 * déclenché par ce changement.
 *
 * ⚠️ Lecture SANS la garde (comme la suppression) : une ligne au DSL refusé
 * peut rester « défaut » ou cesser de l'être.
 */
export async function setDefaultInterface(
  docApi: InterfacesWriteDocApi,
  id: number
): Promise<InterfaceWriteResult> {
  const raw = await readRawRows(docApi);
  if ("status" in raw) return raw;
  if (raw.missing) return { status: "table-missing" };
  if (!raw.ids.includes(id)) return { status: "row-missing", id };

  const flags = raw.columns.EstParDefaut ?? [];
  const actions: GristAction[] = [
    ["UpdateRecord", INTERFACES_TABLE, id, { EstParDefaut: true }],
  ];
  raw.ids.forEach((otherId, index) => {
    if (otherId !== id && flags[index] === true) {
      actions.push(["UpdateRecord", INTERFACES_TABLE, otherId, { EstParDefaut: false }]);
    }
  });

  try {
    await docApi.applyUserActions(actions);
  } catch (error) {
    return accessErrorOf(error);
  }
  return { status: "default-set", id };
}
