/**
 * GristBlocks — P5.7.3.D1 : types minimaux du SDK Grist.
 *
 * ## ⚠️ Périmètre volontairement étroit
 *
 * On ne redéclare QUE ce qui est réellement appelé. Le SDK expose une
 * cinquantaine de méthodes (`fetchSelectedTable`, `mapColumnNames`,
 * `allowSelectBy`, `viewApi`, `widgetApi`…) : les typer toutes créerait une
 * surface fictive, jamais exercée.
 *
 * ## Faits mesurés (P5.7.3.C, console du widget)
 *
 *   - `onRecords(cb, options?)` rend **`undefined`** — AUCUN désabonnement ;
 *   - trois appels à `onRecords` produisent **trois** notifications distinctes :
 *     les abonnements **s'empilent** et ne peuvent pas être retirés ;
 *   - `onRecord` (sélection) et `onRecords` (données) sont **deux flux séparés** ;
 *   - `onRecords` rend des **lignes** `[{id, nom, …}]`, PAS des colonnes ;
 *   - `fetchTable` rend l'inverse : `{id: [...], nom: [...]}`.
 */

/**
 * Une ligne telle que Grist la pousse via `onRecords`.
 *
 * ⚠️ Forme mesurée : `{id: 1, nom: "…", prix: 96985, programme_radio: [34],
 * dateDebut: null, actif: false}`.
 *
 * Aucune conversion n'est appliquée : les `null`, les tableaux de références
 * (`RefList` → rowIds) et les types non encore caractérisés sont conservés
 * tels quels.
 */
export interface GristRow {
  readonly id?: number;
  readonly [column: string]: unknown;
}

/** Options d'abonnement. Seule `format` est attestée par la documentation. */
export interface GristOnRecordsOptions {
  /** `"rows"` rend un tableau de lignes. C'est DÉJÀ le format par défaut. */
  format?: "rows" | "columns";
}

/** Signature réelle : rend `void`, jamais une fonction de nettoyage. */
export type GristOnRecords = (
  callback: (rows: GristRow[], mappings?: unknown) => void,
  options?: GristOnRecordsOptions
) => void;

/**
 * Données d'une table au format **colonne → tableau**.
 *
 * ⚠️ C'est le format de `fetchTable`, DIFFÉRENT de `onRecords` qui rend des
 * lignes. Mesuré sur un document réel : `{id: [1,2,3], nom: ["…","…"]}`.
 */
export type GristColumnData = Record<string, unknown[]>;

/**
 * API document du SDK.
 *
 * ⚠️ Ajout P5.7.3.D2.B — justifié par le REPLI de chargement initial : le
 * Runtime de démonstration (`gristblocks-test.tsx:133-146`) s'en sert quand le
 * flux `onRecords` n'a encore rien poussé.
 */
export interface GristDocApi {
  fetchTable(tableId: string): Promise<GristColumnData>;
  /**
   * P5.7.5.A — liste des tables du document.
   *
   * Nécessaire au socle de lecture des interfaces
   * (`interfacesStore.ts`) : distinguer « table absente » (état normal,
   * première ouverture) d'« erreur d'accès » (rejet de la promesse) exige de
   * consulter la liste AVANT `fetchTable`, comme Publipostage-Plus le fait
   * pour son `ensureTableExists` (`grist-api.js:102-118`). Lecture seule :
   * ce lot n'écrit rien.
   *
   * ⚠️ Optionnel : les consommateurs existants (`gristQuery`, section data)
   * ne le déclarent pas, et ne doivent pas être modifiés par ce lot.
   */
  listTables?: () => Promise<readonly string[]>;
}

/** API de section : identification de la table courante. */
export interface GristSectionApi {
  /** Voie SYNCHRONE, préférée : aucune promesse inutile. */
  getSelectedTableIdSync?: () => string;
  getSelectedTableId?: () => string | Promise<string>;
}

/**
 * Vue minimale du SDK utilisée par la couche de données.
 *
 * ⚠️ Aucune méthode hors de ce périmètre n'est déclarée : si un jour une autre
 * est nécessaire, elle devra être ajoutée explicitement, avec sa justification.
 */
/** Signature de `onRecord` : rend `void`, comme `onRecords`. */
export type GristOnRecord = (
  callback: (record: GristRow | null, mappings?: unknown) => void
) => void;

