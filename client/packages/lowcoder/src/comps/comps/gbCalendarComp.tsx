/**
 * GristBlocks — P7.27 : calendrier LOCAL (`calendar`), lié à une Query.
 *
 * Remplace le `remoteComp` natif. Grille mensuelle, événements par jour,
 * navigation mois précédent/suivant, retour à aujourd'hui.
 *
 * ⚠️ Sources : Query + colonnes, expression `{{ query.data }}`, ou JSON
 * statique (dev). Aucune expression évaluée ici : le `StringControl`
 * `expression` est évalué par Lowcoder en amont.
 */
import { StringControl } from "comps/controls/codeControl";
import QuerySelectControl from "comps/controls/querySelectControl";
import QueryColumnSelectControl from "comps/controls/queryColumnSelectControl";
import { SELECTED_RECORD, useGristSelectedRecord } from "gristblocks-studio/gristSelectedRecord";
import { useResolvedRows } from "gristblocks-studio/gristReferences";
import { dropdownControl } from "comps/controls/dropdownControl";
import { EditorContext } from "comps/editorState";
import { UICompBuilder, withDefault } from "comps/generators";
import { NameConfigHidden } from "comps/generators/withExposing";
import { controlItem, Section, sectionNames } from "lowcoder-design";
import React, { useContext, useEffect, useMemo, useState } from "react";
import {
  WEEKDAYS,
  buildCalendarEvents,
  calendarCells,
  dayKey,
  weekStart,
  eventsByDay,
  monthLabel,
} from "./gbCalendar";

const DEFAULT_DATA = JSON.stringify(
  [
    { date: "2026-01-05", label: "Conception", group: "Phase 1" },
    { date: "2026-01-12", label: "Développement", group: "Phase 1" },
    { date: "2026-01-30", label: "Tests", group: "Phase 2" },
  ],
  null,
  2
);

const COLORS = ["#4c8bf5", "#59b36b", "#f2a53c", "#b06ad1", "#e0607e"];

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

