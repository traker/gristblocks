/**
 * GristBlocks — P7.30 : visualiseur de fichier LOCAL (`fileViewer`).
 *
 * Remplace le File Viewer natif (react-documents). Deux modes :
 * - **URL** (comportement historique, champ `fileUrl`) ;
 * - **pièce jointe Grist** : Query/expression/JSON + colonne de la cellule,
 *   URL `/attachments/<id>/download?auth=<jeton>` (jeton lu avec
 *   `getAccessToken({ readOnly: true })`, rafraîchi avant expiration).
 *
 * Rendu : image, PDF (iframe), vidéo, audio, texte/JSON/CSV (`<pre>`),
 * sinon lien de téléchargement.
 */
import { StringControl } from "comps/controls/codeControl";
import QuerySelectControl from "comps/controls/querySelectControl";
import QueryColumnSelectControl from "comps/controls/queryColumnSelectControl";
import { SELECTED_RECORD, useGristSelectedRecord } from "gristblocks-studio/gristSelectedRecord";
import { dropdownControl } from "comps/controls/dropdownControl";
import { EditorContext } from "comps/editorState";
import { UICompBuilder, withDefault } from "comps/generators";
import { NameConfigHidden } from "comps/generators/withExposing";
import { controlItem, Section, sectionNames } from "lowcoder-design";
import React, { useContext, useEffect, useMemo, useRef, useState } from "react";
import {
  attachmentUrl,
  buildAttachmentMetaMap,
  decodeAttachmentIds,
  type GristAttachmentMeta,
} from "./gbAttachments";
import { humanSize, viewerKind } from "./gbFileViewer";

const EMPTY_META = new Map<number, GristAttachmentMeta>();

interface WidgetToken {
  baseUrl: string;
  token: string;
  expiresAt: number;
}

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

// ⚠️ P7.30b — rendu PDF INTERNE (pdf.js) : aucune balise `<object>`/iframe
// qui puisse déclencher un téléchargement selon le navigateur.
// ⚠️ P7.31 — chargement DYNAMIQUE : Jest ne doit jamais analyser le bundle
// ESM/legacy de pdf.js (sinon « Test suite failed to run »).
type PdfModule = typeof import("pdfjs-dist/legacy/build/pdf.mjs");
type PdfDoc = {
  numPages: number;
  getPage: (page: number) => Promise<{
    getViewport: (params: { scale: number }) => { width: number; height: number };
    render: (params: unknown) => { promise: Promise<void> };
  }>;
  destroy: () => Promise<void>;
};

let pdfModulePromise: Promise<PdfModule> | null = null;

async function loadPdfJs(): Promise<PdfModule> {
  if (!pdfModulePromise) {
    pdfModulePromise = (async () => {
      const mod = await import("pdfjs-dist/legacy/build/pdf.mjs");
      const worker = await import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url");
      (mod as unknown as { GlobalWorkerOptions: { workerSrc: string } }).GlobalWorkerOptions.workerSrc =
        (worker as { default: string }).default;
      return mod;
    })();
  }
  return pdfModulePromise;
}

