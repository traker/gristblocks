import { assertDslAllowed, type DslGuardOptions } from "@gristblocks/grist-bridge";
import { wrapWithPromiseHandling } from "util/promiseUtils";
/**
 * GristBlocks Studio — état du DSL (P5.2.3)
 *
 * Encapsule le modèle réel de Lowcoder : un `RootComp` vivant, modifié par des
 * actions internes, jamais par réécriture du JSON.
 *
 * Chemin d'action établi en P5.2.2 (IMPORTANT — le chemin d'action n'est pas le
 * chemin JSON) :
 *
 *   RootComp -> ui -> comp -> items -> <clé> -> comp -> label -> text
 *
 * `ui` est un comp `withType(LayoutMap, "normal")` dont les enfants sont
 * `compType` et `comp` (uiComp.tsx:29). La forme plate `{ layout, items }`
 * n'existe qu'au niveau de la sérialisation : `toJsonValue()` l'aplatit
 * (uiComp.tsx:43-50) et `parseChildrenFromValue` la ré-enveloppe en lecture
 * (uiComp.tsx:32-41).
 */
import { RootComp } from "comps/comps/rootComp";
import { evalAndReduceWithExposing } from "comps/utils";
// ⚠️ P5.8.C.3.ST.2 — gestionnaire NATIF de dispatch imbriqué (voir le commentaire
// du champ `nestDispatch`). Réutilisé tel quel : le cœur n'est pas modifié.
import { nestDispatchHandlerGenerator } from "comps/utils/useCompInstance";
import {
  changeValueAction,
  isCustomAction,
  wrapChildAction,
  type CompAction,
} from "lowcoder-core";
import { HOST_EVENT_ACTION_TYPE, type HostEventAction } from "comps/controls/actionSelector/triggerHostEventAction";
import { simpleContainerAddAction } from "comps/comps/containerBase/simpleContainerComp";
import { defaultLayout } from "comps/comps/gridItemComp";
import type { Layout, LayoutItem } from "layout";
import type { UICompType } from "comps/uiCompRegistry";
import type { GridItemDataType } from "comps/comps/gridItemComp";

/** Clé technique de l'item dans ui.items / ui.layout (genRandomKey en production). */
export const STUDIO_ITEM_KEY = "studioInput";

/**
 * Nom de base du Button ajouté par `addButton()`.
 *
 * Sa clé technique dans `ui.items` / `ui.layout` n'est PAS fixée ici : elle est
 * générée par `simpleContainerAddAction` via `genRandomKey()` (idGenerator.ts:1-3).
 * Les tests la retrouvent donc par le nom du composant, pas par une clé connue.
 *
 * Le nom réellement attribué est rendu unique par `nextButtonName()` : le premier
 * Button s'appelle `submitButton`, les suivants `submitButton2`, `submitButton3`…
 */
export const STUDIO_BUTTON_NAME = "submitButton";
export const STUDIO_BUTTON_LABEL = "Valider";

/**
 * DSL de démarrage du Studio : **AUCUN composant**.
 *
 * P5.6.8/D2 — la fixture d'origine contenait un Input (`myInput`) avec
 * `defaultValue: "valeur initiale"`. Ce composant de démonstration faussait
 * l'usage réel : le Studio s'ouvrait sur un Input déjà rempli, et toute
 * vérification de saisie partait d'un état préexistant. Le Studio démarre
 * désormais VIDE ; l'utilisateur ajoute ses composants par la palette.
 *
 * `settings` reste, pour que le document ait la forme d'une application
 * Lowcoder réelle (cf. audit P5.1, §4.3).
 */
