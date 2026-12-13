/**
 * GristBlocks — P8 / tranche A : exécuteur d'ÉCRITURE (préparation et application).
 *
 * ## Rôle
 *
 * Traduire un **nom de règle** + l'état courant des composants en une action
 * Grist (`UpdateRecord` / `AddRecord`) — puis l'appliquer.
 *
 * ## ⚠️ `prepareWrite` ne fait AUCUNE I/O
 *
 * C'est la décision structurante de ce module : lire les valeurs, transformer,
 * coercer et construire l'action sont des opérations **pures**, donc testables
 * sans navigateur ni SDK. `applyWrite` est la seule fonction qui parle réseau,
 * et elle ne fait qu'une chose : `docApi.applyUserActions`.
 *
 * ## Ce que l'exécuteur ne décide pas
 *
 *   - **qui** déclenche (le connecteur, tranche B) ;
 *   - **quelle** ligne (l'appelant fournit le rowId, déjà résolu) ;
 *   - **si** l'on confirme (la confirmation précède l'appel, tranche B).
 *
 * ## Périmètre v1
 *
 * `update` et `create`. La suppression est refusée dès le schéma
 * (`gristWriteSchema.ts`, opération `delete`).
 *
 * ## Reprise de la génération 1
 *
 * La transformation `booleanFromLabels` reprend celle de
 * `gristblocks/writeBindings.ts:27-40`, et la construction d'action celle de
 * `gristblocks/recordActions.ts:8-26`. Ces deux fichiers orphelins seront
 * supprimés avec la génération 1 (tranche C) : ce module en devient le
 * propriétaire unique.
 */
import type { CompReadResult } from "./compRead";
import {
  GristWriteConfig,
  WriteEvent,
  WriteOperation,
  WriteTransform,
} from "./gristWriteSchema";

/** Dépendances injectées — aucune trace du SDK Grist dans `prepareWrite`. */
export type WriteDeps = {
  /** Lecture d'une valeur de composant (voir `compRead.readCompValue`). */
  readValue(component: string, property: string): CompReadResult;
  /** Type déclaré d'une colonne, si les métadonnées sont disponibles. */
  columnType?(table: string, column: string): string | undefined;
};

/** Action Grist produite par la préparation. */
export type GristWriteAction =
  | ["UpdateRecord", string, number, Record<string, unknown>]
  | ["AddRecord", string, null, Record<string, unknown>];

/** Écriture prête à être appliquée. */
export type PreparedWrite = {
  readonly status: "ok";
  readonly table: string;
  readonly operation: WriteOperation;
  /** `null` pour une création. */
  readonly recordId: number | null;
  readonly fields: Readonly<Record<string, unknown>>;
};

/** Refus de préparation — jamais une exception. */
export type PrepareFailure =
  | {
      readonly status: "refused";
      readonly reason: "unknown-event" | "invalid-record" | "invalid-config";
      readonly detail: string;
    }
  | {
      readonly status: "unresolved";
      readonly component: string;
      readonly property: string;
      readonly detail: string;
    }
  | {
      readonly status: "invalid-value";
      readonly column: string;
      readonly detail: string;
    };

export type PrepareResult = PreparedWrite | PrepareFailure;

// ---------------------------------------------------------------------------
// Transformation et coercition
// ---------------------------------------------------------------------------

/**
 * Applique la transformation déclarée, si elle existe.
 *
 * ⚠️ Une valeur hors des deux libellés est un **refus explicite**, jamais un
 * repli silencieux. `writeBindings.ts:37-39` faisait déjà ce choix (« valeur
 * booléenne invalide ») ; le conserver évite d'écrire `false` là où l'utilisateur
 * n'a rien choisi.
 */
export function applyWriteTransform(
  value: unknown,
  transform: WriteTransform
): { ok: true; value: unknown } | { ok: false; detail: string } {
  switch (transform.type) {
    case "booleanFromLabels": {
      if (value === transform.trueLabel) return { ok: true, value: true };
      if (value === transform.falseLabel) return { ok: true, value: false };
      return {
        ok: false,
        detail: `valeur ni « ${transform.trueLabel} » ni « ${transform.falseLabel} »`,
      };
    }
  }
}

/** Vrai pour une valeur scalaire écrite telle quelle. */
function isPrimitive(value: unknown): boolean {
  return (
    value === null ||
    typeof value === "string" ||
    typeof value === "number" ||
    typeof value === "boolean"
  );
}

