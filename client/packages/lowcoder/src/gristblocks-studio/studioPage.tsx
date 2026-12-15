/**
 * GristBlocks Studio — page autonome (P5.2.3)
 *
 * Premier Studio visuel : modifie le libellé d'un Input Lowcoder via les actions
 * internes et affiche immédiatement le résultat, hors Grist et sans serveur Lowcoder.
 *
 * Fonctionnalités :
 *   1. chargement d'un DSL minimal contenant un Input ;
 *   2. panneau de propriétés avec un champ « Libellé » ;
 *   3. modification de `label.text` par action Lowcoder (cf. P5.2.1 / P5.2.2) ;
 *   4. actualisation de l'aperçu depuis le composant Lowcoder modifié ;
 *   5. sérialisation du DSL complet par `toJsonValue()`.
 */
import { DslStore, emptyStudioDsl } from "./dslStore";
import { LowcoderPreview } from "./LowcoderPreview";
import { loadComps } from "comps";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createRoot } from "react-dom/client";
import { resolveDataSource, type GristBlocksRow, guardErrorToBarMessage, EditingCoordinator, isExperimentalExpressionsAllowed, isWidgetPilotEnabled, getLatestGristOptions, initGristHost, setEditOptionsHandler, readViewInterfaceId, saveViewInterfaceId, setInterfaceListProvider, subscribeOpenInterface, type PendingNavigation, type SavedState, deriveGuardCapabilities, isInterfaceDirty, isWidgetContext, parseDslForStore, pickStartupInterface, describeInterfaceProblem, loadInterfaces, nextAvailableName, type PersistedInterface, createInterface, deleteInterface, resetInterfacesWriteState, saveInterface, serializeLiveDsl, setDefaultInterface, setInterfacesTableConsent, type InterfacesWriteDocApi, type InterfaceWriteResult, exportInterfaceJson, importNameFromFileName, interfaceFileName, parseInterfaceImport, uniqueInterfaceName, EMPTY_WRITE_DRAFT, configToDraft, draftToConfig, type WriteDraft, listCompNamesWithValue, readCompValue, collectHostEventUsages, declaredRuleNames, setRuleNames, readSchemaCatalog, type SchemaCatalog, EMPTY_WRITE_CONFIG, getColumnType, primeColumnTypes, createGristWriteRunner, type WriteConfirmation, type WriteRunnerOutcome } from "@gristblocks/grist-bridge";
import type { DslGuardOptions } from "@gristblocks/grist-bridge";

import type { RootComp } from "comps/comps/rootComp";
import type { EditorState } from "comps/editorState";
// P5.3.3.2 — inspecteur NATIF de Lowcoder. On ne développe rien : ce composant
// lit la sélection native et appelle `getPropertyView()` du comp actif.
import NativePropertyView from "pages/editor/right/PropertyView";
// P5.4.3 — palette contrôlée (liste blanche Input/Button), briques natives.
import { StudioPalette } from "./StudioPalette";
// ⚠️ P6.A.5 — relais des `DslGuardError` vers la barre d'état (voir le module).
// ⚠️ P5.8.D.2.B — panneau NATIF des Temporary States (voir `TempStatesPanel.tsx`).
import { TempStatesPanel } from "./TempStatesPanel";
// ⚠️ P5.8.D.2.C.2.B — panneau NATIF des Queries (voir `QueriesPanel.tsx`).
import { QueriesPanel } from "./QueriesPanel";
// P5.6.8 / D2 — autocomplétion `#` dans le champ natif « Default Value » de l'Input.
import { pinCompletionSources } from "comps/controls/codeControl";
import { trans } from "i18n";
import { gristReferenceCompletionSource } from "./referenceCompletion";
// P5.6.8 / D3.1 — résolution `#` vers le canvas, et coordination de l'édition.
import { PILOT_RECORDS, PILOT_SCHEMA, resolveForDisplay } from "./resolutionPilot";
import { applyNonPersistedValue } from "./compValueAdapter";
import { TextInputEditingContext } from "comps/comps/textInputComp/textInputConstants";
// P5.6.8 / D3.2 — pilote d'expression native. Le mode est INACTIF par défaut.

export { isWidgetPilotEnabled };
import {
  connectGristToQueries,
  connectSelectionToTempState,
  reexecuteGristQueries,
} from "./gristSync";
// P5.7.5.C — bandeau, bascule Runtime / Studio, session d'interfaces.
// Le stockage reste celui validé en P5.7.5.A/B : aucun second système.
import InterfaceBar, { type BarMode } from "./interfaceBar";
import RuntimeBar from "./runtimeBar";




import { ConfirmDialog, type DialogSpec } from "./ConfirmDialog";
import WritePanel from "./WritePanel";

// ⚠️ P8 — écriture métier : exécuteur pur, schéma, runner et lecture des composants.

import type { DslStoreRuntime, HostEventSink } from "./dslStore";
import {
  deleteSelectedComponents,
  isEditableKeyTarget,
  selectedComponentNames,
} from "./componentDeletion";
import { StudioHistory } from "./studioHistory";

/**
 * ⚠️ P6.B — traduit un échec d'écriture en message de barre.
 * Les succès (`created`, `saved`, `deleted`, `default-set`) ne passent pas ici.
 */
function writeFailureMessage(result: InterfaceWriteResult): string {
  switch (result.status) {
    case "consent-required":
      return "Consentement requis pour créer la table : rien n'a été écrit.";
    case "consent-declined":
      return "Création refusée par la personne : rien n'a été écrit.";
    case "table-missing":
      return "La table des interfaces n'existe pas — passez par « Créer une interface ».";
    case "row-missing":
      return "L'interface n'existe plus dans le document : rechargement nécessaire.";
    case "access-error":
      return `Écriture impossible : ${result.detail}`;
    case "dsl-rejected":
      return `DSL refusé par la garde : ${result.message}`;
    case "actions-rejected":
      return `Règles d'écriture refusées : ${result.message}`;
    case "unexpected-response":
      return `Réponse inattendue de Grist : ${result.detail}`;
    case "conflict":
      return "L'interface a changé entre-temps.";
    default:
      return "Opération impossible.";
  }
}

/**
 * ⚠️ P6.B — baseline d'un store VIDE.
 *
 * Un store vide était suivi avec `savedState = null`, ce que
 * `isInterfaceDirty` interprète comme « contenu non enregistré » : après une
 * suppression (ou un abandon), **sélectionner une autre interface ouvrait donc
 * un dialogue « modifications non enregistrées » alors qu'il n'y avait rien à
 * enregistrer** (constat navigateur).
 *
 * On pose une baseline explicite : nom vide + sérialisation DU STORE vide.
 * ⚠️ Elle est calculée depuis l'instance (`toJsonValue()`), pas depuis
 * `JSON.stringify(emptyStudioDsl)` : la normalisation native peut changer
 * l'ordre des clés, ce qui rendrait la comparaison fausse.
 */
function blankSavedState(store: DslStore): SavedState {
  return { nom: "", dslJson: JSON.stringify(store.toJsonValue()), dateModif: null };
}

/**
 * P5.6.8 / D3.1 — activation EXPLICITE de la simulation d'enregistrements.
 *
 * Le Studio ne simule **jamais** de changement de données de sa propre
 * initiative : il faut le demander, par `?gbSimulateRecords=1`.
 *
 * Aucune interface n'est ajoutée — c'est un paramètre d'URL, comme
 * `mjMaxWidth` que Lowcoder utilise déjà (`util/hooks.ts:56-60`).
 */
export function isRecordSimulationEnabled(
  search: string = typeof window !== "undefined" ? window.location.search : ""
): boolean {
  return new URLSearchParams(search).get("gbSimulateRecords") === "1";
}

/** DSL minimal réexporté pour les tests et la documentation. */
export { emptyStudioDsl };

/**
 * ⚠️ P5.6.8 / D3.2 — DSL du PILOTE d'expression native.
 *
 * N'est utilisé QUE si le mode expérimental est explicitement activé
 * (`?gbExperimentalExpressions=1`, et pas de SDK Grist dans la page).
 *
 * Il contient :
 *   - un Button dont le texte porte une EXPRESSION native Lowcoder ;
 *   - un `tempState` nommé `User`, exposé au moteur par
 *     `RootComp.nameAndExposingInfo()` (`rootComp.tsx:266`).
 *
 * La syntaxe `User.value.name` est celle MESURÉE : `tempState` expose son
 * contrôle `value` (`NameConfig("value")`), d'où l'enveloppe `value`.
 *
 * `value` est une CHAÎNE JSON — forme sérialisée native de
 * `jsonValueStateControl`. Passer un objet produirait `"null"`.
 */
/**
 * P5.8.D.2.B — hauteur du panneau inférieur des Temporary States.
 *
 * ⚠️ POURQUOI UNE CONSTANTE
 *
 * Cette hauteur est utilisée à DEUX endroits qui doivent rester cohérents :
 *   1. la `<section>` qui porte le panneau (sa hauteur réelle) ;
 *   2. le budget de hauteur de la grille du Studio, qui doit lui LAISSER la
 *      place — sinon elle déborde et le panneau recouvre le bas du canvas.
 *
 * Les désynchroniser reproduirait exactement le recouvrement mesuré (173 px).
 */
const PANNEAU_BAS_H = 280;

export const PILOT_EXPRESSION_DSL = {
  ui: {
    layout: { pilotBtn: { i: "pilotBtn", x: 0, y: 0, w: 8, h: 5 } },
    items: {
      pilotBtn: {
        compType: "button",
        name: "pilotButton",
        comp: { text: "Hello {{ User.value.name }}." },
      },
    },
  },
  tempStates: [{ name: "User", value: JSON.stringify({ name: "Alice" }) }],
  settings: { title: "GristBlocks Studio", themeId: "default-theme-id" },
} as const;

/**
 * ⚠️ P5.7.2 C2 — DSL du PILOTE de Query native.
 *
 * Sélectionné par `?gbPilotQuery=1`, EN PLUS du mode expérimental. Il démontre
 * une chaîne DIFFÉRENTE de `PILOT_EXPRESSION_DSL` :
 *
 *   - le pilote D3.2 alimente l'expression par un `tempState` (état local) ;
 *   - celui-ci l'alimente par une **Query native** (`demoUsers`), dont
 *     l'exécution passe par `EXECUTE_QUERY` → `GristQuery` → `processResult`
 *     → `query.data`.
 *
 * La Query n'a AUCUNE configuration (`comp: {}`) : le type `grist` rend une
 * constante, sans accès Grist, réseau, stockage ou backend.
 */
export const PILOT_QUERY_DSL = {
  /*
    ⚠️ CANVAS VIDE — les composants initialisés ont été RETIRÉS.

    Le pilote ne monte plus aucun Button. La Query et le `tempState` restent
    déclarés, donc les deux flux (données, sélection) continuent d'être
    alimentés et restent vérifiables par inspection de l'arbre :

        query.data                    → les lignes de la section
        selectedRecord.value          → la ligne sélectionnée

    La preuve se lit dans ces états, plus à l'écran.
  */
  ui: { layout: {}, items: {} },
  /*
    ⚠️ P5.7.4.B — `selectedRecord` porte la SÉLECTION Grist, alimentée par
    `onRecord`. Le flux est indépendant de celui des données : un changement de
    sélection ne réexécute AUCUNE Query.

    ⚠️ `value` est une CHAÎNE JSON (convention D3.2, vérifiée par le garde).
  */
  tempStates: [{ name: "selectedRecord", value: JSON.stringify(null) }],
  queries: [
    {
      compType: "grist",
      name: "demoUsers",
      id: "pilotQuery",
      comp: {},
      triggerType: "automatic",
    },
  ],
  settings: { title: "GristBlocks Studio", themeId: "default-theme-id" },
} as const;

/**
 * ⚠️ P5.7.3.D2.A — DSL du pilote de Query SANS AUCUNE EXPRESSION.
 *
 * Destiné au widget Grist, où `{{…}}` reste INTERDIT (le SDK est présent, donc
 * `isExperimentalExpressionsAllowed` refuse — comportement voulu).
 *
 * Le canvas est délibérément VIDE : ce DSL ne sert pas à afficher quoi que ce
 * soit, mais à instancier la Query `grist` pour vérifier que le cycle natif
 * alimente `query.data`. La preuve se lit dans `query.data`, pas à l'écran.
 *
 * ⚠️ Aucune `{{…}}` ici, donc le garde l'accepte avec `allowQueriesIn` SEUL.
 * Les expressions ne sont pas activées pour autant.
 */
export const PILOT_QUERY_ONLY_DSL = {
  ui: { layout: {}, items: {} },
  /*
    ⚠️ PROVISOIRE — P5.7.4.B, MESURE UNIQUEMENT.

    Ce `tempState` sert à vérifier si son conteneur expose `executeMethod` —
    la voie d'écriture native. Il n'est PAS encore alimenté : aucune
    souscription `onRecord` n'est branchée dessus.

    À retirer ou à compléter une fois la voie d'écriture établie.
  */
  /*
    ⚠️ `value` est une CHAÎNE JSON, jamais un objet : c'est la convention
    établie en D3.2 et VÉRIFIÉE par le garde (`checkTempStates`). Un `null`
    littéral est refusé (« chaîne JSON attendue, reçu object »).
  */
  tempStates: [{ name: "selectedRecord", value: JSON.stringify(null) }],
  queries: [
    {
      compType: "grist",
      name: "demoUsers",
      id: "demoUsers",
      comp: {},
      triggerType: "automatic",
    },
  ],
  settings: { title: "GristBlocks Studio", themeId: "default-theme-id" },
} as const;

