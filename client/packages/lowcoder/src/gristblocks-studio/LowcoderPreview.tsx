/**
 * GristBlocks Studio — aperçu Lowcoder réel (P5.2.3)
 *
 * L'aperçu rend le composant Lowcoder authentique : on passe par le `getView()` du
 * `RootComp` (donc par le rendu réel du comp `input`), et non par un `<input>` HTML
 * reproduisant son apparence.
 *
 * Les contextes requis par la chaîne de rendu sont fournis explicitement :
 *   - `EditorStoreProvider` : exige un store zustand (compSelectionWrapper.tsx:284) ;
 *   - `EditorContext`       : exige un `EditorState` (gridItem.tsx:30, canvasView.tsx:100) ;
 *   - `EditorPropertySectionProvider` : attendu par RootView (rootComp.tsx:117).
 * Aucun de ces éléments n'appelle le serveur Lowcoder.
 */
import { ThemeContext } from "comps/utils/themeContext";
// ⚠️ P5.8.C.2.1 — dépendance NATIVE de l'action `message` (voir le commentaire
// du provider `<App>` plus bas) : mêmes imports que le runner (`AppView.tsx:1-2`).
import { default as App } from "antd/es/app";
import GlobalInstances from "components/GlobalInstances";
import { EditorContext, EditorState } from "comps/editorState";
import { createEditorStore, EditorStoreProvider } from "comps/editorStore";
import { EditorPropertySectionProvider } from "comps/editorPropertySectionContext";
import { defaultTheme } from "constants/themeConstants";
import { setFieldsNoTypeCheck } from "util/objectUtils";
// P5.7.2 C1 — montage des vues de Queries, SOUS CONDITION.
import { isExperimentalExpressionsAllowed, isWidgetPilotEnabled, ALLOWED_QUERY_COMP_TYPES } from "@gristblocks/grist-bridge";

import type { RootComp } from "comps/comps/rootComp";
import React, { useEffect, useMemo, useState } from "react";
import { createPortal } from "react-dom";
import { AppTypeEnum } from "constants/applicationConstants";
import { ExternalEditorContext } from "util/context/ExternalEditorContext";
import { createMemoryHistory, type History } from "history";
import { Route, Router } from "react-router";
import { Provider } from "react-redux";
import { createStore } from "redux";
import { appReducer } from "redux/reducers";

