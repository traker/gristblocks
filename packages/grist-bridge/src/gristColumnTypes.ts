/**
 * GristBlocks — P5.7.3.D2.C.2 : typage des colonnes Grist.
 *
 * ## Rôle
 *
 * Rendre le **TYPE** d'une colonne disponible, lu dans les métadonnées
 * système de Grist — **sans convertir aucune donnée**.
 *
 * ## ⚠️ Pourquoi ce module existe
 *
 * L'audit D2.C avait interprété `programme_radio: [34]` comme une `RefList`.
 * La MESURE l'a contredit : c'est une colonne **`Attachments`**, et `34` est
 * un identifiant de PIÈCE JOINTE, pas un rowId.
 *
 * Sans le type, deviner la nature d'un tableau de nombres est impossible — et
 * une erreur de devinette serait SILENCIEUSE. Ce module fournit l'information
 * vérifiée qui manquait.
 *
 * ## ⚠️ Ce que ce module ne fait PAS
 *
 * Il **ne convertit rien** : ni `["L", …]`, ni `{id, …}`, ni une Référence en
 * libellé. Il ne modifie pas `query.data`. Il expose une table de
 * correspondance, que les couches suivantes (bindings, résolveur D3.1)
 * consulteront pour décider **en connaissance de cause**.
 *
 * Grist reste propriétaire de ses données et de ses relations.
 *
 * ## Les tables système
 *
 * `_grist_Tables_column` porte `parentId` (rowId de la table), `colId` (nom de
 * la colonne) et `type` (`"Ref:TClients"`, `"RefList:Team"`, `"Attachments"`,
 * `"Text"`, `"Numeric"`…). `_grist_Tables` fournit le rowId d'une table à
 * partir de son nom.
 *
 * Source : même paire que Publipostage-Plus (`grist-api.js:544-546`).
 */

import type { GristColumnData, GristDocApi } from "./gristTypes";

/** Types Grist où une valeur désigne une ou plusieurs LIGNES d'une autre table. */
const ROW_REFERENCE_PREFIXES = ["Ref:", "RefList:"] as const;

/** Résultat d'un typage, tel que Grist le déclare. */
export interface ColumnType {
  /** Nom de la table de la colonne. */
  readonly table: string;
  /** Nom de la colonne. */
  readonly column: string;
  /** Type brut déclaré par Grist, tel quel : `"Ref:TClients"`, `"Attachments"`… */
  readonly type: string;
}

/**
 * Caches indexés par INSTANCE de `docApi`.
 *
 * ⚠️ POURQUOI une `WeakMap` et non une variable de module.
 *
 * Une variable de module survivrait à un changement de document : le cache du
 * premier servirait le second, avec des types FAUX. Indexer par `docApi` lie
 * le cache à l'instance SDK qui l'a produit.
 *
 * ⚠️ RÉSERVE D'ISOLATION — à ne pas présenter comme une garantie absolue.
 *
 * Cette isolation est effective lorsque Grist crée une **nouvelle iframe** et
 * donc une nouvelle instance SDK. Elle n'est PAS démontrée si une même
 * instance `docApi` représentait successivement deux documents sans
 * rechargement : dans ce cas, le cache serait partagé à tort.
 *
 * Mesuré : `docApi` est stable pendant toute la vie du widget (`1a`, `2a`), et
 * aucune API n'expose d'identité de document (`getDocName`, `docId`… sont
 * absents). On ne peut donc pas faire mieux sans inventer une identité.
 */
const caches = new WeakMap<GristDocApi, Map<string, string>>();

/** Lecture partagée, par instance : deux appels concurrents n'en font qu'une. */
const lecturesEnCours = new WeakMap<GristDocApi, Promise<Map<string, string> | null>>();

/**
 * Génération du cache, par instance.
 *
 * ⚠️ Sert à empêcher une lecture ANCIENNE de réinstaller son résultat APRÈS une
 * invalidation : au retour, la lecture compare la génération qu'elle avait
 * notée au départ avec la génération courante. Si elles diffèrent, son
 * résultat est PÉRIMÉ et n'est pas installé.
 */
const generations = new WeakMap<GristDocApi, number>();

/** Génération courante d'une instance (0 si jamais invalidée). */
function generation(docApi: GristDocApi): number {
  return generations.get(docApi) ?? 0;
}

/** Clé de cache. */
function cle(table: string, column: string): string {
  return `${table}.${column}`;
}

/**
 * Invalide le cache d'une instance : à appeler quand le schéma a pu changer.
 *
 * ⚠️ Détache aussi la lecture en cours EN incrémentant la génération : une
 * lecture partie avant cette invalidation ne pourra plus installer son
 * résultat, même si elle se termine après.
 *
 * ⚠️ On ne relit PAS immédiatement : c'est l'appelant qui décide quand
 * repayer une lecture des 383 colonnes. Invalider à chaque exécution de Query
 * serait coûteux et inutile.
 */
export function invalidateColumnTypes(docApi: GristDocApi): void {
  caches.delete(docApi);
  lecturesEnCours.delete(docApi);
  generations.set(docApi, generation(docApi) + 1);
}

/** Réinitialise l'état — RÉSERVÉ AUX TESTS (les WeakMap ne se vident pas). */
export function __resetColumnTypeCacheForTests(): void {
  // Les WeakMap n'offrent pas de `clear` : on remplace les instances de test
  // par des objets neufs, ce qui suffit puisque la clé est l'instance.
}

