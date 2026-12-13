/**
 * GristBlocks — P7.5 : tri, regroupement par date et séries calculées.
 *
 * Pipeline PUR (aucun navigateur) :
 *
 *     lignes de Query
 *       → libellés (x, éventuellement regroupés par date)
 *       → agrégation (none / sum / average / count)
 *       → tri (libellé ou première série)
 *       → séries calculées (pourcentage du total / cumul)
 *       → { labels, series[] }
 *
 * Format statique accepté (compatibilité) :
 *
 *     [ { "label": "A", "value": 12 }, { "label": "B", "value": 20 } ]
 *
 * ⚠️ Aucune donnée n'est évaluée : JSON.parse pour le statique, lecture directe
 * pour la Query.
 */

export type ChartKind =
  | "bar"
  | "line"
  | "pie"
  | "scatter"
  | "gauge"
  | "funnel"
  | "radar"
  | "heatmap"
  | "treemap";
export type Aggregation = "none" | "sum" | "average" | "count";
export type SortMode = "none" | "label-asc" | "label-desc" | "value-asc" | "value-desc";
export type DateGroup = "none" | "day" | "month" | "year";
export type ComputedMode = "none" | "percent" | "cumulative";

export interface DataTransformOptions {
  readonly sort?: SortMode;
  readonly dateGroup?: DateGroup;
  readonly computed?: ComputedMode;
}

export interface ChartSeries {
  readonly name: string;
  readonly values: readonly number[];
}

export interface ChartDataSet {
  readonly labels: readonly string[];
  readonly series: readonly ChartSeries[];
}

export type ChartDataResult =
  | { readonly ok: true; readonly dataSet: ChartDataSet }
  | { readonly ok: false; readonly message: string };

/** Une ligne `{label, value}` — format statique historique. */
export interface ChartRow {
  readonly label: string;
  readonly value: number;
}

/** Sépare une liste de colonnes « a, b ; c ». */
export function splitFields(raw: string): string[] {
  return Array.from(
    new Set(
      (raw || "")
        .split(/[,;]/)
        .map((part) => part.trim())
        .filter((part) => part !== "")
    )
  );
}

function asRows(value: unknown): Array<Record<string, unknown>> | null {
  if (!Array.isArray(value)) return null;
  return value.filter(
    (item): item is Record<string, unknown> =>
      Boolean(item) && typeof item === "object" && !Array.isArray(item)
  );
}

/**
 * Convertit une valeur de date en millisecondes.
 *
 * Accepte : **secondes Grist** (nombre < 1e11), millisecondes, chaîne ISO,
 * chaîne numérique. Rend `null` si la valeur n'est pas une date exploitable.
 * ⚠️ On suppose le régime Grist (secondes) sous 1e11 : une colonne « année »
 * (2026) serait interprétée comme 1970 — les dates Grist sont des horodatages.
 */
export function parseDateMs(value: unknown): number | null {
  if (typeof value === "number" && Number.isFinite(value)) {
    return value < 1e11 ? value * 1000 : value;
  }
  if (typeof value === "string") {
    const trimmed = value.trim();
    if (trimmed === "") return null;
    if (/^\d+(\.\d+)?$/.test(trimmed)) {
      const numeric = Number(trimmed);
      return Number.isFinite(numeric) ? (numeric < 1e11 ? numeric * 1000 : numeric) : null;
    }
    const parsed = Date.parse(trimmed);
    return Number.isNaN(parsed) ? null : parsed;
  }
  return null;
}

/** Libellé de regroupement, en UTC (pas de décalage de fuseau). */
export function dateLabel(ms: number, group: DateGroup): string {
  const date = new Date(ms);
  const year = date.getUTCFullYear();
  const month = String(date.getUTCMonth() + 1).padStart(2, "0");
  const day = String(date.getUTCDate()).padStart(2, "0");
  if (group === "year") return String(year);
  if (group === "month") return `${year}-${month}`;
  return `${year}-${month}-${day}`;
}

