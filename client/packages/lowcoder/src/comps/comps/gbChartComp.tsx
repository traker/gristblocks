/**
 * GristBlocks — P7.A : graphiques LOCAUX bar / line / pie, 100 % offline.
 *
 * ## Pourquoi des composants locaux
 *
 * Les charts Lowcoder (`barChart`, `lineChart`, `pieChart`…) sont des
 * **composants distants** (`remoteComp`, paquet `lowcoder-comps`) : leur vue
 * fait un `import()` d'une URL (CDN npm ou bundle servi). Incompatible avec le
 * Studio hors-ligne.
 *
 * ## ⚠️ Trois TYPES dédiés, pas le type legacy `chart`
 *
 * `chart` est marqué `categories: ["legacy"]` dans le registre et son modèle
 * est un fourre-tout. On enregistre donc nos composants sur les types
 * MODERNES `barChart`, `lineChart`, `pieChart`, chacun avec son propre libellé
 * et **sans sélecteur de type** : la palette reste explicite.
 *
 * ## ⚠️ La donnée n'est JAMAIS évaluée
 *
 * Le champ `data` est un `StringControl` : le texte est stocké **littéralement**,
 * puis `JSON.parse` (voir `gbChartOption.ts`). On n'utilise PAS un contrôle
 * JSON/code de Lowcoder, qui évalue du JavaScript : en mode strict, cela
 * rouvrirait l'exécution de code que la garde ferme.
 *
 * ## Liaison Query (à venir)
 *
 * Le format `[{label, value}]` est volontairement stable : la liaison future
 * pourra remplacer ce texte par le résultat mappé d'une Query `grist`, sans
 * changer le rendu.
 */
import { NumberControl, StringControl } from "comps/controls/codeControl";
import { BoolControl } from "comps/controls/boolControl";
import QuerySelectControl from "comps/controls/querySelectControl";
import QueryColumnSelectControl from "comps/controls/queryColumnSelectControl";
import { dropdownControl } from "comps/controls/dropdownControl";
import { SELECTED_RECORD, useGristSelectedRecord } from "gristblocks-studio/gristSelectedRecord";
import { useResolvedRows } from "gristblocks-studio/gristReferences";
import { UICompBuilder, withDefault } from "comps/generators";
import { NameConfigHidden } from "comps/generators/withExposing";
import { EditorContext } from "comps/editorState";
import { controlItem, Section, sectionNames } from "lowcoder-design";
import React, { useContext, useMemo } from "react";
import ReactECharts from "echarts-for-react";
import {
  buildChartOption,
  buildDataSetFromQuery,
  buildGroupedDataSet,
  buildWideDataSet,
  parseChartData,
  type Aggregation,
  type ChartDataResult,
  type ChartKind,
  type ComputedMode,
  type DateGroup,
  type SortMode,
} from "./gbChartOption";

const DEFAULT_CHART_DATA = JSON.stringify(
  [
    { label: "A", value: 12 },
    { label: "B", value: 20 },
    { label: "C", value: 8 },
  ],
  null,
  2
);

function asAggregation(value: string): Aggregation {
  return value === "sum" || value === "average" || value === "count" ? value : "none";
}

function asSort(value: string): SortMode {
  return value === "label-asc" ||
    value === "label-desc" ||
    value === "value-asc" ||
    value === "value-desc"
    ? value
    : "none";
}

function asDateGroup(value: string): DateGroup {
  return value === "day" || value === "month" || value === "year" ? value : "none";
}

function asComputed(value: string): ComputedMode {
  return value === "percent" || value === "cumulative" ? value : "none";
}

const DEFAULT_TITLES: Record<ChartKind, string> = {
  bar: "Mon graphique",
  line: "Mon graphique",
  pie: "Mon graphique",
  scatter: "Nuage de points",
  gauge: "Jauge",
  funnel: "Entonnoir",
  radar: "Radar",
  heatmap: "Carte de chaleur",
  treemap: "Treemap",
};

// ⚠️ P7.28 — palettes fines (ECharts `color`).
const PALETTES: Record<string, string[]> = {
  default: [],
  blue: ["#4c8bf5", "#7aa7f7", "#1a56b0", "#a3c2ff", "#0d2f66"],
  green: ["#59b36b", "#8fd19a", "#2e7d32", "#c8e6c9", "#1b5e20"],
  orange: ["#f2a53c", "#f7c777", "#d97706", "#fde3b8", "#92400e"],
  purple: ["#b06ad1", "#d3a6e8", "#7b1fa2", "#e9d3f3", "#4a148c"],
  rainbow: ["#e0607e", "#f2a53c", "#f7d154", "#59b36b", "#4c8bf5", "#b06ad1"],
};

