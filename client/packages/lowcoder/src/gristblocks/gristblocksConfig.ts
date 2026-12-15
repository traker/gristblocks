
import type {
  ColumnMapping,
  ColumnTransforms,
} from "./columnMapping";

import type { WriteBindings } from "./writeBindings";

export type GristBlocksReadBinding = {
  table: string;
  component: string;
  columns: ColumnMapping;
  transforms?: ColumnTransforms;
};

export type GristBlocksEventBinding = {
  event: string;
  action: "updateRecord";
  writeBinding: string;
};

export type GristBlocksConfig = {
  read: Record<string, GristBlocksReadBinding>;
  write: Record<string, WriteBindings>;
  events: GristBlocksEventBinding[];
};
