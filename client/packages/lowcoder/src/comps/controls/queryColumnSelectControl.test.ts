/**
 * GristBlocks — P7.25 : options de colonnes issues d'une Query.
 */
import { columnsFromRows, splitCsv } from "./queryColumnSelectControl";

describe("columnsFromRows", () => {
  test("clés du premier objet", () => {
    expect(columnsFromRows([{ id: 1, name: "A", start: "2026-01-01" }])).toEqual([
      "id",
      "name",
      "start",
    ]);
  });

  test("tableau vide / non tableau / entrées invalides", () => {
    expect(columnsFromRows([])).toEqual([]);
    expect(columnsFromRows(null)).toEqual([]);
    expect(columnsFromRows(42)).toEqual([]);
    expect(columnsFromRows([null, "x", { a: 1 }])).toEqual(["a"]);
  });
});

describe("splitCsv", () => {
  test("sépare, nettoie, ignore les vides", () => {
    expect(splitCsv("a, b ,, c")).toEqual(["a", "b", "c"]);
    expect(splitCsv("")).toEqual([]);
  });
});
