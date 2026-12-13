/**
 * GristBlocks — P7.29 : moteur du tableau croisé dynamique.
 *
 * Lignes de Query → matrice `rows × cols` agrégée :
 *
 *   rowField (lignes) · colField (colonnes) · valueField (mesure)
 *   aggregation : sum | avg | count | min | max
 *
 * ⚠️ La sortie `data` est **directement exploitable par les graphiques** :
 *   [{ label: "Nord", "2026-01": 120, "2026-02": 80, total: 200 }, …]
 * (champ `label` pour xField, valeurs par colonne pour seriesFields).
 */
export type PivotAggregation = "sum" | "avg" | "count" | "min" | "max";

export interface PivotFields {
  readonly row: string;
  readonly col: string;
  readonly value: string;
  readonly aggregation: PivotAggregation;
}

export interface PivotResult {
  readonly rowKeys: string[];
  readonly colKeys: string[];
  /** cellules[rowKey][colKey] */
  readonly cells: Map<string, Map<string, number>>;
  readonly rowTotals: Map<string, number>;
  readonly colTotals: Map<string, number>;
  readonly grand: number;
  /** Tableau prêt pour un graphique : label + une colonne par valeur de colonne. */
  readonly data: Array<Record<string, unknown>>;
}

export type PivotBuild =
  | { readonly ok: true; readonly pivot: PivotResult }
  | { readonly ok: false; readonly message: string };

function asRows(value: unknown): Array<Record<string, unknown>> | null {
  if (!Array.isArray(value)) return null;
  return value.filter(
    (item): item is Record<string, unknown> =>
      Boolean(item) && typeof item === "object" && !Array.isArray(item)
  );
}

function text(value: unknown): string {
  return value === undefined || value === null ? "" : String(value).trim();
}

function numeric(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value.replace(",", "."));
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function aggregate(current: number | null, next: number | null, seen: number, agg: PivotAggregation): number | null {
  if (next === null) return current;
  if (agg === "count") return (current ?? 0) + 1;
  if (current === null) return next;
  switch (agg) {
    case "sum":
      return current + next;
    case "avg":
      return current + next; // divisé à la fin
    case "min":
      return Math.min(current, next);
    case "max":
      return Math.max(current, next);
    default:
      return current + next;
  }
}

export function buildPivot(data: unknown, fields: PivotFields): PivotBuild {
  const rows = asRows(data);
  if (!rows) return { ok: false, message: "La source n'a pas rendu un tableau." };
  if (!fields.row) return { ok: false, message: "Choisissez un champ de lignes." };

  const rowKeys: string[] = [];
  const colKeys: string[] = [];
  // Accumulateur par cellule (somme pour avg/sum ; min/max ; count).
  const acc = new Map<string, Map<string, number>>();
  const counts = new Map<string, Map<string, number>>();

  rows.forEach((row) => {
    const rowKey = text(row[fields.row]) || "(vide)";
    const colKey = fields.col ? text(row[fields.col]) || "(vide)" : "Total";
    const rawValue = fields.value ? row[fields.value] : 1;
    const value = fields.aggregation === "count" ? 1 : numeric(rawValue);
    if (value === null) return;

    if (!rowKeys.includes(rowKey)) rowKeys.push(rowKey);
    if (!colKeys.includes(colKey)) colKeys.push(colKey);

    const rowAcc = acc.get(rowKey) ?? new Map<string, number>();
    acc.set(rowKey, rowAcc);
    const current = rowAcc.get(colKey) ?? null;
    rowAcc.set(colKey, aggregate(current, value, 0, fields.aggregation) ?? 0);

    const rowCounts = counts.get(rowKey) ?? new Map<string, number>();
    counts.set(rowKey, rowCounts);
    rowCounts.set(colKey, (rowCounts.get(colKey) ?? 0) + 1);
  });

  // Cellules finales : moyenne = somme / nombre.
  const cells = new Map<string, Map<string, number>>();
  acc.forEach((rowAcc, rowKey) => {
    const rowCells = new Map<string, number>();
    rowAcc.forEach((value, colKey) => {
      const count = counts.get(rowKey)?.get(colKey) ?? 1;
      rowCells.set(colKey, fields.aggregation === "avg" ? value / Math.max(1, count) : value);
    });
    cells.set(rowKey, rowCells);
  });

  const rowTotals = new Map<string, number>();
  const colTotals = new Map<string, number>();
  let grand = 0;
  cells.forEach((rowCells, rowKey) => {
    let total = 0;
    rowCells.forEach((value) => {
      total += value;
    });
    rowTotals.set(rowKey, total);
    grand += total;
  });
  colKeys.forEach((colKey) => {
    let total = 0;
    cells.forEach((rowCells) => {
      total += rowCells.get(colKey) ?? 0;
    });
    colTotals.set(colKey, total);
  });

  const dataRows = rowKeys.map((rowKey) => {
    const record: Record<string, unknown> = { label: rowKey };
    colKeys.forEach((colKey) => {
      record[colKey] = cells.get(rowKey)?.get(colKey) ?? 0;
    });
    record.total = rowTotals.get(rowKey) ?? 0;
    return record;
  });

  return {
    ok: true,
    pivot: { rowKeys, colKeys, cells, rowTotals, colTotals, grand, data: dataRows },
  };
}
