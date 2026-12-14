/**
 * GristBlocks Studio — garde structurel du DSL (P5.5.2)
 *
 * ## Pourquoi ce module
 *
 * `DslStore` instancie et ÉVALUE le DSL immédiatement :
 *
 *     new RootComp({ value: dsl })   puis   evalAndReduce(...)
 *
 * L'évaluation est synchrone et se produit DANS le constructeur (audit P5.5.1,
 * `dslStore.ts:100-104` puis `comps/utils/index.tsx:24-36`). Une fois `RootComp`
 * construit, les expressions `{{...}}` ont déjà été interprétées : il est trop tard
 * pour refuser quoi que ce soit.
 *
 * Ce garde s'exécute donc AVANT `new RootComp(...)`. Il n'existe aucun autre point
 * d'interception : le constructeur est le seul chemin par lequel un DSL brut entre
 * dans le Studio.
 *
 * ## Ce que ce garde est — et n'est pas
 *
 * C'est une **frontière structurelle** : elle garantit que le DSL confié au Studio
 * ne contient que des composants et des propriétés connus, sans expression ni action.
 *
 * Ce n'est **PAS** une sandbox JavaScript. L'audit P5.5.1 a démontré que le bac à
 * sable de Lowcoder est contournable (`[].constructor.constructor`). Ce garde empêche
 * *nos* DSL d'être dangereux ; il ne rend pas le moteur sûr pour autant.
 *
 * ## Principe : liste blanche, pas liste noire
 *
 * On ne cherche pas des clés « interdites » (approche permissive : tout ce qu'on a
 * oublié de lister passe). On décrit **exactement** ce qui est accepté, par schéma.
 * Toute clé absente du schéma est un refus.
 */
import {
  ALLOWED_QUERY_COMP_CONFIG,
  ALLOWED_QUERY_FIELDS,
  PILOT_QUERY_FORBIDDEN_FIELDS,
  isAllowedQueryCompType,
  // ⚠️ P5.8.D.2.C.2.A — validation de la VALEUR de `comp.table`.
  isPlausibleTableName,
} from "./querySchema";
import { isPlainObject } from "lodash";
import { checkOnEvent, declaredNames } from "./onEventGuard";

/**
 * Types de composants autorisés dans le Studio.
 *
 * Centralisé ici pour être partagé avec `StudioPalette` : une seule source de vérité,
 * afin qu'un composant ne puisse pas être ajouté par l'interface sans être accepté au
 * chargement — ni l'inverse.
 *
 * ## ⚠️ P5.8.D.2.C.3.B — ajout de `table`
 *
 * La Table native Lowcoder alimentée par une Query Grist (`{{chargerContacts.data}}`)
 * est le cas d'usage central de GristBlocks. L'audit C.3.A a établi que **seul ce
 * type manquait** : l'expression `{{…}}` fonctionnait déjà sur un `button`, et
 * `GristQuery.data` produit exactement l'`Array<JSONObject>` attendu par
 * `data: withIsLoadingMethod(JSONObjectArrayControl)`.
 *
 * ⚠️ **Pourquoi cet élargissement reste borné** (mesuré, audit C.3.A §7) :
 *
 *   - la Table est en **LECTURE SEULE** : aucune méthode exposée n'écrit vers
 *     Grist (`setFilter`, `setPage`, `setSort`, `resetSelections`, `selectAll`,
 *     `rowClick` n'agissent que sur son état LOCAL) ;
 *   - `refreshData` se limite à `executeQueryAction` sur les Queries dont elle
 *     dépend — donc une **lecture**, jamais une écriture ;
 *   - la Table n'appelle **aucun backend**, aucun Redux, aucun réseau ;
 *   - les actions restent bornées par `onEventGuard` (`ALLOWED_ACTIONS`), que ce
 *     lot **ne modifie pas** : `saveChanges` et `cancelChanges` — les seuls
 *     événements liés à l'édition — restent donc **inatteignables** ;
 *   - **aucun autre type** n'est ajouté ici.
 *
 * ⚠️ Conséquence attendue : `dslGuard.test.ts` fige la liste. Ce lot met à jour
 * ce test — c'est précisément la preuve que le garde reste la source unique.
 */
export const ALLOWED_COMPONENT_TYPES = ["input", "button", "table", "select"] as const;
export type AllowedComponentType = (typeof ALLOWED_COMPONENT_TYPES)[number];

/**
 * ⚠️ P6.A.3-B4 — COMPOSANTS DE PRÉSENTATION autorisés.
 *
 * ## Pourquoi une TROISIÈME liste
 *
 * Ce ne sont ni des composants métier (les 4 ci-dessus), ni des conteneurs :
 *
 *   - ils **n'accueillent pas d'enfants** (`isContainer` absent) ;
 *   - ils **n'ont pas de `COMP_SCHEMAS`** : leur comp est validé par les
 *     capacités (expressions, `onEvent`), pas par une liste de propriétés —
 *     c'est la politique B2, déjà appliquée aux conteneurs ;
 *   - ce sont exactement les types que les **modèles par défaut** des
 *     conteneurs embarquent, et qui empêchaient leur dépôt depuis la palette
 *     (mesuré en B3 §3) :
 *
 *         container, floatTextContainer, form  → `text`
 *         collapsibleContainer                → `text` + `toggleButton`
 *         pageLayout                          → `navigation`
 *
 * ## ⚠️ Pourquoi ces trois-là, et pas `image`/`link`/`rating`
 *
 * `listView` et `grid` embarquent aussi `image` (`src` en expression
 * `{{currentItem.cover}}`), `link` (texte en expression **et** `onEvent`
 * `goToURL`) et `rating`. Ouvrir ces types demanderait d'ouvrir les
 * **expressions** et `goToURL` — deux décisions qui ne relèvent pas de ce lot.
 * Mesuré : leurs modèles restent REFUSÉS, et c'est documenté.
 *
 * ## ⚠️ Ce que l'ouverture n'ouvre PAS
 *
 *   - **expressions** : `checkNoExpressionDeep` s'applique à tout `comp`
 *     (strict refusé ; expérimental seulement si l'URL l'autorise) ;
 *   - **actions** : `ALLOWED_ACTIONS` reste `{empty, executeQuery, setTempState,
 *     message}` — `runScript` et `goToURL` restent inatteignables ;
 *   - **composants distants** : le préfixe `remote#` reste refusé.
 */
export const ALLOWED_PRESENTATION_COMPONENT_TYPES = [
  // ⚠️ P7.30 — visionneuse de fichier locale (URL ou pièce jointe Grist).
  "fileViewer",
  // ⚠️ P7.44 — tableau local lecture seule (`tableLite`).
  "tableLite",
  "text",
  "toggleButton",
  "navigation",
  // ⚠️ P6.E — affichage pur, sans schéma ni valeur liée.
  "divider",
  "progress",
  // ⚠️ P6.F — affichage complémentaire (sans schéma).
  //
  // ⚠️ `floatingButton` est EXCLU : comme `icon`, son rendu suspend
  // (« A component suspended while responding to synchronous input ») et la
  // page devient vide (mesuré en séquence de dépôts). À traiter à part.
  "step",
  "multiTags",
  "timeline",
  "timer",
  // ⚠️ P7 — composants GristBlocks LOCAUX (auparavant distants) :
  // les trois types MODERNES de graphique, et `mermaid` (bibliothèque locale).
  // ⚠️ `chart` (legacy) reste DISTANT et NON autorisé.
  "barChart",
  "lineChart",
  "pieChart",
  "mermaid",
  // ⚠️ P7.21 — graphiques locaux supplémentaires (ECharts).
  "scatterChart",
  "gaugeChart",
  "funnelChart",
  "radarChart",
  "heatmapChart",
  "treemapChart",
  // ⚠️ P7.23 — Gantt local (Query + champs).
  "ganttChart",
  // ⚠️ P7.27 — calendrier local (Query + champs).
  "calendar",
  // ⚠️ P7.29 — tableau croisé local.
  "pivotTable",
  // ⚠️ P7.6 — affichage simple, sans contrôle JSON/code :
  // QR code (texte), cercle de progression (nombre), forme (icône).
  "qrCode",
  "progressCircle",
  "shape",
  // ⚠️ P7.8 — explorateur JSON NATIF (champ `value` contrôlé par la garde).
  "jsonExplorer",
  // ⚠️ P7.9 — arbre NATIF (champs JSON contrôlés par la garde).
  "tree",
  // ⚠️ P7.10 — pièces jointes (Query + colonne ; jeton runtime, pas de code).
  "gbAttachments",
] as const;
export type AllowedPresentationComponentType =
  (typeof ALLOWED_PRESENTATION_COMPONENT_TYPES)[number];

/**
 * ⚠️ P6.E — CONTRÔLES DE FORMULAIRE autorisés (sans liaison de données).
 *
 * ## Pourquoi une QUATRIÈME liste
 *
 * Ce sont des contrôles de SAISIE, pas des composants métier (les 4 de
 * `ALLOWED_COMPONENT_TYPES`, qui portent des `COMP_SCHEMAS` et une liaison aux
 * données Grist) ni des conteneurs. Ils n'ont **pas de schéma** : leur `comp`
 * est validé par la politique B2 (propriétés acceptées), par
 * `checkNoExpressionDeep` (expressions refusées en strict) et par
 * `assertOnEventForComp` (actions fermées).
 *
 * ## ⚠️ Ce qu'ils NE font PAS
 *
 * - **aucune liaison aux données** : leurs valeurs restent locales au composant
 *   (elles s'exposent via `children.value` et s'utilisent dans `onEvent`) ;
 *   la liaison Grist (Input, Select, Table) reste limitée aux 4 composants
 *   métier ;
 * - **aucune expression** en mode strict : leurs modèles par défaut ont été
 *   MESURÉS sans expression (les 10 se déposent en strict) ;
 * - **aucune action nouvelle** : `onEvent` reste `{empty, executeQuery,
 *   setTempState, message}` en strict.
 *
 * ## ⚠️ Pourquoi `icon` n'est PAS ici
 *
 * Mesuré : son dépôt fait suspendre le rendu
 * (« A component suspended while responding to synchronous input ») et la page
 * est REMPLACÉE par un écran vide. Incompatible avec le dépôt synchrone natif
 * tant que ce type n'est pas traité à part.
 */
export const ALLOWED_FORM_COMPONENT_TYPES = [
  "numberInput",
  "textArea",
  "password",
  "switch",
  "checkbox",
  "radio",
  "date",
  "time",
  "slider",
  "dropdown",
  // ⚠️ P6.F — contrôles étendus (mesurés sans expression par défaut).
  "dateRange",
  "timeRange",
  "rangeSlider",
  "autocomplete",
  "cascader",
  // ⚠️ P7.8 — composants NATIFS ouverts à la demande (options structurées) :
  "multiSelect",
  "segmentedControl",
  "colorPicker",
  // ⚠️ P7.9 — transfert natif (champ `items` contrôlé par la garde).
  "transfer",
  // ⚠️ P7.13 — signature et arbre de sélection (champs JSON contrôlés).
  "signature",
  "treeSelect",
] as const;
export type AllowedFormComponentType =
  (typeof ALLOWED_FORM_COMPONENT_TYPES)[number];

/**
 * ⚠️ P6.A.3-B3 — CONTENEURS NATIFS autorisés.
 *
 * ## Pourquoi une seconde liste, et pas un élargissement de la première
 *
 * Un conteneur n'est pas « un composant de plus » : il **accueille** des
 * enfants, donc il ouvre une surface d'imbrication. Le séparer rend explicite
 * ce qui est ouvert, et permet de vérifier que ses enfants sont validés avec
 * les **mêmes règles** qu'à la racine (voir `checkChildren`).
 *
 * ## ⚠️ Les `compType` sont RELEVÉS, pas inventés
 *
 * Relevés sur `uiCompRegistry` (`comps/index.tsx`), filtre `isContainer: true`.
 * Sur les **14** conteneurs du registre, **12** sont des items de `ui.items` :
 *
 *     container · floatTextContainer · tabbedContainer · collapsibleContainer
 *     form · listView · card · grid · splitLayout · columnLayout
 *     pageLayout · responsiveLayout
 *
 * ## ⚠️ `modal` et `drawer` : des HOOKS, pas des items de `ui.items`
 *
 * Le registre les marque `isContainer: true`, mais `hookCompTypes.tsx:1-45`
 * les classe **hooks** de catégorie `ui`. À la création, `containerView.onDrop`
 * les route vers `hooksComp` (`containerView.tsx:218`) : ils ne deviennent
 * JAMAIS un item du canvas. Leur place n'est donc pas dans cette liste — le
 * dépôt produisait `[DSL refusé] $.hooks[10].compType : type de hook non
 * autorisé : "modal"` (mesuré en B4).
 *
 * ## ⚠️ Pourquoi si peu de code pour 14 conteneurs
 *
 * Parce que **leurs DSL sont validés par le même mécanisme** : celui-ci ne
 * décrit pas la forme interne de chaque conteneur (elle varie — un
 * `tabbedContainer` a des `containers` indexés, une `form` un `container`
 * unique, une Table un `expansion.slot`). Le mécanisme est **structurel** : il
 * reconnaît un conteneur à ce qu'il porte des `items`, et valide ces items
 * récursivement.
 *
 * C'est la réutilisation du parcours de B1, pas un moteur de conteneurs.
 */
export const ALLOWED_CONTAINER_TYPES = [
  "container",
  "floatTextContainer",
  "tabbedContainer",
  "collapsibleContainer",
  "form",
  "listView",
  "card",
  "grid",
  "splitLayout",
  "columnLayout",
  "pageLayout",
  "responsiveLayout",
] as const;
export type AllowedContainerType = (typeof ALLOWED_CONTAINER_TYPES)[number];

/**
 * ⚠️ P6.A.4-B5 — composants autorisés **uniquement en mode natif**.
 *
 * ## Pourquoi ils ne sont pas dans la liste de base
 *
 * Ce sont les briques de `listView`/`grid` (dont les modèles par défaut les
 * embarquent), mais chacune apporte une surface propre :
 *
 *   - `image`  : charge une URL **externe** à l'affichage (`src`) — appel
 *                réseau automatique, donc fuite d'IP/referrer possible ;
 *   - `link`   : bouton qui porte un `onEvent` (dont `goToURL`) ;
 *   - `rating` : contrôle de notation (événement `change`).
 *
 * En mode natif, le document exécute déjà du JavaScript arbitraire : ouvrir ces
 * trois types n'ajoute **aucune** capacité que l'expression ne donne pas déjà
 * (un `fetch()` fait mieux qu'une balise `img`). En mode strict, ils restent
 * fermés — c'est la décision P6.A.4 (G1 : pas de navigation externe en strict).
 *
 * ## ⚠️ Ils n'ont pas de `COMP_SCHEMAS`
 *
 * Comme les composants de présentation : propriétés par la politique B2,
 * expressions par `checkNoExpressionDeep` (autorisées seulement en natif),
 * événements par `onEventGuard`.
 */
export const ALLOWED_NATIVE_COMPONENT_TYPES = [
  "image",
  "link",
  "rating",
  // ⚠️ P7.9 — carrousel : ouvert en mode natif seulement (URLs d'images).
  // ⚠️ `audio` et `video` sont EXCLUS : leur lecteur est chargé en lazy et
  // provoque « A component suspended while responding to synchronous input »
  // (page remplacée par une erreur) — même famille que `icon`.
  "carousel",
  // ⚠️ `fileViewer` est passé en composant de PRÉSENTATION (P7.30) :
  // pièce jointe Grist sans expression, ou URL en natif.
  // ⚠️ P7.15 — médias locaux HTML5 (URL externe).
  "gbAudio",
  "gbVideo",
] as const;
export type AllowedNativeComponentType =
  (typeof ALLOWED_NATIVE_COMPONENT_TYPES)[number];

const ALLOWED_SET: ReadonlySet<string> = new Set([
  ...ALLOWED_COMPONENT_TYPES,
  ...ALLOWED_PRESENTATION_COMPONENT_TYPES,
  ...ALLOWED_FORM_COMPONENT_TYPES,
  ...ALLOWED_CONTAINER_TYPES,
]);

/** ⚠️ P6.A.4-B5 — types supplémentaires, valides SEULEMENT en mode natif. */
const NATIVE_ONLY_SET: ReadonlySet<string> = new Set(ALLOWED_NATIVE_COMPONENT_TYPES);

/** Vrai si `compType` désigne un CONTENEUR (il peut accueillir des enfants). */
export function isContainerType(compType: string): boolean {
  return (ALLOWED_CONTAINER_TYPES as readonly string[]).includes(compType);
}

/**
 * Vrai si `compType` désigne un composant de PRÉSENTATION (sans schéma).
 *
 * ⚠️ Ils sont validés comme les conteneurs : politique B2 pour les propriétés,
 * `checkNoExpressionDeep` pour le contenu, `onEventGuard` pour les événements.
 */
export function isPresentationComponentType(compType: string): boolean {
  return (ALLOWED_PRESENTATION_COMPONENT_TYPES as readonly string[]).includes(compType);
}

/** ⚠️ P6.E — vrai si `compType` est un CONTRÔLE DE FORMULAIRE (sans schéma). */
export function isFormComponentType(compType: string): boolean {
  return (ALLOWED_FORM_COMPONENT_TYPES as readonly string[]).includes(compType);
}

/** Vrai si `compType` n'est autorisé qu'en MODE NATIF (voir options). */
export function isNativeOnlyComponentType(compType: string): boolean {
  return NATIVE_ONLY_SET.has(compType);
}

/** Erreur levée lorsque le DSL n'est pas conforme. Explicite, jamais silencieuse. */
export class DslGuardError extends Error {
  constructor(message: string, readonly path: string) {
    super(`[DSL refusé] ${path} : ${message}`);
    this.name = "DslGuardError";
  }
}

// ---------------------------------------------------------------------------
// Schémas
// ---------------------------------------------------------------------------

/**
 * Type de valeur accepté pour une propriété de composant.
 *
 * `string` n'est PAS accepté tel quel : toute chaîne peut porter une expression
 * `{{...}}`. On passe donc par `safeString()` qui vérifie l'absence d'expression.
 */