/**
 * Lit la table de correspondance `table.column → type` depuis les métadonnées.
 *
 * Rend `null` si le SDK ou les métadonnées sont indisponibles : l'appelant doit
 * alors se comporter comme si le type était INCONNU — jamais comme s'il était
 * connu et vide.
 *
 * ⚠️ Aucune exception n'est propagée : l'absence de métadonnées n'est pas une
 * panne du Studio, c'est un contexte (SDK partiel, accès moindre).
 */
async function lireTypes(docApi: GristDocApi): Promise<Map<string, string> | null> {
  if (typeof docApi?.fetchTable !== "function") return null;

  let tables: GristColumnData;
  let colonnes: GristColumnData;
  try {
    [tables, colonnes] = await Promise.all([
      docApi.fetchTable("_grist_Tables"),
      docApi.fetchTable("_grist_Tables_column"),
    ]);
  } catch {
    // Accès insuffisant ou SDK sans métadonnées.
    return null;
  }

  const nomsTables = tables?.tableId;
  const idsTables = tables?.id;
  const parentIds = colonnes?.parentId;
  const colIds = colonnes?.colId;
  const types = colonnes?.type;
  if (
    !Array.isArray(nomsTables) ||
    !Array.isArray(idsTables) ||
    !Array.isArray(parentIds) ||
    !Array.isArray(colIds) ||
    !Array.isArray(types)
  ) {
    return null;
  }

  // rowId de table → nom de table.
  const nomParRowId = new Map<unknown, string>();
  for (let i = 0; i < idsTables.length; i++) {
    const nom = nomsTables[i];
    if (typeof nom === "string") nomParRowId.set(idsTables[i], nom);
  }

  const map = new Map<string, string>();
  for (let i = 0; i < colIds.length; i++) {
    const table = nomParRowId.get(parentIds[i]);
    const column = colIds[i];
    const type = types[i];
    if (typeof table === "string" && typeof column === "string" && typeof type === "string") {
      map.set(cle(table, column), type);
    }
  }

  return map;
}

/**
 * Prépare le cache des types. Appelable sans risque plusieurs fois : la lecture
 * est PARTAGÉE pendant qu'elle est en cours.
 *
 * Rend `true` si les types sont disponibles.
 */
export async function primeColumnTypes(docApi: GristDocApi): Promise<boolean> {
  if (!docApi) return false;

  // Cache déjà installé pour CETTE instance.
  if (caches.has(docApi)) return true;

  // Lecture déjà en cours pour CETTE instance : on la partage.
  const enCours = lecturesEnCours.get(docApi);
  if (enCours) return (await enCours) !== null;

  // Génération notée AVANT l'attente : au retour, on vérifie qu'elle n'a pas
  // changé — sinon une invalidation est survenue et le résultat est périmé.
  const gen = generation(docApi);
  const promesse = lireTypes(docApi);
  lecturesEnCours.set(docApi, promesse);

  let resultat: Map<string, string> | null;
  try {
    resultat = await promesse;
  } finally {
    /*
      ⚠️ On ne retire l'entrée QUE si c'est encore la NÔTRE.

      Sans cette vérification, une lecture ancienne terminant après une
      invalidation supprimerait l'entrée de la NOUVELLE lecture — et deux
      appels suivants repartiraient chacun de leur côté.
    */
    if (lecturesEnCours.get(docApi) === promesse) {
      lecturesEnCours.delete(docApi);
    }
  }

  // ⚠️ Génération changée pendant la lecture : le résultat est PÉRIMÉ.
  if (generation(docApi) !== gen) return false;

  if (resultat) {
    caches.set(docApi, resultat);
    return true;
  }
  // Un échec n'est PAS mémorisé : une tentative ultérieure doit pouvoir réussir.
  return false;
}

/**
 * Type déclaré d'une colonne, ou `undefined` si **inconnu**.
 *
 * ⚠️ `undefined` signifie « on ne sait pas », jamais « pas de type ». Un
 * appelant ne doit JAMAIS en déduire qu'une conversion est sûre.
 *
 * Suppose `primeColumnTypes` appelé au préalable ; sans cela, rend
 * `undefined`.
 */
export function getColumnType(
  docApi: GristDocApi,
  table: string,
  column: string
): string | undefined {
  return caches.get(docApi)?.get(cle(table, column));
}

/**
 * Vrai si le type désigne une ou plusieurs LIGNES d'une autre table.
 *
 * ⚠️ `Attachments` n'en fait PAS partie : ses identifiants désignent des
 * PIÈCES JOINTES, pas des lignes. C'est précisément l'erreur que l'audit D2.C
 * a commise sur `programme_radio`.
 */
export function isRowReferenceType(type: string | undefined): boolean {
  if (!type) return false;
  return ROW_REFERENCE_PREFIXES.some((p) => type.startsWith(p));
}

/** Table cible d'une référence (`"Ref:TClients"` → `"TClients"`), sinon `undefined`. */
export function referencedTableOf(type: string | undefined): string | undefined {
  if (!type) return undefined;
  for (const p of ROW_REFERENCE_PREFIXES) {
    if (type.startsWith(p)) return type.slice(p.length) || undefined;
  }
  return undefined;
}

/** Vrai si le type est une LISTE de références (`RefList:…`). */
export function isRefListType(type: string | undefined): boolean {
  return typeof type === "string" && type.startsWith("RefList:");
}

/** Vrai si le type est une liste de pièces jointes. */
export function isAttachmentsType(type: string | undefined): boolean {
  return type === "Attachments";
}