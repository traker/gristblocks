/**
 * GristBlocks — résolveur de références de données (P5.6.7)
 *
 * ## Ce que ce module fait
 *
 * Il reconnaît une **référence de données** de la forme `#Table.colonne`, la
 * valide contre un **schéma explicite** fourni par l'appelant, puis la résout
 * vers une valeur lue dans un **enregistrement**, à travers un **lecteur de
 * données injecté**.
 *
 * ## Ce que ce module ne fait pas — et pourquoi il est sûr
 *
 * > **Il n'y a aucune étape d'interprétation.**
 *
 * La référence saisie est uniquement **comparée** à des noms connus. Elle n'est
 * jamais évaluée : pas d'`eval`, pas de `new Function`, pas d'appel à
 * `evalScript` / `evalFunc` de Lowcoder. Une chaîne ressemblant à du JavaScript
 * est refusée **avant** toute lecture.
 *
 * Trois principes en découlent :
 *
 * 1. **Liste blanche.** Une référence est acceptée si, et seulement si, son
 *    chemin est **déclaré** dans le schéma. Tout le reste est refusé avec un
 *    motif stable et testable.
 * 2. **Alphabet fermé.** Le patron n'admet ni crochet, ni guillemet, ni
 *    parenthèse, ni point-virgule, ni opérateur : il n'existe aucun moyen
 *    d'écrire une expression dans une référence. Le filtre de prototypes est
 *    une seconde barrière, pas la première.
 * 3. **Le schéma est la seule vérité.** Le module ne devine rien : il ne parle
 *    pas à Grist, ne lit pas `grist.ready`, ne connaît aucune table.
 *
 * ## Noms de tables réelles, sources logiques mappées
 *
 * Une référence `#Projects.name` désigne une **colonne d'une table Grist
 * réelle**, telle que décrite par le schéma du document. Cela n'a **rien à voir**
 * avec le `field` d'un binding (`inputBinding.ts`), qui est un **nom logique**
 * mappé par `grist.mapColumnNames` vers une colonne choisie par l'utilisateur.
 *
 * Les deux systèmes coexistent et ne doivent pas être confondus :
 *
 * - `inputBinding` : « ce composant lit **_le champ logique_** `nom` » — mappé par
 *   Grist, indépendant des noms de colonnes ;
 * - référence `#` : « cette valeur est **_la colonne `nom`_** de la table
 *   `Projects` » — nom **réel**, explicite, résolu par ce module.
 *
 * Le résolveur ne fait donc **pas** de mapping : il reçoit le schéma **tel que
 * fourni**, et les noms qu'il accepte sont exactement ceux de ce schéma.
 *
 * ## Limites (détaillées en fin de fichier)
 *
 * - Aucune persistance, aucune intégration `grist.onRecord()`.
 * - `RefList` refusées à cette étape : une liste désigne **plusieurs** lignes.
 * - Aucune descente `Ref` inter-tables n'est **résolue** : seule la colonne
 *   d'arrivée est lue. (La validation, elle, sait vérifier un chemin `Ref`.)
 */

// ---------------------------------------------------------------------------
// Types publics
// ---------------------------------------------------------------------------

/**
 * Un schéma **explicite** : table réelle → colonne → type Grist.
 *
 * Le type est celui de Grist (`Int`, `Text`, `Ref:Tasks`, `RefList:Tasks`…).
 * Seule la distinction `Ref` / `RefList` / autre est exploitée.
 *
 * ⚠️ Il s'agit de **noms de tables RÉELLES**, jamais de sources logiques
 * mappées (voir l'en-tête).
 */
export type ReferenceSchema = Readonly<Record<string, Readonly<Record<string, string>>>>;

/** L'enregistrement courant : la ligne de données à partir de laquelle résoudre. */
export type ReferenceRecord = {
  /** La table **réelle** de cet enregistrement. */
  readonly table: string;
  /** La ligne, telle que fournie par la source de données. */
  readonly row: unknown;
};

/**
 * Lecture d'une colonne — le **seul** accès aux données, injecté.
 *
 * Signature volontairement étroite : elle reçoit des noms **déjà validés** par
 * ce module, jamais la chaîne saisie.
 */
export type ReferenceReader = (request: {
  readonly table: string;
  readonly column: string;
  readonly row: unknown;
}) => unknown | Promise<unknown>;