interface LowcoderPreviewProps {
  /** Comp racine courant — un nouveau objet à chaque modification. */
  root: RootComp;
  /** Change à chaque modification : sert à recalculer la vue. */
  revision?: number;
  /**
   * P5.7.5.C.1 — Runtime : rendu CONSULTATION natif.
   *
   * Bascule `ExternalEditorContext.readOnly`, le MÊME interrupteur que le
   * runner natif (`appView/AppView.tsx:111`, `readOnly: true`). `CanvasView`
   * rend alors sa branche consultation (canvasView.tsx:307-337, sans
   * `DragSelector` ni conteneur de scroll d'éditeur) et `InnerGrid` désactive
   * nativement drag / resize / drop / sélection d'édition
   * (containerView.tsx:378-382, 626, 631).
   *
   * ⚠️ Aucun comp métier ne consomme ce contexte : boutons, champs,
   * événements, queries et expressions restent interactifs — comportement
   * identique à une application publique exécutée par le runner natif.
   *
   * Absente (ou fausse) : rendu ÉDITION (comportement historique du Studio).
   */
  runtime?: boolean;
  /**
   * P5.3.3.2 — inspecteur natif optionnel.
   *
   * Rendu À L'INTÉRIEUR des providers du Studio, donc sur le MÊME `EditorStore` et le
   * même `EditorState` que le canvas. C'est ce qui garantit qu'il n'existe qu'un seul
   * état de sélection : celui de Lowcoder. Aucun store, aucun état parallèle.
   */
  inspector?: React.ReactNode;
  /**
   * P5.8.D.2.B — panneau natif des Temporary States, téléporté comme l'inspecteur.
   *
   * ⚠️ POURQUOI UN PORTAIL, ET NON UN RENDU DIRECT DANS `studioPage`.
   *
   * Le panneau appelle `useEditorStore` (`TempStatesPanel.tsx`) et lit
   * `EditorContext`. Or `EditorStoreProvider` est monté **ICI** (`:321`), à
   * l'intérieur de l'aperçu : le rendu direct depuis `studioPage` serait HORS
   * de ce provider et lèverait
   * « useEditorStore must be used inside EditorStoreProvider » (mesuré).
   *
   * On applique donc **le mécanisme déjà en place pour l'inspecteur** : rendu
   * ici (dans les providers, donc sur le MÊME `EditorStore` que le canvas),
   * puis téléporté vers un slot monté par le parent.
   *
   * Aucun store, aucun contexte parallèle n'est créé : c'est le même
   * `EditorStore` et le même `EditorState` que le canvas.
   */
  /**
   * Onglet de ressource actif — le portail ne rend QUE celui-ci.
   *
   * ⚠️ P8 / C2 — `writes` n'a **aucun portail** : le panneau d'écriture est
   * autonome et rendu directement par `studioPage`. Les deux panneaux natifs
   * (Temporary States, Queries) doivent, eux, vivre dans les providers de
   * l'éditeur. L'invariant « une seule cible de portail à la fois » tient donc
   * aussi pour ce troisième onglet : aucune cible n'est montée.
   */
  activeResourceTab?: "tempStates" | "queries" | "writes";
  tempStatesPanel?: React.ReactNode;
  /**
   * P5.8.D.2.C.2.B — panneau natif des Queries, téléporté comme les autres.
   *
   * ⚠️ MÊME raison que `tempStatesPanel` : `QueriesPanel` lit `EditorContext` et
   * `useEditorStore`, donc il DOIT être rendu DANS ces providers. Le portail ne
   * change que le lieu d'affichage, pas le contexte.
   */
  queriesPanel?: React.ReactNode;
  /**
   * P5.6.8 — expose l'`EditorState` du canvas au parent.
   *
   * ⚠️ POURQUOI : la palette (colonne de droite) est rendue par `studioPage`,
   * donc HORS de ces providers. Elle ne peut pas lire `EditorContext`, et le
   * geste de glisser n'était de ce fait jamais signalé à l'éditeur
   * (`setDraggingCompType`), ce qui laissait le canvas hors mode grille et
   * faussait la position du composant déposé.
   *
   * C'est exactement la voie qu'emprunte Lowcoder : `editorView.tsx:453-457`
   * remonte `onCompDrag` jusqu'à `UICompPanel` par une PROP, précisément parce
   * que la palette vit hors des providers du canvas.
   *
   * Aucun état parallèle n'est créé : on transmet l'instance unique existante.
   */
  onReady?: (editorState: EditorState) => void;
}

/**
 * Monte le rendu réel du comp racine.
 *
 * L'`EditorState` est créé UNE SEULE FOIS puis remis à jour en place
 * (`setFieldsNoTypeCheck`) quand `root` change. Reconstruire un `EditorState` à chaque
 * frappe provoquerait le remontage du canvas : `useResizeDetector`
 * (containerView.tsx:472) repartirait d'une largeur nulle et `GridLayout` ne monterait
 * plus ses items (`{mounted && ...}`, gridLayout.tsx:1154), vidant l'aperçu.
 */