/**
 * Convertit une valeur d'interface vers le type de la colonne Grist.
 *
 * ## ⚠️ Doctrine : on ne DEVINE jamais
 *
 * - type **connu** ⇒ conversion explicite, ou refus ;
 * - type **inconnu** (métadonnées absentes) ⇒ la valeur scalaire passe **telle
 *   quelle** et Grist tranche ; une valeur complexe est **refusée**, car on ne
 *   saurait pas la sérialiser sans deviner.
 *
 * C'est la même discipline que `gristColumnTypes.normalizeGristRow`
 * (`gristTypes.ts:117-151`) dans l'autre sens.
 *
 * ## `undefined` → `null`
 *
 * Une propriété lue mais indéfinie vaut « cellule vide », pas « ne rien faire » :
 * c'est la convention déjà posée par `normalizeGristRow` (`undefined` → `null`).
 */
export function coerceWriteValue(
  columnType: string | undefined,
  value: unknown
): { ok: true; value: unknown } | { ok: false; detail: string } {
  if (value === undefined) return { ok: true, value: null };

  const type = typeof columnType === "string" ? columnType : "";

  // --- types explicitement hors périmètre ---------------------------------
  if (type === "Attachments") {
    return { ok: false, detail: "colonne Attachments (écriture non supportée en v1)" };
  }
  if (type.startsWith("RefList:") || type === "ChoiceList") {
    return { ok: false, detail: `${type} (liste : écriture non supportée en v1)` };
  }

  // --- booléen -------------------------------------------------------------
  if (type === "Bool") {
    if (typeof value === "boolean") return { ok: true, value };
    if (value === "true") return { ok: true, value: true };
    if (value === "false") return { ok: true, value: false };
    return {
      ok: false,
      detail: "valeur non booléenne (déclarez une transformation booleanFromLabels)",
    };
  }

  // --- numérique -----------------------------------------------------------
  if (type === "Numeric" || type === "Int") {
    if (typeof value === "number") {
      return Number.isFinite(value)
        ? { ok: true, value }
        : { ok: false, detail: "nombre non fini" };
    }
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed === "") return { ok: true, value: null };
      const parsed = Number(trimmed);
      if (!Number.isFinite(parsed)) {
        return { ok: false, detail: `« ${trimmed} » n'est pas un nombre` };
      }
      if (type === "Int" && !Number.isInteger(parsed)) {
        return { ok: false, detail: `« ${trimmed} » n'est pas un entier` };
      }
      return { ok: true, value: parsed };
    }
    return { ok: false, detail: "valeur numérique attendue" };
  }

  // --- référence -----------------------------------------------------------
  if (type.startsWith("Ref:")) {
    if (typeof value === "number" && Number.isInteger(value) && value > 0) {
      return { ok: true, value };
    }
    if (typeof value === "string") {
      const parsed = Number(value.trim());
      if (Number.isInteger(parsed) && parsed > 0) return { ok: true, value: parsed };
    }
    /*
      ⚠️ v1 : un rowId ENTIER uniquement. Une référence doit être choisie dans
      l'interface d'origine ; accepter un libellé obligerait à résoudre la table
      liée au moment de l'écriture — et à écrire un mauvais id en cas d'ambiguïté.
    */
    return { ok: false, detail: "rowId entier attendu (référence par libellé non supportée en v1)" };
  }

  // --- date ----------------------------------------------------------------
  if (type === "Date" || type === "DateTime") {
    if (typeof value === "string") {
      const trimmed = value.trim();
      if (trimmed === "") return { ok: true, value: null };
      return { ok: true, value: trimmed };
    }
    if (typeof value === "number" && Number.isFinite(value)) {
      return { ok: true, value };
    }
    return { ok: false, detail: "date ISO ou horodatage attendu" };
  }

  // --- texte / choix -------------------------------------------------------
  if (!isPrimitive(value)) {
    return {
      ok: false,
      detail:
        type === ""
          ? "type de colonne inconnu : valeur complexe refusée"
          : `${type} : valeur complexe refusée`,
    };
  }

  if (value === null) return { ok: true, value: null };

  /*
    ⚠️ Type CONNU et textuel ⇒ conversion explicite en chaîne.
    Type INCONNU (`""`) ou non contraint ⇒ la valeur passe TELLE QUELLE.

    Pourquoi cette différence : convertir `5` en `"5"` sur une colonne numérique
    dont on ignore le type ferait écrire du texte dans un nombre. Ne rien
    convertir laisse Grist appliquer sa propre règle — et échouer proprement.
  */
  if (type === "Text" || type === "Choice") {
    return { ok: true, value: String(value) };
  }
  return { ok: true, value };
}