function labelOf(record: Record<string, unknown>, field: string, index: number): string {
  const raw = field ? record[field] : undefined;
  return raw === undefined || raw === null || String(raw).trim() === ""
    ? `#${index + 1}`
    : String(raw);
}

/** Libellé d'une ligne, éventuellement regroupé par date (null = date invalide). */
function rowLabel(
  record: Record<string, unknown>,
  field: string,
  index: number,
  dateGroup: DateGroup
): string | null {
  if (dateGroup === "none") return labelOf(record, field, index);
  const ms = parseDateMs(field ? record[field] : undefined);
  return ms === null ? null : dateLabel(ms, dateGroup);
}

/** Réordonne libellés ET séries selon le mode de tri. */
export function applySort(dataSet: ChartDataSet, sort: SortMode): ChartDataSet {
  if (sort === "none" || dataSet.labels.length < 2) return dataSet;
  const order = dataSet.labels.map((_, index) => index);
  const firstValues = dataSet.series[0]?.values ?? [];
  order.sort((left, right) => {
    if (sort === "label-asc" || sort === "label-desc") {
      const comparison = dataSet.labels[left].localeCompare(dataSet.labels[right], "fr", {
        numeric: true,
      });
      return sort === "label-asc" ? comparison : -comparison;
    }
    const comparison = (firstValues[left] ?? 0) - (firstValues[right] ?? 0);
    return sort === "value-asc" ? comparison : -comparison;
  });
  return {
    labels: order.map((index) => dataSet.labels[index]),
    series: dataSet.series.map((serie) => ({
      name: serie.name,
      values: order.map((index) => serie.values[index] ?? 0),
    })),
  };
}

/**
 * Séries calculées.
 *
 * - `percent` : chaque valeur devient sa part du **total de sa série** (le
 *   total de chaque série vaut 100 %).
 * - `cumulative` : cumul croissant dans l'ordre des libellés (donc après tri).
 */
export function applyComputed(dataSet: ChartDataSet, computed: ComputedMode): ChartDataSet {
  if (computed === "none") return dataSet;
  if (computed === "percent") {
    return {
      labels: dataSet.labels,
      series: dataSet.series.map((serie) => {
        const total = serie.values.reduce((sum, value) => sum + value, 0);
        return {
          name: serie.name,
          values: serie.values.map((value) =>
            total === 0 ? 0 : Math.round((value / total) * 10000) / 100
          ),
        };
      }),
    };
  }
  return {
    labels: dataSet.labels,
    series: dataSet.series.map((serie) => {
      let running = 0;
      return {
        name: serie.name,
        values: serie.values.map((value) => {
          running += value;
          return running;
        }),
      };
    }),
  };
}

/** Texte JSON `[{label, value}]` → une série unique (sans transformation). */
export function parseChartData(raw: string): ChartDataResult {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return { ok: false, message: "JSON invalide." };
  }
  const rows = asRows(parsed);
  if (!rows) return { ok: false, message: "Un tableau JSON est attendu." };

  const labels: string[] = [];
  const values: number[] = [];
  rows.forEach((record, index) => {
    const value = Number(record.value);
    if (!Number.isFinite(value)) return;
    const rawLabel = record.label;
    labels.push(
      typeof rawLabel === "string" && rawLabel.trim() !== "" ? rawLabel : `#${index + 1}`
    );
    values.push(value);
  });
  if (values.length === 0) {
    return { ok: false, message: "Aucune ligne valide ({ label, value })." };
  }
  return { ok: true, dataSet: { labels, series: [{ name: "Valeur", values }] } };
}

/**
 * Résultat de Query → jeu de données transformé.
 *
 * @param data       tableau de lignes exposé par la Query (`query.data`)
 * @param xField     colonne du libellé (vide = #1, #2…)
 * @param yFields    colonnes de valeurs séparées par `,`/`;` (vide = comptage)
 * @param aggregation none / sum / average / count
 * @param options    tri, regroupement par date, série calculée
 */