/** Une valeur résolue : la DONNÉE, et sa forme textuelle. */
export type ResolvedReference = {
  /** Le texte canonique de la référence (`#Projects.name`). */
  readonly reference: string;
  /** La table d'arrivée (peut différer de la table de départ via une `Ref`). */
  readonly table: string;
  /** La colonne d'arrivée. */
  readonly column: string;
  /** La DONNÉE brute, jamais interprétée. */
  readonly value: unknown;
  /** Sa représentation textuelle, sans jamais produire « undefined » ni « null ». */
  readonly text: string;
};

/**
 * Motif d'un refus. Stable, exhaustif et testable : l'appelant peut le
 * présenter à l'utilisateur sans analyser de message.
 *
 * - `type`      : l'entrée n'est pas une chaîne ;
 * - `longueur`  : au-delà de `MAX_REFERENCE_LENGTH` ;
 * - `forme`     : ne correspond pas au patron fermé (dont `{{…}}`) ;
 * - `interdit`  : un segment est une propriété d'objet ou un accesseur ;
 * - `schema`    : aucun schéma fourni ;
 * - `table`     : table absente du schéma ;
 * - `colonne`   : colonne absente du schéma ;
 * - `chemin`    : chemin `Ref` interrompu (le maillon ne mène pas à une colonne) ;
 * - `reflist`   : la référence désigne une `RefList` (refus explicite, étape 1) ;
 * - `enregistrement` : l'enregistrement ne correspond pas à la table demandée ;
 * - `lecture`   : le lecteur a échoué.
 */
export type ReferenceRejection =
  | "type"
  | "longueur"
  | "forme"
  | "interdit"
  | "schema"
  | "table"
  | "colonne"
  | "chemin"
  | "reflist"
  | "enregistrement"
  | "lecture";

export type ReferenceResult<T> =
  | { readonly ok: true; readonly value: T }
  | { readonly ok: false; readonly reason: ReferenceRejection; readonly message: string };

// ---------------------------------------------------------------------------
// Constantes
// ---------------------------------------------------------------------------

/**
 * Longueur maximale d'une référence, `#` compris.
 *
 * Borne le coût **avant** toute expression régulière : une entrée de plusieurs
 * mégaoctets ne doit pas faire tourner le patron. La valeur couvre très
 * largement les chemins réels (trois maillons de référence + une colonne).
 */
export const MAX_REFERENCE_LENGTH = 200;

/**
 * Identifiant de table ou de colonne :
 * initial `_`, `$` ou lettre Unicode, puis lettres, chiffres, `_` et espaces.
 *
 * - L'`_` initial couvre les colonnes système Grist (`_grist_…`) ;
 * - le `$` initial couvre les colonnes de formule ;
 * - les espaces **internes** sont légitimes (`Nom du client`, `Projets 2024`).
 */
const IDENTIFIER = String.raw`[_$\p{L}][_$\p{L}\p{N} ]*`;

/**
 * Le patron de référence.
 *
 * `#` + une table + **au moins une** colonne. Ni point, ni crochet, ni
 * guillemet, ni parenthèse, ni opérateur ne sont exprimables : c'est ce qui
 * rend une expression JavaScript **inécrivable** sous cette syntaxe.
 *
 * Le groupe de queue `(?:\.identifiant)*` est distinct de la première colonne
 * capturée : une capture répétée ne renverrait que le dernier passage.
 */
const REFERENCE_PATTERN = new RegExp(
  `^#(${IDENTIFIER})\\.(${IDENTIFIER}(?:\\.${IDENTIFIER})*)$`,
  "u"
);

/**
 * Segments interdits : noms universels de `Object.prototype`,
 * `Function.prototype` et accesseurs d'environnement.
 *
 * Seconde barrière, en plus de la liste blanche du schéma : même si un schéma
 * hostile déclarait une colonne `constructor`, le segment serait refusé. Un
 * nom refusé ici ne peut pas non plus désigner une colonne réelle plausible.
 */
export const FORBIDDEN_SEGMENTS: ReadonlySet<string> = new Set([
  "constructor",
  "__proto__",
  "prototype",
  "toString",
  "toLocaleString",
  "valueOf",
  "hasOwnProperty",
  "isPrototypeOf",
  "propertyIsEnumerable",
  "__defineGetter__",
  "__defineSetter__",
  "__lookupGetter__",
  "__lookupSetter__",
  "caller",
  "callee",
  "arguments",
  "window",
  "globalThis",
  "self",
  "global",
  "this",
  "eval",
  "Function",
  "fetch",
]);

