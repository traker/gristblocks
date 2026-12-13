/**
 * GristBlocks Studio — P6.B : export / import d'une interface.
 *
 * ⚠️ L'import est un contenu NON FIABLE : ces tests vérifient surtout ce qui
 * est REFUSÉ (JSON invalide, version inconnue, DSL rejeté par la garde).
 */
import type { GristWriteConfig } from "./gristWriteSchema";
import {
  INTERFACE_EXPORT_VERSION,
  IMPORTED_NAME_FALLBACK,
  buildInterfaceExport,
  exportInterfaceJson,
  importNameFromFileName,
  interfaceFileName,
  parseInterfaceImport,
  uniqueInterfaceName,
} from "./interfaceTransfer";

const PLAIN_DSL = {
  ui: { layout: {}, items: {} },
  settings: { title: "Interface de test", themeId: "default-theme-id" },
} as const;

const EXPRESSION_DSL = {
  ui: {
    layout: { b: { i: "b", x: 0, y: 0, w: 4, h: 4 } },
    items: { b: { compType: "button", name: "b", comp: { text: "{{ 1 + 1 }}" } } },
  },
};

describe("export", () => {
  it("produit une enveloppe versionnée", () => {
    const envelope = buildInterfaceExport("Tableau", PLAIN_DSL);
    expect(envelope).toEqual({
      gristblocks: "interface",
      formatVersion: INTERFACE_EXPORT_VERSION,
      nom: "Tableau",
      dsl: PLAIN_DSL,
      // ⚠️ P8 — v2 déclare TOUJOURS les règles d'écriture, même vides : un
      // export dit explicitement « aucune règle », il ne l'omet pas.
      actions: { events: {} },
    });
  });

  it("sérialise en texte compact (rechargeable)", () => {
    const text = exportInterfaceJson("Tableau", PLAIN_DSL);
    expect(text).not.toContain("\n");
    expect(JSON.parse(text).dsl).toEqual(PLAIN_DSL);
  });
});

describe("parseInterfaceImport — enveloppe", () => {
  it("⭐ round-trip : exporté puis importé rend le MÊME DSL", () => {
    const text = exportInterfaceJson("Tableau", PLAIN_DSL);
    const result = parseInterfaceImport(text);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.nom).toBe("Tableau");
    expect(JSON.parse(result.dslJson)).toEqual(PLAIN_DSL);
  });

  it("accepte un DSL brut (objet portant `ui`)", () => {
    const result = parseInterfaceImport(JSON.stringify(PLAIN_DSL));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.nom).toBe("");
    expect(JSON.parse(result.dslJson)).toEqual(PLAIN_DSL);
  });

  it("⛔ version de fichier inconnue : refusée", () => {
    const text = JSON.stringify({ ...buildInterfaceExport("X", PLAIN_DSL), formatVersion: 99 });
    const result = parseInterfaceImport(text);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.message).toContain("version");
  });

  it("⛔ JSON invalide : refusé", () => {
    const result = parseInterfaceImport("{ pas du json");
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.message).toContain("JSON invalide");
  });

  it("⛔ contenu non reconnu : refusé", () => {
    const result = parseInterfaceImport(JSON.stringify({ foo: 1 }));
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.message).toContain("non reconnu");
  });

  it("⛔ enveloppe sans `dsl` : refusée", () => {
    const result = parseInterfaceImport(
      JSON.stringify({ gristblocks: "interface", formatVersion: 1, nom: "X" })
    );
    expect(result.ok).toBe(false);
  });
});

describe("parseInterfaceImport — la GARDE s'applique", () => {
  it("⛔ une expression est refusée à l'import en strict", () => {
    const text = exportInterfaceJson("Expr", EXPRESSION_DSL);
    const result = parseInterfaceImport(text);
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.message).toMatch(/garde|expression/i);
  });

  it("✅ la même interface passe en mode natif", () => {
    const text = exportInterfaceJson("Expr", EXPRESSION_DSL);
    const result = parseInterfaceImport(text, { allowExpressionsIn: true });
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(JSON.parse(result.dslJson)).toEqual(EXPRESSION_DSL);
  });
});

