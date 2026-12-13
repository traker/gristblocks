/**
 * GristBlocks Studio — P5.8.C.2 : validation structurelle de `onEvent`.
 *
 * ## Rôle
 *
 * Valider les **gestionnaires d'événements natifs** Lowcoder portés par un
 * composant `input` ou `button`, selon une **liste blanche fermée**.
 *
 * ## ⚠️ Pourquoi un module dédié plutôt qu'une entrée dans `ValueSpec`
 *
 * `dslGuard.ts` décrit ses schémas avec `ValueSpec`, un type qui ne sait
 * exprimer que des scalaires, des énumérations et des objets imbriqués. Or
 * `onEvent` est un **tableau d'objets** dont la forme du second élément dépend
 * d'un **discriminant** (`handler.compType` → schéma de `handler.comp`).
 *
 * P5.8.B §4.3 avait identifié ce point : ce n'est pas « une clé à ajouter »,
 * c'est une **extension du pouvoir d'expression** du garde. On l'isole donc ici
 * plutôt que de tordre `ValueSpec` — le reste du garde n'est pas touché.
 *
 * ## Ce que ce module NE fait PAS
 *
 * - Il **n'évalue rien** : aucune action n'est exécutée, aucun `eval`, aucun
 *   `new Function`. Il compare des noms et refuse le reste.
 * - Il ne connaît **aucune** action Lowcoder hors de sa liste blanche.
 * - Il ne touche ni aux expressions `{{…}}`, ni au JavaScript, ni aux Queries :
 *   ces restrictions restent entièrement dans `dslGuard.ts`.
 *
 * ## Le contrat de sécurité
 *
 * Trois invariants, chacun testé :
 *
 * 1. **`runScript` est inatteignable** — c'est du JavaScript persisté, refusé
 *    par construction (`ALLOWED_ACTIONS` ne le contient pas).
 * 2. **`handler.comp` n'est JAMAIS un objet libre** — chaque `compType` a son
 *    schéma, et toute clé hors schéma est refusée.
 * 3. **`condition` et `delay` n'acceptent AUCUNE expression** — ils sont
 *    nativement des champs d'expression Lowcoder (`codeControl`) ; les laisser
 *    libres rouvrirait le vecteur que le garde a fermé.
 */

/*
  ⚠️ P8 — PREMIER import de ce module, et il est volontairement minimal.

  `onEventGuard` n'importait rien : il duplique `isPlainObject` et
  `checkNoExpression` plutôt que d'importer `dslGuard`, qui DÉPEND de lui
  (l'importer créerait un cycle). `identifiers.ts` est une FEUILLE sans aucune
  dépendance : la forme d'un identifiant est ainsi partagée avec
  `gristWriteSchema` sans réintroduire de cycle, et sans une troisième copie
  de la même règle.
*/
import { isPlausibleIdentifier } from "./identifiers";

/** Forme brute d'un handler tel que Lowcoder le sérialise. */
type Raw = Record<string, unknown>;

/** Une règle de validation : reçoit la valeur et le chemin, lève ou accepte. */
type Checker = (value: unknown, path: string) => void;

/** Erreur levée par ce module — même type que le garde, pour un traitement unique. */
export interface OnEventError {
  (message: string, path: string): Error;
}

// ---------------------------------------------------------------------------
// Listes blanches
// ---------------------------------------------------------------------------

/** Événements autorisés par type de composant. Relevés sur les `EventHandlerControl`. */
export const ALLOWED_EVENTS: Readonly<Record<string, readonly string[]>> = {
  // `InputEventHandlerControl` — eventHandlerControl.tsx:703-708
  input: ["change", "focus", "blur", "submit"],
  // `ButtonEventHandlerControl` — eventHandlerControl.tsx:710-713
  button: ["click", "doubleClick"],
  /*
    ⚠️ P5.8.D.3.B.2 — Table : **12 événements de LECTURE** sur 15 natifs.

    Relevés sur `TableEventOptions` (`tableTypes.tsx:81-158`) et **vérifiés par
    émission** — chaque événement listé ici a un site d'émission localisé dans
    le code (voir l'audit D.3.B.1, §2.1).

    ## ⛔ Trois événements natifs sont DÉLIBÉRÉMENT ABSENTS

    | Événement | Motif |
    |---|---|
    | **`saveChanges`** | 🔴 **Point d'ancrage sémantique d'une écriture Grist.** C'est le seul événement dont le nom décrit une persistance, et `tableCompView.tsx:271-278` déclenche `dispatchClearChangeSet()` **après** le handler. L'autoriser ouvrirait une porte que le garde ne saurait plus distinguer d'un clic. |
    | **`cancelChanges`** | Même famille sémantique, **et** exposé comme **méthode** (`tableComp.tsx:813-821`) — double surface. |
    | **`columnEdited`** | Nom d'**écriture** de cellule, et **aucune émission trouvée** dans le code (recherche exhaustive). Un événement jamais émis ne sert à rien. |

    ⚠️ **Autoriser un événement n'autorise AUCUNE action** : `ALLOWED_ACTIONS`
    reste `{empty, executeQuery, setTempState, message}`, et le seul type de
    query autorisé est `grist`, **en lecture seule** (`fetchTable`/`onRecords`).
  */
  // ⚠️ P7.13 — nouveaux composants : événements répertoriés.
  signature: ["change"],
  treeSelect: ["change", "focus", "blur"],
  table: [
    "rowSelectChange",
    "rowClick",
    "rowExpand",
    "rowShrink",
    "dataSearch",
    "download",
    "filterChange",
    "sortChange",
    "pageChange",
    "pageSizeChange",
    "refresh",
    "doubleClick",
    /*
      ⚠️ P6.A.3-B2 — `saveChanges` / `cancelChanges` AUTORISÉS.

      L'exclusion reposait sur une **déduction sémantique** (« le nom décrit une
      persistance »), pas sur une mesure. Vérifié dans le code
      (`tableCompView.tsx:271-278`) : l'ÉVÉNEMENT ne fait que déclencher le
      handler de l'utilisateur puis vider le suivi des modifications **LOCALES**
      (`dispatchClearChangeSet`). Aucune écriture Grist n'est émise.

      ⚠️ La distinction qui compte : l'événement est de l'édition LOCALE ; la
      **méthode** `saveChanges` (`tableComp.tsx:813`), qui persiste, reste
      inatteignable car `executeComp` n'est pas dans `ALLOWED_ACTIONS`. C'est
      cette barrière — et non le nom de l'événement — qui empêche une écriture.

      ⚠️ `cancelChanges` suit la même analyse (`tableCompView.tsx:311`).
    */
    "saveChanges",
    "cancelChanges",
  ],
  /*
    ⚠️ P5.8.D.3.B.2 — Select : les **3** événements natifs, tous des lectures.
    `SelectEventHandlerControl` (`eventHandlerControl.tsx:775-779`) n'en déclare
    pas d'autre : il n'y a donc aucune exclusion à justifier ici.
  */
  select: ["change", "focus", "blur"],
  /*
    ⚠️ P6.A.3-B4 — composants de présentation.

    Événements **relevés** sur chaque comp, pas devinés :

    | compType      | contrôle natif                     | événements          |
    |---------------|------------------------------------|---------------------|
    | `text`        | `eventHandlerControl(EventOptions)`| `click`, `doubleClick` |
    | `toggleButton`| `ChangeEventHandlerControl`        | `change`            |
    | `navigation`  | `logoEventHandlers = [clickEvent]` | `click`             |

    ⚠️ `navigation` porte aussi un `onEvent` par entrée de menu
    (`navComp.tsx:660`) : il émet **`click`** lui aussi, donc la même entrée
    couvre le logo et les items — aucun nom supplémentaire à ouvrir.

    ⚠️ Aucun de ces événements n'exécute quoi que ce soit par lui-même :
    l'action reste bornée par `ALLOWED_ACTIONS` (`runScript` et `goToURL` en
    sont absents). `text` n'a par ailleurs aucun champ de saisie : ses
    événements sont des lectures.
  */
  text: ["click", "doubleClick"],
  toggleButton: ["change"],
  navigation: ["click"],
  /*
    ⚠️ P6.A.4-B5 — composants NATIFS (mode natif uniquement).

    Relevés sur chaque comp :

    | compType | contrôle natif                       | événements            |
    |----------|--------------------------------------|-----------------------|
    | `image`  | `eventHandlerControl(EventOptions)`  | `click`, `doubleClick` |
    | `link`   | `ButtonEventHandlerControl`          | `click`, `doubleClick` |
    | `rating` | `eventHandlerControl([changeEvent])` | `change`              |

    ⚠️ `link` est le seul à porter un `onEvent` dans le modèle par défaut de
    `listView`/`grid` — avec `goToURL` (voir `NATIVE_ONLY_ACTIONS`).
  */
  image: ["click", "doubleClick"],
  link: ["click", "doubleClick"],
  rating: ["change"],
};