/** `Ref:Table` — une référence simple, descendable. */
const SINGLE_REF = /^Ref:(.+)$/;
/** `RefList:Table` — plusieurs lignes : refusée comme valeur à cette étape. */
const LIST_REF = /^RefList:(.+)$/;
/** `RefList` OU `RefList:…`. Une valeur de type `RefList` sans table est possible. */
const IS_LIST_TYPE = /^RefList\b/;

// ---------------------------------------------------------------------------
// Validation
// ---------------------------------------------------------------------------

/**
 * Une référence validée : le texte canonique et le chemin d'arrivée.
 *
 * Ces champs sont **la seule** chose que la résolution utilisera pour lire des
 * données : rien n'est reconstruit à partir de la saisie brute.
 */
export type ValidatedReference = {
  /** `#` + table + chemin, espace de bord écarté (`#Projects.name`). */
  readonly reference: string;
  /** La table de DÉPART, réelle, telle que déclarée dans le schéma. */
  readonly table: string;
  /** Le chemin tel qu'écrit après la table (`name`, `owner.name`). */
  readonly path: string;
  /** La table d'ARRIVÉE (diffère de `table` si le chemin descend une `Ref`). */
  readonly endTable: string;
  /** La colonne d'ARRIVÉE. */
  readonly endColumn: string;
  /** Le type Grist de la colonne d'arrivée. */
  readonly type: string;
};

/**
 * Valide une référence contre un schéma explicite.
 *
 * **Synchrone et pure** : aucune lecture de données, aucun effet de bord. Elle
 * ne dépend que de l'entrée et du schéma — un refus ne dépend donc jamais du
 * contenu du document.
 *
 * Ordre des contrôles (significatif : du moins coûteux au plus spécifique) :
 *
 *   1. type de l'entrée ;
 *   2. longueur (borne le coût du patron) ;
 *   3. espaces de bord (`trim`), puis refus de `{{` dans le corps ;
 *   4. forme (patron ancré) ;
 *   5. segments interdits (prototypes, accesseurs) ;
 *   6. présence du schéma ;
 *   7. table : propriété **propre** du schéma ;
 *   8. chemin : chaque maillon et la colonne finale, propriétés **propres** —
 *      une `RefList` interrompt le chemin ;
 *   9. `RefList` finale : **refus explicite** à cette étape.
 */
export function validateReference(
  input: unknown,
  schema: ReferenceSchema | undefined
): ReferenceResult<ValidatedReference> {
  if (typeof input !== "string") {
    return { ok: false, reason: "type", message: "une référence doit être une chaîne" };
  }
  // La borne s'applique à l'entrée BRUTE : trim() ne doit pas servir à contourner
  // le plafond en ajoutant des espaces.
  if (input.length > MAX_REFERENCE_LENGTH) {
    return {
      ok: false,
      reason: "longueur",
      message: `référence trop longue (${input.length} > ${MAX_REFERENCE_LENGTH} caractères)`,
    };
  }

  // Les espaces de BORD sont du bruit de saisie : on les écarte. L'intérieur
  // d'un nom n'est jamais réécrit.
  const trimmed = input.trim();
  if (trimmed.includes("{{")) {
    return {
      ok: false,
      reason: "forme",
      message: "une référence ne contient jamais d'expression « {{…}} »",
    };
  }
  const match = REFERENCE_PATTERN.exec(trimmed);
  if (!match) {
    return {
      ok: false,
      reason: "forme",
      message:
        "forme attendue : #Table.colonne (ni crochet, ni guillemet, ni parenthèse, ni opérateur)",
    };
  }

  const table = match[1];
  const path = match[2];

  for (const segment of [table, ...path.split(".")]) {
    if (FORBIDDEN_SEGMENTS.has(segment)) {
      return {
        ok: false,
        reason: "interdit",
        message: `segment « ${segment} » interdit (propriété d'objet ou accesseur d'environnement)`,
      };
    }
  }

  if (!schema) {
    return {
      ok: false,
      reason: "schema",
      message: "schéma indisponible : une référence ne peut pas être validée",
    };
  }

  // La table doit être une propriété PROPRE du schéma avant toute descente :
  // c'est ce qui distingue « table inconnue » de « colonne absente ».
  if (!hasTable(schema, table)) {
    return { ok: false, reason: "table", message: `table inconnue : « ${table} »` };
  }

  const walk = walkPath(schema, table, path);
  if (!walk.ok) return walk;

  return {
    ok: true,
    value: {
      reference: `#${table}.${path}`,
      table,
      path,
      endTable: walk.value.endTable,
      endColumn: walk.value.endColumn,
      type: walk.value.type,
    },
  };
}