/**
 * Sélection du DSL du pilote de Query.
 *
 * Distinct du mode expérimental : celui-ci active l'évaluation d'expressions,
 * celui-là choisit QUELLE démonstration charger.
 */
/**
 * Vrai si la page est en contrat WIDGET — le DÉFAUT (décision P5.7.5.C).
 *
 * Le mode widget est le mode NORMAL : c'est `?demo=1` qui DÉCLARE le
 * standalone de démonstration, et l'exclut alors.
 *
 * ⚠️ Ce marqueur n'est PAS une frontière de sécurité : il autorise seulement
 * la présence de Queries, dont les types restent bornés par `querySchema.ts`.
 */
export function isQueryPilotEnabled(
  search: string = typeof window !== "undefined" ? window.location.search : ""
): boolean {
  return new URLSearchParams(search).get("gbPilotQuery") === "1";
}

/**
 * P5.3.3.2 — zone latérale d'inspection, adossée au `PropertyView` natif.
 *
 * Le composant natif fait déjà tout le travail (lecture de la sélection, résolution
 * du comp, rendu de l'inspecteur, multi-sélection, état vide). On se contente de
 * l'encadrer visuellement et de lui passer l'`uiComp` du `RootComp` courant.
 *
 * Il est rendu par `LowcoderPreview` À L'INTÉRIEUR de ses providers : il partage donc
 * l'`EditorStore` et l'`EditorState` du canvas. Aucun état de sélection parallèle.
 */
function NativeInspector({ root }: { root: RootComp }) {
  return (
    <div
      id="gristblocks-studio-inspector"
      style={{
        // P5.4.3 — colonne GAUCHE : largeur fixe et hauteur bornée par le viewport,
        // avec défilement INDÉPENDANT. Sans cette borne, l'inspecteur s'étire sur
        // toute la hauteur de son contenu (mesuré : 12 700 px avec un Input).
        width: "100%",
        // Borne en VIEWPORT : `height: 100%` ne se resout pas de facon fiable ici
        // (mesure : 12 700 px). L'inspecteur defile donc seul, dans sa colonne.
        maxHeight: "calc(100vh - 190px)",
        minHeight: 300,
        overflowY: "auto",
        boxSizing: "border-box",
        border: "1px solid #ddd",
        borderRadius: 8,
        background: "#fff",
      }}
    >
      <div
        style={{
          padding: "0 12px",
          height: 42,
          lineHeight: "42px",
          boxSizing: "border-box",
          borderBottom: "1px solid #eee",
          fontSize: 15,
          fontWeight: 600,
          color: "#333",
        }}
      >
        Propriétés
      </div>
      <NativePropertyView uiComp={root.children.ui} />
    </div>
  );
}

/**
 * ⚠️ P8 — texte du dialogue de confirmation d'écriture.
 *
 * Il montre ce qui sera écrit, jamais un JSON opaque : la personne doit pouvoir
 * refuser sur ce qu'elle lit. Les valeurs sont rendues de façon lisible, sans
 * sérialisation technique.
 */
function describeWrite(spec: WriteConfirmation): string {
  const valeur = (v: unknown): string => {
    if (v === null || v === undefined) return "(vide)";
    if (typeof v === "string") return `« ${v} »`;
    return String(v);
  };
  const lignes = Object.entries(spec.fields)
    .map(([column, v]) => `  • ${column} : ${valeur(v)}`)
    .join("\n");
  const cible =
    spec.operation === "create"
      ? `une NOUVELLE ligne dans « ${spec.table} »`
      : `la ligne ${spec.recordId ?? "?"} de « ${spec.table} »`;
  return `Écrire dans ${cible} ?\n\n${lignes}`;
}

/**
 * Construction du store — point UNIQUE, pour que le raccordement d'écriture ne
 * puisse pas être oublié sur un des (sept) chemins de création.
 */
function createStudioStore(
  dsl: unknown,
  options: DslGuardOptions | undefined,
  onHostEvent: HostEventSink
): DslStore {
  const runtime: DslStoreRuntime = { onHostEvent };
  return new DslStore(dsl, options, runtime);
}

