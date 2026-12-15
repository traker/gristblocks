import type { CodeEditorControlParams } from "base/codeEditor/codeEditorTypes";
import type { CompletionSource } from "base/codeEditor/completion/completion";
import { Comp } from "lowcoder-core";
import { CSSProperties, ReactNode } from "react";

export type ControlLayout = "horizontal" | "vertical"; // set propertyView's layout, default horizontal;
export type ControlPlacement = "bottom" | "right" | "modal"; // set propertyView's position, default right;

export interface ControlParams extends CodeEditorControlParams {
  key?: string;
  label?: ReactNode;
  tooltip?: ReactNode;
  width?: string;
  layout?: ControlLayout;
  labelEllipsis?: boolean;
  placement?: ControlPlacement;
  lastNode?: ReactNode;
  preInputNode?: ReactNode;
  childrenWrapperStyle?: CSSProperties;
  extraChildren?: ReactNode;
  IconType?: "OnlyAntd" | "All" | "default" | undefined;
  /**
   * Sources d'autocomplétion supplémentaires, transmises au `CodeEditor` du
   * contrôle (🔌 point d'extension ADDITIF, P5.6.8/D1).
   *
   * Permet à un appelant de `propertyView({ … })` d'enrichir l'éditeur d'un
   * contrôle natif sans le remplacer ni le dupliquer.
   */
  completionSources?: CompletionSource[];
}

export interface ControlType {
  new (params: any): Comp<any> & {
    propertyView(props: ControlParams): ReactNode;
  };
}
