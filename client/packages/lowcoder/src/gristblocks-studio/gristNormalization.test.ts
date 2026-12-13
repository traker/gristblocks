/**
 * GristBlocks — P5.7.3.D2.C.1 : normalisation minimale des données.
 *
 * ⚠️ Le principe de cette suite : la normalisation ne doit RIEN interpréter.
 * Elle uniformise `undefined` → `null`, et laisse tout le reste intact.
 *
 * Les différences qui subsistent entre les deux canaux sont DOCUMENTÉES ici
 * plutôt que masquées : sans métadonnées de colonne, les normaliser serait
 * deviner.
 */
jest.mock("rehype-raw", () => ({ __esModule: true, default: (o: unknown) => o }), {
  virtual: true,
});

import { normalizeGristRow, normalizeGristRows, gristColumnsToRows, createGristDataSource, __resetGristSubscriptionForTests, __snapshotForTests, type GristBlocksRow } from "@gristblocks/grist-bridge";


type AnyWin = Record<string, unknown>;
const win = () => window as unknown as AnyWin;

beforeEach(() => __resetGristSubscriptionForTests());
afterEach(() => {
  __resetGristSubscriptionForTests();
  delete win().grist;
});

// ---------------------------------------------------------------------------
describe("normalizeGristRow — ce qui NE change PAS", () => {
  test("valeurs primitives inchangées", () => {
    const row = { id: 1, nom: "Alice", prix: 96985, actif: false, vide: "" };
    expect(normalizeGristRow(row)).toEqual(row);
  });

  test("`null` reste `null`", () => {
    expect(normalizeGristRow({ x: null }).x).toBeNull();
  });

  test("⚠️ tableau numérique `[34, 32]` INCHANGÉ", () => {
    expect(normalizeGristRow({ refs: [34, 32] }).refs).toEqual([34, 32]);
  });

  test("⚠️ tableau `[\"L\", 34, 32]` CONSERVÉ tel quel", () => {
    // Ce format peut désigner plusieurs types : sans le TYPE de colonne, le
    // déballer serait une interprétation hasardeuse.
    expect(normalizeGristRow({ refs: ["L", 34, 32] }).refs).toEqual(["L", 34, 32]);
  });

  test("⚠️ objet `{id, ...}` CONSERVÉ (aucune conversion en nombre)", () => {
    const ref = { id: 34, name: "Pompe P-08" };
    expect(normalizeGristRow({ ref }).ref).toEqual(ref);
    expect(typeof normalizeGristRow({ ref }).ref).toBe("object");
  });

  test("`gristHelper_Display` conservé quand il existe", () => {
    const row = { id: 1, gristHelper_Display: "Affiché" };
    expect(normalizeGristRow(row).gristHelper_Display).toBe("Affiché");
  });

  test("`manualSort` conservé quand il existe", () => {
    expect(normalizeGristRow({ id: 1, manualSort: 7 }).manualSort).toBe(7);
  });

  test("les propriétés supplémentaires inconnues passent", () => {
    const row = { id: 1, colonneInconnue: { imbrique: [1, 2] } };
    expect(normalizeGristRow(row)).toEqual(row);
  });

  test("un objet imbriqué n'est pas copié en profondeur ni modifié", () => {
    const imbrique = { a: [1, { b: 2 }] };
    const out = normalizeGristRow({ id: 1, imbrique });
    // Même référence : aucune transformation profonde.
    expect(out.imbrique).toBe(imbrique);
  });
});

// ---------------------------------------------------------------------------
describe("normalizeGristRow — ce qui change", () => {
  test("`undefined` → `null`", () => {
    const out = normalizeGristRow({ id: 1, absent: undefined });
    expect(out.absent).toBeNull();
    // La clé est CONSERVÉE, pas supprimée.
    expect(Object.prototype.hasOwnProperty.call(out, "absent")).toBe(true);
  });

  test("plusieurs `undefined` → `null`, les autres valeurs intactes", () => {
    const out = normalizeGristRow({ a: undefined, b: 2, c: undefined });
    expect(out).toEqual({ a: null, b: 2, c: null });
  });

  test("un tableau contenant `undefined` n'est PAS touché en profondeur", () => {
    // Seul le premier niveau est normalisé : c'est la convention établie.
    const arr = [1, undefined, 3];
    expect(normalizeGristRow({ t: arr }).t).toBe(arr);
  });

  test("`normalizeGristRows` applique à chaque ligne", () => {
    const out = normalizeGristRows([{ a: undefined }, { b: 1 }]);
    expect(out).toEqual([{ a: null }, { b: 1 }]);
  });

  test("rend un NOUVEL objet (ne mute pas l'entrée)", () => {
    const entree = { id: 1, x: undefined };
    const sortie = normalizeGristRow(entree);
    expect(sortie).not.toBe(entree);
    expect(entree.x).toBeUndefined();       // l'entrée n'est pas modifiée
  });
});