export const emptyStudioDsl = {
  ui: { layout: {}, items: {} },
  /*
    ⚠️ P5.8.2 — `selectedRecord` est déclaré DÈS LE DÉPART, table vide comprise.

    ## Pourquoi il est là

    L'autocomplétion `{{…}}` lit `EditorState.nameAndExposingInfo()` →
    `RootComp.nameAndExposingInfo()` (`rootComp.tsx:263-272`), qui fusionne les
    comps RÉELLEMENT présents dans l'arbre : `ui`, `queries`, `hooks`,
    `tempStates`, `transformers`, `dataResponders`.

    Une variable n'est donc proposée que si l'interface la DÉCLARE. Une
    interface neuve, sans rien, ne proposait aucune variable Grist : il fallait
    connaître le nom `selectedRecord` par cœur pour le saisir à l'aveugle.

    Le `tempState` est déclaré ici plutôt que dans un pilote parce que la
    SÉLECTION est un flux Grist permanent, au même titre que les données : le
    lien `onRecord` → `tempState` (`gristSync.ts:164`,
    `connectSelectionToTempState`) trouve sa cible dans toute interface, y
    compris vide. Sans cette déclaration, ce connecteur écrivait dans un
    no-op.

    ## Conventions respectées

      - `value` est une CHAÎNE JSON (`JSON.stringify(null)`), jamais un objet :
        c'est la convention D3.2, VÉRIFIÉE par `checkTempStates`
        (`dslGuard.ts:768-771`, « chaîne JSON attendue, reçu object ») ;
      - `null` est l'état « aucune ligne sélectionnée » — cohérent avec Grist,
        qui n'émet `onRecord` qu'à partir d'une sélection réelle.

    ## Ce que coûte cette déclaration

    AUCUNE capacité supplémentaire : `checkTempStates` n'exige ni
    `allowQueriesIn` ni `allowExpressionsIn` — un `tempState` est accepté en
    mode strict. Le contenu (`null`) ne porte aucune expression.

    ⚠️ `demoUsers` n'est PAS déclaré ici : la Query associée n'est pas encore
    aboutie (elle exige `allowQueriesIn`, donc un mode particulier).
  */
  /*
    ⚠️ P5.8.3 — une Query `grist` est déclarée DÈS LE DÉPART, pour la MÊME
    raison que `selectedRecord` ci-dessous.

    ## Le problème qu'elle résout

    L'autocomplétion `{{…}}` lit `RootComp.nameAndExposingInfo()`, qui fusionne
    les comps RÉELLEMENT présents dans l'arbre. Sans Query déclarée, elle ne
    proposait AUCUNE donnée Grist : `{{ currentTable.data }}` devait être saisi
    à l'aveugle, et l'expression ne résolvait rien.

    ## Pourquoi le nom `currentTable`

    Cette Query lit la table de la SECTION COURANTE — celle que Grist associe
    au widget (`getSelectedTableIdSync()`), pas une table nommée. Un nom comme
    `demoUsers` aurait suggéré une table particulière et serait devenu faux
    dès que la section change de table.

    ## Pourquoi elle est déclarée ICI

    Une interface neuve doit pouvoir consommer les données de sa section sans
    configuration préalable. Le lien `EXECUTE_QUERY` → `fetchRows()` →
    `processResult` (`gristQuery.tsx`) trouve sa cible dans toute interface, y
    compris vide — comme le connecteur de sélection.

    ⚠️ `comp: {}` — la Query n'a AUCUNE configuration : sa source est la
    section, que Grist connaît. Aucun champ exécutable n'est persisté.
  */
  queries: [
    {
      compType: "grist",
      name: "currentTable",
      id: "currentTable",
      comp: {},
      triggerType: "automatic",
    },
  ],
  tempStates: [{ name: "selectedRecord", value: JSON.stringify(null) }],
  settings: {
    title: "GristBlocks Studio",
    themeId: "default-theme-id",
    /**
     * ⚠️ P5.6.8 — INDISPENSABLES au placement du PREMIER composant déposé.
     *
     * Ces deux valeurs sont celles qu'exporte une application vide du builder
     * Lowcoder réel (relevé sur `app.lowcoder.com/editor/public`).
     *
     * Sans elles, `appSettings.gridPaddingX/Y` valent 0, et
     * `canvasView.tsx:289` les retient (`0 ?? …` ne bascule pas : seul
     * null/undefined le fait). Le canvas reçoit alors `containerPadding: [0,0]`,
     * d'où :
     *
     *   colWidth = (containerWidth − 0 − 0×2) / 24
     *
     * Au premier survol, `containerWidth` vaut encore 0 (il n'est publié
     * qu'après le debounce de `onResize`, `containerView.tsx:427-441`).
     * `colWidth` vaut donc 0, la division produit un `x` aberrant, et
     * `narrow` (`layout/utils.ts:633-644`) ramène la largeur à 0 : le composant
     * est déposé avec `w: 0`.
     *
     * Avec le padding du builder, `colWidth` est négatif, `x` part en négatif
     * et `narrow` le borne à 0 en conservant `w: 1` — le composant reste
     * utilisable. C'est le comportement observé sur le builder de référence.
     */
    gridPaddingX: "20",
    gridPaddingY: "20",
  },
};

/**
 * Fixture de TEST historique : un Input nommé `myInput`.
 *
 * ⚠️ Elle n'est PLUS le DSL de démarrage du Studio. Elle reste exportée parce
 * que six suites de tests s'appuient dessus pour vérifier des propriétés du
 * `DslStore` (libellé, placeholder, actions) sur un composant connu.
 *
 * Le libellé est volontairement distinct du `placeholder` afin que les tests
 * puissent vérifier que modifier l'un ne touche pas l'autre.
 */