/** Vue : composant séparé pour que les hooks d'ECharts restent dans un composant. */
function ChartView(props: {
  kind: ChartKind;
  title: string;
  data: string;
  dataQuery: string;
  sourceMode: string;
  expression: unknown;
  xField: string;
  yField: string;
  seriesFields: string;
  groupField: string;
  wideMode: boolean;
  wideLabel: string;
  wideExclude: string;
  aggregation: Aggregation;
  sort: SortMode;
  dateGroup: DateGroup;
  computed: ComputedMode;
  palette: string[];
  showLegend: boolean | undefined;
  gaugeMin: number;
  gaugeMax: number;
  gaugeThresholds: string;
  lineSmooth: boolean;
  lineArea: boolean;
  stacked: boolean;
  showSymbol: boolean;
  lineWidth: number;
  xAxisRotate: number;
  xTitle: string;
  yTitle: string;
  zoom: boolean;
}) {
  const editorState = useContext(EditorContext);
  const selectedRecord = useGristSelectedRecord();

  /*
    ⚠️ P7.3 / P7.4 — SOURCE : Query si `dataQuery` est renseignée, sinon
    données statiques. La Query est lue via `queryCompInfoList()` : c'est la
    valeur exposée par le composant Query (`NameConfig("data")`), jamais une
    expression évaluée.

    ⚠️ Séries multiples : `seriesFields` (« value, budget ») prime ; à défaut,
    `yField` (champ historique mono-série) est utilisé.
  */
  /*
    ⚠️ P7.26 — SOURCE AU CHOIX :
    - `query` / `auto`  : Query + colonnes (aucune expression) ;
    - `expression`      : `{{ query.data }}` (évalué par Lowcoder, mode natif) ;
    - `json`            : données statiques.
  */
  const mode =
    props.sourceMode === "query" ||
    props.sourceMode === "expression" ||
    props.sourceMode === "json"
      ? props.sourceMode
      : props.dataQuery
        ? "query"
        : props.expression !== "" && props.expression !== undefined && props.expression !== null
          ? "expression"
          : "json";

  const fields = props.seriesFields.trim() !== "" ? props.seriesFields : props.yField;
  const transform = {
    sort: props.sort,
    dateGroup: props.dateGroup,
    computed: props.computed,
  };
  // ⚠️ P7.37 — « Séries par » : une courbe par valeur d'un champ.
  const groupField = props.groupField.trim();
  const valueField = props.yField.trim() || (props.seriesFields.split(",")[0] ?? "").trim();

  /*
    ⚠️ P7.42 — source brute, PUIS résolution des références Grist
    (x / séries), avant toute agrégation.
  */
  const sourceRows = useMemo(() => {
    if (mode === "expression") {
      let rows: unknown = props.expression;
      if (typeof rows === "string") {
        try {
          rows = JSON.parse(rows);
        } catch {
          rows = null;
        }
      }
      return rows;
    }
    if (mode === "query" && props.dataQuery === SELECTED_RECORD) {
      return selectedRecord ? [selectedRecord] : [];
    }
    if (mode === "query" && props.dataQuery) {
      const info = editorState?.queryCompInfoList().find((item) => item.name === props.dataQuery);
      return (info?.data as { data?: unknown } | undefined)?.data;
    }
    if (props.wideMode) {
      try {
        return JSON.parse(props.data);
      } catch {
        return null;
      }
    }
    return null;
  }, [
    mode,
    props.expression,
    props.dataQuery,
    props.data,
    props.wideMode,
    selectedRecord,
    editorState,
  ]);

  const resolvedRows = useResolvedRows(sourceRows, [props.xField, props.groupField]);

  const parsed: ChartDataResult = useMemo(() => {
    if (mode === "query" && props.dataQuery && props.dataQuery !== SELECTED_RECORD) {
      const info = editorState?.queryCompInfoList().find((item) => item.name === props.dataQuery);
      if (!info) return { ok: false, message: `Query « ${props.dataQuery} » introuvable.` };
    }
    if (!props.wideMode && mode === "json") {
      return parseChartData(props.data);
    }
    if (props.wideMode) {
      return buildWideDataSet(resolvedRows, {
        labelField: props.wideLabel,
        excludeColumns: props.wideExclude,
      });
    }
    if (groupField !== "") {
      return buildGroupedDataSet(resolvedRows, {
        xField: props.xField,
        groupField,
        valueField,
        aggregation: props.aggregation,
        dateGroup: props.dateGroup,
        sort: props.sort,
      });
    }
    return buildDataSetFromQuery(
      resolvedRows,
      props.xField,
      fields,
      props.aggregation,
      transform
    );
  }, [
    mode,
    props.dataQuery,
    props.data,
    props.wideMode,
    props.wideLabel,
    props.wideExclude,
    resolvedRows,
    props.xField,
    fields,
    props.aggregation,
    props.dateGroup,
    props.sort,
    props.computed,
    groupField,
    valueField,
    editorState,
  ]);
  if (!parsed.ok) {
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
        Données du graphique invalides : {parsed.message}
      </div>
    );
  }
  const option = buildChartOption(props.kind, props.title, parsed.dataSet, {
    palette: props.palette,
    showLegend: props.showLegend,
    gaugeMin: props.gaugeMin,
    gaugeMax: props.gaugeMax,
    gaugeThresholds: props.gaugeThresholds,
    lineSmooth: props.lineSmooth,
    lineArea: props.lineArea,
    stacked: props.stacked,
    showSymbol: props.showSymbol,
    lineWidth: props.lineWidth,
    xAxisRotate: props.xAxisRotate,
    xTitle: props.xTitle,
    yTitle: props.yTitle,
    zoom: props.zoom,
  });
  return (
    <ReactECharts
      option={option}
      style={{ height: "100%", width: "100%" }}
      notMerge
      lazyUpdate
    />
  );
}

