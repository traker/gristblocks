/**
 * GristBlocks — P8 : exécuteur d'écriture.
 *
 * `prepareWrite` est PUR : tout est vérifié ici sans navigateur ni SDK.
 * `applyWrite` est le seul point d'I/O, testé avec un `docApi` simulé.
 */
import type { CompReadResult } from "./compRead";
import {
  applyWrite,
  applyWriteTransform,
  buildGristAction,
  classifyWriteError,
  coerceWriteValue,
  createWriteGate,
  createdRowId,
  describePrepareFailure,
  prepareWrite,
  writeKey,
  type ApplyResult,
  type PreparedWrite,
  type WriteDeps,
} from "./gristWrite";
import { parseGristWriteConfig, type GristWriteConfig } from "./gristWriteSchema";

// ---------------------------------------------------------------------------
// Fabriques
// ---------------------------------------------------------------------------

/** Lecture simulée : la table associe `composant` → valeur d'état. */
function deps(
  values: Record<string, unknown>,
  types?: Record<string, string>
): WriteDeps {
  return {
    readValue(component: string): CompReadResult {
      if (!Object.prototype.hasOwnProperty.call(values, component)) {
        return { ok: false, reason: "comp-not-found" };
      }
      return { ok: true, value: values[component] };
    },
    ...(types
      ? {
          columnType(_table: string, column: string): string | undefined {
            return Object.prototype.hasOwnProperty.call(types, column)
              ? types[column]
              : undefined;
          },
        }
      : {}),
  };
}

const CONFIG: GristWriteConfig = parseGristWriteConfig({
  events: {
    saveProject: {
      table: "Projects",
      operation: "update",
      record: { kind: "selectedRecord" },
      fields: {
        ndevis: { component: "requestOwner", property: "value" },
      },
    },
    newProject: {
      table: "Projects",
      operation: "create",
      fields: {
        ndevis: { component: "requestOwner", property: "value" },
      },
    },
    saveFlag: {
      table: "Projects",
      operation: "update",
      record: { kind: "selectedRecord" },
      fields: {
        actif: {
          component: "requestPriority",
          property: "value",
          transform: {
            type: "booleanFromLabels",
            trueLabel: "Actif",
            falseLabel: "Inactif",
          },
        },
      },
    },
  },
});

function expectPrepared(result: ReturnType<typeof prepareWrite>): PreparedWrite {
  expect(result.status).toBe("ok");
  return result as PreparedWrite;
}

// ---------------------------------------------------------------------------
// Transformation
// ---------------------------------------------------------------------------

