import { CodeType } from "lowcoder-core";
import React, { ReactNode } from "react";
import { EditorState, EditorView } from "./codeMirror";
import type { CompletionSource } from "./completion/completion";

// if new style needed, pls contact @libin
export type StyleName = "medium" | "higher" | "window" | "fill";

export type Language = "sql" | "javascript" | "css" | "html" | "json";

export interface CodeEditorAIHelp {
  label?: string;
  targetKind?: "sql" | "javascript" | "echarts-option" | "json" | "component-field";
  datasourceId?: string;
  queryType?: string;
  queryName?: string;
  componentName?: string;
  fieldName?: string;
  fieldDescription?: string;
  targetId?: string;
}

export interface CodeEditorControlParams {
  placeholder?: string;
  styleName?: StyleName;
  disableCard?: boolean;
  language?: Language;
  indentWithTab?: boolean;
  tooltipContainer?: HTMLElement;
  expandable?: boolean;
  onFocus?: (focused: boolean) => void;
  showLineNum?: boolean;

  enableIcon?: boolean;
  widgetPopup?: (v: EditorView) => ReactNode;
  onClick?: (e: React.MouseEvent, v: EditorView) => void;
  extraOnChange?: (state: EditorState) => void;
  cardRichContent?: (s: string) => ReactNode;
  cardTips?: ReactNode;
  enableMetaCompletion?: boolean;
  enableAIHelp?: boolean;
  aiHelp?: CodeEditorAIHelp;
}

export interface CodeEditorProps extends CodeEditorControlParams {
  label?: ReactNode;
  value?: string;
  codeType?: CodeType;

  /**
   * Sources d'autocomplétion SUPPLÉMENTAIRES, ajoutées APRÈS les sources
   * natives (exposition des comps, tern, méta-données SQL).
   *
   * 🔌 Point d'extension ADDITIF : sans cette prop, la liste des sources est
   * exactement celle d'avant. Elle permet à une application (GristBlocks) de
   * proposer ses propres suggestions — par exemple des références `#Table.colonne`
   * — dans les champs natifs de l'inspecteur, sans modifier les suggestions
   * existantes.
   *
   * La source reçoit le `CompletionContext` de CodeMirror et rend un
   * `CompletionResult` ou `null` : elle décide seule quand elle s'active.
   */
  completionSources?: CompletionSource[];

  // extension
  exposingData?: Record<string, unknown>;
  boostExposingData?: Record<string, unknown>;
  enableClickCompName?: boolean;
  onChange?: (state: EditorState) => void;

  // eval info card
  cardTitle?: string;
  cardContent?: string;
  hasError?: boolean;
  segments?: { value: string; success: boolean }[];

  bordered?: boolean;
}

export const MetaDataContext = React.createContext<Record<string, string> | undefined>(undefined);