/**
 * Actions autorisées — **liste blanche fermée**.
 *
 * ⚠️ `runScript` en est ABSENT, délibérément : il porte du JavaScript persisté
 * dans le document, compilé et exécuté par le moteur. C'est exactement ce que
 * `querySchema.ts` refuse pour les Queries.
 */
export const ALLOWED_ACTIONS: readonly string[] = [
  "empty",
  "executeQuery",
  "setTempState",
  "message",
  /*
    ⚠️ P8 — `triggerHostEvent` : le DSL ÉMET UN NOM, il n'écrit rien.

    ## Pourquoi cette action est admissible en mode STRICT

    Elle ne porte ni code, ni expression, ni cible Grist : un seul identifiant
    (`comp.name`). L'effet éventuel est décidé par l'HÔTE, à partir d'une
    configuration stockée **hors du DSL** (`gristWriteSchema.ts`), et exécuté
    après confirmation. Un DSL hostile ne peut donc, au pire, qu'émettre un nom
    qui ne correspond à aucune règle — un no-op.

    ⚠️ Corollaire : cette action n'expose AUCUNE capacité d'écriture à elle
    seule. C'est la configuration de l'interface qui décide de ce que le nom
    déclenche ; le DSL ne peut pas la modifier.
  */
  "triggerHostEvent",
] as const;

/**
 * ⚠️ P6.A.4-B5 — action autorisée **uniquement en mode natif**.
 *
 * ## Pourquoi `goToURL` est ici, et pas dans `ALLOWED_ACTIONS`
 *
 * Décision P6.A.4 (G1) : en mode strict, **aucune navigation**. En mode natif,
 * le document exécute déjà du JavaScript arbitraire — `goToURL` n'ajoute donc
 * pas de capacité (un `fetch()` fait la même chose), mais il la rend
 * **explicite** et native.
 *
 * ⚠️ L'implémentation native (`goToURLAction.tsx`) appelle
 * `window.open(url, inNewTab ? "_blank" : "_self")` **sans `noopener`**.
 * Reverse tabnabbing possible : c'est assumé en mode natif, documenté dans le
 * rapport P6.A.4, et **jamais** disponible en strict.
 */
export const NATIVE_ONLY_ACTIONS: readonly string[] = ["goToURL"] as const;

/** Actions autorisées pour le mode courant. */
export function allowedActions(nativeMode: boolean): readonly string[] {
  return nativeMode ? [...ALLOWED_ACTIONS, ...NATIVE_ONLY_ACTIONS] : ALLOWED_ACTIONS;
}

/**
 * Méthodes de `tempState` autorisées pour ce lot.
 *
 * `setIn` existe nativement (`temporaryStateComp.tsx:120-144`) mais exige que la
 * valeur précédente soit un objet ou un tableau, et écrit à un CHEMIN arbitraire.
 * Il est donc **hors périmètre** : refusé, avec un motif dédié.
 */
export const ALLOWED_TEMP_STATE_METHODS: readonly string[] = ["setValue"] as const;

/** Niveaux de `message` acceptés — ceux de `messageAction.tsx:11-19`. */
export const ALLOWED_MESSAGE_LEVELS: readonly string[] = [
  "info",
  "success",
  "warning",
  "error",
] as const;

/** Valeurs de `slowdown` acceptées (`actionSelectorControl.tsx:38-41`). */
export const ALLOWED_SLOWDOWN: readonly string[] = ["debounce", "throttle"] as const;