type ValueSpec =
  | "string"
  | "number"
  | "boolean"
  | "plainObject"
  | "safeString"
  | readonly string[] // énumération de valeurs littérales autorisées
  /**
   * Tableau dont CHAQUE élément doit appartenir à l'énumération donnée.
   *
   * Nécessaire pour `resizeHandles`, qui est un `ResizeHandleAxis[]`
   * (`layout/utils.ts:32`) et non une chaîne unique. Chaque élément est validé
   * individuellement : un tableau vide est accepté (aucune direction), mais une
   * direction inconnue ou une expression est refusée.
   */
  | { readonly enumArray: readonly string[] }
  /**
   * ⚠️ P5.8.D.2.C.3.B — nombre OU `null`.
   *
   * Nécessaire pour `pagination.changeablePageSize`, dont le défaut NATIF de la
   * Table Lowcoder est `null` — MESURÉ. Le déclarer `"number"` faisait refuser
   * un DSL pourtant produit par le composant lui-même.
   *
   * ⚠️ On n'ajoute PAS de `null` global : seule cette propriété l'accepte.
   */
  | { readonly numberOrNull: true }
  /**
   * ⚠️ P5.8.D.2.C.3.B — tableau VIDE uniquement (autres usages).
   *
   * Nécessaire pour les listes que la Table sérialise en `[]` par défaut et
   * que `plainObject` refuse (ce n'est pas un objet).
   *
   * ⚠️ On n'accepte QUE le tableau vide : une liste non vide serait une
   * configuration métier hors périmètre.
   */
  | { readonly emptyArray: true }
  /**
   * ⚠️ P5.8.D.2.C.3.C (correctif 4) — liste de TRI de Table.
   *
   * ## Pourquoi `emptyArray` ne suffisait pas
   *
   * **Bug mesuré en navigateur** : trier une colonne levait
   * « tableau vide attendu (configuration hors périmètre), reçu 1 élément(s) »
   * et le tri était **refusé dès le dispatch** — donc jamais persisté.
   *
   * La valeur par DÉFAUT de `sort` est `[]` (`tableTypes.tsx:244`), ce qui
   * m'avait fait conclure à tort qu'il restait toujours vide.
   *
   * ## La forme acceptée — source de VÉRITÉ
   *
   * `SortValue` (`tableTypes.tsx:161-164`) :
   *
   *     { column?: string; desc?: boolean }
   *
   * Chaque entrée est validée **clé par clé** : seules `column` (chaîne SANS
   * expression) et `desc` (booléen) sont admises. Aucune autre clé, aucune
   * expression — un tri ne doit pas pouvoir lire le document.
   */
  | { readonly sortArray: true }
  /**
   * ⚠️ P5.8.D.2.C.3.B — colonnes de Table DÉRIVÉES DES DONNÉES.
   *
   * La Table génère une colonne par champ de données (exigence B.6). Chaque
   * colonne porte un `render`, lui-même un composant (`text`) — donc une
   * SECONDE surface de composants.
   *
   * ⚠️ La contrainte du lot l'exclut. On accepte donc la forme EXACTE que le
   * moteur produit pour des colonnes non configurées, et **rien d'autre** :
   *
   *   - `render.compType` doit être `"text"` — jamais `"button"`, `"image"`… ;
   *   - `render.comp.text` doit être exactement `{{currentCell}}` ;
   *   - les autres propriétés sont validées comme chaînes SANS expression.
   *
   * Une colonne configurée à la main (titre choisi, render personnalisé) reste
   * donc REFUSÉE.
   */
  | { readonly columnArray: true }
  /**
   * ⚠️ P5.8.D.2.C.3.C — conteneur de slot natif, en LECTURE SEULE.
   *
   * ## Le contournement fermé par cette spec (B1)
   *
   * `expansion.slot.container` est un `SimpleContainerComp`
   * (`slotControl.tsx:90-93`, via `expansionControl.tsx:21`). Déclaré en
   * `plainObject`, il était validé comme un **objet de style** : ni la liste
   * blanche des composants, ni `onEventGuard` ne s'y appliquaient.
   *
   * Mesuré : un `compType` hors liste blanche **et** un `onEvent` complet
   * portant `runScript` avec un script arbitraire étaient **acceptés et
   * persistés**.
   *
   * ## La règle : liste de clés FERMÉE, et rien d'autre
   *
   * On accepte **exactement** la forme que le comp Table sérialise par défaut
   * — MESURÉ :
   *
   *     "slot": { "container": { "layout": {} } }
   *
   * C'est-à-dire :
   *   - `slot` : la SEULE clé autorisée est `container` ;
   *   - `container` : la SEULE clé autorisée est `layout` ;
   *   - `layout` : doit être un **objet VIDE**.
   *
   * ⚠️ **Pourquoi une liste fermée, et non un simple contrôle d'`items`** :
   * vérifier la vacuité d'`items` ne suffirait pas. Toute clé supplémentaire
   * (`items`, mais aussi n'importe quel autre nom que le moteur interpréterait)
   * doit être refusée. On n'énumère donc pas ce qu'on interdit : on énumère
   * **ce qu'on autorise**, et tout le reste tombe.
   *
   * ⚠️ `showConfigModal` est un `stateComp` : il n'est **pas** sérialisé
   * (vérifié), il n'a donc pas à figurer ici.
   */
  | { readonly emptySlot: true }
  /**
   * ⚠️ P5.8.D.2.C.4.B — OPTIONS d'un Select natif.
   *
   * ## Pourquoi une spec DÉDIÉE (et non `checkTagColors`)
   *
   * `tagColors` et `options` partagent la même structure (`optionType` /
   * `manual` / `mapData`, `optionsControl.tsx:402-419`), mais leurs besoins sont
   * **opposés** :
   *
   *   - `checkTagColors` **fige** `mapData.data` à `"[]"` et refuse tout mode
   *     autre que `manual` — c'est une surface qu'on voulait FERMER ;
   *   - ici, le mapping **est** le cas d'usage : on veut `optionType: "map"`,
   *     `data: "{{query.data}}"` et `mapData: {"{{item.nom}}", …}`.
   *
   * Réutiliser `checkTagColors` rendrait le Select inutilisable.
   *
   * ## ⚠️ Les DEUX branches coexistent
   *
   * **Mesuré en C.4.A** : en mode `map`, la branche `manual` reste
   * **sérialisée**. On valide donc chaque branche **indépendamment de
   * `optionType`** — conditionner la validation au mode courant ferait refuser
   * le DSL que le comp vient d'écrire (le bug `sort`/`hide` transposé).
   *
   * ## Bornage
   *
   *   - `mapData.data` : **expression autorisée** (chemin `comp.*`, donc soumise
   *     à `allowExpressionsIn`), mais **jamais** de code arbitraire ;
   *   - `mapData.mapData` : les **5 champs** de `SelectOption`, expressions
   *     `{{item.x}}` autorisées ;
   *   - `manual.manual[]` : mêmes champs, sans expression ;
   *   - clés inconnues : **refusées** à chaque niveau ;
   *   - **aucun `onEvent`** dans une option (`SelectOption` n'en déclare pas).
   */
  | { readonly selectOptions: true }
  /**
   * ⚠️ P6.A.2 — VALEUR BRUTE d'un contrôle de code.
   *
   * Certains contrôles natifs sont des `codeControl` : ils conservent le
   * **texte brut** saisi (ou la valeur non convertie) et le sérialisent tel quel.
   * C'est le cas de :
   *
   *   - `hidden`   — `BoolCodeControl` (`codeControl.tsx:482`), sérialise `"true"`
   *     quand on tape `true` dans l'inspecteur, mais **aussi** `true` quand le
   *     comp le reçoit déjà booléen ;
   *   - `tabIndex` — `NumberControl`, sérialise `"7"` (chaîne) ou `7` (nombre).
   *
   * ⚠️ Déclarer `"boolean"` ou `"number"` aurait été **faux** : le natif émet
   * les deux formes selon la provenance, et un DSL réel aurait été refusé au
   * rechargement — le piège `hide`/`sort`/`showSizeChanger`, une fois de plus.
   *
   * ⚠️ **Le contenu reste borné** : `checkSafeString` s'applique aux chaînes,
   * donc les expressions `{{…}}` restent soumises à `allowExpressionsIn`.
   */
  | { readonly rawScalar: true };

export type DslGuardOptions = {
  /**
   * Autorise `{{…}}` sur les chemins déclarés par `isExperimentalPath`.
   * Par défaut : absent — aucun appel existant n'est affecté.
   */
  readonly allowExpressionsIn?: boolean;

  /**
   * ⚠️ P5.7.3.D2.A — autorise la présence de `queries`.
   *
   * INDÉPENDANT de `allowExpressionsIn`. Les deux capacités étaient
   * confondues : `checkQueries` exigeait `allowExpressionsIn`, si bien qu'un
   * widget Grist — où les expressions sont légitimement refusées — ne pouvait
   * déclarer AUCUNE Query, même sans la moindre expression.
   *
   * Ce découplage n'affaiblit PAS la règle de sécurité : autoriser une Query
   * n'autorise aucun JavaScript. `allowExpressionsIn` reste seul maître des
   * `{{…}}`, et reste faux dans le widget Grist.
   *
   * Par défaut : absent. Sans cette option, `queries` est refusé — le
   * comportement antérieur est donc préservé pour tout appel existant.
   */
  readonly allowQueriesIn?: boolean;
};

/**
 * Schéma d'un composant : pour chaque propriété acceptée, sa spécification.
 * Les propriétés imbriquées sont décrites récursivement.
 *
 * ⚠️ Une `interface`, pas un alias `Record<>` : TypeScript refuse un alias qui
 * se référence directement (`TS2456`, « circularly references itself »). La
 * récursion doit passer par un type objet nominal, ce qui est le cas ici sans
 * changer d'un iota la forme des données.
 */
interface CompSchema {
  [property: string]: ValueSpec | CompSchema;
}

/** Propriétés communes aux deux composants (relevées dans le Studio). */
const COMMON_COMP_PROPS: CompSchema = {
  showDataLoadingIndicators: "boolean",
  preventStyleOverwriting: "boolean",
  /*
    ⚠️ P6.A.2 — PROPRIÉTÉS D'INFRASTRUCTURE COMMUNES.

    ## Pourquoi elles sont ici

    Ces propriétés sont émises par le **moteur natif** pour **tout** composant
    dès qu'elles sont touchées. Les refuser produisait un document que le Studio
    ne pouvait plus ouvrir — **sans aucune contrepartie de sécurité** : ce ne sont
    pas des capacités, seulement des attributs d'affichage et de test.

    Mesuré : **5 propriétés refusées sur les 4 composants**, soit **16 des 54
    refus** (30 %) relevés par l'audit P6.A.1.

    ## ⚠️ Les TYPES ont été MESURÉS, pas présumés

    **Aucun n'est celui qu'on attendrait** — la mission imposait de vérifier le
    DSL réel, et elle avait raison :

    | Propriété | Contrôle natif | Sérialisé | Déclaré ici |
    |---|---|---|---|
    | `hidden` | `BoolCodeControl` (`codeControl.tsx:482`) | `"true"` **ou** `true` | ⚠️ **`rawScalar`** |
    | `className` | `StringControl` | `"abc"` | `"string"` |
    | `dataTestId` | `StringControl` | `"abc"` | `"string"` |
    | `tabIndex` | `NumberControl` | `"7"` **ou** `7` | ⚠️ **`rawScalar`** |
    | `appliedThemeId` | `valueComp<string>` | `"x"`, `7`, `true` | ⚠️ **`rawScalar`** |

    ⚠️ `hidden` est un **`codeControl`** : il **ÉVALUE**. Il sérialise donc le
    **texte brut** (`"true"`), pas un booléen. Déclarer `"boolean"` aurait été
    **faux** et aurait reproduit le piège `hide`/`sort`/`showSizeChanger`.

    ⚠️ `tabIndex` est un `NumberControl` mais sérialise `"7"` — **chaîne**.

    ⚠️ `hidden` est un **contrôle de code** : ses expressions restent **soumises
    à `allowExpressionsIn`** — le refus en mode strict est **préservé**.

    ⚠️ **Pourquoi `rawScalar` et non `"string"`** : ces contrôles sérialisent la
    valeur **selon sa provenance** — `"true"` quand elle vient de l'inspecteur,
    `true` quand le comp la reçoit déjà booléenne. **J'avais d'abord déclaré
    `"string"`, et la mesure l'a démenti** : `appliedThemeId` émettait `true` et
    était refusé. Le type a donc été relevé **par mesure**, pas par déduction.
  */
  hidden: { rawScalar: true },
  className: "string",
  dataTestId: "string",
  tabIndex: { rawScalar: true },
  /**
   * ⚠️ `appliedThemeId` : la contrainte `""` a été RETIRÉE (P6.A.2).
   *
   * Elle se justifiait par « un identifiant non vide ferait charger un thème ».
   * Mais un thème est une ressource d'**affichage**, pas une capacité
   * d'exécution — et le refus cassait tout document dont le style avait été
   * touché par le moteur natif.
   *
   * ⚠️ **Réversible en une ligne** : remettre `""` restaure le refus strict.
   *
   * ⚠️ Type `rawScalar` et non `"string"` : le contrôle sérialise la valeur
   * **brute** — mesuré `"x"`, `7` et `true`. Déclarer `"string"` refusait le
   * cas booléen, que le comp natif produit réellement.
   */
  appliedThemeId: { rawScalar: true },
  version: "string",
  // ⚠️ P5.8.C.2 — `onEvent` n'est PAS déclaré dans ce schéma.
  //
  // Il est retiré par `withoutOnEvent` AVANT `checkSchema`, puis validé par
  // `checkOnEvent` (`onEventGuard.ts`). L'ajouter ici serait double : le schéma
  // le refuserait comme objet libre, et sa spécification créerait une
  // circularité de type (`CompSchema` se référençant lui-même).
};

const INPUT_SCHEMA: CompSchema = {
  ...COMMON_COMP_PROPS,
  defaultValue: "safeString",
  value: "safeString",
  placeholder: "safeString",
  required: "boolean",
  validationType: "string",
  label: {
    text: "safeString",
    width: "string",
    widthUnit: "string",
    position: "string",
    align: "string",
  },
  /**
   * Styles : la structure est celle de Lowcoder. On les accepte comme objets simples,
   * mais ils sont parcourus récursivement pour y refuser toute chaîne portant une
   * expression (voir `checkValue`).
   */
  style: "plainObject",
  labelStyle: "plainObject",
  inputFieldStyle: "plainObject",
  disabledStyle: "plainObject",
  animationStyle: "plainObject",
};

const BUTTON_SCHEMA: CompSchema = {
  ...COMMON_COMP_PROPS,
  text: "safeString",
  type: "string",
  /*
    ⚠️ P6.A.3-B4 — `form` n'est plus figé à "".

    Sa valeur est le NOM d'un comp `form` (référence interne au document),
    posée par `defaultFormData` : le bouton de pied de page porte
    `form: compName`. La figer à "" rendait donc **impossible le dépôt d'un
    conteneur `form`** — mesuré : `valeur "c" non autorisée (seule valeur
    acceptée : "")`.

    ⚠️ Ce n'est ni du code ni une URL : `submitForm`
    (`buttonComp.tsx:121-125`) résout le nom via `getForm`, exige que le comp
    trouvé soit de type `form`, puis appelle `form.submit()`. Un nom inconnu
    est un no-op. `checkNoExpressionDeep` continue de refuser toute
    interpolation `{{…}}` dans cette valeur.
  */
  form: "string",
  style: "plainObject",
  disabledStyle: "plainObject",
  animationStyle: "plainObject",
};

/**
 * Schéma de la Table native, en **LECTURE SEULE**.
 *
 * ## ⚠️ P5.8.D.2.C.3.B — pourquoi ce schéma est volontairement ÉTROIT
 *
 * `COMP_SCHEMAS` est indexé par `AllowedComponentType`. Ajouter `table` à la
 * liste blanche **exige** donc un schéma pour ce type : sans lui, `checkSchema`
 * refuse `comp.data` — et l'expression `{{chargerContacts.data}}` devient
 * impossible. C'est exactement ce qui bloquait avant ce lot.
 *
 * La Table Lowcoder expose ~40 propriétés (`tableTypes.tsx:230-276`). On n'en
 * déclare QUE celles nécessaires à l'AFFICHAGE. Toute propriété absente est
 * refusée : la liste est **fermée**, comme pour `input` et `button`.
 *
 * ## Ce qui est délibérément EXCLU
 *
 *   - `onEvent` : validé séparément par `checkOnEvent` (comme pour tout type) ;
 *   - `columns` : la Table **dérive ses colonnes des données** quand elles ne
 *     sont pas configurées. Les déclarer ouvrirait `render.comp` imbriqué, donc
 *     une seconde surface d'exécution — hors périmètre de ce lot ;
 *   - **tout ce qui touche à l'édition** : `editModeClicks`, `inlineAddNewRow`,
 *     `selectedCell`, `newData` ne sont pas déclarés. L'édition métier reste
 *     donc **structurellement impossible**, et non simplement « non activée » ;
 *   - `expansion`, `summaryRows`, `dynamicColumnConfig`, `dataRowExample` :
 *     hors besoin, donc non ouverts.
 *
 * ⚠️ `data` est un `codeControl` : il **évalue** son contenu. C'est voulu — et
 * c'est sûr, car la règle d'expression (`isExperimentalPath`) n'autorise que le
 * chemin `$.ui.items.<id>.comp…`, donc **aucune** lecture hors du document.
 */
