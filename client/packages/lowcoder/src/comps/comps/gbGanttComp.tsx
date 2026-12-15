/**
 * GristBlocks — P7.24 : Gantt LOCAL aligné sur le composant natif.
 *
 * Le natif (`lowcoder-comp-gantt-chart`) s'appuie sur **`gantt-task-react`**.
 * On utilise la même bibliothèque, donc la même apparence (table des tâches,
 * en-têtes, barres, flèches de dépendances) et le même modèle de tâche :
 *
 *   Name · Start date · End Date · Progress · Id · Type · Project ·
 *   Dependencies · Hide Children · Display Order
 *
 * ⚠️ Liaison Query sans expression (strict-compatible) + JSON statique en dev.
 */
import { NumberControl, StringControl } from "comps/controls/codeControl";
import QuerySelectControl from "comps/controls/querySelectControl";
import QueryColumnSelectControl from "comps/controls/queryColumnSelectControl";
import { SELECTED_RECORD, useGristSelectedRecord } from "gristblocks-studio/gristSelectedRecord";
import { useResolvedRows } from "gristblocks-studio/gristReferences";
import { dropdownControl as ganttDropdownControl } from "comps/controls/dropdownControl";
import { dropdownControl } from "comps/controls/dropdownControl";
import { EditorContext } from "comps/editorState";
import { UICompBuilder, withDefault } from "comps/generators";
import { NameConfigHidden } from "comps/generators/withExposing";
import { controlItem, Section, sectionNames } from "lowcoder-design";
import React, { useContext, useEffect, useMemo, useRef, useState } from "react";
import { Gantt, ViewMode } from "gantt-task-react";
import "gantt-task-react/dist/index.css";
import { buildGanttTasks } from "./gbGantt";

const DEFAULT_DATA = JSON.stringify(
  [
    { id: "1", name: "Conception", start: "2026-01-05", end: "2026-01-12", progress: 80, type: "task", project: "Phase 1" },
    { id: "2", name: "Développement", start: "2026-01-10", end: "2026-01-24", progress: 40, type: "task", project: "Phase 1", dependencies: "1" },
    { id: "3", name: "Tests", start: "2026-01-22", end: "2026-01-30", progress: 0, type: "task", project: "Phase 2", dependencies: "2" },
  ],
  null,
  2
);

const VIEW_MODES = [
  { label: "Jour", value: "Day" },
  { label: "Semaine", value: "Week" },
  { label: "Mois", value: "Month" },
  { label: "Année", value: "Year" },
] as const;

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

function GanttView(props: {
  dataQuery: string;
  sourceMode: string;
  expression: unknown;
  taskField: string;
  startField: string;
  endField: string;
  progressField: string;
  idField: string;
  typeField: string;
  projectField: string;
  dependenciesField: string;
  hideChildrenField: string;
  displayOrderField: string;
  viewMode: string;
  rowHeight: number;
  barColor: string;
  progressColor: string;
  data: string;
}) {
  const editorState = useContext(EditorContext);
  const selectedRecord = useGristSelectedRecord();
  const containerRef = useRef<HTMLDivElement | null>(null);
  const [width, setWidth] = useState(0);

  // ⚠️ gantt-task-react n'a pas de largeur responsive : on mesure le conteneur
  // et on adapte `columnWidth` pour que la frise tienne dans l'item.
  useEffect(() => {
    const element = containerRef.current;
    if (!element) return;
    const update = () => setWidth(element.clientWidth);
    update();
    const observer =
      typeof ResizeObserver !== "undefined" ? new ResizeObserver(update) : null;
    observer?.observe(element);
    return () => observer?.disconnect();
  }, []);

  const rows = useMemo(() => {
    const mode =
      props.sourceMode === "query" || props.sourceMode === "expression" || props.sourceMode === "json"
        ? props.sourceMode
        : props.dataQuery
          ? "query"
          : props.expression !== "" && props.expression !== undefined && props.expression !== null
            ? "expression"
            : "json";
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
    if (mode === "query" && props.dataQuery === SELECTED_RECORD) {
      return selectedRecord ? [selectedRecord] : [];
    }
    if (mode === "query" && props.dataQuery) {
      const info = editorState?.queryCompInfoList().find((item) => item.name === props.dataQuery);
      // ⚠️ `info.data` est l'objet exposé de la Query : les lignes sont dans `.data`.
      return (info?.data as { data?: unknown } | undefined)?.data;
    }
    try {
      return JSON.parse(props.data);
    } catch {
      return null;
    }
  }, [editorState, props.dataQuery, props.sourceMode, props.expression, props.data]);

  const resolvedRows = useResolvedRows(rows, [props.taskField, props.projectField]);
  const result = useMemo(
    () =>
      buildGanttTasks(resolvedRows, {
        // ⚠️ Champs vides → noms conventionnels (JSON statique).
        task: props.taskField.trim() || "name",
        start: props.startField.trim() || "start",
        end: props.endField.trim() || "end",
        progress: props.progressField.trim() || "progress",
        id: props.idField.trim() || "id",
        type: props.typeField.trim() || "type",
        project: props.projectField.trim() || "project",
        dependencies: props.dependenciesField.trim() || "dependencies",
        hideChildren: props.hideChildrenField.trim() || "hideChildren",
        displayOrder: props.displayOrderField.trim() || "displayOrder",
      }),
    [
      rows,
      props.taskField,
      props.startField,
      props.endField,
      props.progressField,
      props.idField,
      props.typeField,
      props.projectField,
      props.dependenciesField,
      props.hideChildrenField,
      props.displayOrderField,
    ]
  );

  if (!result.ok) return messageView(result.message);

  const viewMode = (VIEW_MODES.find((mode) => mode.value === props.viewMode)?.value ??
    "Day") as ViewMode;

  const minStart = Math.min(...result.tasks.map((task) => task.start.getTime()));
  const maxEnd = Math.max(...result.tasks.map((task) => task.end.getTime()));
  const days = Math.max(1, Math.ceil((maxEnd - minStart) / 86400000) + 1);
  const listCellWidth = 90;
  const listTotal = listCellWidth * 3;
  const columnWidth = width > 0 ? Math.min(40, Math.max(10, Math.floor((width - listTotal - 16) / Math.max(days, 1)))) : 28;

  return (
    <div ref={containerRef} style={{ height: "100%", overflow: "auto", width: "100%" }}>
      <Gantt
        tasks={[...result.tasks]}
        viewMode={viewMode}
        locale="fr"
        headerHeight={42}
        rowHeight={Number.isFinite(props.rowHeight) && props.rowHeight >= 18 ? props.rowHeight : 34}
        barBackgroundColor={props.barColor.trim() !== "" ? props.barColor.trim() : undefined}
        barProgressColor={props.progressColor.trim() !== "" ? props.progressColor.trim() : undefined}
        listCellWidth={`${listCellWidth}px`}
        columnWidth={columnWidth}
        barFill={60}
        fontFamily="sans-serif"
        fontSize="12px"
      />
    </div>
  );
}