/**
 * Suit un chemin dans le schéma, maillon par maillon.
 *
 * Chaque lecture passe par `Object.prototype.hasOwnProperty` : on ne lit
 * **jamais** la chaîne de prototypes. `#constructor.id` ou une table absente
 * renvoie donc un refus, et non `Object.prototype.constructor`.
 */
function walkPath(
  schema: ReferenceSchema,
  table: string,
  path: string
): ReferenceResult<{ endTable: string; endColumn: string; type: string }> {
  const hops = path.split(".");
  const column = hops.pop() as string;

  let current = table;
  // Le PREMIER maillon est vérifié avant tout : sans colonne de départ, le
  // message dit « colonne absente » et non « chemin invalide ».
  if (
    !hasTable(schema, current) ||
    !hasColumn(schema, current, hops.length === 0 ? column : hops[0])
  ) {
    const first = hops.length === 0 ? column : hops[0];
    return {
      ok: false,
      reason: "colonne",
      message: `colonne « ${first} » absente de la table « ${current} »`,
    };
  }

  for (const hop of hops) {
    const type = getColumn(schema, current, hop) as string;
    if (IS_LIST_TYPE.test(type)) {
      // Une liste désigne PLUSIEURS lignes : on ne descend pas dedans.
      return {
        ok: false,
        reason: "reflist",
        message: `« ${hop} » est une liste de références : un chemin ne descend pas dans plusieurs lignes`,
      };
    }
    const ref = SINGLE_REF.exec(type);
    if (!ref) {
      return {
        ok: false,
        reason: "chemin",
        message: `« ${hop} » n'est pas une référence : le chemin s'arrête là`,
      };
    }
    current = ref[1];
  }

  if (!hasColumn(schema, current, column)) {
    return {
      ok: false,
      reason: "colonne",
      message: `colonne « ${column} » absente de la table « ${current} »`,
    };
  }
  const type = getColumn(schema, current, column) as string;

  if (IS_LIST_TYPE.test(type)) {
    // Refus EXPLICITE (§ limitation « RefList »). Le motif est distinct d'un
    // refus de forme : la référence est bien formée, elle n'est simplement pas
    // résolvable en une valeur unique à cette étape.
    return {
      ok: false,
      reason: "reflist",
      message:
        "liste de références : plusieurs valeurs par ligne (non résolue à cette étape)",
    };
  }

  return { ok: true, value: { endTable: current, endColumn: column, type } };
}

/** Une colonne existe dans le schéma — propriété PROPRE uniquement. */
function hasColumn(schema: ReferenceSchema, table: string, column: string): boolean {
  if (!Object.prototype.hasOwnProperty.call(schema, table)) return false;
  const columns = schema[table];
  return Object.prototype.hasOwnProperty.call(columns, column);
}

function getColumn(schema: ReferenceSchema, table: string, column: string): string | undefined {
  return schema[table][column];
}

/** Table **réelle** du schéma (propriété propre). */
function hasTable(schema: ReferenceSchema, table: string): boolean {
  return Object.prototype.hasOwnProperty.call(schema, table);
}

// ---------------------------------------------------------------------------
// Résolution
// ---------------------------------------------------------------------------

/**
 * Résout une référence vers une valeur.
 *
 * Séquence : validation (liste blanche) → lecture de la donnée → texte.
 * **Aucune** étape n'interprète la chaîne saisie.
 *
 * Ne lève jamais : un lecteur en échec produit `reason: "lecture"`.
 *
 * @param input    la référence saisie (`#Projects.name`)
 * @param schema   le schéma explicite (noms de tables réelles)
 * @param record   l'enregistrement de départ
 * @param read     le lecteur de données, injecté
 */
export async function resolveReference(
  input: unknown,
  schema: ReferenceSchema | undefined,
  record: ReferenceRecord,
  read: ReferenceReader
): Promise<ReferenceResult<ResolvedReference>> {
  const validation = validateReference(input, schema);
  if (!validation.ok) return validation;
  const ref = validation.value;

  // La ligne de départ doit correspondre à la table demandée : sans cela, lire
  // `#Tasks.name` sur un enregistrement `Projects` donnerait une valeur fausse.
  if (record.table !== ref.table) {
    return {
      ok: false,
      reason: "enregistrement",
      message: `l'enregistrement est de la table « ${record.table} », la référence demande « ${ref.table} »`,
    };
  }

  // Un chemin `Ref` mène à une AUTRE table que celle de l'enregistrement :
  // on ne peut pas le lire sans charger la ligne liée (hors périmètre § limites).
  if (ref.endTable !== ref.table) {
    return {
      ok: false,
      reason: "chemin",
      message: `« ${ref.path} » traverse une référence vers « ${ref.endTable} » : la ligne liée n'est pas lue à cette étape`,
    };
  }

  try {
    const value = await read({ table: ref.endTable, column: ref.endColumn, row: record.row });
    return {
      ok: true,
      value: {
        reference: ref.reference,
        table: ref.endTable,
        column: ref.endColumn,
        value,
        text: referenceToText(value),
      },
    };
  } catch (error) {
    return {
      ok: false,
      reason: "lecture",
      message: `lecture impossible : ${describeError(error)}`,
    };
  }
}

