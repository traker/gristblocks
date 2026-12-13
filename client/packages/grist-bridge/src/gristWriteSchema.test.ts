/**
 * GristBlocks — P8 : schéma de la configuration d'écriture.
 *
 * Chaque règle de refus est vérifiée par UN test nommé : un `GristWriteError`
 * doit être localisable (`path`) et explicite.
 */
import {
  EMPTY_WRITE_CONFIG,
  GristWriteError,
  WRITE_ERROR_PREFIX,
  MAX_WRITE_EVENTS,
  MAX_WRITE_FIELDS,
  assertGristWritesAllowed,
  hasWriteEvents,
  isPlausibleQueryName,
  isPlausibleWriteName,
  parseGristWriteConfig,
  writeEventNames,
  type GristWriteConfig,
} from "./gristWriteSchema";

// ---------------------------------------------------------------------------
// Fabriques
// ---------------------------------------------------------------------------

function updateEvent(overrides: Record<string, unknown> = {}) {
  return {
    table: "Projects",
    operation: "update",
    record: { kind: "selectedRecord" },
    fields: {
      ndevis: { component: "requestOwner", property: "value" },
    },
    ...overrides,
  };
}

function createEvent(overrides: Record<string, unknown> = {}) {
  return {
    table: "Projects",
    operation: "create",
    fields: {
      ndevis: { component: "requestOwner", property: "value" },
    },
    ...overrides,
  };
}

function config(events: Record<string, unknown>): unknown {
  return { events };
}

/** Rend le message du refus, en vérifiant que c'est bien un `GristWriteError`. */
function refusal(value: unknown): string {
  try {
    parseGristWriteConfig(value);
  } catch (error) {
    expect(error).toBeInstanceOf(GristWriteError);
    return (error as GristWriteError).message;
  }
  throw new Error("le schéma aurait dû refuser cette configuration");
}

// ---------------------------------------------------------------------------
// Configurations vides et nominales
// ---------------------------------------------------------------------------

describe("parseGristWriteConfig — absence d'écriture", () => {
  test("null, undefined et objet vide donnent une configuration vide", () => {
    for (const value of [null, undefined, {}]) {
      const parsed = parseGristWriteConfig(value);
      expect(parsed.events).toEqual({});
      expect(hasWriteEvents(parsed)).toBe(false);
    }
  });

  test("« events » vide est accepté et donne une configuration vide", () => {
    const parsed = parseGristWriteConfig({ events: {} });
    expect(parsed.events).toEqual({});
  });

  test("la configuration vide est partagée et figée", () => {
    expect(EMPTY_WRITE_CONFIG.events).toEqual({});
    expect(Object.isFrozen(EMPTY_WRITE_CONFIG)).toBe(true);
  });
});

describe("parseGristWriteConfig — formes acceptées", () => {
  test("mise à jour sur la ligne sélectionnée", () => {
    const parsed = parseGristWriteConfig(config({ saveProject: updateEvent() }));
    const event = parsed.events.saveProject;
    expect(event.table).toBe("Projects");
    expect(event.operation).toBe("update");
    expect(event.record).toEqual({ kind: "selectedRecord" });
    expect(event.fields.ndevis).toEqual({
      component: "requestOwner",
      property: "value",
    });
  });

  test("création : pas de « record »", () => {
    const parsed = parseGristWriteConfig(config({ newProject: createEvent() }));
    expect(parsed.events.newProject.record).toBeUndefined();
  });

  test("source « row » adossée à une Query", () => {
    const parsed = parseGristWriteConfig(
      config({
        saveProject: updateEvent({ record: { kind: "row", query: "q1" } }),
      })
    );
    expect(parsed.events.saveProject.record).toEqual({ kind: "row", query: "q1" });
  });

  test("« confirm » vaut true par défaut et peut être désactivé", () => {
    const parDefaut = parseGristWriteConfig(config({ e: updateEvent() }));
    expect(parDefaut.events.e.confirm).toBe(true);

    const sansConfirmation = parseGristWriteConfig(
      config({ e: updateEvent({ confirm: false }) })
    );
    expect(sansConfirmation.events.e.confirm).toBe(false);
  });

  test("transformation booléenne complète", () => {
    const parsed = parseGristWriteConfig(
      config({
        saveProject: updateEvent({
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
        }),
      })
    );
    expect(parsed.events.saveProject.fields.actif.transform).toEqual({
      type: "booleanFromLabels",
      trueLabel: "Actif",
      falseLabel: "Inactif",
    });
  });

  test("plusieurs événements et plusieurs colonnes", () => {
    const parsed = parseGristWriteConfig(
      config({
        save: updateEvent({
          fields: {
            a: { component: "c1", property: "value" },
            b: { component: "c2", property: "value" },
          },
        }),
        create: createEvent(),
      })
    );
    expect(writeEventNames(parsed).sort()).toEqual(["create", "save"]);
    expect(Object.keys(parsed.events.save.fields).sort()).toEqual(["a", "b"]);
  });

  test("les objets rendus sont figés (pas de mutation accidentelle)", () => {
    const parsed = parseGristWriteConfig(config({ save: updateEvent() }));
    expect(Object.isFrozen(parsed)).toBe(true);
    expect(Object.isFrozen(parsed.events)).toBe(true);
    expect(Object.isFrozen(parsed.events.save.fields)).toBe(true);
  });

  test("un nom de table avec espaces et accents est accepté", () => {
    const parsed = parseGristWriteConfig(
      config({ save: updateEvent({ table: "Suivi des Interventions" }) })
    );
    expect(parsed.events.save.table).toBe("Suivi des Interventions");
  });
});

