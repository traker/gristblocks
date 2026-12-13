/**
 * GristBlocks — P7.15 : lecteurs audio et vidéo LOCAUX (HTML5).
 *
 * ## Pourquoi des variantes
 *
 * Les composants natifs `audio` et `video` chargent leur lecteur en **lazy** :
 * au dépôt comme au rechargement, ils suspendent et la zone de prévisualisation
 * reste vide (mesuré P7.9/P7.15). Ces variantes utilisent les balises HTML5
 * natives, **sans chargement paresseux**.
 *
 * ⚠️ `src` est une URL **externe** : ces types sont donc ouverts en **mode
 * natif uniquement** (comme `image`, `fileViewer`).
 */
import { BoolControl } from "comps/controls/boolControl";
import { StringControl } from "comps/controls/codeControl";
import { UICompBuilder, withDefault } from "comps/generators";
import { NameConfigHidden } from "comps/generators/withExposing";
import { Section, sectionNames } from "lowcoder-design";
import React from "react";

function messageView(text: string) {
  return (
    <div
      style={{
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 8,
        color: "#5f6368",
        fontSize: 13,
        textAlign: "center",
        boxSizing: "border-box",
      }}
    >
      {text}
    </div>
  );
}

const AudioBase = new UICompBuilder(
  {
    src: withDefault(StringControl, ""),
    controls: BoolControl.DEFAULT_TRUE,
    autoplay: BoolControl,
    loop: BoolControl,
  },
  (props) =>
    props.src.trim() === "" ? (
      messageView("Renseignez une URL audio.")
    ) : (
      <audio
        src={props.src}
        controls={props.controls}
        autoPlay={props.autoplay}
        loop={props.loop}
        style={{ width: "100%" }}
      />
    )
)
  .setPropertyViewFn((children) => (
    <Section name={sectionNames.basic}>
      {children.src.propertyView({ label: "URL audio" })}
      {children.controls.propertyView({ label: "Contrôles" })}
      {children.autoplay.propertyView({ label: "Lecture automatique" })}
      {children.loop.propertyView({ label: "Boucle" })}
    </Section>
  ))
  .setExposeStateConfigs([NameConfigHidden])
  .build();

const VideoBase = new UICompBuilder(
  {
    src: withDefault(StringControl, ""),
    controls: BoolControl.DEFAULT_TRUE,
    autoplay: BoolControl,
    loop: BoolControl,
  },
  (props) =>
    props.src.trim() === "" ? (
      messageView("Renseignez une URL vidéo.")
    ) : (
      <video
        src={props.src}
        controls={props.controls}
        autoPlay={props.autoplay}
        loop={props.loop}
        style={{ width: "100%", height: "100%", objectFit: "contain", background: "#000" }}
      />
    )
)
  .setPropertyViewFn((children) => (
    <Section name={sectionNames.basic}>
      {children.src.propertyView({ label: "URL vidéo" })}
      {children.controls.propertyView({ label: "Contrôles" })}
      {children.autoplay.propertyView({ label: "Lecture automatique" })}
      {children.loop.propertyView({ label: "Boucle" })}
    </Section>
  ))
  .setExposeStateConfigs([NameConfigHidden])
  .build();

export const GbAudioComp = AudioBase;
export const GbVideoComp = VideoBase;