const TABLE_SCHEMA: CompSchema = {
  ...COMMON_COMP_PROPS,
  /**
   * ⚠️ `safeString` — et NON `string`.
   *
   * `safeString` appelle `checkSafeString`, qui **accepte les expressions**
   * lorsque `options.allowExpressionsIn` est posé ET que le chemin est déclaré
   * expérimental (`$.ui.items.<id>.comp…`). C'est exactement le mécanisme qui
   * permet déjà `{{…}}` dans `input.defaultValue` et `button.text`.
   *
   * Sans `allowExpressionsIn`, l'expression reste **refusée** : le
   * comportement par défaut du garde est inchangé.
   *
   * C'est donc ici que passe la liaison native `{{chargerContacts.data}}`.
   */
  data: "safeString",

  /*
    ⚠️ Les propriétés ci-dessous sont celles que le comp Table ÉMET TOUJOURS,
    même avec `comp: {}` — MESURÉ :

      showRowGridBorder, showHRowGridBorder, autoHeight, size, selection,
      pagination, sort, toolbar, summaryRows, hideToolbar, rowAutoHeight,
      tableAutoHeight, expansion, editModeClicks,
      + les 4 props de COMMON_COMP_PROPS

    Une propriété émise mais ABSENTE du schéma est refusée
    (« propriété inconnue ») : c'est ce qui bloquait l'instanciation. On les
    déclare donc, mais en n'ouvrant RIEN qui permette d'ÉDITER ou d'ÉCRIRE.
  */
  selection: {
    /** `single` | `multiple` — sélection locale, aucune écriture. */
    mode: ["single", "multiple"],
    selectedRowKey: "safeString",
    /** Liste de clés de lignes sélectionnées — état LOCAL, jamais exécuté. */
    selectedRowKeys: { enumArray: [] as readonly string[] },
  },
  /**
   * ⚠️ Défauts MESURÉS : `{ changeablePageSize: null, pageSizeOptions: "[5,…]" }`.
   * `changeablePageSize` vaut `null` par défaut — le déclarer `number` faisait
   * refuser le DSL natif. On accepte donc `null` OU un nombre.
   */
  /**
   * ⚠️ P5.8.D.3.A — PAGINATION : **3 booléens ajoutés**.
   *
   * ## Le défaut corrigé
   *
   * Le schéma ne déclarait que **2** des **8** contrôles natifs
   * (`paginationControl.tsx:26-35`). Or ces trois booléens sont **réellement
   * sérialisés** dès que l'utilisateur les active — mesuré hors garde :
   *
   *     showQuickJumper=true  -> {"showQuickJumper":true,…}
   *     showSizeChanger=true  -> {"showSizeChanger":true,…}
   *     hideOnSinglePage=true -> {"hideOnSinglePage":true,…}
   *
   * Activér une case dans l'inspecteur produisait donc un DSL que GristBlocks
   * **ne pouvait plus rouvrir** : refusé à la construction, par `checkSchema`.
   *
   * > ⚠️ **Troisième occurrence du même piège.** Le schéma avait été relevé sur
   * > la **sérialisation par défaut**, qui n'émet que 2 clés — après `tag`,
   * > `hide` et `sort`. La leçon est désormais appliquée : on relève depuis les
   * > `childrenMap` natifs **et** on mesure l'effet réel de chaque contrôle.
   *
   * ## ⚠️ Propriétés natives NON déclarées (décision documentée)
   *
   * | Propriété | Sérialisée ? | Type natif | Décision |
   * |---|---|---|---|
   * | `pageSize` | 🔴 **OUI** — `"10"` | `NumberControl` | ⛔ **non déclarée** |
   * | `total` | 🔴 **OUI** — `"50"` | `NumberControl` | ⛔ **non déclarée** |
   * | `pageNo` | ✅ non (`stateComp`) | — | ⛔ sans objet |
   *
   * ⚠️ **`pageSize` et `total` SONT sérialisés, en CHAÎNES** — mesuré hors garde.
   * Ils restent hors schéma sur **consigne explicite** ; les ajouter exigerait
   * `"string"` (et non `"number"`, qui serait faux et casserait le rechargement).
   * **Le refus est figé par un test**, il n'est pas consacré comme souhaitable.
   */
  pagination: {
    /* BoolControl — paginationControl.tsx:26-28 */
    showQuickJumper: "boolean",
    showSizeChanger: "boolean",
    hideOnSinglePage: "boolean",
    /* valueComp<number> — `null` tant que non défini */
    changeablePageSize: { numberOrNull: true },
    /* ArrayNumberControl — sérialisé en chaîne, ex. "[5, 10, 20, 50]" */
    pageSizeOptions: "string",
  },
  /** ⚠️ `sort` est un `valueComp` : `[]` par défaut, jamais exécuté. */
  sort: { sortArray: true },
  /*
    ⚠️ P5.8.D.2.C.3.B — `columns`.

    La Table GÉNÈRE ses colonnes à partir des données quand elles ne sont pas
    configurées (exigence B.6 du lot). Ce comp apparaît donc dans l'état réduit,
    y compris sur un DSL minimal — MESURÉ : sans cette déclaration, tout DSL de
    Table lié à une Query devenait **inchargeable**

      « propriété inconnue « columns » »

    ⚠️ On l'accepte via la spec `columnArray` : la forme EXACTE que le moteur
    produit, et **rien de plus** — `render` limité à `text`/`tag`, chaque
    colonne contrôlée clé par clé.

    Pourquoi pas un schéma complet : une colonne porte `render`, lui-même un
    composant (`text`, `tag`…) — soit une SECONDE surface de composants, que la
    contrainte du lot exclut. On accepte donc la forme que le moteur produit
    quand AUCUNE colonne n'est configurée, et rien de plus : une colonne
    déclarée à la main reste REFUSÉE.
  */
  columns: { columnArray: true },
  /**
   * ⚠️ Défauts MESURÉS : `{ position, columnSeparator, showUpdateButtons }` —
   * et NON `showDownload`/`showFilter`/`showRefresh` comme supposé d'après
   * `mockTableComp`. `showUpdateButtons` reste accepté car il n'active aucune
   * écriture par lui-même : les actions restent bornées par `onEventGuard`.
   */
  toolbar: {
    position: "string",
    columnSeparator: "safeString",
    showUpdateButtons: "boolean",
    showDownload: "boolean",
    showFilter: "boolean",
    showRefresh: "boolean",
  },
  /**
   * ⚠️ P5.8.D.2.C.3.C — `expansion.slot` : conteneur FERMÉ (B1 corrigé).
   *
   * ## Ce que le slot doit permettre
   *
   * Le **round-trip natif** : le comp Table sérialise par défaut
   *
   *     "slot": { "container": { "layout": {} } }
   *
   * Le refuser rendrait tout DSL de Table inchargeable — c'est le bug corrigé
   * en C.3.B.
   *
   * ## Le contournement qui existait (B1, MESURÉ)
   *
   * `slot` était déclaré `plainObject`, donc validé comme un **objet de style**.
   * Ni la liste blanche des composants, ni `onEventGuard` ne s'y appliquaient :
   * un `compType` hors liste blanche **et** un `onEvent` portant `runScript`
   * avec un script arbitraire étaient acceptés et **persistés**.
   *
   * ## La correction (C.3.C)
   *
   * `slot: { emptySlot: true }` — la spec est un **marqueur**, plus une
   * fermeture en bloc :
   *
   *   - en C.3.C, l'interprétation était une liste de clés FERMÉE :
   *     `slot` → `container` → `layout` vide, aucun enfant possible ;
   *   - ⚠️ **depuis B3**, `slot.container.{layout, items}` est OUVERT et
   *     chaque enfant de `items` est validé par `checkChildren` — mêmes
   *     règles qu'à la racine (type autorisé, schéma, `onEvent`, capacités).
   *
   * ⚠️ La protection n'est pas levée, elle est DÉPLACÉE : là où un `items`
   * était refusé en bloc (refus STRUCTUREL qui ne prouvait rien sur les
   * actions), un `runScript` imbriqué reste refusé par le contrôle des
   * capacités. Voir `checkValue` (branche `emptySlot`) et `checkChildren`.
   *
   * Les clés autres que `layout`/`items` restent refusées par défaut.
   *
   * ⚠️ `showConfigModal` est un `stateComp` : il n'est **pas** sérialisé
   * (vérifié), il n'a donc pas à être autorisé.
   *
   * ⚠️ Ce correctif est **local** : il ne crée aucun validateur récursif général
   * et ne touche ni `ALLOWED_COMPONENT_TYPES`, ni `onEventGuard`, ni le moteur
   * Lowcoder.
   */
  expansion: {
    expandable: "boolean",
    singleRowExpand: "boolean",
    slot: { emptySlot: true },
  },
  /**
   * ⚠️ `editModeClicks` : défaut natif `"single"` (MESURÉ).
   *
   * Cette propriété choisit seulement COMMENT l'édition se déclenche (un clic
   * ou deux). Elle n'ACTIVE pas l'édition : l'édition dépend des actions
   * exposées, que `onEventGuard` borne (`ALLOWED_ACTIONS` n'en contient
   * aucune d'écriture, et `saveChanges`/`cancelChanges` restent refusés).
   *
   * ⚠️ On accepte donc les DEUX valeurs natives — refuser `"single"` rendait
   * inchargeable un DSL pourtant produit par le composant lui-même.
   */
  /**
   * ⚠️ P6.A.3-B2 — `editModeClicks` : spec VÉRIFIÉE (et conservée).
   *
   * Doit rester un **tableau d'énumération**, PAS un `enumArray` : le spec
   * `Array.isArray(spec)` (`dslGuard.ts:1254`) valide une **CHAÎNE UNIQUE**
   * contre l'énumération — ce qui est la forme native réelle. `editModeClicks`
   * est un `dropdownControl` (`tableTypes.tsx:273`) qui sérialise `"single"`
   * ou `"double"`, jamais un tableau.
   *
   * **Mesuré** : `"single"` et `"double"` acceptés ; un tableau et une valeur
   * hors énumération refusés. La spec est donc correcte — la vérifier
   * importait, car c'est exactement le point où `hide`/`sort`/
   * `showSizeChanger` avaient été déclarés à tort par le passé.
   *
   * ⚠️ `editModeClicks` n'est PAS une capacité exécutable : il choisit le
   * geste qui ouvre l'édition LOCALE d'une cellule. La persistance Grist reste
   * hors de portée (`executeComp`, absent d'`ALLOWED_ACTIONS`).
   */
  editModeClicks: ["single", "double"],

  hideToolbar: "boolean",
  summaryRows: "string",
  showHeaderGridBorder: "boolean",
  showRowGridBorder: "boolean",
  showHRowGridBorder: "boolean",
  hideHeader: "boolean",
  fixedHeader: "boolean",
  showVerticalScrollbar: "boolean",
  showHorizontalScrollbar: "boolean",
  autoHeight: "string",
  rowAutoHeight: "string",
  tableAutoHeight: "string",
  size: "string",
  searchText: "safeString",
  style: "plainObject",
  rowStyle: "plainObject",
  headerStyle: "plainObject",
  toolbarStyle: "plainObject",
  summaryRowStyle: "plainObject",
  columnsStyle: "plainObject",
  rowColor: "plainObject",
  rowHeight: "plainObject",
};

/**
 * Schéma du Select natif.
 *
 * ## ⚠️ P5.8.D.2.C.4.B — pourquoi ce schéma est OBLIGATOIRE
 *
 * `COMP_SCHEMAS` est indexé par `AllowedComponentType`. Ajouter `select` à la
 * liste blanche **sans** schéma fait **planter** le garde — mesuré en C.4.A :
 *
 *     TypeError: Cannot convert undefined or null to object
 *
 * (`checkSchema(undefined, …)` → `Object.keys(undefined)`). Les deux
 * modifications sont donc **indissociables**.
 *
 * ## Inventaire : 21 propriétés natives (audit C.4.A)
 *
 * Relevées depuis les `childrenMap` natifs, et **non** depuis la sérialisation
 * par défaut — qui omet les valeurs non définies (leçon de `hide` et `sort`) :
 *
 *   SelectChildrenMap (`selectCompConstants.tsx:237-253`)
 *   + selectComp (`selectComp.tsx:25-33`)
 *   + SelectInputValidationChildren (`selectInputConstants.tsx:19-24`)
 *   + formDataChildren (`formDataConstants.tsx:14-16`)
 *
 * ## Ce qui est DÉLIBÉRÉMENT EXCLU
 *
 * | Propriété | Raison |
 * |---|---|
 * | `customRule` | `CustomRuleControl extends StringControl` = **`codeControl`** : il **ÉVALUE** son contenu (audit §7bis). Il n'a pas `evalWithMethods`, donc pas d'accès aux méthodes — mais on ferme la surface, comme `cellColor`. |
 * | `viewRef` | `NO_PERSISTENCE = true`, `toJsonValue()` rend `{}` : **jamais sérialisé** (audit §7ter). Le déclarer serait sans objet. |
 * | `inputValue` | État de **recherche** (`stateComp`), non persisté. |
 * | `onEvent` | Retiré par `withoutOnEvent`, puis validé par `checkOnEvent`. |
 */
const SELECT_SCHEMA: CompSchema = {
  ...COMMON_COMP_PROPS,
  /** ⚠️ `codeControl` : accepte une EXPRESSION (liaison native). */
  options: { selectOptions: true },
  value: "safeString",
  defaultValue: "safeString",
  label: {
    text: "safeString",
    width: "string",
    widthUnit: "string",
    position: "string",
    align: "string",
  },
  placeholder: "safeString",
  /** `BoolCodeControl` — évalue, donc traité comme une expression bornée. */
  disabled: "safeString",
  showSearch: "boolean",
  allowClear: "boolean",
  required: "boolean",
  showValidationWhenEmpty: "boolean",
  allowCustomTags: "boolean",
  formDataKey: "safeString",
  tabIndex: { rawScalar: true },
  margin: "plainObject",
  padding: "plainObject",
  style: "plainObject",
  labelStyle: "plainObject",
  inputFieldStyle: "plainObject",
  childrenInputFieldStyle: "plainObject",
};

const COMP_SCHEMAS: Record<AllowedComponentType, CompSchema> = {
  input: INPUT_SCHEMA,
  button: BUTTON_SCHEMA,
  table: TABLE_SCHEMA,
  select: SELECT_SCHEMA,
};

/**
 * Schéma d'un item de `ui.layout`.
 *
 * **Aligné sur le type `LayoutItem` de Lowcoder** (`src/layout/utils.ts:10-32`), qui est
 * la source de vérité : ce sont exactement les propriétés que `gridLayout` écrit dans le
 * layout, et que `containerView.onLayoutChange` dispatche **sans filtrage**
 * (`containerView.tsx:176` : `changeChildAction("layout", newLayout, true)`).
 *
 * ⚠️ **Pourquoi ces propriétés sont nécessaires** — régression P5.5.7 :
 *
 * Le drag et le redimensionnement écrivent des propriétés **transitoires** dans le
 * layout, que le DSL persisté ne contient jamais :
 *
 *   - `placeholder: true` et `isDragging: true` — écrits par `gridLayout.tsx:383, 601, 677`
 *     pendant un drag. Sans eux dans le schéma, TOUT drag était refusé
 *     (« propriété inconnue »).
 *   - Les propriétés optionnelles peuvent valoir `undefined` : Lowcoder lui-même compare
 *     les layouts avec `_.omitBy(_.isUndefined)` (`containerView.tsx:168`), ce qui confirme
 *     que des clés à `undefined` sont attendues. Le garde les traite comme absentes
 *     (voir `checkSchema`).
 *
 * **Toutes ces propriétés sont sans pouvoir d'exécution** : booléens de présentation,
 * nombres de dimensionnement, énumération de directions de redimensionnement. Aucune
 * n'accepte de chaîne libre, donc le vecteur d'expression `{{…}}` reste fermé.
 */
const LAYOUT_ITEM_SCHEMA: CompSchema = {
  // --- Positionnement (obligatoires dans LayoutItem) ---
  i: "string",
  x: "number",
  y: "number",
  w: "number",
  h: "number",
  // --- Optionnels (layout/utils.ts:10-32) ---
  pos: "number",
  minW: "number",
  minH: "number",
  maxW: "number",
  maxH: "number",
  static: "boolean",
  isDraggable: "boolean",
  isResizable: "boolean",
  isDragging: "boolean",
  hide: "boolean",
  placeholder: "boolean",
  delayCollision: "boolean",
  /** Directions de redimensionnement (`gridLayoutPropTypes.tsx:21`). */
  resizeHandles: { enumArray: ["s", "w", "e", "n", "sw", "nw", "se", "ne"] },
};

/** Schéma d'un item de `ui.items`. */
const ITEM_SCHEMA = {
  compType: "string",
  name: "string",
  comp: "plainObject",
} as const;

/**
 * Copie d'un `comp` SANS sa clé `onEvent`.
 *
 * ⚠️ P5.8.C.2 — `onEvent` est validé par un module dédié (`onEventGuard.ts`),
 * pas par `checkSchema`. On le retire donc le temps de la validation de schéma.
 *
 * La copie est SUPERFICIELLE et ne touche qu'un seul niveau : `comp` est déjà
 * vérifié comme objet simple par `checkSchema`, et ses sous-objets (styles,
 * `label`…) sont validés récursivement par le schéma, inchangés.
 *
 * On ne MUTE jamais l'entrée : `assertDslAllowed` doit rester sans effet de
 * bord, car il reçoit aussi l'état vivant du `DslStore`.
 */
function withoutOnEvent(comp: unknown): unknown {
  if (!isPlainObject(comp)) return comp;
  const obj = comp as Record<string, unknown>;
  if (obj.onEvent === undefined) return comp;
  const { onEvent: _omis, ...rest } = obj;
  return rest;
}

// ---------------------------------------------------------------------------
// Contrôles élémentaires
// ---------------------------------------------------------------------------

/**
 * Détecte une expression dynamique Lowcoder.
 *
 * Lowcoder interprète toute chaîne contenant `{{ ... }}` (segments dynamiques,
 * `eval/utils/segmentUtils.ts`). On refuse la séquence d'ouverture, sans tenter
 * d'analyser l'expression : juger si un JavaScript est « dangereux » suppose de
 * l'analyser, ce que le bac à sable de Lowcoder fait déjà imparfaitement.
 */
function containsExpression(value: string): boolean {
  return value.includes("{{");
}

/**
 * ⚠️ MODE EXPÉRIMENTAL — D3.2, développement local isolé uniquement.
 *
 * ## Ce que ce mode autorise
 *
 * Les expressions `{{…}}` de Lowcoder, donc **l'exécution de JavaScript natif**
 * par `evalScript` (`evalScript.tsx:209-231`, `new Function(code)`).
 *
 * ## Ce que ce mode N'EST PAS
 *
 * **Ce n'est pas une frontière de sécurité.** Le « bac à sable » de Lowcoder est
 * un proxy sur le contexte (`proxySandbox`), pas une isolation d'exécution :
 * `new Function` compile du JavaScript réel.
 *
 * ## Conditions d'activation
 *
 * Le mode n'est activable QUE si les trois conditions sont réunies :
 *
 *   1. un paramètre d'URL explicite (`?gbExperimentalExpressions=1`) ;
 *   2. l'absence du SDK Grist dans la page hôte ;
 *   3. un appelant qui le demande explicitement.
 *
 * ## Portée volontairement étroite
 *
 * L'exception ne s'applique qu'aux propriétés listées dans
 * `EXPERIMENTAL_EXPRESSION_PATHS` — aujourd'hui **le seul texte du Button**.
 * Partout ailleurs, `{{…}}` reste refusé, y compris dans ce mode.
 */
/**
 * Chemins où l'expression est tolérée en mode expérimental.
 *
 * ⚠️ Le chemin réel porte l'IDENTIFIANT CONCRET du composant
 * (`$.ui.items.b1.comp.text`), pas un joker : on matche donc par MOTIF.
 *
 * Le motif est volontairement étroit — seul le `text` d'un item de `ui.items`.
 */
const EXPERIMENTAL_EXPRESSION_PATTERNS: readonly RegExp[] = [
  // `$.ui.items.<id>.comp.text` — la propriété est NOMMÉE, pas générique.
  /^\$\.ui\.items\.[^.]+\.[^.]+\.[^.]+\.[^.]+$/,
];

/** Préfixe et nom de propriété autorisés, en clair. */
const EXPERIMENTAL_PREFIX = "$.ui.items.";
const EXPERIMENTAL_COMP = "comp";

/**
 * Vrai si CE chemin est autorisé en mode expérimental.
 *
 * ## ⚠️ Portée : `comp` et TOUS ses descendants
 *
 * Élargi depuis `.comp.text` seul (P5.7.4.C). Sont désormais acceptés :
 *
 *     $.ui.items.<id>.comp.text
 *     $.ui.items.<id>.comp.defaultValue
 *     $.ui.items.<id>.comp.options.manual.manual
 *     $.ui.items.<id>.comp.data.0.value
 *
 * ## Ce qui reste STRICTEMENT refusé
 *
 * Le chemin doit viser `comp` — la CONFIGURATION du composant — et rien
 * d'autre. Sont donc exclus :
 *
 *     $.ui.items.<id>.name        (identité du composant)
 *     $.ui.items.<id>.compType    (type du composant)
 *     $.ui.items.<id>             (le composant entier)
 *     $.ui.items                  (le conteneur)
 *     $.settings / $.refTree / …  (hors `ui.items`)
 *
 * ## ⚠️ Ce que cela change, et ce que cela NE change PAS
 *
 * La nature du risque est INCHANGÉE : le mode expérimental exécute déjà du
 * JavaScript natif Lowcoder (`evalScript` → `new Function`), et le bac à sable
 * est un proxy sur le contexte, PAS une frontière de sécurité.
 *
 * Ce qui change est la SURFACE : davantage de champs peuvent porter une
 * expression. La restriction reste néanmoins bornée à `comp`, ce qui continue
 * de distinguer la configuration d'un composant de son identité et du reste du
 * document.
 */
export function isExperimentalPath(path: string): boolean {
  if (!path.startsWith(EXPERIMENTAL_PREFIX)) return false;

  const reste = path.slice(EXPERIMENTAL_PREFIX.length);
  // `$.ui.items.<id>.comp…` : le premier segment est l'identifiant du composant.
  const sep = reste.indexOf(".");
  if (sep <= 0) return false;

  const identifiant = reste.slice(0, sep);
  // Un identifiant est un segment UNIQUE : pas de point, pas de tableau.
  if (identifiant.includes("[") || identifiant.includes("]")) return false;

  const apres = reste.slice(sep + 1);
  return apres === EXPERIMENTAL_COMP || apres.startsWith(EXPERIMENTAL_COMP + ".");
}

