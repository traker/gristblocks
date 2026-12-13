/**
 * GristBlocks — P7.B : diagramme Mermaid LOCAL, 100 % offline.
 *
 * ## Pourquoi un composant local
 *
 * Le composant `mermaid` de Lowcoder est **distant** (`remoteComp`, paquet
 * `lowcoder-comps`) : sa vue charge le code par `import()` depuis un CDN. Ici,
 * la bibliothèque `mermaid` est importée **localement** (dépendance déclarée),
 * en **import dynamique** pour ne pas alourdir le bundle initial.
 *
 * ## Sécurité
 *
 * `mermaid.initialize({ securityLevel: "strict" })` : le HTML des libellés est
 * assaini, les liens `javascript:` sont neutralisés.
 *
 * ## ⚠️ Le code est du TEXTE, pas du JavaScript
 *
 * Champ `StringControl` : le contenu est stocké littéralement (aucune
 * évaluation), puis passé à `mermaid.render`. La garde DSL continue de refuser
 * les expressions `{{…}}` en mode strict.
 */
import { StringControl } from "comps/controls/codeControl";
import { UICompBuilder, withDefault } from "comps/generators";
import { NameConfigHidden } from "comps/generators/withExposing";
import { Section, sectionNames } from "lowcoder-design";
import React, { useEffect, useRef, useState } from "react";

const DEFAULT_MERMAID = `graph TD
  A[Début] --> B[Données Grist]
  B --> C[Interface]`;

const childrenMap = {
  code: withDefault(StringControl, DEFAULT_MERMAID),
};

/** Vue : l'import de `mermaid` et le rendu asynchrone vivent DANS ce composant. */
function MermaidView(props: { code: string }) {
  const [svg, setSvg] = useState("");
  const [error, setError] = useState("");
  /** Id unique par instance : `mermaid.render` exige un id stable et unique. */
  const idRef = useRef(`gb-mermaid-${Math.random().toString(36).slice(2)}`);

  useEffect(() => {
    let alive = true;
    setSvg("");
    setError("");
    (async () => {
      const mermaid = (await import("mermaid")).default;
      mermaid.initialize({ startOnLoad: false, securityLevel: "strict" });
      const result = await mermaid.render(idRef.current, props.code);
      if (alive) setSvg(result.svg);
    })().catch((cause: unknown) => {
      if (alive) setError(cause instanceof Error ? cause.message : String(cause));
    });
    return () => {
      alive = false;
    };
  }, [props.code]);

  if (error) {
    return (
      <div
        style={{
          height: "100%",
          display: "flex",
          alignItems: "center",
          justifyContent: "center",
          padding: 12,
          color: "#b3261e",
          fontSize: 13,
          textAlign: "center",
          boxSizing: "border-box",
        }}
      >
        Diagramme Mermaid invalide : {error}
      </div>
    );
  }

  return (
    <div
      data-testid="gristblocks-mermaid"
      style={{
        height: "100%",
        width: "100%",
        overflow: "auto",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        boxSizing: "border-box",
      }}
      // ⚠️ SVG produit par mermaid, en `securityLevel: "strict"` (HTML assaini).
      dangerouslySetInnerHTML={{ __html: svg }}
    />
  );
}

const MermaidBase = new UICompBuilder(childrenMap, (props) => (
  <MermaidView code={props.code} />
))
  .setPropertyViewFn((children) => (
    <Section name={sectionNames.basic}>
      {children.code.propertyView({ label: "Diagramme (Mermaid)" })}
    </Section>
  ))
  .setExposeStateConfigs([NameConfigHidden])
  .build();

/*
  ⚠️ P7.2 — même correction que pour les graphiques : `autoHeight()` est vrai
  par défaut, ce qui ne laissait que les poignées horizontales. Le diagramme
  doit pouvoir être redimensionné en hauteur.
*/
export const GbMermaidComp = class extends MermaidBase {
  override autoHeight(): boolean {
    return false;
  }
};