function StudioPage() {
  const [ready, setReady] = useState(false);
  const [store, setStore] = useState<DslStore | null>(null);
  const [rows, setRows] = useState<GristBlocksRow[] | null>(null);
  // `revision` force un nouveau rendu après chaque action : le RootComp est immuable.
  const [revision, setRevision] = useState(0);

  // P5.6.8 — `EditorState` du canvas, publié par `LowcoderPreview`.
  //
  // La palette est rendue HORS des providers de l'aperçu : elle ne peut pas lire
  // `EditorContext`. On conserve donc l'instance RÉELLE du canvas (pas une copie)
  // pour lui transmettre `setDraggingCompType` — comme Lowcoder le fait par prop
  // (`editorView.tsx:453` → `UICompPanel`).
  const [canvasEditorState, setCanvasEditorState] = useState<EditorState | null>(null);
  /*
    ⚠️ P5.8.D.2.C.2.B — ressource affichée dans le panneau inférieur.

    Les deux panneaux (Temporary States, Queries) partagent la MÊME zone : on
    ne réserve donc AUCUNE hauteur supplémentaire, et on ne crée pas un second
    espace sous le canvas. C'est le placement validé en D.2.B qui est conservé.

    ⚠️ La sélection courante (`sortedBottomResName`) vit dans l'`EditorStore` et
    n'est PAS réinitialisée au changement d'onglet : passer d'un panneau à
    l'autre ne perd donc aucune modification.
  */
  const [resourceTab, setResourceTab] = useState<"tempStates" | "queries" | "writes">(
    "tempStates"
  );

  /*
    ⚠️ P8 / C2 — RÈGLES D'ÉCRITURE de l'interface courante.

    Elles sont éditées en BROUILLON (`WriteDraft`) et enregistrées avec
    l'interface, comme le DSL : un seul geste persiste les deux, et un seul
    indicateur « modifications non enregistrées » les couvre.

    `savedActionsJson` est la forme NORMALISÉE de ce qui est stocké
    (`JSON.stringify` de la config validée) : la comparaison avec le brouillon
    courant dit exactement s'il y a quelque chose à enregistrer.
  */
  const [writeDraft, setWriteDraft] = useState<WriteDraft>(EMPTY_WRITE_DRAFT);
  const [savedActionsJson, setSavedActionsJson] = useState<string>("{}");

  /** Configuration EFFECTIVE du brouillon : vide si le brouillon est invalide. */
  const liveWrite = useMemo(() => draftToConfig(writeDraft), [writeDraft]);
  const liveWriteConfig = liveWrite.ok ? liveWrite.config : EMPTY_WRITE_CONFIG;
  const liveWriteJson = liveWrite.ok ? liveWrite.json : null;

  /** Y a-t-il des règles non enregistrées ? */
  const writesDirty = liveWriteJson !== null && liveWriteJson !== savedActionsJson;

  // ---------------------------------------------------------------------
  // P5.7.5.C — bandeau et bascule Runtime / Studio.
  //
  // Démarrage systématique en RUNTIME : l'interface exécutée, sans palette ni
  // inspecteur. Le Studio (canvas + palette + inspecteur + commandes) est un
  // habillage du MÊME moteur : un seul `DslStore`, un seul `LowcoderPreview`.
  // ---------------------------------------------------------------------
  const [barMode, setBarMode] = useState<BarMode>("runtime");
  const [interfaces, setInterfaces] = useState<readonly PersistedInterface[]>([]);
  const [currentId, setCurrentId] = useState<number | null>(null);
  // Nom en ATTENTE (décision D1) : modifié localement, persisté par « Enregistrer ».
  const [pendingName, setPendingName] = useState<string>("");
  // Dernier état sauvegardé/chargé — baseline du suivi de modifications.
  const [savedState, setSavedState] = useState<SavedState | null>(null);
  const [barStatus, setBarStatus] = useState<{ message: string; isError: boolean } | null>(null);
  /*
    ⚠️ P6.B — conflit de sauvegarde.

    `forceNextSaveRef` porte le choix « Écraser » UNE fois : `saveCurrent` le
    consomme puis le remet à faux. `saveCurrentRef` permet au bouton du
    dialogue de relancer l'enregistrement sans créer une dépendance circulaire
    (une `useCallback` ne peut pas se référencer elle-même).
  */
  const forceNextSaveRef = useRef(false);
  const saveCurrentRef = useRef<() => Promise<boolean>>(async () => false);
  // Dialogue « modifications non enregistrées » (décision D3).
  const [confirm, setConfirm] = useState<{ message: string; pending: PendingNavigation } | null>(null);
  /** ⚠️ P6.B — dialogue générique (suppression, conflits). */
  const [dialog, setDialog] = useState<DialogSpec | null>(null);
  // Question de consentement (création de la table, P5.7.5.B fail-closed).
  const [consentResolver, setConsentResolver] = useState<((granted: boolean) => void) | null>(null);
  // Compteur de gestes de la personne (refus de consentement daté, cf. B).
  const gestureCountRef = useRef(0);

  const guardCapabilities = useMemo(() => deriveGuardCapabilities(), []);

  /**
   * API d'écriture/lecture du document, UNIQUEMENT en contexte widget.
   * Hors Grist (`canWrite` faux), le bandeau reste en état vide explicite.
   */
  const docApi = useMemo<InterfacesWriteDocApi | null>(() => {
    if (!isWidgetContext()) return null;
    const sdk = (window as unknown as { grist?: { docApi?: unknown } }).grist;
    if (!sdk || typeof sdk.docApi !== "object" || sdk.docApi === null) return null;
    return sdk.docApi as InterfacesWriteDocApi;
  }, []);

  /**
   * ⚠️ Host STABLE pour les abonnements Grist (`gristSync`).
   *
   * `onRecord`/`onRecords` ne se désabonnent JAMAIS et s'empilent : les
   * effets de connexion ne doivent donc dépendre NI du store NI de
   * l'interface. Les connecteurs lisent l'arbre VIVANT via `getRoot()` à
   * chaque notification — un changement d'interface est servi par la MÊME
   * souscription. Notifications asynchrones destinées à un ancien store :
   * elles trouvent l'arbre courant (ou l'arbre de secours vide) — aucun
   * dispatch ne peut atteindre un store remplacé.
   */
  const storeRef = useRef<DslStore | null>(null);
  storeRef.current = store;
  // Arbre de secours (store vide éphémère) tant qu'aucune interface n'est prête.
  const standbyRootRef = useRef<RootComp | null>(null);
  if (!standbyRootRef.current && store) {
    // Posé au premier store disponible, JAMAIS remplacé ensuite : les
    // notifications arrivant entre deux interfaces y trouvent un arbre sans
    // queries ni tempStates — un no-op sûr.
    standbyRootRef.current = store.getRoot();
  }
  const gristHostRef = useMemo(
    () => ({
      getRoot: () => {
        const live = storeRef.current?.getRoot();
        if (live) return live;
        return standbyRootRef.current as RootComp;
      },
    }),
    []
  );

  /*
    ⚠️ P8 / C2 — composants proposables dans une règle d'écriture : ceux qui
    portent un contrôle d'état `value`. La liste est relue à chaque révision
    (l'auteur ajoute un composant, puis le choisit).
  */
  const valueComponents = useMemo(
    () => (store ? listCompNamesWithValue(store.getRoot()) : []),
    [store, revision]
  );

  /*
    ⚠️ P8 — les noms de règles sont publiés pour l'INSPECTEUR des composants.

    L'action `triggerHostEvent` affiche une liste déroulante alimentée par ce
    pont : le nom n'est plus saisi deux fois. Le fournisseur lit le BROUILLON
    (et non le stockage), donc une règle en cours de création est immédiatement
    sélectionnable dans le composant.
  */
  /*
    ⚠️ La liste publiée est une VALEUR stable (mémorisée sur le brouillon) : le
    pont compare par identité, et l'inspecteur se re-rend quand elle change.
  */
  const declaredNames = useMemo(
    () => declaredRuleNames(writeDraft.events.map((event) => event.name)),
    [writeDraft]
  );
  useEffect(() => {
    setRuleNames(declaredNames);
    return () => setRuleNames([]);
  }, [declaredNames]);

  /*
    ⚠️ P8 — « qui déclenche quelle règle », relevé sur le DSL SÉRIALISÉ.

    On lit `toJsonValue()` (la forme persistée) plutôt que les comps vivants :
    c'est exactement ce qui sera relu au prochain chargement, donc le panneau
    décrit la réalité du document, pas l'état transitoire d'un composant.
  */
  /*
    ⚠️ P8 — CATALOGUE des tables/colonnes du document.

    Chargé une fois par instance d'API (cache interne à `schemaCatalog`), pour
    proposer des listes dans le panneau « Écriture ». Sans Grist, il reste
    `null` : le panneau retombe sur la saisie libre.
  */
  const [schemaCatalog, setSchemaCatalog] = useState<SchemaCatalog | null>(null);
  useEffect(() => {
    if (!docApi) {
      setSchemaCatalog(null);
      return;
    }
    let cancelled = false;
    void readSchemaCatalog(docApi)
      .then((catalog) => {
        if (!cancelled) setSchemaCatalog(catalog);
      })
      .catch(() => {
        // Un catalogue indisponible laisse simplement la saisie libre.
      });
    return () => {
      cancelled = true;
    };
  }, [docApi]);

  const hostEventUsages = useMemo(
    () => (store ? collectHostEventUsages(store.toJsonValue()) : []),
    [store, revision]
  );

  // DSL vivant sérialisé — baseline du suivi de modifications (décision D1).
  const currentDslJson = useMemo(
    () => (store ? JSON.stringify(store.toJsonValue()) : null),
    [store, revision]
  );
  /*
    ⚠️ P5.7.5.C — le suivi de modifications ne s'applique QU'À UNE interface
    enregistrable. En standalone (aucun stockage, aucune écriture), il n'y a
    rien de « non enregistré » : le dialogue « modifications non enregistrées »
    ne doit jamais apparaître au simple retour Runtime, et « Abandonner »
    n'a pas d'objet. Sans ce garde, un store vide éphémère paraissait sale
    dès le démarrage (constat navigateur : dialogue dès le premier retour
    Runtime en standalone).
  */
  /*
    ⚠️ P6.B — « sale » dans l'état VIDE (aucune interface courante).

    Le store vide est éphémère. Le comparer à une baseline sérialisée ne tient
    pas : la normalisation native du comp racine peut ajouter des clés APRÈS
    `prime()` (hooks, queries par défaut), ce qui rend la chaîne différente de
    celle capturée au montage. Constat navigateur : après une suppression (ou un
    abandon), sélectionner une interface ouvrait un dialogue « modifications non
    enregistrées » alors qu'il n'y avait rien à enregistrer.

    Règle robuste : l'état vide n'est « sale » que si la personne y a AJOUTÉ
    des composants (`ui.items` non vide) — c'est du contenu qu'une navigation
    détruirait.
  */
  const blankHasEdits = useMemo(() => {
    if (currentId != null || !store) return false;
    const value = store.toJsonValue() as { ui?: { items?: Record<string, unknown> } };
    const items = value.ui && value.ui.items ? value.ui.items : {};
    return Object.keys(items).length > 0;
    // ⚠️ `revision` : le canvas mute le store sans changer sa référence.
  }, [store, revision, currentId]);

  /*
    ⚠️ P8 / C2 — le suivi de modifications couvre AUSSI les règles d'écriture :
    changer une colonne écrite sans toucher au DSL doit empêcher de changer
    d'interface sans enregistrer.
  */
  const dslDirty =
    currentId != null
      ? isInterfaceDirty({ nom: pendingName, dslJson: currentDslJson }, savedState)
      : blankHasEdits;
  const dirty =
    docApi != null &&
    (currentId != null
      ? dslDirty || writesDirty
      : blankHasEdits || writeDraft.events.length > 0);
  const currentInterface = interfaces.find((i) => i.id === currentId) ?? null;

  const setBarError = (message: string) => setBarStatus({ message, isError: true });
  const setBarInfo = (message: string) => setBarStatus({ message, isError: false });

  /*
    ⚠️ P8 — ÉCRITURE MÉTIER : raccordement runtime.

    ## La chaîne

        composant `button.onEvent.click`
          └ action `triggerHostEvent` (nom)
             └ DslStore.dispatch  ── interception, RIEN n'est réduit ──┐
                                                                       ▼
                                       writeRunner.handle(nom)
                                         1. règles de l'INTERFACE COURANTE
                                         2. ligne cible (sélection Grist)
                                         3. prepareWrite (pur)
                                         4. verrou anti-double-clic
                                         5. confirmation (dialogue)
                                         6. applyUserActions → Grist

    ## ⚠️ Tout est lu à l'instant du clic, jamais capturé

    - `interfacesRef` / `currentIdRef` : la règle appliquée est celle de
      l'interface AFFICHÉE au moment du clic, pas celle du rendu initial ;
    - `docApiRef` : le SDK est lu à l'appel (il peut disparaître) ;
    - `gristHostRef` : l'arbre vivant, y compris après un changement d'interface.

    ## ⚠️ Une configuration illisible n'écrit RIEN — mais ne bloque pas l'interface

    `actionsProblem` non nul ⇒ configuration vide ⇒ tout événement est un refus
    explicite. L'auteur garde la main pour corriger (cf. `interfacesStore`).
  */
  const interfacesRef = useRef(interfaces);
  interfacesRef.current = interfaces;
  const currentIdRef = useRef(currentId);
  currentIdRef.current = currentId;
  const docApiRef = useRef(docApi);
  docApiRef.current = docApi;
  /** Règles du brouillon courant, lues au clic (jamais capturées). */
  const liveWriteConfigRef = useRef(liveWriteConfig);
  liveWriteConfigRef.current = liveWriteConfig;

  /** Promesse de confirmation en attente, résolue par les boutons du dialogue. */
  const writeConfirmResolver = useRef<((ok: boolean) => void) | null>(null);

  const askWriteConfirmation = useCallback(
    (spec: WriteConfirmation): Promise<boolean> =>
      new Promise<boolean>((resolve) => {
        const answer = (accepted: boolean) => {
          writeConfirmResolver.current = null;
          setDialog(null);
          resolve(accepted);
        };
        writeConfirmResolver.current = resolve;
        setDialog({
          message: describeWrite(spec),
          buttons: [
            {
              label: "Écrire",
              testId: "gristblocks-write-confirm",
              danger: true,
              onClick: () => answer(true),
            },
            {
              label: "Annuler",
              testId: "gristblocks-write-cancel",
              onClick: () => answer(false),
            },
          ],
        });
      }),
    []
  );

  const writeRunner = useMemo(
    () =>
      createGristWriteRunner({
        /*
          ⚠️ Les règles appliquées sont celles du BROUILLON VIVANT, pas celles
          du stockage : l'auteur peut essayer avant d'enregistrer, exactement
          comme il manipule le DSL vivant dans le canvas. Un brouillon invalide
          donne une configuration vide — donc un refus explicite au clic,
          jamais une écriture partielle.
        */
        getConfig: () => liveWriteConfigRef.current,
        getRoot: () => gristHostRef.getRoot(),
        docApi: {
          applyUserActions: (actions) => {
            const api = docApiRef.current;
            if (!api) return Promise.reject(new Error("API Grist indisponible (hors widget)"));
            return api.applyUserActions(actions);
          },
        },
        confirm: (spec) => askWriteConfirmation(spec),
        onOutcome: (outcome: WriteRunnerOutcome) => {
          switch (outcome.status) {
            case "ok":
              setBarInfo(`Écriture enregistrée dans « ${outcome.table} ».`);
              break;
            case "cancelled":
              setBarInfo("Écriture annulée.");
              break;
            case "refused":
            case "failed":
              setBarError(outcome.message);
              break;
          }
        },
        // ⚠️ Après une écriture, on rafraîchit par le MÊME chemin qu'un
        // changement de données Grist : une seule voie à maintenir.
        onWritten: () => {
          reexecuteGristQueries(gristHostRef);
        },
        columnType: (table, column) => {
          const api = docApiRef.current;
          return api ? getColumnType(api, table, column) : undefined;
        },
      }),
    [askWriteConfirmation, gristHostRef]
  );

  /**
   * Sink passé au store : une fonction STABLE, qui lit le runner courant.
   * Le store est recréé à chaque interface ; le runner, lui, est unique.
   */
  const hostEventSink = useCallback(
    (name: string) => {
      void writeRunner.handle(name);
    },
    [writeRunner]
  );

  /*
    Typage des colonnes : préchauffé une fois par instance d'API. Sans lui, la
    coercition laisse passer les valeurs telles quelles (jamais de conversion
    devinée) — l'écriture reste correcte, seulement moins stricte.
  */
  useEffect(() => {
    if (!docApi) return;
    void primeColumnTypes(docApi).catch(() => false);
  }, [docApi]);

  /*
    ⚠️ P6.A.5 — RELAIS DES REFUS DU GARDE.

    ## Le défaut corrigé

    Un dépôt refusé lève une `DslGuardError` dans le gestionnaire natif
    (`containerView.onDrop` → `dispatch` → `DslStore.applyAction`). L'erreur
    remonte jusqu'à `window` et n'apparaît QUE dans la console : la barre
    d'état reste vide, et l'utilisateur voit un drag qui « ne fait rien ».

    ## Ce que fait cet effet — et ce qu'il ne fait PAS

    Il ÉCOUTE `error` et `unhandledrejection`, filtre les erreurs du garde
    (`isGuardError`, forme instance OU chaîne) et les affiche dans la barre.

    ⚠️ Il ne capture PAS l'erreur : elle continue de remonter, le dispatch
    natif continue de rejeter ses promesses. On ajoute un affichage, pas une
    absorption — l'invariant « le garde refuse avant d'évaluer » est intact.

    ⚠️ Les erreurs non liées au garde sont ignorées : la barre ne doit pas
    devenir un journal d'erreurs applicatives.
  */
  useEffect(() => {
    const relay = (reason: unknown) => {
      const message = guardErrorToBarMessage(reason);
      if (message) setBarStatus({ message, isError: true });
    };
    const onError = (event: ErrorEvent) => relay(event.error ?? event.message);
    const onRejection = (event: PromiseRejectionEvent) => relay(event.reason);
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRejection);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRejection);
    };
  }, []);

  /**
   * Charge une interface stockée : garde (interfaceSession) → `new DslStore`
   * (qui revalide) → `prime()`. En cas de refus : message d'erreur explicite
   * et l'interface courante est CONSERVÉE — le DSL stocké n'est jamais
   * écrasé (contrainte 8 du lot).
   */
  const loadInterfaceIntoStore = useCallback(
    async (target: PersistedInterface): Promise<boolean> => {
      const parsed = parseDslForStore(target.dsl, guardCapabilities);
      if (!parsed.ok) {
        setBarError(`Interface « ${target.nom} » refusée par la garde : ${parsed.message}`);
        return false;
      }
      try {
        const next = createStudioStore(parsed.value, guardCapabilities, hostEventSink);
        await next.prime();
        setStore(next);
        setCurrentId(target.id);
        setPendingName(target.nom);
        setSavedState({ nom: target.nom, dslJson: target.dsl, dateModif: target.dateModif });
        // Règles de CETTE interface — jamais celles de la précédente.
        setWriteDraft(configToDraft(target.actions));
        setSavedActionsJson(JSON.stringify(target.actions));
        /*
          ⚠️ Aucun message de confirmation au chargement.

          « Interface « X » chargée. » s'affichait à CHAQUE navigation — du
          bruit dans la barre, à côté de la bascule. L'interface courante est
          déjà visible dans le sélecteur : le message n'apprenait rien.

          Les ERREURS de chargement, elles, restent affichées : elles
          informent d'un échec que rien d'autre ne signalerait.
        */
        setBarStatus(null);
        return true;
      } catch (error) {
        setBarError(
          `Interface « ${target.nom} » refusée : ${error instanceof Error ? error.message : String(error)}`
        );
        return false;
      }
    },
    [guardCapabilities, hostEventSink]
  );

  /** Relit la liste des interfaces ; rend la liste (même en cas d'échec : l'ancienne). */
  const refreshInterfaces = useCallback(async (): Promise<readonly PersistedInterface[]> => {
    if (!docApi) return interfaces;
    try {
      const read = await loadInterfaces(docApi, { guardOptions: guardCapabilities });
      if (read.status === "ok") {
        setInterfaces(read.interfaces);
        return read.interfaces;
      }
      if (read.status === "empty" || read.status === "table-missing") {
        setInterfaces([]);
        return [];
      }
      setBarError(`Lecture des interfaces impossible : ${read.detail}`);
      return interfaces;
    } catch (error) {
      setBarError(`Lecture des interfaces impossible : ${error instanceof Error ? error.message : String(error)}`);
      return interfaces;
    }
  }, [docApi, guardCapabilities, interfaces, hostEventSink]);

  /**
   * Sélection d'une interface, protégée (contrainte 9) : modifications non
   * enregistrées → dialogue « Enregistrer / Abandonner / Annuler ».
   */
  const requestSelectInterface = (id: number) => {
    if (id === currentId) return;
    const target = interfaces.find((i) => i.id === id);
    if (!target) return;
    // ⚠️ P7.32 — en RUNTIME (widget déployé), pas de dialogue possible : on
    // change d'interface sans demander (rien n'est éditable).
    const mustConfirm = dirty && barMode === "studio";
    if (mustConfirm) {
      setConfirm({
        message: `Des modifications de « ${pendingName || "l'interface"} » ne sont pas enregistrées. Que faire avant de changer d'interface ?`,
        pending: { kind: "switch", interfaceId: id },
      });
      return;
    }
    void loadInterfaceIntoStore(target);
  };

  /*
    ⚠️ P7.32 — navigation entre interfaces depuis le composant `navigation`.
    La liste est exposée aux items (contrôle déroulant) ; un clic publie
    `gristblocks:open-interface`, traité par la sélection PROTÉGÉE ci-dessus
    (dialogue si modifications non enregistrées).
  */
  const requestSelectInterfaceRef = useRef(requestSelectInterface);
  requestSelectInterfaceRef.current = requestSelectInterface;

  useEffect(() => {
    setInterfaceListProvider(() => interfaces);
    return () => setInterfaceListProvider(null);
  }, [interfaces]);

  useEffect(
    () => subscribeOpenInterface((id) => requestSelectInterfaceRef.current(id)),
    []
  );

  /*
    ⚠️ P7.17 — OPTIONS DE VUE : `onOptions` est appelé par Grist au `ready()`
    et à chaque changement d'options. C'est le canal FIABLE pour appliquer
    l'interface mémorisée pour cette vue : au montage, `getOption` peut être
    appelé trop tôt (RPC pas encore prête) et échouer.
  */
  /*
    ⚠️ P7.18 — « Open configuration » de Grist ouvre le Studio. Le handler est
    posé après montage (ready() est appelé avant) ; on passe par une ref pour
    ne pas recréer l'abonnement à chaque rendu.
  */
  const requestModeRef = useRef<(mode: BarMode) => void>(() => undefined);
  useEffect(() => {
    setEditOptionsHandler(() => requestModeRef.current("studio"));
    return () => setEditOptionsHandler(null);
  }, []);
  useEffect(() => {
    requestModeRef.current = requestModeChange;
  });

  const requestSelectRef = useRef(requestSelectInterface);
  useEffect(() => {
    requestSelectRef.current = requestSelectInterface;
  });
  useEffect(() => {
    const grist = (window as unknown as { grist?: { onOptions?: (cb: (options: unknown) => void) => void } }).grist;
    if (typeof grist?.onOptions !== "function") return;
    grist.onOptions((options) => {
      const id = Number((options as { gbInterfaceId?: unknown } | null)?.gbInterfaceId);
      if (!Number.isInteger(id) || id <= 0) return;
      requestSelectRef.current(id);
    });
  }, []);

  /** Bascule de mode : le retour au Runtime est protégé lui aussi (contrainte 9). */
  const requestModeChange = (mode: BarMode) => {
    if (mode === barMode) return;
    if (mode === "runtime" && dirty) {
      setConfirm({
        message: `Des modifications de « ${pendingName || "l'interface"} » ne sont pas enregistrées. Que faire avant de revenir au Runtime ?`,
        pending: { kind: "runtime" },
      });
      return;
    }
    setBarMode(mode);
  };

  /**
   * Sauvegarde explicite (contrainte 12) — le mécanisme validé en P5.7.5.B.
   * Sérialisation : `serializeLiveDsl` = `toJsonValue()` du DslStore VIVANT,
   * garde appliquée avant toute écriture. Rend vrai si l'enregistrement a
   * réussi (une navigation différée peut alors partir — décision D3).
   */
  const saveCurrent = useCallback(async (): Promise<boolean> => {
    if (!docApi || !store) {
      setBarError("Hors document Grist : rien à enregistrer.");
      return false;
    }
    // ⚠️ P6.B — « Écraser » : le drapeau ne vaut que pour CETTE tentative.
    const force = forceNextSaveRef.current;
    forceNextSaveRef.current = false;
    let dslJson: string;
    try {
      dslJson = serializeLiveDsl(store, guardCapabilities);
    } catch (error) {
      setBarError(`DSL refusé par la garde : ${error instanceof Error ? error.message : String(error)}`);
      return false;
    }
    /*
      ⚠️ P8 / C2 — les règles d'écriture doivent être VALIDES pour enregistrer.

      Un brouillon invalide n'est ni « réparé » ni partiellement écrit : on
      refuse, avec le message du SCHÉMA (le même que le panneau affiche). C'est
      l'exigence déjà appliquée au DSL.
    */
    if (!liveWrite.ok) {
      setBarError(`Règles d'écriture invalides : ${liveWrite.message} (${liveWrite.path})`);
      return false;
    }

    const nom = pendingName.trim() || "Interface";
    const input = {
      nom,
      dslJson,
      // Première création : elle devient l'interface par défaut du document.
      estParDefaut: currentInterface?.estParDefaut ?? interfaces.length === 0,
      /*
        ⚠️ Clé OMISE quand rien n'a changé côté écriture : Grist conserve la
        valeur stockée. Une interface qui n'a jamais touché aux règles ne
        reçoit donc pas la colonne `Actions` au moment d'enregistrer.
      */
      ...(writesDirty ? { actionsJson: liveWrite.json } : {}),
    };
    const result =
      currentId != null
        ? await saveInterface(docApi, currentId, input, {
            guardOptions: guardCapabilities,
            // ⚠️ P6.B — date lue au chargement / après le dernier save.
            expectedDateModif: savedState?.dateModif ?? undefined,
            force,
          })
        : await createInterface(docApi, input, { guardOptions: guardCapabilities });
    switch (result.status) {
      case "created":
      case "saved": {
        setSavedState({ nom, dslJson, dateModif: result.dateModif });
        // Baseline des règles : « plus rien à enregistrer » côté écriture.
        setSavedActionsJson(liveWrite.json);
        if (result.status === "created") setCurrentId(result.id);
        setBarInfo(`Enregistré (${nom}).`);
        await refreshInterfaces();
        return true;
      }
      case "consent-required":
        setBarError("Consentement requis pour créer la table : rien n'a été écrit.");
        return false;
      case "consent-declined":
        setBarError("Création refusée par la personne : rien n'a été écrit.");
        return false;
      case "table-missing":
        setBarError("La table des interfaces n'existe pas — passez par « Créer une interface ».");
        return false;
      case "row-missing":
        setBarError("L'interface n'existe plus dans le document : rechargement nécessaire.");
        return false;
      case "access-error":
        setBarError(`Écriture impossible : ${result.detail}`);
        return false;
      case "dsl-rejected":
        setBarError(`DSL refusé par la garde : ${result.message}`);
        return false;
      case "unexpected-response":
        setBarError(`Réponse inattendue de Grist : ${result.detail}`);
        return false;
      case "conflict": {
        /*
          ⚠️ P6.B — CONFLIT : rien n'a été écrit. La personne choisit.

          - « Écraser » : force le prochain `saveCurrent` (le drapeau est lu au
            début de l'appel) ;
          - « Recharger » : abandonne les modifications locales et relit la
            ligne stockée ;
          - « Annuler » : laisse le travail local intact, rien n'est écrit.
        */
        const target = interfaces.find((item) => item.id === currentId) ?? null;
        setBarError("L'interface a changé dans Grist : rien n'a été écrit.");
        setDialog({
          message: `L'interface « ${nom} » a été modifiée dans Grist depuis votre chargement (autre onglet ou autre personne). Écraser vos modifications, ou recharger la version stockée ?`,
          buttons: [
            {
              label: "Écraser",
              danger: true,
              testId: "gristblocks-conflict-overwrite",
              onClick: () => {
                setDialog(null);
                forceNextSaveRef.current = true;
                void saveCurrentRef.current();
              },
            },
            {
              label: "Recharger",
              testId: "gristblocks-conflict-reload",
              onClick: () => {
                setDialog(null);
                if (target) void loadInterfaceIntoStore(target);
              },
            },
            {
              label: "Annuler",
              testId: "gristblocks-conflict-cancel",
              onClick: () => setDialog(null),
            },
          ],
        });
        return false;
      }
      default:
        return false;
    }
  }, [
    docApi,
    store,
    guardCapabilities,
    pendingName,
    currentInterface,
    currentId,
    interfaces,
    refreshInterfaces,
    savedState,
    loadInterfaceIntoStore,
    liveWrite,
    writesDirty,
  ]);
  // ⚠️ P6.B — permet au dialogue de conflit de relancer l'enregistrement.
  saveCurrentRef.current = saveCurrent;

  /**
   * « Abandonner » : recharger l'interface stockée, perdre les modifications locales.
   */
  const discardChanges = (pending: PendingNavigation) => {
    if (pending.kind === "switch") {
      const target = interfaces.find((i) => i.id === pending.interfaceId);
      if (target) void loadInterfaceIntoStore(target);
      return;
    }
    const current = interfaces.find((i) => i.id === currentId);
    if (current) {
      void loadInterfaceIntoStore(current);
      return;
    }
    /*
      ⚠️ P5.7.5.C — interface créée à l'écran mais jamais enregistrée : retour
      au vide explicite. Le store n'est JAMAIS mis à `null` : le rendu affiche
      « Chargement du Studio… » tant que `store` est nul, et l'effet de
      démarrage ne se rejoue pas — `setStore(null)` figeait donc la page pour
      toujours (constat navigateur). On reconstruit un store vide éphémère.
    */
    const blank = createStudioStore(emptyStudioDsl, guardCapabilities, hostEventSink);
    void blank.prime().then(() => {
      setStore(blank);
      setCurrentId(null);
      setPendingName("");
      setSavedState(blankSavedState(blank));
      setWriteDraft(EMPTY_WRITE_DRAFT);
      setSavedActionsJson("{}");
      setBarInfo("Modifications abandonnées.");
    });
  };

  /** « Enregistrer » du dialogue : sauvegarder, puis partir SEULEMENT si réussi (D3). */
  const handleConfirmSave = async () => {
    const pending = confirm?.pending ?? null;
    setConfirm(null);
    const saved = await saveCurrent();
    if (!saved || !pending) return;
    if (pending.kind === "runtime") {
      setBarMode("runtime");
      return;
    }
    const target = interfaces.find((i) => i.id === pending.interfaceId);
    if (target) await loadInterfaceIntoStore(target);
  };

  const handleConfirmDiscard = () => {
    const pending = confirm?.pending ?? null;
    setConfirm(null);
    if (pending) discardChanges(pending);
  };

  /**
   * Décision D2 — première interface : action explicite → consentement (B) →
   * `createInterface` avec un DSL initial valide → sélection + passage en
   * Studio. En cas d'échec : statut explicite, AUCUN modèle fictivement
   * enregistré, l'écran reste à l'état vide.
   */
  const handleCreateInterface = useCallback(async () => {
    if (!docApi) return;
    // ⚠️ Un nom LIBRE : sans cela, deux créations produisaient deux
    // « Interface 1 » indistinguables dans le sélecteur.
    const initialNom = nextAvailableName(interfaces);
    const initialJson = JSON.stringify(emptyStudioDsl);
    const result = await createInterface(
      docApi,
      { nom: initialNom, dslJson: initialJson, estParDefaut: true },
      { guardOptions: guardCapabilities }
    );
    if (result.status !== "created") {
      const messages: Record<string, string> = {
        "consent-required": "Consentement requis : la table n'a pas été créée.",
        "consent-declined": "Création refusée : la table n'a pas été créée.",
        "access-error": `Création impossible : ${"detail" in result ? result.detail : ""}`,
        "dsl-rejected": `DSL initial refusé par la garde : ${"message" in result ? result.message : ""}`,
        "unexpected-response": `Réponse inattendue de Grist : ${"detail" in result ? result.detail : ""}`,
      };
      setBarError(messages[result.status] ?? "Création impossible.");
      return;
    }
    /*
      ⚠️ Aucun message de confirmation à la création, pour la même raison :
      la nouvelle interface apparaît dans le sélecteur et devient courante.
    */
    setBarStatus(null);
    await refreshInterfaces();
    const parsed = parseDslForStore(initialJson, guardCapabilities);
    if (!parsed.ok) {
      setBarError(`DSL initial refusé par la garde : ${parsed.message}`);
      return;
    }
    const next = createStudioStore(parsed.value, guardCapabilities, hostEventSink);
    await next.prime();
    setStore(next);
    setCurrentId(result.id);
    setPendingName(initialNom);
    setSavedState({ nom: initialNom, dslJson: initialJson, dateModif: result.dateModif });
    setBarMode("studio");
    // ⚠️ `interfaces` est une DÉPENDANCE : le nom proposé dépend de la liste
    // courante. Sans elle, la closure figerait la liste du premier rendu et
    // proposerait toujours le même nom.
  }, [docApi, guardCapabilities, refreshInterfaces, interfaces, hostEventSink]);

  /**
   * ⚠️ P6.B — revient à un store VIDE explicite (jamais `null`).
   *
   * Utilisé après la suppression de l'interface courante : le rendu affiche
   * « Chargement du Studio… » tant que `store` est nul, et l'effet de démarrage
   * ne se rejoue pas. On reconstruit donc un store éphémère, comme
   * `discardChanges` le fait déjà.
   */
  const resetToBlank = useCallback(
    async (message?: string) => {
      const blank = createStudioStore(emptyStudioDsl, guardCapabilities, hostEventSink);
      await blank.prime();
      setStore(blank);
      setCurrentId(null);
      setPendingName("");
      setSavedState(blankSavedState(blank));
      setWriteDraft(EMPTY_WRITE_DRAFT);
      setSavedActionsJson("{}");
      if (message) setBarInfo(message);
    },
    [guardCapabilities, hostEventSink]
  );

  /**
   * ⚠️ P6.B — supprime l'interface courante (une ligne), après confirmation.
   *
   * ⚠️ Le dialogue est construit AVANT l'écriture : la personne voit le nom
   * exact de ce qu'elle détruit. Si l'interface courante disparaît, on repart
   * sur le vide explicite (aucune promotion silencieuse d'une autre interface).
   */
  const performDelete = useCallback(
    async (target: PersistedInterface) => {
      if (!docApi) return;
      const result = await deleteInterface(docApi, target.id);
      if (result.status !== "deleted") {
        setBarError(writeFailureMessage(result));
        return;
      }
      await refreshInterfaces();
      if (currentId === target.id) {
        await resetToBlank(`Interface « ${target.nom} » supprimée.`);
      } else {
        setBarInfo(`Interface « ${target.nom} » supprimée.`);
      }
    },
    [docApi, currentId, refreshInterfaces, resetToBlank]
  );

  const handleDelete = useCallback(() => {
    if (!currentInterface) return;
    const target = currentInterface;
    setDialog({
      message: `Supprimer définitivement l'interface « ${target.nom} » ? Cette action est irréversible.`,
      buttons: [
        {
          label: "Supprimer",
          danger: true,
          testId: "gristblocks-confirm-delete",
          onClick: () => {
            setDialog(null);
            void performDelete(target);
          },
        },
        {
          label: "Annuler",
          testId: "gristblocks-confirm-cancel",
          onClick: () => setDialog(null),
        },
      ],
    });
  }, [currentInterface, performDelete]);

  /** ⚠️ P6.B — « modèle par défaut » : une seule ligne étoilée, dans un seul lot. */
  /** ⚠️ P7.17 — mémorise l'interface courante pour cette vue Grist. */
  const handleBindView = useCallback(async () => {
    if (currentId == null) {
      setBarError("Aucune interface sélectionnée.");
      return;
    }
    const ok = await saveViewInterfaceId(currentId);
    if (ok) {
      setBarInfo(`Vue Grist liée à « ${currentInterface?.nom ?? "interface"} ».`);
    } else {
      setBarError("Options de widget indisponibles (hors Grist).");
    }
  }, [currentId, currentInterface]);

  const handleSetDefault = useCallback(async () => {
    if (!docApi || currentId == null) return;
    const result = await setDefaultInterface(docApi, currentId);
    if (result.status !== "default-set") {
      setBarError(writeFailureMessage(result));
      return;
    }
    await refreshInterfaces();
    setBarInfo(`« ${pendingName || "L'interface"} » est le modèle par défaut.`);
  }, [docApi, currentId, pendingName, refreshInterfaces]);

  /**
   * ⚠️ P6.B — duplication : copie l'état VIVANT (y compris les modifications
   * non enregistrées — c'est ce que la personne voit), sous un nom unique.
   * La nouvelle ligne est écrite immédiatement via `createInterface`.
   */
  const handleDuplicate = useCallback(async () => {
    if (!docApi || !store) return;
    let dslJson: string;
    try {
      dslJson = serializeLiveDsl(store, guardCapabilities);
    } catch (error) {
      setBarError(
        `Duplication impossible, DSL refusé : ${error instanceof Error ? error.message : String(error)}`
      );
      return;
    }
    const base = `${(pendingName || "Interface").trim() || "Interface"} (copie)`;
    const nom = uniqueInterfaceName(base, interfaces.map((item) => item.nom));
    const result = await createInterface(
      docApi,
      { nom, dslJson, estParDefaut: false },
      { guardOptions: guardCapabilities }
    );
    if (result.status !== "created") {
      setBarError(writeFailureMessage(result));
      return;
    }
    const list = await refreshInterfaces();
    const created = list.find((item) => item.id === result.id);
    if (created) await loadInterfaceIntoStore(created);
    setBarInfo(`Interface « ${nom} » dupliquée.`);
  }, [
    docApi,
    store,
    guardCapabilities,
    pendingName,
    interfaces,
    refreshInterfaces,
    loadInterfaceIntoStore,
  ]);

  /** ⚠️ P6.B — exporte l'interface courante (état vivant) en fichier JSON. */
  const handleExport = useCallback(() => {
    if (!store) return;
    const nom = pendingName || "Interface";
    try {
      const dslJson = serializeLiveDsl(store, guardCapabilities);
      /*
        ⚠️ P8 — les règles d'écriture font partie de l'interface : les omettre
        à l'export les perdrait au prochain import. `currentInterface` porte la
        config VALIDÉE (lue depuis la colonne `Actions`).
      */
      const text = exportInterfaceJson(
        nom,
        JSON.parse(dslJson),
        currentInterface?.actions
      );
      const blob = new Blob([text], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = interfaceFileName(nom);
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      // Libération différée : certains navigateurs lisent l'URL après le clic.
      setTimeout(() => URL.revokeObjectURL(url), 0);
      setBarInfo(`Export de « ${nom} ».`);
    } catch (error) {
      setBarError(
        `Export impossible : ${error instanceof Error ? error.message : String(error)}`
      );
    }
  }, [store, guardCapabilities, pendingName, currentInterface]);

  /**
   * ⚠️ P6.B — import : le fichier est un contenu NON FIABLE.
   *
   * `parseInterfaceImport` applique la garde avec les capacités de la session
   * (strict ou natif) AVANT toute écriture ; `createInterface` revalide. Un
   * fichier refusé ne crée donc aucune ligne.
   */
  const handleImportFile = useCallback(
    async (file: File) => {
      if (!docApi) return;
      let text: string;
      try {
        text = await file.text();
      } catch (error) {
        setBarError(
          `Lecture du fichier impossible : ${error instanceof Error ? error.message : String(error)}`
        );
        return;
      }
      const parsed = parseInterfaceImport(text, guardCapabilities);
      if (!parsed.ok) {
        setBarError(`Import refusé : ${parsed.message}`);
        return;
      }
      const base = parsed.nom || importNameFromFileName(file.name);
      const nom = uniqueInterfaceName(base, interfaces.map((item) => item.nom));
      const result = await createInterface(
        docApi,
        {
          nom,
          dslJson: parsed.dslJson,
          estParDefaut: false,
          // ⚠️ P8 — `undefined` si le fichier n'en déclare pas : la colonne
          // n'est alors pas écrite, et rien n'est effacé.
          ...(parsed.actionsJson === undefined ? {} : { actionsJson: parsed.actionsJson }),
        },
        { guardOptions: guardCapabilities }
      );
      if (result.status !== "created") {
        setBarError(writeFailureMessage(result));
        return;
      }
      const list = await refreshInterfaces();
      const created = list.find((item) => item.id === result.id);
      if (created) await loadInterfaceIntoStore(created);
      setBarInfo(`Interface « ${nom} » importée.`);
    },
    [docApi, guardCapabilities, interfaces, refreshInterfaces, loadInterfaceIntoStore, hostEventSink]
  );

  /**
   * Hooks de consentement (P5.7.5.B) posés UNE FOIS en contexte widget : la
   * question est affichée par la page, la promesse est résolue par ses
   * boutons. Le compteur de gestes est alimenté par les interactions réelles.
   */
  useEffect(() => {
    if (!isWidgetContext()) return;
    const bump = () => {
      gestureCountRef.current += 1;
    };
    document.addEventListener("pointerdown", bump);
    document.addEventListener("keydown", bump);
    setInterfacesTableConsent({
      ask: () =>
        new Promise<boolean>((resolve) => {
          setConsentResolver(() => resolve);
        }),
      gesture: () => gestureCountRef.current,
    });
    return () => {
      document.removeEventListener("pointerdown", bump);
      document.removeEventListener("keydown", bump);
      resetInterfacesWriteState();
    };
  }, []);

  // ---------------------------------------------------------------------
  // P5.6.8 / D3.1 — pilote de résolution et coordination d'édition.
  //
  // L'enregistrement courant est un état de la COUCHE DE DONNÉES, pas une
  // commande d'interface : il avance selon le cycle de la source simulée.
  // ---------------------------------------------------------------------
  const [recordKey, setRecordKey] = useState<"A" | "B">("A");
  const recordRef = useRef<"A" | "B">("A");
  recordRef.current = recordKey;

  // Le coordinateur applique les valeurs via l'adaptateur NATIF
  // (`getUICompByName` → `setValue`), jamais en touchant au DSL.
  const editorStateRef = useRef<EditorState | null>(null);
  editorStateRef.current = canvasEditorState;

  /*
    ⚠️ P6.C / P6.D — SUPPRESSION D'UN COMPOSANT et HISTORIQUE.

    L'ÉDITEUR Lowcoder supprime par Delete/Backspace (`editorHotKeys.tsx:87`
    → `GridCompOperator.deleteComp`) et annule par Ctrl+Z / Ctrl+Maj+Z
    (`editorHotKeys.tsx:82-85`). Le Studio ne monte pas cet éditeur.

    Depuis P6.D, l'historique existe : la suppression est donc IMMÉDIATE, comme
    dans l'éditeur natif, et « Ctrl+Z » la défait. Plus de dialogue de
    confirmation pour chaque Suppr.
  */
  const deleteCanvasSelection = useCallback(() => {
    const state = editorStateRef.current;
    if (!state) {
      setBarInfo("Aucun canvas actif.");
      return;
    }
    const deleted = deleteSelectedComponents(state);
    if (deleted.length === 0) {
      setBarInfo("Sélectionnez un composant dans le canvas pour le supprimer.");
      return;
    }
    setBarInfo(
      `${deleted.length} composant${deleted.length > 1 ? "s" : ""} supprimé${
        deleted.length > 1 ? "s" : ""
      } — Ctrl+Z pour annuler.`
    );
  }, []);

  /*
    ⚠️ P6.D — l'historique suit le STORE courant : changer d'interface (nouveau
    `DslStore`) réinitialise l'historique, comme l'éditeur natif le fait quand
    le conteneur change (`useAppHistory`, `editoryHistory.ts:29-34`).
  */
  const historyRef = useRef<StudioHistory | null>(null);
  useEffect(() => {
    if (!ready || !store) {
      historyRef.current = null;
      return;
    }
    const history = new StudioHistory(store);
    historyRef.current = history;
    const unsubscribe = store.subscribe(history.onRoot);
    return () => {
      unsubscribe();
      history.dispose();
      historyRef.current = null;
    };
  }, [ready, store]);

  const applyHistory = useCallback((redo: boolean) => {
    const history = historyRef.current;
    if (!history) {
      setBarInfo("Historique indisponible.");
      return;
    }
    const step = redo ? history.redo() : history.undo();
    if (step === "empty") {
      setBarInfo(redo ? "Rien à rétablir." : "Rien à annuler.");
      return;
    }
    setBarInfo(redo ? "Rétabli." : "Annulé.");
  }, []);

  /*
    Raccourcis : Ctrl+Z (annuler), Ctrl+Maj+Z ou Ctrl+Y (rétablir),
    Suppr / Retour arrière (supprimer la sélection).

    Jamais pendant une saisie (input, CodeMirror, contenteditable) : dans un
    champ, Ctrl+Z doit défaire le TEXTE saisi, pas le DSL. Jamais sous un
    dialogue non plus.
  */
  useEffect(() => {
    const onKeyDown = (event: KeyboardEvent) => {
      if (barMode !== "studio") return;
      if (event.defaultPrevented) return;
      if (isEditableKeyTarget(event.target)) return;
      if (dialog || confirm) return;
      const mod = event.ctrlKey || event.metaKey;
      if (mod && !event.altKey && (event.key === "z" || event.key === "Z")) {
        event.preventDefault();
        applyHistory(event.shiftKey);
        return;
      }
      if (mod && !event.altKey && (event.key === "y" || event.key === "Y")) {
        event.preventDefault();
        applyHistory(true);
        return;
      }
      if (event.key === "Delete" || event.key === "Backspace") {
        const state = editorStateRef.current;
        if (!state || selectedComponentNames(state).length === 0) return;
        event.preventDefault();
        deleteCanvasSelection();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [barMode, dialog, confirm, applyHistory, deleteCanvasSelection]);

  const coordinator = useMemo(
    () =>
      new EditingCoordinator({
        apply: (compName, display) => {
          applyNonPersistedValue(editorStateRef.current, compName, display);
        },
      }),
    []
  );

  // Le nom du comp piloté : le premier Input du Studio. On le découvre par
  // l'API NATIVE, sans parcourir l'arbre à la main.
  const [pilotCompName, setPilotCompName] = useState<string | null>(null);
  useEffect(() => {
    if (!canvasEditorState) return;
    // ⚠️ `getAllUICompMap()` est indexée par IDENTIFIANT DE LAYOUT, pas par nom.
    // `getUICompByName` cherche par `children.name` — il faut donc lire le NOM
    // sur chaque item, pas utiliser la clé de la map.
    const items = Object.values(canvasEditorState.getAllUICompMap());
    const firstInput = items.find(
      (item) => item.children.compType.getView() === "input"
    );
    setPilotCompName(firstInput?.children.name.getView() ?? null);
  }, [canvasEditorState, revision]);


  // P5.6.8 / D2 — épingle la source `#` sur le champ « Default Value » de l'Input.
  //
  // Le champ est identifié par le LIBELLÉ natif (`trans("prop.defaultValue")`),
  // le seul identifiant que les sites d'appel natifs transmettent réellement.
  // L'épingle est retirée au démontage : hors du Studio, le contrôle natif
  // n'est jamais modifié.
  useEffect(() => {
    return pinCompletionSources("input", trans("prop.defaultValue"), [
      gristReferenceCompletionSource,
    ]);
  }, []);

  // ---------------------------------------------------------------------
  // P5.6.8 / D3.1 — canal d'ÉDITION vers le coordinateur.
  //
  // `TextInputEditingContext` est fourni par le Studio uniquement : hors Studio,
  // il vaut `undefined` et les Input natifs se comportent exactement comme avant.
  //
  // L'enregistrement est GELÉ par le coordinateur au début de la saisie : une
  // saisie commencée sur A n'est jamais transférée à B.
  // ---------------------------------------------------------------------
  const onEditing = useMemo(
    () => coordinator.onEditing(() => recordRef.current),
    [coordinator]
  );

  // Le texte saisi, pour que le brouillon soit conservé dans le diagnostic.
  // On lit la valeur affichée du champ natif, sans dépendre d'un état parallèle.
  const noteLocalText = useCallback(() => {
    if (!pilotCompName || !canvasEditorState) return;
    const item = canvasEditorState.getUICompByName(pilotCompName);
    const current = item?.children.comp.children.value.getView().value;
    if (typeof current === "string") coordinator.noteLocalText(current);
  }, [pilotCompName, canvasEditorState, coordinator]);

  // ---------------------------------------------------------------------
  // P5.6.8 / D3.1 — simulation du changement d'enregistrement.
  //
  // ⚠️ INACTIF en fonctionnement normal. Il ne se déclenche que si
  // l'utilisateur l'active EXPLICITEMENT, par le paramètre d'URL
  // `?gbSimulateRecords=1`.
  //
  // Pourquoi pas `import.meta.env.DEV` seul : un build de développement
  // servirait le Studio avec un cycle permanent, ce qui rendrait toute
  // vérification manuelle ambiguë — on ne saurait plus si la valeur affichée
  // vient d'un changement de données ou du minuteur.
  //
  // Pourquoi pas `mode === "standalone"` : le mode standalone est le mode
  // NORMAL hors Grist, pas un mode de test. Il ne doit rien simuler.
  //
  // Le cycle reste donc disponible pour les vérifications (tests, démonstration
  // manuelle), sans jamais s'imposer.
  //
  // ⚠️ On n'utilise PAS `revision` comme substitut : c'est bien `recordKey`,
  // un état de données, qui pilote la résolution.
  // ---------------------------------------------------------------------
  useEffect(() => {
    if (!rows || rows.length === 0) return;
    if (!isRecordSimulationEnabled()) return;

    // Un enregistrement par cycle : A → B → A → B…
    const timer = window.setInterval(() => {
      setRecordKey((k) => (k === "A" ? "B" : "A"));
    }, 6000);
    return () => window.clearInterval(timer);
  }, [rows]);

  // Résolution : à chaque changement d'enregistrement OU de référence saisie.
  useEffect(() => {
    // ⚠️ P5.7.5.C — machinerie de DÉMONSTRATION standalone uniquement : elle
    // écrit des valeurs NON persistées dans le premier Input ; une interface
    // réelle (widget) ne doit jamais la subir.
    if (isWidgetContext()) return;
    if (!pilotCompName || !canvasEditorState) return;
    const item = canvasEditorState.getUICompByName(pilotCompName);
    const defaultValue = item?.children.comp.children.defaultValue.getView().value;
    if (typeof defaultValue !== "string") return;

    const row = PILOT_RECORDS[recordKey];
    void coordinator.applyResolvedAsync(pilotCompName, recordKey, async () => {
      const outcome = await resolveForDisplay(defaultValue, {
        table: "Projects",
        row: { id: row.id, name: row.name },
      });
      return outcome.display;
    });
  }, [pilotCompName, canvasEditorState, recordKey, coordinator, revision]);

  // Chargement du registre de composants (obligatoire avant toute instanciation).
  // `loadComps()` est SYNCHRONE (comps/index.tsx:1829) : elle enregistre les manifestes
  // dans `uiCompRegistry` et ne retourne rien. On l'appelle donc directement.
  useEffect(() => {
    loadComps();
    // ⚠️ Mode expérimental : le DSL du pilote n'est chargé QUE s'il est
    // explicitement demandé ET qu'aucun SDK Grist n'est présent.
    const experimental = isExperimentalExpressionsAllowed();
    /*
      ⚠️ P5.7.3.D2.A — deux capacités DISTINCTES, transmises séparément.

      `allowQueriesIn` autorise la présence de `queries` ; `allowExpressionsIn`
      autorise les `{{…}}`. Les confondre interdisait toute Query dans le
      widget Grist, où les expressions sont légitimement refusées.

      ⚠️ Le contrat widget n'est PAS une frontière de sécurité : il n'active
      que la présence des Queries, dont les types restent bornés par
      `querySchema`. Les expressions, elles, restent refusées sauf activation
      explicite.
    */
    const widgetContext = isWidgetPilotEnabled();
    /*
      ⚠️ On lit la capacité DÉRIVÉE, on ne la recalcule pas.

      Ce calcul local (`experimental || widgetContext`) contredisait
      `deriveGuardCapabilities` : en autonome (`?demo=1`), il rendait `false`
      alors que le DSL de départ du Studio contient une Query `grist`. Le
      Studio refusait donc son propre point de départ — page blanche, mesurée.

      Une seule source de vérité : `deriveGuardCapabilities` (mémorisé plus
      haut). Toute évolution de la politique se fait là-bas.
    */
    const allowQueriesIn = guardCapabilities.allowQueriesIn ?? true;
    // P5.7.5.C — le contrat widget suppose un `docApi` réel : un marqueur
    // sans SDK utilisable retombe sur le chemin standalone (jamais d'écriture).
    const widgetReady = widgetContext && docApi != null;

    if (!widgetReady) {
      // STANDALONE — hors Grist : pilotes historiques, comportement inchangé
      // (P5.6.8 / P5.7.2-C2). Les interfaces stockées sont un contrat widget.
      const initialDsl = experimental && isQueryPilotEnabled()
        ? PILOT_QUERY_DSL
        : experimental
          ? PILOT_EXPRESSION_DSL
          : emptyStudioDsl;

      /*
        ⚠️ EN AUTONOME, la capacité « queries » est TOUJOURS accordée : le DSL de
        départ est le nôtre.

        `emptyStudioDsl` déclare une Query `grist` (`currentTable`, P5.8.2) pour
        que `selectedRecord` soit proposé par l'autocomplétion. Avec
        `allowQueriesIn = experimental || widgetContext`, le mode autonome
        (`?demo=1`, ni l'un ni l'autre) refusait donc son **propre** DSL de
        départ — mesuré : `$.queries : « queries » n'est pas autorisé`.

        Ce n'est pas un affaiblissement : la capacité ne borne que la présence
        des Queries, dont les types restent bornés par `querySchema` (aucun
        JavaScript, aucun SQL). Les expressions, elles, restent soumises à
        `allowExpressionsIn`.
      */
      const next = createStudioStore(initialDsl, {
        // ⚠️ Le pilote contient `{{ demoUsers.data[0].name }}` : il exige
        // l'option, qui n'est vraie QUE sur activation explicite par URL.
        allowExpressionsIn: experimental,
        allowQueriesIn,
      }, hostEventSink);
      // `prime()` marque le comp racine comme "preloaded" : sans cela,
      // `RootComp.getView()` retourne null et l'aperçu resterait vide.
      void next.prime().then(() => {
        setStore(next);
        setReady(true);
      });
      return;
    }

    /*
      ⚠️ P5.7.5.C — WIDGET : les interfaces viennent du STOCKAGE
      (`Gristblocks_Interfaces`, via `interfacesStore`), jamais d'un pilote.

      Démarrage en RUNTIME sur l'interface par défaut (décision P5.7.5),
      SANS ÉCRITURE. Table absente ou vide : état vide explicite — un store
      vide ÉPHÉMÈRE (non enregistré) est affiché, et la création reste une
      action explicite (« Créer une interface », décision D2).
    */
    let cancelled = false;
    void (async () => {
      let list: readonly PersistedInterface[] = [];
      try {
        const read = await loadInterfaces(docApi as InterfacesWriteDocApi, {
          guardOptions: { allowExpressionsIn: experimental, allowQueriesIn },
        });
        if (cancelled) return;
        if (read.status === "ok") {
          list = read.interfaces;
          setInterfaces(list);
          /*
            ⚠️ P6.A.5 — RELAIS DES LIGNES REFUSÉES.

            `loadInterfaces` écarte les lignes refusées et les décrit dans
            `problems`. Sans ce message, une table dont TOUTES les lignes sont
            refusées affichait « Aucune interface enregistrée » : l'utilisateur
            croyait sa sauvegarde perdue, alors que la ligne existait et que le
            garde en donnait la raison.

            On n'affiche QUE si la liste utilisable est vide : sinon le Studio a
            des interfaces valides et le message serait du bruit.
          */
          if (list.length === 0 && read.problems.length > 0) {
            const premier = read.problems[0];
            const nom = premier.nom ? `« ${premier.nom} »` : "sans nom";
            const autres =
              read.problems.length > 1
                ? ` (+${read.problems.length - 1} autre${
                    read.problems.length > 2 ? "s" : ""
                  })`
                : "";
            setBarError(
              `Interface ${nom} ${describeInterfaceProblem(premier)}${autres}`
            );
          }
        } else if (read.status === "empty" || read.status === "table-missing") {
          setInterfaces([]);
          setBarInfo("Aucune interface enregistrée — créez-en une pour commencer.");
        } else {
          setInterfaces([]);
          setBarError(`Lecture des interfaces impossible : ${read.detail}`);
        }
      } catch (error) {
        if (cancelled) return;
        setInterfaces([]);
        setBarError(`Lecture des interfaces impossible : ${error instanceof Error ? error.message : String(error)}`);
      }

      /*
        ⚠️ P7.17 — la VUE Grist a la priorité : si les options du widget
        mémorisent une interface (bouton « Lier à cette vue »), on l'ouvre ;
        sinon on retombe sur l'interface par défaut.
      */
      /*
        ⚠️ Les options initiales arrivent dans la réponse au `ready()` : on
        laisse une courte fenêtre à `onOptions` (branché dans `gristHost`)
        avant de retomber sur `getOption`.
      */
      let viewId: number | null = null;
      for (let attempt = 0; attempt < 10 && viewId == null; attempt += 1) {
        const stored = Number(
          (getLatestGristOptions() as { gbInterfaceId?: unknown } | null)?.gbInterfaceId
        );
        if (Number.isInteger(stored) && stored > 0) viewId = stored;
        if (viewId == null) await new Promise((resolve) => setTimeout(resolve, 150));
      }
      if (viewId == null) viewId = await readViewInterfaceId();
      const viewTarget = viewId != null ? list.find((item) => item.id === viewId) : undefined;
      const startup = viewTarget ?? pickStartupInterface(list);
      if (startup) {
        // En cas de refus par la garde, l'erreur précise est déjà affichée par
        // `loadInterfaceIntoStore` ; l'interface refusée reste dans le
        // stockage (jamais écrasée) et l'écran repart sur le vide éphémère.
        const chargee = await loadInterfaceIntoStore(startup);
        if (!chargee) {
          /*
            ⚠️ P6.A.5 — DÉFAUT CORRIGÉ : sans ce repli, `store` restait `null`.

            Le rendu anticipe `if (!ready || !store) return
            "Chargement du Studio…"` : une interface refusée au démarrage
            laissait donc l'écran bloqué sur « Chargement du Studio… », **et la
            barre d'état — qui porte l'erreur — n'était jamais rendue**. Le
            message du garde était invisible.

            On repart sur le vide ÉPHÉMÈRE, comme dans la branche « aucune
            interface » : l'erreur reste affichée, l'interface refusée reste
            dans le stockage (jamais écrasée), et l'utilisateur peut créer ou
            choisir une autre interface.
          */
          const blank = createStudioStore(emptyStudioDsl, {
            allowExpressionsIn: experimental,
            allowQueriesIn,
          }, hostEventSink);
          await blank.prime();
          if (cancelled) return;
          setStore(blank);
          setCurrentId(null);
          setPendingName("");
          setSavedState(blankSavedState(blank));
          setWriteDraft(EMPTY_WRITE_DRAFT);
          setSavedActionsJson("{}");
        }
      } else {
        const blank = createStudioStore(emptyStudioDsl, {
          allowExpressionsIn: experimental,
          allowQueriesIn,
        }, hostEventSink);
        await blank.prime();
        if (cancelled) return;
        setStore(blank);
        setCurrentId(null);
        setPendingName("");
        setSavedState(blankSavedState(blank));
        setWriteDraft(EMPTY_WRITE_DRAFT);
        setSavedActionsJson("{}");
      }
      if (!cancelled) setReady(true);
    })();
  }, []);

  // P5.2.4.3 — resynchronisation React.
  //
  // Le canvas modifie le DSL via `dispatch` (ex. déplacement). `DslStore` produit alors
  // un nouveau `RootComp` immuable et notifie ses abonnés. On incrémente `revision`
  // pour que le panneau et le bloc JSON relisent `store.getRoot()`.
  //
  // Rien n'est remonté : `LowcoderPreview` reçoit une nouvelle référence de `root` et
  // remplace seulement `EditorState.rootComp`, ce qui préserve la largeur mesurée par
  // `useResizeDetector` (cf. commentaire de LowcoderPreview.tsx).
  useEffect(() => {
    if (!store) return;
    return store.subscribe(() => setRevision((n) => n + 1));
  }, [store]);

  /*
    ⚠️ P5.7.3.D2.B — synchronisation Grist → Query native.

    À chaque nouveau snapshot `onRecords` (donc à chaque modification de
    cellule), on réexécute les Queries `grist` par l'action NATIVE
    `executeQueryAction` : `processResult` met alors `query.data` à jour.

    ⚠️ P5.7.5.C — UNE SEULE souscription, pour TOUTE la session : l'effet ne
    dépend NI du store NI de l'interface courante. `onRecord`/`onRecords` ne
    se désabonnent jamais et s'empilent — rebrancher au changement
    d'interface empilerait les notifications. Les connecteurs lisent l'arbre
    VIVANT via `gristHostRef.getRoot()` : l'interface active est servie par la
    même souscription, et une notification asynchrone destinée à un ancien
    store atteint l'arbre courant (ou l'arbre de secours vide), jamais un
    store remplacé.

    Hors widget Grist, `connectGristToQueries` ne fait rien et rend une
    fonction inerte — le pilote standalone est donc inchangé.
  */
  useEffect(() => {
    if (!ready) return;
    return connectGristToQueries(gristHostRef);
    // ⚠️ Délibérément indépendant de `store` : une seule souscription pour
    // toute la session (les changements d'interface ne rebranchent rien).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, gristHostRef]);

  /*
    ⚠️ P5.7.4.B — sélection Grist → `tempState selectedRecord`.

    Flux DISTINCT de celui ci-dessus : `onRecord` (sélection) vs `onRecords`
    (données). Un changement de sélection NE réexécute donc AUCUNE Query.

    ⚠️ P5.7.5.C — même règle de souscription unique que ci-dessus : la
    sélection est écrite dans le `tempState` de l'interface ACTIVE, trouvé
    vivamment dans l'arbre courant ; une interface qui ne le déclare pas
    reçoit un no-op, sans jamais empiler d'abonnement.
  */
  useEffect(() => {
    if (!ready) return;
    return connectSelectionToTempState(gristHostRef);
    // ⚠️ Délibérément indépendant de `store` (cf. ci-dessus).
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ready, gristHostRef]);

  // Source de données : standalone (simulée) ou Grist. Le mode est résolu une fois.
  const source = useMemo(() => resolveDataSource("Projects"), []);
  useEffect(() => {
    let active = true;
    void source
      .fetchRows()
      .then((r) => active && setRows(r))
      .catch(() => active && setRows([]));
    return () => {
      active = false;
    };
  }, [source]);

  if (!ready || !store) {
    return <div style={{ padding: 24, fontFamily: "sans-serif" }}>Chargement du Studio…</div>;
  }

  const json = store.getJsonString();

  /*
    ⚠️ P5.7.5.C.1 — dérivé AVANT le rétrécissement de type du rendu : dans la
    branche Studio (`barMode === "studio" && …`), TS rétrécit `barMode` et
    refuse la comparaison directe avec "runtime" (TS2367). Ce booléen unique
    alimente les DEUX montages : le rendu consultation n'est actif qu'en
    Runtime, quel que soit le montage qui le porte.
  */
  const isRuntimeMode = barMode === "runtime";
  /*
    ⚠️ P7.19 — en WIDGET GRIST DÉPLOYÉ, le Runtime n'affiche AUCUNE barre :
    l'accès au Studio passe par « Open configuration ». La barre (et le cadre
    de l'aperçu) ne restent que sur la page de dev fictive, pour ne pas s'y
    retrouver sans point d'entrée.
  */
  const isDeployedWidget =
    isWidgetContext() &&
    /gristblocks-studio\.html$/.test(
      typeof window !== "undefined" ? window.location.pathname : ""
    );

  return (
    <div style={{ fontFamily: "sans-serif", padding: isDeployedWidget && isRuntimeMode ? 0 : 16 }}>
      {/*
        ⚠️ P7.20 — le bandeau « Mode natif » a été SUPPRIMÉ (jugé inutile par
        l'auteur). Le mode reste opt-in (URL ou préférence locale) ; seul le
        bandeau d'activation des expressions subsiste.
      */}
      {/*
        ⚠️ P7.16 — bandeau d'activation des expressions. Le mode reste
        EXPLICITE : ce bouton pose une préférence locale et recharge la page.
      */}
      {isExperimentalExpressionsAllowed() === false && (
        <div
          role="status"
          data-testid="gristblocks-expressions-banner"
          style={{
            background: "#eef4ff",
            border: "1px solid #9bb8f0",
            borderRadius: 6,
            padding: "8px 12px",
            marginBottom: 10,
            fontSize: 13,
            color: "#1f3b73",
            display: "flex",
            alignItems: "center",
            gap: 10,
          }}
        >
          <span>
            Expressions <code>{"{{…}}"}</code> désactivées (mode strict).
          </span>
          <button
            type="button"
            data-testid="gristblocks-enable-expressions"
            onClick={() => {
              try {
                localStorage.setItem("gbExperimentalExpressions", "1");
              } catch {
                // Stockage indisponible : on recharge quand même.
              }
              window.location.reload();
            }}
            style={{ cursor: "pointer" }}
          >
            Activer les expressions
          </button>
        </div>
      )}

      {/*
        P5.7.5.C — bandeau supérieur compact et PERMANENT : visible dans les
        deux modes. Le sélecteur liste les interfaces enregistrées ; la
        bascule démarre en Runtime ; « Renommer » et « Enregistrer »
        n'apparaissent qu'en Studio (décisions D1/D3).
      */}
      {barMode === "runtime" ? (
        isDeployedWidget ? null : (
        <RuntimeBar
          interfaceName={currentInterface?.nom ?? null}
          onOpenStudio={() => requestModeChange("studio")}
          showStudioButton
        />
        )
      ) : (
      <InterfaceBar
        mode={barMode}
        onModeChange={requestModeChange}
        interfaces={interfaces}
        currentId={currentId}
        pendingName={pendingName}
        dirty={dirty}
        canWrite={docApi != null}
        statusMessage={barStatus?.message ?? null}
        isErrorStatus={barStatus?.isError ?? false}
        onSelectInterface={requestSelectInterface}
        onCreateInterface={() => void handleCreateInterface()}
        onRenameCommit={setPendingName}
        onSave={() => void saveCurrent()}
        onDiscardChanges={() => discardChanges({ kind: "runtime" })}
        confirm={confirm ? { message: confirm.message } : null}
        onConfirmSave={() => void handleConfirmSave()}
        onConfirmDiscard={handleConfirmDiscard}
        onCancelConfirm={() => setConfirm(null)}
        isDefault={currentInterface?.estParDefaut === true}
        onSetDefault={() => void handleSetDefault()}
        onDuplicate={() => void handleDuplicate()}
        onDelete={handleDelete}
        onExport={handleExport}
        onImportFile={(file) => void handleImportFile(file)}
        onBindView={() => void handleBindView()}
      />
      )}

      {/*
        RUNTIME — l'interface exécutée seule : même moteur (`DslStore` +
        `LowcoderPreview`), sans palette, sans inspecteur, sans panneau DSL,
        et sans canal de démonstration (`TextInputEditingContext` est un canal
        d'édition du Studio : il n'est pas fourni ici). Le bandeau reste.
      */}
      {barMode === "runtime" && store && ready && (
        <section
          style={
            isDeployedWidget
              ? { overflow: "hidden" }
              : {
                  border: "1px solid #ddd",
                  borderRadius: 8,
                  padding: 12,
                  marginTop: 12,
                  overflow: "hidden",
                }
          }
        >
          <div style={{ width: "100%" }}>
            {/* P5.7.5.C.1 — rendu consultation natif : readOnly via le contexte. */}
            <LowcoderPreview
              // ⚠️ P7.32 — changer d'interface DOIT remonter l'arbre : les
              // hooks d'un comp ne sont pas ceux du suivant
              // (« Rendered fewer/more hooks than expected »).
              key={`runtime-${currentId ?? "none"}`}
              root={store.getRoot()}
              revision={revision}
              runtime={isRuntimeMode}
            />
          </div>
        </section>
      )}

      {barMode === "studio" && (
        <>
      {/*
        P5.4.3 — plus de `maxWidth: 1100` : avec trois colonnes, cette limite
        comprimait le canvas. La page occupe désormais toute la largeur disponible.
      */}
      <h1 style={{ marginBottom: 4 }}>GristBlocks Studio</h1>
      <p style={{ color: "#666", marginTop: 0 }}>
        P5.3.2 — Input et Button Lowcoder natifs · mode&nbsp;
        <strong>{source.mode}</strong>
        {rows ? ` (${rows.length} lignes)` : ""}
      </p>

      {/*
        P5.4.3 — disposition cible : Inspecteur (gauche) | Canvas (centre) | Palette (droite).

        Le canvas occupe la colonne `1fr` ; les deux panneaux latéraux sont fixes.
        Chaque colonne défile indépendamment (`overflowY: auto`) et la hauteur est
        bornée par le viewport, de sorte qu'aucun panneau ne recouvre le canvas —
        ce qui garantit que le drop fonctionne près de ses bords.

        On évite `position: fixed` (utilisé seulement pendant l'expérimentation
        P5.4.2), qui sortait les panneaux du flux.
      */}
      <div
        style={{
          display: "grid",
          // `CanvasContainer` impose un `min-width` de 718px (canvasView.tsx:54-58).
          // Les trois colonnes sont donc FIXES : une colonne `1fr` laisserait le
          // canvas déborder sur la palette, car il refuse de rétrécir.
          gridTemplateColumns: "330px minmax(0, 1fr) 300px",
          gap: 16,
          alignItems: "stretch",
          /*
            ⚠️ P5.8.D.2.B.1 — MISE EN PAGE SIMPLIFIÉE (mesurée).

            ## Ce qui a été mesuré AVANT cette correction (fenêtre 807 px)

              GRID   top 154  bottom  946  height 792   marginBottom 296px
              CANVAS top 209  bottom 1000  height 791   (clippé par la grille)
              PANNEAU top 1242 bottom 1522 height 280

              Espace visible canvas → panneau : 296 px

            ## Décomposition de ces 296 px

              marginBottom de la grille ......... 296 px   ← CAUSE UNIQUE
                dont 280 (hauteur du panneau) et 16 (marginTop de la section)

            Le `marginBottom` était un RAPPEL de la correction précédente : il
            réservait la place du panneau alors que la GRILLE borne déjà sa
            hauteur (`height` ci-dessous) et que le panneau suit dans le flux
            normal. C'était donc une RÉSERVATION EN DOUBLE — 296 px de vide.

            ## Ce qui a été écarté, mesures à l'appui

              - Le thème Lowcoder : le canvas mesure 759 px et DÉBORDE de 54 px
                sous sa cellule, mais la cellule DÉFILE (`scrollTop` max 42 px)
                et la grille clippe (`overflow: hidden`). Il ne crée donc AUCUN
                espace visible — seulement une coupure, traitée plus bas.
              - Une 2e rangée de grille : testé, elle réduit la cellule mais le
                canvas débordait quand même et recouvrait le panneau.

            ## Pourquoi plus aucun `marginBottom`

            Le panneau est un FRÈRE, placé APRÈS la grille dans le flux normal.
            Sa position découle donc mécaniquement du bas de la grille : aucune
            réservation n'est nécessaire. L'espacement est assuré par le seul
            `marginTop` de la section du panneau (16 px), valeur explicite et
            normale.

            ⚠️ On n'utilise AUCUNE marge négative : l'espace disparaît parce
            qu'il n'est plus réservé, pas parce qu'il est masqué.
          */
          height: `calc(100vh - 154px)`,
          minHeight: 320,
          overflow: "hidden",
        }}
      >
        {/* --- Colonne GAUCHE : inspecteur natif Lowcoder ---
            P5.4.4 — le conteneur ne porte PLUS de cadre ni de titre : l'inspecteur
            natif fournit déjà les siens (`NativeInspector` ci-dessus). Les superposer
            produisait deux bordures imbriquées et un double en-tête.

            Ce `<section>` n'est donc qu'une CELLULE de la grille, qui borne la hauteur
            et laisse le défilement à l'inspecteur lui-même. */}
        <section
          style={{
            minWidth: 0,
            boxSizing: "border-box",
          }}
        >
          {/*
            Cible du portail : `LowcoderPreview` y téléporte l'inspecteur natif.
            Il reste ainsi DANS les providers (donc sur le même `EditorStore` que le
            canvas) tout en s'affichant dans cette colonne de gauche.
          */}
          {/*
            ⚠️ P6.D.1 — le bouton « Supprimer le composant » a été RETIRÉ.

            Il faisait doublon avec la touche Suppr (même chemin :
            `deleteCanvasSelection`) et alourdissait la colonne de l'inspecteur.
            Le raccourci reste le seul point d'entrée, avec Ctrl+Z comme filet.
          */}
          <div id="gristblocks-inspector-slot" />
        </section>

        {/* --- Colonne CENTRE : canvas Lowcoder --- */}
        <section
          style={{
            border: "1px solid #ddd",
            borderRadius: 8,
            padding: 12,
            /*
              ⚠️ P5.8.D.2.B.1 — la cellule DÉFILE pour absorber le débordement.

              Mesure : le canvas fait 759 px de haut (hauteur calculée par le
              thème Lowcoder), soit **54 px de plus** que sa cellule. Sans
              défilement, ces 54 px sont CLIPPÉS par `overflow: hidden` de la
              grille : les composants placés en bas du canvas deviennent
              inaccessibles.

              `overflowY: "auto"` rend la cellule défilable (mesuré :
              `scrollHeight` 832 > `clientHeight` 790, `scrollTop` max 42 px) —
              le bas du canvas reste donc ATTEIGNABLE.

              ⚠️ On ne borne PAS la hauteur du canvas : il reçoit la sienne du
              thème, et la contraindre côté GristBlocks reviendrait à modifier
              le comportement du moteur (interdit par le périmètre).
            */
            /*
              ⚠️ P5.8.D.2.B.1 — la cellule est BORNÉE et DÉFILE.

              La hauteur du canvas (759 px) est imposée par le THÈME Lowcoder
              (`sc-iHmtOv` / `sc-eAffjK`), pas par GristBlocks : on ne peut pas
              la réduire sans modifier le thème (interdit).

              La cellule reçoit donc sa hauteur de la grille (`height: "100%"`)
              et absorbe le surplus par DÉFILEMENT (`overflowY: "auto"`), avec
              `minHeight: 0` pour être autorisée à rétrécir sous son contenu —
              sans quoi elle s'étirerait et repousserait le panneau.
            */
            height: "100%",
            minHeight: 0,
            overflowY: "auto",
            boxSizing: "border-box",
            minWidth: 0,
          }}
        >
          {/* En-tetes des trois colonnes : style et hauteur IDENTIQUES, pour que
              les colonnes demarrent sur la meme ligne. */}
          <h2 style={{ fontSize: 15, margin: "10px 0", height: 22, lineHeight: "22px" }}>
            Aperçu (rendu Lowcoder réel)
          </h2>
          {/*
            Pas de `key` ici : un remontage à chaque saisie recréerait le canvas et
            perdrait la largeur mesurée par `useResizeDetector`, ce qui viderait la
            grille (`{mounted && ...}` dans gridLayout.tsx). On laisse le comp se
            mettre à jour en place.
          */}
                    {/*
            ⚠️ P5.8.D.2.B.1 — NE PAS borner ce conteneur.

            ## Ce qui a été mesuré

              Cellule canvas ....... 653 px   (reçoit sa hauteur de la grille)
              Ce conteneur ......... 627 px   AVANT : `maxHeight: "100%"`
              Canvas Lowcoder ...... 759 px   (hauteur imposée par le THÈME)
              Composant du canvas .. 727 px

            Le `maxHeight: "100%"` de ce conteneur le ramenait à 627 px et
            CLIPPAIT le canvas : la cellule ne défilait plus que sur 42 px alors
            qu'il fallait 119 px de plus pour atteindre le bas du composant —
            **le composant était coupé et inaccessible** (critère 3).

            ## Pourquoi on ne borne rien ici

            La hauteur du canvas est imposée par le thème Lowcoder (`sc-iHmtOv` :
            759 px) : la réduire supposerait de modifier le thème, ce que le
            périmètre interdit. C'est donc à la CELLULE d'absorber le surplus par
            son propre défilement (`overflowY: "auto"` sur la `<section>`).

            Pour que ce défilement porte sur TOUT le contenu, ce conteneur doit
            laisser passer la hauteur réelle de son enfant — donc aucune borne.
            Le confinement horizontal reste assuré par la grille
            (`overflow: "hidden"`).
          */}
          <div style={{ width: "100%" }}>
            {/*
              P5.6.8 / D3.1 — canal d'édition, fourni UNIQUEMENT ici. Les Input
              natifs l'utilisent s'il existe ; sinon ils gardent leur
              comportement d'origine.
            */}
            <TextInputEditingContext.Provider
              value={(compName, editing) => {
                noteLocalText();
                onEditing(compName, editing);
              }}
            >
            <LowcoderPreview
              key={`studio-${currentId ?? "none"}`}
              root={store.getRoot()}
              revision={revision}
              runtime={isRuntimeMode}
              onReady={setCanvasEditorState}
              inspector={<NativeInspector root={store.getRoot()} />}
              tempStatesPanel={<TempStatesPanel />}
              queriesPanel={<QueriesPanel />}
              activeResourceTab={resourceTab}
            />
            </TextInputEditingContext.Provider>
          </div>
        </section>

        {/* --- Colonne DROITE : palette contrôlée --- */}
        <section
          style={{
            border: "1px solid #ddd",
            borderRadius: 8,
            height: "calc(100vh - 190px)",
            overflow: "hidden",
            boxSizing: "border-box",
            display: "flex",
            flexDirection: "column",
          }}
        >
          <h2 style={{ fontSize: 15, margin: "10px 12px", height: 22, lineHeight: "22px" }}>
            Composants
          </h2>
          {/*
            ⚠️ P5.8.D.2.B — la palette occupe TOUTE la colonne.

            Le panneau de Temporary States est désormais placé EN BAS, sous le
            canvas (voir `#gristblocks-tempstates-slot` plus bas) : la palette
            n'a donc plus à partager sa hauteur, et retrouve son
            `height: 100%` (`StudioPalette.tsx:134`) sans enveloppe.
          */}
          <StudioPalette
            onCompDrag={(compType) => canvasEditorState?.setDraggingCompType(compType)}
            nativeMode={guardCapabilities.allowExpressionsIn === true}
          />
        </section>
      </div>

      {/*
        --- PANNEAU BAS : Temporary States natifs (P5.8.D.2.B) ---

        ## Pourquoi en bas, sous le canvas

        C'est la position NATIVE de ce panneau dans Lowcoder : les ressources
        d'une application (Temporary States, Queries) vivent dans la barre
        inférieure (`pages/editor/bottom/BottomPanel.tsx`). La placer ailleurs
        contredisait cette convention et comprimait la colonne de droite.

        ## Pourquoi ce `<div>` est une CIBLE DE PORTAIL

        `TempStatesPanel` lit le store de sélection de l'éditeur (via
        `useEditorStore`) et `EditorContext`. Il DOIT donc être rendu À
        L'INTÉRIEUR des providers de `LowcoderPreview`. Rendu ici directement,
        il lèverait « useEditorStore must be used inside ... » (erreur mesurée
        en navigateur, reproduite en console).

        On applique donc le mécanisme DÉJÀ EN PLACE pour l'inspecteur
        (`#gristblocks-inspector-slot`) : le panneau est rendu dans les
        providers, puis téléporté ici. Un seul `EditorStore`, aucun état
        parallèle.
      */}
      <section
        data-testid="gb-tempstates-section"
        style={{
          /*
            ⚠️ P5.8.D.2.B.1 — SEUL espacement entre la grille et le panneau.

            Avant correction, l'espace visible atteignait 296 px : le
            `marginBottom: PANNEAU_BAS_H + 16` de la grille RÉSERVAIT la place
            du panneau, alors que celui-ci suit déjà la grille dans le flux
            normal. C'était une réservation en double.

            Cet espacement est désormais le SEUL : une valeur explicite et
            normale, alignée sur le `gap` de la grille (16 px).
          */
          marginTop: 16,
          border: "1px solid #ddd",
          borderRadius: 8,
          height: PANNEAU_BAS_H,
          overflow: "hidden",
          boxSizing: "border-box",
          // ⚠️ En-tête d'onglets + contenu : le panneau reste à PANNEAU_BAS_H.
          display: "flex",
          flexDirection: "column",
        }}
      >
        {/*
          ⚠️ P5.8.D.2.C.2.B — SÉLECTEUR DE RESSOURCE, dans la même zone.

          Les deux panneaux partagent la hauteur `PANNEAU_BAS_H` : aucune
          réservation supplémentaire, aucun second espace sous le canvas, et le
          placement validé en D.2.B reste inchangé.

          ⚠️ Le panneau inactif n'est PAS démonté : `data-testid` distincts, et
          l'`EditorStore` conserve la sélection. Changer d'onglet ne perd donc
          aucune modification en cours.
        */}
        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 4,
            padding: "0 8px",
            height: 34,
            borderBottom: "1px solid #eee",
            flex: "0 0 auto",
          }}
        >
          {([
            { key: "tempStates", label: "Temporary States", testid: "gb-tab-tempstates" },
            { key: "queries", label: "Queries", testid: "gb-tab-queries" },
            /*
              ⚠️ P8 / C2 — l'onglet « Écriture ». C'est le SEUL endroit où
              l'auteur déclare ce qu'un nom de règle écrit : table,
              opération, colonnes. Le DSL, lui, ne porte que le nom.
            */
            { key: "writes", label: "Écriture", testid: "gb-tab-writes" },
          ] as const).map((t) => (
            <button
              key={t.key}
              type="button"
              data-testid={t.testid}
              onClick={() => setResourceTab(t.key)}
              style={{
                border: "1px solid " + (resourceTab === t.key ? "#1677ff" : "#d9d9d9"),
                background: resourceTab === t.key ? "#e6f4ff" : "#fff",
                color: resourceTab === t.key ? "#1677ff" : "#333",
                borderRadius: 4,
                height: 24,
                padding: "0 10px",
                cursor: "pointer",
                fontSize: 12,
              }}
            >
              {t.label}
            </button>
          ))}
        </div>

        {/*
          --- Zone de contenu : les deux cibles de portail coexistent ---

          ⚠️ P5.8.D.2.C.2.B.1 — CORRECTION DU SCINTILLEMENT DES LISTES.

          DÉFAUT MESURÉ : les listes (Temporary States ET Queries) scintillaient
          en continu — **10 136 mutations DOM en 4 secondes**, toutes dans les
          panneaux, aucune dans le canvas. Les mutations visaient
          `.simplebar-placeholder`, la barre de défilement NATIVE (SimpleBar) :
          elle ajoutait et retirait son nœud de hauteur en boucle.

          ## La cause

          `SimpleBar` mesure la hauteur de son conteneur pour dimensionner son
          placeholder. Si cette hauteur n'est pas STABLE, il se recalcule à
          chaque passe et oscille indéfiniment.

          Or les cibles de portail étaient en `height: "100%"` À L'INTÉRIEUR
          d'un élément flex (`flex: 1, minHeight: 0`). Un `height: 100%` sur
          l'enfant d'un conteneur flex dont la hauteur est *résolue par flex*
          n'a pas de base fiable : la hauteur mesurée variait (243 px observés
          pour 280 px déclarés), et SimpleBar bouclait.

          ## La correction

          On propage la hauteur par **flex** (`display: flex` + l'enfant en
          `flex: 1`), et non par `height: 100%`. Chaque enfant a alors une
          hauteur DÉFINIE, stable, calculée une seule fois par le navigateur.

          ⚠️ `minHeight: 0` reste nécessaire : sans lui, un enfant flex refuse
          de rétrécir sous sa taille de contenu et la mesure redevient instable.
        */}
        <div style={{ flex: 1, minHeight: 0, display: "flex", minWidth: 0 }}>
          {/*
            ⚠️ P5.8.D.2.C.2.B.2 — UNE SEULE CIBLE MONTÉE À LA FOIS.

            Les deux panneaux exécutent l'effet de synchronisation de
            `BottomSidebar` (`BottomSidebar.tsx:220-230`) sur le MÊME `refTree`
            partagé. Montés simultanément (l'un en `display: none`), ils
            pousseraient chacun TOUTES les ressources → DOUBLONS (défaut
            mesuré : 4 entrées de refTree pour 2 ressources).

            On ne monte donc que l'onglet ACTIF. C'est aussi l'invariant natif :
            Lowcoder ne monte qu'UN seul `BottomSidebar`
            (`BottomContent.tsx:139`).

            ⚠️ Conséquence assumée : changer d'onglet remonte le panneau. La
            SÉLECTION, elle, vit dans l'`EditorStore` (et non dans l'état local
            du panneau) : elle n'est donc pas perdue.
          */}
          {resourceTab === "tempStates" && (
            <div
              id="gristblocks-tempstates-slot"
              style={{ flex: 1, minHeight: 0, minWidth: 0, display: "flex", flexDirection: "column" }}
            />
          )}
          {resourceTab === "queries" && (
            <div
              id="gristblocks-queries-slot"
              style={{ flex: 1, minHeight: 0, minWidth: 0, display: "flex", flexDirection: "column" }}
            />
          )}
          {/*
            ⚠️ P8 / C2 — panneau « Écriture », rendu DIRECTEMENT (pas de portail
            vers `BottomSidebar`) : il est autonome et sans dépendance à
            l'éditeur natif. Contrairement aux deux autres, il n'emprunte rien
            à Lowcoder.
          */}
          {resourceTab === "writes" && (
            <WritePanel
              draft={writeDraft}
              onChange={setWriteDraft}
              components={valueComponents}
              usages={hostEventUsages}
              catalog={schemaCatalog}
              notice={
                docApi == null
                  ? "Hors document Grist : les règles ne peuvent pas être enregistrées."
                  : null
              }
              problem={currentInterface?.actionsProblem ?? null}
            />
          )}
        </div>
      </section>

      {/* --- DSL sérialisé --- */}
      <section style={{ marginTop: 24 }}>
        <h2 style={{ fontSize: 15 }}>DSL sérialisé — toJsonValue()</h2>
        <pre
          data-testid="dsl-json"
          style={{
            background: "#f6f6f6",
            padding: 16,
            borderRadius: 8,
            fontSize: 12,
            overflowX: "auto",
            maxHeight: 340,
          }}
        >
          {json}
        </pre>
      </section>
        </>
      )}

      {/*
        P5.7.5.C — question de consentement (P5.7.5.B fail-closed) : posée
        uniquement par « Créer une interface » / un premier enregistrement
        quand la table n'existe pas encore. La promesse du hook `ask()` est
        résolue par ces deux boutons ; sans réponse, rien n'est écrit.
      */}
      {consentResolver && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="gristblocks-consent"
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.35)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1001,
          }}
        >
          <div
            style={{
              background: "#fff",
              borderRadius: 8,
              padding: 20,
              minWidth: 420,
              boxShadow: "0 8px 30px rgba(0,0,0,0.25)",
            }}
          >
            <p style={{ marginTop: 0, fontSize: 14, color: "#333" }}>
              Créer la table interne « Gristblocks_Interfaces » dans ce document ?
              Elle stocke les interfaces de GristBlocks, à raison d'une ligne par
              interface.
            </p>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button
                type="button"
                style={{
                  padding: "6px 14px",
                  borderRadius: 4,
                  border: "1px solid #2f6fed",
                  background: "#2f6fed",
                  color: "#fff",
                  cursor: "pointer",
                }}
                onClick={() => {
                  const resolve = consentResolver;
                  setConsentResolver(null);
                  resolve(true);
                }}
              >
                Autoriser
              </button>
              <button
                type="button"
                style={{
                  padding: "6px 14px",
                  borderRadius: 4,
                  border: "1px solid #ccc",
                  background: "#fff",
                  cursor: "pointer",
                }}
                onClick={() => {
                  const resolve = consentResolver;
                  setConsentResolver(null);
                  resolve(false);
                }}
              >
                Refuser
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ⚠️ P6.B — suppression / conflits : dialogue générique. */}
      <ConfirmDialog dialog={dialog} />
    </div>
  );
}

// --- Montage (mode page autonome) -------------------------------------------
const mountNode = typeof document !== "undefined" ? document.getElementById("root") : null;
if (mountNode) {
  /*
    ⚠️ P5.7.3.B — frontière Grist, AVANT le rendu.

    `initGristHost()` n'agit QUE si la page se déclare widget Grist (SDK
    chargé ET marqueur explicite). En standalone, elle rend `false` sans rien
    appeler : le Studio reste strictement inchangé.

    Elle ne rend aucune donnée et n'ouvre aucune souscription : c'est le seul
    `grist.ready({ requiredAccess: "full" })`, mémoïsé.

    On n'attend PAS la promesse : le Studio ne doit pas dépendre de l'hôte
    pour s'afficher. Un hôte lent ou absent ne bloque pas le rendu.
  */
  void initGristHost();

  createRoot(mountNode).render(<StudioPage />);
}

export { StudioPage };