export const minimalStudioDsl = {
  ui: {
    layout: {
      [STUDIO_ITEM_KEY]: { i: STUDIO_ITEM_KEY, x: 0, y: 0, w: 12, h: 10 },
    },
    items: {
      [STUDIO_ITEM_KEY]: {
        compType: "input",
        name: "myInput",
        comp: {
          defaultValue: "valeur initiale",
          label: { text: "Nom initial" },
          placeholder: "saisir ici",
          required: true,
        },
      },
    },
  },
  settings: {
    title: "GristBlocks Studio",
    themeId: "default-theme-id",
    gridPaddingX: "20",
    gridPaddingY: "20",
  },
};

/**
 * Réception d'un événement d'hôte émis par le DSL (`triggerHostEvent`).
 *
 * Le store ne sait RIEN de ce que l'événement déclenche : il transmet le nom,
 * tel quel. C'est ce qui garde le DSL sans capacité d'écriture (P8).
 */
export type HostEventSink = (name: string) => void;

/** Raccordements d'exécution, distincts des capabilities du GARDE. */
export interface DslStoreRuntime {
  /** Appelé quand le DSL émet `triggerHostEvent` — jamais réduit, jamais persisté. */
  readonly onHostEvent?: HostEventSink;
}

export class DslStore {
  private root: RootComp;
  private primed = false;

  /** Sink d'événements d'hôte ; `undefined` = aucun raccordement (Studio hors écriture). */
  private readonly hostEventSink: HostEventSink | undefined;

  /**
   * Abonnés notifiés après chaque replacement de `root` par une action.
   * Permet à React de se resynchroniser sans remonter le canvas.
   */
  private readonly listeners = new Set<(root: RootComp) => void>();

  /**
   * Point d'entrée unique des actions Lowcoder.
   *
   * ⚠️ Ce dispatch ne capture JAMAIS de `RootComp` : il lit `this.root` au moment de
   * l'appel. C'est ce qui évite la fermeture sur un arbre périmé — chaque action est
   * réduite contre l'état courant, quel que soit le nombre d'actions appliquées depuis.
   *
   * Il est transmis au `RootComp` à la construction, puis propagé à tous ses descendants
   * par `wrapDispatch` (lowcoder-core/src/baseComps/multiBaseComp.tsx:37-44) : chaque
   * enfant reçoit un dispatch qui préfixe l'action par son propre nom de chemin. Un seul
   * dispatch racine suffit donc à atteindre le canvas, l'inspecteur et n'importe quel comp.
   */
  /**
   * Dispatch RACINE, raccordé au mécanisme natif de résolution des promesses.
   *
   * ⚠️ POURQUOI `wrapWithPromiseHandling` (P5.6.8 / D3.1)
   *
   * Une action portant `__promise__params__` (créée par `getPromiseAfterDispatch`,
   * `promiseUtils.ts:79-87`) n'est réglée QUE si son `reduceWrapper` est appelé :
   *
   *     reduceWrapper: (reduceFn) => {
   *       try { reduceFn(); … resolve(); } catch (err) { reject(err); }
   *     }
   *
   * `wrapWithPromiseHandling` (`promiseUtils.ts:68-77`) est le contrat NATIF qui
   * fait ce raccord : il appelle `reduceWrapper(() => reduceFn(action))` quand
   * l'action porte des paramètres de promesse, et `reduceFn(action)` sinon.
   *
   * Sans lui, `setValue` — qui passe par `change()` → `getPromiseAfterDispatch` —
   * rendait une promesse JAMAIS réglée : l'appelant attendait indéfiniment.
   *
   * ## Invariants préservés
   *
   *   - `reduceWrapper` encapsule `applyAction` dans un `try/catch` : une action
   *     refusée par `assertDslAllowed` REJETTE la promesse, elle n'est jamais
   *     signalée comme appliquée ;
   *   - le garde reste exécuté AVANT toute évaluation ;
   *   - une action SANS paramètres de promesse suit exactement l'ancien chemin
   *     (`reduceFn(action)` direct) : aucune action ordinaire n'est affectée.
   */
  /** Options du garde DSL, fixées à la construction (absentes = mode standard). */
  private readonly guardOptions?: DslGuardOptions;

