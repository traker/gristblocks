/**
 * GristBlocks — P7.42 : résolution des références Grist.
 */
import { resolveReferenceRows } from "./gristReferences";

const tables: Record<string, Record<string, unknown[]>> = {
  _grist_Tables_column: {
    id: [1, 2],
    colId: ["soudeur", "date"],
    type: ["Ref:Soudeurs", "Date"],
  },
  Soudeurs: {
    id: [2, 3],
    nom: ["Alice", "Bob"],
  },
};

beforeAll(() => {
  (window as unknown as { grist: unknown }).grist = {
    docApi: {
      fetchTable: async (table: string) => tables[table],
    },
  };
});

describe("resolveReferenceRows", () => {
  test("id et [\"L\", id] → nom", async () => {
    const rows = [{ soudeur: 2 }, { soudeur: ["L", 3] }];
    const resolved = (await resolveReferenceRows(rows, ["soudeur"])) as Array<{
      soudeur: unknown;
    }>;
    expect(resolved[0].soudeur).toBe("Alice");
    expect(resolved[1].soudeur).toBe("Bob");
  });

  test("RefList → jointure ; colonne non réf inchangée", async () => {
    const rows = [{ soudeur: [2, 3], date: "2026-01-01" }];
    const resolved = (await resolveReferenceRows(rows, ["soudeur", "date"])) as Array<{
      soudeur: unknown;
      date: unknown;
    }>;
    expect(resolved[0].soudeur).toBe("Alice, Bob");
    expect(resolved[0].date).toBe("2026-01-01");
  });
});