describe("applyWriteTransform", () => {
  const transform = {
    type: "booleanFromLabels" as const,
    trueLabel: "Actif",
    falseLabel: "Inactif",
  };

  test("libellé vrai → true", () => {
    expect(applyWriteTransform("Actif", transform)).toEqual({ ok: true, value: true });
  });

  test("libellé faux → false", () => {
    expect(applyWriteTransform("Inactif", transform)).toEqual({ ok: true, value: false });
  });

  test("toute autre valeur est un refus explicite (aucun repli silencieux)", () => {
    const result = applyWriteTransform("Peut-être", transform);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.detail).toContain("ni « Actif » ni « Inactif »");
  });

  test("la comparaison est stricte (casse et espaces comptent)", () => {
    expect(applyWriteTransform("actif", transform).ok).toBe(false);
    expect(applyWriteTransform(" Actif", transform).ok).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Coercition
// ---------------------------------------------------------------------------

describe("coerceWriteValue — conventions générales", () => {
  test("undefined devient null (cellule vidée)", () => {
    expect(coerceWriteValue("Text", undefined)).toEqual({ ok: true, value: null });
    expect(coerceWriteValue(undefined, undefined)).toEqual({ ok: true, value: null });
  });

  test("null reste null", () => {
    expect(coerceWriteValue("Text", null)).toEqual({ ok: true, value: null });
  });

  test("type inconnu : la valeur scalaire passe TELLE QUELLE", () => {
    // Ne pas convertir 5 en "5" : on ignore le type, Grist tranche.
    expect(coerceWriteValue(undefined, 5)).toEqual({ ok: true, value: 5 });
    expect(coerceWriteValue(undefined, true)).toEqual({ ok: true, value: true });
  });

  test("type inconnu : une valeur complexe est refusée", () => {
    const result = coerceWriteValue(undefined, { id: 3 });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.detail).toContain("type de colonne inconnu");
  });
});

describe("coerceWriteValue — texte et choix", () => {
  test("Text convertit explicitement en chaîne", () => {
    expect(coerceWriteValue("Text", 5)).toEqual({ ok: true, value: "5" });
    expect(coerceWriteValue("Text", true)).toEqual({ ok: true, value: "true" });
  });

  test("Choice convertit explicitement en chaîne", () => {
    expect(coerceWriteValue("Choice", "Actif")).toEqual({ ok: true, value: "Actif" });
  });

  test("Text refuse une valeur complexe", () => {
    expect(coerceWriteValue("Text", ["a"]).ok).toBe(false);
  });
});

describe("coerceWriteValue — nombres", () => {
  test("Numeric accepte un nombre et une chaîne numérique", () => {
    expect(coerceWriteValue("Numeric", 12)).toEqual({ ok: true, value: 12 });
    expect(coerceWriteValue("Numeric", "12.5")).toEqual({ ok: true, value: 12.5 });
  });

  test("Numeric : chaîne vide → null", () => {
    expect(coerceWriteValue("Numeric", "  ")).toEqual({ ok: true, value: null });
  });

  test("Numeric refuse une chaîne non numérique", () => {
    const result = coerceWriteValue("Numeric", "douze");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.detail).toContain("n'est pas un nombre");
  });

  test("Numeric refuse NaN et Infinity", () => {
    expect(coerceWriteValue("Numeric", Number.NaN).ok).toBe(false);
    expect(coerceWriteValue("Numeric", Number.POSITIVE_INFINITY).ok).toBe(false);
  });

  test("Int refuse un décimal", () => {
    const result = coerceWriteValue("Int", "12.5");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.detail).toContain("n'est pas un entier");
  });

  test("Int accepte un entier", () => {
    expect(coerceWriteValue("Int", "12")).toEqual({ ok: true, value: 12 });
  });

  test("Numeric refuse un booléen", () => {
    expect(coerceWriteValue("Numeric", true).ok).toBe(false);
  });
});

describe("coerceWriteValue — booléens", () => {
  test("Bool accepte un booléen", () => {
    expect(coerceWriteValue("Bool", true)).toEqual({ ok: true, value: true });
  });

  test("Bool accepte les chaînes « true » / « false »", () => {
    expect(coerceWriteValue("Bool", "true")).toEqual({ ok: true, value: true });
    expect(coerceWriteValue("Bool", "false")).toEqual({ ok: true, value: false });
  });

  test("Bool refuse un libellé métier sans transformation, et le dit", () => {
    const result = coerceWriteValue("Bool", "Actif");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.detail).toContain("booleanFromLabels");
  });
});

describe("coerceWriteValue — références", () => {
  test("Ref accepte un entier positif", () => {
    expect(coerceWriteValue("Ref:Soudeurs", 12)).toEqual({ ok: true, value: 12 });
    expect(coerceWriteValue("Ref:Soudeurs", "12")).toEqual({ ok: true, value: 12 });
  });

  test("Ref refuse un libellé et l'explique (v1)", () => {
    const result = coerceWriteValue("Ref:Soudeurs", "Alice");
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.detail).toContain("rowId entier");
  });

  test("Ref refuse 0 et les négatifs", () => {
    expect(coerceWriteValue("Ref:Soudeurs", 0).ok).toBe(false);
    expect(coerceWriteValue("Ref:Soudeurs", -3).ok).toBe(false);
  });
});

describe("coerceWriteValue — dates", () => {
  test("Date accepte une chaîne ISO", () => {
    expect(coerceWriteValue("Date", "2026-12-13")).toEqual({
      ok: true,
      value: "2026-12-13",
    });
  });

  test("DateTime accepte un horodatage numérique", () => {
    expect(coerceWriteValue("DateTime", 1765600000)).toEqual({
      ok: true,
      value: 1765600000,
    });
  });

  test("Date : chaîne vide → null", () => {
    expect(coerceWriteValue("Date", "  ")).toEqual({ ok: true, value: null });
  });

  test("Date refuse un booléen", () => {
    expect(coerceWriteValue("Date", true).ok).toBe(false);
  });
});