// ---------------------------------------------------------------------------
// Préparation
// ---------------------------------------------------------------------------

/**
 * Prépare une écriture à partir de l'événement et de l'état des composants.
 *
 * Rend un `PreparedWrite` (prêt pour `applyWrite`) ou un `PrepareFailure`
 * explicable à l'utilisateur. **Aucune exception**, aucun I/O.
 *
 * @param config     configuration validée de l'interface
 * @param eventName  nom émis par le DSL (`triggerHostEvent`)
 * @param recordId   rowId à mettre à jour ; ignoré pour une création
 * @param deps       lecture des valeurs + types de colonnes
 */
export function prepareWrite(
  config: GristWriteConfig,
  eventName: string,
  recordId: number | null,
  deps: WriteDeps
): PrepareResult {
  if (typeof eventName !== "string" || eventName.length === 0) {
    return { status: "refused", reason: "invalid-config", detail: "nom de règle vide" };
  }

  const event: WriteEvent | undefined = Object.prototype.hasOwnProperty.call(
    config.events,
    eventName
  )
    ? config.events[eventName]
    : undefined;
  if (!event) {
    return {
      status: "refused",
      reason: "unknown-event",
      detail: `aucune règle d'écriture pour « ${eventName} »`,
    };
  }

  // --- identité de la ligne ------------------------------------------------
  let targetId: number | null = null;
  if (event.operation === "update") {
    if (recordId === null || !Number.isInteger(recordId) || recordId <= 0) {
      return {
        status: "refused",
        reason: "invalid-record",
        detail: "aucune ligne sélectionnée (rowId entier positif attendu)",
      };
    }
    targetId = recordId;
  }

  // --- champs --------------------------------------------------------------
  const fields: Record<string, unknown> = {};
  for (const column of Object.keys(event.fields)) {
    const field = event.fields[column];

    const read = deps.readValue(field.component, field.property);
    if (!read.ok) {
      return {
        status: "unresolved",
        component: field.component,
        property: field.property,
        detail: read.reason,
      };
    }

    let value: unknown = read.value;
    if (field.transform) {
      const transformed = applyWriteTransform(value, field.transform);
      if (!transformed.ok) {
        return { status: "invalid-value", column, detail: transformed.detail };
      }
      value = transformed.value;
    }

    const type = deps.columnType?.(event.table, column);
    const coerced = coerceWriteValue(type, value);
    if (!coerced.ok) {
      return { status: "invalid-value", column, detail: coerced.detail };
    }
    fields[column] = coerced.value;
  }

  return {
    status: "ok",
    table: event.table,
    operation: event.operation,
    recordId: targetId,
    fields: Object.freeze(fields),
  };
}

/** Construit l'action Grist correspondant à une écriture préparée. */
export function buildGristAction(prepared: PreparedWrite): GristWriteAction {
  if (prepared.operation === "update") {
    // `recordId` est garanti entier > 0 : `prepareWrite` refuse le contraire.
    return ["UpdateRecord", prepared.table, prepared.recordId as number, { ...prepared.fields }];
  }
  return ["AddRecord", prepared.table, null, { ...prepared.fields }];
}

// ---------------------------------------------------------------------------
// Application
// ---------------------------------------------------------------------------

/** API minimale attendue du document Grist. */
export type WriteDocApi = {
  applyUserActions(actions: readonly GristWriteAction[]): Promise<unknown>;
};

/** Résultat d'une application. */
export type ApplyResult =
  | { readonly status: "ok"; readonly recordId: number | null; readonly retValues: unknown }
  | {
      readonly status: "no-access" | "invalid-column" | "record-missing" | "unexpected";
      readonly detail: string;
    };

/**
 * Extrait le rowId créé d'une réponse `AddRecord`.
 *
 * ⚠️ Heuristique assumée, identique à celle de `interfacesWrite.rowIdOf`
 * (`interfacesWrite.ts:428-435`) : `retValues` n'a pas de contrat public stable,
 * et la valeur utile est le dernier entier positif. Elle n'est utilisée que pour
 * l'affichage — une erreur ici ne corrompt aucune donnée.
 */
