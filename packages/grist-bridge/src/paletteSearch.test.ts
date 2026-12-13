/**
 * GristBlocks Studio — P6.G : recherche de la palette (fonctions pures).
 */
import {
  normalizePaletteSearch,
  paletteEntryMatches,
  type PaletteSearchEntry,
} from "./paletteSearch";

const entry = (over: Partial<PaletteSearchEntry> = {}): PaletteSearchEntry => ({
  compType: "numberInput",
  name: "Nombre",
  enName: "Number Input",
  keywords: "numérique quantité",
  ...over,
});

describe("normalizePaletteSearch", () => {
  test("minuscules, sans accents, sans espaces autour", () => {
    expect(normalizePaletteSearch("  Réduire  ")).toBe("reduire");
    expect(normalizePaletteSearch("Numéro")).toBe("numero");
  });

  test("chaîne vide ou absente", () => {
    expect(normalizePaletteSearch("")).toBe("");
    expect(normalizePaletteSearch(undefined as unknown as string)).toBe("");
  });
});

describe("paletteEntryMatches", () => {
  test("requête vide : tout correspond", () => {
    expect(paletteEntryMatches(entry(), "")).toBe(true);
    expect(paletteEntryMatches(entry(), "   ")).toBe(true);
  });

  test("trouve par nom traduit, nom anglais, compType et mots-clés", () => {
    expect(paletteEntryMatches(entry(), "nombre")).toBe(true);
    expect(paletteEntryMatches(entry(), "number input")).toBe(true);
    expect(paletteEntryMatches(entry(), "numberInput")).toBe(true);
    expect(paletteEntryMatches(entry(), "quantite")).toBe(true); // sans accent
  });

  test("insensible à la casse et aux accents", () => {
    expect(paletteEntryMatches(entry(), "NOMBRE")).toBe(true);
    // « numérique » est dans les mots-clés ; la requête accentuée doit matcher.
    expect(paletteEntryMatches(entry(), "NUMÉRIQUE")).toBe(true);
  });

  test("multi-termes : TOUS les termes doivent correspondre (ET)", () => {
    expect(paletteEntryMatches(entry(), "number input")).toBe(true);
    expect(paletteEntryMatches(entry(), "number date")).toBe(false);
  });

  test("aucune correspondance", () => {
    expect(paletteEntryMatches(entry(), "iframe")).toBe(false);
    expect(paletteEntryMatches(entry(), "xyz")).toBe(false);
  });

  test("les champs absents sont ignorés sans erreur", () => {
    expect(paletteEntryMatches({ compType: "button" }, "button")).toBe(true);
    expect(paletteEntryMatches({ compType: "button" }, "nombre")).toBe(false);
  });
});
