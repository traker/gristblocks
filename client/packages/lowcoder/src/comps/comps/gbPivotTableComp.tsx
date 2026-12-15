/**
 * GristBlocks — P7.29 : tableau croisé dynamique LOCAL (`pivotTable`).
 *
 * Lignes × colonnes × mesure, agrégation sum/avg/count/min/max, totaux.
 * Remplace le composant distant `pivotTable` (paquet react-pivottable).
 *
 * ⚠️ Le résultat agrégé est **exposé** (`data`) pour les graphiques :
 *   {{ pivot1.data }} → [{ label, "<valeur de colonne>": n, … , total }]
 * Cela fonctionne en mode expression / JSON (l'exposition ne lit pas l'éditeur).
 */
import { BoolControl } from "comps/controls/boolControl";
import { NumberControl, StringControl } from "comps/controls/codeControl";
import QuerySelectControl from "comps/controls/querySelectControl";
import QueryColumnSelectControl from "comps/controls/queryColumnSelectControl";
import { dropdownControl } from "comps/controls/dropdownControl";
import { EditorContext } from "comps/editorState";
import { UICompBuilder, withDefault } from "comps/generators";
import { CompDepsConfig } from "comps/generators/withExposing";
import type { Node } from "lowcoder-core";
import { controlItem, Section, sectionNames } from "lowcoder-design";
import React, { useContext, useEffect, useMemo, useState } from "react";
import { isExperimentalExpressionsAllowed } from "@gristblocks/grist-bridge";
import { buildPivot, type PivotAggregation } from "./gbPivot";

const DEFAULT_DATA = JSON.stringify(
  [
    { region: "Nord", mois: "2026-01", montant: 120 },
    { region: "Nord", mois: "2026-02", montant: 80 },
    { region: "Sud", mois: "2026-01", montant: 60 },
    { region: "Sud", mois: "2026-02", montant: 140 },
  ],
  null,
  2
);

function asAggregation(value: string): PivotAggregation {
  return value === "avg" || value === "count" || value === "min" || value === "max"
    ? value
    : "sum";
}

