/**
 * GristBlocks — P7.25 : contrôle « colonne de Query ».
 *
 * Quand une Query est choisie comme source, les champs d'association doivent
 * proposer une **liste** des colonnes disponibles au lieu d'un texte libre.
 *
 * Le contrôle ne lit QUE `queryCompInfoList()` du Studio (aucune évaluation) :
 * les colonnes sont les clés des lignes exposées par la Query.
 *
 * - `multiple` : valeur CSV (`a,b`) — utile pour les séries de graphique.
 * - Sans colonnes connues (Query vide ou non exécutée) : **repli texte**.
 */
import { EditorContext } from "comps/editorState";

import { controlItem, ControlPropertyViewWrapper } from "lowcoder-design";
import { default as Input } from "antd/es/input";
import { default as Select } from "antd/es/select";
import React, { useContext } from "react";
import { StringControl } from "./codeControl";
import { ControlParams } from "./controlParams";

export interface ColumnSelectOptions extends ControlParams {
  /** Nom de la Query source (vide : aucune liste). */
  readonly queryName?: string;
  /** Sélection multiple → valeur CSV. */
  readonly multiple?: boolean;
}

/** Colonnes exposées par des lignes de Query (dédupliquées). */
export function columnsFromRows(rows: unknown): string[] {
  if (!Array.isArray(rows) || rows.length === 0) return [];
  const first = rows.find(
    (row): row is Record<string, unknown> =>
      Boolean(row) && typeof row === "object" && !Array.isArray(row)
  );
  if (!first) return [];
  return Object.keys(first).filter((key) => key !== "");
}

/** "a, b" → ["a","b"] ; "a,b" → "a,b". */
export function splitCsv(value: string): string[] {
  return (value || "")
    .split(",")
    .map((part) => part.trim())
    .filter(Boolean);
}

function ColumnSelect(props: {
  value: string;
  multiple: boolean;
  queryName: string;
  onChange: (value: string) => void;
}) {
  const editorState = useContext(EditorContext);
  const info = props.queryName
    ? editorState.queryCompInfoList().find((item) => item.name === props.queryName)
    : undefined;
  const rows = (info?.data as { data?: unknown } | undefined)?.data;
  const columns = columnsFromRows(rows);

  if (columns.length === 0) {
    // Repli : texte libre (Query absente, vide, ou non exécutée).
    return (
      <Input
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
        placeholder="Nom de colonne"
        style={{ width: "100%" }}
      />
    );
  }

  const options = columns.map((column) => ({ label: column, value: column }));
  if (props.multiple) {
    return (
      <Select
        mode="multiple"
        showSearch
        allowClear
        style={{ width: "100%" }}
        placeholder="Colonnes"
        value={splitCsv(props.value)}
        options={options}
        onChange={(values: Array<string | { value?: unknown }>) =>
          props.onChange(
            values
              .map((value) =>
                value && typeof value === "object" ? String(value.value ?? "") : String(value ?? "")
              )
              .join(",")
          )
        }
      />
    );
  }
  return (
    <Select
      showSearch
      allowClear
      style={{ width: "100%" }}
      placeholder="Colonne"
      value={props.value === "" ? undefined : props.value}
      options={options}
      onChange={(value: string | undefined) => props.onChange(value ?? "")}
    />
  );
}

/**
 * ⚠️ P7.29 — le contrôle DÉRIVE de `StringControl` (et non d'un
 * `MultiCompBuilder`) pour exposer `exposingNode()` : indispensable quand un
 * composant expose des données calculées qui dépendent de ces champs.
 */
class QueryColumnSelectControl extends StringControl {
  propertyView(options: ColumnSelectOptions) {
    return controlItem(
      { filterText: options.label },
      <ControlPropertyViewWrapper {...options}>
        <ColumnSelect
          value={this.getView()}
          multiple={options.multiple === true}
          queryName={options.queryName ?? ""}
          onChange={(value) => {
            this.dispatchChangeValueAction(value);
          }}
        />
      </ControlPropertyViewWrapper>
    );
  }
}

export default QueryColumnSelectControl;