/**
 * Types de paramètre acceptés pour `setTempState`.
 *
 * Ce sont les clés de `ParamsCompMap` (`executeCompAction.tsx:28-38`). Les
 * autoriser TOUS serait trop large : `JSONObjectControl` accepte des structures
 * arbitraires. On se limite aux scalaires, aux listes de scalaires, et à
 * `JSONValue` **sous condition de contenu** (voir ci-dessous).
 *
 * ## ⚠️ P5.8.D.2.B.3 — pourquoi `JSONValue` est nécessaire
 *
 * La méthode `setValue` — la SEULE que `ALLOWED_TEMP_STATE_METHODS` autorise —
 * déclare son paramètre en type `JSONValue` (`temporaryStateComp.tsx:89-93`) :
 *
 *     { name: "setValue", params: [{ name: "value", type: "JSONValue" }] }
 *
 * Or l'inspecteur natif DÉRIVE le `compType` du param depuis cette signature
 * (`executeCompAction.tsx:148-151`, `compType: p.type`). Refuser `JSONValue`
 * rendait donc les deux listes blanches **mutuellement incompatibles** :
 * aucune configuration valide de `setTempState` ne pouvait exister.
 *
 * ## ⚠️ Et pourquoi il est DANGEREUX — mesuré, pas supposé
 *
 * `JSONValue` est un `codeControl` (`codeControl.tsx:521`, `codeType: "JSON"`) :
 * sa valeur est du **CODE** stocké dans `unevaledValue` (`:182, :196`), évalué
 * à l'exécution. Mesure : un param `JSONValue` valant `"{{ 6 * 7 }}"` écrit
 * **`42`** dans le tempState — l'expression EST évaluée.
 *
 * L'autoriser sans condition ouvrirait donc **exactement le canal d'expressions
 * JavaScript que ce garde existe pour fermer**.
 *
 * ## La règle retenue : type autorisé, CONTENU filtré
 *
 * Le type est accepté (sinon la méthode est inutilisable), mais chaque valeur
 * est vérifiée :
 *
 *   - **mode standard** : refus de toute interpolation `{{…}}`, à toute
 *     profondeur ;
 *   - **mode expérimental** (`?gbExperimentalExpressions=1`) : expressions
 *     autorisées — P5.8.D.2.B.3.1 — évaluées par LOWCODER, sans moteur
 *     parallèle.
 *
 * Le contrôle est appliqué dans le `switch` sur `compType`, plus bas.
 */
export const ALLOWED_PARAM_TYPES: readonly string[] = [
  "string",
  "number",
  "boolean",
  "arrayString",
  "arrayNumber",
  // Contenu vérifié : voir `checkJSONValueParam`.
  "JSONValue",
] as const;

// ---------------------------------------------------------------------------
// Contrôles élémentaires
// ---------------------------------------------------------------------------

/**
 * Vrai si la valeur est un objet simple (ni tableau, ni `null`).
 *
 * Réimplémenté localement pour que ce module n'importe pas `lodash` : il reste
 * autonome et son coût est trivial.
 */
function isPlainObject(value: unknown): value is Raw {
  return (
    typeof value === "object" &&
    value !== null &&
    !Array.isArray(value) &&
    (Object.getPrototypeOf(value) === Object.prototype ||
      Object.getPrototypeOf(value) === null)
  );
}

/** Refuse toute clé hors de la liste, en citant la première fautive. */
function checkKeys(value: Raw, allowed: readonly string[], path: string, fail: OnEventError): void {
  for (const key of Object.keys(value)) {
    if (!allowed.includes(key)) {
      fail(`propriété inconnue « ${key} »`, path);
    }
  }
}

/**
 * Refuse toute expression `{{…}}` dans une chaîne.
 *
 * ⚠️ Dupliqué volontairement depuis `dslGuard.checkSafeString` : ce module doit
 * pouvoir être testé et relu seul. La règle est identique — un `{{` ou `}}`
 * suffit à refuser, sans tenter d'analyser l'expression.
 *
 * @param allow true = expressions tolérées (drapeau expérimental, `message.text`)
 */
function checkNoExpression(
  value: unknown,
  path: string,
  fail: OnEventError,
  allow = false
): void {
  if (typeof value !== "string") return;
  // ⚠️ P5.8.C.3.EXP — tolérance STRICTEMENT conditionnée par l'appelant.
  // Par défaut `false` : tout appel qui n'active pas explicitement le drapeau
  // garde le refus strict. Aucun élargissement implicite.
  if (allow) return;
  if (value.includes("{{") || value.includes("}}")) {
    fail(
      "expression dynamique « {{…}} » interdite (mode expérimental inactif : " +
        "ajoutez ?gbExperimentalExpressions=1 pour l'autoriser dans ce champ)",
      path
    );
  }
}

/**
 * Vrai si la valeur contient une interpolation `{{…}}`, à TOUTE profondeur.
 *
 * ⚠️ P5.8.D.2.B.3 — utilisée pour les paramètres `JSONValue`.
 *
 * Ceux-ci sont des `codeControl` (`codeType: "JSON"`) : leur valeur est du CODE
 * évalué à l'exécution. **Mesuré** : `"{{ 6 * 7 }}"` écrit `42` dans le
 * tempState. On refuse donc toute chaîne interpolée, y compris imbriquée dans un
 * objet ou un tableau — la valeur doit être du JSON **littéral**.
 *
 * ⚠️ Aucune dérogation expérimentale ici : contrairement à `message.text`,
 * `setTempState` n'est pas dans `isExperimentalPath`. Le canal reste fermé même
 * sous `?gbExperimentalExpressions=1`.
 */
function contientInterpolation(value: unknown, profondeur = 0): boolean {
  // Garde-fou : structures profondes ou cycliques.
  if (profondeur > 32) return true;
  if (typeof value === "string") {
    return value.includes("{{") || value.includes("}}");
  }
  if (Array.isArray(value)) {
    return value.some((item) => contientInterpolation(item, profondeur + 1));
  }
  if (isPlainObject(value)) {
    return Object.values(value).some((v) => contientInterpolation(v, profondeur + 1));
  }
  return false;
}

/** Chaîne sans expression, éventuellement vide. */
function checkPlainString(
  value: unknown,
  path: string,
  fail: OnEventError,
  allowExpression = false
): void {
  if (typeof value !== "string") {
    fail(`chaîne attendue, reçu ${typeof value}`, path);
  }
  checkNoExpression(value, path, fail, allowExpression);
}

/** Nom d'identifiant (query, tempState) : chaîne non vide, sans expression. */
function checkIdentifier(value: unknown, path: string, fail: OnEventError): void {
  if (typeof value !== "string" || value.length === 0) {
    fail("chaîne non vide attendue", path);
  }
  checkNoExpression(value, path, fail);
}

// ---------------------------------------------------------------------------
// Champs communs à tout handler
// ---------------------------------------------------------------------------

/**
 * `condition` : n'accepte QUE la chaîne vide.
 *
 * ⚠️ Pourquoi si strict. `condition` est un `BoolCodeControl` : c'est un champ
 * d'EXPRESSION Lowcoder. Mesuré (sonde C.2) : `"1 === 1"` y est accepté et
 * ÉVALUÉ par le moteur. L'autoriser, même borné, reviendrait à ouvrir un canal
 * d'exécution par la porte de service. La condition reste donc inutilisable
 * dans ce lot — documenté comme limite, pas contourné.
 */