/**
 * Le mode expérimental d'expressions est-il autorisé dans CETTE page ?
 *
 * ## ⚠️ Ce n'est PAS une isolation de sécurité
 *
 * Le paramètre d'URL est un **interrupteur d'activation**, pas une frontière :
 * quiconque contrôle l'URL l'active. Il ne protège RIEN par lui-même.
 *
 * ## Historique — et pourquoi la règle a changé (P5.7.3.D2.A)
 *
 * La règle refusait auparavant dès que `window.grist` existait, au motif qu'un
 * widget Grist s'exécute dans un document réel. Ce refus avait un effet de
 * bord non voulu : il rendait **impossible toute démonstration d'expression
 * sur des données Grist**, y compris sur un document fictif, alors même que le
 * mode restait explicitement demandé.
 *
 * Décision assumée : la présence du SDK ne refuse plus. Seule compte
 * l'activation EXPLICITE. Le refus par défaut, lui, est conservé — sans
 * `gbExperimentalExpressions=1`, les expressions restent interdites partout.
 *
 * ## Ce que cela implique, dit sans détour
 *
 * Dans un widget Grist, activer cette option fait exécuter du **JavaScript
 * natif Lowcoder** (`evalScript` → `new Function`) dans une page qui détient
 * `requiredAccess: "full"` sur le document. Le bac à sable de Lowcoder est un
 * proxy sur le contexte, **pas** une frontière de sécurité.
 *
 * GristBlocks n'étant pas publié, cette activation est réservée au
 * DÉVELOPPEMENT. Une publication exigera une décision de sécurité distincte.
 */
/**
 * Vrai si la page tourne en contexte WIDGET (le mode normal).
 *
 * Le mode widget est le mode NORMAL : c'est `?demo=1` qui DÉCLARE le
 * standalone de démonstration, et l'exclut alors.
 *
 * ⚠️ Ce marqueur n'est PAS une frontière de sécurité : il autorise seulement
 * la présence de Queries, dont les types restent bornés par `querySchema.ts`.
 *
 * ⚠️ Défini ICI et non dans `studioPage` : `LowcoderPreview` en a besoin pour
 * décider du montage des vues de Query, et l'importer depuis `studioPage`
 * créerait un CYCLE (`studioPage` → `LowcoderPreview` → `studioPage`).
 */
export function isWidgetPilotEnabled(
  search: string = typeof window !== "undefined" ? window.location.search : ""
): boolean {
  return new URLSearchParams(search).get("demo") !== "1";
}

/**
 * Mode expressions (`{{…}}`) : URL **ou** préférence locale.
 *
 * ⚠️ P7.16 — l'activation par l'URL reste prioritaire ; en l'absence de
 * paramètre explicite (`search` fourni = test pur), on lit la préférence
 * `localStorage.gbExperimentalExpressions = "1"` posée par le bandeau du
 * Studio. Aucun refus lié à l'environnement : c'est toujours une activation
 * EXPLICITE de l'auteur.
 */
export function isExperimentalExpressionsAllowed(search?: string): boolean {
  const explicit = search !== undefined;
  const query = explicit
    ? search
    : typeof window !== "undefined"
      ? window.location.search
      : "";
  if (new URLSearchParams(query).get("gbExperimentalExpressions") === "1") {
    return true;
  }
  if (explicit) return false;
  try {
    return (
      typeof localStorage !== "undefined" &&
      localStorage.getItem("gbExperimentalExpressions") === "1"
    );
  } catch {
    return false;
  }
}

function checkSafeString(
  value: unknown,
  path: string,
  options?: DslGuardOptions
): void {
  if (typeof value !== "string") {
    throw new DslGuardError(`chaîne attendue, reçu ${typeof value}`, path);
  }
  // ⚠️ Exception expérimentale, strictement limitée aux chemins déclarés.
  // On vérifie AUSSI le motif : le chemin réel porte l'identifiant du composant.
  if (options?.allowExpressionsIn && isExperimentalPath(path)) {
    return;
  }
  if (containsExpression(value)) {
    throw new DslGuardError(
      `expression dynamique « {{…}} » interdite (valeur : ${JSON.stringify(
        value.slice(0, 60)
      )})`,
      path
    );
  }
}

/**
 * Parcourt une valeur et refuse toute chaîne contenant une expression.
 *
 * Utilisé pour les objets de style, dont on ne connaît pas la forme exacte : plutôt
 * que d'énumérer leurs clés, on garantit qu'AUCUNE de leurs valeurs n'est évaluable.
 *
 * ## ⚠️ P6.A.3-B1.1 — DÉFAUT CORRIGÉ : parcours TOTAL
 *
 * Cette fonction était **récursive sans borne** : un objet **cyclique** la faisait
 * déborder (`RangeError: Maximum call stack size exceeded`). Elle est atteinte
 * depuis `checkSchema` (`comp: "plainObject"`) — donc par tout `comp` — et
 * `assertDslAllowed` reçoit aussi des objets **JavaScript**, où un cycle est
 * possible (`dslStore.ts:408`), pas seulement du JSON.
 *
 * **Un garde qui plante n'est pas un garde** : il ne refuse pas, il interrompt.
 * Le parcours est donc rendu **total** par deux garanties, celles de B1 :
 *
 *   1. **refus explicite** au-delà de `PROFONDEUR_MAX_PARCOURS` ;
 *   2. **détection de cycle** par les ANCÊTRES du chemin courant.
 *
 * ## ⚠️ Les règles de contrôle des expressions sont INCHANGÉES
 *
 * Ce lot ne touche **que** la façon de parcourir. Le test appliqué à chaque
 * chaîne — `isExperimentalPath` puis `containsExpression` — est **identique au
 * caractère près**. Aucune expression auparavant refusée n'est acceptée, et
 * réciproquement.
 *
 * @param ancetresParam ANCÊTRES de la branche en cours (voir `descendIntoContainers`)
 */
function checkNoExpressionDeep(
  value: unknown,
  path: string,
  options?: DslGuardOptions,
  profondeur = 0,
  ancetresParam?: WeakSet<object>
): void {
  if (typeof value === "string") {
    // ⚠️ Même exception que `checkSafeString`, strictement bornée au chemin.
    if (options?.allowExpressionsIn && isExperimentalPath(path)) {
      return;
    }
    if (containsExpression(value)) {
      throw new DslGuardError(
        `expression dynamique « {{…}} » interdite (valeur : ${JSON.stringify(
          value.slice(0, 60)
        )})`,
        path
      );
    }
    return;
  }

  /*
    ⚠️ Les scalaires ne peuvent pas contenir de cycle : on sort AVANT tout
    comptage de profondeur. Sans cela, un document profond mais parfaitement
    légitime de scalaires serait refusé — un faux positif.
  */
  if (value === null || typeof value !== "object") {
    return;
  }

  // --- refus EXPLICITE de profondeur (jamais un abandon silencieux) ---
  if (profondeur > PROFONDEUR_MAX_PARCOURS) {
    throw new DslGuardError(
      `imbrication trop profonde (max ${PROFONDEUR_MAX_PARCOURS}) : ` +
        `les expressions de cette branche ne peuvent pas être contrôlées`,
      path
    );
  }

  /*
    ⚠️ Détection de cycle SCOPÉE AU CHEMIN — même contrat que `descendIntoContainers`.

    `ancetres` ne contient que les ANCÊTRES : l'objet y est ajouté avant la
    descente et **retiré après** (voir le `finally`). Une référence PARTAGÉE
    entre deux branches SŒURS n'est donc **pas** un cycle — cas légitime et
    fréquent (le même `layout` vide réutilisé). La refuser serait un faux
    positif : c'est précisément le test T4 du lot.

    ⚠️ POURQUOI PAS de `new WeakSet(ancetresParam)` : un `WeakSet` n'est **pas
    itérable**, on ne peut pas le cloner. On partage donc UNE instance, et c'est
    le retrait qui garantit la sémantique « ancêtres seuls ».
  */
  const ancetres = ancetresParam ?? new WeakSet<object>();
  if (ancetres.has(value)) {
    throw new DslGuardError(
      "structure cyclique : une valeur se contient elle-même " +
        "(les expressions de cette branche ne peuvent pas être contrôlées)",
      path
    );
  }
  ancetres.add(value);

  try {
    if (Array.isArray(value)) {
      value.forEach((v, i) =>
        checkNoExpressionDeep(v, `${path}[${i}]`, options, profondeur + 1, ancetres)
      );
      return;
    }
    if (isPlainObject(value)) {
      for (const [k, v] of Object.entries(value as Record<string, unknown>)) {
        checkNoExpressionDeep(v, `${path}.${k}`, options, profondeur + 1, ancetres);
      }
    }
  } finally {
    /*
      ⚠️ TOUJOURS retiré, y compris sur exception : le garde est appelé
      PLUSIEURS FOIS sur le MÊME arbre par le `DslStore` (construction, état
      réduit, état publié). Sans ce retrait, un premier refus laisserait
      l'objet dans l'ensemble et fausserait les contrôles suivants.
    */
    ancetres.delete(value);
  }
}

/** Spécifications scalaires. Toute autre valeur est un objet imbriqué (`CompSchema`). */
const SCALAR_SPECS = new Set([
  "string",
  "number",
  "boolean",
  "plainObject",
  "safeString",
]);

/**
 * ⚠️ P5.8.D.2.C.3.B (correctif 2) — validation de `tagColors`.
 *
 * Structure d'OPTIONS d'affichage (libellés, couleurs, icônes) attachée au
 * rendu `tag` d'une colonne. Elle est sérialisée par le comp même quand la
 * colonne provient des données de démonstration (`department`, `isTag: true`).
 *
 * ⚠️ Le point sensible est `mapData` : c'est un `CodeNode`
 * (`optionsControl.tsx:343`), donc une surface d'EXÉCUTION. On le fige à
 * `"[]"` — la valeur par défaut — de sorte qu'aucune expression utilisateur
 * ne puisse y être évaluée.
 *
 * Tout le reste (couleurs, bordures, icônes) est accepté comme chaînes SANS
 * expression.
 */
function checkTagColors(value: unknown, path: string): void {
  if (!isPlainObject(value)) {
    throw new DslGuardError(`tagColors attendu (objet)`, path);
  }
  const tc = value as Record<string, unknown>;

  // `optionType` : mode manuel uniquement (le mode mappé exécuterait du code).
  if (tc.optionType !== "manual") {
    throw new DslGuardError(
      `optionType \`manual\` attendu, reçu ${JSON.stringify(tc.optionType)}`,
      `${path}.optionType`
    );
  }

  /*
    ⚠️ `mapData` : on accepte la clé, mais `data` DOIT valoir `"[]"`.
    C'est ce qui empêche toute exécution d'expression dans cette surface.
  */
  if (tc.mapData !== undefined) {
    if (!isPlainObject(tc.mapData)) {
      throw new DslGuardError(`mapData attendu (objet)`, `${path}.mapData`);
    }
    const md = tc.mapData as Record<string, unknown>;
    if (md.data !== "[]") {
      throw new DslGuardError(
        `mapData.data doit valoir \`[]\` (aucune expression), reçu ${JSON.stringify(
          md.data
        ).slice(0, 40)}`,
        `${path}.mapData.data`
      );
    }
    const styleMap = md.mapData;
    if (styleMap !== undefined) {
      if (!isPlainObject(styleMap)) {
        throw new DslGuardError(`mapData.mapData attendu (objet)`, `${path}.mapData.mapData`);
      }
      checkTagStyleStrings(styleMap as Record<string, unknown>, `${path}.mapData.mapData`);
    }
    for (const cle of Object.keys(md)) {
      if (cle !== "data" && cle !== "mapData") {
        throw new DslGuardError(
          `clé mapData non autorisée \`${cle}\``,
          `${path}.mapData.${cle}`
        );
      }
    }
  }

  // Les tags manuels : uniquement des chaînes de style, sans expression.
  const manuel = tc.manual;
  if (manuel !== undefined) {
    if (!isPlainObject(manuel)) {
      throw new DslGuardError(`manual attendu (objet)`, `${path}.manual`);
    }
    const m = manuel as Record<string, unknown>;
    for (const cle of Object.keys(m)) {
      if (cle !== "manual") {
        throw new DslGuardError(`clé manual non autorisée \`${cle}\``, `${path}.manual.${cle}`);
      }
    }
    const liste = m.manual;
    if (liste !== undefined) {
      if (!Array.isArray(liste)) {
        throw new DslGuardError(`liste de tags attendue`, `${path}.manual.manual`);
      }
      liste.forEach((tag, idx) => {
        if (!isPlainObject(tag)) {
          throw new DslGuardError(`tag attendu (objet)`, `${path}.manual.manual[${idx}]`);
        }
        checkTagStyleStrings(tag as Record<string, unknown>, `${path}.manual.manual[${idx}]`);
      });
    }
  }

  // Aucune autre clé : `onEvent` notamment reste dehors.
  const CLES_TAGCOLORS = ["optionType", "manual", "mapData"];
  for (const cle of Object.keys(tc)) {
    if (!CLES_TAGCOLORS.includes(cle)) {
      throw new DslGuardError(
        `clé tagColors non autorisée \`${cle}\``,
        `${path}.${cle}`
      );
    }
  }
}

/** Un tag ne porte que des chaînes de STYLE — jamais d'expression. */
function checkTagStyleStrings(tag: Record<string, unknown>, path: string): void {
  for (const cle of Object.keys(tag)) {
    const v = tag[cle];
    if (typeof v !== "string") {
      throw new DslGuardError(`chaîne attendue pour \`${cle}\`, reçu ${typeof v}`, `${path}.${cle}`);
    }
    if (v.includes("{{")) {
      throw new DslGuardError(
        `expression interdite dans un style de tag (valeur : ${JSON.stringify(v.slice(0, 40))})`,
        `${path}.${cle}`
      );
    }
  }
}

