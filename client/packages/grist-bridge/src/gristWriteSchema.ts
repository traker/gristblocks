/**
 * GristBlocks — P8 / tranche A : schéma de la configuration d'ÉCRITURE.
 *
 * ## Pourquoi la configuration est HORS du DSL
 *
 * Le DSL reste sans capacité d'écriture : il ne peut qu'**émettre un nom
 * d'événement** (`triggerHostEvent`). La traduction « événement → table +
 * colonnes » est une déclaration de l'**interface**, stockée à côté du DSL
 * (colonne `Actions` de `Gristblocks_Interfaces`, tranche C).
 *
 * Conséquence directe : un DSL importé depuis une source hostile ne peut pas
 * écrire une colonne qu'il aurait choisie — au pire il émet un nom inconnu, qui
 * ne fait rien. C'est le cœur du modèle de sécurité.
 *
 * ## Ce module est PUR
 *
 * Aucun import Lowcoder, aucune I/O, aucune évaluation. Il valide une **forme**
 * et ne prétend rien sur l'**existence** (ni la table, ni la colonne, ni le
 * composant) : c'est l'exécution qui le dira. Même doctrine que
 * `querySchema.isPlausibleTableName` (`querySchema.ts:151-172`).
 *
 * ## Périmètre v1 — `update` et `create` seulement
 *
 * La suppression d'une ligne est **explicitement refusée** ici, avec un message
 * dédié : ce n'est pas un oubli. Ses conséquences (irréversibilité côté widget,
 * confirmation renforcée, choix de la ligne) méritent leur propre lot.
 */
/*
  ⚠️ P8 / C1 — la table interne vit dans `internalTables.ts`, une FEUILLE sans
  dépendance. L'importer depuis `interfacesStore` créerait un cycle
  (`interfacesStore` importe ce schéma pour décoder la colonne `Actions`) :
  l'initialisation dépendrait alors de l'ordre de chargement.
*/
import { isInternalTableName } from "./internalTables";
import { isPlausibleIdentifier } from "./identifiers";
import { isPlausibleTableName } from "./querySchema";

/** Préfixe reconnaissable d'un refus d'écriture (relais d'erreur, tranche B). */
export const WRITE_ERROR_PREFIX = "[Écriture refusée]";

/** Nombre maximal d'événements déclarés sur une interface. */
export const MAX_WRITE_EVENTS = 20;

/** Nombre maximal de colonnes écrites par un événement. */
export const MAX_WRITE_FIELDS = 50;


/** Longueur maximale d'un nom de colonne ou de composant — même borne que les tables. */
export const MAX_WRITE_NAME_LENGTH = 200;

/** Opérations supportées en v1. */
export type WriteOperation = "update" | "create";

/** D'où vient le rowId à mettre à jour. */
export type WriteRecordSource =
  | { readonly kind: "selectedRecord" }
  | { readonly kind: "row"; readonly query: string };

/** Transformations de valeur autorisées (v1). */
export type WriteTransform = {
  readonly type: "booleanFromLabels";
  readonly trueLabel: string;
  readonly falseLabel: string;
};

/** Liaison colonne Grist ← propriété d'un composant. */
export type WriteField = {
  readonly component: string;
  readonly property: "value";
  readonly transform?: WriteTransform;
};

/** Un événement d'écriture, tel que déclaré par l'auteur de l'interface. */
export type WriteEvent = {
  readonly table: string;
  readonly operation: WriteOperation;
  /** Absent pour `create` (la ligne n'existe pas encore). */
  readonly record?: WriteRecordSource;
  readonly fields: Readonly<Record<string, WriteField>>;
  /** Normalisé à `true` par défaut : l'absence de clé ne désactive rien. */
  readonly confirm: boolean;
};

/** Configuration complète d'une interface. */
export type GristWriteConfig = {
  readonly events: Readonly<Record<string, WriteEvent>>;
};

/** Configuration vide — aucune écriture possible. */
export const EMPTY_WRITE_CONFIG: GristWriteConfig = Object.freeze({
  events: Object.freeze({}),
});

/**
 * Refus typé d'une configuration d'écriture.
 *
 * Le `path` désigne l'endroit fautif (`events.saveProject.fields.ndevis`), comme
 * `DslGuardError` le fait pour le DSL : un refus doit être localisable.
 */
export class GristWriteError extends Error {
  constructor(message: string, readonly path: string) {
    super(`${WRITE_ERROR_PREFIX} ${message} (${path})`);
    this.name = "GristWriteError";
  }
}

/** Vrai si la valeur est un objet « simple » (ni tableau, ni null, ni classe). */
function isPlainObject(value: unknown): value is Record<string, unknown> {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value)
  );
}

function fail(message: string, path: string): never {
  throw new GristWriteError(message, path);
}

/**
 * Vrai si la chaîne peut désigner une colonne / un composant.
 *
 * Mêmes règles que pour une table : non vide, pas d'interpolation, bornée.
 * Aucune restriction de caractères — Grist autorise espaces et accents.
 */
