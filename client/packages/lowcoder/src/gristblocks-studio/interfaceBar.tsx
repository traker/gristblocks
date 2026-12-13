/**
 * GristBlocks — P5.7.5.C : bandeau supérieur compact et permanent.
 *
 * ## Rôle
 *
 * Un composant PRÉSENTATIONNEL : toutes les décisions (chargement, garde,
 * sauvegarde, consentement, navigation) restent dans `studioPage` / la couche
 * de session. Le bandeau affiche et transmet les gestes :
 *   - le sélecteur des interfaces enregistrées (`interfacesStore`) ;
 *   - la bascule Runtime / Studio (démarrage : Runtime) ;
 *   - « Renommer » (nom LOCAL, décision D1) et « Enregistrer » — Studio seul ;
 *   - l'état vide explicite et « Créer une interface » (décision D2) ;
 *   - le dialogue « Enregistrer / Abandonner / Annuler » (décision D3).
 *
 * ⚠️ Aucun état de stockage ici : `interfaces`, `dirty`, `pendingName` viennent
 * du parent. Le nom en attente est édité localement puis remonté par
 * `onRenameCommit` — c'est le parent qui décide s'il est sale.
 */

import React, { useEffect, useRef, useState } from "react";
import type { PersistedInterface, PendingNavigation } from "@gristblocks/grist-bridge";

export type BarMode = "runtime" | "studio";

export interface InterfaceBarProps {
  /** Mode courant — démarrage : « runtime » (posé par le parent). */
  readonly mode: BarMode;
  readonly onModeChange: (mode: BarMode) => void;
  /** Interfaces enregistrées, telles que lues dans `Gristblocks_Interfaces`. */
  readonly interfaces: readonly PersistedInterface[];
  /** Interface courante (null : aucune sélection — état vide ou hors document). */
  readonly currentId: number | null;
  /** Nom en attente (affiché à la place du nom enregistré, décision D1). */
  readonly pendingName: string;
  /** Vrai quand DSL ou nom diffèrent de la dernière sauvegarde/chargement. */
  readonly dirty: boolean;
  /** Vrai en contexte widget : la table existe ou peut être créée avec consentement. */
  readonly canWrite: boolean;
  /** Message d'état du parent (chargement, sauvegarde, erreur de garde). */
  readonly statusMessage: string | null;
  readonly isErrorStatus: boolean;
  readonly onSelectInterface: (id: number) => void;
  readonly onCreateInterface: () => void;
  /** Valide le nom en attente (rentrée locale, décision D1) — aucune écriture. */
  readonly onRenameCommit: (nom: string) => void;
  readonly onSave: () => void;
  /** « Abandonner » : recharger l'interface stockée, perdre les modifications. */
  readonly onDiscardChanges: () => void;
  /** Dialogue de modifications non enregistrées (décision D3). */
  readonly confirm: { readonly message: string } | null;
  readonly onConfirmSave: () => void;
  readonly onConfirmDiscard: () => void;
  readonly onCancelConfirm: () => void;
  /**
   * ⚠️ P6.B — gestion des interfaces (facultatif).
   *
   * Optionnels pour ne pas casser les rendus qui ne les fournissent pas (tests
   * de la barre) : la rangée « Gestion » n'apparaît que si au moins une action
   * est branchée.
   */
  readonly isDefault?: boolean;
  readonly onSetDefault?: () => void;
  readonly onDuplicate?: () => void;
  readonly onDelete?: () => void;
  readonly onExport?: () => void;
  readonly onImportFile?: (file: File) => void;
  /** ⚠️ P7.17 — mémoriser l'interface pour la vue Grist courante. */
  readonly onBindView?: () => void;
}

const BAR_STYLE: React.CSSProperties = {
  display: "flex",
  alignItems: "center",
  gap: 8,
  padding: "6px 12px",
  borderBottom: "1px solid #ddd",
  background: "#fafafa",
  flexWrap: "wrap",
  minHeight: 42,
  boxSizing: "border-box",
};

const BUTTON_STYLE: React.CSSProperties = {
  padding: "4px 10px",
  borderRadius: 4,
  border: "1px solid #ccc",
  background: "#fff",
  cursor: "pointer",
  fontSize: 13,
};