function parseRows(value: unknown): unknown {
  if (typeof value !== "string") return value;
  try {
    return JSON.parse(value);
  } catch {
    return null;
  }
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

/**
 * ⚠️ P7.41 — RÉFÉRENCES GRIST : une colonne `Ref:Table` contient des ids.
 * On charge `_grist_Tables_column` une fois, puis la table liée, pour afficher
 * le NOM (colonne d'affichage) au lieu de l'id.
 */
function useResolvedRefs(fieldNames: string[]): Record<string, Map<number, string>> {
  const [maps, setMaps] = useState<Record<string, Map<number, string>>>({});
  const key = fieldNames.join(",");

  useEffect(() => {
    const doc = (window as unknown as { grist?: { docApi?: any } }).grist?.docApi;
    if (!doc?.fetchTable || fieldNames.length === 0) return;
    let cancelled = false;
    void (async () => {
      try {
        const columns = await doc.fetchTable("_grist_Tables_column");
        const byCol: Record<string, string> = {};
        (columns.colId || []).forEach((columnId: string, index: number) => {
          const type = String(columns.type?.[index] || "");
          if (type.startsWith("Ref:")) {
            byCol[columnId] = type.slice(4);
            byCol[columnId.toLowerCase()] = type.slice(4);
          }
        });
        const result: Record<string, Map<number, string>> = {};
        for (const field of fieldNames) {
          const table = byCol[field] ?? byCol[field.toLowerCase()];
          if (!table || result[field]) continue;
          const data = await doc.fetchTable(table);
          const ids: number[] = data.id || [];
          const keys = Object.keys(data).filter((k) => k !== "id" && k !== "manualSort");
          const displayKey =
            keys.find((k) => /^(nom|name|titre|label|libelle|raison|client|soudeur)/i.test(k)) ??
            keys.find((k) => typeof data[k]?.[0] === "string") ??
            keys[0];
          const map = new Map<number, string>();
          ids.forEach((id: number, index: number) => {
            const value = data[displayKey]?.[index];
            if (value !== undefined && value !== null && value !== "") map.set(Number(id), String(value));
          });
          result[field] = map;
        }
        if (!cancelled) setMaps(result);
      } catch {
        // Références facultatives : on garde les ids.
      }
    })();
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);

  return maps;
}

/** Remplace les ids de référence par leur nom (cellule `id` ou `["L", id]`). */
function resolveRefRows(
  rows: unknown,
  fields: string[],
  maps: Record<string, Map<number, string>>
): unknown {
  if (!Array.isArray(rows)) return rows;
  return rows.map((row) => {
    if (!row || typeof row !== "object") return row;
    const copy: Record<string, unknown> = { ...(row as Record<string, unknown>) };
    fields.forEach((field) => {
      const map = maps[field];
      if (!map) return;
      const value = copy[field];
      const id = Array.isArray(value) ? Number(value[1]) : Number(value);
      if (Number.isFinite(id) && map.has(id)) copy[field] = map.get(id);
    });
    return copy;
  });
}

/**
 * ⚠️ P7.35 — l'exposition (`data`) ne lit que les champs `expression`/`data` :
 * en mode Query, on synchronise donc `expression` avec `{{query.data}}` (mode
 * natif uniquement — le strict refuse les expressions).
 */
function SyncExpression(props: { expressionComp: { dispatchChangeValueAction: (value: string) => void }; queryName: string }) {
  useEffect(() => {
    if (!props.queryName) return;
    if (!isExperimentalExpressionsAllowed()) return;
    props.expressionComp.dispatchChangeValueAction(`{{${props.queryName}.data}}`);
  }, [props.expressionComp, props.queryName]);
  return null;
}

function PivotView(props: {
  dataQuery: string;
  sourceMode: string;
  expression: unknown;
  rowField: string;
  colField: string;
  valueField: string;
  aggregation: string;
  showTotals: boolean;
  data: string;
}) {
  const editorState = useContext(EditorContext);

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
    if (mode === "expression") return parseRows(props.expression);
    // ⚠️ P7.35 — Query : l'expression synchronisée ({{query.data}}) est prioritaire.
    if (mode === "query" && props.expression !== "" && props.expression !== undefined && props.expression !== null) {
      const fromExpression = parseRows(props.expression);
      if (Array.isArray(fromExpression)) return fromExpression;
    }
    if (mode === "query" && props.dataQuery) {
      const info = editorState?.queryCompInfoList().find((item) => item.name === props.dataQuery);
      return (info?.data as { data?: unknown } | undefined)?.data;
    }
    return parseRows(props.data);
  }, [editorState, props.dataQuery, props.sourceMode, props.expression, props.data]);

  const refMaps = useResolvedRefs([props.rowField, props.colField]);
  const resolvedRows = useMemo(
    () => resolveRefRows(rows, [props.rowField, props.colField], refMaps),
    [rows, props.rowField, props.colField, refMaps]
  );

  const result = useMemo(
    () =>
      buildPivot(resolvedRows, {
        row: props.rowField.trim() || "region",
        col: props.colField.trim() || "mois",
        value: props.valueField.trim() || "montant",
        aggregation: asAggregation(props.aggregation),
      }),
    [resolvedRows, props.rowField, props.colField, props.valueField, props.aggregation]
  );

  if (!result.ok) return messageView(result.message);
  const { pivot } = result;
  const format = (value: number) => (Number.isInteger(value) ? String(value) : value.toFixed(2));
  const cellStyle: React.CSSProperties = {
    border: "1px solid #e0e0e0",
    padding: "4px 8px",
    textAlign: "right",
    fontVariantNumeric: "tabular-nums",
  };

  return (
    <div style={{ height: "100%", overflow: "auto", fontSize: 12 }}>
      <table style={{ borderCollapse: "collapse", width: "100%" }}>
        <thead>
          <tr style={{ background: "#fafafa" }}>
            <th style={{ ...cellStyle, textAlign: "left" }}>{props.rowField || "region"}</th>
            {pivot.colKeys.map((colKey) => (
              <th key={colKey} style={cellStyle}>
                {colKey}
              </th>
            ))}
            {props.showTotals && <th style={{ ...cellStyle, fontWeight: 700 }}>Total</th>}
          </tr>
        </thead>
        <tbody>
          {pivot.rowKeys.map((rowKey) => (
            <tr key={rowKey}>
              <td style={{ ...cellStyle, textAlign: "left", fontWeight: 500 }}>{rowKey}</td>
              {pivot.colKeys.map((colKey) => (
                <td key={colKey} style={cellStyle}>
                  {format(pivot.cells.get(rowKey)?.get(colKey) ?? 0)}
                </td>
              ))}
              {props.showTotals && (
                <td style={{ ...cellStyle, fontWeight: 700 }}>{format(pivot.rowTotals.get(rowKey) ?? 0)}</td>
              )}
            </tr>
          ))}
          {props.showTotals && (
            <tr style={{ background: "#fafafa" }}>
              <td style={{ ...cellStyle, textAlign: "left", fontWeight: 700 }}>Total</td>
              {pivot.colKeys.map((colKey) => (
                <td key={colKey} style={{ ...cellStyle, fontWeight: 700 }}>
                  {format(pivot.colTotals.get(colKey) ?? 0)}
                </td>
              ))}
              <td style={{ ...cellStyle, fontWeight: 700 }}>{format(pivot.grand)}</td>
            </tr>
          )}
        </tbody>
      </table>
    </div>
  );
}

