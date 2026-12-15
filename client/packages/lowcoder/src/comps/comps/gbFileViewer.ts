/**
 * GristBlocks — P7.30 : visualiseur de fichier.
 *
 * Deux sources :
 * - `url`        : URL directe (comportement du File Viewer natif) ;
 * - `query`/`expression`/`json` : pièce jointe Grist (colonne d'une cellule),
 *   lue avec un **jeton temporaire** (`getAccessToken`), comme gbAttachments.
 */
export type ViewerKind =
  | "image"
  | "pdf"
  | "video"
  | "audio"
  | "text"
  | "docx"
  | "spreadsheet"
  | "other";

const TEXT_EXTENSIONS = ["txt", "md", "json", "csv", "log", "xml", "yaml", "yml", "tsv", "html", "css", "js"];

export function fileExtension(name: string): string {
  const index = name.lastIndexOf(".");
  return index >= 0 ? name.slice(index + 1).toLowerCase() : "";
}

/** Type de rendu d'après le MIME (repli sur l'extension du nom). */
export function viewerKind(mime: string, name: string): ViewerKind {
  const type = (mime || "").toLowerCase();
  if (type.startsWith("image/")) return "image";
  if (type === "application/pdf") return "pdf";
  if (
    type === "application/vnd.openxmlformats-officedocument.wordprocessingml.document"
  ) {
    return "docx";
  }
  if (
    type === "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet" ||
    type === "application/vnd.ms-excel"
  ) {
    return "spreadsheet";
  }
  if (type.startsWith("video/")) return "video";
  if (type.startsWith("audio/")) return "audio";
  if (type.startsWith("text/") || type === "application/json") return "text";
  const extension = fileExtension(name);
  if (["png", "jpg", "jpeg", "gif", "webp", "svg", "bmp"].includes(extension)) return "image";
  if (extension === "pdf") return "pdf";
  if (extension === "docx") return "docx";
  if (["xlsx", "xls", "ods", "csv"].includes(extension)) {
    return extension === "csv" ? "text" : "spreadsheet";
  }
  if (["mp4", "webm", "mov", "ogg"].includes(extension)) return "video";
  if (["mp3", "wav", "ogg", "m4a"].includes(extension)) return "audio";
  if (TEXT_EXTENSIONS.includes(extension)) return "text";
  return "other";
}

/** Taille lisible (Ko / Mo). */
export function humanSize(bytes: unknown): string {
  const value = Number(bytes);
  if (!Number.isFinite(value) || value <= 0) return "";
  if (value < 1024) return `${value} o`;
  if (value < 1024 * 1024) return `${(value / 1024).toFixed(1)} Ko`;
  return `${(value / (1024 * 1024)).toFixed(1)} Mo`;
}