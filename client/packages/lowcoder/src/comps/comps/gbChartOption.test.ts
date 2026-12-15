/**
 * GristBlocks — P7.4 : données (séries multiples, agrégation) et options.
 * Fonctions pures, sans ECharts ni DOM.
 */
import {
  buildChartOption,
  buildDataSetFromQuery,
  buildGroupedDataSet,
  buildWideDataSet,
  formatEpochLabel,
  buildRowsFromQuery,
  parseChartData,
  splitFields,
} from "./gbChartOption";

describe("splitFields", () => {
  test("sépare virgules/points-virgules, nettoie, déduplique", () => {
    expect(splitFields("value, budget; value")).toEqual(["value", "budget"]);
    expect(splitFields("  ")).toEqual([]);
    expect(splitFields("a,,b")).toEqual(["a", "b"]);
  });
});

describe("parseChartData — données statiques", () => {
  const rows = [
    { label: "A", value: 12 },
    { label: "B", value: "20" },
  ];

  test("une série « Valeur »", () => {
    const result = parseChartData(JSON.stringify(rows));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.dataSet).toEqual({
      labels: ["A", "B"],
      series: [{ name: "Valeur", values: [12, 20] }],
    });
  });

  test("JSON invalide / objet / aucune ligne valide", () => {
    expect(parseChartData("{")).toEqual({ ok: false, message: "JSON invalide." });
    expect(parseChartData(JSON.stringify({ label: "A" })).ok).toBe(false);
    expect(parseChartData(JSON.stringify([{ value: "x" }])).ok).toBe(false);
  });

  test("libellé de secours et lignes non numériques écartées", () => {
    const result = parseChartData(
      JSON.stringify([{ value: 3 }, { label: "X", value: "n/a" }, { label: "", value: 5 }])
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.dataSet.labels).toEqual(["#1", "#3"]);
    expect(result.dataSet.series[0].values).toEqual([3, 5]);
  });
});

describe("buildDataSetFromQuery — séries multiples", () => {
  const rows = [
    { name: "A", value: 2, budget: 10 },
    { name: "B", value: 3, budget: 20 },
  ];

  test("agrégation none : une série par champ y", () => {
    const result = buildDataSetFromQuery(rows, "name", "value,budget", "none");
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.dataSet.labels).toEqual(["A", "B"]);
    expect(result.dataSet.series).toEqual([
      { name: "value", values: [2, 3] },
      { name: "budget", values: [10, 20] },
    ]);
  });

  test("⚠️ none : une valeur manquante casse l'alignement → refus explicite", () => {
    const result = buildDataSetFromQuery(
      [{ name: "A", value: 2, budget: 10 }, { name: "B", value: 3 }],
      "name",
      "value,budget",
      "none"
    );
    expect(result.ok).toBe(false);
  });

  test("sum : regroupe par libellé et additionne", () => {
    const result = buildDataSetFromQuery(
      [
        { name: "A", value: 2, budget: 10 },
        { name: "B", value: 3, budget: 20 },
        { name: "A", value: 5, budget: 1 },
      ],
      "name",
      "value,budget",
      "sum"
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.dataSet.labels).toEqual(["A", "B"]);
    expect(result.dataSet.series).toEqual([
      { name: "value", values: [7, 3] },
      { name: "budget", values: [11, 20] },
    ]);
  });

  test("average : moyenne des valeurs présentes", () => {
    const result = buildDataSetFromQuery(
      [
        { name: "A", value: 2 },
        { name: "A", value: 6 },
        { name: "A", value: "n/a" },
      ],
      "name",
      "value",
      "average"
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.dataSet.series[0].values).toEqual([4]);
  });

  test("count : compte les lignes par catégorie, ignore les champs y", () => {
    const result = buildDataSetFromQuery(
      [{ name: "A" }, { name: "B" }, { name: "A" }],
      "name",
      "value,budget",
      "count"
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.dataSet).toEqual({
      labels: ["A", "B"],
      series: [{ name: "Nombre", values: [2, 1] }],
    });
  });

  test("aucun champ y : comptage (none = 1 par ligne, sinon groupé)", () => {
    const none = buildDataSetFromQuery([{ name: "A" }, { name: "B" }], "name", "", "none");
    expect(none.ok).toBe(true);
    if (!none.ok) return;
    expect(none.dataSet.series[0].values).toEqual([1, 1]);

    const sum = buildDataSetFromQuery(
      [{ name: "A" }, { name: "A" }, { name: "B" }],
      "name",
      "",
      "sum"
    );
    expect(sum.ok).toBe(true);
    if (!sum.ok) return;
    expect(sum.dataSet.series[0].values).toEqual([2, 1]);
  });

  test("x vide : libellés #1, #2 ; résultat non tableau ou vide refusé", () => {
    const noX = buildDataSetFromQuery([{ value: 2 }, { value: 3 }], "", "value", "none");
    expect(noX.ok).toBe(true);
    if (!noX.ok) return;
    expect(noX.dataSet.labels).toEqual(["#1", "#2"]);
    expect(buildDataSetFromQuery(null, "name", "value", "none").ok).toBe(false);
    expect(buildDataSetFromQuery([], "name", "value", "none").ok).toBe(false);
  });
});

