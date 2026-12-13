/**
 * GristBlocks — P5.6.8 / D3.1 : la simulation d'enregistrements est INACTIVE
 * par défaut.
 *
 * Le Studio ne doit jamais changer d'enregistrement de sa propre initiative :
 * un cycle permanent rendrait toute vérification ambiguë.
 */
jest.mock("rehype-raw", () => ({ __esModule: true, default: (o: unknown) => o }), {
  virtual: true,
});

import * as fs from "fs";
import * as path from "path";
import { isRecordSimulationEnabled } from "./studioPage";

describe("activation de la simulation d'enregistrements", () => {
  test("INACTIVE sans paramètre d'URL", () => {
    expect(isRecordSimulationEnabled("")).toBe(false);
    expect(isRecordSimulationEnabled("?foo=bar")).toBe(false);
  });

  test("INACTIVE avec une valeur autre que 1", () => {
    expect(isRecordSimulationEnabled("?gbSimulateRecords=0")).toBe(false);
    expect(isRecordSimulationEnabled("?gbSimulateRecords=true")).toBe(false);
    expect(isRecordSimulationEnabled("?gbSimulateRecords=")).toBe(false);
  });

  test("ACTIVE uniquement sur demande explicite", () => {
    expect(isRecordSimulationEnabled("?gbSimulateRecords=1")).toBe(true);
    expect(isRecordSimulationEnabled("?other=x&gbSimulateRecords=1")).toBe(true);
  });

  test("le cycle est conditionné dans le code du Studio", () => {
    const src = fs.readFileSync(path.join(__dirname, "studioPage.tsx"), "utf8");
    const iGuard = src.indexOf("if (!isRecordSimulationEnabled()) return;");
    const iTimer = src.indexOf("window.setInterval(");
    expect(iGuard).toBeGreaterThan(-1);
    expect(iTimer).toBeGreaterThan(iGuard); // la garde PRÉCÈDE le minuteur
  });

  test("aucun minuteur de changement d'enregistrement hors de la garde", () => {
    const src = fs.readFileSync(path.join(__dirname, "studioPage.tsx"), "utf8");
    // Un seul `setInterval` dans tout le fichier, et il est protégé.
    const intervals = src.match(/window\.setInterval\(/g) ?? [];
    expect(intervals.length).toBe(1);
  });

  test("aucune interface de démonstration ajoutée", () => {
    const src = fs.readFileSync(path.join(__dirname, "studioPage.tsx"), "utf8");
    // L'activation passe par l'URL, pas par un bouton.
    expect(src).not.toMatch(/gbSimulateRecords[\s\S]{0,80}<button/);
    expect(src).not.toMatch(/<button[^>]*simulat/i);
  });
});
