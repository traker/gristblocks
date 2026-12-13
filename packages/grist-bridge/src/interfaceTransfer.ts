/**
 * GristBlocks — P6.B : export / import d'une interface.
 *
 * ## Format
 *
 * Un fichier autonome, lisible et versionné :
 *
 * ```json
 * {
 *   "gristblocks": "interface",
 *   "formatVersion": 2,
 *   "nom": "Tableau de bord",
 *   "dsl": { "ui": { … } },
 *   "actions": { "events": { "saveProject": { … } } }
 * }
 * ```
 *
 * ⚠️ **P8 — version 2, et rétrocompatibilité** : un fichier `formatVersion: 1`
 * (sans règles d'écriture) reste **importable** ; il donne simplement une
 * interface sans écriture. Le numéro de version du FICHIER est indépendant de
 * `STORAGE_FORMAT_VERSION` (forme du DSL) : ce sont trois contrats distincts.
 *
 * ⚠️ **Un DSL brut est aussi accepté à l'import** (objet portant `ui`), pour
 * ne pas obliger à réenvelopper à la main. Le nom vient alors du fichier.
 *
 * ## Frontière
 *
 * L'import est un **contenu non fiable** : il est validé par la garde AVANT
 * toute écriture (`assertDslAllowed`), avec les capacités de la session
 * (strict ou mode natif). Un fichier refusé n'atteint jamais `createInterface`.
 *
 * Ce module est **pur** (aucun DOM, aucun Grist) : le téléchargement est fait
 * par l'appelant.
 */
import { DslGuardError, DslGuardOptions, assertDslAllowed } from "./dslGuard";
import {
  GristWriteError,
  assertGristWritesAllowed,
  parseGristWriteConfig,
  type GristWriteConfig,
} from "./gristWriteSchema";

/** Marqueur de format dans le fichier exporté. */
export const INTERFACE_EXPORT_KIND = "interface";
/** Version de forme du fichier exporté (indépendante de `STORAGE_FORMAT_VERSION`). */
export const INTERFACE_EXPORT_VERSION = 2;

/**
 * Versions de fichier ACCEPTÉES à l'import.
 *
 * ⚠️ La rétrocompatibilité n'est pas une politesse : des fichiers v1 circulent
 * déjà (exports antérieurs à P8). Les refuser rendrait l'export passé
 * inutilisable — ce serait casser du travail accompli pour une colonne
 * optionnelle.
 */
export const SUPPORTED_EXPORT_VERSIONS: readonly number[] = [1, 2];
/** Nom utilisé quand le fichier n'en porte pas. */
export const IMPORTED_NAME_FALLBACK = "Interface importée";

export interface InterfaceExportEnvelope {
  readonly gristblocks: typeof INTERFACE_EXPORT_KIND;
  readonly formatVersion: number;
  readonly nom: string;
  readonly dsl: unknown;
  /** Règles d'écriture (P8). Absent d'un fichier v1. */
  readonly actions?: GristWriteConfig;
}

/** Construit le fichier exporté (objet, pas encore sérialisé). */
export function buildInterfaceExport(
  nom: string,
  dsl: unknown,
  actions?: GristWriteConfig
): InterfaceExportEnvelope {
  return {
    gristblocks: INTERFACE_EXPORT_KIND,
    formatVersion: INTERFACE_EXPORT_VERSION,
    nom: typeof nom === "string" ? nom : "",
    dsl,
    // Toujours présent en v2 : un export dit explicitement « aucune règle ».
    actions: actions ?? { events: {} },
  };
}

/** Sérialise le fichier exporté (texte compact, comme le stockage). */
export function exportInterfaceJson(
  nom: string,
  dsl: unknown,
  actions?: GristWriteConfig
): string {
  return JSON.stringify(buildInterfaceExport(nom, dsl, actions));
}

export type InterfaceImportParseResult =
  | {
      readonly ok: true;
      /** Nom proposé (peut être vide : l'appelant applique son repli). */
      readonly nom: string;
      /** DSL validé, sérialisé compact — prêt pour `createInterface`. */
      readonly dslJson: string;
      /**
       * Règles d'écriture validées, sérialisées — ou `undefined` si le fichier
       * n'en déclare pas (v1, ou DSM brut). `undefined` = la colonne n'est pas
       * écrite : c'est la conservation, jamais un effacement.
       */
      readonly actionsJson?: string;
    }
  | { readonly ok: false; readonly message: string };

function fail(message: string): InterfaceImportParseResult {
  return { ok: false, message };
}

