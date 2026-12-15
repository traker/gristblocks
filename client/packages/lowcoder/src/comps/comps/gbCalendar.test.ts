/**
 * GristBlocks — P7.27 : calendrier (événements, grille, index par jour).
 */
import {
  buildCalendarEvents,
  calendarCells,
  dayKey,
  eventsByDay,
  monthLabel,
  monthStart,
  weekStart,
} from "./gbCalendar";

const FIELDS = { date: "date", label: "label", group: "group" };

describe("buildCalendarEvents", () => {
  test("dates ISO et secondes, libellé de repli, groupe", () => {
    const result = buildCalendarEvents(
      [
        { date: "2026-01-05", label: "A", group: "G1" },
        { date: 1767225600 },
        { date: "pas une date" },
      ],
      FIELDS
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.events).toHaveLength(2);
    expect(result.events[0]).toMatchObject({ label: "A", group: "G1" });
    expect(result.events[1].label).toBe("Événement 2");
  });

  test("aucune date valide → refus", () => {
    expect(buildCalendarEvents([{ date: "x" }], FIELDS).ok).toBe(false);
    expect(buildCalendarEvents(null, FIELDS).ok).toBe(false);
  });
});

describe("grille mensuelle", () => {
  test("42 cellules, commençant un lundi", () => {
    const cells = calendarCells(2026, 0); // janvier 2026
    expect(cells).toHaveLength(42);
    expect(new Date(cells[0]).getUTCDay()).toBe(1); // lundi
    expect(dayKey(cells[0])).toBe("2025-12-29");
    expect(monthStart(2026, 0)).toBe(Date.UTC(2026, 0, 1));
  });

  test("début de semaine = lundi", () => {
    // 2026-01-08 = jeudi → lundi 2026-01-05
    expect(dayKey(weekStart(Date.UTC(2026, 0, 8)))).toBe("2026-01-05");
    expect(dayKey(weekStart(Date.UTC(2026, 0, 5)))).toBe("2026-01-05");
  });

  test("libellé de mois", () => {
    expect(monthLabel(2026, 0)).toBe("Janvier 2026");
    expect(monthLabel(2026, 11)).toBe("Décembre 2026");
  });
});

describe("eventsByDay", () => {
  test("regroupe par jour UTC", () => {
    const result = buildCalendarEvents(
      [
        { date: "2026-01-05", label: "A" },
        { date: "2026-01-05", label: "B" },
        { date: "2026-01-06", label: "C" },
      ],
      FIELDS
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const map = eventsByDay(result.events);
    expect(map.get("2026-01-05")).toHaveLength(2);
    expect(map.get("2026-01-06")).toHaveLength(1);
  });
});