function PdfViewer(props: { url: string }) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const moduleRef = useRef<PdfModule | null>(null);
  const docRef = useRef<PdfDoc | null>(null);
  const [ready, setReady] = useState(false);
  const [pages, setPages] = useState(0);
  const [pageNumber, setPageNumber] = useState(1);
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    loadPdfJs()
      .then((mod) => {
        if (cancelled) return;
        moduleRef.current = mod;
        setReady(true);
      })
      .catch(() => {
        if (!cancelled) setError("pdf.js indisponible.");
      });
    return () => {
      cancelled = true;
    };
  }, []);

  useEffect(() => {
    if (!ready) return;
    const mod = moduleRef.current;
    if (!mod) return;
    let cancelled = false;
    setPages(0);
    setPageNumber(1);
    setError("");
    fetch(props.url)
      .then((response) => (response.ok ? response.arrayBuffer() : Promise.reject(response.status)))
      .then((data) => mod.getDocument({ data }).promise)
      .then((doc) => {
        if (cancelled) {
          void doc.destroy();
          return;
        }
        docRef.current = doc as unknown as PdfDoc;
        setPages(doc.numPages);
      })
      .catch(() => {
        if (!cancelled) setError("Impossible de charger le PDF.");
      });
    return () => {
      cancelled = true;
      void docRef.current?.destroy();
      docRef.current = null;
    };
  }, [ready, props.url]);

  useEffect(() => {
    const doc = docRef.current;
    const canvas = canvasRef.current;
    if (!doc || !canvas) return;
    let cancelled = false;
    doc
      .getPage(pageNumber)
      .then((page) => {
        if (cancelled) return;
        const base = page.getViewport({ scale: 1 });
        const width = Math.max(320, canvas.parentElement?.clientWidth ?? 800);
        const viewport = page.getViewport({ scale: width / base.width });
        canvas.width = Math.floor(viewport.width);
        canvas.height = Math.floor(viewport.height);
        const context = canvas.getContext("2d");
        if (!context) return;
        void page.render({ canvas, canvasContext: context, viewport }).promise;
      })
      .catch(() => {
        if (!cancelled) setError("Rendu du PDF impossible.");
      });
    return () => {
      cancelled = true;
    };
  }, [pageNumber, pages, ready]);

  if (error) {
    return (
      <div style={{ padding: 12, textAlign: "center", color: "#5f6368" }}>
        {error}
        <div>
          <a href={props.url} target="_blank" rel="noreferrer">
            Ouvrir le PDF
          </a>
        </div>
      </div>
    );
  }
  return (
    <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", overflow: "auto" }}>
      {pages > 1 && (
        <div style={{ display: "flex", gap: 8, justifyContent: "center", padding: 4 }}>
          <button type="button" disabled={pageNumber <= 1} onClick={() => setPageNumber((n) => n - 1)}>
            ◀
          </button>
          <span>
            {pageNumber} / {pages}
          </span>
          <button type="button" disabled={pageNumber >= pages} onClick={() => setPageNumber((n) => n + 1)}>
            ▶
          </button>
        </div>
      )}
      <canvas ref={canvasRef} style={{ maxWidth: "100%", margin: "0 auto" }} />
    </div>
  );
}

// ⚠️ P7.33 — Word (.docx) via mammoth + DOMPurify, Excel (.xlsx/.xls) via
// SheetJS. Imports DYNAMIQUES : le premier affichage ne charge pas ces
// bibliothèques, et Jest n'analyse jamais leurs bundles.
function DocxViewer(props: { url: string }) {
  const [html, setHtml] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    setHtml("");
    setError("");
    fetch(props.url)
      .then((response) => (response.ok ? response.arrayBuffer() : Promise.reject(response.status)))
      .then(async (buffer) => {
        const mammoth = await import("mammoth/mammoth.browser.js");
        const purify = (await import("dompurify")).default;
        const result = await mammoth.convertToHtml({ arrayBuffer: buffer });
        if (!cancelled) setHtml(purify.sanitize(result.value));
      })
      .catch(() => {
        if (!cancelled) setError("Impossible de lire le document Word.");
      });
    return () => {
      cancelled = true;
    };
  }, [props.url]);

  if (error) return messageView(error);
  return (
    <div
      style={{ width: "100%", height: "100%", overflow: "auto", padding: 12, boxSizing: "border-box", fontSize: 13, lineHeight: 1.5 }}
      // Contenu nettoyé par DOMPurify (document de l'utilisateur).
      dangerouslySetInnerHTML={{ __html: html }}
    />
  );
}