export function buildDataSetFromQuery(
  data: unknown,
  xField: string,
  yFields: string,
  aggregation: Aggregation,
  options: DataTransformOptions = {}
): ChartDataResult {
  const rows = asRows(data);
  if (!rows) {
    return { ok: false, message: "La Query n'a pas rendu un tableau." };
  }
  if (rows.length === 0) {
    return { ok: false, message: "Aucune ligne à afficher." };
  }

  const dateGroup = options.dateGroup ?? "none";
  const labelled: Array<{ label: string; record: Record<string, unknown> }> = [];
  rows.forEach((record, index) => {
    const label = rowLabel(record, xField, index, dateGroup);
    // ⚠️ En regroupement par date, une ligne sans date valide est écartée.
    if (label !== null) labelled.push({ label, record });
  });
  if (labelled.length === 0) {
    return {
      ok: false,
      message:
        dateGroup === "none"
          ? "Aucune ligne exploitable (vérifiez x/y)."
          : "Aucune date exploitable dans le champ x.",
    };
  }

  const fields = splitFields(yFields);
  const labels = labelled.map((entry) => entry.label);
  let dataSet: ChartDataSet;

  // --- Comptage : par catégorie, quels que soient les champs y -------------
  if (aggregation === "count" || fields.length === 0) {
    if (aggregation === "none" && fields.length === 0) {
      dataSet = { labels, series: [{ name: "Comptage", values: labels.map(() => 1) }] };
    } else {
      const order: string[] = [];
      const counts = new Map<string, number>();
      labels.forEach((label) => {
        if (!counts.has(label)) {
          order.push(label);
          counts.set(label, 0);
        }
        counts.set(label, (counts.get(label) ?? 0) + 1);
      });
      dataSet = {
        labels: order,
        series: [
          { name: "Nombre", values: order.map((label) => counts.get(label) ?? 0) },
        ],
      };
    }
  } else if (aggregation === "none") {
    // --- Une ligne = un point, une série par champ y ----------------------
    const series = fields.map((field) => {
      const values: number[] = [];
      labelled.forEach(({ record }) => {
        const value = Number(record[field]);
        if (Number.isFinite(value)) values.push(value);
      });
      return { name: field, values };
    });
    const expected = labels.length;
    if (series.some((s) => s.values.length !== expected)) {
      return {
        ok: false,
        message: "Chaque ligne doit avoir une valeur numérique pour chaque série.",
      };
    }
    dataSet = { labels, series };
  } else {
    // --- Agrégation sum/average par catégorie -----------------------------
    const order: string[] = [];
    const sums = fields.map(() => new Map<string, number>());
    const counts = fields.map(() => new Map<string, number>());
    labelled.forEach(({ label, record }) => {
      if (!order.includes(label)) order.push(label);
      fields.forEach((field, fieldIndex) => {
        const value = Number(record[field]);
        if (!Number.isFinite(value)) return;
        const sumMap = sums[fieldIndex];
        sumMap.set(label, (sumMap.get(label) ?? 0) + value);
        const countMap = counts[fieldIndex];
        countMap.set(label, (countMap.get(label) ?? 0) + 1);
      });
    });
    const series = fields.map((field, fieldIndex) => ({
      name: field,
      values: order.map((label) => {
        const sum = sums[fieldIndex].get(label) ?? 0;
        if (aggregation === "sum") return sum;
        const count = counts[fieldIndex].get(label) ?? 0;
        return count === 0 ? 0 : sum / count;
      }),
    }));
    if (order.length === 0) {
      return { ok: false, message: "Aucune ligne exploitable (vérifiez x/y)." };
    }
    dataSet = { labels: order, series };
  }

  const sorted = applySort(dataSet, options.sort ?? "none");
  return { ok: true, dataSet: applyComputed(sorted, options.computed ?? "none") };
}