const childrenMap = {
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
  rowField: withDefault(QueryColumnSelectControl, "region"),
  colField: withDefault(QueryColumnSelectControl, "mois"),
  valueField: withDefault(QueryColumnSelectControl, "montant"),
  aggregation: dropdownControl(
    [
      { label: "Somme", value: "sum" },
      { label: "Moyenne", value: "avg" },
      { label: "Comptage", value: "count" },
      { label: "Minimum", value: "min" },
      { label: "Maximum", value: "max" },
    ],
    "sum"
  ),
  showTotals: withDefault(BoolControl, true),
  data: withDefault(StringControl, DEFAULT_DATA),
};

/** Lignes pour l'exposition (`data`) : expression puis JSON. */
function rowsForExposure(input: {
  expression: unknown;
  data: unknown;
}): unknown {
  const expression = input.expression;
  if (expression !== "" && expression !== undefined && expression !== null) {
    return parseRows(expression);
  }
  return parseRows(input.data);
}

const PivotBase = new UICompBuilder(childrenMap, (props) => (
  <PivotView
    dataQuery={props.dataQuery.value}
    sourceMode={props.sourceMode}
    expression={props.expression}
    rowField={props.rowField}
    colField={props.colField}
    valueField={props.valueField}
    aggregation={props.aggregation}
    showTotals={props.showTotals}
    data={props.data}
  />
))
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
      {controlItem(
        { filterText: "sync" },
        (
          <SyncExpression
            expressionComp={children.expression as unknown as { dispatchChangeValueAction: (value: string) => void }}
            queryName={
              children.sourceMode.getView() === "query" || children.sourceMode.getView() === "auto"
                ? children.dataQuery.getView().value
                : ""
            }
          />
        ) as React.ReactElement
      )}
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
      {[
        children.rowField.propertyView({
          label: "Lignes (champ)",
          queryName: listName,
        }),
        children.colField.propertyView({
          label: "Colonnes (champ)",
          queryName: listName,
        }),
        children.valueField.propertyView({
          label: "Mesure (champ)",
          queryName: listName,
        }),
        children.aggregation.propertyView({ label: "Agrégation" }),
        children.showTotals.propertyView({ label: "Afficher les totaux" }),
      ]}
      {(children.sourceMode.getView() === "json" ||
        (children.sourceMode.getView() === "auto" &&
          children.dataQuery.getView().value === "" &&
          children.expression.getView() === "")) &&
        children.data.propertyView({ label: "Données statiques (JSON)" })}
    </Section>
      );
    })
  .setExposeStateConfigs([
    new CompDepsConfig(
      "data",
      (comp) => {
        // ⚠️ Les nœuds exposés sont lus sur les enfants (valeur évaluée).
        const children = (
          comp as unknown as {
            children: Record<string, { exposingNode(): unknown }>;
          }
        ).children;
        return {
          expression: children.expression.exposingNode(),
          data: children.data.exposingNode(),
          row: children.rowField.exposingNode(),
          col: children.colField.exposingNode(),
          value: children.valueField.exposingNode(),
          aggregation: children.aggregation.exposingNode(),
        } as unknown as Record<string, Node<unknown>>;
      },
      (input) => {
        const rows = rowsForExposure({ expression: input.expression, data: input.data });
        const result = buildPivot(rows, {
          row: String(input.row ?? "").trim() || "region",
          col: String(input.col ?? "").trim() || "mois",
          value: String(input.value ?? "").trim() || "montant",
          aggregation: asAggregation(String(input.aggregation ?? "sum")),
        });
        return result.ok ? result.pivot.data : [];
      },
      "Tableau croisé prêt pour les graphiques"
    ) as never,
  ])
  .build();

export const GbPivotTableComp = class extends PivotBase {
  override autoHeight(): boolean {
    return false;
  }
};