function checkValue(
  spec: ValueSpec | CompSchema,
  value: unknown,
  path: string,
  options?: DslGuardOptions,
  /*
    ⚠️ P6.A.3-B3 — cibles DECLAREES, propagees jusqu'aux slots.

    Un enfant imbrique doit voir les MEMES ensembles de queries/tempStates que
    la racine : sinon `executeQuery` visant une query declaree serait refuse a
    tort dans un conteneur, et la verification par reference serait perdue en
    profondeur.
  */
  knownQueries?: ReadonlySet<string>,
  knownTempStates?: ReadonlySet<string>
): void {
  // Objet imbriqué (schéma) : tout ce qui n'est ni un scalaire connu, ni un tableau
  // d'énumération, est traité comme un schéma à valider récursivement.
  if (typeof spec === "string" && !SCALAR_SPECS.has(spec)) {
    // Énumération réduite à une seule valeur littérale (ex. `appliedThemeId: ""`).
    if (value !== spec) {
      throw new DslGuardError(
        `valeur ${JSON.stringify(value)} non autorisée (seule valeur acceptée : ${JSON.stringify(spec)})`,
        path
      );
    }
    return;
  }

  if (Array.isArray(spec)) {
    if (typeof value !== "string" || !spec.includes(value)) {
      throw new DslGuardError(
        `valeur ${JSON.stringify(value)} non autorisée (attendu : ${spec
          .map((s: string) => JSON.stringify(s))
          .join(", ")})`,
        path
      );
    }
    return;
  }

  // Tableau dont chaque élément doit appartenir à l'énumération (ex. `resizeHandles`).
  if (typeof spec === "object" && spec !== null && "enumArray" in spec) {
    /*
      ⚠️ Assertion localisée, et non un `in` seul : `CompSchema` porte une
      signature d'index (`[propriété: string]`), donc TypeScript ne peut pas
      exclure qu'un schéma imbriqué possède aussi `enumArray` — le `in` ne
      départage plus l'union. Avant correction de l'alias circulaire, cette
      branche n'était même pas vérifiée : l'erreur TS2456 faisait retomber
      `CompSchema` sur `any`.
    */
    const allowed = (spec as { readonly enumArray: readonly string[] }).enumArray;
    if (!Array.isArray(value)) {
      throw new DslGuardError(`tableau attendu, reçu ${typeof value}`, path);
    }
    value.forEach((entry, idx) => {
      if (typeof entry !== "string" || !allowed.includes(entry)) {
        throw new DslGuardError(
          `valeur ${JSON.stringify(entry)} non autorisée (attendu : ${allowed
            .map((s: string) => JSON.stringify(s))
            .join(", ")})`,
          `${path}[${idx}]`
        );
      }
    });
    return;
  }

  /*
    ⚠️ P5.8.D.2.C.3.B — nombre OU `null`.
    Défaut natif de `pagination.changeablePageSize` (mesuré).
  */
  if (typeof spec === "object" && spec !== null && "numberOrNull" in spec) {
    /*
      ⚠️ P5.8.D.2.C.3.B — `null`, `undefined` OU `NaN`.

      **Mesure** : le défaut natif de `pagination.changeablePageSize` est `NaN`,
      et NON `null`. `JSON.stringify` le rend `null`, ce qui masquait la cause :
      `typeof` vaut `"number"` et `Number.isFinite` est faux. D'où l'erreur
      trompeuse « reçu null » sur un DSL produit par le composant lui-même.

      ⚠️ `NaN` signifie ici « aucune taille de page changeable » — c'est la
      sentinelle du contrôle, pas une valeur exploitable. L'accepter n'ouvre
      rien : `NaN` ne peut pas être une taille de page, et cette propriété
      n'agit que sur l'AFFICHAGE de la pagination.

      ⚠️ `Infinity` reste REFUSÉ — seuls `null`, `undefined` et `NaN` passent.
    */
    if (value === null || value === undefined) {
      return;
    }
    if (typeof value === "number" && Number.isNaN(value)) {
      return;
    }
    if (typeof value !== "number" || !Number.isFinite(value)) {
      throw new DslGuardError(
        `nombre fini, null ou NaN attendu, reçu ${JSON.stringify(value)}`,
        path
      );
    }
    return;
  }

  /*
    ⚠️ P5.8.D.2.C.3.B — tableau VIDE uniquement (défaut natif de `sort`).
  */
  if (typeof spec === "object" && spec !== null && "emptyArray" in spec) {
    if (!Array.isArray(value)) {
      throw new DslGuardError(`tableau attendu, reçu ${typeof value}`, path);
    }
    if (value.length > 0) {
      throw new DslGuardError(
        `tableau vide attendu (configuration hors périmètre), reçu ${value.length} élément(s)`,
        path
      );
    }
    return;
  }

  /*
    ⚠️ P5.8.D.2.C.3.C (correctif 4) — liste de TRI de Table.

    Forme acceptée : un tableau de `SortValue`
    (`tableTypes.tsx:161-164`) = `{ column?: string; desc?: boolean }`.

    ⚠️ Validation clé par clé : aucune clé hors `column`/`desc`, aucune
    expression. Un tri ne doit pas pouvoir lire le document.
  */
  if (typeof spec === "object" && spec !== null && "sortArray" in spec) {
    if (!Array.isArray(value)) {
      throw new DslGuardError(`tableau de tri attendu, reçu ${typeof value}`, path);
    }
    value.forEach((entree, idx) => {
      const p = `${path}[${idx}]`;
      if (!isPlainObject(entree)) {
        throw new DslGuardError(`entrée de tri attendue (objet), reçue ${typeof entree}`, p);
      }
      const e = entree as Record<string, unknown>;
      for (const cle of Object.keys(e)) {
        if (cle !== "column" && cle !== "desc") {
          throw new DslGuardError(
            `clé de tri non autorisée \`${cle}\` (seuls \`column\` et \`desc\` sont acceptés)`,
            `${p}.${cle}`
          );
        }
      }
      if (e.column !== undefined) {
        if (typeof e.column !== "string") {
          throw new DslGuardError(
            `column attendu (chaîne), reçu ${typeof e.column}`,
            `${p}.column`
          );
        }
        if (e.column.includes("{{")) {
          throw new DslGuardError(
            `expression interdite dans une colonne de tri`,
            `${p}.column`
          );
        }
      }
      if (e.desc !== undefined && typeof e.desc !== "boolean") {
        throw new DslGuardError(
          `desc attendu (booléen), reçu ${typeof e.desc}`,
          `${p}.desc`
        );
      }
    });
    return;
  }

  /*
    ⚠️ P6.A.2 — VALEUR BRUTE d'un contrôle de code.

    Accepte une chaîne (bornée par `checkSafeString`, donc les expressions
    restent soumises à `allowExpressionsIn`), un booléen ou un nombre fini.

    ⚠️ Aucun objet ni tableau : ces contrôles ne sérialisent que des scalaires.
  */
  if (typeof spec === "object" && spec !== null && "rawScalar" in spec) {
    if (typeof value === "string") {
      checkSafeString(value, path, options);
      return;
    }
    if (typeof value === "boolean") return;
    if (typeof value === "number" && Number.isFinite(value)) return;
    throw new DslGuardError(
      `valeur scalaire attendue (chaîne, booléen ou nombre), reçu ${typeof value}`,
      path
    );
  }

  /*
    ⚠️ P5.8.D.2.C.4.B — OPTIONS d'un Select natif.

    ## Les deux branches sont validées INDÉPENDAMMENT

    ⚠️ Mesuré en C.4.A : en mode `map`, `manual` reste sérialisé. On ne
    conditionne donc RIEN à `optionType` — sinon on refuserait le DSL que le
    comp vient d'écrire (bug `sort`/`hide` transposé).

    ## Bornage
      - clés inconnues refusées à CHAQUE niveau (liste fermée) ;
      - `mapData.data` : expression `{{…}}` autorisée, rien d'autre ;
      - les 5 champs de `SelectOption` seulement, aucune clé de plus ;
      - `onEvent` n'existe pas dans `SelectOption` ⇒ refusé par la liste.
  */
  if (typeof spec === "object" && spec !== null && "selectOptions" in spec) {
    if (!isPlainObject(value)) {
      throw new DslGuardError(`options attendues (objet), reçu ${typeof value}`, path);
    }
    const o = value as Record<string, unknown>;

    // Niveau 1 — les 3 clés natives d'`optionsControl`.
    const CLES_OPTIONS = ["optionType", "manual", "mapData"];
    for (const cle of Object.keys(o)) {
      if (!CLES_OPTIONS.includes(cle)) {
        throw new DslGuardError(
          `clé d'options non autorisée \`${cle}\` (seules : ${CLES_OPTIONS.join(", ")})`,
          `${path}.${cle}`
        );
      }
    }

    // `optionType` : les DEUX modes natifs (`OptionTypes`, optionsControl.tsx:64-73).
    if (o.optionType !== undefined) {
      if (o.optionType !== "manual" && o.optionType !== "map") {
        throw new DslGuardError(
          `optionType attendu \`manual\` ou \`map\`, reçu ${JSON.stringify(o.optionType)}`,
          `${path}.optionType`
        );
      }
    }

    /*
      ⚠️ Champs d'une option (`SelectOption`, optionsControl.tsx:485-493).
      ⚠️ Aucun `onEvent` : ce comp n'en déclare pas.
    */
    const CLES_OPTION = ["value", "label", "prefixIcon", "disabled", "hidden"];

    /** Valide une liste d'options. `expressions` : `{{item.x}}` autorisé ? */
    const checkListeOptions = (liste: unknown, p: string, expressions: boolean): void => {
      if (!Array.isArray(liste)) {
        throw new DslGuardError(`options attendues (tableau), reçu ${typeof liste}`, p);
      }
      liste.forEach((opt, idx) => {
        const po = `${p}[${idx}]`;
        if (!isPlainObject(opt)) {
          throw new DslGuardError(`option attendue (objet), reçue ${typeof opt}`, po);
        }
        const op = opt as Record<string, unknown>;
        for (const cle of Object.keys(op)) {
          if (!CLES_OPTION.includes(cle)) {
            throw new DslGuardError(
              `clé d'option non autorisée \`${cle}\` (seules : ${CLES_OPTION.join(", ")})`,
              `${po}.${cle}`
            );
          }
        }
        for (const cle of ["value", "label"]) {
          const v = op[cle];
          if (v === undefined) continue;
          if (typeof v !== "string") {
            throw new DslGuardError(`chaîne attendue pour \`${cle}\`, reçu ${typeof v}`, `${po}.${cle}`);
          }
          /*
            ⚠️ En mode `manual`, aucune expression : une liste littérale.
            En mode mappé, `{{item.x}}` est le mécanisme NATIF de mappage.
          */
          if (!expressions && v.includes("{{")) {
            throw new DslGuardError(
              `expression interdite dans une option manuelle (valeur : ${JSON.stringify(v.slice(0, 40))})`,
              `${po}.${cle}`
            );
          }
        }
        for (const cle of ["disabled", "hidden"]) {
          const v = op[cle];
          if (v !== undefined && typeof v !== "boolean") {
            throw new DslGuardError(`booléen attendu pour \`${cle}\`, reçu ${typeof v}`, `${po}.${cle}`);
          }
        }
        // `prefixIcon` : objet de style, aucune expression.
        if (op.prefixIcon !== undefined) {
          if (!isPlainObject(op.prefixIcon)) {
            throw new DslGuardError(`prefixIcon attendu (objet)`, `${po}.prefixIcon`);
          }
          checkNoExpressionDeep(op.prefixIcon, `${po}.prefixIcon`, options);
        }
      });
    };

    // Niveau 2 — branche `manual` (acceptée même en mode `map`).
    if (o.manual !== undefined) {
      if (!isPlainObject(o.manual)) {
        throw new DslGuardError(`manual attendu (objet), reçu ${typeof o.manual}`, `${path}.manual`);
      }
      const m = o.manual as Record<string, unknown>;
      for (const cle of Object.keys(m)) {
        if (cle !== "manual") {
          throw new DslGuardError(
            `clé manual non autorisée \`${cle}\``,
            `${path}.manual.${cle}`
          );
        }
      }
      if (m.manual !== undefined) {
        checkListeOptions(m.manual, `${path}.manual.manual`, false);
      }
    }

    // Niveau 2 — branche `mapData` (acceptée même en mode `manual`).
    if (o.mapData !== undefined) {
      if (!isPlainObject(o.mapData)) {
        throw new DslGuardError(`mapData attendu (objet), reçu ${typeof o.mapData}`, `${path}.mapData`);
      }
      const md = o.mapData as Record<string, unknown>;
      for (const cle of Object.keys(md)) {
        if (cle !== "data" && cle !== "mapData") {
          throw new DslGuardError(
            `clé mapData non autorisée \`${cle}\` (seules : data, mapData)`,
            `${path}.mapData.${cle}`
          );
        }
      }
      /*
        ⚠️ `data` est un `ArrayControl` (`codeControl.tsx:519`), donc un contrôle
        de CODE : il ÉVALUE. C'est le chemin NATIF de liaison `{{query.data}}`.
        On exige une chaîne — le contrôle du contenu reste `checkSafeString`,
        appliqué plus bas par le chemin expérimental.
      */
      if (md.data !== undefined) {
        if (typeof md.data !== "string") {
          throw new DslGuardError(`data attendu (chaîne), reçu ${typeof md.data}`, `${path}.mapData.data`);
        }
        // `[]` (défaut) ou une expression `{{…}}` : rien d'autre.
        const estDefaut = md.data.trim() === "[]";
        if (!estDefaut && !containsExpression(md.data)) {
          throw new DslGuardError(
            `data attendu \`[]\` ou une expression \`{{…}}\`, reçu ${JSON.stringify(md.data.slice(0, 40))}`,
            `${path}.mapData.data`
          );
        }
      }
      // Le mappage : un objet d'options, expressions `{{item.x}}` autorisées.
      if (md.mapData !== undefined) {
        if (!isPlainObject(md.mapData)) {
          throw new DslGuardError(`mapData.mapData attendu (objet)`, `${path}.mapData.mapData`);
        }
        checkListeOptions([md.mapData], `${path}.mapData.mapData`, true);
      }
    }
    return;
  }

  /*
    ⚠️ P5.8.D.2.C.3.C — conteneur de slot natif en lecture seule (ferme B1).

    Règle : liste de clés FERMÉE à chaque niveau. On n'énumère pas ce qu'on
    interdit — on énumère ce qu'on AUTORISE, et tout le reste est refusé.
  */
  /*
    ⚠️ P6.A.3-B3 — SLOT DE CONTENEUR : OUVERT, mais les enfants sont VALIDÉS.

    ## Ce que cette branche faisait (P5.8.D.2.C.3.C)

    Elle FERMAIT le slot : `slot → container → layout` vide, toute autre clé
    refusée. C'était la correction d'un contournement **mesuré** en B1 — `slot`
    était `plainObject`, donc validé comme un objet de style : ni la liste des
    composants ni `onEventGuard` ne s'y appliquaient, et un `runScript`
    arbitraire était accepté puis persisté.

    ## ⚠️ Pourquoi la fermeture est remplacée, et non simplement levée

    Rouvrir sans contrôle rouvrirait exactement ce trou : `items` redeviendrait
    un objet libre. On ne lève donc PAS la protection — on la **déplace** : les
    enfants sont validés par `checkChildren`, avec les mêmes règles qu'à la
    racine (type autorisé, schéma, `onEvent`, expressions).

    Mesuré : un `runScript` dans un slot reste REFUSÉ après ce changement.

    ## La forme acceptée

    `slot.container.{layout, items}` — `layout` et `items` sont les deux clés
    du conteneur natif. `layout` reste un objet de style (aucune expression) ;
    `items` porte les composants, désormais validés un par un.
  */
  if (typeof spec === "object" && spec !== null && "emptySlot" in spec) {
    if (!isPlainObject(value)) {
      throw new DslGuardError(`slot attendu (objet), reçu ${typeof value}`, path);
    }
    const slot = value as Record<string, unknown>;

    // Niveau 1 — `slot` : seul `container` est autorisé.
    for (const cle of Object.keys(slot)) {
      if (cle !== "container") {
        throw new DslGuardError(
          `clé de slot non autorisée \`${cle}\` (seul \`container\` est accepté)`,
          `${path}.${cle}`
        );
      }
    }

    if (slot.container === undefined) return; // forme minimale, le comp normalise
    if (!isPlainObject(slot.container)) {
      throw new DslGuardError(
        `container attendu (objet), reçu ${typeof slot.container}`,
        `${path}.container`
      );
    }
    const container = slot.container as Record<string, unknown>;

    // Niveau 2 — `container` : `layout` (style) et `items` (enfants).
    for (const cle of Object.keys(container)) {
      if (cle !== "layout" && cle !== "items") {
        throw new DslGuardError(
          `clé de conteneur non autorisée \`${cle}\` (seuls \`layout\` et \`items\` sont acceptés)`,
          `${path}.container.${cle}`
        );
      }
    }

    // `layout` : objet de style, aucune expression.
    if (container.layout !== undefined) {
      if (!isPlainObject(container.layout)) {
        throw new DslGuardError("layout attendu (objet)", `${path}.container.layout`);
      }
      checkNoExpressionDeep(container.layout, `${path}.container.layout`, options);
    }

    /*
      ⚠️ `items` : LES ENFANTS SONT VALIDÉS, pas seulement acceptés.

      C'est ici que se joue la sécurité du slot. `checkChildren` applique à
      chaque enfant les mêmes règles qu'à la racine.
    */
    if (container.items !== undefined) {
      if (!isPlainObject(container.items)) {
        throw new DslGuardError("items attendu (objet)", `${path}.container.items`);
      }
      for (const [k, enfant] of Object.entries(container.items as Record<string, unknown>)) {
        if (enfant === undefined) continue;
        checkItem(
          enfant,
          `${path}.container.items.${k}`,
          knownQueries ?? new Set<string>(),
          knownTempStates ?? new Set<string>(),
          options
        );
      }
    }
    return;
  }
  /*
    ⚠️ P5.8.D.2.C.3.B — colonnes dérivées des données (forme fermée).
  */
  if (typeof spec === "object" && spec !== null && "columnArray" in spec) {
    if (!Array.isArray(value)) {
      throw new DslGuardError(`tableau de colonnes attendu, reçu ${typeof value}`, path);
    }
    value.forEach((col, idx) => {
      const p = `${path}[${idx}]`;
      if (!isPlainObject(col)) {
        throw new DslGuardError(`colonne attendue (objet), reçu ${typeof col}`, p);
      }
      const c = col as Record<string, unknown>;
      // Le champ pilotant la colonne : le nom du champ de données.
      if (typeof c.dataIndex !== "string" || c.dataIndex === "") {
        throw new DslGuardError(`dataIndex (chaîne non vide) attendu`, `${p}.dataIndex`);
      }
      /*
        ⚠️ Zone la plus sensible : `render` est un COMPOSANT. On n'accepte que
        le rendu par défaut que la Table génère elle-même.
      */
      const render = c.render;
      if (render !== undefined) {
        if (!isPlainObject(render)) {
          throw new DslGuardError(`render attendu (objet)`, `${p}.render`);
        }
        const r = render as Record<string, unknown>;
        /*
          ⚠️ P5.8.D.2.C.3.B (correctif) — `text` ET `tag`.

          **Bug mesuré en navigateur** : glisser une Table depuis la palette
          levait
          « seul le rendu `text` est autorisé dans une colonne, reçu "tag" »
          sur `columns[3].render.compType`, et la Table ne s'affichait PAS.

          Cause : les données de DÉMONSTRATION du natif marquent la colonne
          `department` avec `isTag: true` (`i18n/locales/enObj.tsx:49`), et
          `newPrimaryColumn` choisit alors `compType: "tag"`
          (`tableColumnComp.tsx:498`). Refuser `tag` rendait donc **impossible
          le simple dépôt d'une Table neuve**.

          ⚠️ `tag` reste borné : ce n'est pas un composant libre. Il n'accepte
          ici QUE `{ text: "{{currentCell}}" }` — soit le rendu par défaut que la
          Table génère elle-même. `tagColors` (qui porte un `onEvent`
          déclencheur d'action, `columnTagsComp.tsx:133-137`) reste **REFUSÉ**.
        */
        if (r.compType !== "text" && r.compType !== "tag") {
          throw new DslGuardError(
            `seul le rendu \`text\` ou \`tag\` est autorisé dans une colonne, reçu ${JSON.stringify(
              r.compType
            )}`,
            `${p}.render.compType`
          );
        }
        const rc = r.comp;
        if (!isPlainObject(rc)) {
          throw new DslGuardError(`comp de rendu attendu (objet)`, `${p}.render.comp`);
        }
        /*
          ⚠️ Le rendu d'une colonne se limite à `{{currentCell}}` : la cellule
          courante, et rien d'autre. Aucune autre expression n'est acceptée.
        */
        if ((rc as any).text !== "{{currentCell}}") {
          throw new DslGuardError(
            `rendu de colonne attendu : \`{{currentCell}}\` uniquement`,
            `${p}.render.comp.text`
          );
        }
        /*
          ⚠️ P5.8.D.2.C.3.B (correctif 2) — `tagColors` ACCEPTÉ, mais FIGÉ.

          **2e bug mesuré en navigateur** (round-trip) : le comp sérialise une
          colonne `tag` AVEC `tagColors`, que l'entrée ne portait pas. Refuser
          cette clé rendait le DSL **inchargeable après le dépôt** :

            columns[3].render.comp.tagColors : clé de rendu non autorisée

          `tagColors` est une structure d'OPTIONS (libellés, couleurs, icônes).
          Elle n'est acceptée que dans sa forme par DÉFAUT, et — point décisif —
          `mapData.data` doit valoir exactement `"[]"`.

          Pourquoi : `mapData` est un `CodeNode` (`optionsControl.tsx:343`), donc
          une **surface d'exécution**. Le figer à `"[]"` garantit qu'aucune
          expression n'y est évaluée, tout en laissant passer le défaut natif.

          ⚠️ `onEvent` reste **REFUSÉ** : c'est lui qui déclencherait une action.
        */
        for (const cle of Object.keys(rc as Record<string, unknown>)) {
          if (cle === "text") {
            continue;
          }
          if (cle === "tagColors") {
            checkTagColors((rc as Record<string, unknown>).tagColors, `${p}.render.comp.tagColors`);
            continue;
          }
          throw new DslGuardError(
            `clé de rendu non autorisée \`${cle}\` (seuls \`text\` et \`tagColors\` sont acceptés)`,
            `${p}.render.comp.${cle}`
          );
        }
      }
      /*
        ⚠️ Toutes les autres propriétés sont des CHAÎNES de style. On refuse
        toute expression : une colonne ne doit pas pouvoir lire le document.
        Seules les clés connues sont acceptées.
      */
      /*
        ⚠️ Liste EXACTE des clés qu'une colonne générée porte — RELEVÉE par mesure,
        et non supposée. Toute clé hors de cette liste est refusée.
      */
      /*
        ⚠️ P5.8.D.2.C.3.C (correctif 3) — liste COMPLÈTE des contrôles de colonne.

        **Bug mesuré en navigateur** : masquer une colonne levait
        « propriété de colonne inconnue `hide` », et le DSL n'était plus
        rechargeable.

        Cause : ma liste avait été relevée sur une colonne GÉNÉRÉE, où les
        contrôles non définis ne sont **pas sérialisés**. `hide`, `sortable`,
        `editable`… n'apparaissent qu'une fois **définis** par l'utilisateur.

        La source de vérité est `columnChildrenMap`
        (`tableColumnComp.tsx:118-156`) — on s'y aligne désormais, contrôle par
        contrôle.

        ⚠️ `cellColor` est **VOLONTAIREMENT EXCLU** : son `color` est un
        `ColorOrBoolCodeControl` (`:68`), donc une **surface d'exécution**.
        Il n'est pas sérialisé par défaut (mesuré) ; l'ouvrir serait un
        élargissement, comme `mapData` qu'on fige ailleurs.
      */
      const CLES_COLONNE = [
        "title", "titleTooltip", "showTitle", "cellTooltip", "isCustom",
        "dataIndex", "hide", "sortable", "filterable", "width", "autoWidth",
        "render", "align", "tempHide", "fixed", "className", "dataTestId",
        "editable", "background", "margin", "text", "border", "borderWidth",
        "radius", "textSize", "textWeight", "fontFamily", "fontStyle",
        "textOverflow", "linkColor", "linkHoverColor", "linkActiveColor",
        "summaryColumns",
      ];
      for (const cle of Object.keys(c)) {
        if (!CLES_COLONNE.includes(cle)) {
          throw new DslGuardError(`propriété de colonne inconnue \`${cle}\``, `${p}.${cle}`);
        }
        /*
          ⚠️ On valide SELON LE TYPE de chaque contrôle, et non plus en supposant
          que tout est une chaîne — c'était faux pour `hide`, `sortable`…

            - `render`            : déjà traité plus haut ;
            - `summaryColumns`    : objet (liste de sous-colonnes) ;
            - booléens          : typeof boolean ;
            - `cellTooltip`       : objet `{tooltip}` ou absent ;
            - le reste            : chaîne SANS expression.
        */
        const BOOLEENS = [
          "isCustom", "filterable", "showTitle", "hide", "sortable",
          "tempHide", "editable",
        ];
        if (cle === "render" || cle === "summaryColumns") {
          continue;
        }
        if (BOOLEENS.includes(cle)) {
          if (typeof c[cle] !== "boolean") {
            throw new DslGuardError(
              `booléen attendu pour \`${cle}\`, reçu ${typeof c[cle]}`,
              `${p}.${cle}`
            );
          }
          continue;
        }
        /*
          ⚠️ `cellTooltip` est un comp `withContext` (`:95-104`) exposant
          `currentCell` / `currentRow`. On n'accepte QUE sa clé `tooltip`,
          comme chaîne sans expression : aucune autre surface n'est ouverte.
        */
        if (cle === "cellTooltip") {
          const ct = c[cle];
          if (!isPlainObject(ct)) {
            throw new DslGuardError(
              `cellTooltip attendu (objet), reçu ${typeof ct}`,
              `${p}.cellTooltip`
            );
          }
          const ctKeys = Object.keys(ct as Record<string, unknown>);
          for (const k of ctKeys) {
            if (k !== "tooltip") {
              throw new DslGuardError(
                `clé cellTooltip non autorisée \`${k}\``,
                `${p}.cellTooltip.${k}`
              );
            }
          }
          const tip = (ct as Record<string, unknown>).tooltip;
          if (tip !== undefined) {
            if (typeof tip !== "string") {
              throw new DslGuardError(
                `tooltip attendu (chaîne), reçu ${typeof tip}`,
                `${p}.cellTooltip.tooltip`
              );
            }
            if (tip.includes("{{")) {
              throw new DslGuardError(
                `expression interdite dans un tooltip de colonne`,
                `${p}.cellTooltip.tooltip`
              );
            }
          }
          continue;
        }
        const v = c[cle];
        if (typeof v !== "string") {
          throw new DslGuardError(`chaîne attendue, reçu ${typeof v}`, `${p}.${cle}`);
        }
        if (v.includes("{{")) {
          throw new DslGuardError(
            `expression interdite dans une colonne (valeur : ${JSON.stringify(v.slice(0, 40))})`,
            `${p}.${cle}`
          );
        }
      }
    });
    return;
  }

  switch (spec) {
    case "string":
      if (typeof value !== "string") {
        throw new DslGuardError(`chaîne attendue, reçu ${typeof value}`, path);
      }
      return;
    case "safeString":
      checkSafeString(value, path, options);
      return;
    case "number":
      if (typeof value !== "number" || !Number.isFinite(value)) {
        throw new DslGuardError(`nombre fini attendu, reçu ${JSON.stringify(value)}`, path);
      }
      return;
    case "boolean":
      if (typeof value !== "boolean") {
        throw new DslGuardError(`booléen attendu, reçu ${typeof value}`, path);
      }
      return;
    case "plainObject":
      if (!isPlainObject(value)) {
        throw new DslGuardError(`objet attendu, reçu ${typeof value}`, path);
      }
      checkNoExpressionDeep(value, path, options);
      return;
    default:
      // Objet imbriqué : schéma à valider récursivement.
      checkSchema(spec as CompSchema, value, path, options);
  }
}

