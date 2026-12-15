/**
 * GristBlocks — P7.27 : calendrier LOCAL (modèle + grille mensuelle).
 *
 * Lignes de Query → événements datés :
 *
 *   { date, label, group }   (date en ms, libellé facultatif)
 *
 * ⚠️ Dates : `parseDateMs` (secondes Grist, ms, ISO), comme les autres
 * composants. Grille en UTC (pas de décalage de fuseau).
 */
import { parseDateMs } from "./gbChartOption";

export interface CalendarFields {
  readonly date: string;
  readonly label: string;
  readonly group: string;
}

export interface CalendarEvent {
  readonly date: number;
  readonly label: string;
  readonly group: string;
}

export type CalendarResult =
  | { readonly ok: true; readonly events: readonly CalendarEvent[] }
  | { readonly ok: false; readonly message: string };

export const MONTHS = [
  "Janvier",
  "Février",
  "Mars",
  "Avril",
  "Mai",
  "Juin",
  "Juillet",
  "Août",
  "Septembre",
  "Octobre",
  "Novembre",
  "Décembre",
] as const;

export const WEEKDAYS = ["Lun", "Mar", "Mer", "Jeu", "Ven", "Sam", "Dim"] as const;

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

/** Lignes → événements (lignes sans date valide ignorées). */
export function buildCalendarEvents(data: unknown, fields: CalendarFields): CalendarResult {
  const rows = asRows(data);
  if (!rows) return { ok: false, message: "La source n'a pas rendu un tableau." };

  const events: CalendarEvent[] = [];
  rows.forEach((row, index) => {
    const date = parseDateMs(fields.date ? row[fields.date] : undefined);
    if (date === null) return;
    const label = fields.label ? text(row[fields.label]) : "";
    events.push({
      date,
      label: label === "" ? `Événement ${index + 1}` : label,
      group: fields.group ? text(row[fields.group]) : "",
    });
  });

  if (events.length === 0) {
    return { ok: false, message: "Aucun événement avec une date valide." };
  }
  return { ok: true, events };
}

/** Date UTC du 1er du mois (ms). */
export function monthStart(year: number, month: number): number {
  return Date.UTC(year, month, 1);
}

/** 42 jours (6 semaines) à partir du lundi précédant le 1er. */
export function calendarCells(year: number, month: number): number[] {
  const first = monthStart(year, month);
  const weekday = (new Date(first).getUTCDay() + 6) % 7; // 0 = lundi
  const start = first - weekday * 86400000;
  return Array.from({ length: 42 }, (_, index) => start + index * 86400000);
}

/** Clé jour UTC "YYYY-MM-DD". */
export function dayKey(ms: number): string {
  return new Date(ms).toISOString().slice(0, 10);
}

/** Événements indexés par jour (clé `dayKey`). */
export function eventsByDay(
  events: readonly CalendarEvent[]
): Map<string, CalendarEvent[]> {
  const map = new Map<string, CalendarEvent[]>();
  events.forEach((event) => {
    const key = dayKey(event.date);
    const list = map.get(key);
    if (list) list.push(event);
    else map.set(key, [event]);
  });
  return map;
}

/** Lundi (UTC) de la semaine contenant `ms`. */
export function weekStart(ms: number): number {
  const date = new Date(ms);
  const weekday = (date.getUTCDay() + 6) % 7; // 0 = lundi
  return Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), date.getUTCDate() - weekday);
}

/** Libellé « Mois AAAA ». */
export function monthLabel(year: number, month: number): string {
  return `${MONTHS[((month % 12) + 12) % 12]} ${year}`;
}