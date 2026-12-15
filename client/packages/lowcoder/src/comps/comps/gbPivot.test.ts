/**
 * GristBlocks — P7.29 : moteur du tableau croisé.
 */
import { buildPivot } from "./gbPivot";

const ROWS = [
  { region: "Nord", mois: "2026-01", montant: 120 },
  { region: "Nord", mois: "2026-02", montant: 80 },
  { region: "Sud", mois: "2026-01", montant: 60 },
  { region: "Sud", mois: "2026-02", montant: 140 },
];
const FIELDS = { row: "region", col: "mois", value: "montant", aggregation: "sum" as const };

describe("buildPivot", () => {
  test("somme : cellules, lignes, colonnes, totaux", () => {
    const result = buildPivot(ROWS, FIELDS);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const { pivot } = result;
    expect(pivot.rowKeys).toEqual(["Nord", "Sud"]);
    expect(pivot.colKeys).toEqual(["2026-01", "2026-02"]);
    expect(pivot.cells.get("Nord")?.get("2026-01")).toBe(120);
    expect(pivot.rowTotals.get("Sud")).toBe(200);
    expect(pivot.colTotals.get("2026-02")).toBe(220);
    expect(pivot.grand).toBe(400);
    expect(pivot.data[0]).toEqual({ label: "Nord", "2026-01": 120, "2026-02": 80, total: 200 });
  });

  test("moyenne et comptage", () => {
    const avg = buildPivot(
      [
        { r: "A", c: "x", v: 10 },
        { r: "A", c: "x", v: 20 },
      ],
      { row: "r", col: "c", value: "v", aggregation: "avg" }
    );
    expect(avg.ok).toBe(true);
    if (avg.ok) expect(avg.pivot.cells.get("A")?.get("x")).toBe(15);

    const count = buildPivot(ROWS, { ...FIELDS, aggregation: "count" });
    expect(count.ok).toBe(true);
    if (count.ok) expect(count.pivot.cells.get("Nord")?.get("2026-01")).toBe(1);
  });

  test("valeur non numérique ignorée (sum) ; refus sans champ de lignes", () => {
    const sum = buildPivot(
      [
        { r: "A", c: "x", v: "abc" },
        { r: "A", c: "x", v: 5 },
      ],
      { row: "r", col: "c", value: "v", aggregation: "sum" }
    );
    expect(sum.ok).toBe(true);
    if (sum.ok) expect(sum.pivot.cells.get("A")?.get("x")).toBe(5);
    expect(buildPivot(ROWS, { ...FIELDS, row: "" }).ok).toBe(false);
  });
});
