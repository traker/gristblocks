/**
 * GristBlocks — P7.30 : type de rendu du visualiseur.
 */
import { fileExtension, humanSize, viewerKind } from "./gbFileViewer";

describe("viewerKind", () => {
  test("MIME prioritaire", () => {
    expect(viewerKind("image/png", "x")).toBe("image");
    expect(viewerKind("application/pdf", "x")).toBe("pdf");
    expect(viewerKind("video/mp4", "x")).toBe("video");
    expect(viewerKind("audio/mpeg", "x")).toBe("audio");
    expect(viewerKind("text/csv", "x")).toBe("text");
    expect(viewerKind("application/octet-stream", "x")).toBe("other");
  });

  test("repli sur l'extension", () => {
    expect(viewerKind("", "photo.JPG")).toBe("image");
    expect(viewerKind("", "doc.pdf")).toBe("pdf");
    expect(viewerKind("", "notes.md")).toBe("text");
    expect(viewerKind("", "archive.zip")).toBe("other");
    // ⚠️ P7.33 — Word / Excel.
    expect(viewerKind("", "contrat.docx")).toBe("docx");
    expect(viewerKind("", "budget.XLSX")).toBe("spreadsheet");
    expect(viewerKind("", "ancien.xls")).toBe("spreadsheet");
    expect(viewerKind("", "data.csv")).toBe("text");
  });
});

describe("fileExtension / humanSize", () => {
  test("extension et taille", () => {
    expect(fileExtension("rapport.final.PDF")).toBe("pdf");
    expect(fileExtension("sans-extension")).toBe("");
    expect(humanSize(900)).toBe("900 o");
    expect(humanSize(2048)).toBe("2.0 Ko");
    expect(humanSize(3 * 1024 * 1024)).toBe("3.0 Mo");
    expect(humanSize("x")).toBe("");
  });
});