  /*
    ⚠️ P5.8.C.3.ST.2 — gestionnaire de dispatch IMBRIQUÉ, repris du moteur natif.

    ## Pourquoi il est nécessaire

    Une action peut, en s'exécutant, en DÉCLENCHER une seconde. C'est le cas de
    `setTempState` :

        routeByNameAction → executeMethod → setValue → change() → DISPATCH IMBRIQUÉ

    Dans un arbre de composants, la réduction de l'action de premier niveau
    (`ExposingComp.reduce`, `withExposing.tsx:77-95`) rend `this` SANS fusionner
    le changement produit par l'appel imbriqué. Ce changement part donc sur une
    chaîne de dispatch parallèle — et sans rejeu, il est PERDU.

    Le runtime standard rejoue ces dispatches via `nestDispatchHandlerGenerator`
    (`useCompInstance.tsx:86-114`, utilisé à `:232`). `DslStore` ne l'avait pas :
    `setTempState` était routé, exécuté, et sans effet. Diagnostic P5.8.C.3.ST.1.

    ## Pourquoi on RÉUTILISE la fonction native

    Elle est **exportée** par le moteur. On ne la réimplémente donc pas : on la
    compose. Le cœur Lowcoder reste intact, et le comportement est identique au
    runtime standard par construction — pas par imitation.

    ## ⚠️ Le garde reste appliqué à CHAQUE action rejouée (ST2-D)

    `reduceFn` est `applyAction`, qui exécute `assertDslAllowed` sur l'état réduit
    (`:315`) AVANT toute évaluation. Une action imbriquée passe donc par le garde
    **comme l'action de premier niveau** : il n'existe aucun chemin qui contourne
    la validation.

    ⚠️ Aucun `actionHandlerGenerator` n'est ajouté : il gère la file DIFFÉRÉE
    (`priority: "defer"`), dont aucune action de notre liste blanche n'a besoin.
    L'ajouter sans preuve de nécessité élargirait le comportement sans motif.
  */
  private nestDispatch = nestDispatchHandlerGenerator();

  /*
    ⚠️ ORDRE CRITIQUE : `wrapWithPromiseHandling` est appliqué au `reduceFn`
    PASSÉ À `nestDispatch`, et non autour de l'appel à `nestDispatch`.

    C'est exactement le câblage du runtime standard (`useCompInstance.tsx:205`,
    `:232`) :

        const reduceFn = wrapWithPromiseHandling((act) => { tmpComp = tmpComp.reduce(act); });
        actionHandler({ action, reduceFn: (act) => nestDispatchHandler(act, reduceFn) });

    ## Pourquoi cet ordre est indispensable

    `wrapWithPromiseHandling` lit les « promise params » portées par l'action et
    appelle `promiseParams.reduceWrapper(...)`, qui **rejette** si l'action n'a
    pas été marquée traitée. Les actions IMBRIQUÉES en portent aussi (c'est le
    cas du `change()` de `setValue`).

    Si l'enveloppe était placée AUTOUR de `nestDispatch`, seules les actions de
    premier niveau seraient enveloppées : les actions imbriquées, rejouées par
    la boucle interne, atteindraient `applyAction` **sans** passer par
    `reduceWrapper` — leurs promesses ne seraient jamais réglées et le moteur
    signalerait « Not Handled ».

    En plaçant l'enveloppe SUR `reduceFn`, chaque action rejouée — de premier
    niveau comme imbriquée — traverse le même contrat de promesse. C'est le
    comportement du runtime standard, reproduit à l'identique.
  */
  private readonly reduceWithPromiseHandling = wrapWithPromiseHandling(
    (action: CompAction) => this.applyAction(action)
  );