/**
 * Fabrique un composant de graphique pour un type DONNÉ.
 *
 * ⚠️ Pas de champ `chartType` : chaque type du registre a son propre composant,
 * donc le DSL ne peut pas « changer de type » par une propriété et la palette
 * reste lisible (Bar Chart, Line Chart, Pie Chart).
 */
function makeChartComp(kind: ChartKind) {
  const childrenMap = {
    title: withDefault(StringControl, DEFAULT_TITLES[kind]),
    dataQuery: QuerySelectControl,
    sourceMode: dropdownControl(
      [
        { label: "Automatique", value: "auto" },
        { label: "Query + colonnes", value: "query" },
        { label: "Expression {{ query.data }}", value: "expression" },
        { label: "JSON statique", value: "json" },
      ],
      "auto"
    ),
    expression: withDefault(StringControl, ""),
    xField: QueryColumnSelectControl,
    groupField: QueryColumnSelectControl,
    wideMode: withDefault(BoolControl, false),
    wideLabel: withDefault(StringControl, "label"),
    wideExclude: withDefault(StringControl, ""),
    /**
     * ⚠️ P7.4 — colonnes de valeurs multiples : « value, budget ».
     * `yField` reste le champ mono-série historique (compatibilité).
     */
    seriesFields: QueryColumnSelectControl,
    yField: QueryColumnSelectControl,
    aggregation: dropdownControl(
      [
        { label: "Aucune (une ligne = un point)", value: "none" },
        { label: "Somme", value: "sum" },
        { label: "Moyenne", value: "average" },
        { label: "Comptage", value: "count" },
      ],
      "none"
    ),
    /** ⚠️ P7.5 — tri, regroupement par date, série calculée. */
    sort: dropdownControl(
      [
        { label: "Aucun", value: "none" },
        { label: "Libellé croissant", value: "label-asc" },
        { label: "Libellé décroissant", value: "label-desc" },
        { label: "Valeur croissante", value: "value-asc" },
        { label: "Valeur décroissante", value: "value-desc" },
      ],
      "none"
    ),
    dateGroup: dropdownControl(
      [
        { label: "Aucun", value: "none" },
        { label: "Jour", value: "day" },
        { label: "Mois", value: "month" },
        { label: "Année", value: "year" },
      ],
      "none"
    ),
    palette: dropdownControl(
      [
        { label: "Défaut", value: "default" },
        { label: "Bleu", value: "blue" },
        { label: "Vert", value: "green" },
        { label: "Orange", value: "orange" },
        { label: "Violet", value: "purple" },
        { label: "Arc-en-ciel", value: "rainbow" },
      ],
      "default"
    ),
    showLegend: withDefault(BoolControl, true),
    gaugeMin: withDefault(NumberControl, 0),
    gaugeMax: withDefault(NumberControl, 0),
    gaugeThresholds: withDefault(StringControl, ""),
    lineSmooth: withDefault(BoolControl, true),
    lineArea: withDefault(BoolControl, false),
    stacked: withDefault(BoolControl, false),
    showSymbol: withDefault(BoolControl, true),
    lineWidth: withDefault(NumberControl, 2),
    xAxisRotate: withDefault(NumberControl, 0),
    xTitle: withDefault(StringControl, ""),
    yTitle: withDefault(StringControl, ""),
    zoom: withDefault(BoolControl, false),
    computed: dropdownControl(
      [
        { label: "Aucune", value: "none" },
        { label: "Pourcentage du total", value: "percent" },
        { label: "Cumul", value: "cumulative" },
      ],
      "none"
    ),
    data: withDefault(StringControl, DEFAULT_CHART_DATA),
  };

  return new UICompBuilder(childrenMap, (props) => (
    <ChartView
      kind={kind}
      title={props.title}
      data={props.data}
      dataQuery={props.dataQuery.value}
      sourceMode={props.sourceMode}
      expression={props.expression}
      xField={props.xField}
      yField={props.yField}
      groupField={props.groupField}
      wideMode={props.wideMode}
      wideLabel={props.wideLabel}
      wideExclude={props.wideExclude}
      seriesFields={props.seriesFields}
      aggregation={asAggregation(props.aggregation)}
      sort={asSort(props.sort)}
      dateGroup={asDateGroup(props.dateGroup)}
      computed={asComputed(props.computed)}
      palette={PALETTES[props.palette] ?? []}
      showLegend={props.showLegend}
      gaugeMin={Number(props.gaugeMin)}
      gaugeMax={Number(props.gaugeMax)}
      gaugeThresholds={props.gaugeThresholds}
      lineSmooth={props.lineSmooth}
      lineArea={props.lineArea}
      stacked={props.stacked}
      showSymbol={props.showSymbol}
      lineWidth={Number(props.lineWidth)}
      xAxisRotate={Number(props.xAxisRotate)}
      xTitle={props.xTitle}
      yTitle={props.yTitle}
      zoom={props.zoom}
    />
  ))
    .setPropertyViewFn((children) => {
      // ⚠️ P7.38 — les listes de colonnes n'ont de sens qu'en mode Query.
      const sourceMode = children.sourceMode.getView();
      const queryName = children.dataQuery.getView().value;
      const expression = children.expression.getView();
      const listName = sourceMode === "query" || (sourceMode === "auto" && queryName !== "") ? queryName : "";
      const grouped = children.groupField.getView().trim() !== "";
      return (
      <>
        <Section name={sectionNames.basic}>
          {children.title.propertyView({ label: "Titre" })}
        </Section>
        <Section name="Style">
          {children.palette.propertyView({ label: "Palette" })}
          {children.showLegend.propertyView({ label: "Afficher la légende" })}
          {(kind === "line" || kind === "bar") && [
            children.zoom.propertyView({ label: "Zoom (curseur)" }),
            children.xAxisRotate.propertyView({ label: "Rotation des libellés (°)" }),
            children.xTitle.propertyView({ label: "Titre axe X" }),
            children.yTitle.propertyView({ label: "Titre axe Y" }),
          ]}
          {kind === "line" && [
            children.lineSmooth.propertyView({ label: "Courbe lissée" }),
            children.lineArea.propertyView({ label: "Aire remplie" }),
            children.showSymbol.propertyView({ label: "Points visibles" }),
            children.lineWidth.propertyView({ label: "Épaisseur du trait" }),
          ]}
          {(kind === "line" || kind === "bar") &&
            children.stacked.propertyView({ label: "Empiler les séries" })}
          {kind === "gauge" && [
            children.gaugeMin.propertyView({ label: "Jauge : minimum" }),
            children.gaugeMax.propertyView({ label: "Jauge : maximum (0 = auto)" }),
            children.gaugeThresholds.propertyView({
              label: "Jauge : seuils (ex. 50,80)",
            }),
          ]}
        </Section>
        <Section name={sectionNames.data}>
          {children.sourceMode.propertyView({ label: "Source de données" })}
          {children.wideMode.propertyView({
            label: "Format pivot (lignes = séries, colonnes = x)",
          })}
          {(children.sourceMode.getView() === "query" ||
            children.sourceMode.getView() === "auto") &&
            controlItem(
              { filterText: "Query (source de données)" },
              children.dataQuery.propertyView({
                label: "Query (source de données)",
              }) as React.ReactElement
            )}
          {(children.sourceMode.getView() === "expression" ||
            (children.sourceMode.getView() === "auto" &&
              children.dataQuery.getView().value === "")) &&
            children.expression.propertyView({
              label: "Expression (ex. {{ q1.data }})",
            })}
          {/* ⚠️ P7.39 — « format pivot » : lignes = séries, colonnes = x. */}
          {children.wideMode.getView()
            ? [
                children.wideLabel.propertyView({ label: "Colonne d'étiquette (nom de série)" }),
                children.wideExclude.propertyView({
                  label: "Colonnes à exclure (CSV — ex. total, 1791763200)",
                }),
              ]
            : (children.sourceMode.getView() === "query" ||
                children.sourceMode.getView() === "expression" ||
                (children.sourceMode.getView() === "auto" &&
                  (children.dataQuery.getView().value !== "" ||
                    children.expression.getView() !== ""))) &&
              (grouped
                ? [
                    children.xField.propertyView({
                      label: "Champ libellé (x)",
                      queryName: listName,
                    }),
                    children.groupField.propertyView({
                      label: "Séries par (une ligne par valeur — ex. soudeur)",
                      queryName: listName,
                    }),
                    children.yField.propertyView({
                      label: "Mesure (valeur)",
                      queryName: listName,
                    }),
                    children.aggregation.propertyView({ label: "Agrégation" }),
                    children.dateGroup.propertyView({ label: "Regroupement par date" }),
                    children.sort.propertyView({ label: "Tri" }),
                  ]
                : [
                    children.xField.propertyView({
                      label: "Champ libellé (x)",
                      queryName: listName,
                    }),
                    children.seriesFields.propertyView({
                      label: "Champs valeur (y) — vide = comptage",
                      queryName: listName,
                      multiple: true,
                    }),
                    children.groupField.propertyView({
                      label: "Séries par (une ligne par valeur — ex. soudeur)",
                      queryName: listName,
                    }),
                    children.aggregation.propertyView({ label: "Agrégation" }),
                    children.dateGroup.propertyView({ label: "Regroupement par date" }),
                    children.sort.propertyView({ label: "Tri" }),
                    children.computed.propertyView({ label: "Série calculée" }),
                  ])}
          {(children.sourceMode.getView() === "json" ||
            (children.sourceMode.getView() === "auto" &&
              children.dataQuery.getView().value === "" &&
              children.expression.getView() === "")) &&
            children.data.propertyView({
              label: "Données statiques (JSON : [{label, value}])",
            })}
        </Section>
      </>
      );
    })
    .setExposeStateConfigs([NameConfigHidden])
    .build();
}