export function LowcoderPreview({
  root,
  revision = 0,
  runtime,
  inspector,
  tempStatesPanel,
  queriesPanel,
  activeResourceTab = "tempStates",
  onReady,
}: LowcoderPreviewProps) {
  const [editorStore] = useState(createEditorStore);

  // P5.8.C.1 — mode d'édition « both » (Studio), « layout » hors inspecteur.
  //
  // Le mode natif `editorModeStatus` est le SEUL mécanisme de filtrage des propriétés
  // offert par Lowcoder (cf. P5.3.3.3). Les composants conditionnent leurs sections
  // ainsi : `{["logic","both"].includes(mode) && ...}` pour l'interaction et la
  // validation, `{["layout","both"].includes(mode) && ...}` pour le style.
  //
  // ⚠️ P5.8.B a établi que le mode forcé à « layout » (P5.3.3.4) rendait INVISIBLES
  // les Event Handlers pourtant PRÉSENTS dans le `childrenMap` natif d'Input
  // (`textInputConstants.tsx:145`) et de Button (`buttonComp.tsx:131`). La cause
  // était un simple gate d'AFFICHAGE (`inputComp.tsx:115`, `buttonComp.tsx:158`),
  // et non une restriction du DSL. Le mode « both » rétablit donc les sections
  // Interaction ET Validation.
  //
  // ⚠️ POURQUOI la condition `inspector` — et non la seule constante « both ».
  //
  // Le Runtime (rendu consultation, `studioPage.tsx:1036-1040`) monte le MÊME
  // `LowcoderPreview` SANS inspecteur, et doit rester un rendu non éditable :
  // élargir son mode n'aurait aucun effet visible mais changerait son état de store
  // sans nécessité. On ne touche donc au mode QUE lorsqu'un inspecteur est réellement
  // monté, c'est-à-dire dans le Studio. Le Runtime garde le mode « layout » d'origine.
  //
  // On passe par le setter NATIF du store, et non par une écriture directe dans
  // `localStorage` : le setter est idempotent et centralise la persistance
  // (editorModeSlice.ts:19-25). Aucun store parallèle n'est créé — on agit sur
  // l'instance déjà utilisée par le canvas et l'inspecteur.
  //
  // L'appel est fait une seule fois, à la création du store : `editorModeStatus` vit
  // dans le store et n'est PAS réinitialisé par les mises à jour du `RootComp`
  // (`setFieldsNoTypeCheck` ne touche que `rootComp`). Le mode reste donc effectif
  // après chaque modification du DSL.
  //
  // ⚠️ Ce mode n'ouvre AUCUNE capacité : il ne fait qu'AFFICHER des contrôles dont
  // le contenu reste borné par le garde DSL. `onEvent` demeure REFUSÉ par
  // `dslGuard.ts` en C.1 (mission : ne pas modifier le garde).
  useEffect(() => {
    editorStore.getState().setEditorModeStatus(inspector ? "both" : "layout");
  }, [editorStore, inspector]);

  // Instance créée une seule fois ; `setEditorState` permet aux changements internes
  // (sélection, etc.) de la remplacer, comme dans RootView.
  const [editorStateBase, setEditorStateBase] = useState<EditorState>(
    () => new EditorState(root, (fn) => setEditorStateBase(fn as any), false, editorStore)
  );

  // `RootView` appelle `useUserViewMode()` -> `useParams()` de react-router
  // (rootComp.tsx:76, util/hooks.ts:48). Sans contexte de routage, le rendu lève
  // « Cannot read properties of undefined (reading 'match') ». On fournit donc un
  // routeur minimal en mémoire — aucun serveur, aucun historique navigateur.
  const history = useMemo<History>(
    // P5.4.3 — `mjMaxWidth` est le paramètre NATIF qui borne la largeur du canvas
    // (`useMaxWidth`, util/hooks.ts:56-60). On le laisse VOLONTAIREMENT absent : le
    // canvas prend alors la largeur de sa colonne (`min-width: min(1600, 718)`).
    () => createMemoryHistory({ initialEntries: ["/"] }),
    []
  );

  // `AIHelperModal` (rendu par RootView, rootComp.tsx:128) appelle `useSelector`
  // inconditionnellement et exige donc un Provider redux.
  //
  // IMPORTANT : on ne réutilise PAS `redux/store/store`, qui lance `rootSaga`
  // (store.ts:15) et entraîne tout le graphe de sagas -> appels backend.
  // On monte un store minimal à partir du seul `appReducer`, sans middleware ni saga.
  const reduxStore = useMemo(() => createStore(appReducer), []);

  // Instance stable, dont seul le `rootComp` est remplacé.
  const currentEditorState = useMemo(
    () =>
      editorStateBase.rootComp === root
        ? editorStateBase
        : setFieldsNoTypeCheck(editorStateBase, { rootComp: root }),
    // `revision` force le recalcul quand le comp change de référence.
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [root, revision, editorStateBase]
  );

  // P5.6.8 — publie l'`EditorState` vers le parent.
  //
  // ⚠️ On publie `currentEditorState`, PAS `editorStateBase`.
  //
  // `editorStateBase` est l'instance STABLE créée une fois : son `rootComp` est
  // celui du PREMIER rendu et n'est jamais remplacé. Seul `currentEditorState`
  // porte le `rootComp` à jour (via `setFieldsNoTypeCheck`).
  //
  // Publier l'instance stable donnerait au parent un arbre PÉRIMÉ : un
  // composant ajouté après le montage serait introuvable par
  // `getUICompByName`, et le pilote D3.1 ne pourrait pas l'atteindre.
  //
  // Les deux instances partagent le même `editorStore` : rien d'autre ne change.
  useEffect(() => {
    onReady?.(currentEditorState);
  }, [currentEditorState, onReady]);

  const themeContextValue = useMemo(
    () => ({ theme: defaultTheme, themeId: "default-theme-id" }),
    []
  );

  /*
    ⚠️ P5.7.5.C.1 — `readOnly` DYNAMIQUE selon le mode du bandeau.

    C'est le SEUL interrupteur qui bascule le canvas entre ses deux branches
    natives : édition (`readOnly: false`, historique) et consultation
    (`readOnly: true`, `canvasView.tsx:307` + flags `InnerGrid`).
    Dépendance : `[runtime]` — la bascule Runtime → Studio → Runtime ne fait
    qu'alterner la valeur du contexte, sans jamais remonter le canvas ni
    toucher au DSL.
  */
  const externalEditorValue = useMemo(
    () => ({
      applicationId: "gristblocks-studio",
      appType: AppTypeEnum.Application,
      readOnly: !!runtime,
    }),
    [runtime]
  );

  // On rend le SOUS-ARBRE UI (`ui.getView()` -> AppLayoutComp -> CanvasView), et non
  // `root.getView()`. Ce dernier monte `RootView`, c'est-à-dire le builder complet :
  // palette de composants, panneau « Active Components », « Global Data Variables »,
  // modales IA, etc. — hors périmètre P5.2.3 et contraire à la consigne
  // « ne pas utiliser le builder complet Lowcoder ».
  const uiView = useMemo(() => root.children.ui.getView(), [root]);

  // P5.4.3 — l'inspecteur est rendu DANS les providers (il partage l'`EditorStore`),
  // puis TÉLÉPORTÉ dans la colonne de gauche via un portail. Le slot cible est monté
  // par le parent ; tant qu'il n'existe pas (premier rendu), on ne rend rien.
  const [inspectorSlot, setInspectorSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    setInspectorSlot(document.getElementById("gristblocks-inspector-slot"));
  }, []);

  const inspectorPortal =
    inspector && inspectorSlot ? createPortal(inspector, inspectorSlot) : null;

  /*
    ⚠️ P5.8.D.2.B — même mécanisme pour le panneau de Temporary States.

    ## ⚠️ P5.8.D.2.C.2.B.2 (suite) — la cible est cherchée À CHAQUE bascule

    DÉFAUT MESURÉ, puis corrigé : le panneau Temporary States devenait **VIDE**
    après un aller-retour vers l'onglet Queries.

        montage initial        → 93 nœuds
        après clic « Queries » → (dé)monté
        retour sur TS          →  0 nœud     ← VIDE, définitivement

    ## La cause

    `studioPage` ne monte que la cible de l'onglet ACTIF : changer d'onglet
    DÉTRUIT le nœud cible puis en crée un AUTRE. Or cette cible était résolue
    une seule fois, au montage (`useEffect(…, [])`).

    Le portail gardait donc une référence vers un élément **détaché du
    document** : React y écrivait toujours, mais plus personne ne l'affichait.
    Le panneau paraissait vide alors qu'il était rendu.

    ## La correction

    On dépend de `activeResourceTab`, comme le portail des Queries : à chaque
    bascule, la cible est réinterrogée dans le DOM.

    ⚠️ C'est le MÊME défaut que celui corrigé côté Queries ; il n'avait pas été
    appliqué symétriquement. Les deux portails suivent désormais le même
    modèle.
  */
  const [tempStatesSlot, setTempStatesSlot] = useState<HTMLElement | null>(null);
  useEffect(() => {
    /*
      ⚠️ RÉESSAI APRÈS LE RENDU DU PARENT.

      React exécute les effets des ENFANTS avant ceux du PARENT. `studioPage`
      (parent) monte la cible ; ce composant (enfant) la cherche. Une recherche
      synchrone unique peut donc tomber AVANT que le parent n'ait rendu le
      nœud — surtout après une bascule, où la cible est détruite puis recréée.

      On réessaie sur quelques images, ce qui laisse au parent le temps de
      rendre. Le minuteur est annulé dès que la cible est trouvée.
    */
    let annule = false;
    let essais = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const chercher = () => {
      if (annule) return;
      const el = document.getElementById("gristblocks-tempstates-slot");
      if (el) {
        setTempStatesSlot(el);
        return;
      }
      if (essais++ < 10) timer = setTimeout(chercher, 16);
    };
    chercher();

    return () => {
      annule = true;
      if (timer) clearTimeout(timer);
    };
  }, [activeResourceTab]);

  const tempStatesPortal =
    tempStatesPanel && tempStatesSlot
      ? createPortal(tempStatesPanel, tempStatesSlot)
      : null;

  /*
    ⚠️ P5.8.D.2.C.2.B — même mécanisme pour le panneau Queries.

    ⚠️ P5.8.D.2.C.2.B.2 — une SEULE cible est montée à la fois (voir
    `portailActif` plus bas) : c'est l'invariant natif « un seul
    `BottomSidebar` », et cela évite que les deux panneaux poussent les mêmes
    ressources dans le `refTree` partagé.
  */
  const [queriesSlot, setQueriesSlot] = useState<HTMLElement | null>(null);
  /*
    ⚠️ P5.8.D.2.C.2.B.2 — la cible est cherchée À CHAQUE changement d'onglet.

    `studioPage` ne monte que la cible ACTIVE. Une recherche faite une seule
    fois au montage (`[]`) ne trouverait jamais la cible de l'autre onglet :
    le panneau Queries resterait vide (défaut mesuré : `panneauQueriesMonte`
    valant `false` après bascule). On dépend donc de `activeResourceTab`.
  */
  useEffect(() => {
    // ⚠️ Même réessai que pour les Temporary States (voir ci-dessus).
    let annule = false;
    let essais = 0;
    let timer: ReturnType<typeof setTimeout> | undefined;

    const chercher = () => {
      if (annule) return;
      const el = document.getElementById("gristblocks-queries-slot");
      if (el) {
        setQueriesSlot(el);
        return;
      }
      if (essais++ < 10) timer = setTimeout(chercher, 16);
    };
    chercher();

    return () => {
      annule = true;
      if (timer) clearTimeout(timer);
    };
  }, [activeResourceTab]);

  const queriesPortal =
    queriesPanel && queriesSlot ? createPortal(queriesPanel, queriesSlot) : null;

  /*
    ⚠️ P5.8.D.2.C.2.B.2 — on rend le panneau ACTIF SEUL.

    `studioPage` ne monte qu'une cible de portail à la fois (l'invariant natif
    « un seul BottomSidebar »). Le portail doit donc être CONDITIONNEL lui
    aussi : rendre les deux panneaux enverrait le panneau inactif vers un nœud
    absent du DOM.

    ⚠️ `activeResourceTab` vient du parent, qui seul connaît l'onglet courant.
  */
  const portailActif =
    activeResourceTab === "queries"
      ? queriesPortal
      : activeResourceTab === "tempStates"
        ? tempStatesPortal
        : // « writes » : aucun portail, le panneau est rendu hors providers.
          null;

  /**
   * ⚠️ P5.7.2 C1 — vues de QUERIES à monter, sous condition stricte.
   *
   * ## Pourquoi ce montage
   *
   * `RootView` monte les vues de queries (`rootComp.tsx:121-122`) ; c'est ce
   * montage qui déclenche leur exécution, via le `useEffect` de `QueryView`
   * (`queryComp.tsx:336-347`). Le Studio ne montant PAS `RootView`, aucune
   * query ne s'exécutait.
   *
   * On reproduit donc le geste NATIF — `getView()` rend `<View comp={…} />`,
   * un élément React (`simpleGenerators.tsx:116-118`) — sans monter le reste
   * de `RootView` (EditorView, AIHelperModal, routage).
   *
   * ## Ce qui garde ce montage
   *
   *   1. des QUERIES doivent être autorisées dans ce contexte ;
   *   2. seules celles dont le `compType` est dans `ALLOWED_QUERY_COMP_TYPES`
   *      sont montées — et ce filtre s'applique AVANT l'instanciation, pas au
   *      rendu ;
   *   3. `assertDslAllowed` a déjà refusé tout autre type à la construction.
   *
   * Aucun `display: none` n'est utilisé comme garde : la restriction est en
   * amont, sur la sélection des composants à monter.
   *
   * ## ⚠️ QUERIES ≠ EXPRESSIONS (régression corrigée)
   *
   * Ce montage dépendait de `isExperimentalExpressionsAllowed()` — donc de
   * l'activation des `{{…}}`. Or les deux capacités ont été DÉCOUPLÉES
   * (`allowQueriesIn` / `allowExpressionsIn`, P5.7.3.D2.A) : le garde accepte
   * parfaitement un DSL avec `queries` mais sans expressions.
   *
   * Conséquence du couplage résiduel : un widget SANS
   * `gbExperimentalExpressions=1` ne montait AUCUNE vue de Query. Sans
   * montage, pas d'`EXECUTE_QUERY` : `query.data` restait vide et
   * `{{ demoUsers.data[…] }}` ne résolvait rien.
   *
   * Le critère est désormais le même que celui du DSL, calculé par
   * `studioPage` : `widgetContext || experimental`.
   */
  const queryViews = useMemo(() => {
    const queriesAutorisees =
      isWidgetPilotEnabled() || isExperimentalExpressionsAllowed();
    if (!queriesAutorisees) return null;

    const all = root.children.queries.children;
    return Object.keys(all)
      .filter((key) => {
        const compType = all[key]?.children?.compType?.getView?.();
        return typeof compType === "string" && ALLOWED_QUERY_COMP_TYPES.has(compType);
      })
      .map((key) => <div key={key}>{all[key].getView()}</div>);
  }, [root]);

  return (
    <Provider store={reduxStore}>
      {/*
        ⚠️ P5.8.C.2.1 — `<App>` + `<GlobalInstances />` : dépendance native MANQUANTE.

        L'action native `message` (comps/controls/actionSelector/messageAction.tsx:25)
        exécute `messageInstance[props.level](...)`. Or `messageInstance`
        (lowcoder-design/src/components/GlobalInstances.tsx:7) est une variable de
        module NON INITIALISÉE : elle n'est renseignée que par `<GlobalInstances />`,
        qui appelle `App.useApp()`.

        Dans Lowcoder standard, ces deux éléments sont montés par le runner
        (`appView/AppView.tsx:104-105` : `<App><GlobalInstances />`). GristBlocks
        monte le MÊME moteur mais PAS ce wrapper : `messageInstance` restait donc
        `undefined`, et l'action levait
        « Cannot read properties of undefined (reading 'success') » — la lecture
        de `messageInstance["success"]` sur `undefined`.

        On restaure donc la dépendance NATIVE, à la MÊME place que le runner et
        avec les MÊMES composants. Aucun moteur de notification n'est créé :
        c'est `<App>` d'antd qui fournit l'instance, comme partout ailleurs.
      */}
      <App>
        <GlobalInstances />
        <ExternalEditorContext.Provider value={externalEditorValue}>
          <EditorStoreProvider store={editorStore}>
            <EditorPropertySectionProvider editorState={currentEditorState}>
              <ThemeContext.Provider value={themeContextValue}>
                <EditorContext.Provider value={currentEditorState}>
                {/*
                  P5.4.3 — placement de l'inspecteur.

                  L'inspecteur doit rester DANS les providers : il partage l'`EditorStore`
                  et l'`EditorState` du canvas, donc l'état de sélection. C'est la garantie
                  qu'aucun état parallèle n'existe.

                  Mais il doit s'afficher dans la colonne de GAUCHE, hors de ce composant.
                  On le téléporte donc par un portail React vers `#gristblocks-inspector-slot`,
                  monté par le parent. Le portail ne change que le LIEU de rendu, pas le
                  contexte : l'inspecteur reste bien dans les providers ci-dessus.
                */}
                {inspectorPortal}
              {portailActif}

                <div style={{ minWidth: 0 }}>
                  <div
                    id="gristblocks-studio-canvas"
                    style={{ minHeight: 220, padding: 16, background: "#fff" }}
                  >
                    {/*
                      P5.3.2.6 — surface de drag des composants.

                      `GridItem` enveloppe chaque item dans un `<div class="lowcoder-${compType}">`
                      sans style, tandis que son enfant direct reçoit `position: absolute`
                      via `setTransform` (layout/utils.ts:203-231). Un enfant en position
                      absolue ne contribue pas à la hauteur de son parent : le wrapper
                      mesure donc 0 px.

                      On le rend « positionné » pour que l'enfant absolu s'y accroche et
                      que le wrapper reste une cible de geste valide. Le sélecteur est
                      ancré sur `#gristblocks-studio-canvas` pour ne pas fuir hors du Studio.

                      Deux règles ont été RETIRÉES après expérimentation (P5.3.2.4/2.6) :

                      - `min-height: 50px` — imposait au wrapper une hauteur étrangère au
                        layout. Pendant un drag, l'item est remplacé par un `DragPlaceHolder`
                        (`height: 100%`, gridLayout.tsx:510-513) dont la hauteur est mesurée
                        par `autoHeight` puis écrite dans le DSL. La constante faussait cette
                        mesure et dégradait le placement (composants superposés pendant le
                        geste, séparés au relâchement).

                      - `> .react-draggable { top: 0; left: 0 }` — `setTransform` positionne
                        l'item par `transform: translate(...)` et ne définit jamais `top`/`left`.
                        Les forcer à 0 détachait l'item de sa position réelle : le Button se
                        retrouvait à `y:173` alors que son contenu s'affichait à `y:429`,
                        le rendant insaisissable.

                      Vérifié après retrait : Input ET Button déplaçables, placement côte à
                      côte correct, aucun chevauchement.

                      Sur les hauteurs (observations P5.3.2.8) : `autoHeight` ajuste la
                      hauteur d'un composant UNE SEULE FOIS, lors de son ajout au conteneur,
                      pour l'aligner sur sa hauteur réellement mesurée. Les dimensions
                      restent ensuite STABLES pendant les déplacements (0 écart constaté sur
                      21 relevés successifs). L'écart résiduel entre hauteur de grille et
                      hauteur de contenu est un artefact d'affichage, sans effet sur les
                      données persistées.
                    */}
                    <style>{`
                      #gristblocks-studio-canvas div[class^="lowcoder-"],
                      #gristblocks-studio-canvas div[class*=" lowcoder-"] {
                        position: relative;
                        display: block;
                      }
                    `}</style>
                    {/*
                      ⚠️ P5.7.2 C1 — le montage des Queries DOIT être DANS le
                      `Router`.

                      `QueryView` (`queryComp.tsx:326`) appelle
                      `useAppPathParam()` → `useParams()` de react-router. Monté
                      HORS du Router, le hook échoue :
                      `TypeError: Cannot read properties of undefined (reading 'match')`
                      et l'arbre React entier tombe (page blanche).

                      C'est le même emplacement que le runner natif : `RootView`
                      monte les queries à l'intérieur de son contexte de routage
                      (`rootComp.tsx:121-122`, sous le Router de l'application).

                      Le montage reste conditionné par `queryViews`
                      (mode expérimental + liste blanche des types).
                    */}
                    <Router history={history}>
                      {queryViews}
                      <Route path="*">{uiView}</Route>
                    </Router>
                  </div>
                </div>
                </EditorContext.Provider>
              </ThemeContext.Provider>
            </EditorPropertySectionProvider>
          </EditorStoreProvider>
        </ExternalEditorContext.Provider>
      </App>
    </Provider>
  );
}
