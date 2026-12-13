/**
 * GristBlocks — P8 / C2 : modèle d'ÉDITION des règles d'écriture.
 *
 * ## Pourquoi un brouillon distinct de la configuration
 *
 * La configuration persistée (`GristWriteConfig`) est un **objet indexé par nom
 * d'événement** et strictement validé : impossible de la saisir au clavier.
 * Pendant qu'on tape, un nom est vide, un champ manque, deux libellés sont
 * identiques — autant d'états qu'il faut pouvoir **représenter à l'écran**.
 *
 * D'où deux formes, et **deux conversions**, chacune dans un seul sens :
 *
 *     config  ──configToDraft──▶  brouillon        (édition)
 *     brouillon ──draftToConfig──▶ config | refus   (enregistrement)
 *
 * ⚠️ Ce n'est PAS un second modèle de données : la configuration reste la
 * seule source de vérité persistée. Le brouillon est une vue éditable, validée
 * par le MÊME schéma (`gristWriteSchema`) au moment de convertir.
 *
 * ## Ce que ce module ne fait pas
 *
 * Aucune I/O, aucun React, aucune connaissance du Studio : il convertit et
 * valide. Le panneau se contente de l'appeler.
 */
import {
  GristWriteError,
  parseGristWriteConfig,
  type GristWriteConfig,
  type WriteEvent,
  type WriteOperation,
  type WriteRecordSource,
} from "./gristWriteSchema";

/** Nature de la transformation, telle qu'offerte à l'auteur. */
export type TransformDraftKind = "none" | "booleanFromLabels";

/** Une colonne écrite : colonne Grist ← propriété d'un composant. */
export type FieldDraft = {
  readonly column: string;
  readonly component: string;
  readonly transform: TransformDraftKind;
  readonly trueLabel: string;
  readonly falseLabel: string;
};

/** Un événement, tel qu'il est édité (le nom est un champ, pas une clé). */
export type EventDraft = {
  readonly name: string;
  readonly table: string;
  readonly operation: WriteOperation;
  readonly recordKind: WriteRecordSource["kind"];
  /** Utilisé seulement quand `recordKind === "row"`. */
  readonly query: string;
  readonly confirm: boolean;
  readonly fields: readonly FieldDraft[];
};

/** Le brouillon complet. */
export type WriteDraft = {
  readonly events: readonly EventDraft[];
};

/** Brouillon vide : aucune règle. */
export const EMPTY_WRITE_DRAFT: WriteDraft = Object.freeze({ events: [] });

/** Colonne vide, prête à être complétée. */
export function emptyFieldDraft(): FieldDraft {
  return {
    column: "",
    component: "",
    transform: "none",
    trueLabel: "Actif",
    falseLabel: "Inactif",
  };
}

/**
 * Événement vide.
 *
 * ⚠️ `confirm: true` par défaut, comme le schéma : ouvrir un formulaire ne
 * doit pas désactiver la confirmation par inadvertance.
 */
export function emptyEventDraft(name = ""): EventDraft {
  return {
    name,
    table: "",
    operation: "update",
    recordKind: "selectedRecord",
    query: "",
    confirm: true,
    fields: [emptyFieldDraft()],
  };
}

// ---------------------------------------------------------------------------
// Configuration → brouillon
// ---------------------------------------------------------------------------

/**
 * Convertit une configuration validée en brouillon éditable.
 *
 * L'ordre des événements est celui de `Object.keys`, c'est-à-dire l'ordre de
 * déclaration du JSON stocké : on ne le réinvente pas.
 */