/*
  ⚠️ P7.2 — HAUTEUR RÉGLABLE.

  `autoHeight()` vaut **true par défaut** (`multiBaseComp.tsx:273`). Or
  `getResizeHandles` (`layout/utils.ts:447`) ne rend que les poignées
  `["e","w"]` quand `autoHeight` est vrai : le graphique n'était donc
  redimensionnable qu'horizontalement.

  On force `false` : le graphique reçoit les poignées de hauteur, et ECharts
  se redimensionne tout seul au changement de conteneur (`echarts-for-react`
  utilise `size-sensor`).
*/
const BarChartBase = makeChartComp("bar");
const LineChartBase = makeChartComp("line");
const PieChartBase = makeChartComp("pie");
const ScatterChartBase = makeChartComp("scatter");
const GaugeChartBase = makeChartComp("gauge");
const FunnelChartBase = makeChartComp("funnel");
const RadarChartBase = makeChartComp("radar");
const HeatmapChartBase = makeChartComp("heatmap");
const TreemapChartBase = makeChartComp("treemap");

export const GbBarChartComp = class extends BarChartBase {
  override autoHeight(): boolean {
    return false;
  }
};

export const GbLineChartComp = class extends LineChartBase {
  override autoHeight(): boolean {
    return false;
  }
};

export const GbPieChartComp = class extends PieChartBase {
  override autoHeight(): boolean {
    return false;
  }
};

export const GbScatterChartComp = class extends ScatterChartBase {
  override autoHeight(): boolean {
    return false;
  }
};

export const GbGaugeChartComp = class extends GaugeChartBase {
  override autoHeight(): boolean {
    return false;
  }
};

export const GbFunnelChartComp = class extends FunnelChartBase {
  override autoHeight(): boolean {
    return false;
  }
};

export const GbRadarChartComp = class extends RadarChartBase {
  override autoHeight(): boolean {
    return false;
  }
};

export const GbHeatmapChartComp = class extends HeatmapChartBase {
  override autoHeight(): boolean {
    return false;
  }
};

export const GbTreemapChartComp = class extends TreemapChartBase {
  override autoHeight(): boolean {
    return false;
  }
};
