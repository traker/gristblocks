/**
 * GristBlocks — P7.44 (Lot A) : tableau LOCAL en LECTURE SEULE (`tableLite`).
 *
 * Lié à une Query (sans expression requise), `selectedRecord`, une expression
 * `{{query.data}}` ou du JSON statique :
 *
 * - choix des colonnes, tri par clic, recherche, pagination ;
 * - références Grist résolues (noms au lieu d'ids) ;
 * - AUCUNE écriture : le composant ne modifie jamais Grist.
 */
import { NumberControl, StringControl } from "comps/controls/codeControl";
import { BoolControl } from "comps/controls/boolControl";
import QuerySelectControl from "comps/controls/querySelectControl";
import QueryColumnSelectControl from "comps/controls/queryColumnSelectControl";
import { dropdownControl } from "comps/controls/dropdownControl";
import { EditorContext } from "comps/editorState";
import { UICompBuilder, withDefault } from "comps/generators";
import { NameConfigHidden } from "comps/generators/withExposing";
import { controlItem, Section, sectionNames } from "lowcoder-design";
import React, { useContext, useMemo, useState } from "react";
import { SELECTED_RECORD, useGristSelectedRecord } from "gristblocks-studio/gristSelectedRecord";
import { useResolvedRows } from "gristblocks-studio/gristReferences";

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

function displayValue(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (Array.isArray(value)) return value.map((entry) => displayValue(entry)).join(", ");
  if (typeof value === "object") return JSON.stringify(value);
  return String(value);
}