describe("noms", () => {
  it("uniqueInterfaceName : libre, pris, plusieurs, vide", () => {
    expect(uniqueInterfaceName("A", [])).toBe("A");
    expect(uniqueInterfaceName("A", ["A"])).toBe("A (2)");
    expect(uniqueInterfaceName("A", ["A", "A (2)"])).toBe("A (3)");
    expect(uniqueInterfaceName("  A  ", ["A"])).toBe("A (2)");
    expect(uniqueInterfaceName("", [])).toBe(IMPORTED_NAME_FALLBACK);
    expect(uniqueInterfaceName("", [IMPORTED_NAME_FALLBACK])).toBe(`${IMPORTED_NAME_FALLBACK} (2)`);
  });

  it("interfaceFileName : accents conservés, caractères interdits remplacés", () => {
    expect(interfaceFileName("Tableau de bord")).toBe("Tableau-de-bord.gristblocks.json");
    expect(interfaceFileName("Comptes à jour / 2026")).toBe("Comptes-à-jour-2026.gristblocks.json");
    expect(interfaceFileName("   ")).toBe("interface.gristblocks.json");
  });

  it("importNameFromFileName : retire l'extension", () => {
    expect(importNameFromFileName("Mon interface.gristblocks.json")).toBe("Mon interface");
    expect(importNameFromFileName("Mon interface.json")).toBe("Mon interface");
    expect(importNameFromFileName("sans-extension")).toBe("sans-extension");
  });
});

// ---------------------------------------------------------------------------
// P8 — règles d'écriture dans le fichier (v2, rétrocompatible v1)
// ---------------------------------------------------------------------------

const ACTIONS: GristWriteConfig = {
  events: {
    saveProject: {
      table: "Projects",
      operation: "update",
      record: { kind: "selectedRecord" },
      fields: { ndevis: { component: "requestOwner", property: "value" } },
      confirm: true,
    },
  },
};

describe("transfert — règles d'écriture (P8)", () => {
  it("l'export porte les règles fournies", () => {
    const text = exportInterfaceJson("Tableau", PLAIN_DSL, ACTIONS);
    const parsed = JSON.parse(text);
    expect(parsed.actions.events.saveProject.table).toBe("Projects");
    expect(parsed.formatVersion).toBe(2);
  });

  it("aller-retour : l'import rend des règles sérialisées exploitables", () => {
    const result = parseInterfaceImport(exportInterfaceJson("Tableau", PLAIN_DSL, ACTIONS));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.actionsJson).toBeDefined();
    expect(JSON.parse(result.actionsJson as string).events.saveProject.operation).toBe("update");
  });

  it("⭐ un fichier v1 SANS règles reste importable (rétrocompatibilité)", () => {
    const v1 = JSON.stringify({
      gristblocks: "interface",
      formatVersion: 1,
      nom: "Ancien",
      dsl: PLAIN_DSL,
    });
    const result = parseInterfaceImport(v1);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.nom).toBe("Ancien");
    // Aucune règle déclarée : la colonne ne sera pas écrite (conservation).
    expect(result.actionsJson).toBeUndefined();
  });

  it("un fichier d'une version inconnue est refusé", () => {
    const result = parseInterfaceImport(
      JSON.stringify({
        gristblocks: "interface",
        formatVersion: 99,
        nom: "X",
        dsl: PLAIN_DSL,
      })
    );
    expect(result.ok).toBe(false);
  });

  it("des règles invalides font refuser le fichier entier", () => {
    const result = parseInterfaceImport(
      JSON.stringify({
        gristblocks: "interface",
        formatVersion: 2,
        nom: "X",
        dsl: PLAIN_DSL,
        actions: {
          events: {
            e: {
              table: "Gristblocks_Interfaces",
              operation: "update",
              record: { kind: "selectedRecord" },
              fields: { a: { component: "c", property: "value" } },
            },
          },
        },
      })
    );
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.message).toContain("règles d'écriture");
  });

  it("un DSL brut ne porte pas de règles", () => {
    const result = parseInterfaceImport(JSON.stringify(PLAIN_DSL));
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.actionsJson).toBeUndefined();
  });
});