describe("buildRowsFromQuery — compatibilité mono-série", () => {
  test("rend label/value de la première série", () => {
    const result = buildRowsFromQuery(
      [{ name: "A", value: 2 }, { name: "B", value: 3 }],
      "name",
      "value"
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.rows).toEqual([
      { label: "A", value: 2 },
      { label: "B", value: 3 },
    ]);
  });
});

describe("buildChartOption — séries multiples", () => {
  const dataSet = {
    labels: ["A", "B"],
    series: [
      { name: "value", values: [2, 3] },
      { name: "budget", values: [10, 20] },
    ],
  };

  test("barres : une série par champ, légende affichée", () => {
    const option = buildChartOption("bar", "Titre", dataSet) as any;
    expect(option.title.text).toBe("Titre");
    expect(option.xAxis.data).toEqual(["A", "B"]);
    expect(option.series).toHaveLength(2);
    expect(option.series[0]).toMatchObject({ name: "value", type: "bar", data: [2, 3] });
    expect(option.series[1]).toMatchObject({ name: "budget", type: "bar", data: [10, 20] });
    expect(option.legend.show).toBe(true);
  });

  test("lignes : type line, courbes lissées", () => {
    const option = buildChartOption("line", "", dataSet) as any;
    expect(option.title).toBeUndefined();
    expect(option.series.every((s: any) => s.type === "line" && s.smooth)).toBe(true);
  });

  test("scatter : points numériques [x, y]", () => {
    const option = buildChartOption("scatter", "", {
      labels: ["1", "2"],
      series: [{ name: "v", values: [10, 20] }],
    }) as any;
    expect(option.xAxis.type).toBe("value");
    expect(option.series[0]).toMatchObject({ type: "scatter", data: [[1, 10], [2, 20]] });
  });

  test("gauge : première valeur, max arrondi", () => {
    const option = buildChartOption("gauge", "", {
      labels: ["A"],
      series: [{ name: "Charge", values: [42] }],
    }) as any;
    expect(option.series[0]).toMatchObject({ type: "gauge", min: 0 });
    expect(option.series[0].data[0]).toEqual({ value: 42, name: "Charge" });
    expect(option.series[0].max).toBeGreaterThanOrEqual(100);
  });

  test("funnel : première série, tri décroissant", () => {
    const option = buildChartOption("funnel", "", dataSet) as any;
    expect(option.series[0]).toMatchObject({ type: "funnel", sort: "descending" });
    expect(option.series[0].data).toEqual([
      { name: "A", value: 2 },
      { name: "B", value: 3 },
    ]);
  });

  test("radar : libellés = axes, une courbe par série", () => {
    const option = buildChartOption("radar", "", dataSet) as any;
    expect(option.radar.indicator).toEqual([{ name: "A" }, { name: "B" }]);
    expect(option.series[0]).toMatchObject({ type: "radar", name: "value" });
    expect(option.series[0].data[0].value).toEqual([2, 3]);
  });

  test("heatmap : croisements [x, y, valeur]", () => {
    const option = buildChartOption("heatmap", "", dataSet) as any;
    expect(option.xAxis.data).toEqual(["A", "B"]);
    expect(option.yAxis.data).toEqual(["value", "budget"]);
    expect(option.series[0].data).toContainEqual([0, 0, 2]);
    expect(option.series[0].data).toContainEqual([1, 1, 20]);
  });

  test("treemap plat : tuiles par libellé (première série)", () => {
    const option = buildChartOption("treemap", "", dataSet) as any;
    expect(option.series[0]).toMatchObject({ type: "treemap" });
    expect(option.series[0].data).toEqual([
      { name: "A", value: 2 },
      { name: "B", value: 3 },
    ]);
  });

  test("palette et légende (P7.28)", () => {
    const option = buildChartOption("bar", "", dataSet, {
      palette: ["#111111", "#222222"],
      showLegend: false,
    }) as any;
    expect(option.color).toEqual(["#111111", "#222222"]);
    expect(option.legend.show).toBe(false);
  });

  test("jauge : min/max et seuils colorés", () => {
    const option = buildChartOption(
      "gauge",
      "",
      { labels: ["A"], series: [{ name: "Charge", values: [80] }] },
      { gaugeMin: 0, gaugeMax: 200, gaugeThresholds: "50, 150" }
    ) as any;
    expect(option.series[0].min).toBe(0);
    expect(option.series[0].max).toBe(200);
    const colors = option.series[0].axisLine.lineStyle.color;
    expect(colors).toHaveLength(3);
    expect(colors[0][0]).toBeCloseTo(0.25);
    expect(colors[2][1]).toBe("#e0607e");
  });

  test("ligne : lissage, aire, symboles, épaisseur, empilement (P7.36)", () => {
    const option = buildChartOption("line", "", dataSet, {
      lineSmooth: true,
      lineArea: true,
      showSymbol: false,
      lineWidth: 4,
      stacked: true,
    }) as any;
    expect(option.series[0]).toMatchObject({
      type: "line",
      smooth: true,
      symbol: "none",
      stack: "total",
      lineStyle: { width: 4 },
    });
    expect(option.series[0].areaStyle).toEqual({ opacity: 0.2 });
  });

  test("axes : rotation, titres, zoom (P7.36)", () => {
    const option = buildChartOption("line", "", dataSet, {
      xAxisRotate: 45,
      xTitle: "Mois",
      yTitle: "Montant",
      zoom: true,
    }) as any;
    expect(option.xAxis.axisLabel).toEqual({ rotate: 45 });
    expect(option.xAxis.name).toBe("Mois");
    expect(option.yAxis.name).toBe("Montant");
    expect(option.dataZoom[0].type).toBe("slider");
  });

  test("camembert : PREMIÈRE série uniquement", () => {
    const option = buildChartOption("pie", "Parts", dataSet) as any;
    expect(option.series).toHaveLength(1);
    expect(option.series[0].data).toEqual([
      { name: "A", value: 2 },
      { name: "B", value: 3 },
    ]);
  });
});
// ---------------------------------------------------------------------------
// P7.5 — dates, tri, séries calculées
// ---------------------------------------------------------------------------