// ---------------------------------------------------------------------------
// Refus — forme générale
// ---------------------------------------------------------------------------

describe("parseGristWriteConfig — forme", () => {
  test("un tableau n'est pas une configuration", () => {
    expect(refusal([])).toContain("objet attendu");
  });

  test("une chaîne n'est pas une configuration", () => {
    expect(refusal("{}")).toContain("objet attendu");
  });

  test("une clé racine inconnue est refusée", () => {
    const message = refusal({ events: {}, extra: true });
    expect(message).toContain("clé racine inconnue");
  });

  test("« events » non objet est refusé", () => {
    expect(refusal({ events: [] })).toContain("doit être un objet");
  });

  test(`plus de ${MAX_WRITE_EVENTS} événements est refusé`, () => {
    const events: Record<string, unknown> = {};
    for (let index = 0; index <= MAX_WRITE_EVENTS; index += 1) {
      events[`e${index}`] = updateEvent();
    }
    expect(refusal(config(events))).toContain("trop de règles");
  });

  test("un nom de règle avec espace est refusé", () => {
    expect(refusal(config({ "save project": updateEvent() }))).toContain(
      "nom de règle invalide"
    );
  });

  test("un nom de règle commençant par un chiffre est refusé", () => {
    expect(refusal(config({ "1save": updateEvent() }))).toContain("nom de règle invalide");
  });

  test("un nom de règle de plus de 64 caractères est refusé", () => {
    expect(refusal(config({ ["a".repeat(65)]: updateEvent() }))).toContain(
      "nom de règle invalide"
    );
  });

  test("le chemin du refus est inclus dans le message", () => {
    expect(refusal(config({ save: updateEvent({ table: "" }) }))).toContain(
      "config.events.save"
    );
  });

  test("le préfixe est reconnaissable", () => {
    expect(refusal(config({ save: updateEvent({ table: "" }) }))).toContain(
      WRITE_ERROR_PREFIX
    );
  });
});

// ---------------------------------------------------------------------------
// Refus — cible
// ---------------------------------------------------------------------------

describe("parseGristWriteConfig — table", () => {
  test("une table vide est refusée", () => {
    expect(refusal(config({ save: updateEvent({ table: "   " }) }))).toContain(
      "nom de table invalide"
    );
  });

  test("une table porteuse d'une expression est refusée", () => {
    expect(refusal(config({ save: updateEvent({ table: "{{q1}}" }) }))).toContain(
      "nom de table invalide"
    );
  });

  test("la table INTERNE du widget est refusée", () => {
    // Elle porte le DSL de toutes les interfaces : ce serait une auto-réécriture.
    const message = refusal(
      config({ save: updateEvent({ table: "Gristblocks_Interfaces" }) })
    );
    expect(message).toContain("table interne");
  });
});