  /*
    ⚠️ P5.8.C.3.ST.2 — RÉSILIENCE APRÈS UN REFUS DU GARDE.

    ## Le problème

    `nestDispatchHandlerGenerator` maintient une profondeur (`depth`) et met les
    dispatches imbriqués en file tant qu'elle vaut > 0. Il remet `depth = 0`
    **après** la boucle de vidange (`useCompInstance.tsx:111`) — donc **jamais**
    si `reduceFn` lève.

    Dans le runtime standard, ce cas ne se produit pas : il n'y a pas de garde,
    donc rien ne lève pendant la réduction. Dans `DslStore`, `assertDslAllowed`
    lève (`:315`) — c'est sa raison d'être, et des tests existants l'exigent
    (`dslMutationGuard.test.ts:132, 158, 172`).

    Conséquence MESURÉE : après UNE action refusée, le générateur restait bloqué
    à `depth = 1`. **Toutes les actions suivantes étaient mises en file sans
    jamais être exécutées** — le store devenait silencieusement inerte (un
    `setTempState` valide ne s'appliquait plus).

    ## La correction retenue

    **Le générateur est REMPLACÉ par une instance neuve après un rejet.**

    Pourquoi c'est sûr et suffisant :

      - le générateur ne porte AUCUN état métier : seulement `depth`, `seq` et
        une file d'actions EN ATTENTE. Après un rejet, ces actions appartiennent
        au dispatch qui vient d'échouer ; les rejouer serait incorrect, car leur
        contexte de réduction n'existe plus ;
      - `depth` et `seq` repartent donc de zéro — exactement l'état d'un store
        n'ayant jamais dispatché ;
      - l'erreur est **relancée telle quelle** : le contrat « un refus du garde
        lève » est préservé (fail-closed), et aucun appelant existant n'est
        affecté.

    ⚠️ Ce n'est PAS un second moteur : on réinitialise le MÊME gestionnaire
    natif, dont l'état interne est de toute façon incohérent après une exception.

    ## ⚠️ SÉMANTIQUE APRÈS UN REJET — AUCUNE ATOMICITÉ

    **On ne revendique pas d'atomicité.** Le comportement est MESURÉ (tests
    ST2-J1 à ST2-J4), et il est le suivant :

      - **Les mutations DÉJÀ PUBLIÉES sont CONSERVÉES.** Si une action a été
        appliquée (`this.root` remplacé, abonnés notifiés) avant qu'une action
        ULTÉRIEURE ne soit refusée, son effet demeure. Un rejet n'annule pas ce
        qui a déjà été publié.
      - **L'action REJETÉE n'est pas appliquée.** Le garde s'exécute AVANT
        l'évaluation et avant la publication (`:315`) : `this.root` n'est pas
        remplacé par l'état refusé, et le DSL ne porte pas la clé fautive.
      - **Les actions encore EN ATTENTE sont abandonnées.** Elles appartiennent
        au dispatch qui vient d'échouer ; leur contexte de réduction n'existe
        plus, les rejouer serait incorrect.

    Conséquence pratique : une séquence de plusieurs dispatches n'est **pas**
    transactionnelle. Un rejet au milieu laisse les effets DÉJÀ publiés en
    place. C'est le comportement du moteur natif, et le garde reste fail-closed
    sur ce qu'il refuse.
  */
  private readonly dispatch = (action: CompAction) => {
    /*
      ⚠️ P8 — ÉVÉNEMENT D'HÔTE : intercepté AVANT toute réduction.

      `triggerHostEvent` est une action du moteur (`ActionMap`,
      `actionSelectorControl.tsx:69`) qui dispatche un custom action
      `gristblocks_host_event` (`triggerHostEventAction.tsx:28-36`). C'est
      exactement ce que fait `AppView.actionPreInterceptor`
      (`AppView.tsx:56-63`) : il appelle l'hôte puis `return false`, c'est-à-dire
      qu'il **n'applique pas** l'action.

      On reproduit ce geste ici, et **rien n'est réduit** : l'événement est une
      INTENTION, pas un état. Conséquences voulues :
        - le DSL reste octet pour octet identique (aucune notification, aucun
          rendu, aucun historique) ;
        - le garde n'est pas consulté : il n'y a rien à valider, puisque rien
          n'entre dans l'arbre ;
        - un événement reçu après `dispose` ne peut pas atteindre une interface
          remplacée, car le sink est celui du store courant.

      ⚠️ Un sink qui LÈVE ne doit pas casser le dispatch : on l'isole. Le
      diagnostic est du ressort de l'appelant (il possède la barre d'état).
    */
    if (this.hostEventSink && isCustomAction<HostEventAction>(action, HOST_EVENT_ACTION_TYPE)) {
      try {
        this.hostEventSink(action.value.name);
      } catch {
        // Un échec de l'hôte ne doit pas interrompre le cycle de dispatch.
      }
      return;
    }

    try {
      this.nestDispatch(action, this.reduceWithPromiseHandling);
    } catch (error) {
      // Le générateur est resté à `depth > 0` : on repart d'une instance saine.
      this.nestDispatch = nestDispatchHandlerGenerator();
      throw error;
    }
  };