const buttonStyle = (active: boolean, disabled = false): React.CSSProperties => ({
  ...BUTTON_STYLE,
  background: active ? "#2f6fed" : "#fff",
  color: active ? "#fff" : "#333",
  borderColor: active ? "#2f6fed" : "#ccc",
  cursor: disabled ? "default" : "pointer",
  opacity: disabled ? 0.55 : 1,
});

export function InterfaceBar(props: InterfaceBarProps) {
  const {
    mode,
    onModeChange,
    interfaces,
    currentId,
    pendingName,
    dirty,
    canWrite,
    statusMessage,
    isErrorStatus,
    onSelectInterface,
    onCreateInterface,
    onRenameCommit,
    onSave,
    onDiscardChanges,
    confirm,
    onConfirmSave,
    onConfirmDiscard,
    onCancelConfirm,
    isDefault = false,
    onSetDefault,
    onDuplicate,
    onDelete,
    onExport,
    onImportFile,
    onBindView,
  } = props;

  // « Renommer » : édition LOCALE du nom (décision D1) — rien n'est écrit ici.
  const [renaming, setRenaming] = useState(false);
  const [nameDraft, setNameDraft] = useState(pendingName);
  const nameInputRef = useRef<HTMLInputElement | null>(null);
  const importInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (renaming) {
      setNameDraft(pendingName);
      nameInputRef.current?.focus();
      nameInputRef.current?.select();
    }
  }, [renaming, pendingName]);

  const commitRename = () => {
    const trimmed = nameDraft.trim();
    setRenaming(false);
    if (trimmed !== "" && trimmed !== pendingName) onRenameCommit(trimmed);
  };

  /*
    ⚠️ Le bouton reste visible DÈS QU'ON PEUT ÉCRIRE.

    Il était conditionné à `interfaces.length === 0` : dès la première
    création, il disparaissait — et plus rien ne permettait d'en créer une
    seconde. Or c'est le SEUL point d'entrée de la création.

    `canWrite` continue de protéger le cas « hors document Grist » : sans
    droit d'écriture, le bouton n'a pas lieu d'être.
  */
  const showCreate = canWrite;

  return (
    <div style={BAR_STYLE} data-testid="gristblocks-interface-bar">
      <strong style={{ fontSize: 13, color: "#333" }}>GristBlocks</strong>

      {/*
        Sélecteur des interfaces enregistrées. En état vide : désactivé, avec
        le libellé d'état explicite — jamais de création automatique ici.
      */}
      <select
        data-testid="gristblocks-interface-select"
        aria-label="Interface"
        value={currentId == null ? "" : String(currentId)}
        disabled={interfaces.length === 0}
        onChange={(e) => {
          const id = Number(e.target.value);
          if (Number.isInteger(id)) onSelectInterface(id);
        }}
        style={{ ...BUTTON_STYLE, maxWidth: 220 }}
      >
        {interfaces.length === 0 ? (
          <option value="">{canWrite ? "Aucune interface enregistrée" : "Hors document Grist"}</option>
        ) : (
          <>
            {/*
              ⚠️ P6.B — ÉTAT VIDE AVEC des interfaces existantes.

              Après une suppression (ou un abandon), `currentId` vaut null. Un
              `<select>` dont `value` ne correspond à AUCUNE option affiche la
              première : l'écran laissait croire que « Mon interface » était
              sélectionnée alors que le canvas était vide. L'option explicite
              rend l'état vrai.
            */}
            {currentId == null && (
              <option value="">— aucune interface sélectionnée —</option>
            )}
            {interfaces.map((item) => (
              <option key={item.id} value={String(item.id)}>
                {item.estParDefaut ? `★ ${item.nom}` : item.nom}
              </option>
            ))}
          </>
        )}
      </select>

      {showCreate && (
        <button type="button" style={buttonStyle(false)} onClick={onCreateInterface} data-testid="gristblocks-create-interface">
          Créer une interface
        </button>
      )}

      {/*
        ⚠️ Message d'état DANS LE FLUX, juste avant la bascule.

        Il portait `marginLeft: "auto"` — mais la bascule le porte désormais
        aussi, et deux `auto` se PARTAGENT l'espace libre : le bouton se
        serait retrouvé au milieu du vide, pas à l'extrême droite.

        Un seul élément absorbe donc l'espace : la bascule. Le message reste
        collé à sa gauche.
      */}
      <span
        style={{
          fontSize: 12,
          color: isErrorStatus ? "#c0392b" : "#666",
          maxWidth: "45%",
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
        title={statusMessage ?? undefined}
        data-testid="gristblocks-bar-status"
      >
        {statusMessage ?? ""}
      </span>


      {/*
        Commandes du Studio seul : le Runtime n'édite rien. « Enregistrer »
        n'est actif qu'en présence de modifications (DSL ou nom, décision D1).
      */}
      {/*
        ⚠️ P6.B — commandes visibles aussi pour un store VIDE modifié.

        L'état vide n'est « sale » que si des composants y ont été déposés
        (`blankHasEdits`). Sans cette condition, ce contenu était impossible à
        enregistrer : « Enregistrer » n'apparaissait qu'avec une interface
        courante. Il est désormais possible de sauver ce travail, ce qui crée
        une nouvelle interface.
      */}
      {mode === "studio" && (currentId != null || dirty) && (
        <>
          {renaming ? (
            <input
              ref={nameInputRef}
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter") commitRename();
                if (e.key === "Escape") setRenaming(false);
              }}
              onBlur={commitRename}
              aria-label="Nom de l'interface"
              style={{ ...BUTTON_STYLE, width: 180 }}
            />
          ) : (
            <button type="button" style={buttonStyle(false)} onClick={() => setRenaming(true)}>
              Renommer
            </button>
          )}
          <button
            type="button"
            style={buttonStyle(dirty)}
            disabled={!dirty}
            onClick={onSave}
            data-testid="gristblocks-save"
            title={dirty ? "Enregistrer le nom et le DSL courants" : "Aucune modification à enregistrer"}
          >
            Enregistrer
          </button>
          {onBindView && canWrite && (
            <button
              type="button"
              style={buttonStyle(false)}
              onClick={onBindView}
              data-testid="gristblocks-bind-view"
              title="Afficher cette interface dans cette vue Grist (mémorisé dans les options du widget)"
            >
              Lier à cette vue
            </button>
          )}
        </>
      )}

      {/*
        ⚠️ P6.B — RANGÉE « GESTION » (Studio, interface courante).

        Elle est séparée des commandes d'édition (Renommer/Enregistrer) parce
        que ce sont des actions de CYCLE DE VIE : elles touchent d'autres lignes
        (modèle par défaut), créent ou détruisent des interfaces. Les actions
        destructives/écrivantes sont désactivées sans `canWrite` ; l'export, en
        lecture seule, reste disponible.
      */}
      {mode === "studio" &&
        currentId != null &&
        (onSetDefault || onDuplicate || onDelete || onExport || onImportFile) && (
          <div
            data-testid="gristblocks-manage"
            style={{
              display: "flex",
              gap: 8,
              flexBasis: "100%",
              alignItems: "center",
              paddingTop: 2,
            }}
          >
            <span style={{ fontSize: 12, color: "#666" }}>Gestion</span>
            <button
              type="button"
              style={buttonStyle(false, !canWrite || isDefault || !onSetDefault)}
              disabled={!canWrite || isDefault || !onSetDefault}
              onClick={onSetDefault}
              data-testid="gristblocks-set-default"
              title={
                isDefault
                  ? "Cette interface est déjà le modèle par défaut"
                  : "Faire de cette interface le modèle par défaut"
              }
            >
              {isDefault ? "★ Par défaut" : "Définir par défaut"}
            </button>
            <button
              type="button"
              style={buttonStyle(false, !canWrite || !onDuplicate)}
              disabled={!canWrite || !onDuplicate}
              onClick={onDuplicate}
              data-testid="gristblocks-duplicate"
              title="Créer une copie de l'interface courante"
            >
              Dupliquer
            </button>
            <button
              type="button"
              style={buttonStyle(false, !onExport)}
              disabled={!onExport}
              onClick={onExport}
              data-testid="gristblocks-export"
              title="Télécharger l'interface courante en JSON"
            >
              Exporter
            </button>
            <button
              type="button"
              style={buttonStyle(false, !canWrite || !onImportFile)}
              disabled={!canWrite || !onImportFile}
              onClick={() => importInputRef.current?.click()}
              data-testid="gristblocks-import"
              title="Créer une interface à partir d'un fichier JSON"
            >
              Importer…
            </button>
            <input
              ref={importInputRef}
              type="file"
              accept=".json,application/json"
              style={{ display: "none" }}
              data-testid="gristblocks-import-input"
              onChange={(e) => {
                const file = e.target.files && e.target.files[0];
                // ⚠️ Remis à vide AVANT le traitement : réimporter le même
                // fichier déclenche à nouveau onChange.
                e.target.value = "";
                if (file && onImportFile) onImportFile(file);
              }}
            />
            <button
              type="button"
              style={{ ...buttonStyle(false, !canWrite || !onDelete), color: "#b3261e" }}
              disabled={!canWrite || !onDelete}
              onClick={onDelete}
              data-testid="gristblocks-delete"
              title="Supprimer définitivement cette interface"
            >
              Supprimer
            </button>
          </div>
        )}

      {/*
        ⚠️ UN SEUL bouton pour basculer Runtime ↔ Studio.

        Il y avait DEUX boutons accolés (une barre segmentée). Outre qu'ils
        formaient deux éléments distincts là où l'on attend une bascule, rien
        n'indiquait lequel était ACTIF : les deux se ressemblaient, et seul un
        fond légèrement différent les distinguait.

        ## Convention retenue : le libellé dit la DESTINATION

        En Runtime, le bouton affiche « Studio » — cliquer mène au Studio. En
        Studio, il affiche « Runtime ». Le libellé décrit donc ce qui VA SE
        PRODUIRE, ce qui lève l'ambiguïté d'un bouton montrant un état sans
        dire l'action.

        Le Runtime est le mode de DÉMARRAGE : il montre l'interface exécutée,
        sans palette ni inspecteur.
      */}
      <button
        type="button"
        /*
          ⚠️ `marginLeft: "auto"` pousse le bouton à l'EXTRÊME DROITE.

          La barre est un flex en `flexWrap: wrap` : `auto` absorbe tout
          l'espace libre à sa gauche. Conséquence voulue : la position du
          bouton ne dépend PAS du nombre d'éléments qui le précèdent.

          C'est ce qui évite le décalage à chaque bascule — les commandes du
          Studio (Renommer, Enregistrer, Abandonner) n'apparaissent qu'en mode
          Studio et pousseraient le bouton s'il suivait le flux.
        */
        style={{ ...buttonStyle(false), marginLeft: "auto" }}
        onClick={() => onModeChange(mode === "runtime" ? "studio" : "runtime")}
        data-testid="gristblocks-mode-toggle"
        aria-label={mode === "runtime" ? "Passer en Studio" : "Passer en Runtime"}
        title={mode === "runtime" ? "Passer en Studio" : "Passer en Runtime"}
      >
        {mode === "runtime" ? "Studio" : "Runtime"}
      </button>


      {/*
        Dialogue « modifications non enregistrées » (décision D3) :
        Enregistrer / Abandonner / Annuler. Un échec de sauvegarde referme le
        dialogue et annule la navigation — le parent conserve les modifications.
      */}
      {confirm && (
        <div
          role="dialog"
          aria-modal="true"
          data-testid="gristblocks-confirm"
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.35)",
            display: "flex",
            alignItems: "center",
            justifyContent: "center",
            zIndex: 1000,
          }}
        >
          <div
            style={{
              background: "#fff",
              borderRadius: 8,
              padding: 20,
              minWidth: 380,
              boxShadow: "0 8px 30px rgba(0,0,0,0.25)",
            }}
          >
            <p style={{ marginTop: 0, fontSize: 14, color: "#333" }}>{confirm.message}</p>
            <div style={{ display: "flex", gap: 8, justifyContent: "flex-end" }}>
              <button type="button" style={buttonStyle(false)} onClick={onConfirmSave}>
                Enregistrer
              </button>
              <button
                type="button"
                style={buttonStyle(false)}
                onClick={onConfirmDiscard}
                data-testid="gristblocks-confirm-discard"
              >
                Abandonner
              </button>
              <button
                type="button"
                style={buttonStyle(false)}
                onClick={onCancelConfirm}
                data-testid="gristblocks-confirm-cancel"
              >
                Annuler
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

export default InterfaceBar;