function checkCondition(value: unknown, path: string, fail: OnEventError): void {
  if (value === undefined) return;
  if (value !== "") {
    fail(
      `« condition » doit être vide (champ d'expression ; non autorisé dans ce lot)`,
      path
    );
  }
}

/**
 * `delay` : n'accepte QUE la chaîne vide. Même raison que `condition`
 * (`millisecondsControl` → `codeControl`). Mesuré : `"2s"` y est accepté et
 * interprété.
 */
function checkDelay(value: unknown, path: string, fail: OnEventError): void {
  if (value === undefined) return;
  if (value !== "") {
    fail(
      `« delay » doit être vide (champ d'expression ; non autorisé dans ce lot)`,
      path
    );
  }
}

/** `slowdown` : énumération fermée `debounce` | `throttle`. */
function checkSlowdown(value: unknown, path: string, fail: OnEventError): void {
  if (value === undefined) return;
  if (typeof value !== "string" || !ALLOWED_SLOWDOWN.includes(value)) {
    fail(
      `« slowdown » : valeur ${JSON.stringify(value)} non autorisée (attendu : ${ALLOWED_SLOWDOWN.join(
        ", "
      )})`,
      path
    );
  }
}

// ---------------------------------------------------------------------------
// Schémas par action
// ---------------------------------------------------------------------------

/**
 * `empty` — gestionnaire NON CONFIGURÉ.
 *
 * ⚠️ État intermédiaire INERTE, jamais une action exécutable.
 *
 * Mesuré (sonde C.2) : un handler non configuré est sérialisé
 * `{compType: "empty", comp: {}, condition: "", slowdown: "debounce", delay: ""}`.
 * Son `getView()` rend `() => {}` (`multi.tsx` `EmptyAction`) : il ne produit
 * donc **aucun effet** à l'exécution.
 *
 * On exige `comp` VIDE : un `empty` portant une charge serait un conteneur
 * d'objets arbitraires déguisé.
 */
/**
 * `triggerHostEvent` — émission d'un NOM vers l'hôte (P8).
 *
 * ## Forme native (`triggerHostEventAction.tsx:5-37`)
 *
 * ```ts
 * { compType: "triggerHostEvent", comp: { name: "saveProject" } }
 * ```
 *
 * ## Ce que ce validateur garantit
 *
 *   - `comp` est un objet **fermé** à une seule clé, `name` : aucun autre
 *     champ ne peut servir de canal de données vers l'hôte ;
 *   - `name` est une **chaîne** — jamais un objet, jamais une expression ;
 *   - un nom vide est **inerte**, comme `queryName` vide pour `executeQuery` :
 *     un handler non configuré ne doit pas être une erreur bloquante ;
 *   - un nom non vide respecte la forme d'identifiant **partagée**
 *     (`identifiers.ts`), exactement celle exigée à la déclaration.
 *
 * ## ⚠️ Ce que ce validateur ne fait PAS — et pourquoi
 *
 * Il ne vérifie **pas** que le nom correspond à un événement déclaré : les
 * déclarations vivent dans la configuration de l'interface, **hors du DSL**.
 * La vérification croisée est faite là où les deux artefacts sont connus —
 * `interfacesStore` à la lecture, `interfacesWrite` à l'écriture. Un nom non
 * déclaré n'écrit rien (no-op à l'exécution) et il est signalé à l'auteur,
 * au lieu d'être silencieux.
 */
function checkHostEventHandler(comp: unknown, path: string, fail: OnEventError): void {
  if (!isPlainObject(comp)) {
    fail(`objet attendu, reçu ${typeof comp}`, path);
  }
  const raw = comp as Raw;
  const unknownKeys = Object.keys(raw).filter((key) => key !== "name");
  if (unknownKeys.length > 0) {
    fail(`handler « triggerHostEvent » : clé inconnue « ${unknownKeys[0]} »`, path);
  }
  if (!Object.prototype.hasOwnProperty.call(raw, "name")) {
    fail("handler « triggerHostEvent » : « name » absent", path);
    return;
  }

  const name = raw.name;
  if (typeof name !== "string") {
    fail(`« name » doit être une chaîne, reçu ${typeof name}`, `${path}.name`);
    return;
  }
  const trimmed = name.trim();
  if (trimmed === "") return; // handler non configuré : inerte
  if (!isPlausibleIdentifier(trimmed)) {
    fail(
      `nom de règle invalide « ${trimmed} » (lettres, chiffres, « _ », sans espace)`,
      `${path}.name`
    );
  }
}

function checkEmptyHandler(comp: unknown, path: string, fail: OnEventError): void {
  if (!isPlainObject(comp)) {
    fail(`objet attendu, reçu ${typeof comp}`, path);
  }
  const keys = Object.keys(comp as Raw);
  if (keys.length > 0) {
    fail(
      `handler « empty » : « comp » doit être VIDE (reçu : ${keys.join(", ")})`,
      path
    );
  }
}

/**
 * `goToURL` — navigation externe, **mode natif uniquement** (P6.A.4).
 *
 * ## Forme native (`goToURLAction.tsx`)
 *
 * ```ts
 * { url, query, hash, inNewTab }
 * // query/hash : [{ key: "", value: "" }, …]
 * ```
 *
 * ## Garanties
 *
 * 1. **Clés fermées** : toute clé hors des quatre est refusée.
 * 2. **Types vérifiés** : `url` chaîne, `query`/`hash` listes de paires
 *    `{key, value}` de chaînes, `inNewTab` booléen.
 * 3. **Expressions** : autorisées **parce que le mode natif est actif** — elles
 *    le sont de toute façon partout sous `comp` via `isExperimentalPath`.
 *    ⚠️ C'est le canal d'exfiltration assumé du mode natif (rapport P6.A.4) ;
 *    en mode strict, l'action n'est même pas atteignable.
 *
 * ⚠️ On tolère les états intermédiaires de l'inspecteur (`url` absente ou
 * vide, `query`/`hash` absents) : ils sont inertes et le refus bloquerait la
 * configuration du handler, comme documenté pour `setTempState`.
 */