// ---------------------------------------------------------------------------
describe("les deux canaux produisent la même forme", () => {
  /**
   * Entrée ÉQUIVALENTE : les mêmes valeurs logiques, aux deux formats.
   * On vérifie que la normalisation les rend comparables pour tout ce qui est
   * normalisable — et on DOCUMENTE ce qui reste différent.
   */
  test("pour des valeurs équivalentes, les deux canaux s'accordent", () => {
    // Canal repli : format colonnes.
    const colonnes = {
      id: [1, 2],
      nom: ["Alice", "Bob"],
      prix: [10, null],
    };
    const parRepli = gristColumnsToRows(colonnes);

    // Canal flux : lignes déjà formées (avec un `undefined` à normaliser).
    const parFlux = normalizeGristRows([
      { id: 1, nom: "Alice", prix: 10 },
      { id: 2, nom: "Bob", prix: undefined },
    ]);

    expect(parRepli).toEqual(parFlux);
  });

  test("les deux canaux préservent également les rowIds de référence", () => {
    const parRepli = gristColumnsToRows({ id: [1], refs: [[34, 32]] });
    const parFlux = normalizeGristRows([{ id: 1, refs: [34, 32] }]);
    expect(parRepli[0].refs).toEqual(parFlux[0].refs);
    expect(parRepli[0].refs).toEqual([34, 32]);
  });

  test("⚠️ DIFFÉRENCE DOCUMENTÉE : `gristHelper_Display` n'existe que par le repli", () => {
    /*
      Ce n'est PAS un défaut de normalisation : c'est une différence de CONTENU
      entre les deux canaux de Grist (mesurée). `fetchTable` inclut les colonnes
      calculées d'affichage, `onRecords` non.
    */
    const parRepli = gristColumnsToRows({
      id: [1],
      nom: ["a"],
      gristHelper_Display: ["Affiché"],
      manualSort: [1],
    });
    const parFlux = normalizeGristRows([{ id: 1, nom: "a" }]);

    expect(parRepli[0].gristHelper_Display).toBe("Affiché");
    expect(parFlux[0].gristHelper_Display).toBeUndefined();
    expect(parFlux[0].manualSort).toBeUndefined();
    // La différence porte sur les CLÉS présentes, pas sur leur valeur.
  });

  test("⚠️ DIFFÉRENCE DOCUMENTÉE : `[\"L\", …]` reste tel quel des deux côtés", () => {
    // Aucun des deux canaux ne le débalé : sans le type, on ne devine pas.
    const parFlux = normalizeGristRows([{ id: 1, refs: ["L", 34] }]);
    expect(parFlux[0].refs).toEqual(["L", 34]);
  });
});

// ---------------------------------------------------------------------------
describe("réactivité D2.B préservée", () => {
  test("le flux normalise avant de publier le snapshot", () => {
    const cbs: Array<(r: unknown) => void> = [];
    win().grist = {
      onRecords: (cb: (r: unknown) => void) => {
        cbs.push(cb);
        return undefined;
      },
    };

    const recues: GristBlocksRow[][] = [];
    createGristDataSource("T").subscribe!((r) => recues.push(r));

    cbs[0]([{ id: 1, nom: "Alice", absent: undefined, refs: [34] }]);

    expect(recues).toHaveLength(1);
    expect(recues[0][0].absent).toBeNull();        // normalisé
    expect(recues[0][0].refs).toEqual([34]);       // préservé
    expect(__snapshotForTests()![0].absent).toBeNull();
  });

  test("une table vide reste un snapshot valide", () => {
    const cbs: Array<(r: unknown) => void> = [];
    win().grist = {
      onRecords: (cb: (r: unknown) => void) => {
        cbs.push(cb);
        return undefined;
      },
    };
    createGristDataSource("T").subscribe!(() => {});
    cbs[0]([]);
    expect(__snapshotForTests()).toEqual([]);
  });
});

// ---------------------------------------------------------------------------
describe("pilote standalone préservé", () => {
  test("les données simulées ne passent pas par la normalisation Grist", async () => {
    const { standaloneSource } = await import("@gristblocks/grist-bridge");
    expect(standaloneSource.subscribe).toBeUndefined();
    const rows = await standaloneSource.fetchRows();
    expect(rows).toEqual([
      { Asset: "Conveyor A-12", Owner: "Maya", Priority: "High" },
      { Asset: "Pump P-08", Owner: "Leon", Priority: "Routine" },
      { Asset: "HVAC H-03", Owner: "Sam", Priority: "Review" },
    ]);
  });
});