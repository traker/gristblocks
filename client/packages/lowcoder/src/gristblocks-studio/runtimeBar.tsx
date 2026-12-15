/**
 * GristBlocks — P7.17 : barre RUNTIME épurée.
 *
 * En Runtime (ce que voit l'utilisateur final dans Grist), la barre complète du
 * Studio (création, renommage, enregistrement, gestion) n'a pas lieu d'être.
 * On ne garde que :
 *   - l'identité « GristBlocks » et le nom de l'interface affichée ;
 *   - un bouton discret **Studio** pour ouvrir l'éditeur.
 */
import React from "react";

export interface RuntimeBarProps {
  readonly interfaceName: string | null;
  readonly onOpenStudio: () => void;
  /**
   * ⚠️ P7.18 — en widget Grist, l'accès au Studio passe par « Open
   * configuration » (menu de la section). Le bouton n'est conservé que hors
   * widget (standalone/dev), sinon il n'y aurait aucun moyen d'ouvrir l'éditeur.
   */
  readonly showStudioButton?: boolean;
}

export default function RuntimeBar({
  interfaceName,
  onOpenStudio,
  showStudioButton = true,
}: RuntimeBarProps) {
  return (
    <div
      data-testid="gristblocks-runtime-bar"
      style={{
        display: "flex",
        alignItems: "center",
        gap: 8,
        padding: "6px 12px",
        borderBottom: "1px solid #eee",
        background: "#fafafa",
        minHeight: 42,
        boxSizing: "border-box",
        fontSize: 13,
        color: "#3c4043",
      }}
    >
      <strong>GristBlocks</strong>
      {interfaceName && <span style={{ color: "#5f6368" }}>· {interfaceName}</span>}
      {showStudioButton && (
      <button
        type="button"
        data-testid="gristblocks-open-studio"
        onClick={onOpenStudio}
        title="Ouvrir le Studio"
        style={{
          marginLeft: "auto",
          padding: "4px 10px",
          borderRadius: 4,
          border: "1px solid #ccc",
          background: "#fff",
          cursor: "pointer",
          fontSize: 13,
        }}
      >
        Studio
      </button>
      )}
    </div>
  );
}