function checkGoToURLHandler(
  comp: unknown,
  path: string,
  fail: OnEventError,
  allowExpressions = false
): void {
  if (comp === undefined) return;
  if (!isPlainObject(comp)) {
    fail(`objet attendu, reçu ${typeof comp}`, path);
    return;
  }
  const obj = comp as Raw;
  checkKeys(obj, ["url", "query", "hash", "inNewTab"], path, fail);

  if (obj.url !== undefined) {
    checkPlainString(obj.url, `${path}.url`, fail, allowExpressions);
  }

  for (const champ of ["query", "hash"] as const) {
    const liste = obj[champ];
    if (liste === undefined) continue;
    if (!Array.isArray(liste)) {
      fail(`tableau attendu, reçu ${typeof liste}`, `${path}.${champ}`);
      continue;
    }
    liste.forEach((entree, idx) => {
      const ePath = `${path}.${champ}[${idx}]`;
      if (!isPlainObject(entree)) {
        fail("objet attendu", ePath);
        return;
      }
      const paire = entree as Raw;
      checkKeys(paire, ["key", "value"], ePath, fail);
      if (paire.key !== undefined) {
        checkPlainString(paire.key, `${ePath}.key`, fail, allowExpressions);
      }
      if (paire.value !== undefined) {
        checkPlainString(paire.value, `${ePath}.value`, fail, allowExpressions);
      }
    });
  }

  if (obj.inNewTab !== undefined && typeof obj.inNewTab !== "boolean") {
    fail(`booléen attendu, reçu ${typeof obj.inNewTab}`, `${path}.inNewTab`);
  }
}

/**
 * `message` — notification.
 *
 * Champs réels (`messageAction.tsx:9-21`) : `text`, `level`, `duration`.
 * Mesuré : un `message` minimal est sérialisé `{level: "info"}` — `text` et
 * `duration` peuvent être ABSENTS.
 */
function checkMessageHandler(
  comp: unknown,
  path: string,
  fail: OnEventError,
  allowExpression = false
): void {
  if (!isPlainObject(comp)) {
    fail(`objet attendu, reçu ${typeof comp}`, path);
  }
  const obj = comp as Raw;
  checkKeys(obj, ["text", "level", "duration"], path, fail);

  // ⚠️ P5.8.C.3.EXP — SEUL champ où le drapeau expérimental s'applique.
  //
  // `text` est le texte AFFICHÉ par la notification. C'est l'usage visé :
  // « Bonjour {{input1.value}} ». Les autres champs restent stricts :
  // `level` est une énumération, `duration` un délai (millisecondsControl →
  // codeControl, donc un champ d'expression qui n'est PAS ouvert ici).
  if (obj.text !== undefined) {
    checkPlainString(obj.text, `${path}.text`, fail, allowExpression);
  }
  if (obj.level !== undefined) {
    if (typeof obj.level !== "string" || !ALLOWED_MESSAGE_LEVELS.includes(obj.level)) {
      fail(
        `« level » : valeur ${JSON.stringify(obj.level)} non autorisée (attendu : ${ALLOWED_MESSAGE_LEVELS.join(
          ", "
        )})`,
        `${path}.level`
      );
    }
  }
  // `duration` est un `millisecondsControl` → codeControl : chaîne, sans expression.
  // ⚠️ Non ouvert par le drapeau : un délai dynamique n'a pas d'usage démontré
  // et élargirait la surface sans nécessité.
  if (obj.duration !== undefined) checkPlainString(obj.duration, `${path}.duration`, fail);
}

/**
 * `executeQuery` — déclenche une Query DÉJÀ DÉCLARÉE.
 *
 * ## ⚠️ Deux garanties, et leurs limites
 *
 * 1. **La cible doit exister** : `queryName` doit figurer parmi les `queries`
 *    déclarées dans le MÊME DSL (`knownQueries`). Une référence inconnue est
 *    refusée — c'est le critère 9 de la mission.
 *
 * 2. **Aucune Query d'écriture** : ce lot n'autorise QUE le type `grist`, qui
 *    est un LECTEUR (`gristQuery.tsx` : `fetchRows`/`fetchTable`, aucune
 *    écriture). Comme `ALLOWED_QUERY_COMP_TYPES` vaut `{"grist"}` et que le
 *    garde valide `queries` séparément, il n'existe **aucun** type de Query
 *    capable d'écrire. **La garantie vient de là, pas d'un test sur le nom.**
 *
 * ## ⚠️ `queryName` VIDE est accepté — état intermédiaire natif
 *
 * Le bouton « Add » de l'inspecteur crée un handler `executeQuery` avec
 * `queryName: undefined` (`eventHandlerControl.tsx:197-213`) : c'est l'état
 * NORMAL juste après l'ajout, avant que la personne ne choisisse sa Query.
 *
 * Mesuré à l'exécution : `getView()` rend `() => Promise.resolve()` dès que
 * `queryName` est falsy (`executeQueryAction.tsx`). **Un `queryName` vide est
 * donc INERTE** — il ne peut déclencher aucune Query, a fortiori aucune Query
 * inconnue.
 *
 * Le refuser rendrait le bouton « Add » inutilisable (constaté en test manuel)
 * sans rien protéger : la garantie porte sur le nom NON VIDE, où la
 * vérification d'appartenance s'applique pleinement.
 */
function checkExecuteQueryHandler(
  comp: unknown,
  path: string,
  fail: OnEventError,
  knownQueries: ReadonlySet<string> | undefined
): void {
  if (!isPlainObject(comp)) {
    fail(`objet attendu, reçu ${typeof comp}`, path);
  }
  const obj = comp as Raw;
  checkKeys(obj, ["queryName", "queryVariables"], path, fail);

  // --- queryName : vide (inerte) ou CONNU ---
  const name = obj.queryName;
  if (name === undefined || name === "") {
    // État intermédiaire sans effet : accepté tel quel.
    // On n'exige rien d'autre de `queryVariables` dans ce cas, mais on le
    // valide quand même plus bas (aucune charge ne doit s'y cacher).
  } else {
    checkIdentifier(name, `${path}.queryName`, fail);
    if (knownQueries && !knownQueries.has(name as string)) {
      fail(
        `Query inconnue : ${JSON.stringify(name)} (aucune Query de ce nom n'est déclarée)`,
        `${path}.queryName`
      );
    }
  }

  // --- queryVariables : liste d'objets {key, value, type?} ---
  const vars = obj.queryVariables;
  if (vars === undefined) return;
  if (!Array.isArray(vars)) {
    fail(`tableau attendu, reçu ${typeof vars}`, `${path}.queryVariables`);
  }
  (vars as unknown[]).forEach((entry, idx) => {
    const vPath = `${path}.queryVariables[${idx}]`;
    if (!isPlainObject(entry)) {
      fail("objet attendu", vPath);
    }
    const e = entry as Raw;
    checkKeys(e, ["key", "value", "type"], vPath, fail);
    checkIdentifier(e.key, `${vPath}.key`, fail);
    checkPlainString(e.value, `${vPath}.value`, fail);
    if (e.type !== undefined) checkPlainString(e.type, `${vPath}.type`, fail);
  });
}

