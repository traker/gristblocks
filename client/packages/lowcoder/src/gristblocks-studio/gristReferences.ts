/**
 * GristBlocks — P7.42 : résolution des **références** Grist.
 *
 * Une colonne `Ref:Table` contient un **id** (ou `["L", id]`, ou une liste).
 * Ce module charge `_grist_Tables_column`, puis les tables liées (cache), et
 * remplace les ids par la **colonne d'affichage** (nom, titre, label…).
 *
 * Utilisé par : pivot, graphiques (x / séries), Gantt, calendrier.
 */
import { useEffect, useState } from "react";

type DocApi = {
  fetchTable: (table: string) => Promise<Record<string, unknown>>;
  getAccessToken?: unknown;
};

type RefTable = Map<number, string>;

const DISPLAY_COLUMN_RE =
  /^(nom|name|titre|label|libelle|raison|client|soudeur|designation|intitule)/i;

let columnsPromise: Promise<Record<string, string>> | null = null;
const tables = new Map<string, Promise<RefTable | null>>();

function docApi(): DocApi | null {
  const grist = (window as unknown as { grist?: { docApi?: DocApi } }).grist;
  return grist?.docApi ?? null;
}

/** colId (et variante minuscule) → table référencée. */
function loadRefColumns(): Promise<Record<string, string>> {
  if (!columnsPromise) {
    columnsPromise = (async () => {
      const doc = docApi();
      if (!doc?.fetchTable) return {};
      const result: Record<string, string> = {};
      const columns = await doc.fetchTable("_grist_Tables_column");
      const ids: string[] = (columns.colId as string[]) ?? [];
      const types: string[] = (columns.type as string[]) ?? [];
      ids.forEach((columnId, index) => {
        const type = String(types[index] ?? "");
        if (!type.startsWith("Ref:")) return;
        const table = type.slice(4).replace(/List$/, "");
        result[columnId] = table;
        result[columnId.toLowerCase()] = table;
      });
      return result;
    })().catch(() => ({}));
  }
  return columnsPromise;
}

/** Charge une table liée et construit id → nom d'affichage. */
function loadRefTable(table: string): Promise<RefTable | null> {
  let promise = tables.get(table);
  if (!promise) {
    promise = (async () => {
      const doc = docApi();
      if (!doc?.fetchTable) return null;
      const data = await doc.fetchTable(table);
      const ids: number[] = (data.id as number[]) ?? [];
      const keys = Object.keys(data).filter((key) => key !== "id" && key !== "manualSort");
      const displayKey =
        keys.find((key) => DISPLAY_COLUMN_RE.test(key)) ??
        keys.find((key) => typeof (data[key] as unknown[])?.[0] === "string") ??
        keys[0];
      const map: RefTable = new Map();
      ids.forEach((id, index) => {
        const value = (data[displayKey] as unknown[])?.[index];
        if (value !== undefined && value !== null && value !== "") {
          map.set(Number(id), String(value));
        }
      });
      return map;
    })().catch(() => null);
    tables.set(table, promise);
  }
  return promise;
}

/** Remplace une valeur de référence par son nom (gère id, ["L", id], listes). */
function resolveValue(value: unknown, map: RefTable): unknown {
  if (typeof value === "number") return map.get(value) ?? value;
  if (Array.isArray(value)) {
    if (value.length === 2 && value[0] === "L") {
      const id = Number(value[1]);
      return map.get(id) ?? value;
    }
    // RefList : jointure des noms présents.
    const names = value
      .map((entry) => {
        const id = Array.isArray(entry) && entry[0] === "L" ? Number(entry[1]) : Number(entry);
        return Number.isFinite(id) ? map.get(id) : undefined;
      })
      .filter((name): name is string => Boolean(name));
    return names.length > 0 ? names.join(", ") : value;
  }
  return value;
}

/** Lignes avec les champs de référence résolus. */
export async function resolveReferenceRows(
  rows: unknown,
  fields: readonly string[]
): Promise<unknown> {
  if (!Array.isArray(rows) || rows.length === 0) return rows;
  const wanted = fields.map((field) => field.trim()).filter(Boolean);
  if (wanted.length === 0) return rows;
  const columns = await loadRefColumns();
  const maps: Record<string, RefTable> = {};
  for (const field of wanted) {
    const table = columns[field] ?? columns[field.toLowerCase()];
    if (!table) continue;
    const map = await loadRefTable(table);
    if (map) maps[field] = map;
  }
  if (Object.keys(maps).length === 0) return rows;
  return rows.map((row) => {
    if (!row || typeof row !== "object") return row;
    const copy: Record<string, unknown> = { ...(row as Record<string, unknown>) };
    Object.entries(maps).forEach(([field, map]) => {
      copy[field] = resolveValue(copy[field], map);
    });
    return copy;
  });
}

/**
 * Hook : lignes résolues (asynchrone, renvoie les lignes brutes en attendant).
 * ⚠️ Ne JAMAIS déclarer ce hook après un retour conditionnel.
 */
export function useResolvedRows(rows: unknown, fields: readonly string[]): unknown {
  const [resolved, setResolved] = useState<unknown>(rows);
  const key = fields.join("\u0000");

  useEffect(() => {
    let cancelled = false;
    resolveReferenceRows(rows, fields)
      .then((next) => {
        if (!cancelled) setResolved(next);
      })
      .catch(() => {
        if (!cancelled) setResolved(rows);
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rows, key]);

  return resolved;
}