  /**
   * @param dsl     document initial
   * @param options options du GARDE DSL. Absentes par défaut : aucun appel
   *                existant n'est affecté, et `{{…}}` reste refusé.
   */
  constructor(
    dsl: unknown = minimalStudioDsl,
    options?: DslGuardOptions,
    runtime?: DslStoreRuntime
  ) {
    /*
      ⚠️ P8 — le sink est posé AVANT la construction de `RootComp` : le
      dispatch est créé à ce moment-là et lu par tous les descendants. Le
      poser après marcherait aussi (le dispatch lit la propriété à l'appel),
      mais l'initialiser en tête rend l'invariant évident.
    */
    this.hostEventSink = runtime && runtime.onHostEvent ? runtime.onHostEvent : undefined;

    // P5.5.2 — frontière structurelle. DOIT précéder toute construction : `RootComp`
    // évalue le DSL dès son instanciation (`evalAndReduceWithExposing`, comps/utils/index.tsx:13-22),
    // donc une expression `{{…}}` serait déjà interprétée si l'on validait après.
    // Lève une `DslGuardError` explicite ; ne corrige jamais l'entrée.
    this.guardOptions = options;
    assertDslAllowed(dsl, options);

    // ⚠️ `evalAndReduceWithExposing` et non `evalAndReduce` : la première
    // construit les `exposingNodes` depuis `nameAndExposingInfo()`
    // (`comps/utils/index.tsx:13-22`), sans quoi une expression `{{…}}` est
    // évaluée avec un contexte VIDE et toute référence exposée (tempState,
    // composant, requête) est indéfinie.
    //
    // C'est la voie NATIVE : Lowcoder évalue une application complète ainsi.
    this.root = evalAndReduceWithExposing(
      new RootComp({ value: dsl as any, dispatch: this.dispatch })
    );
  }

  /**
   * Applique une action Lowcoder et remplace `root` si la réduction produit un
   * nouvel arbre.
   *
   * `reduce` étant immuable, une action sans effet observable renvoie la même
   * référence : on ignore ce cas pour ne pas notifier React inutilement.
   *
   * ## Séquence de protection (P5.5.5)
   *
   * Les trois étapes sont SÉPARÉES, et leur ordre est le cœur de la protection :
   *
   *   1. `reduce`        — réduit l'action, SANS évaluer les expressions
   *   2. `assertDslAllowed` — refuse un état non conforme, AVANT évaluation
   *   3. `evalAndReduceWithExposing` — n'évalue que si l'état est conforme
   *
   * **Ne jamais recombiner 1 et 3 en `evalAndReduceWithExposing(this.root.reduce(action))`** :
   * l'évaluation serait incluse dans la même expression, donc exécutée avant toute
   * possibilité de contrôle. C'est exactement la faille relevée en P5.5.3.
   *
   * La sûreté de cette séquence a été vérifiée expérimentalement en P5.5.4 : après
   * `reduce` seul, `getView()` renvoie `""` alors que `toJsonValue()` expose la valeur
   * BRUTE (`CodeControl.toJsonValue` renvoie `unevaledValue`, codeControl.tsx:158-160).
   * L'évaluation n'a donc lieu qu'à l'étape 3, et uniquement si le garde a accepté.
   *
   * En cas de rejet, `assertDslAllowed` lève : `this.root` n'est jamais réassigné et
   * l'état précédent est intégralement conservé.
   */
  private applyAction(action: CompAction): void {
    const reduced = this.root.reduce(action);

    // Garde sur l'état RÉDUIT (valeurs brutes), avant toute évaluation.
    assertDslAllowed(reduced.toJsonValue(), this.guardOptions);

    // Même voie native qu'à la construction.
    const next = evalAndReduceWithExposing(reduced);

    /*
      ⚠️ P5.8.D.2.D.2.F — SECOND GARDE, sur l'état qui va être PUBLIÉ.

      ## Pourquoi le premier garde ne suffit pas

      `withParams.setParams` (`comps/generators/withParams.tsx:195-204`) enchaîne
      des `reduce` INTERNES après la réduction de surface :

          let comp = setFieldsNoTypeCheck(this, { params });
          comp = comp
            .reduce(wrapChildAction("comp", updateNodesV2Action(wrapValue)))
            .reduce(updateActionContextAction(params));

      Ces réductions se produisent **pendant** `this.root.reduce(action)`, mais
      leur effet n'apparaît **pas** dans `reduced` : mesuré, `reduced` ne porte
      pas la propriété. Le premier garde valide donc un état **incomplet**.

      Conséquence MESURÉE avant ce correctif :

          table.pagination.showSizeChanger = true
            -> accepté par le premier garde
            -> PUBLIÉ dans l'arbre
            -> store définitivement bloqué (toute action suivante refusée)
            -> DSL sérialisé INCHARGEABLE, même sans options de garde

      ## Pourquoi ce second garde est sûr

      1. Il porte sur `next.toJsonValue()`, qui rend du **DSL BRUT** — les
         expressions restent `"{{ q.data }}"`, jamais évaluées (vérifié).
      2. `assertDslAllowed` est **PUR** : test au marqueur
         (`{{ (globalThis.__M__ = true) }}`), le drapeau reste `false`.
         **Aucune expression n'est exécutée par ce contrôle.**
      3. L'ordre de sécurité est PRÉSERVÉ — seul un contrôle s'ajoute :
         réduction → garde(brut) → évaluation → **garde(brut)** → publication.

      ## Pourquoi il ne sur-refuse pas

      Mesuré en D.2.E puis ici (T3) : `pagination.changeablePageSize`,
      `Table.size`, `selection.mode`, `Input.value`, `Button.text`,
      `executeQuery`, `setTempState` et `message` passent tous les deux gardes.
      **Zéro sur-refus.**

      ## Ce qu'il ne faut PAS faire

      - Ne pas reconstruire `next` ailleurs : la mutation n'apparaît que dans le
        `next` produit **ici**, par la closure de dispatch native.
      - Ne pas déplacer ce contrôle **après** `this.root = next` : le refus doit
        interrompre la publication (fail-closed).
      - Ne pas retirer le premier garde : il reste le seul à s'exécuter **avant**
        toute évaluation.
    */
    assertDslAllowed(next.toJsonValue(), this.guardOptions);

    if (next === this.root) return;
    this.root = next;
    this.listeners.forEach((listener) => listener(next));
  }