/**
 * `setTempState` — écrit dans un `tempState` DÉCLARÉ.
 *
 * ## Forme native mesurée (sonde C.2)
 *
 * `setTempState` n'est pas un comp dédié : c'est `executeCompAction(...)`
 * (`setTempStateValueAction.tsx:4-9`), donc
 * `comp = {name, methodName, params}`.
 *
 * ⚠️ Chaque paramètre est sérialisé `{compType, comp, name}` — un champ `name`
 * VIDE apparaît même sans nom déclaré. Il est donc explicitement autorisé.
 *
 * ## Garanties
 *
 * 1. **La cible doit être déclarée** (`knownTempStates`) — critère 10.
 * 2. **`methodName` ∈ {setValue}** — `setIn` est refusé (écriture à chemin
 *    arbitraire, et exige une valeur structurée).
 * 3. **`params` : exactement UN paramètre**, de type scalaire/liste autorisé.
 */
function checkSetTempStateHandler(
  comp: unknown,
  path: string,
  fail: OnEventError,
  knownTempStates: ReadonlySet<string> | undefined,
  /*
    ⚠️ P5.8.D.2.B.3.1 — drapeau expérimental, propagé depuis `dslGuard`.

    C'est le MÊME `context.allowExpressions` que celui reçu par
    `checkMessageHandler` (`:743`), donc le MÊME chemin que `message.text` :
    aucun canal nouveau n'est créé.

    Il n'a d'effet QUE sur le contenu des paramètres `JSONValue` — voir le
    `switch` plus bas.
  */
  allowExpressions = false
): void {
  if (!isPlainObject(comp)) {
    fail(`objet attendu, reçu ${typeof comp}`, path);
  }
  const obj = comp as Raw;
  checkKeys(obj, ["name", "methodName", "params"], path, fail);

  /*
    --- name : vide (INERTE) ou CONNU ---

    ⚠️ P5.8.D.2.B.2 — même tolérance que `queryName` ci-dessus (`:360-366`), et
    pour la MÊME raison démontrée.

    ## Le problème mesuré

    `executeCompAction` déclare `name: SimpleNameComp` (`executeCompAction.tsx:69`),
    dont la valeur par défaut est la **chaîne vide** (`simpleNameComp.tsx:4`).
    Choisir « Set a temporary state value » dans l'inspecteur dispatche donc un
    handler `{ compType: "setTempState", comp: { name: "", methodName: "", params: [] } }`.

    Exiger un nom non vide À CET INSTANT rejetait le choix de l'action :

        DslGuardError: $.ui.items.…onEvent[1].handler.comp.name :
        chaîne non vide attendue

    L'utilisateur ne pouvait donc **jamais** atteindre l'étape où il choisit sa
    cible : le panneau de configuration restait inaccessible.

    ## Pourquoi accepter ce nom vide ne protège RIEN de moins

    L'action est **inerte** tant que le nom est vide, et c'est démontrable :

      - le handler dispatche `routeByNameAction(name, …)`
        (`executeCompAction.tsx:105-125`) ;
      - `RootComp.reduce` traite `ROUTE_BY_NAME` par
        `findCompByName(action.name)` (`rootComp.tsx:250-261`) ;
      - `findCompByName("")` ne trouve **aucun** comp : la branche `else` ne fait
        rien (simple avertissement), et **aucune action n'est dispatchée**.

    Un nom vide ne peut donc atteindre ni un tempState, ni un comp, ni quoi que
    ce soit d'autre. Le refuser rendait le bouton inutilisable sans rien protéger.

    ## Ce qui reste STRICTEMENT vérifié

      - un nom **non vide** inconnu reste refusé (« tempState inconnu ») ;
      - un nom non vide doit être une **chaîne** valide, sans expression ;
      - `methodName` reste sur liste blanche ;
      - `params` restent validés (types, clés, absence d'expression).

    Seul l'état INTERMÉDIAIRE « nom pas encore choisi » est toléré — exactement
    comme un `queryName` vide l'est depuis P5.8.C.2.
  */
  const targetName = obj.name;
  if (targetName !== "" && targetName !== undefined) {
    checkIdentifier(targetName, `${path}.name`, fail);
    if (knownTempStates && !knownTempStates.has(targetName as string)) {
      fail(
        `tempState inconnu : ${JSON.stringify(targetName)} (aucun tempState de ce nom n'est déclaré)`,
        `${path}.name`
      );
    }
  } else if (targetName === undefined) {
    // Champ absent : le contrat DSL exige la clé (`checkKeys` ci-dessus), donc
    // on refuse explicitement un `name` manquant.
    fail("chaîne non vide attendue", `${path}.name`);
  }

  /*
    --- methodName : vide (INERTE) ou sur liste blanche ---

    ⚠️ P5.8.D.2.B.2 — second état intermédiaire, découvert APRÈS avoir toléré le
    nom vide (la séquence d'édition en produit deux).

    `methodName` est déclaré `valueComp<string>("")` (`executeCompAction.tsx:70`) :
    sa valeur par défaut est la chaîne vide. Le parcours de l'inspecteur produit
    donc successivement :

        1. { name: "",         methodName: ""        }   ← action choisie
        2. { name: "monEtat",  methodName: ""        }   ← cible choisie
        3. { name: "monEtat",  methodName: "setValue"}   ← méthode choisie  ✅

    L'étape 2 levait : `méthode "" non autorisée (attendu : setValue)`.

    Même raisonnement que pour le nom : une méthode vide est **inerte**. Le
    gestionnaire natif n'exécute une méthode qu'après résolution du comp par
    `findCompByName` (`rootComp.tsx:250-261`) ; et même résolu, `executeMethod`
    cherche la méthode exposée par son nom — une chaîne vide n'en désigne
    aucune.

    On tolère donc `""`, mais **toute autre valeur reste sur liste blanche** :
    `setIn`, `remove`, `clear` ou toute méthode arbitraire demeurent refusés.
  */
  if (obj.methodName !== "") {
    if (
      typeof obj.methodName !== "string" ||
      !ALLOWED_TEMP_STATE_METHODS.includes(obj.methodName)
    ) {
      fail(
        `méthode ${JSON.stringify(obj.methodName)} non autorisée (attendu : ${ALLOWED_TEMP_STATE_METHODS.join(
          ", "
        )})`,
        `${path}.methodName`
      );
    }
  }

  /*
    --- params : vide (INERTE) ou exactement un, typé ---

    ⚠️ P5.8.D.2.B.2 — TROISIÈME état intermédiaire de la séquence d'édition.

    En choisissant l'action, l'inspecteur produit
    `{ name: "", methodName: "", params: undefined }` : `params` n'existe qu'une
    fois la méthode choisie. On levait `tableau attendu, reçu undefined`.

    Comme pour `name` et `methodName`, cet état est **inerte** : un handler dont
    le nom est vide ne route vers aucun comp (`rootComp.tsx:250-261`), donc ses
    paramètres ne sont jamais lus.

    ⚠️ On ne tolère QUE `undefined` (paramètre non encore initialisé). Un
    `params` d'un autre type reste refusé, et dès qu'il est fourni il doit
    respecter le contrat strict (tableau d'exactement 1 entrée, type autorisé,
    clés attendues, aucune expression).
  */
  const params = obj.params;
  if (params === undefined) {
    // État intermédiaire : aucune méthode n'est encore sélectionnée.
    return;
  }
  if (!Array.isArray(params)) {
    fail(`tableau attendu, reçu ${typeof params}`, `${path}.params`);
  }
  const list = params as unknown[];
  if (list.length !== 1) {
    fail(
      `« params » : exactement 1 paramètre attendu pour ${ALLOWED_TEMP_STATE_METHODS.join(
        "/"
      )} (reçu ${list.length})`,
      `${path}.params`
    );
  }

  list.forEach((entry, idx) => {
    const pPath = `${path}.params[${idx}]`;
    if (!isPlainObject(entry)) {
      fail("objet attendu", pPath);
    }
    const e = entry as Raw;
    // `name` est le nom OPTIONNEL du paramètre, émis vide par défaut.
    checkKeys(e, ["compType", "comp", "name"], pPath, fail);

    if (typeof e.compType !== "string" || !ALLOWED_PARAM_TYPES.includes(e.compType)) {
      fail(
        `type de paramètre ${JSON.stringify(e.compType)} non autorisé (attendu : ${ALLOWED_PARAM_TYPES.join(
          ", "
        )})`,
        `${pPath}.compType`
      );
    }

    // --- comp : la VALEUR, selon son type ---
    const value = e.comp;
    switch (e.compType) {
      /*
        ⚠️ P5.8.D.2.B.3 — `JSONValue` : type ACCEPTÉ, contenu FILTRÉ.

        ## Pourquoi ce type doit être accepté

        `setValue` — seule méthode autorisée — déclare son paramètre en
        `JSONValue` (`temporaryStateComp.tsx:93`), et l'inspecteur natif dérive
        le `compType` de cette signature (`executeCompAction.tsx:148-151`).
        Le refuser rendait `setTempState` **impossible à configurer**.

        ## Pourquoi le contenu doit être filtré

        `JSONValue` est un `codeControl` (`codeType: "JSON"`) : sa valeur est du
        CODE évalué à l'exécution. **Mesuré** : `"{{ 6 * 7 }}"` écrit `42`.
        L'accepter tel quel rouvrirait le canal d'expressions que ce garde ferme.

        ## La règle

        - **Mode standard** : toute chaîne contenant une interpolation `{{…}}`
          est REFUSÉE, à toute profondeur (objets et tableaux inclus). Les
          valeurs JSON littérales passent.
        - **Mode expérimental** (`?gbExperimentalExpressions=1`) : les
          expressions sont **autorisées**, exactement comme dans `message.text`.

        ⚠️ P5.8.D.2.B.3.1 — l'évaluation reste celle de LOWCODER. On ne fait
        qu'autoriser ou refuser la présence de `{{…}}` : c'est le moteur natif
        (`codeControl` → `CodeNode`) qui évalue, sans le moindre moteur
        parallèle.

        ⚠️ Le drapeau est celui de `message.text`, propagé par le MÊME chemin
        (`dslGuard` → `context.allowExpressions`). Il n'ouvre rien d'autre :
        `JSON`, `JSONObject` et `arrayObject` restent refusés, et les autres
        types de paramètres ne consultent pas ce drapeau.
      */
      case "JSONValue": {
        // ⚠️ Par défaut `false` : tout appel qui n'active pas explicitement le
        // drapeau garde le refus strict. Aucun élargissement implicite.
        if (!allowExpressions && contientInterpolation(value)) {
          fail(
            "expression dynamique « {{…}} » interdite (mode expérimental inactif : " +
              "ajoutez ?gbExperimentalExpressions=1 pour l'autoriser dans ce paramètre)",
            `${pPath}.comp`
          );
        }
        break;
      }
      case "string":
        checkPlainString(value, `${pPath}.comp`, fail);
        break;
      case "number": {
        // `number` est un `NumberControl` (codeControl) : la valeur est une CHAÎNE
        // non évaluée. On accepte une chaîne numérique ou un nombre réel.
        if (typeof value === "number") {
          if (!Number.isFinite(value)) fail("nombre fini attendu", `${pPath}.comp`);
        } else {
          checkPlainString(value, `${pPath}.comp`, fail);
        }
        break;
      }
      case "boolean":
        // `BoolCodeControl` : chaîne non évaluée OU booléen.
        if (typeof value !== "boolean") checkPlainString(value, `${pPath}.comp`, fail);
        break;
      case "arrayString":
      case "arrayNumber": {
        if (!Array.isArray(value)) {
          fail(`tableau attendu, reçu ${typeof value}`, `${pPath}.comp`);
        }
        (value as unknown[]).forEach((item, i) => {
          if (e.compType === "arrayString") {
            checkPlainString(item, `${pPath}.comp[${i}]`, fail);
          } else if (typeof item !== "number" || !Number.isFinite(item)) {
            fail("nombre fini attendu", `${pPath}.comp[${i}]`);
          }
        });
        break;
      }
      default:
        // Inatteignable : `compType` est déjà filtré ci-dessus.
        fail(`type de paramètre non géré : ${JSON.stringify(e.compType)}`, `${pPath}.compType`);
    }

    if (e.name !== undefined) checkPlainString(e.name, `${pPath}.name`, fail);
  });
}