function SheetViewer(props: { url: string }) {
  const [sheets, setSheets] = useState<string[]>([]);
  const [active, setActive] = useState(0);
  const [rows, setRows] = useState<string[][]>([]);
  const [error, setError] = useState("");
  const workbookRef = useRef<{ SheetNames: string[]; Sheets: Record<string, unknown> } | null>(null);
  const xlsxRef = useRef<{ utils: { sheet_to_json: (ws: unknown, opts: unknown) => unknown[][] } } | null>(null);

  const showSheet = (index: number) => {
    const workbook = workbookRef.current;
    const xlsx = xlsxRef.current;
    if (!workbook || !xlsx) return;
    const name = workbook.SheetNames[index];
    const data = xlsx.utils.sheet_to_json(workbook.Sheets[name], {
      header: 1,
      raw: false,
      defval: "",
    }) as unknown as string[][];
    // ⚠️ Bornes : 300 lignes × 40 colonnes pour rester fluide.
    setRows(data.slice(0, 300).map((row) => (Array.isArray(row) ? row.slice(0, 40).map(String) : [])));
    setActive(index);
  };

  useEffect(() => {
    let cancelled = false;
    setError("");
    setSheets([]);
    setRows([]);
    fetch(props.url)
      .then((response) => (response.ok ? response.arrayBuffer() : Promise.reject(response.status)))
      .then(async (buffer) => {
        const xlsx = (await import("xlsx")) as unknown as {
          read: (data: ArrayBuffer, opts: { type: string }) => {
            SheetNames: string[];
            Sheets: Record<string, unknown>;
          };
          utils: { sheet_to_json: (ws: unknown, opts: unknown) => unknown[][] };
        };
        const workbook = xlsx.read(buffer, { type: "array" });
        if (cancelled) return;
        workbookRef.current = workbook;
        xlsxRef.current = xlsx;
        setSheets(workbook.SheetNames);
        showSheet(0);
      })
      .catch(() => {
        if (!cancelled) setError("Impossible de lire le classeur Excel.");
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.url]);

  if (error) return messageView(error);
  if (sheets.length === 0) return messageView("Chargement du classeur…");

  return (
    <div style={{ width: "100%", height: "100%", display: "flex", flexDirection: "column", fontSize: 12 }}>
      {sheets.length > 1 && (
        <div style={{ display: "flex", gap: 4, padding: 4, flexWrap: "wrap" }}>
          {sheets.map((sheet, index) => (
            <button
              key={sheet}
              type="button"
              onClick={() => showSheet(index)}
              style={{
                border: "1px solid #d9d9d9",
                background: index === active ? "#e6f4ff" : "#fff",
                borderRadius: 4,
                padding: "2px 8px",
                cursor: "pointer",
              }}
            >
              {sheet}
            </button>
          ))}
        </div>
      )}
      <div style={{ flex: 1, overflow: "auto" }}>
        <table style={{ borderCollapse: "collapse" }}>
          <tbody>
            {rows.map((row, rowIndex) => (
              <tr key={rowIndex}>
                {row.map((cell, cellIndex) => (
                  <td
                    key={cellIndex}
                    style={{
                      border: "1px solid #e0e0e0",
                      padding: "2px 6px",
                      whiteSpace: "nowrap",
                      background: rowIndex === 0 ? "#fafafa" : "#fff",
                      fontWeight: rowIndex === 0 ? 600 : 400,
                    }}
                  >
                    {cell}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

function TextViewer(props: { url: string }) {
  const [text, setText] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    let cancelled = false;
    if (!props.url) return;
    fetch(props.url)
      .then((response) => (response.ok ? response.text() : Promise.reject(response.status)))
      .then((content) => {
        if (!cancelled) setText(content.slice(0, 200_000));
      })
      .catch(() => {
        if (!cancelled) setError("Impossible de lire le fichier texte.");
      });
    return () => {
      cancelled = true;
    };
  }, [props.url]);

  if (error) return messageView(error);
  return (
    <pre
      style={{
        margin: 0,
        padding: 12,
        height: "100%",
        overflow: "auto",
        fontSize: 12,
        whiteSpace: "pre-wrap",
        wordBreak: "break-word",
        boxSizing: "border-box",
      }}
    >
      {text}
    </pre>
  );
}

function FileViewerView(props: {
  sourceMode: string;
  fileUrl: string;
  dataQuery: string;
  expression: unknown;
  attachmentField: string;
  data: string;
}) {
  const editorState = useContext(EditorContext);
  const selectedRecord = useGristSelectedRecord();
  const [meta, setMeta] = useState<Map<number, GristAttachmentMeta>>(EMPTY_META);
  const [token, setToken] = useState<WidgetToken | null>(null);
  const [error, setError] = useState("");
  const [selected, setSelected] = useState<number | null>(null);
  const [blobUrl, setBlobUrl] = useState("");
  const timerRef = useRef<number | undefined>(undefined);

  useEffect(() => {
    let cancelled = false;
    const grist = (window as unknown as { grist?: any }).grist;
    const docApi = grist?.docApi;
    if (!docApi?.getAccessToken) return;
    const loadToken = async () => {
      try {
        const info = await docApi.getAccessToken({ readOnly: true });
        if (cancelled) return;
        if (!info?.baseUrl || !info?.token) {
          setError("Grist n'a pas fourni d'URL de pièces jointes.");
          return;
        }
        const ttl = Number(info.ttlMsecs) || 5 * 60 * 1000;
        setToken({ baseUrl: info.baseUrl, token: info.token, expiresAt: Date.now() + ttl });
        timerRef.current = window.setTimeout(loadToken, Math.max(30_000, ttl - 60_000));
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
        // Métadonnées facultatives.
      });
    return () => {
      cancelled = true;
      if (timerRef.current !== undefined) window.clearTimeout(timerRef.current);
    };
  }, []);

  const rows = useMemo(() => {
    const mode =
      props.sourceMode === "query" ||
      props.sourceMode === "expression" ||
      props.sourceMode === "json"
        ? props.sourceMode
        : props.fileUrl !== ""
          ? "url"
          : props.dataQuery
            ? "query"
            : props.expression !== "" && props.expression !== undefined && props.expression !== null
              ? "expression"
              : "json";
    if (mode === "query" && props.dataQuery === SELECTED_RECORD) {
      return selectedRecord ? [selectedRecord] : [];
    }
    if (mode === "query" && props.dataQuery) {
      const info = editorState?.queryCompInfoList().find((item) => item.name === props.dataQuery);
      return (info?.data as { data?: unknown } | undefined)?.data;
    }
    if (mode === "expression") {
      let evaluated: unknown = props.expression;
      if (typeof evaluated === "string") {
        try {
          evaluated = JSON.parse(evaluated);
        } catch {
          evaluated = null;
        }
      }
      return evaluated;
    }
    if (mode === "json") {
      try {
        return JSON.parse(props.data);
      } catch {
        return null;
      }
    }
    return null;
  }, [editorState, props.dataQuery, props.sourceMode, props.expression, props.data, props.fileUrl]);

  const ids = useMemo(() => {
    if (!Array.isArray(rows) || rows.length === 0) return [];
    const field = props.attachmentField.trim();
    const collected: number[] = [];
    rows.forEach((row) => {
      if (!row || typeof row !== "object") return;
      const value = field ? (row as Record<string, unknown>)[field] : undefined;
      decodeAttachmentIds(value).forEach((id) => {
        if (!collected.includes(id)) collected.push(id);
      });
    });
    return collected;
  }, [rows, props.attachmentField]);

  const mode =
    props.sourceMode === "url" || props.sourceMode === "query" || props.sourceMode === "expression" || props.sourceMode === "json"
      ? props.sourceMode
      : props.fileUrl !== ""
        ? "url"
        : "query";

  if (mode === "url") {
    if (props.fileUrl.trim() === "") return messageView("Renseignez une URL de fichier.");
    const src = props.fileUrl.trim();
    const kind = viewerKind("", src);
    // ⚠️ P7.33 — l'URL passe par les MÊMES visualiseurs (pdf/docx/xlsx).
    if (kind === "image") {
      return <img src={src} alt="" style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} />;
    }
    if (kind === "pdf") return <PdfViewer url={src} />;
    if (kind === "docx") return <DocxViewer url={src} />;
    if (kind === "spreadsheet") return <SheetViewer url={src} />;
    if (kind === "text") return <TextViewer url={src} />;
    if (kind === "video") {
      return <video src={src} controls style={{ maxWidth: "100%", maxHeight: "100%" }} />;
    }
    if (kind === "audio") return <audio src={src} controls style={{ width: "100%" }} />;
    return <iframe src={src} title="fichier" style={{ width: "100%", height: "100%", border: 0 }} />;
  }

  // ⚠️ P7.34 — CALCULS ET HOOKS AVANT TOUT RETOUR CONDITIONNEL.
  // Le `useEffect` du blob était placé APRÈS les retours « Préparation… » /
  // « Aucune pièce jointe » : le nombre de hooks changeait entre le premier
  // rendu et le contenu → React error #310 (page/comp en erreur).
  const id = selected !== null && ids.includes(selected) ? selected : ids[0];
  const url = token && id ? attachmentUrl(token.baseUrl, token.token, id) : "";
  const info = id ? meta.get(id) : undefined;
  const name = info?.fileName ?? `Pièce jointe ${id ?? ""}`;
  const size = humanSize(info?.fileSize);
  const kind = viewerKind(info?.fileType ?? "", name);

  // ⚠️ P7.30a — PDF/image : on charge en BLOB (même origine) car l'iframe
  // directe vers Grist ne s'affiche pas dans certains navigateurs.
  useEffect(() => {
    if (!url || (kind !== "pdf" && kind !== "image")) return;
    let cancelled = false;
    let objectUrl = "";
    fetch(url)
      .then((response) => (response.ok ? response.blob() : Promise.reject(response.status)))
      .then((blob) => {
        objectUrl = URL.createObjectURL(blob);
        if (!cancelled) setBlobUrl(objectUrl);
      })
      .catch(() => {
        if (!cancelled) setBlobUrl("");
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [url, kind]);

  const src = (kind === "pdf" || kind === "image") && blobUrl !== "" ? blobUrl : url;

  if (!token && !error) return messageView("Préparation du fichier…");
  if (error) return messageView(error);
  if (ids.length === 0) return messageView("Aucune pièce jointe dans cette cellule.");

  return (
    <div style={{ height: "100%", display: "flex", flexDirection: "column", fontSize: 12 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "4px 8px",
          borderBottom: "1px solid #e0e0e0",
          background: "#fafafa",
          flexWrap: "wrap",
        }}
      >
        <strong style={{ overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{name}</strong>
        {size && <span style={{ color: "#5f6368" }}>{size}</span>}
        {ids.length > 1 && (
          <select
            value={id}
            onChange={(event) => setSelected(Number(event.target.value))}
            style={{ marginLeft: "auto" }}
          >
            {ids.map((value) => (
              <option key={value} value={value}>
                {meta.get(value)?.fileName ?? `Pièce jointe ${value}`}
              </option>
            ))}
          </select>
        )}
        <a href={url} target="_blank" rel="noreferrer" style={{ marginLeft: ids.length > 1 ? 0 : "auto" }}>
          Ouvrir
        </a>
        <a href={url} download={name}>
          Télécharger
        </a>
      </div>
      <div style={{ flex: 1, overflow: "auto", display: "flex", justifyContent: "center", alignItems: "center" }}>
        {kind === "image" && (
          <img src={src} alt={name} style={{ maxWidth: "100%", maxHeight: "100%", objectFit: "contain" }} />
        )}
        {kind === "pdf" && <PdfViewer url={url} />}
        {kind === "docx" && <DocxViewer url={url} />}
        {kind === "spreadsheet" && <SheetViewer url={url} />}
        {kind === "video" && (
          <video src={url} controls style={{ maxWidth: "100%", maxHeight: "100%" }} />
        )}
        {kind === "audio" && <audio src={url} controls style={{ width: "100%" }} />}
        {kind === "text" && (
          <div style={{ width: "100%", height: "100%" }}>
            <TextViewer url={url} />
          </div>
        )}
        {kind === "other" && (
          <div style={{ padding: 12, textAlign: "center", color: "#5f6368" }}>
            Aperçu indisponible pour ce format.
            <div>
              <a href={url} target="_blank" rel="noreferrer">
                Ouvrir « {name} »
              </a>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

const FileViewerBase = new UICompBuilder(
  {
    sourceMode: dropdownControl(
      [
        { label: "Automatique", value: "auto" },
        { label: "URL directe", value: "url" },
        { label: "Pièce jointe (Query)", value: "query" },
        { label: "Pièce jointe (expression {{ query.data }})", value: "expression" },
        { label: "Pièce jointe (JSON statique)", value: "json" },
      ],
      "auto"
    ),
    fileUrl: withDefault(StringControl, ""),
    dataQuery: QuerySelectControl,
    expression: withDefault(StringControl, ""),
    attachmentField: QueryColumnSelectControl,
    data: withDefault(StringControl, "[]"),
  },
  (props) => (
    <FileViewerView
      sourceMode={props.sourceMode}
      fileUrl={props.fileUrl}
      dataQuery={props.dataQuery.value}
      expression={props.expression}
      attachmentField={props.attachmentField}
      data={props.data}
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
      {children.sourceMode.propertyView({ label: "Source" })}
      {(children.sourceMode.getView() === "url" ||
        (children.sourceMode.getView() === "auto" && children.fileUrl.getView() !== "")) &&
        children.fileUrl.propertyView({ label: "URL du fichier" })}
      {(children.sourceMode.getView() === "query" ||
        children.sourceMode.getView() === "expression" ||
        (children.sourceMode.getView() === "auto" && children.fileUrl.getView() === "")) && [
        controlItem(
          { filterText: "Query (source de données)" },
          children.dataQuery.propertyView({ label: "Query (source de données)" }) as React.ReactElement
        ),
        children.expression.propertyView({ label: "Expression (ex. {{ q1.data }})" }),
        children.attachmentField.propertyView({
          label: "Colonne de pièces jointes",
          queryName: listName,
        }),
        children.data.propertyView({ label: "Données statiques (JSON)" }),
      ]}
    </Section>
      );
    })
  .setExposeStateConfigs([NameConfigHidden])
  .build();

export const GbFileViewerComp = class extends FileViewerBase {
  override autoHeight(): boolean {
    return false;
  }
};