  /** Abonne un observateur ; renvoie la fonction de désabonnement. */
  subscribe(listener: (root: RootComp) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  /**
   * Prépare le comp racine pour le rendu.
   *
   * `RootComp.getView()` retourne `null` tant que `preloaded` est faux
   * (rootComp.tsx:149-153). `preload()` exécute `PreloadComp.run` (rootComp.tsx:168-176),
   * qui lit les réglages d'organisation et exécute les scripts déclarés dans le DSL.
   *
   * Ici le DSL ne déclare ni lib, ni script, ni CSS, et `getGlobalSettings()` ne renvoie
   * aucune valeur (aucun serveur) : `run()` se contente de traiter des chaînes vides.
   * Aucun accès réseau n'est donc effectué.
   */
  async prime(): Promise<void> {
    if (this.primed) return;
    this.root = (await this.root.preload("gristblocks-studio")) as RootComp;
    this.primed = true;
    this.listeners.forEach((listener) => listener(this.root));
  }

  /** Accès en lecture au comp racine (rendu, inspection). */
  getRoot(): RootComp {
    return this.root;
  }

  /**
   * ⚠️ P6.D — remplace la racine par un comp ANTÉRIEUR (annuler / rétablir).
   *
   * Réservé à l'historique du Studio (`studioHistory.ts`). Le comp fourni vient
   * de CE store : il porte donc `this.dispatch`, et il n'existe toujours qu'une
   * seule référence de dispatch.
   *
   * ⚠️ La garde s'applique AVANT publication, comme pour toute action : une
   * entrée d'historique ne peut pas réintroduire un DSL refusé (elle a été
   * valide à sa création, mais la frontière reste posée ici aussi).
   *
   * Rend `false` si le comp est déjà la racine (aucune notification).
   */
  replaceRoot(comp: RootComp): boolean {
    assertDslAllowed(comp.toJsonValue(), this.guardOptions);
    if (comp === this.root) return false;
    this.root = comp;
    this.listeners.forEach((listener) => listener(comp));
    return true;
  }

  /**
   * Conteneur racine de l'UI (`AppLayoutComp`), qui détient `layout` et `items`.
   *
   * Chemin d'action : `ui` -> `comp` (uiComp.tsx:29 : `ui` est un comp `withType`
   * dont les enfants sont `compType` et `comp`).
   */
  private getContainer() {
    const ui = this.root.children.ui.getComp();
    if (!ui) throw new Error("ui comp introuvable");
    return ui;
  }

  /**
   * Item GridItemComp désigné par `STUDIO_ITEM_KEY`.
   *
   * ⚠️ Ce n'est PLUS forcément le premier item : depuis P5.6.8/D2, le Studio
   * démarre vide. La méthode reste utilisée par `setLabel`, qui n'est appelé
   * que sur un DSL contenant cet item (fixture de test, ou composant ajouté
   * sous cette clé).
   */
  private getItem() {
    const item = this.getContainer().children.items.children[STUDIO_ITEM_KEY];
    if (!item) throw new Error(`item introuvable : ${STUDIO_ITEM_KEY}`);
    return item;
  }

  /** Libellé courant (label.text) de l'item `STUDIO_ITEM_KEY`. */
  getLabel(): string {
    return this.getItem().children.comp.children.label.children.text.getView();
  }

  /** Placeholder courant — sert à prouver qu'une édition ciblée n'y touche pas. */
  getPlaceholder(): string {
    return this.getItem().children.comp.children.placeholder.getView();
  }

  /**
   * Rend le nom du prochain Button unique au sein de l'application.
   *
   * On lit les noms **réellement présents** dans `ui.items` (et non les clés
   * techniques, qui sont aléatoires et ne servent pas de référence). Le nom est
   * ce qui identifie un composant dans les expressions `{{ }}` : il doit donc
   * rester unique.
   *
   * Convention : `submitButton`, puis `submitButton2`, `submitButton3`…
   * (Le suffixe démarre à 2, pour que le premier ajout garde le nom de base.)
   */
  private nextButtonName(): string {
    const existing = new Set(
      Object.values(this.getContainer().children.items.children).map((item) =>
        item.children.name.getView()
      )
    );

    if (!existing.has(STUDIO_BUTTON_NAME)) {
      return STUDIO_BUTTON_NAME;
    }
    let n = 2;
    while (existing.has(`${STUDIO_BUTTON_NAME}${n}`)) {
      n += 1;
    }
    return `${STUDIO_BUTTON_NAME}${n}`;
  }

  /**
   * Ajoute un Button Lowcoder natif au DSL, via l'action interne
   * `simpleContainerAddAction` (simpleContainerComp.tsx:102-124).
   *
   * Cette fonction est le mécanisme officiel d'ajout : elle produit une
   * `multiChangeAction` qui modifie `layout` et `items` **en une seule action**
   * atomique, en générant elle-même la clé technique (`genRandomKey`) et en
   * l'écrivant à la fois dans la clé de `items` et dans le champ `i` du layout
   * (`toSimpleContainerData`, simpleContainerComp.tsx:83-100).
   *
   * Le dispatch est celui du conteneur (`AppLayoutComp`) : comme `wrapDispatch`
   * préfixe déjà chaque action par `ui.comp` (multiBaseComp.tsx:37-44), l'action
   * n'a pas à re-préfixer ce chemin. C'est exactement la voie utilisée par le
   * canvas et par `formComp.tsx:118`.
   *
   * Aucune écriture directe dans `toJsonValue().ui.items` ou `ui.layout`.
   */
  addButton(): void {
    const container = this.getContainer();

    // `defaultLayout` lit le manifeste du registre : le Button déclare { w: 6, h: 6 }
    // (comps/index.tsx:1287-1290). On ne code donc pas ces dimensions en dur.
    const { w, h } = defaultLayout("button" as UICompType);

    // Positionnement sous le contenu existant : on empile à partir du bas du layout
    // courant, pour ne pas superposer le Button à l'Input.
    const currentLayout: Layout = container.children.layout.getView();
    const nextY = Object.values(currentLayout).reduce(
      (max, item) => Math.max(max, (item.y ?? 0) + (item.h ?? 0)),
      0
    );

    // `i` est écrasé par `toSimpleContainerData` avec la clé générée ; on le laisse
    // vide pour ne pas suggérer une valeur qui serait ignorée.
    const layoutItem: LayoutItem = { i: "", x: 0, y: nextY, w, h };

    const item: GridItemDataType = {
      compType: "button" as UICompType,
      name: this.nextButtonName(),
      comp: { text: STUDIO_BUTTON_LABEL },
    };

    container.dispatch(simpleContainerAddAction(currentLayout, [{ item, layoutItem }]));
  }

  /**
   * Modifie le libellé par une action interne Lowcoder.
   * Aucune écriture directe dans le JSON.
   */
  setLabel(value: string): void {
    const action = wrapChildAction(
      "ui",
      wrapChildAction(
        "comp",
        wrapChildAction(
          "items",
          wrapChildAction(
            STUDIO_ITEM_KEY,
            wrapChildAction(
              "comp",
              wrapChildAction("label", wrapChildAction("text", changeValueAction(value, true)))
            )
          )
        )
      )
    );
    // Passe par le même point d'entrée que le canvas : une seule voie de réduction,
    // une seule notification. `applyAction` lit `this.root` au moment de l'appel, donc
    // des coordonnées modifiées par un drag sont préservées.
    this.applyAction(action);
  }

  /** Sérialise l'arbre complet. */
  toJsonValue(): any {
    return this.root.toJsonValue();
  }

  getJsonString(): string {
    return JSON.stringify(this.toJsonValue(), null, 2);
  }
}