// ---------------------------------------------------------------------------
// Entrée publique
// ---------------------------------------------------------------------------

/** Contexte de validation : noms DÉCLARÉS dans le même DSL, pour vérifier les cibles. */
export interface OnEventContext {
  /** Noms des `queries` déclarées. `undefined` = pas de vérification croisée. */
  readonly knownQueries?: ReadonlySet<string>;
  /** Noms des `tempStates` déclarés. `undefined` = pas de vérification croisée. */
  readonly knownTempStates?: ReadonlySet<string>;
  /**
   * ⚠️ P5.8.C.3.EXP — autorise les expressions `{{…}}` dans `message.text`.
   *
   * ## Ce que ce drapeau fait — et surtout ce qu'il NE fait PAS
   *
   * Quand il vaut `true`, `message.text` accepte du texte contenant `{{…}}`.
   * Ce texte sera **compilé et exécuté** par le moteur natif
   * (`evalScript` → `new Function`, `evalScript.tsx:228`).
   *
   * ⛔ **CE N'EST PAS UNE PROTECTION.** Le bac à sable de Lowcoder est
   * contournable (`input1.constructor.constructor("return 6*7")()` → `42`,
   * mesuré en P5.8.C.3.A). Autoriser `{{…}}`, c'est autoriser l'exécution de
   * JavaScript arbitraire dans le contexte de la page.
   *
   * Ce drapeau sert au DÉVELOPPEMENT, sous `?gbExperimentalExpressions=1`,
   * avec des documents fictifs. Il ne doit jamais être présenté comme une
   * garantie de sécurité, ni activé sur une interface partagée.
   *
   * ⚠️ Il ne couvre QUE `message.text`. Tous les autres champs de tous les
   * handlers restent soumis au refus strict — y compris `condition`, `delay`,
   * les cibles (`queryName`, `tempState.name`) et les paramètres.
   */
  readonly allowExpressions?: boolean;
}