/**
 * Compatibilité P7.3 : lignes `{label, value}` d'une Query mono-série.
 */
export function buildRowsFromQuery(
  data: unknown,
  xField: string,
  yField: string
): { readonly ok: true; readonly rows: readonly ChartRow[] } | {
  readonly ok: false;
  readonly message: string;
} {
  const result = buildDataSetFromQuery(data, xField, yField, "none");
  if (!result.ok) return result;
  const { labels, series } = result.dataSet;
  const values = series[0]?.values ?? [];
  return {
    ok: true,
    rows: labels.map((label, index) => ({ label, value: values[index] ?? 0 })),
  };
}

/** Construit l'option ECharts (objets ordinaires, testables sans navigateur). */
/** ⚠️ P7.28 — réglages fins (palette, légende, jauge). */
export interface ChartStyleOptions {
  readonly palette?: string[];
  readonly showLegend?: boolean;
  readonly gaugeMin?: number;
  readonly gaugeMax?: number;
  /** Seuils CSV « 50,80 » → segments vert / orange / rouge. */
  readonly gaugeThresholds?: string;
  // ⚠️ P7.36 — réglages « courbe » (line/bar).
  readonly lineSmooth?: boolean;
  readonly lineArea?: boolean;
  readonly stacked?: boolean;
  readonly showSymbol?: boolean;
  readonly lineWidth?: number;
  readonly xAxisRotate?: number;
  readonly xTitle?: string;
  readonly yTitle?: string;
  readonly zoom?: boolean;
}

function legendFor(defaultShow: boolean, showLegend?: boolean) {
  return { bottom: 0, show: showLegend ?? defaultShow };
}

/** Segments de la jauge à partir des seuils (bornés à max). */
function gaugeSegments(
  min: number,
  max: number,
  thresholds: string
): Array<[number, string]> {
  const range = max - min;
  const values = thresholds
    .split(",")
    .map((part) => Number(part.trim()))
    .filter((value) => Number.isFinite(value) && value > min && value < max)
    .sort((a, b) => a - b);
  const colors = ["#59b36b", "#f2a53c", "#e0607e", "#8e24aa"];
  if (values.length === 0 || range <= 0) return [];
  const stops = values.map((value, index) => [
    (value - min) / range,
    colors[Math.min(index, colors.length - 1)],
  ]) as Array<[number, string]>;
  stops.push([1, colors[Math.min(values.length, colors.length - 1)]]);
  return stops;
}