export function isPlausibleWriteName(value: unknown): boolean {
  if (typeof value !== "string") return false;
  const trimmed = value.trim();
  if (trimmed.length === 0) return false;
  if (trimmed.length > MAX_WRITE_NAME_LENGTH) return false;
  if (trimmed.includes("{{") || trimmed.includes("}}")) return false;
  return true;
}

/*
  ⚠️ La forme d'un nom est définie dans `identifiers.ts`, feuille partagée
  avec `onEventGuard` : la MÊME règle doit s'appliquer à la déclaration et au
  DSL, sinon un nom accepté ici serait refusé là — et l'événement ne
  déclencherait jamais rien, sans message.
*/

/** Vrai si le nom peut désigner une Query (référence de ligne). */
export function isPlausibleQueryName(value: unknown): boolean {
  return isPlausibleIdentifier(value);
}

/** Vrai si le nom peut désigner un événement d'écriture déclaré. */
export function isPlausibleEventName(value: unknown): boolean {
  return isPlausibleIdentifier(value);
}

function parseRecordSource(
  raw: unknown,
  path: string
): WriteRecordSource {
  if (!isPlainObject(raw)) fail("source d'enregistrement invalide", path);

  const unknownKeys = Object.keys(raw).filter((key) => key !== "kind" && key !== "query");
  if (unknownKeys.length > 0) {
    fail(`clé de source inconnue : « ${unknownKeys[0]} »`, path);
  }

  const kind = raw.kind;
  if (kind === "selectedRecord") {
    if (raw.query !== undefined) {
      fail("« query » n'a pas de sens pour selectedRecord", `${path}.query`);
    }
    return { kind: "selectedRecord" };
  }
  if (kind === "row") {
    if (!isPlausibleQueryName(raw.query)) {
      fail("nom de Query invalide", `${path}.query`);
    }
    return { kind: "row", query: raw.query as string };
  }
  fail(`source d'enregistrement inconnue : ${JSON.stringify(kind)}`, `${path}.kind`);
}

function parseTransform(raw: unknown, path: string): WriteTransform {
  if (!isPlainObject(raw)) fail("transformation invalide", path);

  const unknownKeys = Object.keys(raw).filter(
    (key) => key !== "type" && key !== "trueLabel" && key !== "falseLabel"
  );
  if (unknownKeys.length > 0) {
    fail(`clé de transformation inconnue : « ${unknownKeys[0]} »`, path);
  }

  if (raw.type !== "booleanFromLabels") {
    fail(
      `transformation inconnue : ${JSON.stringify(raw.type)} (supportée : booleanFromLabels)`,
      `${path}.type`
    );
  }

  const trueLabel = raw.trueLabel;
  const falseLabel = raw.falseLabel;
  if (typeof trueLabel !== "string" || trueLabel.trim().length === 0) {
    fail("libellé « vrai » manquant", `${path}.trueLabel`);
  }
  if (typeof falseLabel !== "string" || falseLabel.trim().length === 0) {
    fail("libellé « faux » manquant", `${path}.falseLabel`);
  }
  if (trueLabel === falseLabel) {
    fail("les deux libellés sont identiques : la conversion serait ambiguë", path);
  }

  return { type: "booleanFromLabels", trueLabel, falseLabel };
}

function parseField(raw: unknown, path: string): WriteField {
  if (!isPlainObject(raw)) fail("liaison de champ invalide", path);

  const unknownKeys = Object.keys(raw).filter(
    (key) => key !== "component" && key !== "property" && key !== "transform"
  );
  if (unknownKeys.length > 0) {
    fail(`clé de liaison inconnue : « ${unknownKeys[0]} »`, path);
  }

  if (!isPlausibleWriteName(raw.component)) {
    fail("nom de composant invalide", `${path}.component`);
  }

  /*
    ⚠️ `property` est FERMÉ à `"value"` en v1.

    Ouvrir les autres propriétés exposerait, sans revue, tout ce qu'un composant
    expose (options, libellés, états internes) à une écriture Grist. Le champ
    `value` est le seul dont la sémantique « valeur saisie » est garantie sur
    tous les composants de saisie.
  */
  if (raw.property !== "value") {
    fail(
      `propriété non supportée : ${JSON.stringify(raw.property)} (seule valeur acceptée : "value")`,
      `${path}.property`
    );
  }

  const transform = raw.transform === undefined ? undefined : parseTransform(raw.transform, `${path}.transform`);
  return transform
    ? { component: raw.component as string, property: "value", transform }
    : { component: raw.component as string, property: "value" };
}

function parseFields(raw: unknown, path: string): Readonly<Record<string, WriteField>> {
  if (!isPlainObject(raw)) fail("« fields » doit être un objet", path);

  const columns = Object.keys(raw);
  if (columns.length === 0) fail("aucune colonne à écrire", path);
  if (columns.length > MAX_WRITE_FIELDS) {
    fail(`trop de colonnes (${columns.length} > ${MAX_WRITE_FIELDS})`, path);
  }

  const fields: Record<string, WriteField> = {};
  for (const column of columns) {
    if (!isPlausibleWriteName(column)) {
      fail(`nom de colonne invalide : « ${column} »`, `${path}.${column}`);
    }
    fields[column] = parseField(raw[column], `${path}.${column}`);
  }
  return Object.freeze(fields);
}