/**
 * Parse et VALIDE un fichier importé.
 *
 * Accepte l'enveloppe exportée ou un DSL brut. Refuse explicitement :
 * - un JSON invalide ;
 * - une enveloppe d'une version inconnue ;
 * - un contenu qui n'est ni une enveloppe ni un DSL (pas de `ui`) ;
 * - un DSL refusé par la garde (avec son chemin).
 */
export function parseInterfaceImport(
  text: string,
  guardOptions?: DslGuardOptions
): InterfaceImportParseResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (error) {
    return fail(
      `JSON invalide : ${error instanceof Error ? error.message : String(error)}`
    );
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    return fail("objet JSON attendu à la racine");
  }

  const obj = parsed as Record<string, unknown>;
  let nom = "";
  let dsl: unknown;
  let actionsJson: string | undefined;

  if (obj.gristblocks === INTERFACE_EXPORT_KIND) {
    const version = obj.formatVersion;
    if (typeof version !== "number" || !SUPPORTED_EXPORT_VERSIONS.includes(version)) {
      return fail(
        `version de fichier non prise en charge : ${JSON.stringify(version)} (acceptées : ${SUPPORTED_EXPORT_VERSIONS.join(", ")})`
      );
    }
    if (typeof obj.nom === "string") nom = obj.nom;
    dsl = obj.dsl;

    /*
      ⚠️ Les règles d'écriture sont un contenu NON FIABLE, comme le DSL : elles
      sont validées par leur schéma AVANT de pouvoir créer une ligne. Un fichier
      refusé ne doit déclencher aucune écriture — c'est la même frontière que
      `assertDslAllowed` ci-dessous, appliquée au second contrat.
    */
    if (obj.actions !== undefined && version >= 2) {
      try {
        const config = parseGristWriteConfig(obj.actions);
        actionsJson = JSON.stringify(config);
      } catch (error) {
        if (error instanceof GristWriteError) {
          return fail(`règles d'écriture refusées : ${error.message}`);
        }
        return fail(
          `règles d'écriture refusées : ${error instanceof Error ? error.message : String(error)}`
        );
      }
    }
  } else if (obj.ui && typeof obj.ui === "object") {
    // DSL brut : le nom viendra du nom de fichier ou du repli de l'appelant.
    dsl = obj;
  } else {
    return fail(
      "contenu non reconnu : ni un fichier GristBlocks (« gristblocks »), ni un DSL (clé « ui »)"
    );
  }

  if (!dsl || typeof dsl !== "object") {
    return fail("champ « dsl » absent ou invalide");
  }

  try {
    assertDslAllowed(dsl, guardOptions);
  } catch (error) {
    if (error instanceof DslGuardError) {
      return fail(`DSL refusé par la garde : ${error.message}`);
    }
    return fail(
      `DSL refusé : ${error instanceof Error ? error.message : String(error)}`
    );
  }

  return {
    ok: true,
    nom: nom.trim(),
    dslJson: JSON.stringify(dsl),
    ...(actionsJson === undefined ? {} : { actionsJson }),
  };
}

/** Vrai si le nom est déjà pris (comparaison exacte, comme `nextAvailableName`). */
export function uniqueInterfaceName(
  base: string,
  existingNames: readonly string[]
): string {
  const clean = typeof base === "string" ? base.trim() : "";
  const wanted = clean === "" ? IMPORTED_NAME_FALLBACK : clean;
  const taken = new Set(existingNames);
  if (!taken.has(wanted)) return wanted;
  let index = 2;
  while (taken.has(`${wanted} (${index})`)) index += 1;
  return `${wanted} (${index})`;
}

/** Nom de fichier sûr pour le téléchargement (lettres/chiffres/`_`/`-`). */
export function interfaceFileName(nom: string): string {
  const cleaned = (typeof nom === "string" ? nom : "")
    .trim()
    .replace(/[^\p{L}\p{N}_-]+/gu, "-")
    .replace(/^-+|-+$/g, "");
  return `${cleaned === "" ? "interface" : cleaned}.gristblocks.json`;
}

/**
 * Nom proposé à l'import : le nom du fichier (sans extension) si le contenu
 * n'en porte pas. Utilisé par l'appelant pour l'import d'un DSL brut.
 */
export function importNameFromFileName(fileName: string): string {
  return (typeof fileName === "string" ? fileName : "")
    .replace(/\.(gristblocks\.)?json$/i, "")
    .trim();
}