export function buildChartOption(
  kind: ChartKind,
  title: string,
  dataSet: ChartDataSet,
  style: ChartStyleOptions = {}
): Record<string, unknown> {
  const base: Record<string, unknown> = {
    tooltip: {
      trigger: kind === "pie" || kind === "gauge" || kind === "funnel" ? "item" : "axis",
    },
    grid: { left: 56, right: 24, top: title ? 56 : 24, bottom: 48 },
  };
  if (style.palette && style.palette.length > 0) {
    base.color = [...style.palette];
  }
  if (title.trim() !== "") {
    base.title = { text: title, left: "center", top: 8, textStyle: { fontSize: 14 } };
  }

  if (kind === "radar") {
    // Radar : les libellés sont les AXES, chaque série une courbe.
    return {
      ...base,
      legend: legendFor(dataSet.series.length > 1, style.showLegend),
      radar: {
        indicator: dataSet.labels.map((label) => ({ name: label })),
      },
      series: dataSet.series.map((serie) => ({
        type: "radar",
        name: serie.name,
        data: [{ name: serie.name, value: [...serie.values] }],
      })),
    };
  }

  if (kind === "heatmap") {
    // Heatmap : x = libellés, y = séries, valeur au croisement.
    const values = dataSet.series.flatMap((serie) => [...serie.values]);
    const min = values.length > 0 ? Math.min(...values) : 0;
    const max = values.length > 0 ? Math.max(...values) : 1;
    return {
      ...base,
      xAxis: { type: "category", data: [...dataSet.labels] },
      yAxis: { type: "category", data: dataSet.series.map((serie) => serie.name) },
      visualMap: {
        min,
        max: max === min ? min + 1 : max,
        calculable: true,
        orient: "horizontal",
        left: "center",
        bottom: 0,
      },
      series: [
        {
          type: "heatmap",
          data: dataSet.series.flatMap((serie, y) =>
            dataSet.labels.map((_, x) => [x, y, serie.values[x] ?? 0])
          ),
        },
      ],
    };
  }

  if (kind === "treemap") {
    // Treemap PLAT : chaque libellé est une tuile (première série).
    const first = dataSet.series[0];
    return {
      ...base,
      series: [
        {
          type: "treemap",
          data: dataSet.labels.map((label, index) => ({
            name: label,
            value: first ? (first.values[index] ?? 0) : 0,
          })),
        },
      ],
    };
  }

  if (kind === "scatter") {
    // Nuage de points : x et y NUMÉRIQUES (les libellés servent d'abscisses).
    return {
      ...base,
      legend: legendFor(dataSet.series.length > 1, style.showLegend),
      xAxis: { type: "value" },
      yAxis: { type: "value" },
      series: dataSet.series.map((serie) => ({
        type: "scatter",
        name: serie.name,
        data: dataSet.labels
          .map((label, index) => [Number(label), serie.values[index] ?? 0])
          .filter(([x, y]) => Number.isFinite(x) && Number.isFinite(y)),
      })),
    };
  }

  if (kind === "gauge") {
    // Jauge : UNE valeur = premier point de la première série.
    const first = dataSet.series[0];
    const value = first?.values[0] ?? 0;
    const min = Number.isFinite(style.gaugeMin) ? (style.gaugeMin as number) : 0;
    const autoMax = Math.max(min + 100, Math.ceil(value / 10) * 10);
    const max =
      Number.isFinite(style.gaugeMax) && (style.gaugeMax as number) > min
        ? (style.gaugeMax as number)
        : autoMax;
    const segments = gaugeSegments(min, max, style.gaugeThresholds ?? "");
    return {
      ...base,
      series: [
        {
          type: "gauge",
          // ⚠️ Décalé vers le bas quand un titre occupe le haut.
          center: title.trim() !== "" ? ["50%", "60%"] : ["50%", "50%"],
          min,
          max,
          progress: { show: true },
          ...(segments.length > 0 ? { axisLine: { lineStyle: { color: segments } } } : {}),
          detail: { valueAnimation: true },
          data: [{ value, name: first?.name ?? "Valeur" }],
        },
      ],
    };
  }

  if (kind === "funnel") {
    // Entonnoir : première série, triée décroissante.
    const first = dataSet.series[0];
    return {
      ...base,
      legend: legendFor(true, style.showLegend),
      series: [
        {
          type: "funnel",
          sort: "descending",
          data: dataSet.labels.map((label, index) => ({
            name: label,
            value: first ? (first.values[index] ?? 0) : 0,
          })),
        },
      ],
    };
  }

  if (kind === "pie") {
    // ⚠️ Un camembert = UNE série ; on prend la première.
    const first = dataSet.series[0];
    return {
      ...base,
      legend: legendFor(true, style.showLegend),
      series: [
        {
          type: "pie",
          radius: "60%",
          center: ["50%", title ? "55%" : "50%"],
          data: dataSet.labels.map((label, index) => ({
            name: label,
            value: first ? (first.values[index] ?? 0) : 0,
          })),
        },
      ],
    };
  }

  const lineWidth =
    Number.isFinite(style.lineWidth) && (style.lineWidth as number) > 0 ? (style.lineWidth as number) : undefined;
  const rotate = Number.isFinite(style.xAxisRotate) ? (style.xAxisRotate as number) : 0;
  return {
    ...base,
    legend: legendFor(dataSet.series.length > 1, style.showLegend),
    ...(style.zoom ? { dataZoom: [{ type: "slider", bottom: 24 }] } : {}),
    xAxis: {
      type: "category",
      data: [...dataSet.labels],
      ...(rotate !== 0 ? { axisLabel: { rotate } } : {}),
      ...(style.xTitle ? { name: style.xTitle, nameLocation: "middle", nameGap: 28 } : {}),
    },
    yAxis: {
      type: "value",
      ...(style.yTitle ? { name: style.yTitle } : {}),
    },
    series: dataSet.series.map((serie) => ({
      name: serie.name,
      type: kind,
      data: [...serie.values],
      ...(kind === "line"
        ? {
            // ⚠️ Défaut historique : courbe lissée (compat P7.3).
            smooth: style.lineSmooth !== false,
            ...(style.lineArea ? { areaStyle: { opacity: 0.2 } } : {}),
            ...(style.showSymbol === false ? { symbol: "none" } : {}),
            ...(lineWidth ? { lineStyle: { width: lineWidth } } : {}),
          }
        : {}),
      ...(style.stacked ? { stack: "total" } : {}),
    })),
  };
}
// ---------------------------------------------------------------------------
// ⚠️ P7.37 — séries groupées : UNE COURBE PAR VALEUR d'un champ.
// Exemple : x = date, séries = soudeur, y = somme de « Pouce ».
// ---------------------------------------------------------------------------

