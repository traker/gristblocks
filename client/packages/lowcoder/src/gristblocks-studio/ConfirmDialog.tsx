/**
 * GristBlocks — P6.B : dialogue de confirmation générique.
 *
 * Remplace les dialogues ad hoc pour les actions de gestion (supprimer,
 * conflit de sauvegarde). Le parent fournit le message et la LISTE des boutons ;
 * ce composant ne décide rien.
 *
 * ⚠️ Il ne remplace pas le dialogue « Enregistrer / Abandonner / Annuler » de
 * `InterfaceBar` (décision D3), dont les libellés et l'ordre sont figés par un
 * test. Il s'y ajoute pour les actions nouvelles.
 */
import React from "react";

export interface DialogButton {
  readonly label: string;
  readonly onClick: () => void;
  readonly testId?: string;
  /** Bouton destructif (supprimer, écraser) : mis en évidence. */
  readonly danger?: boolean;
}

export interface DialogSpec {
  readonly message: string;
  readonly buttons: readonly DialogButton[];
}

export function ConfirmDialog(props: { dialog: DialogSpec | null }) {
  const { dialog } = props;
  if (!dialog) return null;
  return (
    <div
      role="dialog"
      aria-modal="true"
      data-testid="gristblocks-dialog"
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
          minWidth: 380,
          maxWidth: 560,
          boxShadow: "0 8px 30px rgba(0,0,0,0.25)",
        }}
      >
        <p style={{ marginTop: 0, fontSize: 14, color: "#333", lineHeight: 1.45 }}>
          {dialog.message}
        </p>
        <div style={{ display: "flex", gap: 8, justifyContent: "flex-end", flexWrap: "wrap" }}>
          {dialog.buttons.map((button) => (
            <button
              key={button.label}
              type="button"
              onClick={button.onClick}
              data-testid={button.testId}
              style={{
                padding: "4px 10px",
                borderRadius: 4,
                border: `1px solid ${button.danger ? "#b3261e" : "#ccc"}`,
                background: button.danger ? "#b3261e" : "#fff",
                color: button.danger ? "#fff" : "#333",
                cursor: "pointer",
                fontSize: 13,
              }}
            >
              {button.label}
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}

export default ConfirmDialog;