/**
 * ⚠️ P6.A.3-B2 — refuse un `onEvent` rencontré HORS de son emplacement natif.
 *
 * `assertOnEventDeep` (B1) ne visite que les `onEvent` atteints via une clé
 * `items` — le contrat natif (`sameTypeMap(GridItemComp)`). Une clé posée
 * ailleurs n'était donc **pas** contrôlée : mesuré, elle était acceptée.
 *
 * Ce contrôle constate la PRÉSENCE de la clé, sans valider le handler : le
 * moteur ne lit pas un `onEvent` à cet endroit, le refuser suffit.
 *
 * ⚠️ Réutilise les garanties de B1.1 (profondeur bornée, cycle) : sans elles,
 * il rouvrirait le défaut qui venait d'être corrigé.
 */
function checkNoOrphanOnEvent(value: unknown, path: string, profondeur = 0): void {
  if (value === null || typeof value !== "object") return;

  if (profondeur > PROFONDEUR_MAX_PARCOURS) {
    throw new DslGuardError(
      `imbrication trop profonde (max ${PROFONDEUR_MAX_PARCOURS})`,
      path
    );
  }

  if (Array.isArray(value)) {
    value.forEach((v, i) => checkNoOrphanOnEvent(v, `${path}[${i}]`, profondeur + 1));
    return;
  }

  if (!isPlainObject(value)) return;

  const obj = value as Record<string, unknown>;
  if (obj.onEvent !== undefined) {
    throw new DslGuardError(
      "« onEvent » hors emplacement natif : un gestionnaire d'événements " +
        "ne peut exister que sur un composant déclaré dans un conteneur",
      path
    );
  }

  for (const [k, v] of Object.entries(obj)) {
    checkNoOrphanOnEvent(v, `${path}.${k}`, profondeur + 1);
  }
}

/**
 * ⚠️ P6.A.3-B2 — `checkSchema` : validation d'un `comp` par son SCHÉMA.
 *
 * ## Le renversement de stratégie de B2
 *
 * Le schéma était une **liste blanche** : toute propriété absente était refusée.
 * Mesuré : **34 refus sur 134** contrôles natifs — un quart du Studio
 * inutilisable pour des attributs souvent purement visuels.
 *
 * La règle est **inversée** : une propriété non déclarée est **acceptée par
 * défaut**, sous deux conditions indépendantes du schéma :
 *
 *   1. son contenu ne porte **aucune expression** (`checkNoExpressionDeep`) ;
 *   2. il ne contient **aucun `onEvent` orphelin** (`checkNoOrphanOnEvent`).
 *
 * ## ⚠️ Ce que la sécurité NE repose PAS sur
 *
 * - **Pas** sur l'absence de `codeType: "Function"` : un `codeControl` sans ce
 *   marqueur ÉVALUE quand même — `disabled` est un `BoolCodeControl`
 *   (`textInputConstants.tsx:142`), `regex` un `RegexControl`, `customRule` un
 *   `CustomRuleControl`. Le discriminant retenu est donc le **contenu
 *   réellement sérialisé** (présence de `{{…}}`), pas le type du contrôle.
 * - **Pas** sur le schéma : `onEvent` est validé à part, à toute profondeur.
 *
 * ## ⚠️ Ce qui reste FERMÉ (rien n'a été retiré)
 *
 * `emptySlot` (conteneurs, B3), `selectOptions`, les specs structurelles
 * (`enumArray`, `sortArray`, `columnArray`, `rawScalar`, `columnArray`…) et
 * `withoutOnEvent` s'appliquent **inchangés** aux propriétés déclarées.
 */
/**
 * ⚠️ P6.A.3-B3 — valide UN item (`{compType, name, comp}`), à n'importe quelle
 * profondeur.
 *
 * Extraite de la boucle racine pour être réutilisée par les **conteneurs** :
 * un enfant imbriqué doit être validé avec **exactement les mêmes règles** qu'un
 * composant racine — type autorisé, pas de composant distant, schéma respecté,
 * `onEvent` contrôlé.
 *
 * ⚠️ C'est ce qui remplace la fermeture `emptySlot` : on n'interdit plus
 * l'imbrication, on **valide** ce qui est imbriqué. Rien n'est perdu : un
 * `runScript` dans un slot reste refusé, comme avant.
 */
/**
 * ⚠️ P7.8 — bloque l'injection de code dans les contrôles JSON natifs.
 *
 * Les valeurs acceptées doivent être du JSON strict (`{{…}}` est déjà refusé
 * par `checkNoExpressionDeep`). Une chaîne `alert(1)` n'est pas du JSON : elle
 * est refusée ici, avant toute évaluation par le composant.
 */
function checkJsonControlFields(compType: string, comp: unknown, path: string): void {
  if (!comp || typeof comp !== "object") return;
  const record = comp as Record<string, unknown>;
  const fields: Record<string, string[]> = {
    jsonExplorer: ["value"],
    colorPicker: ["presets"],
    tree: ["treeData", "defaultValue", "value"],
    treeSelect: ["treeData", "defaultValue", "value"],
    transfer: ["items"],
    carousel: ["data"],
  };
  const toCheck = fields[compType] ?? [];
  for (const field of toCheck) {
    const raw = record[field];
    if (raw === undefined) continue;
    try {
      JSON.parse(typeof raw === "string" ? raw : JSON.stringify(raw));
    } catch {
      throw new DslGuardError(
        `valeur non JSON dans « ${field} » (contrôle JSON)`,
        `${path}.${field}`
      );
    }
  }
}

function checkItem(
  item: unknown,
  path: string,
  knownQueries: ReadonlySet<string>,
  knownTempStates: ReadonlySet<string>,
  options?: DslGuardOptions
): void {
  /*
    ⚠️ P5.8.C.3.EXP — `onEvent` est retiré AVANT `checkSchema(ITEM_SCHEMA…)`.

    `ITEM_SCHEMA.comp` vaut `"plainObject"`, ce qui déclenche
    `checkNoExpressionDeep` RÉCURSIVEMENT sur tout `comp` — y compris sur les
    handlers d'événements imbriqués. Or `onEvent` a son propre validateur
    (`onEventGuard.ts`), seul habilité à appliquer le drapeau expérimental à
    `message.text`.

    Sans ce retrait, la récursion refusait `{{…}}` AVANT que le validateur dédié
    ne s'exécute : le mode expérimental paraissait inopérant.

    ⚠️ On ne retire QUE `onEvent`. Le reste de `comp` reste soumis à
    `checkNoExpressionDeep`, donc refusé en standard.
  */
  checkSchema(
    ITEM_SCHEMA as unknown as CompSchema,
    item === undefined
      ? item
      : {
          ...(item as Record<string, unknown>),
          comp: withoutOnEvent((item as Record<string, unknown>)?.comp),
        },
    path,
    options,
    knownQueries,
    knownTempStates
  );

  const typed = item as Record<string, unknown>;
  const compType = typed.compType;

  /*
    Type autorisé ?

    ⚠️ P6.A.4-B5 — deux ensembles :
      - la base (composants, présentation, conteneurs), toujours autorisée ;
      - les types NATIFS (`image`, `link`, `rating`), autorisés **seulement**
        quand `options.allowExpressionsIn` est vrai (mode natif).

    ⚠️ Le mode natif est LE drapeau unique : il active à la fois les
    expressions, `goToURL` (voir `onEventGuard`) et ces trois types. Deux
    drapeaux séparés pourraient diverger.
  */
  const nativeMode = options?.allowExpressionsIn === true;
  const typeAutorise =
    ALLOWED_SET.has(compType as string) ||
    (nativeMode && isNativeOnlyComponentType(compType as string));

  if (typeof compType !== "string" || !typeAutorise) {
    const natifs = nativeMode ? [...ALLOWED_NATIVE_COMPONENT_TYPES] : [];
    throw new DslGuardError(
      `type de composant non autorisé : ${JSON.stringify(compType)} (autorisés : ${[
        ...ALLOWED_COMPONENT_TYPES,
        ...ALLOWED_PRESENTATION_COMPONENT_TYPES,
        ...ALLOWED_FORM_COMPONENT_TYPES,
        ...ALLOWED_CONTAINER_TYPES,
        ...natifs,
      ].join(", ")})`,
      `${path}.compType`
    );
  }

  // Composant distant ? `parseCompType` gère un préfixe `remote#` (remote.ts:14-23).
  if (compType.includes("#")) {
    throw new DslGuardError(
      `composant distant interdit (« ${compType} »)`,
      `${path}.compType`
    );
  }

  /*
    Le composant doit correspondre à son schéma — SAUF les conteneurs et les
    composants de présentation, qui n'en ont pas.

    ⚠️ Conteneurs : leur forme interne varie trop (header/body/footer,
    containers indexés, expansion.slot…). Ils sont validés structurellement,
    leurs enfants passant par `checkItem`.

    ⚠️ P6.A.3-B4 — composants de présentation (`text`, `toggleButton`,
    `navigation`) : pas de `COMP_SCHEMAS` non plus. Leur `comp` est validé par
    la politique B2 (propriétés acceptées, expressions refusées en strict) et
    par `assertOnEventForComp`. Aucun d'eux n'accueille d'enfants : il n'y a
    donc rien à descendre.
  */
  if (
    !isContainerType(compType) &&
    !isPresentationComponentType(compType) &&
    !isFormComponentType(compType) &&
    !isNativeOnlyComponentType(compType)
  ) {
    checkSchema(
      COMP_SCHEMAS[compType as AllowedComponentType],
      withoutOnEvent(typed.comp),
      `${path}.comp`,
      options,
      knownQueries,
      knownTempStates
    );
  }

  // --- onEvent : validation dédiée, liste blanche FERMÉE ---
  assertOnEventForComp(typed.comp, compType, `${path}.comp`, knownQueries, knownTempStates, options);

  /*
    ⚠️ P7.8 — CHAMPS À CONTRÔLE JSON : exiger un JSON STRICTEMENT valide.

    `colorPicker.presets` et `jsonExplorer.value` sont des
    `ArrayOrJSONObjectControl` : Lowcoder les évalue (RelaxedJSONParser utilise
    `eval`). En refusant toute valeur qui n'est pas du JSON valide, on empêche
    d'y injecter du JavaScript tout en gardant le composant NATIF.
  */
  checkJsonControlFields(compType, typed.comp, `${path}.comp`);

  /*
    ⚠️ P6.A.3-B3 — DESCENTE dans les enfants du conteneur.

    On cherche les `items` n'importe où dans `comp`, comme le fait B1 : la forme
    varie (`container.body["0"].view.items`, `containers["0"].items`,
    `expansion.slot.container.items`…). Nommer les clés figerait la liste des
    emplacements connus.

    ⚠️ C'est l'ouverture : là où `emptySlot` REFUSAIT `items`, on VALIDE
    maintenant chaque enfant avec `checkItem` — mêmes règles qu'à la racine.
  */
  if (isContainerType(compType)) {
    checkChildren(typed.comp, `${path}.comp`, knownQueries, knownTempStates, options);
  }
}

/**
 * ⚠️ P6.A.3-B3 — valide récursivement les composants imbriqués d'un conteneur.
 *
 * Réutilise les garanties de B1.1 : profondeur bornée et détection de cycle
 * (le DSL vient du stockage, un cycle y est possible côté objet JavaScript).
 */
function checkChildren(
  comp: unknown,
  path: string,
  knownQueries: ReadonlySet<string>,
  knownTempStates: ReadonlySet<string>,
  options?: DslGuardOptions,
  profondeur = 0,
  ancetresParam?: WeakSet<object>
): void {
  if (!isPlainObject(comp)) return;

  if (profondeur > PROFONDEUR_MAX_PARCOURS) {
    throw new DslGuardError(
      `imbrication trop profonde (max ${PROFONDEUR_MAX_PARCOURS})`,
      path
    );
  }

  const ancetres = ancetresParam ?? new WeakSet<object>();
  /*
    ⚠️ `isPlainObject` (lodash) n'est pas un garde de type dans cette version :
    `comp` reste `unknown`. On matérialise donc l'objet une fois, pour le
    WeakSet comme pour la descente.
  */
  const objetComp = comp as Record<string, unknown>;
  if (ancetres.has(objetComp)) {
    throw new DslGuardError("structure cyclique : un conteneur se contient lui-même", path);
  }
  ancetres.add(objetComp);

  try {
    /*
      ⚠️ Cas 0 — `items` DIRECTEMENT sous `comp`.

      Certains conteneurs portent leurs enfants à la racine de leur `comp`
      (`comp.items`), sans niveau intermédiaire — contrairement à
      `comp.container.body["0"].view.items`.

      ⚠️ **Défaut mesuré avant ce correctif** : la boucle ci-dessous ne regarde
      que les VALEURS de `comp`. Un `comp.items` direct n'était donc jamais
      visité, et un `runScript` placé dedans était ACCEPTÉ.

      On traite donc ce cas AVANT la boucle.
    */
    const racine = objetComp;
    if (isPlainObject(racine.items)) {
      for (const [k, enfant] of Object.entries(racine.items as Record<string, unknown>)) {
        if (enfant === undefined) continue;
        checkItem(enfant, `${path}.items.${k}`, knownQueries, knownTempStates, options);
      }
    }

    for (const [key, valeur] of Object.entries(objetComp)) {
      // ⚠️ `items` a déjà été traité par le cas 0 ci-dessus : ne pas le refaire.
      if (key === "items") continue;
      if (!isPlainObject(valeur)) continue;
      const sous = valeur as Record<string, unknown>;

      // Cas 1 — une carte d'items : on valide chaque enfant.
      if (isPlainObject(sous.items)) {
        for (const [k, enfant] of Object.entries(sous.items as Record<string, unknown>)) {
          if (enfant === undefined) continue;
          checkItem(enfant, `${path}.${key}.items.${k}`, knownQueries, knownTempStates, options);
        }
      }

      // Cas 2 — un niveau intermédiaire : on descend.
      checkChildren(sous, `${path}.${key}`, knownQueries, knownTempStates, options, profondeur + 1, ancetres);
    }
  } finally {
    ancetres.delete(objetComp);
  }
}

/**
 * ⚠️ P6.A.3-B2 — `checkSchema` : validation d'un `comp` par son SCHÉMA.
 *
 * Depuis B2, une propriété NON DÉCLARÉE est **acceptée** (voir ci-dessous).
 * Depuis B3, les conteneurs n'y passent plus : leur forme varie trop, ils sont
 * validés structurellement par `checkItem`/`checkChildren`.
 */
function checkSchema(
  schema: CompSchema,
  value: unknown,
  path: string,
  options?: DslGuardOptions,
  /** ⚠️ B3 — cibles déclarées, propagées jusqu'aux slots imbriqués. */
  knownQueries?: ReadonlySet<string>,
  knownTempStates?: ReadonlySet<string>
): void {
  if (!isPlainObject(value)) {
    throw new DslGuardError(`objet attendu, reçu ${typeof value}`, path);
  }
  const obj = value as Record<string, unknown>;

  /*
    ⚠️ P6.A.3-B2 — INVERSION DE LA POLITIQUE.

    Le schéma était une LISTE BLANCHE : toute propriété absente était refusée.
    Mesuré : un quart des contrôles natifs étaient inutilisables, souvent pour
    des attributs purement visuels (`tooltip`, `showCount`, `size`…).

    Une propriété NON DÉCLARÉE est donc **acceptée par défaut** — parce qu'on
    ne sait pas ce qu'elle est, pas parce qu'on la croit inoffensive. La
    sécurité ne repose plus sur le schéma, mais sur deux contrôles qui lui sont
    indépendants, et qui restent seuls maîtres du refus :

      1. `checkNoExpressionDeep` — aucune valeur acceptée « au bénéfice du
         doute » ne peut porter `{{…}}` hors des chemins autorisés ;
      2. `assertOnEventDeep` (B1) — `onEvent` est validé à toute profondeur,
         quel que soit le sort réservé aux propriétés.

    ⚠️ **Ne pas se fier à `codeType: "Function"`** : un `codeControl` sans ce
    marqueur ÉVALUE quand même (`disabled` est un `BoolCodeControl`,
    `textInputConstants.tsx:142`). Le discriminant retenu est donc le CONTENU
    sérialisé — la présence d'une expression — et non le type du contrôle, que
    le DSL brut ne porte pas.

    ⚠️ Les propriétés DÉCLARÉES gardent leur spec : `emptySlot` est OUVERT
    depuis B3 (slot de conteneur), mais ses enfants sont validés un par un par
    `checkChildren` ; `selectOptions` reste borné ; les specs structurelles
    s'appliquent. Rien n'a été retiré : on a cessé d'exiger une déclaration
    préalable.
  */
  for (const key of Object.keys(obj)) {
    // ⚠️ Une clé `undefined` ne transporte aucune valeur : traitée comme absente.
    if (obj[key] === undefined) continue;

    if (Object.prototype.hasOwnProperty.call(schema, key)) continue;

    /*
      ⚠️ Propriété NON DÉCLARÉE : acceptée, mais son contenu passe au crible
      des expressions — le contrôle qui empêche une propriété inconnue de
      porter du code.

      ⚠️ `onEvent` est traité à part (ci-dessous) : ses champs `condition` et
      `delay` sont des expressions natives légitimes, que
      `checkNoExpressionDeep` refuserait à tort.
    */
    if (key === "onEvent") {
      /*
        ⚠️ On refuse la PRÉSENCE de la clé, pas le contenu de sa valeur.

        `checkSchema` ne reçoit ici que des objets qui ne sont PAS un composant
        validé par `assertOnEventForComp` (lequel n'est appelé que sur
        `item.comp`) : typiquement l'ITEM lui-même ou une entrée de `layout`.
        Un `onEvent` y est donc hors emplacement natif — le moteur ne le lit
        pas là.

        🔴 Défaut mesuré avant ce correctif : la clé était simplement SAUTÉE
        (`continue`), sans être examinée. `ui.items.k.onEvent` et
        `ui.layout.k.onEvent` portant `runScript` étaient donc ACCEPTÉS.

        ⚠️ Appeler `checkNoOrphanOnEvent` sur la VALEUR ne suffit pas : cette
        fonction cherche un `onEvent` DANS son argument, jamais la clé qui le
        porte. C'était un faux remède — mesuré, aucun refus n'était produit.
      */
      throw new DslGuardError(
        "« onEvent » hors emplacement natif : un gestionnaire d'événements " +
          "ne peut exister que sur le `comp` d'un composant déclaré",
        `${path}.${key}`
      );
    }

    checkNoExpressionDeep(obj[key], `${path}.${key}`, options);
    checkNoOrphanOnEvent(obj[key], `${path}.${key}`);
  }

  for (const [key, spec] of Object.entries(schema)) {
    if (!Object.prototype.hasOwnProperty.call(obj, key)) continue; // propriété optionnelle
    // Idem : une propriété connue valant `undefined` est traitée comme absente.
    if (obj[key] === undefined) continue;
    checkValue(spec, obj[key], `${path}.${key}`, options, knownQueries, knownTempStates);
  }
}