export interface GristSdkMinimal {
  readonly onRecords: GristOnRecords;
  /** Sélection courante. ⚠️ Flux DISTINCT de `onRecords` (mesuré). */
  readonly onRecord?: GristOnRecord;
  readonly docApi?: GristDocApi;
  readonly getTable?: () => unknown;
}

/**
 * Transpose des données **colonne → ligne** en tableau de lignes.
 *
 * ⚠️ Reprise de `gristToRows` (`gristblocks-test.tsx:31-42`), déjà éprouvée sur
 * un document réel : le nombre de lignes vient de la colonne `id`, et une
 * cellule absente devient `null` — jamais `undefined`.
 *
 * Aucune autre conversion : les tableaux de références (`RefList` → rowIds) et
 * les types non caractérisés passent tels quels.
 */
/**
 * Normalise une ligne reçue de Grist, **sans interpréter les types de colonne**.
 *
 * ## ⚠️ Ce que cette fonction fait — et ne fait surtout pas
 *
 * Fait : `undefined` → `null`, sur les clés de PREMIER niveau.
 *
 * Ne fait PAS, délibérément :
 *   - déballer `["L", id…]` — ce format peut désigner plusieurs types de
 *     colonnes (RefList, mais aussi ChoiceList) ; sans le TYPE, le déballer
 *     serait une interprétation hasardeuse ;
 *   - convertir `{id, …}` en nombre — un objet `Reference` porte des
 *     informations (le libellé) qu'un rowId nu perdrait ;
 *   - résoudre une référence vers son libellé — Grist reste propriétaire de
 *     ses relations ;
 *   - toucher aux valeurs primitives, tableaux et objets imbriqués : ils sont
 *     rendus TELLS QUELS.
 *
 * ## Pourquoi `undefined` → `null` seulement
 *
 * C'est la seule convention DÉJÀ établie : `gristColumnsToRows` la pratique,
 * et Grist rend `null` pour une cellule vide. Une valeur absente d'une ligne
 * `onRecords` est donc, elle aussi, « vide » — jamais « inconnue ».
 *
 * ## ⚠️ Pourquoi PAS de normalisation des tableaux
 *
 * Le type d'une colonne n'est accessible que par `_grist_Tables_column`
 * (`docApi.fetchTable`), que la couche de données ne lit pas. Normaliser
 * `["L", …]` sans ce type reviendrait à DEVINER — exactement ce que la
 * consigne interdit.
 *
 * Conséquence assumée : les deux canaux restent différents sur ce point tant
 * qu'aucune métadonnée de colonne n'est disponible. Voir la comparaison dans
 * les tests, qui documente ces différences plutôt que de les masquer.
 */
export function normalizeGristRow(row: GristRow | GristBlocksRowLike): GristRow {
  const resultat: Record<string, unknown> = {};
  for (const key of Object.keys(row)) {
    const valeur = (row as Record<string, unknown>)[key];
    // `undefined` → `null` ; tout le reste (primitives, tableaux, objets) passe
    // TELLE QUELLE.
    resultat[key] = valeur === undefined ? null : valeur;
  }
  return resultat as GristRow;
}

/** Forme acceptée en entrée : une ligne Grist ou équivalente. */
export type GristBlocksRowLike = Record<string, unknown>;

/** Applique `normalizeGristRow` à une liste. */
export function normalizeGristRows(rows: readonly unknown[]): GristRow[] {
  return rows.map((r) => normalizeGristRow(r as GristRow));
}

export function gristColumnsToRows(data: GristColumnData): GristRow[] {
  if (!data || typeof data !== "object") return [];
  const columns = Object.keys(data);
  const count = Array.isArray(data.id) ? data.id.length : 0;

  return Array.from({ length: count }, (_, index) =>
    normalizeGristRow(
      Object.fromEntries(
        columns.map((column) => {
          const col = data[column];
          return [column, Array.isArray(col) ? col[index] : undefined];
        })
      )
    )
  );
}

/**
 * Lit le SDK depuis `window`, sans supposer sa présence.
 *
 * Rend `undefined` si le SDK est absent, ou s'il n'expose pas `onRecords` —
 * ce qui couvre le cas d'un objet `grist` partiel ou factice.
 */
export function readGristSdk(): GristSdkMinimal | undefined {
  if (typeof window === "undefined") return undefined;
  const sdk = (window as unknown as { grist?: Partial<GristSdkMinimal> }).grist;
  if (!sdk || typeof sdk.onRecords !== "function") return undefined;
  return sdk as GristSdkMinimal;
}
