/**
 * GristBlocks — composant LOC AL « Pièces jointes » (`gbAttachments`).
 *
 * ## Ce qu'il fait
 *
 * Il lit une **Query `grist`**, prend une **colonne `Attachments`**, et affiche
 * les fichiers du document Grist :
 *
 *   - images → vignettes cliquables ;
 *   - autres fichiers → cartes avec nom + lien de téléchargement.
 *
 * ## Pourquoi un composant local
 *
 * L'URL d'une pièce jointe n'est **pas connue de l'auteur** : elle dépend d'un
 * **jeton temporaire** fourni par Grist (`getAccessToken({readOnly:true})`).
 * Le composant `image` natif attend une URL saisie ; en strict, aucune
 * expression ne peut la calculer.
 *
 * ## Mesures (document réel, 2026-12-12)
 *
 *   - cellule `fetchTable` : `["L", 34]` (liste encodée) ;
 *   - `${baseUrl}/attachments/34/download` **sans jeton** → **403** ;
 *   - avec `?auth=<jeton>` → **200** ;
 *   - `_grist_Attachments` lisible (fileName, fileType, imageHeight).
 *
 * ⚠️ Aucune expression, aucun contrôle JSON : `dataQuery` et le nom de colonne
 * sont des chaînes littérales. Le jeton n'est **jamais** écrit dans le DSL.
 */
import { BoolControl } from "comps/controls/boolControl";
import { NumberControl, StringControl } from "comps/controls/codeControl";
import QuerySelectControl from "comps/controls/querySelectControl";
import QueryColumnSelectControl from "comps/controls/queryColumnSelectControl";
import { SELECTED_RECORD, useGristSelectedRecord } from "gristblocks-studio/gristSelectedRecord";
import { dropdownControl } from "comps/controls/dropdownControl";
import { EditorContext } from "comps/editorState";
import { UICompBuilder, withDefault } from "comps/generators";
import { NameConfigHidden } from "comps/generators/withExposing";
import { default as Carousel } from "antd/es/carousel";
import { controlItem, Section, sectionNames } from "lowcoder-design";
import React, { useContext, useEffect, useRef, useState } from "react";
import {
  attachmentUrl,
  buildAttachmentMetaMap,
  collectAttachmentIds,
  imageAttachmentIds,
  isImageAttachment,
  pickAttachment,
  type GristAttachmentMeta,
} from "./gbAttachments";

interface WidgetToken {
  readonly baseUrl: string;
  readonly token: string;
  readonly expiresAt: number;
}

const EMPTY_META = new Map<number, GristAttachmentMeta>();