// ---------------------------------------------------------------------------
// Refus — opération
// ---------------------------------------------------------------------------

describe("parseGristWriteConfig — opération", () => {
  test("la suppression est refusée avec un motif dédié (v1)", () => {
    const message = refusal(
      config({
        suppr: {
          table: "Projects",
          operation: "delete",
          record: { kind: "selectedRecord" },
          fields: { a: { component: "c1", property: "value" } },
        },
      })
    );
    expect(message).toContain("suppression n'est pas supportée");
  });

  test("une opération inconnue est refusée", () => {
    expect(refusal(config({ save: updateEvent({ operation: "upsert" }) }))).toContain(
      "opération inconnue"
    );
  });

  test("une mise à jour sans « record » est refusée", () => {
    expect(refusal(config({ save: updateEvent({ record: undefined }) }))).toContain(
      "obligatoire pour une mise à jour"
    );
  });

  test("une création AVEC « record » est refusée", () => {
    expect(
      refusal(config({ newP: createEvent({ record: { kind: "selectedRecord" } }) }))
    ).toContain("n'a pas de sens pour une création");
  });
});

// ---------------------------------------------------------------------------
// Refus — source d'enregistrement
// ---------------------------------------------------------------------------

describe("parseGristWriteConfig — source de ligne", () => {
  test("une source de type inconnu est refusée", () => {
    expect(refusal(config({ save: updateEvent({ record: { kind: "firstRow" } }) }))).toContain(
      "source d'enregistrement inconnue"
    );
  });

  test("une source non objet est refusée", () => {
    expect(refusal(config({ save: updateEvent({ record: "selectedRecord" }) }))).toContain(
      "source d'enregistrement invalide"
    );
  });

  test("« query » est refusé sur selectedRecord", () => {
    expect(
      refusal(config({ save: updateEvent({ record: { kind: "selectedRecord", query: "q1" } }) }))
    ).toContain("n'a pas de sens pour selectedRecord");
  });

  test("un nom de Query invalide est refusé", () => {
    expect(
      refusal(config({ save: updateEvent({ record: { kind: "row", query: "q 1" } }) }))
    ).toContain("nom de Query invalide");
  });

  test("une clé inconnue dans la source est refusée", () => {
    expect(
      refusal(config({ save: updateEvent({ record: { kind: "row", query: "q1", id: 3 } }) }))
    ).toContain("clé de source inconnue");
  });
});

// ---------------------------------------------------------------------------
// Refus — champs
// ---------------------------------------------------------------------------

describe("parseGristWriteConfig — champs", () => {
  test("aucune colonne est refusé", () => {
    expect(refusal(config({ save: updateEvent({ fields: {} }) }))).toContain(
      "aucune colonne à écrire"
    );
  });

  test(`plus de ${MAX_WRITE_FIELDS} colonnes est refusé`, () => {
    const fields: Record<string, unknown> = {};
    for (let index = 0; index <= MAX_WRITE_FIELDS; index += 1) {
      fields[`c${index}`] = { component: "requestOwner", property: "value" };
    }
    expect(refusal(config({ save: updateEvent({ fields }) }))).toContain("trop de colonnes");
  });

  test("une colonne porteuse d'une expression est refusée", () => {
    expect(
      refusal(
        config({
          save: updateEvent({ fields: { "{{x}}": { component: "c", property: "value" } } }),
        })
      )
    ).toContain("nom de colonne invalide");
  });

  test("un composant vide est refusé", () => {
    expect(
      refusal(
        config({ save: updateEvent({ fields: { a: { component: "", property: "value" } } }) })
      )
    ).toContain("nom de composant invalide");
  });

  test("un composant porteur d'une expression est refusé", () => {
    expect(
      refusal(
        config({
          save: updateEvent({ fields: { a: { component: "{{x}}", property: "value" } } }),
        })
      )
    ).toContain("nom de composant invalide");
  });

  test("une propriété autre que « value » est refusée", () => {
    const message = refusal(
      config({
        save: updateEvent({ fields: { a: { component: "c1", property: "selectedRow" } } }),
      })
    );
    expect(message).toContain("propriété non supportée");
  });

  test("une clé inconnue dans une liaison est refusée", () => {
    expect(
      refusal(
        config({
          save: updateEvent({
            fields: { a: { component: "c1", property: "value", fallback: "" } },
          }),
        })
      )
    ).toContain("clé de liaison inconnue");
  });

  test("« fields » non objet est refusé", () => {
    expect(refusal(config({ save: updateEvent({ fields: "ndevis" }) }))).toContain(
      "doit être un objet"
    );
  });
});

