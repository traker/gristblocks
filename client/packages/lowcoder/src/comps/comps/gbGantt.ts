/**
 * GristBlocks — P7.24 : modèle Gantt ALIGNÉ sur le composant natif.
 *
 * Le Gantt natif (`lowcoder-comp-gantt-chart`) utilise **`gantt-task-react`** et
 * le modèle `Task` de cette bibliothèque — dont les champs du panneau :
 *
 *   Name · Start date · End Date · Progress · Id · Type · Project ·
 *   Dependencies · Hide Children · Display Order
 *
 * Ce module transforme les lignes d'une Query en `Task[]` de gantt-task-react.
 * ⚠️ Dates : `parseDateMs` (secondes Grist, ms, ISO).
 */
import type { Task } from "gantt-task-react";

/** Type natif (non exporté par la racine du paquet). */
export type TaskType = "task" | "milestone" | "project";
import { parseDateMs } from "./gbChartOption";

export const DAY_MS = 24 * 60 * 60 * 1000;

export interface GanttFields {
  readonly task: string;
  readonly start: string;
  readonly end: string;
  readonly progress: string;
  readonly id: string;
  readonly type: string;
  readonly project: string;
  readonly dependencies: string;
  readonly hideChildren: string;
  readonly displayOrder: string;
}

export type GanttResult =
  | { readonly ok: true; readonly tasks: readonly Task[] }
  | { readonly ok: false; readonly message: string };

function asRows(value: unknown): Array<Record<string, unknown>> | null {
  if (!Array.isArray(value)) return null;
  return value.filter(
    (item): item is Record<string, unknown> =>
      Boolean(item) && typeof item === "object" && !Array.isArray(item)
  );
}

function text(value: unknown): string {
  return value === undefined || value === null ? "" : String(value).trim();
}

function truthy(value: unknown): boolean {
  if (typeof value === "boolean") return value;
  const value_ = text(value).toLowerCase();
  return value_ === "true" || value_ === "1" || value_ === "oui" || value_ === "yes";
}

/** 0-1 → pourcentage ; 0-100 tel quel ; borné. */
export function normalizeProgress(value: unknown): number {
  const numeric = Number(value);
  if (!Number.isFinite(numeric)) return 0;
  const percent = numeric <= 1 && numeric > 0 ? numeric * 100 : numeric;
  return Math.min(100, Math.max(0, Math.round(percent)));
}

/** "a, b ; c" → ["a","b","c"]. */
export function parseDependencies(value: unknown): string[] {
  if (Array.isArray(value)) return value.map((item) => text(item)).filter(Boolean);
  return text(value)
    .split(/[,;]/)
    .map((part) => part.trim())
    .filter(Boolean);
}

/** Type natif : task | milestone | project (défaut task). */
export function normalizeType(value: unknown): TaskType {
  const type = text(value).toLowerCase();
  return type === "milestone" || type === "project" ? type : "task";
}

/** Lignes de Query → `Task[]` (pur, sans navigateur). */
export function buildGanttTasks(
  data: unknown,
  fields: GanttFields,
  dayMs: number = DAY_MS
): GanttResult {
  const rows = asRows(data);
  if (!rows) return { ok: false, message: "La source n'a pas rendu un tableau." };

  const tasks: Task[] = [];
  const usedIds = new Set<string>();
  rows.forEach((row, index) => {
    const start = parseDateMs(fields.start ? row[fields.start] : undefined);
    if (start === null) return;
    const rawEnd = parseDateMs(fields.end ? row[fields.end] : undefined);
    let end = rawEnd ?? start + dayMs;
    if (end < start) end = start;

    const name = fields.task ? text(row[fields.task]) : "";
    const baseId = fields.id ? text(row[fields.id]) : "";
    let id = baseId === "" ? `t${index + 1}` : baseId;
    if (usedIds.has(id)) id = `${id}-${index + 1}`;
    usedIds.add(id);

    const displayOrder = fields.displayOrder
      ? Number(row[fields.displayOrder])
      : index;

    tasks.push({
      id,
      name: name === "" ? `Tâche ${index + 1}` : name,
      start: new Date(start),
      end: new Date(end),
      progress: fields.progress ? normalizeProgress(row[fields.progress]) : 0,
      type: fields.type ? normalizeType(row[fields.type]) : "task",
      project: fields.project ? text(row[fields.project]) : "",
      dependencies: fields.dependencies ? parseDependencies(row[fields.dependencies]) : [],
      hideChildren: fields.hideChildren ? truthy(row[fields.hideChildren]) : false,
      displayOrder: Number.isFinite(displayOrder) ? displayOrder : index,
    });
  });

  if (tasks.length === 0) {
    return { ok: false, message: "Aucune tâche avec une date de début valide." };
  }
  return { ok: true, tasks };
}