// ---------------------------------------------------------------------------
// Contrôles structurels
// ---------------------------------------------------------------------------

/**
 * Clés acceptées à la racine du DSL.
 *
 * Relevées sur la sortie réelle de `toJsonValue()` dans le Studio. `refTree` est
 * présent dans la sortie de Lowcoder (arbre des références inter-composants) ; il est
 * accepté mais **non interprété** par le Studio, qui ne s'en sert pas.
 */
const ROOT_KEYS = [
  "ui",
  "refTree",
  "hooks",
  "settings",
  "preload",
  /**
   * ⚠️ P5.6.8 / D3.2 — `tempStates` expose des valeurs NOMMÉES au moteur
   * d'expressions natif : `RootComp.nameAndExposingInfo()` les inclut
   * (`rootComp.tsx:266`), donc `{{ User.value.name }}` peut les référencer.
   *
   * C'est le SEUL mécanisme natif d'exposition disponible ; il n'existe pas de
   * voie parallèle sans reconstruire un interpréteur, ce que le lot interdit.
   */
  "tempStates",
  /**
   * ⚠️ P5.7.2 C2 — `queries` n'est accepté QU'EN MODE EXPÉRIMENTAL.
   * Voir `checkQueries`.
   */
  "queries",
] as const;

/**
 * Propriétés de `preload` acceptées — mais **uniquement vides**.
 *
 * `preload` est une sortie structurelle de Lowcoder (toujours présente). On ne peut
 * donc pas refuser la clé. En revanche, `script` et `css` sont **exécutés** au
 * chargement : toute valeur non vide est refusée. Le Studio ne les utilise pas.
 */
const PRELOAD_KEYS: readonly string[] = ["script", "css", "globalCSS"];

/**
 * Types de hooks autorisés.
 *
 * `hooks` est une **sortie structurelle** de Lowcoder : `toJsonValue()` la produit
 * toujours, avec les bibliothèques natives (`dayjs`, `_`, `utils`). On ne peut donc
 * pas la refuser globalement, sous peine de rendre le Studio inutilisable.
 *
 * On la valide donc strictement : types connus uniquement, aucune expression.
 * Les hooks à risque (`urlParams`, `localStorage`, `currentUser`, `screenInfo`) sont
 * **acceptés** ici car le Studio les reçoit tels quels de Lowcoder, mais leurs
 * propriétés sont restreintes et vérifiées.
 */
const ALLOWED_HOOK_TYPES: readonly string[] = [
  "urlParams",
  "dayJsLib",
  "lodashJsLib",
  "utils",
  "message",
  "toast",
  "localStorage",
  "currentUser",
  "screenInfo",
  "theme",
];

/** Propriétés acceptées dans le `comp` d'un hook (relevées : seul `toast` en a). */
const HOOK_COMP_SCHEMA: CompSchema = {
  title: "safeString",
  description: "safeString",
  type: "string",
  duration: "string",
  placement: "string",
  dismissible: "boolean",
  showProgress: "boolean",
  pauseOnHover: "boolean",
  width: "string",
  progressHeight: "string",
};

/**
 * Clés de `settings` acceptées.
 *
 * Toutes proviennent de la sortie réelle du Studio. Aucune ne déclenche d'évaluation :
 * ce sont des paramètres d'affichage ou des métadonnées.
 */
const SETTINGS_KEYS: readonly string[] = [
  "title",
  "description",
  "category",
  "showHeaderInPublic",
  "themeId",
  "preventAppStylesOverwriting",
  "disableCollision",
  "lowcoderCompVersion",
  "maxWidth",
  "gridRowCount",
  "gridPaddingX",
  "gridPaddingY",
  // Le Studio ne déclare pas ces clés, mais un DSL Lowcoder peut les porter.
  "gridColumns",
  "appVersion",
  "libVersion",
];

/**
 * Clés de `ui` refusées explicitement, avec un message dédié.
 * Elles existent dans les DSL Lowcoder complets mais sont hors périmètre GristBlocks.
 */
const FORBIDDEN_UI_KEYS: Record<string, string> = {
  queryComp: "les requêtes exécutent des appels réseau",
};

/**
 * Valide le DSL GristBlocks.
 *
 * Lève une `DslGuardError` au premier problème rencontré. Ne modifie jamais l'entrée :
 * un DSL refusé est refusé, pas corrigé — un nettoyage silencieux produirait un DSL
 * différent de celui fourni, à l'insu de l'appelant.
 */
/** Un `tempState` : un nom, et une valeur sérialisée en JSON. */
const TEMP_STATE_SCHEMA: CompSchema = {
  name: "string",
  value: "string",
};

/** Caractères interdits dans un nom : il doit rester une clé d'expression utilisable. */
const TEMP_STATE_NAME_PATTERN = /^[A-Za-z_$][A-Za-z0-9_$]*$/;

/**
 * ⚠️ P6.A.3-B1 — profondeur maximale du parcours des conteneurs imbriqués.
 *
 * Le DSL est une donnée **EXTERNE** (elle vient du stockage Grist). Un cycle
 * est impossible en JSON, mais `assertDslAllowed` reçoit aussi des objets
 * JavaScript (`dslStore.ts:408`), où un cycle provoquerait un débordement de
 * pile — et un garde qui plante n'est pas un garde.
 *
 * La borne est **large** : 32 niveaux dépassent toute interface réelle, et un
 * DSL plus profond reste **accepté** (on cesse simplement de descendre : le
 * parcours est un contrôle SUPPLÉMENTAIRE, jamais un refus).
 */
const PROFONDEUR_MAX_PARCOURS = 32;

/**
 * Valide `tempStates` — P5.6.8 / D3.2.
 *
 * ## Pourquoi cette clé est contrôlée
 *
 * `tempStates` expose des valeurs NOMMÉES au moteur d'expressions natif. Un nom
 * devient donc une **clé accessible** dans `{{…}}`. On le contraint à un
 * identifiant JavaScript valide, faute de quoi une valeur pourrait introduire
 * une syntaxe inattendue dans une expression.
 *
 * ## Ce qui est vérifié
 *
 *   1. `tempStates` est un TABLEAU ;
 *   2. chaque entrée est un objet à clés `name` et `value` SEULEMENT ;
 *   3. `name` est une chaîne non vide, identifiant valide, et UNIQUE ;
 *   4. `value` est une chaîne (forme sérialisée native, cf. `jsonValueStateControl`) ;
 *   5. le JSON DÉCODÉ ne contient aucune chaîne portant une expression interdite.
 *
 * ⚠️ Le point 5 est le contrôle décisif : une valeur JSON contenant `{{…}}`
 * deviendrait, une fois exposée, une chaîne interprétable par le moteur.
 */
function checkTempStates(value: unknown, options?: DslGuardOptions): void {
  if (value === undefined) return;
  if (!Array.isArray(value)) {
    throw new DslGuardError("tableau « tempStates » attendu", "$.tempStates");
  }

  const seen = new Set<string>();

  value.forEach((entry, idx) => {
    const path = `$.tempStates[${idx}]`;
    if (!isPlainObject(entry)) {
      throw new DslGuardError("objet attendu", path);
    }

    // Clés strictement limitées.
    for (const key of Object.keys(entry)) {
      if (key !== "name" && key !== "value") {
        throw new DslGuardError(`clé « ${key} » inconnue`, path);
      }
    }

    const { name, value: raw } = entry as Record<string, unknown>;

    // --- name ---
    if (typeof name !== "string" || name.length === 0) {
      throw new DslGuardError("« name » : chaîne non vide attendue", `${path}.name`);
    }
    if (!TEMP_STATE_NAME_PATTERN.test(name)) {
      throw new DslGuardError(
        `« name » : identifiant invalide (${JSON.stringify(name)})`,
        `${path}.name`
      );
    }
    if (seen.has(name)) {
      throw new DslGuardError(`« name » dupliqué (${JSON.stringify(name)})`, `${path}.name`);
    }
    seen.add(name);

    // --- value ---
    if (typeof raw !== "string") {
      throw new DslGuardError(
        `« value » : chaîne JSON attendue, reçu ${typeof raw}`,
        `${path}.value`
      );
    }

    // --- JSON décodé ---
    let decoded: unknown;
    try {
      decoded = JSON.parse(raw);
    } catch {
      throw new DslGuardError("« value » : JSON invalide", `${path}.value`);
    }

    // Aucune chaîne du contenu décodé ne doit porter d'expression.
    checkNoExpressionDeep(decoded, `${path}.value`, options);
  });
}

/**
 * Valide `queries` — P5.7.2 C2.
 *
 * ## ⚠️ Accepté UNIQUEMENT en mode expérimental
 *
 * Sans `options.allowExpressionsIn`, la présence de `queries` est REFUSÉE.
 * Hors Studio expérimental, un document ne peut donc pas déclarer de Query.
 *
 * ## Ce qui est contrôlé
 *
 *   1. `queries` est un TABLEAU ;
 *   2. chaque entrée a un `compType` présent dans la liste blanche PARTAGÉE
 *      (`querySchema.ts`) — donc aujourd'hui le seul type `grist` ;
 *   3. les clés sont limitées à `ALLOWED_QUERY_FIELDS` ;
 *   4. la configuration (`comp`) est limitée à `ALLOWED_QUERY_COMP_CONFIG` —
 *      **vide** pour `grist` : aucun JavaScript, aucun SQL ;
 *   5. les déclencheurs additionnels sont refusés.
 *
 * ⚠️ Ce contrôle ne rend PAS le mode expérimental sûr : `{{…}}` reste évalué
 * dans `comp.text` (D3.2). Il borne la seule surface des Queries.
 */
function checkQueries(value: unknown, options?: DslGuardOptions): void {
  if (value === undefined) return;

  /*
    ⚠️ P5.7.3.D2.A — `queries` dépend désormais de `allowQueriesIn`, et NON de
    `allowExpressionsIn`.

    Les deux capacités étaient confondues : un widget Grist, où les expressions
    sont légitimement refusées, ne pouvait déclarer aucune Query — même sans la
    moindre `{{…}}`.

    Ce découplage n'ouvre AUCUN JavaScript : `allowExpressionsIn` reste seul
    maître des expressions, et tout ce qui suit continue de refuser les types
    exécutables, les configurations non autorisées et les champs inconnus.
  */
  if (!options?.allowQueriesIn) {
    /*
      ⚠️ Un conteneur VIDE n'accorde rien.

      Le comp racine natif produit `queries: []` sur tout DSL, même sans la
      moindre Query. Refuser ce conteneur rendait inutilisable un DSL que le
      moteur vient lui-même de produire — mesuré : le Studio en mode autonome
      (`?demo=1`) refusait son propre DSL de départ.

      La capacité ne borne donc que ce qui EXÉCUTE : dès qu'une Query est
      présente, `allowQueriesIn` redevient exigé.
    */
    if (Array.isArray(value) && value.length === 0) return;
    throw new DslGuardError(
      "« queries » n'est pas autorisé dans ce contexte",
      "$.queries"
    );
  }

  if (!Array.isArray(value)) {
    throw new DslGuardError("tableau « queries » attendu", "$.queries");
  }

  const seen = new Set<string>();

  value.forEach((entry, idx) => {
    const path = `$.queries[${idx}]`;
    if (!isPlainObject(entry)) {
      throw new DslGuardError("objet attendu", path);
    }
    const q = entry as Record<string, unknown>;

    // --- clés autorisées ---
    for (const key of Object.keys(q)) {
      if (!ALLOWED_QUERY_FIELDS.includes(key)) {
        throw new DslGuardError(`clé « ${key} » inconnue`, path);
      }
    }

    // --- type autorisé (définition PARTAGÉE avec le Preview) ---
    const compType = q.compType;
    if (typeof compType !== "string" || !isAllowedQueryCompType(compType)) {
      throw new DslGuardError(
        `type de Query non autorisé (${JSON.stringify(compType)})`,
        `${path}.compType`
      );
    }

    // --- nom unique ---
    const name = q.name;
    if (typeof name !== "string" || name.length === 0) {
      throw new DslGuardError("« name » : chaîne non vide attendue", `${path}.name`);
    }
    if (seen.has(name)) {
      throw new DslGuardError(`« name » dupliqué (${JSON.stringify(name)})`, `${path}.name`);
    }
    seen.add(name);

    // --- configuration : bornée par type ---
    const allowedConfig = ALLOWED_QUERY_COMP_CONFIG[compType] ?? [];
    if (q.comp !== undefined) {
      if (!isPlainObject(q.comp)) {
        throw new DslGuardError("« comp » : objet attendu", `${path}.comp`);
      }
      for (const key of Object.keys(q.comp as Record<string, unknown>)) {
        if (!allowedConfig.includes(key)) {
          throw new DslGuardError(
            `configuration « ${key} » non autorisée pour le type « ${compType} »`,
            `${path}.comp.${key}`
          );
        }
      }

      /*
        ⚠️ P5.8.D.2.C.2.A — validation de la VALEUR des clés ouvertes.

        Autoriser une clé ne suffit pas : il faut aussi borner ce qu'elle peut
        contenir. `table` est le seul champ ouvert pour `grist`, et c'est un nom
        de table — donc une chaîne, sans interpolation.

        ⚠️ On ne vérifie PAS l'existence de la table : le garde valide une
        FORME, Grist valide une EXISTENCE (voir `isPlausibleTableName`).
        L'absence de table produit une erreur gérée à l'exécution.
      */
      if (compType === "grist" && "table" in (q.comp as Record<string, unknown>)) {
        const table = (q.comp as Record<string, unknown>).table;
        /*
          ⚠️ `""` est ACCEPTÉ : c'est la valeur par défaut du `valueComp` et
          elle signifie « section courante ». La refuser casserait les Query
          fraîchement créées, dont le champ est vide — exactement le piège des
          états intermédiaires rencontré sur `setTempState`.

          Toute valeur NON VIDE doit être un nom plausible.
        */
        // 1. Type : chaîne obligatoire (undefined = champ absent = section).
        if (table !== undefined && typeof table !== "string") {
          throw new DslGuardError(
            `« table » : chaîne attendue, reçu ${typeof table}`,
            `${path}.comp.table`
          );
        }
        // 2. Valeur : `""` = section courante ; sinon un nom plausible.
        //    Une expression `{{…}}` n'est JAMAIS un nom de table, même sous
        //    `?gbExperimentalExpressions=1` : ce champ n'est pas dans
        //    `isExperimentalPath` et n'y sera pas ajouté.
        if (table !== "" && table !== undefined && !isPlausibleTableName(table)) {
          throw new DslGuardError(
            `« table » : nom de table attendu (chaîne non vide, sans expression)`,
            `${path}.comp.table`
          );
        }
      }
    }

    // --- déclencheurs additionnels refusés ---
    for (const field of PILOT_QUERY_FORBIDDEN_FIELDS) {
      const v = q[field];
      const vide =
        v === undefined ||
        v === "" ||
        v === false ||
        (Array.isArray(v) && v.length === 0);
      if (!vide) {
        throw new DslGuardError(
          `déclencheur « ${field} » non autorisé dans ce pilote`,
          `${path}.${field}`
        );
      }
    }
  });
}

/**
 * ⚠️ P6.A.3-B1 — contrôle d'`onEvent` pour UN composant.
 *
 * Extrait du corps d'`assertDslAllowed` pour être appelable **à toute
 * profondeur** par `assertOnEventDeep`. Le contrat est INCHANGÉ : c'est
 * exactement le même appel à `checkOnEvent`, avec les mêmes options.
 *
 * ⚠️ **Ne valide QUE `onEvent`.** Les propriétés, le type et la structure
 * restent du ressort de `checkSchema` — on ne mélange pas les responsabilités,
 * sans quoi un refus de propriété ferait croire à tort que les actions ont été
 * examinées.
 *
 * @param comp      la valeur BRUTE de `comp` (jamais une instance Lowcoder)
 * @param compType  le type déclaré — détermine les ÉVÉNEMENTS autorisés
 * @param compPath  chemin de `comp` (le `.onEvent` est ajouté ici)
 */
function assertOnEventForComp(
  comp: unknown,
  compType: unknown,
  compPath: string,
  knownQueries: ReadonlySet<string>,
  knownTempStates: ReadonlySet<string>,
  options?: DslGuardOptions
): void {
  if (!isPlainObject(comp)) return;
  const onEvent = (comp as Record<string, unknown>).onEvent;
  if (onEvent === undefined) return;

  checkOnEvent(
    onEvent,
    typeof compType === "string" ? compType : "",
    `${compPath}.onEvent`,
    (message, at) => {
      throw new DslGuardError(message, at);
    },
    {
      knownQueries,
      knownTempStates,
      /*
        ⚠️ P5.8.C.3.EXP — le drapeau expérimental descend jusqu'aux actions.

        On propage la capacité TELLE QUELLE, sans l'élargir : `onEventGuard`
        ne l'applique qu'à `message.text` et à rien d'autre.
      */
      allowExpressions: options?.allowExpressionsIn === true,
    }
  );
}