function CalendarView(props: {
  dataQuery: string;
  sourceMode: string;
  expression: unknown;
  dateField: string;
  labelField: string;
  groupField: string;
  calendarView: string;
  data: string;
}) {
  const editorState = useContext(EditorContext);
  const selectedRecord = useGristSelectedRecord();
  const [anchor, setAnchor] = useState(() => Date.now());
  const [navigated, setNavigated] = useState(false);
  const week = props.calendarView === "week";

  const rows = useMemo(() => {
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
      return (info?.data as { data?: unknown } | undefined)?.data;
    }
    try {
      return JSON.parse(props.data);
    } catch {
      return null;
    }
  }, [editorState, props.dataQuery, props.sourceMode, props.expression, props.data]);

  const resolvedRows = useResolvedRows(rows, [props.labelField, props.groupField]);
  const result = useMemo(
    () =>
      buildCalendarEvents(resolvedRows, {
        // ⚠️ Champs vides → noms conventionnels (JSON statique, colonnes non choisies).
        date: props.dateField.trim() || "date",
        label: props.labelField.trim() || "label",
        group: props.groupField.trim() || "group",
      }),
    [resolvedRows, props.dateField, props.labelField, props.groupField]
  );

  // Premier affichage : se placer sur le mois du premier événement.
  useEffect(() => {
    if (navigated || !result.ok || result.events.length === 0) return;
    setAnchor(result.events[0].date);
  }, [navigated, result]);

  if (!result.ok) return messageView(result.message);

  const byDay = eventsByDay(result.events);
  const groups = Array.from(new Set(result.events.map((event) => event.group || "—")));
  const viewDate = new Date(anchor);
  const year = viewDate.getUTCFullYear();
  const month = viewDate.getUTCMonth();
  const today = dayKey(Date.now());
  const weekDays = Array.from({ length: 7 }, (_, index) => weekStart(anchor) + index * 86400000);

  const go = (delta: number) => {
    setNavigated(true);
    setAnchor((current) =>
      week ? current + delta * 7 * 86400000 : Date.UTC(new Date(current).getUTCFullYear(), new Date(current).getUTCMonth() + delta, 1)
    );
  };

  const chip = (event: (typeof result.events)[number], key: string) => {
    const colorIndex = Math.max(0, groups.indexOf(event.group || "—"));
    return (
      <div
        key={key}
        title={`${event.label}${event.group ? ` — ${event.group}` : ""}`}
        style={{
          background: COLORS[colorIndex % COLORS.length],
          color: "#fff",
          borderRadius: 3,
          padding: "1px 4px",
          marginBottom: 2,
          overflow: "hidden",
          textOverflow: "ellipsis",
          whiteSpace: "nowrap",
        }}
      >
        {event.label}
      </div>
    );
  };

  const dayMonth = (ms: number) => {
    const date = new Date(ms);
    return `${String(date.getUTCDate()).padStart(2, "0")}/${String(date.getUTCMonth() + 1).padStart(2, "0")}`;
  };
  const headerLabel = week
    ? `Semaine du ${dayMonth(weekStart(anchor))} au ${dayMonth(weekStart(anchor) + 6 * 86400000)}`
    : monthLabel(year, month);

  return (
    <div style={{ height: "100%", display: "flex", flexDirection: "column", fontSize: 12 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "4px 8px",
          borderBottom: "1px solid #e0e0e0",
        }}
      >
        <button type="button" onClick={() => go(-1)} style={{ cursor: "pointer" }}>
          ◀
        </button>
        <button type="button" onClick={() => go(1)} style={{ cursor: "pointer" }}>
          ▶
        </button>
        <strong style={{ fontSize: 13 }}>{headerLabel}</strong>
        <button
          type="button"
          onClick={() => {
            setNavigated(false);
            setAnchor(Date.now());
          }}
          style={{ marginLeft: "auto", cursor: "pointer" }}
        >
          Aujourd'hui
        </button>
      </div>

      {week ? (
        <div style={{ flex: 1, display: "grid", gridTemplateColumns: "repeat(7, minmax(0, 1fr))" }}>
          {weekDays.map((ms) => {
            const key = dayKey(ms);
            const dayEvents = byDay.get(key) ?? [];
            return (
              <div
                key={key}
                style={{ borderRight: "1px solid #f1f3f4", padding: 4, overflow: "auto" }}
              >
                <div style={{ fontWeight: key === today ? 700 : 400, color: key === today ? "#e0607e" : "#3c4043", marginBottom: 4 }}>
                  {WEEKDAYS[(new Date(ms).getUTCDay() + 6) % 7]} {new Date(ms).getUTCDate()}
                </div>
                {dayEvents.map((event, index) => chip(event, `${key}-${index}`))}
              </div>
            );
          })}
        </div>
      ) : (
        <>
          <div
            style={{
              display: "grid",
              gridTemplateColumns: "repeat(7, minmax(0, 1fr))",
              borderBottom: "1px solid #e0e0e0",
              background: "#fafafa",
            }}
          >
            {WEEKDAYS.map((day) => (
              <div key={day} style={{ padding: "3px 0", textAlign: "center", color: "#5f6368" }}>
                {day}
              </div>
            ))}
          </div>
          <div
            style={{
              flex: 1,
              display: "grid",
              gridTemplateColumns: "repeat(7, minmax(0, 1fr))",
              gridTemplateRows: "repeat(6, minmax(0, 1fr))",
              overflow: "auto",
            }}
          >
            {calendarCells(year, month).map((ms) => {
              const date = new Date(ms);
              const key = dayKey(ms);
              const inMonth = date.getUTCMonth() === month;
              const dayEvents = byDay.get(key) ?? [];
              return (
                <div
                  key={key}
                  style={{
                    borderRight: "1px solid #f1f3f4",
                    borderBottom: "1px solid #f1f3f4",
                    padding: 2,
                    minHeight: 44,
                    background: inMonth ? "#fff" : "#fbfbfb",
                    opacity: inMonth ? 1 : 0.55,
                    boxSizing: "border-box",
                    overflow: "hidden",
                  }}
                >
                  <div
                    style={{
                      textAlign: "right",
                      fontWeight: key === today ? 700 : 400,
                      color: key === today ? "#e0607e" : "#3c4043",
                      marginBottom: 2,
                    }}
                  >
                    {date.getUTCDate()}
                  </div>
                  {dayEvents.slice(0, 3).map((event, index) => chip(event, `${key}-${index}`))}
                  {dayEvents.length > 3 && (
                    <div style={{ color: "#5f6368" }}>+{dayEvents.length - 3}</div>
                  )}
                </div>
              );
            })}
          </div>
        </>
      )}
    </div>
  );
}

const CalendarBase = new UICompBuilder(
  {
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
    dateField: withDefault(QueryColumnSelectControl, "date"),
    labelField: withDefault(QueryColumnSelectControl, "label"),
    groupField: withDefault(QueryColumnSelectControl, "group"),
    calendarView: dropdownControl(
      [
        { label: "Mois", value: "month" },
        { label: "Semaine", value: "week" },
      ],
      "month"
    ),
    data: withDefault(StringControl, DEFAULT_DATA),
  },
  (props) => (
    <CalendarView
      dataQuery={props.dataQuery.value}
      sourceMode={props.sourceMode}
      expression={props.expression}
      dateField={props.dateField}
      labelField={props.labelField}
      groupField={props.groupField}
      calendarView={props.calendarView}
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
      {(children.sourceMode.getView() !== "json" &&
        (children.sourceMode.getView() !== "auto" ||
          children.dataQuery.getView().value !== "" ||
          children.expression.getView() !== "")) && [
        children.dateField.propertyView({
          label: "Champ date",
          queryName: listName,
        }),
        children.labelField.propertyView({
          label: "Champ libellé",
          queryName: listName,
        }),
        children.groupField.propertyView({
          label: "Champ groupe (facultatif)",
          queryName: listName,
        }),
      ]}
      {children.calendarView.propertyView({ label: "Affichage" })}
      {(children.sourceMode.getView() === "json" ||
        (children.sourceMode.getView() === "auto" &&
          children.dataQuery.getView().value === "" &&
          children.expression.getView() === "")) &&
        children.data.propertyView({ label: "Données statiques (JSON : date/label/group)" })}
    </Section>
      );
    })
  .setExposeStateConfigs([NameConfigHidden])
  .build();

export const GbCalendarComp = class extends CalendarBase {
  override autoHeight(): boolean {
    return false;
  }
};