function parseWriteEvent(raw: unknown, path: string): WriteEvent {
  if (!isPlainObject(raw)) fail("événement invalide", path);

  const allowed = new Set(["table", "operation", "record", "fields", "confirm"]);
  const unknownKeys = Object.keys(raw).filter((key) => !allowed.has(key));
  if (unknownKeys.length > 0) {
    fail(`clé de règle inconnue : « ${unknownKeys[0]} »`, path);
  }

  // --- table ---------------------------------------------------------------
  if (!isPlausibleTableName(raw.table)) {
    fail("nom de table invalide", `${path}.table`);
  }
  if (isInternalTableName(raw.table)) {
    /*
      ⚠️ La table interne du widget (`Gristblocks_Interfaces`) contient le DSL de
      TOUTES les interfaces. Une règle d'écriture qui la cible permettrait à un
      auteur — ou à un import — de réécrire les interfaces elles-mêmes. Refus
      explicite : c'est la première consommation réelle du garde de table
      interne (état des lieux §9.1, risque 3).
    */
    fail(
      `la table interne « ${String(raw.table)} » n'est pas une cible d'écriture`,
      `${path}.table`
    );
  }

  // --- opération -----------------------------------------------------------
  const operation = raw.operation;
  if (operation === "delete") {
    fail(
      "la suppression n'est pas supportée (v1 : update et create seulement)",
      `${path}.operation`
    );
  }
  if (operation !== "update" && operation !== "create") {
    fail(
      `opération inconnue : ${JSON.stringify(operation)} (update | create)`,
      `${path}.operation`
    );
  }

  // --- source d'enregistrement --------------------------------------------
  let record: WriteRecordSource | undefined;
  if (operation === "update") {
    if (raw.record === undefined) {
      fail("« record » est obligatoire pour une mise à jour", `${path}.record`);
    }
    record = parseRecordSource(raw.record, `${path}.record`);
  } else if (raw.record !== undefined) {
    fail("« record » n'a pas de sens pour une création", `${path}.record`);
  }

  // --- champs --------------------------------------------------------------
  const fields = parseFields(raw.fields, `${path}.fields`);

  // --- confirmation --------------------------------------------------------
  if (raw.confirm !== undefined && typeof raw.confirm !== "boolean") {
    fail("« confirm » doit être un booléen", `${path}.confirm`);
  }

  return {
    table: raw.table as string,
    operation,
    ...(record ? { record } : {}),
    fields,
    confirm: raw.confirm !== false,
  };
}

/**
 * Valide et NORMALISE une configuration d'écriture.
 *
 * - `null` / `undefined` / `{}` → configuration **vide** (aucune écriture) ;
 * - toute autre forme invalide → `GristWriteError`.
 *
 * ⚠️ Ne corrige JAMAIS l'entrée : une configuration douteuse est refusée, pas
 * réparée. C'est la doctrine de tout ce dossier (cf. `dslGuard`,
 * `interfacesStore`).
 */
export function parseGristWriteConfig(value: unknown): GristWriteConfig {
  if (value === null || value === undefined) return EMPTY_WRITE_CONFIG;

  if (!isPlainObject(value)) fail("configuration invalide (objet attendu)", "config");

  const unknownRootKeys = Object.keys(value).filter((key) => key !== "events");
  if (unknownRootKeys.length > 0) {
    fail(`clé racine inconnue : « ${unknownRootKeys[0]} »`, "config");
  }

  if (value.events === undefined) return EMPTY_WRITE_CONFIG;
  if (!isPlainObject(value.events)) fail("« events » doit être un objet", "config.events");

  const names = Object.keys(value.events);
  if (names.length > MAX_WRITE_EVENTS) {
    fail(`trop de règles (${names.length} > ${MAX_WRITE_EVENTS})`, "config.events");
  }

  const events: Record<string, WriteEvent> = {};
  for (const name of names) {
    if (!isPlausibleEventName(name)) {
      fail(
        `nom de règle invalide : « ${name} » (lettres, chiffres, « _ », sans espace)`,
        `config.events.${name}`
      );
    }
    events[name] = parseWriteEvent(value.events[name], `config.events.${name}`);
  }

  return Object.freeze({ events: Object.freeze(events) });
}

/**
 * Variante « garde » : valide et jette, sans rendre la configuration.
 *
 * Utilisée aux entrées qui n'ont rien à faire du résultat (chargement, import,
 * sauvegarde) — même forme que `assertDslAllowed`.
 */
export function assertGristWritesAllowed(value: unknown): void {
  parseGristWriteConfig(value);
}

/** Vrai si la configuration déclare au moins un événement. */
export function hasWriteEvents(config: GristWriteConfig): boolean {
  return Object.keys(config.events).length > 0;
}

/** Noms déclarés, dans l'ordre de déclaration (sources du garde, tranche B). */
export function writeEventNames(config: GristWriteConfig): string[] {
  return Object.keys(config.events);
}