describe("coerceWriteValue — types hors périmètre", () => {
  test("Attachments est refusé explicitement", () => {
    const result = coerceWriteValue("Attachments", ["L", 3]);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.detail).toContain("Attachments");
  });

  test("RefList est refusé explicitement", () => {
    expect(coerceWriteValue("RefList:Team", [1, 2]).ok).toBe(false);
  });

  test("ChoiceList est refusé explicitement", () => {
    expect(coerceWriteValue("ChoiceList", ["a"]).ok).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Préparation
// ---------------------------------------------------------------------------

describe("prepareWrite — cas nominaux", () => {
  test("mise à jour : action et champs", () => {
    const prepared = expectPrepared(
      prepareWrite(CONFIG, "saveProject", 12, deps({ requestOwner: "Maya" }))
    );
    expect(prepared.table).toBe("Projects");
    expect(prepared.operation).toBe("update");
    expect(prepared.recordId).toBe(12);
    expect(prepared.fields).toEqual({ ndevis: "Maya" });
    expect(Object.isFrozen(prepared.fields)).toBe(true);
  });

  test("création : recordId null et champs lus", () => {
    const prepared = expectPrepared(
      prepareWrite(CONFIG, "newProject", null, deps({ requestOwner: "Leon" }))
    );
    expect(prepared.operation).toBe("create");
    expect(prepared.recordId).toBeNull();
    expect(prepared.fields).toEqual({ ndevis: "Leon" });
  });

  test("le rowId est ignoré pour une création", () => {
    const prepared = expectPrepared(
      prepareWrite(CONFIG, "newProject", 99, deps({ requestOwner: "Sam" }))
    );
    expect(prepared.recordId).toBeNull();
  });

  test("transformation appliquée quand une colonne Bool est déclarée", () => {
    const prepared = expectPrepared(
      prepareWrite(CONFIG, "saveFlag", 4, deps({ requestPriority: "Inactif" }, { actif: "Bool" }))
    );
    expect(prepared.fields).toEqual({ actif: false });
  });

  test("sans métadonnée de type, la valeur passe telle quelle", () => {
    const prepared = expectPrepared(
      prepareWrite(CONFIG, "saveProject", 12, deps({ requestOwner: "Maya" }))
    );
    expect(prepared.fields.ndevis).toBe("Maya");
  });

  test("une chaîne vide est écrite telle quelle sur une colonne Text", () => {
    const prepared = expectPrepared(
      prepareWrite(CONFIG, "saveProject", 12, deps({ requestOwner: "" }, { ndevis: "Text" }))
    );
    expect(prepared.fields.ndevis).toBe("");
  });
});

describe("prepareWrite — refus", () => {
  test("événement inconnu", () => {
    const result = prepareWrite(CONFIG, "inconnu", 12, deps({}));
    expect(result.status).toBe("refused");
    if (result.status === "refused") {
      expect(result.reason).toBe("unknown-event");
      expect(result.detail).toContain("inconnu");
    }
  });

  test("ne lit pas une clé du prototype (« toString » n'est pas un événement)", () => {
    const result = prepareWrite(CONFIG, "toString", 12, deps({}));
    expect(result.status).toBe("refused");
    if (result.status === "refused") expect(result.reason).toBe("unknown-event");
  });

  test("nom de règle vide", () => {
    const result = prepareWrite(CONFIG, "", 12, deps({}));
    expect(result.status).toBe("refused");
    if (result.status === "refused") expect(result.reason).toBe("invalid-config");
  });

  test("mise à jour sans ligne sélectionnée", () => {
    for (const recordId of [null, 0, -1, 1.5]) {
      const result = prepareWrite(CONFIG, "saveProject", recordId, deps({ requestOwner: "Maya" }));
      expect(result.status).toBe("refused");
      if (result.status === "refused") expect(result.reason).toBe("invalid-record");
    }
  });

  test("composant introuvable → unresolved (jamais une valeur vide écrite)", () => {
    const result = prepareWrite(CONFIG, "saveProject", 12, deps({}));
    expect(result.status).toBe("unresolved");
    if (result.status === "unresolved") {
      expect(result.component).toBe("requestOwner");
      expect(result.detail).toBe("comp-not-found");
    }
  });

  test("transformation impossible → invalid-value sur la colonne", () => {
    const result = prepareWrite(CONFIG, "saveFlag", 4, deps({ requestPriority: "Peut-être" }));
    expect(result.status).toBe("invalid-value");
    if (result.status === "invalid-value") {
      expect(result.column).toBe("actif");
      expect(result.detail).toContain("ni « Actif »");
    }
  });

  test("coercition impossible → invalid-value sur la colonne", () => {
    const result = prepareWrite(
      CONFIG,
      "saveProject",
      12,
      deps({ requestOwner: "douze" }, { ndevis: "Numeric" })
    );
    expect(result.status).toBe("invalid-value");
    if (result.status === "invalid-value") expect(result.column).toBe("ndevis");
  });

  test("un champ refusé n'empêche pas d'identifier les autres erreurs", () => {
    // Config à deux colonnes : la seconde est refusée.
    const config = parseGristWriteConfig({
      events: {
        e: {
          table: "Projects",
          operation: "update",
          record: { kind: "selectedRecord" },
          fields: {
            bon: { component: "a", property: "value" },
            mauvais: { component: "b", property: "value" },
          },
        },
      },
    });
    const result = prepareWrite(
      config,
      "e",
      1,
      deps({ a: "ok", b: "pas-numerique" }, { bon: "Text", mauvais: "Numeric" })
    );
    expect(result.status).toBe("invalid-value");
    if (result.status === "invalid-value") expect(result.column).toBe("mauvais");
  });
});

// ---------------------------------------------------------------------------
// Action Grist
// ---------------------------------------------------------------------------

describe("buildGristAction", () => {
  test("mise à jour", () => {
    const prepared = expectPrepared(
      prepareWrite(CONFIG, "saveProject", 12, deps({ requestOwner: "Maya" }))
    );
    expect(buildGristAction(prepared)).toEqual([
      "UpdateRecord",
      "Projects",
      12,
      { ndevis: "Maya" },
    ]);
  });

  test("création", () => {
    const prepared = expectPrepared(
      prepareWrite(CONFIG, "newProject", null, deps({ requestOwner: "Leon" }))
    );
    expect(buildGristAction(prepared)).toEqual([
      "AddRecord",
      "Projects",
      null,
      { ndevis: "Leon" },
    ]);
  });
});

// ---------------------------------------------------------------------------
// Application
// ---------------------------------------------------------------------------

function preparedFixture(): PreparedWrite {
  return expectPrepared(
    prepareWrite(CONFIG, "saveProject", 12, deps({ requestOwner: "Maya" }))
  );
}

describe("applyWrite", () => {
  test("mise à jour : une seule action, recordId rendu", async () => {
    const calls: unknown[] = [];
    const docApi = {
      applyUserActions: async (actions: readonly unknown[]) => {
        calls.push(actions);
        return null;
      },
    };

    const result = await applyWrite(docApi, preparedFixture());
    expect(result.status).toBe("ok");
    if (result.status === "ok") expect(result.recordId).toBe(12);
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual([["UpdateRecord", "Projects", 12, { ndevis: "Maya" }]]);
  });

  test("création : rowId extrait de la réponse", async () => {
    const prepared = expectPrepared(
      prepareWrite(CONFIG, "newProject", null, deps({ requestOwner: "Leon" }))
    );
    const docApi = { applyUserActions: async () => [42] };

    const result = await applyWrite(docApi, prepared);
    expect(result.status).toBe("ok");
    if (result.status === "ok") expect(result.recordId).toBe(42);
  });

  test("refus de droits → no-access", async () => {
    const docApi = {
      applyUserActions: async () => {
        throw new Error("You do not have permission to modify this document");
      },
    };
    const result = await applyWrite(docApi, preparedFixture());
    expect(result.status).toBe("no-access");
  });

  test("colonne inconnue → invalid-column", async () => {
    const docApi = {
      applyUserActions: async () => {
        throw new Error("Invalid column: ndevis");
      },
    };
    expect((await applyWrite(docApi, preparedFixture())).status).toBe("invalid-column");
  });

  test("ligne disparue → record-missing", async () => {
    const docApi = {
      applyUserActions: async () => {
        throw new Error("Row not found");
      },
    };
    expect((await applyWrite(docApi, preparedFixture())).status).toBe("record-missing");
  });

  test("autre erreur → unexpected, message conservé et borné", async () => {
    const docApi = {
      applyUserActions: async () => {
        throw new Error("x".repeat(1000));
      },
    };
    const result = await applyWrite(docApi, preparedFixture());
    expect(result.status).toBe("unexpected");
    if (result.status !== "ok") expect(result.detail.length).toBeLessThanOrEqual(301);
  });

  test("API absente → unexpected, aucune exception", async () => {
    const result = await applyWrite(null, preparedFixture());
    expect(result.status).toBe("unexpected");
  });

  test("ne lève jamais, même si le SDK lève un non-Error", async () => {
    const docApi = {
      applyUserActions: async () => {
        throw "boom";
      },
    };
    const result: ApplyResult = await applyWrite(docApi, preparedFixture());
    expect(result.status).toBe("unexpected");
  });
});

describe("createdRowId", () => {
  test("prend le dernier entier positif", () => {
    expect(createdRowId([3, 42])).toBe(42);
  });

  test("ignore les valeurs non entières", () => {
    expect(createdRowId([null, "x", 7])).toBe(7);
    expect(createdRowId([])).toBeNull();
    expect(createdRowId(null)).toBeNull();
    expect(createdRowId([0, -2])).toBeNull();
  });
});

describe("classifyWriteError", () => {
  test("classe par famille", () => {
    expect(classifyWriteError(new Error("403 Forbidden"))).toBe("no-access");
    expect(classifyWriteError(new Error("invalid column"))).toBe("invalid-column");
    expect(classifyWriteError(new Error("record not found"))).toBe("record-missing");
    expect(classifyWriteError(new Error("boom"))).toBe("unexpected");
  });
});

// ---------------------------------------------------------------------------
// Anti-double-soumission
// ---------------------------------------------------------------------------

describe("createWriteGate", () => {
  test("refuse la seconde acquisition de la même clé", () => {
    const gate = createWriteGate();
    expect(gate.tryAcquire("k")).toBe(true);
    expect(gate.tryAcquire("k")).toBe(false);
    gate.release("k");
    expect(gate.tryAcquire("k")).toBe(true);
  });

  test("deux clés différentes ne se bloquent pas", () => {
    const gate = createWriteGate();
    expect(gate.tryAcquire("a")).toBe(true);
    expect(gate.tryAcquire("b")).toBe(true);
    expect(gate.size()).toBe(2);
  });
});

describe("writeKey", () => {
  test("stable et ordonnée par colonne", () => {
    const prepared = preparedFixture();
    expect(writeKey(prepared)).toBe(writeKey(prepared));
    expect(writeKey(prepared)).toContain("update|Projects|12|");
    expect(writeKey(prepared)).toContain("ndevis=");
  });

  test("change avec le contenu", () => {
    const a = preparedFixture();
    const b = expectPrepared(
      prepareWrite(CONFIG, "saveProject", 12, deps({ requestOwner: "Sam" }))
    );
    expect(writeKey(a)).not.toBe(writeKey(b));
  });
});

// ---------------------------------------------------------------------------
// Diagnostic
// ---------------------------------------------------------------------------

describe("describePrepareFailure", () => {
  test("les trois formes ont une phrase", () => {
    expect(
      describePrepareFailure({ status: "refused", reason: "unknown-event", detail: "aucune règle" })
    ).toBe("aucune règle");
    expect(
      describePrepareFailure({
        status: "unresolved",
        component: "requestOwner",
        property: "value",
        detail: "comp-not-found",
      })
    ).toContain("requestOwner");
    expect(
      describePrepareFailure({ status: "invalid-value", column: "actif", detail: "invalide" })
    ).toContain("actif");
  });
});