/**
 * ⚠️ P6.A.3-B1 — PARCOURS RÉCURSIF des composants imbriqués.
 *
 * ## Le défaut corrigé
 *
 * `assertDslAllowed` n'itérait que sur `ui.items` — la **racine**. Un composant
 * placé dans un slot n'était atteint par **aucun** contrôle d'événements.
 *
 * **Mesuré avant ce correctif** : le même `runScript`, placé dans
 * `expansion.slot.container.items`, n'était refusé que par la **fermeture du
 * conteneur** (« clé de conteneur non autorisée »). C'est un refus
 * **STRUCTUREL** : il ne prouve pas que les actions aient été examinées, et il
 * disparaîtrait dès que les conteneurs s'ouvrent.
 *
 * ## ⚠️ Pourquoi un parcours du DSL BRUT, et non `traverseCompTree`
 *
 * `traverseCompTree` (`containerBase/utils.tsx:44`) et `getCompTree()` sont les
 * mécanismes **natifs** de parcours — mais ils opèrent sur des **INSTANCES**
 * Lowcoder : `getCompTree()` lit `this.children.items.children`
 * (`simpleContainerComp.tsx:37`), c'est-à-dire l'arbre **construit**.
 *
 * Or `assertDslAllowed` reçoit du **DSL BRUT** : `JSON.parse(...)`
 * (`interfaceSession.ts:136`, `interfacesWrite.ts:200`),
 * `toJsonValue()` (`dslStore.ts:453,509`), ou la valeur d'entrée du
 * constructeur (`dslStore.ts:408`). **Aucun `RootComp` n'existe à ce stade** —
 * et c'est délibéré : le garde doit s'exécuter **AVANT** toute construction,
 * sans quoi les expressions `{{…}}` seraient évaluées avant d'être contrôlées
 * (`dslGuard.ts:403-406`).
 *
 * **Construire un `RootComp` ici serait donc une faute** : cela inverserait
 * l'ordre de sécurité que le garde existe pour garantir.
 *
 * ## Le critère de descente
 *
 * On descend sur la forme **réelle** d'un conteneur natif :
 *
 *     { layout: {…}, items: { <clé>: { compType, name, comp } } }
 *
 * Relevée sur `SimpleContainerComp` (`containerBase/simpleContainerComp.tsx:16-17`)
 * et **vérifiée par mesure** sur la sérialisation de `Table.expansion.slot` :
 *
 *     {"container":{"layout":{}}}
 *
 * ⚠️ Un objet `items` est reconnu à ce qu'il contient : chaque valeur est un
 * objet portant `compType`. Un `items` de **données utilisateur** (qui ne
 * porte pas cette forme) n'est donc pas parcouru — mais il est de toute façon
 * refusé par le schéma, qui n'autorise que les formes déclarées.
 *
 * ## ⚠️ Ce que ce parcours NE fait PAS
 *
 * - Il n'**ouvre RIEN** : un conteneur fermé reste fermé, et c'est
 *   `checkValue`/`emptySlot` qui tranche. Ce parcours **ajoute** un contrôle,
 *   il n'en retire aucun.
 * - Il ne valide **ni** les propriétés, **ni** les types, **ni** les queries.
 * - Il ne fait **aucune** hypothèse sur la position : c'est précisément son but.
 */
function assertOnEventDeep(
  node: unknown,
  path: string,
  knownQueries: ReadonlySet<string>,
  knownTempStates: ReadonlySet<string>,
  options?: DslGuardOptions
): void {
  if (!isPlainObject(node)) return;

  for (const [key, valeur] of Object.entries(node as Record<string, unknown>)) {
    if (!isPlainObject(valeur)) continue;
    const item = valeur as Record<string, unknown>;

    /*
      Un `GridItemComp` sérialisé porte TOUJOURS `compType` (`gridItemComp.tsx`
      construit la clé par `withTypeAndChildren`). C'est ce qui distingue un
      composant d'une simple donnée.
    */
    if (typeof item.compType === "string") {
      assertOnEventForComp(
        item.comp,
        item.compType,
        `${path}.${key}.comp`,
        knownQueries,
        knownTempStates,
        options
      );
    }

    /*
      Descente : on cherche les conteneurs IMBRIQUÉS dans `comp`, sous toutes
      leurs formes natives (slot de Table, `container` d'un futur conteneur…).

      ⚠️ On descend dans TOUT objet de `comp`, sans nommer les clés : nommer
      `expansion.slot` figerait la liste des emplacements connus, et un nouvel
      emplacement du moteur passerait inaperçu — exactement le piège que ce lot
      corrige.
    */
    if (isPlainObject(item.comp)) {
      // ⚠️ `isPlainObject` n'est pas un garde de type : on caste explicitement,
      // comme le fait `checkSchema` (`value as Record<string, unknown>`).
      descendIntoContainers(
        item.comp as Record<string, unknown>,
        `${path}.${key}.comp`,
        knownQueries,
        knownTempStates,
        options
      );
    }
  }
}

/**
 * ⚠️ P6.A.3-B1 — descend dans un objet à la recherche de sous-conteneurs.
 *
 * Séparé d'`assertOnEventDeep` pour la lisibilité : ici on cherche une **clé
 * `items`**, dont la valeur est une carte de composants.
 *
 * ⚠️ **Profondeur bornée, et le dépassement est un REFUS — pas un abandon
 * silencieux.**
 *
 * Un DSL est une donnée EXTERNE (elle vient du stockage Grist). Un cycle —
 * impossible en JSON, mais pas impossible dans un objet JavaScript reçu par le
 * garde (`dslStore.ts:408`) — provoquerait un débordement de pile.
 *
 * ⚠️ **Pourquoi un refus et non un `return` silencieux** : s'arrêter sans rien
 * dire **validerait une branche qu'on n'a pas examinée**. Le garde prétendrait
 * avoir contrôlé les capacités d'un sous-arbre qu'il n'a jamais visité — un
 * faux négatif, exactement ce qu'un garde ne doit pas produire.
 *
 * Mesuré : la descente voit un `runScript` jusqu'à **33 niveaux** ; au-delà,
 * elle s'arrêtait sans le signaler. Aujourd'hui le schéma refuse ces branches
 * pour une autre raison, ce qui **masque** le défaut — mais un garde ne doit
 * pas dépendre d'un autre contrôle pour ne pas mentir sur ce qu'il a vu.
 *
 * Le refus est donc **explicite** et porte le **chemin** concerné.
 */
function descendIntoContainers(
  comp: Record<string, unknown>,
  path: string,
  knownQueries: ReadonlySet<string>,
  knownTempStates: ReadonlySet<string>,
  options?: DslGuardOptions,
  profondeur = 0,
  /**
   * ⚠️ ANCETRES de la branche en cours — détection de cycle.
   *
   * `WeakSet` est le bon outil : il ne retient pas les objets (pas de fuite
   * mémoire) et compare par IDENTITÉ, ce qui est exactement la définition d'un
   * cycle.
   *
   * ⚠️ Il contient les **ancetres**, jamais « tout ce qui a été vu » : chaque
   * objet y est ajouté avant la descente et **retiré après** (voir le
   * `finally`). Le même objet réutilisé dans deux branches SŒURS n'est donc
   * PAS un cycle — le refuser serait un faux positif.
   */
  ancetresParam?: WeakSet<object>
): void {
  if (profondeur > PROFONDEUR_MAX_PARCOURS) {
    throw new DslGuardError(
      `imbrication trop profonde (max ${PROFONDEUR_MAX_PARCOURS}) : ` +
        `les événements de cette branche ne peuvent pas être contrôlés`,
      path
    );
  }

  /*
    ⚠️ Détection de cycle SCOPÉE AU CHEMIN.

    On AJOUTE l'objet avant de descendre, et on le RETIRE après : l'ensemble
    ne contient donc que les ANCETRES de la branche en cours.

    ⚠️ Pourquoi retirer (`delete`) est indispensable : sans cela, deux branches
    SŒURS partageant le même objet — cas légitime et fréquent, le même `layout`
    vide réutilisé — seraient prises pour un cycle. **Faux positif mesuré**
    lors de la première écriture de ce code.

    ⚠️ POURQUOI PAS de `new WeakSet(vus)` : un `WeakSet` n'est **pas
    itérable**, on ne peut pas le cloner. On partage donc UNE instance, et
    c'est le retrait qui garantit la sémantique « ancêtres seuls ».

    La profondeur étant bornée par `PROFONDEUR_MAX_PARCOURS`, le nombre
    d'ancêtres simultanés l'est aussi.
  */
  const ancetres = ancetresParam ?? new WeakSet<object>();
  if (ancetres.has(comp)) {
    throw new DslGuardError(
      "structure cyclique : un conteneur se contient lui-même " +
        "(les événements de cette branche ne peuvent pas être contrôlés)",
      path
    );
  }
  ancetres.add(comp);

  try {
    for (const [key, valeur] of Object.entries(comp)) {
      if (!isPlainObject(valeur)) continue;
      const sousObjet = valeur as Record<string, unknown>;

      /*
        Cas 1 — un conteneur : `{ layout, items }`. On parcourt ses composants.
      */
      if (isPlainObject(sousObjet.items)) {
        const itemsPath = `${path}.${key}.items`;
        assertOnEventDeep(sousObjet.items, itemsPath, knownQueries, knownTempStates, options);
        // `layout` n'est pas parcouru : il ne porte pas de composant.
        continue;
      }

      /*
        Cas 2 — un niveau intermédiaire (`slot`, `container`, …). On descend.
      */
      descendIntoContainers(
        sousObjet,
        `${path}.${key}`,
        knownQueries,
        knownTempStates,
        options,
        profondeur + 1,
        ancetres
      );
    }
  } finally {
    // ⚠️ TOUJOURS retiré, y compris sur exception : sans ce `finally`, un refus
    // laisserait l'objet dans l'ensemble et fausserait un contrôle ultérieur
    // réutilisant la même instance (le garde est appelé plusieurs fois sur le
    // MÊME arbre par le `DslStore`).
    ancetres.delete(comp);
  }
}

export function assertDslAllowed(dsl: unknown, options?: DslGuardOptions): void {
  if (!isPlainObject(dsl)) {
    throw new DslGuardError(`objet attendu, reçu ${typeof dsl}`, "$");
  }
  const root = dsl as Record<string, unknown>;

  // Clés racine : toute clé hors de cette liste est refusée.
  for (const key of Object.keys(root)) {
    if (!(ROOT_KEYS as readonly string[]).includes(key)) {
      throw new DslGuardError(`clé racine inconnue (« ${key} »)`, "$");
    }
  }

  // --- preload : clé acceptée, contenu obligatoirement VIDE ---
  //
  // `script` et `css` sont exécutés par Lowcoder. Le Studio ne les utilise pas : on
  // exige donc qu'ils soient vides, plutôt que de refuser la clé — ce qui casserait
  // tout DSL produit par Lowcoder.
  if (root.preload !== undefined) {
    if (!isPlainObject(root.preload)) {
      throw new DslGuardError("objet « preload » attendu", "$.preload");
    }
    const preload = root.preload as Record<string, unknown>;
    for (const key of Object.keys(preload)) {
      if (!PRELOAD_KEYS.includes(key)) {
        throw new DslGuardError(`clé « preload » inconnue (« ${key} »)`, "$.preload");
      }
      const value = preload[key];
      if (value === undefined || value === null || value === "") continue;
      throw new DslGuardError(
        `« preload.${key} » doit être vide (Lowcoder l'exécute au chargement)`,
        `$.preload.${key}`
      );
    }
  }

  // --- settings : clés connues uniquement, et AUCUNE expression ---
  if (root.settings !== undefined) {
    if (!isPlainObject(root.settings)) {
      throw new DslGuardError("objet « settings » attendu", "$.settings");
    }
    for (const key of Object.keys(root.settings as Record<string, unknown>)) {
      if (!SETTINGS_KEYS.includes(key)) {
        throw new DslGuardError(`paramètre inconnu (« ${key} »)`, "$.settings");
      }
    }
    // Aucune valeur de settings ne doit porter d'expression : ces paramètres sont
    // lus au rendu, donc évaluables.
    checkNoExpressionDeep(root.settings, "$.settings");
  }

  // --- hooks : sortie structurelle de Lowcoder, validée strictement ---
  if (root.hooks !== undefined) {
    if (!Array.isArray(root.hooks)) {
      throw new DslGuardError("tableau « hooks » attendu", "$.hooks");
    }
    (root.hooks as unknown[]).forEach((hook, idx) => {
      const path = `$.hooks[${idx}]`;
      if (!isPlainObject(hook)) {
        throw new DslGuardError("objet attendu", path);
      }
      const h = hook as Record<string, unknown>;

      for (const key of Object.keys(h)) {
        if (!["compType", "name", "comp"].includes(key)) {
          throw new DslGuardError(`propriété inconnue (« ${key} »)`, path);
        }
      }
      if (typeof h.compType !== "string" || !ALLOWED_HOOK_TYPES.includes(h.compType)) {
        throw new DslGuardError(
          `type de hook non autorisé : ${JSON.stringify(h.compType)}`,
          `${path}.compType`
        );
      }
      if (typeof h.name !== "string") {
        throw new DslGuardError("nom de hook attendu", `${path}.name`);
      }
      if (h.comp !== undefined) {
        checkSchema(HOOK_COMP_SCHEMA, h.comp, `${path}.comp`, options);
      }
    });
  }

  // --- refTree : accepté, mais aucune expression tolérée ---
  if (root.refTree !== undefined) {
    if (!isPlainObject(root.refTree)) {
      throw new DslGuardError("objet « refTree » attendu", "$.refTree");
    }
    checkNoExpressionDeep(root.refTree, "$.refTree");
  }

  // --- tempStates : valeurs nommées exposées au moteur d'expressions ---
  checkTempStates(root.tempStates, options);

  // --- queries : mode expérimental uniquement (P5.7.2 C2) ---
  checkQueries(root.queries, options);

  if (!isPlainObject(root.ui)) {
    throw new DslGuardError("objet « ui » attendu", "$.ui");
  }
  const ui = root.ui as Record<string, unknown>;

  for (const [key, why] of Object.entries(FORBIDDEN_UI_KEYS)) {
    if (key in ui) throw new DslGuardError(why, `$.ui.${key}`);
  }

  for (const key of Object.keys(ui)) {
    if (key !== "layout" && key !== "items") {
      throw new DslGuardError(`clé « ui » inconnue (« ${key} »)`, "$.ui");
    }
  }

  // --- ui.layout ---
  if (!isPlainObject(ui.layout)) {
    throw new DslGuardError("objet « layout » attendu", "$.ui.layout");
  }
  const layout = ui.layout as Record<string, unknown>;
  for (const [key, item] of Object.entries(layout)) {
    checkSchema(LAYOUT_ITEM_SCHEMA, item, `$.ui.layout.${key}`, options);
  }

  // --- ui.items ---
  //
  // ⚠️ P5.7.3.B — `ui.items` ABSENT est accepté : c'est la représentation
  // NATIVE d'un conteneur vide.
  //
  // Un `MultiBaseComp` vide n'émet pas sa clé dans `toJsonValue()` : le DSL
  // `{layout:{}, items:{}}` revient en `{layout:{}}` après un aller-retour par
  // `RootComp`. Comme `DslStore.applyAction` revalide l'état RÉDUIT à chaque
  // action, exiger la clé faisait lever le garde dès la PREMIÈRE action — un
  // déplacement de composant dans le canvas, par exemple.
  //
  // Mesuré : dès qu'un composant existe, `items` est présent et intact. La
  // tolérance ne concerne donc QUE le conteneur vide — aucune donnée n'est
  // perdue, et un objet non vide reste validé intégralement ci-dessous.
  //
  // Cette tolérance est STRICTEMENT locale à `ui.items` : les autres champs du
  // DSL gardent leurs règles.
  //
  // Refusés : `null`, tableau, chaîne, nombre, booléen — seuls `undefined`
  // (absent) et un objet sont admis.
  if (ui.items === undefined) {
    return;
  }
  if (!isPlainObject(ui.items)) {
    throw new DslGuardError("objet « items » attendu", "$.ui.items");
  }
  const items = ui.items as Record<string, unknown>;

  /*
    ⚠️ P5.8.C.2 — cibles DÉCLARÉES, pour vérifier par référence les actions
    `executeQuery` et `setTempState`.

    Lues sur la racine du DSL (et non sur `ui`). La validation de ces listes
    elle-même appartient à `checkQueries` / `checkTempStates`, appelées plus
    loin : ici on prépare seulement l'ensemble des noms ACCEPTABLES.

    Si une liste est absente, l'ensemble est VIDE — toute action qui la vise
    sera donc refusée, ce qui est le comportement voulu (fail-closed).
  */
  const knownQueries = declaredNames(root.queries);
  const knownTempStates = declaredNames(root.tempStates);

  /*
    ⚠️ P6.A.3-B1 — `onEvent` des composants IMBRIQUÉS, AVANT la boucle plate.

    ## Pourquoi ce contrôle est placé ICI et non après la boucle

    La boucle ci-dessous n'itère que sur `ui.items` — la **RACINE**. Un
    composant placé dans un slot n'était atteint par **aucun** contrôle
    d'événements : mesuré, un `runScript` dans `expansion.slot` n'était refusé
    que par la **fermeture du conteneur**, un refus STRUCTUREL qui ne prouve
    rien sur la validation des actions.

    ## ⚠️ L'ORDRE est le cœur de ce correctif

    Ce parcours est appelé **avant** `checkSchema(ITEM_SCHEMA…)`. Placé après,
    il devenait **inatteignable** : le schéma refuse un item dont le `comp`
    porte une clé non déclarée (`layout`, `items`, `slot`…) **avant** que la
    descente n'ait lieu — **mesuré** :

        $.ui.items.c.comp : propriété inconnue « layout »   ← refus du SCHÉMA

    Autrement dit, un contrôle d'événements placé après le schéma **dépend**
    de ce que le schéma autorise, alors que son objet est justement d'en être
    indépendant. Le placer en premier garantit que **les capacités sont
    validées quel que soit le sort réservé aux propriétés** — ce qui est la
    condition même de l'approche B (assouplir les propriétés plus tard, sans
    rouvrir les capacités exécutables).

    ## Ce que ce parcours ne change PAS

    Il **ajoute** un contrôle, il n'en retire aucun : la boucle plate et
    `checkSchema` s'exécutent ensuite, inchangés. Un document refusé avant ce
    lot reste refusé.
  */
  assertOnEventDeep(ui.items, "$.ui.items", knownQueries, knownTempStates, options);

  /*
    ⚠️ P6.A.3-B3 — la validation d'un item est DÉSORMAIS PARTAGÉE.

    Elle était inline ici, et n'existait donc qu'à la RACINE. Les conteneurs
    ouverts par B3 doivent valider leurs enfants avec **exactement les mêmes
    règles** : type autorisé, pas de composant distant, schéma respecté,
    `onEvent` contrôlé, capacités refusées.

    `checkItem` porte cette règle une seule fois, et s'applique aux deux
    niveaux — c'est ce qui évite un second moteur de validation.
  */
  for (const [key, item] of Object.entries(items)) {
    checkItem(item, `$.ui.items.${key}`, knownQueries, knownTempStates, options);
  }

  // --- Cohérence layout / items : CONTRÔLE RETIRÉ (P5.5.8) ---
  //
  // Ce contrôle exigeait une correspondance exacte entre les clés de `layout` et
  // celles de `items`. Il a été RETIRÉ après vérification expérimentale, pour deux
  // raisons :
  //
  // 1. **Il bloquait une opération légitime.** `MULTI_CHANGE` — utilisé par l'ajout
  //    par glisser-déposer depuis la palette — est réduit enfant par enfant
  //    (`multiBaseComp.tsx:121-140`). Une action portant `{layout, items}` traverse
  //    donc un **état intermédiaire** où l'un est mis à jour et l'autre pas encore.
  //    Le contrôle rejetait cet état transitoire, alors que l'état FINAL est
  //    parfaitement cohérent (vérifié : la réduction complète passe le garde).
  //
  // 2. **Il n'apportait aucune garantie de sécurité.** Une clé de `layout` sans item
  //    ne peut rien exécuter : au pire, un composant ne s'affiche pas. Il s'agit
  //    d'hygiène structurelle, pas de protection contre une exécution. Les garanties
  //    réelles — types autorisés, absence d'expression, absence de handler — sont
  //    assurées par les contrôles ci-dessus, qui restent intacts.
  //
  // Le contrôle était donc **plus gênant que protecteur**. Sa suppression ne réduit
  // aucune des garanties de P5.5.2 et P5.5.5 (voir les tests de sécurité).
}