export interface GroupedOptions {
  readonly xField: string;
  readonly groupField: string;
  /** Mesure (champ numérique). */
  readonly valueField: string;
  readonly aggregation: Aggregation;
  readonly dateGroup?: DateGroup;
  readonly sort?: SortMode;
}

function toNumber(value: unknown): number | null {
  if (typeof value === "number") return Number.isFinite(value) ? value : null;
  if (typeof value === "string" && value.trim() !== "") {
    const parsed = Number(value.replace(",", "."));
    return Number.isFinite(parsed) ? parsed : null;
  }
  return null;
}

function combine(current: number | null, next: number | null, aggregation: Aggregation): number | null {
  if (next === null) return current;
  if (aggregation === "count") return (current ?? 0) + 1;
  if (current === null) return next;
  switch (aggregation) {
    case "average":
    case "sum":
    case "none":
      return current + next;
    default:
      return current + next;
  }
}

/** Lignes → une série par valeur de `groupField` (x = `xField`). */
export function buildGroupedDataSet(data: unknown, options: GroupedOptions): ChartDataResult {
  const rows = asRows(data);
  if (!rows) return { ok: false, message: "La Query n'a pas rendu un tableau." };
  if (rows.length === 0) return { ok: false, message: "Aucune ligne à afficher." };
  if (!options.groupField) return { ok: false, message: "Choisissez le champ « Séries par »." };

  const dateGroup = options.dateGroup ?? "none";
  const labels: string[] = [];
  const groups: string[] = [];
  const sums = new Map<string, Map<string, number>>();
  const counts = new Map<string, Map<string, number>>();

  rows.forEach((record, index) => {
    const label = rowLabel(record, options.xField, index, dateGroup);
    if (label === null) return;
    const group = String(record[options.groupField] ?? "").trim() || "—";
    const raw = options.aggregation === "count" ? 1 : toNumber(record[options.valueField]);
    if (raw === null) return;
    if (!labels.includes(label)) labels.push(label);
    if (!groups.includes(group)) groups.push(group);
    const row = sums.get(group) ?? new Map<string, number>();
    sums.set(group, row);
    row.set(label, combine(row.get(label) ?? null, raw, options.aggregation) ?? 0);
    const cnt = counts.get(group) ?? new Map<string, number>();
    counts.set(group, cnt);
    cnt.set(label, (cnt.get(label) ?? 0) + 1);
  });

  if (labels.length === 0) {
    return {
      ok: false,
      message:
        dateGroup === "none"
          ? "Aucune ligne exploitable (vérifiez x / séries par / mesure)."
          : "Aucune date exploitable dans le champ x.",
    };
  }

  const order = [...labels];
  if (options.sort === "label-asc") order.sort((a, b) => a.localeCompare(b));
  if (options.sort === "label-desc") order.sort((a, b) => b.localeCompare(a));

  const series = groups.map((group) => ({
    name: group,
    values: order.map((label) => {
      const value = sums.get(group)?.get(label) ?? 0;
      if (options.aggregation === "average") {
        const count = counts.get(group)?.get(label) ?? 1;
        return value / Math.max(1, count);
      }
      return value;
    }),
  }));

  return { ok: true, dataSet: { labels: order, series } };
}