// ---------------------------------------------------------------------------
// Refus — transformations
// ---------------------------------------------------------------------------

describe("parseGristWriteConfig — transformations", () => {
  function withTransform(transform: unknown): unknown {
    return config({
      save: updateEvent({
        fields: { actif: { component: "c1", property: "value", transform } },
      }),
    });
  }

  test("une transformation inconnue est refusée", () => {
    expect(refusal(withTransform({ type: "uppercase" }))).toContain("transformation inconnue");
  });

  test("un libellé « vrai » vide est refusé", () => {
    expect(
      refusal(
        withTransform({ type: "booleanFromLabels", trueLabel: " ", falseLabel: "Inactif" })
      )
    ).toContain("libellé « vrai » manquant");
  });

  test("un libellé « faux » absent est refusé", () => {
    expect(
      refusal(withTransform({ type: "booleanFromLabels", trueLabel: "Actif" }))
    ).toContain("libellé « faux » manquant");
  });

  test("des libellés identiques sont refusés", () => {
    expect(
      refusal(
        withTransform({ type: "booleanFromLabels", trueLabel: "Oui", falseLabel: "Oui" })
      )
    ).toContain("libellés sont identiques");
  });

  test("une clé inconnue dans la transformation est refusée", () => {
    expect(
      refusal(
        withTransform({
          type: "booleanFromLabels",
          trueLabel: "Actif",
          falseLabel: "Inactif",
          strict: true,
        })
      )
    ).toContain("clé de transformation inconnue");
  });
});

// ---------------------------------------------------------------------------
// Refus — clés inconnues dans un événement
// ---------------------------------------------------------------------------

describe("parseGristWriteConfig — schéma fermé", () => {
  test("une clé inconnue dans un événement est refusée", () => {
    expect(refusal(config({ save: updateEvent({ silent: true }) }))).toContain(
      "clé de règle inconnue"
    );
  });

  test("« confirm » non booléen est refusé", () => {
    expect(refusal(config({ save: updateEvent({ confirm: "oui" }) }))).toContain(
      "doit être un booléen"
    );
  });
});

// ---------------------------------------------------------------------------
// Garde et utilitaires
// ---------------------------------------------------------------------------

describe("assertGristWritesAllowed", () => {
  test("ne rend rien pour une configuration valide", () => {
    expect(assertGristWritesAllowed(config({ save: updateEvent() }))).toBeUndefined();
  });

  test("lève pour une configuration invalide", () => {
    expect(() => assertGristWritesAllowed(config({ save: updateEvent({ table: "" }) }))).toThrow(
      GristWriteError
    );
  });
});

describe("prédicats publics", () => {
  test("isPlausibleWriteName", () => {
    expect(isPlausibleWriteName("ndevis")).toBe(true);
    expect(isPlausibleWriteName("Date d'échéance")).toBe(true);
    expect(isPlausibleWriteName("")).toBe(false);
    expect(isPlausibleWriteName("   ")).toBe(false);
    expect(isPlausibleWriteName("{{x}}")).toBe(false);
    expect(isPlausibleWriteName("a".repeat(201))).toBe(false);
    expect(isPlausibleWriteName(42)).toBe(false);
  });

  test("isPlausibleQueryName", () => {
    expect(isPlausibleQueryName("q1")).toBe(true);
    expect(isPlausibleQueryName("_q")).toBe(true);
    expect(isPlausibleQueryName("q 1")).toBe(false);
    expect(isPlausibleQueryName("1q")).toBe(false);
    expect(isPlausibleQueryName(undefined)).toBe(false);
  });

  test("hasWriteEvents distingue vide et non vide", () => {
    const vide: GristWriteConfig = { events: {} };
    expect(hasWriteEvents(vide)).toBe(false);
    expect(hasWriteEvents(parseGristWriteConfig(config({ save: updateEvent() })))).toBe(true);
  });
});