function TableView(props: {
  dataQuery: string;
  sourceMode: string;
  expression: unknown;
  columns: string;
  pageSize: number;
  searchable: boolean;
  data: string;
}) {
  const editorState = useContext(EditorContext);
  const selectedRecord = useGristSelectedRecord();
  const [page, setPage] = useState(1);
  const [search, setSearch] = useState("");
  const [sortKey, setSortKey] = useState<string | null>(null);
  const [sortAsc, setSortAsc] = useState(true);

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

  const sourceRows = useMemo(() => {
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
  }, [mode, props.expression, props.dataQuery, props.data, selectedRecord, editorState]);

  const rowObjects = useMemo(
    () =>
      Array.isArray(sourceRows)
        ? sourceRows.filter(
            (row): row is Record<string, unknown> =>
              Boolean(row) && typeof row === "object" && !Array.isArray(row)
          )
        : [],
    [sourceRows]
  );

  // ⚠️ Les clés servent AUSSI à la résolution des références.
  const allKeys = useMemo(() => {
    const keys: string[] = [];
    rowObjects.forEach((row) =>
      Object.keys(row).forEach((key) => {
        if (!keys.includes(key)) keys.push(key);
      })
    );
    return keys;
  }, [rowObjects]);

  const rows = useResolvedRows(rowObjects, allKeys) as Record<string, unknown>[];

  const visibleColumns = useMemo(() => {
    // ⚠️ P7.44b — normalisation : une valeur non-chaîne (objet/tableau
    // héritée) ne doit jamais s'afficher « [object Object] ».
    const raw: unknown = props.columns;
    const wanted: string[] = Array.isArray(raw)
      ? raw.map((entry) =>
          entry && typeof entry === "object"
            ? String((entry as { value?: unknown }).value ?? "")
            : String(entry ?? "")
        )
      : typeof raw === "string"
        ? raw.split(",")
        : [];
    // ⚠️ P7.44c — une config héritée peut valoir « [object Object],date » :
    // on écarte ces jetons et on retombe sur TOUTES les colonnes.
    const cleaned = wanted
      .map((column) => column.trim())
      .filter((column) => column !== "" && !/^\[object Object\]$/i.test(column));
    if (cleaned.length > 0) return cleaned;
    return allKeys.filter((key) => !key.startsWith("_"));
  }, [props.columns, allKeys]);

  const filtered = useMemo(() => {
    if (search.trim() === "") return rows;
    const needle = search.trim().toLowerCase();
    return rows.filter((row) =>
      visibleColumns.some((column) => displayValue(row[column]).toLowerCase().includes(needle))
    );
  }, [rows, search, visibleColumns]);

  const sorted = useMemo(() => {
    if (!sortKey) return filtered;
    const copy = [...filtered];
    copy.sort((a, b) => {
      const left = a[sortKey];
      const right = b[sortKey];
      const leftNumber = Number(left);
      const rightNumber = Number(right);
      if (Number.isFinite(leftNumber) && Number.isFinite(rightNumber)) {
        return sortAsc ? leftNumber - rightNumber : rightNumber - leftNumber;
      }
      const compare = displayValue(left).localeCompare(displayValue(right));
      return sortAsc ? compare : -compare;
    });
    return copy;
  }, [filtered, sortKey, sortAsc]);

  const pageSize =
    Number.isFinite(props.pageSize) && props.pageSize >= 1 ? Math.floor(props.pageSize) : 20;
  const pageCount = Math.max(1, Math.ceil(sorted.length / pageSize));
  const currentPage = Math.min(Math.max(1, page), pageCount);
  const pageRows = sorted.slice((currentPage - 1) * pageSize, currentPage * pageSize);

  if (!Array.isArray(sourceRows)) return messageView("La source n'a pas rendu un tableau.");
  if (rows.length === 0) return messageView("Aucune ligne à afficher.");

  const toggleSort = (column: string) => {
    if (sortKey === column) {
      setSortAsc(!sortAsc);
    } else {
      setSortKey(column);
      setSortAsc(true);
    }
  };

  const cellStyle: React.CSSProperties = {
    borderBottom: "1px solid #f1f3f4",
    padding: "4px 8px",
    whiteSpace: "nowrap",
    maxWidth: 320,
    overflow: "hidden",
    textOverflow: "ellipsis",
  };

  return (
    <div style={{ height: "100%", display: "flex", flexDirection: "column", fontSize: 12 }}>
      <div
        style={{
          display: "flex",
          alignItems: "center",
          gap: 8,
          padding: "4px 8px",
          borderBottom: "1px solid #e0e0e0",
          background: "#fafafa",
        }}
      >
        {props.searchable && (
          <input
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setPage(1);
            }}
            placeholder="Rechercher…"
            style={{ flex: 1, minWidth: 120, height: 24, padding: "0 6px", fontSize: 12 }}
          />
        )}
        <span style={{ color: "#5f6368", marginLeft: "auto" }}>
          {sorted.length} ligne{sorted.length > 1 ? "s" : ""}
        </span>
        <button
          type="button"
          disabled={currentPage <= 1}
          onClick={() => setPage(currentPage - 1)}
          style={{ cursor: "pointer" }}
        >
          ◀
        </button>
        <span>
          {currentPage} / {pageCount}
        </span>
        <button
          type="button"
          disabled={currentPage >= pageCount}
          onClick={() => setPage(currentPage + 1)}
          style={{ cursor: "pointer" }}
        >
          ▶
        </button>
      </div>
      <div style={{ flex: 1, overflow: "auto" }}>
        <table style={{ borderCollapse: "collapse", width: "100%" }}>
          <thead>
            <tr style={{ background: "#fafafa" }}>
              {visibleColumns.map((column) => (
                <th
                  key={column}
                  onClick={() => toggleSort(column)}
                  style={{
                    ...cellStyle,
                    position: "sticky",
                    top: 0,
                    background: "#fafafa",
                    textAlign: "left",
                    cursor: "pointer",
                    userSelect: "none",
                  }}
                >
                  {String(column)}
                  {sortKey === column ? (sortAsc ? " ▲" : " ▼") : ""}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {pageRows.map((row, index) => (
              <tr key={index}>
                {visibleColumns.map((column) => (
                  <td key={column} title={displayValue(row[column])} style={cellStyle}>
                    {displayValue(row[column])}
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

const TableBase = new UICompBuilder(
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
    columns: QueryColumnSelectControl,
    pageSize: withDefault(NumberControl, 20),
    searchable: withDefault(BoolControl, true),
    data: withDefault(StringControl, "[]"),
  },
  (props) => (
    <TableView
      dataQuery={props.dataQuery.value}
      sourceMode={props.sourceMode}
      expression={props.expression}
      columns={props.columns}
      pageSize={Number(props.pageSize)}
      searchable={props.searchable}
      data={props.data}
    />
  )
)
  .setPropertyViewFn((children) => {
    const sourceMode = children.sourceMode.getView();
    const queryNameValue = children.dataQuery.getView().value;
    const listName =
      (sourceMode === "query" || (sourceMode === "auto" && queryNameValue !== "")) &&
      queryNameValue !== SELECTED_RECORD
        ? queryNameValue
        : "";
    return (
      <Section name={sectionNames.data}>
        {children.sourceMode.propertyView({ label: "Source de données" })}
        {(sourceMode === "query" || sourceMode === "auto") &&
          controlItem(
            { filterText: "Query (source de données)" },
            children.dataQuery.propertyView({ label: "Query (source de données)" }) as React.ReactElement
          )}
        {(sourceMode === "expression" ||
          (sourceMode === "auto" && queryNameValue === "")) &&
          children.expression.propertyView({ label: "Expression (ex. {{ q1.data }})" })}
        {children.columns.propertyView({
          label: "Colonnes affichées (vide = toutes)",
          queryName: listName,
          multiple: true,
        })}
        {children.pageSize.propertyView({ label: "Lignes par page" })}
        {children.searchable.propertyView({ label: "Barre de recherche" })}
        {(sourceMode === "json" ||
          (sourceMode === "auto" && queryNameValue === "" && children.expression.getView() === "")) &&
          children.data.propertyView({ label: "Données statiques (JSON)" })}
      </Section>
    );
  })
  .setExposeStateConfigs([NameConfigHidden])
  .build();

export const GbTableLiteComp = class extends TableBase {
  override autoHeight(): boolean {
    return false;
  }
};