export function createdRowId(retValues: unknown): number | null {
  if (!Array.isArray(retValues)) return null;
  for (let index = retValues.length - 1; index >= 0; index -= 1) {
    const candidate = retValues[index];
    if (typeof candidate === "number" && Number.isInteger(candidate) && candidate > 0) {
      return candidate;
    }
  }
  return null;
}

/**
 * Classe une erreur d'écriture Grist.
 *
 * ⚠️ **Heuristique sur le message**, assumée et documentée : le SDK ne fournit
 * pas de code d'erreur stable. On ne devine que la CLASSE (pour choisir la
 * phrase affichée) ; le message brut est toujours conservé dans `detail`.
 */
export function classifyWriteError(error: unknown): Exclude<ApplyResult, { status: "ok" }>["status"] {
  const message = (
    error instanceof Error ? error.message : typeof error === "string" ? error : ""
  ).toLowerCase();

  if (
    message.includes("access") ||
    message.includes("permission") ||
    message.includes("denied") ||
    message.includes("forbidden") ||
    message.includes("403")
  ) {
    return "no-access";
  }
  if (message.includes("column") || message.includes("field") || message.includes("invalid col")) {
    return "invalid-column";
  }
  if (
    (message.includes("row") || message.includes("record")) &&
    (message.includes("not found") || message.includes("missing") || message.includes("invalid"))
  ) {
    return "record-missing";
  }
  return "unexpected";
}

/** Message d'erreur exploitable, borné en longueur. */
function detailOf(error: unknown): string {
  const raw = error instanceof Error ? error.message : String(error);
  return raw.length > 300 ? `${raw.slice(0, 300)}…` : raw;
}

/**
 * Applique une écriture préparée — **le seul point d'I/O de ce module**.
 *
 * Un seul lot `applyUserActions` : Grist est transactionnel, donc une écriture
 * est appliquée entièrement ou pas du tout. Ne lève jamais.
 */
export async function applyWrite(
  docApi: WriteDocApi | null | undefined,
  prepared: PreparedWrite
): Promise<ApplyResult> {
  if (!docApi || typeof docApi.applyUserActions !== "function") {
    return { status: "unexpected", detail: "API d'écriture Grist indisponible" };
  }

  let response: unknown;
  try {
    response = await docApi.applyUserActions([buildGristAction(prepared)]);
  } catch (error) {
    return { status: classifyWriteError(error), detail: detailOf(error) };
  }

  return {
    status: "ok",
    recordId:
      prepared.operation === "update"
        ? prepared.recordId
        : createdRowId(response),
    retValues: response,
  };
}

// ---------------------------------------------------------------------------
// Anti-double-soumission
// ---------------------------------------------------------------------------

/** Verrou logique : une écriture identique ne part pas deux fois. */
export type WriteGate = {
  tryAcquire(key: string): boolean;
  release(key: string): void;
  size(): number;
};

/**
 * Crée un verrou en mémoire, indexé par une clé d'écriture.
 *
 * ⚠️ Ce verrou ne couvre QUE la fenêtre d'un appel : il empêche un double clic,
 * jamais un conflit entre deux personnes (Grist ne fournit pas de verrou par
 * ligne — voir spécification §12).
 */
export function createWriteGate(): WriteGate {
  const inFlight = new Set<string>();
  return {
    tryAcquire(key: string): boolean {
      if (inFlight.has(key)) return false;
      inFlight.add(key);
      return true;
    },
    release(key: string): void {
      inFlight.delete(key);
    },
    size(): number {
      return inFlight.size;
    },
  };
}

/** Clé stable d'une écriture (table + ligne + contenu). */
export function writeKey(prepared: PreparedWrite): string {
  const columns = Object.keys(prepared.fields).sort();
  const serialized = columns
    .map((column) => `${column}=${JSON.stringify(prepared.fields[column])}`)
    .join("&");
  return `${prepared.operation}|${prepared.table}|${prepared.recordId ?? "-"}|${serialized}`;
}

// ---------------------------------------------------------------------------
// Diagnostic
// ---------------------------------------------------------------------------

/** Phrase affichable pour un refus de préparation — jamais une valeur de champ. */
export function describePrepareFailure(failure: PrepareFailure): string {
  switch (failure.status) {
    case "refused":
      return failure.detail;
    case "unresolved":
      return `composant « ${failure.component} » illisible (${failure.detail})`;
    case "invalid-value":
      return `colonne « ${failure.column} » : ${failure.detail}`;
  }
}