// ---------------------------------------------------------------------------
// ⚠️ P7.39 — FORMAT « PIVOT » : lignes = séries, colonnes = x.
// Exemple : [{ label:"1", "1791763200":48, … , total:496 }, …]
// → une série par `label`, libellés = clés numériques (dates epoch).
// ---------------------------------------------------------------------------

export interface WideOptions {
  /** Colonne portant le nom de la série (ex. « label » ou une colonne nom). */
  readonly labelField: string;
  /** Colonnes à exclure en plus de `total`/`(vide)`/`label` (CSV). */
  readonly excludeColumns?: string;
}

const WIDE_EXCLUDED = ["total", "(vide)", "label"];

function looksLikeEpoch(value: string): boolean {
  return /^\d{9,13}$/.test(value);
}

/** 1791763200 (s) ou 1791763200000 (ms) → "AAAA-MM-JJ" (UTC). */
export function formatEpochLabel(key: string): string {
  const numeric = Number(key);
  if (!Number.isFinite(numeric)) return key;
  const ms = numeric > 1e12 ? numeric : numeric * 1000;
  return new Date(ms).toISOString().slice(0, 10);
}

export function buildWideDataSet(data: unknown, options: WideOptions): ChartDataResult {
  const rows = asRows(data);
  if (!rows) return { ok: false, message: "La source n'a pas rendu un tableau." };
  if (rows.length === 0) return { ok: false, message: "Aucune ligne à afficher." };
  const labelField = options.labelField.trim() || "label";

  // Colonnes x = clés numériques, hors colonnes techniques.
  const keySet = new Set<string>();
  rows.forEach((row) => {
    Object.keys(row).forEach((key) => {
      if (WIDE_EXCLUDED.includes(key) || key === labelField) return;
      if (toNumber(row[key]) === null) return;
      if (/^\d+(\.\d+)?$/.test(key)) keySet.add(key);
    });
  });
  // ⚠️ P7.40 — exclusions personnalisées (« total, 1791763200 »).
  const customExcluded = (options.excludeColumns ?? "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
  const excluded = new Set<string>([...WIDE_EXCLUDED, ...customExcluded]);
  keySet.forEach((key) => {
    if (excluded.has(key)) keySet.delete(key);
  });
  const labels = Array.from(keySet).sort((a, b) => {
    const na = Number(a);
    const nb = Number(b);
    if (Number.isFinite(na) && Number.isFinite(nb)) return na - nb;
    return a.localeCompare(b);
  });
  if (labels.length === 0) {
    return { ok: false, message: "Aucune colonne numérique (format pivot attendu)." };
  }
  const formatted = labels.some(looksLikeEpoch) ? labels.map(formatEpochLabel) : labels;

  const series = rows.map((row, index) => ({
    name: String(row[labelField] ?? `Série ${index + 1}`),
    values: labels.map((key) => toNumber(row[key]) ?? 0),
  }));

  return { ok: true, dataSet: { labels: formatted, series } };
}