function messageView(text: string) {
  return (
    <div
      style={{
        height: "100%",
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        padding: 12,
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

function AttachmentsView(props: {
  dataQuery: string;
  sourceMode: string;
  expression: unknown;
  attachmentField: string;
  layout: string;
  thumbSize: number;
  attachmentIndex: number;
  imageFit: string;
  carouselAutoplay: boolean;
  carouselDots: boolean;
  maxItems: number;
}) {
  const editorState = useContext(EditorContext);
  const selectedRecord = useGristSelectedRecord();
  const [meta, setMeta] = useState<Map<number, GristAttachmentMeta>>(EMPTY_META);
  const [token, setToken] = useState<WidgetToken | null>(null);
  const [error, setError] = useState("");
  const timerRef = useRef<number | undefined>(undefined);

  // --- Jeton + métadonnées : une fois au montage -------------------------
  useEffect(() => {
    let cancelled = false;
    const grist = (window as unknown as { grist?: any }).grist;
    const docApi = grist?.docApi;
    if (!docApi?.getAccessToken) {
      setError("Jeton Grist indisponible (mode démo ou SDK absent).");
      return;
    }

    const loadToken = async () => {
      try {
        const info = await docApi.getAccessToken({ readOnly: true });
        if (cancelled) return;
        if (!info?.baseUrl || !info?.token) {
          setError("Grist n'a pas fourni d'URL de pièces jointes.");
          return;
        }
        const ttl = Number(info.ttlMsecs) || 5 * 60 * 1000;
        setToken({
          baseUrl: info.baseUrl,
          token: info.token,
          expiresAt: Date.now() + ttl,
        });
        const refreshIn = Math.max(30_000, ttl - 60_000);
        timerRef.current = window.setTimeout(loadToken, refreshIn);
      } catch {
        if (!cancelled) setError("Impossible d'obtenir le jeton Grist.");
      }
    };

    void loadToken();
    docApi
      .fetchTable("_grist_Attachments")
      .then((columns: unknown) => {
        if (!cancelled) setMeta(buildAttachmentMetaMap(columns));
      })
      .catch(() => {
        // Métadonnées facultatives : on garde des noms de repli.
      });

    return () => {
      cancelled = true;
      if (timerRef.current !== undefined) window.clearTimeout(timerRef.current);
    };
  }, []);

  /*
    ⚠️ P7.26 — source au choix : Query / Expression `{{ query.data }}` / auto.
  */
  const mode =
    props.sourceMode === "query" || props.sourceMode === "expression"
      ? props.sourceMode
      : props.dataQuery
        ? "query"
        : props.expression !== "" && props.expression !== undefined && props.expression !== null
          ? "expression"
          : "query";

  if (mode === "query" && !props.dataQuery) return messageView("Choisissez une Query source.");
  /*
    ⚠️ Le champ est TRIMMÉ : mesuré sur un vrai widget, le nom de colonne
    stocké peut contenir un retour à la ligne (`"logo\n"`), et une clé
    inexistante ferait disparaître toutes les pièces jointes.
  */
  const attachmentField = props.attachmentField.trim();
  if (!attachmentField) {
    return messageView("Renseignez la colonne de pièces jointes.");
  }

  let rows: unknown[] = [];
  if (mode === "expression") {
    let evaluated: unknown = props.expression;
    if (typeof evaluated === "string") {
      try {
        evaluated = JSON.parse(evaluated);
      } catch {
        evaluated = null;
      }
    }
    rows = Array.isArray(evaluated) ? evaluated : [];
  } else if (props.dataQuery === SELECTED_RECORD) {
    rows = selectedRecord ? [selectedRecord] : [];
  } else {
    const info = editorState?.queryCompInfoList().find((item) => item.name === props.dataQuery);
    if (!info) return messageView(`Query « ${props.dataQuery} » introuvable.`);
    const data = (info.data as { data?: unknown } | undefined)?.data;
    rows = Array.isArray(data) ? data : [];
  }
  const ids = collectAttachmentIds(rows, attachmentField);

  if (error) return messageView(error);
  if (!token) return messageView("Chargement des pièces jointes…");
  if (ids.length === 0) {
    return messageView("Aucune pièce jointe dans cette colonne.");
  }

  const thumbSize = Number.isFinite(props.thumbSize) && props.thumbSize > 0
    ? props.thumbSize
    : 120;

  const images = imageAttachmentIds(ids, meta);
  const ignoredDocs = ids.length - images.length;
  const fit = props.imageFit === "contain" ? "contain" : "cover";

  if (props.layout === "image") {
    if (images.length === 0) {
      return messageView(
        ignoredDocs > 0
          ? `Aucune image (${ignoredDocs} document${ignoredDocs > 1 ? "s" : ""} ignoré${ignoredDocs > 1 ? "s" : ""}).`
          : "Aucune image dans cette colonne."
      );
    }
    const chosen = pickAttachment(images, props.attachmentIndex);
    if (chosen === undefined) return messageView("Aucune image dans cette colonne.");
    const name = meta.get(chosen)?.fileName ?? `pièce jointe #${chosen}`;
    const url = attachmentUrl(token.baseUrl, token.token, chosen);
    return (
      <a
        href={url}
        target="_blank"
        rel="noreferrer"
        referrerPolicy="no-referrer"
        title={name}
        style={{ display: "block", height: "100%", width: "100%", overflow: "hidden" }}
      >
        <img
          src={url}
          alt={name}
          loading="lazy"
          referrerPolicy="no-referrer"
          style={{ width: "100%", height: "100%", objectFit: fit, background: "#f7f8fa" }}
        />
      </a>
    );
  }

  if (props.layout === "carousel") {
    if (images.length === 0) {
      return messageView(
        ignoredDocs > 0
          ? `Aucune image (${ignoredDocs} document${ignoredDocs > 1 ? "s" : ""} ignoré${ignoredDocs > 1 ? "s" : ""}).`
          : "Aucune image dans cette colonne."
      );
    }
    const limit = Number.isFinite(props.maxItems) && props.maxItems > 0
      ? Math.min(Math.trunc(props.maxItems), 200)
      : 20;
    const slides = images.slice(0, limit);
    return (
      <div style={{ height: "100%", display: "flex", flexDirection: "column" }}>
        <div style={{ flex: 1, minHeight: 0 }}>
          <Carousel
            autoplay={props.carouselAutoplay}
            dots={props.carouselDots}
            style={{ height: "100%" }}
          >
            {slides.map((id) => {
              const name = meta.get(id)?.fileName ?? `pièce jointe #${id}`;
              const url = attachmentUrl(token.baseUrl, token.token, id);
              return (
                <div key={id} style={{ height: "100%" }}>
                  <a
                    href={url}
                    target="_blank"
                    rel="noreferrer"
                    referrerPolicy="no-referrer"
                    style={{ display: "block", height: "100%", position: "relative" }}
                  >
                    <img
                      src={url}
                      alt={name}
                      referrerPolicy="no-referrer"
                      style={{
                        width: "100%",
                        height: "100%",
                        objectFit: fit,
                        background: "#f7f8fa",
                      }}
                    />
                    <span
                      style={{
                        position: "absolute",
                        left: 0,
                        right: 0,
                        bottom: 0,
                        padding: "2px 6px",
                        fontSize: 12,
                        background: "rgba(0, 0, 0, 0.45)",
                        color: "#fff",
                        overflow: "hidden",
                        textOverflow: "ellipsis",
                        whiteSpace: "nowrap",
                      }}
                    >
                      {name}
                    </span>
                  </a>
                </div>
              );
            })}
          </Carousel>
        </div>
        {ignoredDocs > 0 && (
          <div style={{ fontSize: 11, color: "#5f6368", textAlign: "center", padding: "2px 0" }}>
            {images.length} image{images.length > 1 ? "s" : ""} · {ignoredDocs} document
            {ignoredDocs > 1 ? "s" : ""} ignoré{ignoredDocs > 1 ? "s" : ""}
          </div>
        )}
      </div>
    );
  }

  if (props.layout === "list") {
    return (
      <div style={{ height: "100%", overflow: "auto", padding: 8, boxSizing: "border-box" }}>
        {ids.map((id) => {
          const metaItem = meta.get(id);
          const name = metaItem?.fileName ?? `pièce jointe #${id}`;
          const url = attachmentUrl(token.baseUrl, token.token, id);
          return (
            <div
              key={id}
              style={{
                display: "flex",
                gap: 8,
                alignItems: "center",
                padding: "6px 4px",
                borderBottom: "1px solid #eceff1",
                fontSize: 13,
              }}
            >
              <span aria-hidden>📄</span>
              <a
                href={url}
                target="_blank"
                rel="noreferrer"
                referrerPolicy="no-referrer"
                style={{ color: "#1a73e8", overflow: "hidden", textOverflow: "ellipsis" }}
              >
                {name}
              </a>
            </div>
          );
        })}
      </div>
    );
  }

  return (
    <div
      style={{
        height: "100%",
        overflow: "auto",
        padding: 8,
        boxSizing: "border-box",
        display: "grid",
        gridTemplateColumns: `repeat(auto-fill, minmax(${thumbSize}px, 1fr))`,
        gap: 8,
        alignContent: "start",
      }}
    >
      {ids.map((id) => {
        const metaItem = meta.get(id);
        const name = metaItem?.fileName ?? `pièce jointe #${id}`;
        const url = attachmentUrl(token.baseUrl, token.token, id);
        const image = isImageAttachment(metaItem);
        return (
          <a
            key={id}
            href={url}
            target="_blank"
            rel="noreferrer"
            referrerPolicy="no-referrer"
            title={name}
            style={{
              display: "flex",
              flexDirection: "column",
              gap: 4,
              padding: 4,
              border: "1px solid #eceff1",
              borderRadius: 6,
              color: "#3c4043",
              textDecoration: "none",
              background: "#fff",
              overflow: "hidden",
            }}
          >
            {image ? (
              <img
                src={url}
                alt={name}
                loading="lazy"
                referrerPolicy="no-referrer"
                style={{
                  width: "100%",
                  height: thumbSize,
                  objectFit: "cover",
                  borderRadius: 4,
                  background: "#f7f8fa",
                }}
              />
            ) : (
              <div
                style={{
                  height: thumbSize,
                  display: "flex",
                  alignItems: "center",
                  justifyContent: "center",
                  fontSize: 32,
                  background: "#f7f8fa",
                  borderRadius: 4,
                }}
                aria-hidden
              >
                📄
              </div>
            )}
            <span
              style={{
                fontSize: 12,
                overflow: "hidden",
                textOverflow: "ellipsis",
                whiteSpace: "nowrap",
              }}
            >
              {name}
            </span>
          </a>
        );
      })}
    </div>
  );
}

const AttachmentsBase = new UICompBuilder(
  {
    dataQuery: QuerySelectControl,
    sourceMode: dropdownControl(
      [
        { label: "Automatique", value: "auto" },
        { label: "Query + colonnes", value: "query" },
        { label: "Expression {{ query.data }}", value: "expression" },
      ],
      "auto"
    ),
    expression: withDefault(StringControl, ""),
    attachmentField: QueryColumnSelectControl,
    layout: dropdownControl(
      [
        { label: "Galerie de vignettes", value: "gallery" },
        { label: "Liste de fichiers", value: "list" },
        { label: "Image (une seule)", value: "image" },
        { label: "Carrousel d'images", value: "carousel" },
      ],
      "gallery"
    ),
    thumbSize: withDefault(NumberControl, 120),
    attachmentIndex: withDefault(NumberControl, 0),
    imageFit: dropdownControl(
      [
        { label: "Remplir (cover)", value: "cover" },
        { label: "Image entière (contain)", value: "contain" },
      ],
      "cover"
    ),
    carouselAutoplay: BoolControl.DEFAULT_TRUE,
    carouselDots: BoolControl.DEFAULT_TRUE,
    maxItems: withDefault(NumberControl, 20),
  },
  (props) => (
    <AttachmentsView
      dataQuery={props.dataQuery.value}
      sourceMode={props.sourceMode}
      expression={props.expression}
      attachmentField={props.attachmentField}
      layout={props.layout}
      thumbSize={Number(props.thumbSize)}
      attachmentIndex={Number(props.attachmentIndex)}
      imageFit={props.imageFit}
      carouselAutoplay={props.carouselAutoplay}
      carouselDots={props.carouselDots}
      maxItems={Number(props.maxItems)}
    />
  )
)
  .setPropertyViewFn((children) => {
      // ⚠️ P7.38 — listes de colonnes uniquement en mode Query.
      const sourceMode = children.sourceMode.getView();
      const queryNameValue = children.dataQuery.getView().value;
      const listName =
        (sourceMode === "query" || (sourceMode === "auto" && queryNameValue !== "")) &&
        queryNameValue !== "selectedRecord"
          ? queryNameValue
          : "";
      return (
    <Section name={sectionNames.data}>
      {children.sourceMode.propertyView({ label: "Source de données" })}
      {(children.sourceMode.getView() === "query" ||
        children.sourceMode.getView() === "auto") &&
        controlItem(
          { filterText: "Query (source de données)" },
          children.dataQuery.propertyView({ label: "Query (source de données)" }) as React.ReactElement
        )}
      {(children.sourceMode.getView() === "expression" ||
        (children.sourceMode.getView() === "auto" &&
          children.dataQuery.getView().value === "")) &&
        children.expression.propertyView({ label: "Expression (ex. {{ q1.data }})" })}
      {children.attachmentField.propertyView({
        label: "Colonne de pièces jointes",
        queryName: listName,
      })}
      {children.layout.propertyView({ label: "Affichage" })}
      {children.layout.getView() === "image" && children.attachmentIndex.propertyView({
        label: "Quelle image (0 = première)",
      })}
      {(children.layout.getView() === "image" ||
        children.layout.getView() === "carousel") &&
        children.imageFit.propertyView({ label: "Cadrage" })}
      {children.layout.getView() === "carousel" && [
        children.carouselAutoplay.propertyView({ label: "Défilement automatique" }),
        children.carouselDots.propertyView({ label: "Points de navigation" }),
        children.maxItems.propertyView({ label: "Nombre maximal d'images" }),
      ]}
      {children.layout.getView() !== "carousel" &&
        children.thumbSize.propertyView({ label: "Taille des vignettes (px)" })}
    </Section>
      );
    })
  .setExposeStateConfigs([NameConfigHidden])
  .build();

export const GbAttachmentsComp = AttachmentsBase;