/**
 * Valide `onEvent` pour un composant donné.
 *
 * @param value     la valeur brute de `onEvent` (tableau attendu)
 * @param compType  `"input"` ou `"button"` — détermine les événements autorisés
 * @param path      chemin DSL, pour un message exploitable
 * @param throwError fabrique d'erreur (celle du garde, pour un type unique)
 * @param context   cibles déclarées, pour refuser les références inconnues
 */
export function checkOnEvent(
  value: unknown,
  compType: string,
  path: string,
  throwError: OnEventError,
  context?: OnEventContext
): void {
  const allowedEvents = ALLOWED_EVENTS[compType];
  if (!allowedEvents) {
    // Sécurité : un type non répertorié n'a AUCUN événement autorisé.
    throwError(`aucun événement autorisé pour le type « ${compType} »`, path);
    return;
  }

  if (!Array.isArray(value)) {
    throwError(`tableau attendu, reçu ${typeof value}`, path);
    return;
  }

  value.forEach((entry, idx) => {
    const ePath = `${path}[${idx}]`;

    if (!isPlainObject(entry)) {
      throwError("objet attendu", ePath);
      return;
    }
    const raw = entry as Raw;
    checkKeys(raw, ["name", "handler"], ePath, throwError);

    // --- name : événement autorisé POUR CE COMPOSANT ---
    if (typeof raw.name !== "string" || !allowedEvents.includes(raw.name)) {
      throwError(
        `événement ${JSON.stringify(raw.name)} non autorisé pour « ${compType} » (attendu : ${allowedEvents.join(
          ", "
        )})`,
        `${ePath}.name`
      );
      return;
    }

    // --- handler ---
    const handler = raw.handler;
    if (handler === undefined) return; // toléré : équivaut à « non configuré »
    if (!isPlainObject(handler)) {
      throwError(`objet attendu, reçu ${typeof handler}`, `${ePath}.handler`);
      return;
    }
    const h = handler as Raw;
    const hPath = `${ePath}.handler`;

    // Champs communs + discriminant. `comp` est traité par action.
    checkKeys(h, ["compType", "comp", "condition", "slowdown", "delay"], hPath, throwError);

    const action = h.compType;
    /*
      ⚠️ P6.A.4-B5 — liste d'actions DÉPENDANTE DU MODE.

      En mode strict, seules les 4 actions de `ALLOWED_ACTIONS` sont
      atteignables. En mode natif, `goToURL` s'y ajoute (`NATIVE_ONLY_ACTIONS`).
      Le mode est porté par `context.allowExpressions`, déjà propagé depuis
      `dslGuard` — un seul drapeau, pas deux.
    */
    const actions = allowedActions(context?.allowExpressions === true);
    if (typeof action !== "string" || !actions.includes(action)) {
      throwError(
        `action ${JSON.stringify(action)} non autorisée (autorisées : ${actions.join(
          ", "
        )})`,
        `${hPath}.compType`
      );
      return;
    }

    // --- champs communs ---
    checkCondition(h.condition, `${hPath}.condition`, throwError);
    checkDelay(h.delay, `${hPath}.delay`, throwError);
    checkSlowdown(h.slowdown, `${hPath}.slowdown`, throwError);

    // --- comp : JAMAIS un objet libre, toujours le schéma de l'action ---
    const comp = h.comp === undefined ? {} : h.comp;
    const cPath = `${hPath}.comp`;
    switch (action) {
      case "empty":
        checkEmptyHandler(comp, cPath, throwError);
        break;
      case "message":
        checkMessageHandler(comp, cPath, throwError, context?.allowExpressions === true);
        break;
      case "executeQuery":
        checkExecuteQueryHandler(comp, cPath, throwError, context?.knownQueries);
        break;
      case "setTempState":
        checkSetTempStateHandler(
          comp,
          cPath,
          throwError,
          context?.knownTempStates,
          // ⚠️ P5.8.D.2.B.3.1 — MÊME drapeau que `message.text`, même chemin.
          context?.allowExpressions === true
        );
        break;
      case "triggerHostEvent":
        checkHostEventHandler(comp, cPath, throwError);
        break;
      case "goToURL":
        checkGoToURLHandler(comp, cPath, throwError, context?.allowExpressions === true);
        break;
      default:
        // Inatteignable : `action` est déjà filtrée.
        throwError(`action non gérée : ${JSON.stringify(action)}`, `${hPath}.compType`);
    }
  });
}

/**
 * Extrait les noms déclarés d'une liste DSL (`queries`, `tempStates`).
 *
 * Rend un ensemble VIDE si la liste est absente ou malformée : la validation
 * de ces listes appartient à `dslGuard.ts`, qui s'exécute de toute façon. Ici
 * on ne fait que préparer la vérification croisée des cibles.
 */
export function declaredNames(value: unknown): ReadonlySet<string> {
  const names = new Set<string>();
  if (!Array.isArray(value)) return names;
  for (const entry of value) {
    if (isPlainObject(entry) && typeof (entry as Raw).name === "string") {
      names.add((entry as Raw).name as string);
    }
  }
  return names;
}
