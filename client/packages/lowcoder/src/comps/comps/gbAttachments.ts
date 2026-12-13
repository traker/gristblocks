/**
 * GristBlocks — pièces jointes Grist : décodage et URL.
 *
 * ## Formes de cellule mesurées / connues
 *
 *   - **`fetchTable`** (widget) : liste encodée `["L", 34, 35]` — mesuré sur un
 *     vrai document le 2026-12-12 (`rows.logo[0]` = `["L", 34]`) ;
 *   - parfois un tableau nu `[34]` selon le canal ;
 *   - un identifiant seul `34` (tolérance).
 *
 * ⚠️ Le `"L"` est un **code d'objet Grist** (liste), pas un identifiant : il
 * doit être ignoré, sinon l'URL devient `/attachments/L/download` → 400.
 *
 * ## URL
 *
 * Mécanisme officiel du SDK widget :
 *
 *     `${baseUrl}/attachments/${id}/download?auth=${token}`
 *
 * Mesuré : **403 sans jeton**, **200 avec** (jeton `getAccessToken({readOnly:true})`).
 */
export interface GristAttachmentMeta {
  readonly id: number;
  readonly fileName: string;
  readonly fileType: string;
  readonly imageHeight: number;
  /** Taille en octets (facultative, colonne `fileSize`). */
  readonly fileSize?: number;
}

/** Décode une cellule `Attachments` en identifiants numériques. */
export function decodeAttachmentIds(cell: unknown): number[] {
  if (cell === null || cell === undefined) return [];
  if (typeof cell === "number") {
    return Number.isInteger(cell) && cell > 0 ? [cell] : [];
  }
  if (typeof cell === "string") {
    if (cell === "L") return [];
    const numeric = Number(cell);
    return Number.isInteger(numeric) && numeric > 0 ? [numeric] : [];
  }
  if (!Array.isArray(cell)) return [];
  const values = cell[0] === "L" ? cell.slice(1) : cell;
  return values
    .map((value) => Number(value))
    .filter((value) => Number.isInteger(value) && value > 0);
}

/** URL de téléchargement d'une pièce jointe (jeton du widget). */
export function attachmentUrl(baseUrl: string, token: string, id: number): string {
  const base = baseUrl.replace(/\/+$/, "");
  return `${base}/attachments/${id}/download?auth=${encodeURIComponent(token)}`;
}

/** Une pièce jointe est-elle une image (vignette possible) ? */
export function isImageAttachment(
  meta: Pick<GristAttachmentMeta, "fileType" | "imageHeight"> | undefined
): boolean {
  if (!meta) return false;
  return meta.fileType.startsWith("image/") || meta.imageHeight > 0;
}

/**
 * Table `_grist_Attachments` au format **colonne → tableau** → index par id.
 * Tolère une table absente ou partielle (métadonnées facultatives).
 */
export function buildAttachmentMetaMap(
  columns: unknown
): Map<number, GristAttachmentMeta> {
  const map = new Map<number, GristAttachmentMeta>();
  if (!columns || typeof columns !== "object") return map;
  // ⚠️ Tolérance : `fetchTable` rend des COLONNES, mais certaines variantes
  // rendent des LIGNES (`[{id, fileName, …}]`). On accepte les deux.
  if (Array.isArray(columns)) {
    columns.forEach((row) => {
      if (!row || typeof row !== "object") return;
      const record = row as Record<string, unknown>;
      const id = Number(record.id);
      if (!Number.isInteger(id) || id <= 0) return;
      map.set(id, {
        id,
        fileName:
          typeof record.fileName === "string" && record.fileName !== ""
            ? record.fileName
            : `pièce jointe #${id}`,
        fileType: typeof record.fileType === "string" ? record.fileType : "",
        imageHeight: Number(record.imageHeight) || 0,
        fileSize: Number(record.fileSize) || 0,
      });
    });
    return map;
  }
  const record = columns as Record<string, unknown>;
  const ids = Array.isArray(record.id) ? record.id : [];
  const names = Array.isArray(record.fileName) ? record.fileName : [];
  const types = Array.isArray(record.fileType) ? record.fileType : [];
  const heights = Array.isArray(record.imageHeight) ? record.imageHeight : [];
  const sizes = Array.isArray(record.fileSize) ? record.fileSize : [];
  ids.forEach((rawId, index) => {
    const id = Number(rawId);
    if (!Number.isInteger(id) || id <= 0) return;
    map.set(id, {
      id,
      fileName:
        typeof names[index] === "string" && names[index] !== ""
          ? names[index]
          : `pièce jointe #${id}`,
      fileType: typeof types[index] === "string" ? types[index] : "",
      imageHeight: Number(heights[index]) || 0,
      fileSize: Number(sizes[index]) || 0,
    });
  });
  return map;
}

/**
 * Filtre les identifiants correspondant à des **images**.
 *
 * ⚠️ Métadonnées indisponibles (`meta.size === 0`) : on renvoie TOUT, plutôt
 * que rien — l'appelant tentera l'affichage (et masquera les échecs).
 */
export function imageAttachmentIds(
  ids: readonly number[],
  meta: ReadonlyMap<number, GristAttachmentMeta>
): number[] {
  if (meta.size === 0) return [...ids];
  return ids.filter((id) => isImageAttachment(meta.get(id)));
}

/** Choisit la N-ième pièce jointe, index borné (jamais d'exception). */
export function pickAttachment(
  ids: readonly number[],
  index: number
): number | undefined {
  if (ids.length === 0) return undefined;
  const safe = Number.isFinite(index) ? Math.trunc(index) : 0;
  const clamped = Math.min(Math.max(safe, 0), ids.length - 1);
  return ids[clamped];
}

/** Identifiants uniques de toutes les lignes, ordre d'apparition conservé. */
export function collectAttachmentIds(
  rows: readonly unknown[],
  field: string
): number[] {
  const seen = new Set<number>();
  const ids: number[] = [];
  rows.forEach((row) => {
    if (!row || typeof row !== "object") return;
    decodeAttachmentIds((row as Record<string, unknown>)[field]).forEach((id) => {
      if (!seen.has(id)) {
        seen.add(id);
        ids.push(id);
      }
    });
  });
  return ids;
}