export function configToDraft(config: GristWriteConfig): WriteDraft {
  const events: EventDraft[] = Object.keys(config.events).map((name) => {
    const event: WriteEvent = config.events[name];
    const recordKind: WriteRecordSource["kind"] =
      event.record && event.record.kind === "row" ? "row" : "selectedRecord";

    return {
      name,
      table: event.table,
      operation: event.operation,
      recordKind,
      query: event.record && event.record.kind === "row" ? event.record.query : "",
      confirm: event.confirm,
      fields: Object.keys(event.fields).map((column) => {
        const field = event.fields[column];
        const transform = field.transform ? "booleanFromLabels" : "none";
        return {
          column,
          component: field.component,
          transform: transform as TransformDraftKind,
          trueLabel: field.transform ? field.transform.trueLabel : "Actif",
          falseLabel: field.transform ? field.transform.falseLabel : "Inactif",
        };
      }),
    };
  });

  return { events };
}

// ---------------------------------------------------------------------------
// Brouillon → configuration
// ---------------------------------------------------------------------------

/** Résultat d'une conversion vers la configuration persistable. */
export type DraftToConfigResult =
  | { readonly ok: true; readonly config: GristWriteConfig; readonly json: string }
  | { readonly ok: false; readonly message: string; readonly path: string };

/**
 * Convertit et VALIDE un brouillon.
 *
 * ⚠️ La validation n'est pas réécrite ici : on construit l'objet attendu par le
 * schéma, puis on appelle `parseGristWriteConfig`. Une seule règle, un seul
 * endroit — un brouillon invalide produit le **message du schéma**, pas un
 * message parallèle qui divergerait.
 *
 * Les doublons de nom sont refusés explicitement : deux événements de même nom
 * s'écraseraient silencieusement dans l'objet indexé.
 */
export function draftToConfig(draft: WriteDraft): DraftToConfigResult {
  const events: Record<string, unknown> = {};
  const seen = new Set<string>();

  for (let index = 0; index < draft.events.length; index += 1) {
    const event = draft.events[index];
    const nom = event.name.trim();

    if (nom === "") {
      return {
        ok: false,
        message: "nom de règle vide",
        path: `config.events[${index}].name`,
      };
    }
    if (seen.has(nom)) {
      return {
        ok: false,
        message: `nom de règle en double : « ${nom} »`,
        path: `config.events[${index}].name`,
      };
    }
    seen.add(nom);

    const fields: Record<string, unknown> = {};
    for (let fieldIndex = 0; fieldIndex < event.fields.length; fieldIndex += 1) {
      const field = event.fields[fieldIndex];
      const column = field.column.trim();
      if (column === "") {
        return {
          ok: false,
          message: "colonne vide",
          path: `config.events.${nom}.fields[${fieldIndex}].column`,
        };
      }
      fields[column] =
        field.transform === "booleanFromLabels"
          ? {
              component: field.component.trim(),
              property: "value",
              transform: {
                type: "booleanFromLabels",
                trueLabel: field.trueLabel,
                falseLabel: field.falseLabel,
              },
            }
          : { component: field.component.trim(), property: "value" };
    }

    events[nom] = {
      table: event.table.trim(),
      operation: event.operation,
      ...(event.operation === "update"
        ? {
            record:
              event.recordKind === "row"
                ? { kind: "row", query: event.query.trim() }
                : { kind: "selectedRecord" },
          }
        : {}),
      fields,
      confirm: event.confirm,
    };
  }

  try {
    const config = parseGristWriteConfig({ events });
    return { ok: true, config, json: JSON.stringify(config) };
  } catch (error) {
    if (error instanceof GristWriteError) {
      return { ok: false, message: error.message, path: error.path };
    }
    return {
      ok: false,
      message: error instanceof Error ? error.message : String(error),
      path: "config",
    };
  }
}

/**
 * Phrase de diagnostic pour une règle impossible à éditer telle quelle.
 *
 * Utilisée par le panneau pour signaler un événement venu d'un import qui
 * n'est pas supporté à l'exécution (source `row`).
 */
export function draftWarning(event: EventDraft): string | null {
  if (event.operation === "update" && event.recordKind === "row") {
    return "Source « row » non supportée en v1 : l'écriture serait refusée à l'exécution.";
  }
  return null;
}