/** Résout plusieurs références sur le MÊME enregistrement. */
export async function resolveReferences(
  inputs: readonly unknown[],
  schema: ReferenceSchema | undefined,
  record: ReferenceRecord,
  read: ReferenceReader
): Promise<ReferenceResult<ResolvedReference>[]> {
  const out: ReferenceResult<ResolvedReference>[] = [];
  for (const input of inputs) {
    out.push(await resolveReference(input, schema, record, read));
  }
  return out;
}

// ---------------------------------------------------------------------------
// Utilitaires publics
// ---------------------------------------------------------------------------

/**
 * Vrai si la chaîne **prétend** être une référence (commence par `#` après les
 * espaces de bord) et qu'elle est acceptée par le schéma.
 *
 * Sert à décider « est-ce une référence ? » **sans** tenter de la résoudre.
 */
export function isReference(input: unknown, schema: ReferenceSchema | undefined): boolean {
  return validateReference(input, schema).ok;
}

/**
 * Le texte d'une valeur de DONNÉE, jamais interprété.
 *
 * `undefined`, `null`, `NaN` et les structures donnent `""` : un champ
 * utilisateur ne doit jamais afficher `"undefined"`, `"null"` ni du JSON.
 * Même règle que `toInputText` (`inputBinding.ts`).
 */
export function referenceToText(value: unknown): string {
  if (typeof value === "string") return value;
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  if (typeof value === "boolean") return value ? "true" : "false";
  return "";
}

/**
 * Décrit une erreur sans jamais exposer son contenu de façon structurée : on
 * ne renvoie que le message d'une `Error`, ou `String(...)` borné.
 */
function describeError(error: unknown): string {
  if (error instanceof Error) return error.message;
  const text = String(error);
  return text.length > 120 ? `${text.slice(0, 120)}…` : text;
}

// ---------------------------------------------------------------------------
// Limites — à conserver avec le module
// ---------------------------------------------------------------------------
//
// L1. **Aucune persistance.** Le module ne stocke rien : la référence vit dans
//     la chaîne que l'appelant lui donne. Le stockage hors DSL relève d'un
//     registre, hors périmètre de cette étape (l'inspecteur n'est pas branché).
//
// L2. **Aucune intégration Grist.** `grist.onRecord()` n'est pas appelé : le
//     module ignore totalement Grist. Le schéma et l'enregistrement sont
//     fournis par l'appelant.
//
// L3. **`RefList` refusées.** Une liste désigne plusieurs lignes par ligne de
//     départ : le motif `reflist` est distinct de `forme`, pour que l'appelant
//     puisse présenter « pas encore pris en charge » plutôt que « invalide ».
//
// L4. **Descente `Ref` non résolue.** La validation **accepte** `#Projects.owner.name`
//     quand le schéma déclare `owner` en `Ref:People` ; la résolution, elle,
//     refuse (`chemin`) car la ligne liée n'est pas chargée. Lire cette ligne
//     demanderait une lecture Grist supplémentaire et un accès `full` : décision
//     à prendre dans une étape dédiée.
//
// L5. **Schéma explicite obligatoire.** Sans schéma, toute référence est
//     refusée (`schema`). Le module ne déduit jamais un schéma de données
//     rencontrées.
//
// L6. **Noms de tables RÉELLES, jamais de sources logiques.** Le module ne
//     consulte pas le mapping Grist (`mapColumnNames`) : `#Projects` désigne la
//     table `Projects` du document, pas un nom logique de binding.
//
// L7. **Pas de numérotation ni de formats.** La valeur scalaire est convertie
//     par `referenceToText` ; aucune locale, aucun format de date n'est appliqué.
//
// L8. **Une référence n'est pas un texte libre.** Le module ne retient pas la
//     chaîne saisie au-delà de la validation : il n'y a aucune interpolation
//     (`#A.b et #A.c`) et jamais de composition de chaînes à partir de données.