const GanttBase = new UICompBuilder(
  {
    dataQuery: QuerySelectControl,
    sourceMode: ganttDropdownControl(
      [
        { label: "Automatique", value: "auto" },
        { label: "Query + colonnes", value: "query" },
        { label: "Expression {{ query.data }}", value: "expression" },
        { label: "JSON statique", value: "json" },
      ],
      "auto"
    ),
    expression: withDefault(StringControl, ""),
    taskField: withDefault(QueryColumnSelectControl, "name"),
    startField: withDefault(QueryColumnSelectControl, "start"),
    endField: withDefault(QueryColumnSelectControl, "end"),
    progressField: withDefault(QueryColumnSelectControl, "progress"),
    idField: withDefault(QueryColumnSelectControl, "id"),
    typeField: withDefault(QueryColumnSelectControl, "type"),
    projectField: withDefault(QueryColumnSelectControl, "project"),
    dependenciesField: withDefault(QueryColumnSelectControl, "dependencies"),
    hideChildrenField: withDefault(QueryColumnSelectControl, "hideChildren"),
    displayOrderField: withDefault(QueryColumnSelectControl, "displayOrder"),
    viewMode: dropdownControl(VIEW_MODES, "Day"),
    rowHeight: withDefault(NumberControl, 34),
    barColor: withDefault(StringControl, ""),
    progressColor: withDefault(StringControl, ""),
    data: withDefault(StringControl, DEFAULT_DATA),
  },
  (props) => (
    <GanttView
      dataQuery={props.dataQuery.value}
      sourceMode={props.sourceMode}
      expression={props.expression}
      taskField={props.taskField}
      startField={props.startField}
      endField={props.endField}
      progressField={props.progressField}
      idField={props.idField}
      typeField={props.typeField}
      projectField={props.projectField}
      dependenciesField={props.dependenciesField}
      hideChildrenField={props.hideChildrenField}
      displayOrderField={props.displayOrderField}
      viewMode={props.viewMode}
      rowHeight={Number(props.rowHeight)}
      barColor={props.barColor}
      progressColor={props.progressColor}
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
      {children.taskField.propertyView({ label: "Name", queryName: listName })}
      {children.startField.propertyView({ label: "Start date", queryName: listName })}
      {children.endField.propertyView({ label: "End Date", queryName: listName })}
      {children.progressField.propertyView({ label: "Progress", queryName: listName })}
      {children.idField.propertyView({ label: "Id", queryName: listName })}
      {children.typeField.propertyView({ label: "Type (task/milestone/project)", queryName: listName })}
      {children.projectField.propertyView({ label: "Project", queryName: listName })}
      {children.dependenciesField.propertyView({ label: "Dependencies", queryName: listName })}
      {children.hideChildrenField.propertyView({ label: "Hide Children", queryName: listName })}
      {children.displayOrderField.propertyView({ label: "Display Order", queryName: listName })}
      {children.viewMode.propertyView({ label: "Échelle" })}
      {children.rowHeight.propertyView({ label: "Hauteur des lignes (px)" })}
      {children.barColor.propertyView({ label: "Couleur des barres (#hex, vide = défaut)" })}
      {children.progressColor.propertyView({ label: "Couleur de progression (#hex, vide = défaut)" })}
      {children.dataQuery.getView().value === "" &&
        children.data.propertyView({ label: "Données statiques (JSON des tâches)" })}
    </Section>
      );
    })
  .setExposeStateConfigs([NameConfigHidden])
  .build();

export const GbGanttComp = class extends GanttBase {
  override autoHeight(): boolean {
    return false;
  }
};