import {
  applyComputed,
  applySort,
  dateLabel,
  parseDateMs,
} from "./gbChartOption";

describe("parseDateMs / dateLabel", () => {
  test("secondes Grist, millisecondes, ISO", () => {
    const seconds = parseDateMs(1767225600); // 2026-01-01T00:00:00Z
    expect(seconds).toBe(1767225600000);
    expect(parseDateMs(1767225600000)).toBe(1767225600000);
    expect(parseDateMs("2026-01-01T00:00:00.000Z")).toBe(1767225600000);
    expect(parseDateMs("1767225600")).toBe(1767225600000);
  });

  test("valeurs non dates : null", () => {
    expect(parseDateMs("pas une date")).toBeNull();
    expect(parseDateMs(null)).toBeNull();
    expect(parseDateMs(undefined)).toBeNull();
    expect(parseDateMs("")).toBeNull();
  });

  test("libellés jour / mois / année en UTC", () => {
    const ms = 1767225600000;
    expect(dateLabel(ms, "day")).toBe("2026-01-01");
    expect(dateLabel(ms, "month")).toBe("2026-01");
    expect(dateLabel(ms, "year")).toBe("2026");
  });
});

describe("buildDataSetFromQuery — regroupement par date", () => {
  const rows = [
    { when: 1767225600, value: 2 }, // 2026-01-01
    { when: 1767312000, value: 3 }, // 2026-01-02
    { when: 1769904000, value: 4 }, // 2026-02-01
    { when: "pas une date", value: 9 },
  ];

  test("mois + somme : regroupe et ignore la date invalide", () => {
    const result = buildDataSetFromQuery(rows, "when", "value", "sum", {
      dateGroup: "month",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.dataSet).toEqual({
      labels: ["2026-01", "2026-02"],
      series: [{ name: "value", values: [5, 4] }],
    });
  });

  test("jour + comptage", () => {
    const result = buildDataSetFromQuery(rows, "when", "", "count", {
      dateGroup: "day",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.dataSet.labels).toEqual(["2026-01-01", "2026-01-02", "2026-02-01"]);
    expect(result.dataSet.series[0].values).toEqual([1, 1, 1]);
  });

  test("aucune date exploitable : refus explicite", () => {
    const result = buildDataSetFromQuery(
      [{ when: "x", value: 1 }],
      "when",
      "value",
      "sum",
      { dateGroup: "month" }
    );
    expect(result.ok).toBe(false);
  });
});

describe("applySort", () => {
  const dataSet = {
    labels: ["B", "A", "C"],
    series: [{ name: "v", values: [2, 5, 1] }],
  };

  test("libellé croissant / décroissant", () => {
    expect(applySort(dataSet, "label-asc").labels).toEqual(["A", "B", "C"]);
    expect(applySort(dataSet, "label-desc").labels).toEqual(["C", "B", "A"]);
  });

  test("valeur croissante / décroissante (première série)", () => {
    const asc = applySort(dataSet, "value-asc");
    expect(asc.labels).toEqual(["C", "B", "A"]);
    expect(asc.series[0].values).toEqual([1, 2, 5]);
    expect(applySort(dataSet, "value-desc").labels).toEqual(["A", "B", "C"]);
  });

  test("none : inchangé", () => {
    expect(applySort(dataSet, "none")).toBe(dataSet);
  });
});

describe("applyComputed", () => {
  const dataSet = {
    labels: ["A", "B"],
    series: [
      { name: "v", values: [30, 10] },
      { name: "w", values: [0, 0] },
    ],
  };

  test("pourcentage du total par série", () => {
    const result = applyComputed(dataSet, "percent");
    expect(result.series[0].values).toEqual([75, 25]);
    expect(result.series[1].values).toEqual([0, 0]);
  });

  test("cumul dans l'ordre des libellés", () => {
    const result = applyComputed(dataSet, "cumulative");
    expect(result.series[0].values).toEqual([30, 40]);
  });

  test("none : inchangé", () => {
    expect(applyComputed(dataSet, "none")).toBe(dataSet);
  });
});

describe("combinaison date + tri + calcul", () => {
  test("mois, somme, tri décroissant puis pourcentage", () => {
    const result = buildDataSetFromQuery(
      [
        { when: 1767225600, value: 2 }, // janv
        { when: 1769904000, value: 4 }, // févr
        { when: 1735689600, value: 4 }, // 2025-01
      ],
      "when",
      "value",
      "sum",
      { dateGroup: "year", sort: "value-desc", computed: "percent" }
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    // 2025=4, 2026=6 → décroissant : 2026 (60 %), 2025 (40 %)
    expect(result.dataSet.labels).toEqual(["2026", "2025"]);
    expect(result.dataSet.series[0].values).toEqual([60, 40]);
  });
});

// ---------------------------------------------------------------------------
// ⚠️ P7.37 — séries groupées (une courbe par soudeur).
// ---------------------------------------------------------------------------

describe("buildGroupedDataSet", () => {
  const rows = [
    { date: "2026-01-05", soudeur: "Alice", pouce: "10" },
    { date: "2026-01-05", soudeur: "Bob", pouce: "4" },
    { date: "2026-01-06", soudeur: "Alice", pouce: "6" },
    { date: "2026-01-06", soudeur: "Bob", pouce: "8" },
  ];

  test("somme par soudeur et par date", () => {
    const result = buildGroupedDataSet(rows, {
      xField: "date",
      groupField: "soudeur",
      valueField: "pouce",
      aggregation: "sum",
    });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.dataSet.labels).toEqual(["2026-01-05", "2026-01-06"]);
    expect(result.dataSet.series).toEqual([
      { name: "Alice", values: [10, 6] },
      { name: "Bob", values: [4, 8] },
    ]);
  });

  test("moyenne et refus sans champ de séries", () => {
    const avg = buildGroupedDataSet(rows, {
      xField: "date",
      groupField: "soudeur",
      valueField: "pouce",
      aggregation: "average",
    });
    expect(avg.ok).toBe(true);
    if (avg.ok) expect(avg.dataSet.series[0].values).toEqual([10, 6]);
    expect(
      buildGroupedDataSet(rows, {
        xField: "date",
        groupField: "",
        valueField: "pouce",
        aggregation: "sum",
      }).ok
    ).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// ⚠️ P7.39 — format pivot (lignes = séries, colonnes = dates epoch).
// ---------------------------------------------------------------------------

describe("buildWideDataSet", () => {
  const wide = [
    { "1791763200": 48, "1791849600": 44, label: "1", "(vide)": 0, total: 92 },
    { "1791763200": 0, "1791849600": 10, label: "2", "(vide)": 0, total: 10 },
  ];

  test("une série par label, libellés de dates", () => {
    const result = buildWideDataSet(wide, { labelField: "label" });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.dataSet.labels).toEqual([
      formatEpochLabel("1791763200"),
      formatEpochLabel("1791849600"),
    ]);
    expect(result.dataSet.series).toEqual([
      { name: "1", values: [48, 44] },
      { name: "2", values: [0, 10] },
    ]);
  });

  test("exclusions personnalisées (CSV)", () => {
    const result = buildWideDataSet(
      [{ "1791763200": 1, "1791849600": 2, label: "A" }],
      { labelField: "label", excludeColumns: "1791763200" }
    );
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.dataSet.labels).toEqual([formatEpochLabel("1791849600")]);
      expect(result.dataSet.series[0].values).toEqual([2]);
    }
  });

  test("colonnes techniques exclues ; refus sans colonne numérique", () => {
    const result = buildWideDataSet(wide, { labelField: "label" });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.dataSet.labels).toHaveLength(2);
    expect(buildWideDataSet([{ label: "x", total: 1 }], { labelField: "label" }).ok).toBe(false);
  });
});
