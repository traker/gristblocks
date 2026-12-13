/**
 * GristBlocks — P8 / C2 : modèle d'édition des règles d'écriture.
 *
 * Le test qui compte : **l'aller-retour est stable**. Une configuration
 * enregistrée, rouverte dans le panneau puis réenregistrée sans modification
 * doit produire EXACTEMENT le même JSON — sinon chaque ouverture dégraderait
 * la configuration.
 */
import { parseGristWriteConfig, type GristWriteConfig } from "./gristWriteSchema";
import {
  EMPTY_WRITE_DRAFT,
  configToDraft,
  draftToConfig,
  draftWarning,
  emptyEventDraft,
  emptyFieldDraft,
  type EventDraft,
  type WriteDraft,
} from "./writeDraft";

// ---------------------------------------------------------------------------
// Fabriques
// ---------------------------------------------------------------------------

const CONFIG: GristWriteConfig = parseGristWriteConfig({
  events: {
    saveProject: {
      table: "Projects",
      operation: "update",
      record: { kind: "selectedRecord" },
      fields: {
        ndevis: { component: "requestOwner", property: "value" },
        actif: {
          component: "requestPriority",
          property: "value",
          transform: { type: "booleanFromLabels", trueLabel: "Actif", falseLabel: "Inactif" },
        },
      },
    },
    createProject: {
      table: "Projects",
      operation: "create",
      fields: { ndevis: { component: "requestOwner", property: "value" } },
    },
  },
});

function draftEvent(overrides: Partial<EventDraft> = {}): EventDraft {
  return {
    ...emptyEventDraft("saveProject"),
    table: "Projects",
    fields: [{ ...emptyFieldDraft(), column: "ndevis", component: "requestOwner" }],
    ...overrides,
  };
}

function expectOk(result: ReturnType<typeof draftToConfig>) {
  expect(result.ok).toBe(true);
  return result as Extract<ReturnType<typeof draftToConfig>, { ok: true }>;
}

function expectRefused(result: ReturnType<typeof draftToConfig>) {
  expect(result.ok).toBe(false);
  return result as Extract<ReturnType<typeof draftToConfig>, { ok: false }>;
}

// ---------------------------------------------------------------------------
// Configuration → brouillon
// ---------------------------------------------------------------------------

describe("configToDraft", () => {
  test("configuration vide → brouillon vide", () => {
    const draft = configToDraft(EMPTY_WRITE_DRAFT.events.length === 0
      ? parseGristWriteConfig({})
      : CONFIG);
    expect(draft.events).toEqual([]);
  });

  test("un événement, deux colonnes, dans l'ordre déclaré", () => {
    const draft = configToDraft(CONFIG);
    expect(draft.events.map((e) => e.name)).toEqual(["saveProject", "createProject"]);
    expect(draft.events[0].fields.map((f) => f.column)).toEqual(["ndevis", "actif"]);
  });

  test("une transformation devient un choix + deux libellés", () => {
    const draft = configToDraft(CONFIG);
    const actif = draft.events[0].fields[1];
    expect(actif.transform).toBe("booleanFromLabels");
    expect(actif.trueLabel).toBe("Actif");
    expect(actif.falseLabel).toBe("Inactif");
  });

  test("une colonne sans transformation garde des libellés de repli", () => {
    const draft = configToDraft(CONFIG);
    const ndevis = draft.events[0].fields[0];
    expect(ndevis.transform).toBe("none");
    // Les libellés existent quand même : basculer la case ne doit pas vider les champs.
    expect(ndevis.trueLabel.length).toBeGreaterThan(0);
  });

  test("une création n'a pas de source de ligne", () => {
    const draft = configToDraft(CONFIG);
    const creation = draft.events.find((e) => e.name === "createProject");
    expect(creation?.operation).toBe("create");
  });

  test("une source `row` est conservée (pour édition), pas perdue", () => {
    const config = parseGristWriteConfig({
      events: {
        bulk: {
          table: "Projects",
          operation: "update",
          record: { kind: "row", query: "q1" },
          fields: { a: { component: "c1", property: "value" } },
        },
      },
    });
    const draft = configToDraft(config);
    expect(draft.events[0].recordKind).toBe("row");
    expect(draft.events[0].query).toBe("q1");
  });
});

// ---------------------------------------------------------------------------
// Brouillon → configuration
// ---------------------------------------------------------------------------

describe("draftToConfig", () => {
  test("⭐ aller-retour STABLE : la configuration ne se dégrade pas", () => {
    const draft = configToDraft(CONFIG);
    const config = expectOk(draftToConfig(draft)).config;
    expect(JSON.stringify(config)).toBe(JSON.stringify(CONFIG));
  });

  test("un brouillon vide donne une configuration vide", () => {
    const config = expectOk(draftToConfig(EMPTY_WRITE_DRAFT)).config;
    expect(config.events).toEqual({});
  });

  test("un événement minimal valide", () => {
    const result = expectOk(draftToConfig({ events: [draftEvent()] }));
    const event = result.config.events.saveProject;
    expect(event.table).toBe("Projects");
    expect(event.operation).toBe("update");
    expect(event.confirm).toBe(true);
    expect(event.fields.ndevis).toEqual({ component: "requestOwner", property: "value" });
  });

  test("le JSON produit est celui qui sera stocké", () => {
    const result = expectOk(draftToConfig({ events: [draftEvent()] }));
    expect(JSON.parse(result.json).events.saveProject.table).toBe("Projects");
  });

  test("les espaces autour des noms sont retirés", () => {
    const draft: WriteDraft = {
      events: [
        draftEvent({
          name: "  saveProject  ",
          table: "  Projects  ",
          fields: [{ ...emptyFieldDraft(), column: "  ndevis  ", component: "  requestOwner  " }],
        }),
      ],
    };
    const event = expectOk(draftToConfig(draft)).config.events.saveProject;
    expect(event.table).toBe("Projects");
    expect(event.fields.ndevis.component).toBe("requestOwner");
  });

  test("une source `row` est reconstruite avec sa Query", () => {
    const draft: WriteDraft = {
      events: [draftEvent({ recordKind: "row", query: "q1" })],
    };
    expect(expectOk(draftToConfig(draft)).config.events.saveProject.record).toEqual({
      kind: "row",
      query: "q1",
    });
  });

  test("une création ignore la source de ligne", () => {
    const draft: WriteDraft = { events: [draftEvent({ operation: "create" })] };
    expect(expectOk(draftToConfig(draft)).config.events.saveProject.record).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
// Refus du brouillon
// ---------------------------------------------------------------------------

describe("draftToConfig — refus", () => {
  test("nom vide", () => {
    const refused = expectRefused(draftToConfig({ events: [draftEvent({ name: "   " })] }));
    expect(refused.message).toContain("nom de règle vide");
  });

  test("nom en double (écrasement silencieux interdit)", () => {
    const refused = expectRefused(
      draftToConfig({ events: [draftEvent(), draftEvent()] })
    );
    expect(refused.message).toContain("en double");
  });

  test("colonne vide", () => {
    const refused = expectRefused(
      draftToConfig({
        events: [draftEvent({ fields: [{ ...emptyFieldDraft(), component: "requestOwner" }] })],
      })
    );
    expect(refused.message).toContain("colonne vide");
  });

  test("nom de table vide : refus du SCHÉMA, pas un message parallèle", () => {
    const refused = expectRefused(
      draftToConfig({ events: [draftEvent({ table: "" })] })
    );
    expect(refused.message).toContain("nom de table invalide");
  });

  test("table interne refusée", () => {
    const refused = expectRefused(
      draftToConfig({ events: [draftEvent({ table: "Gristblocks_Interfaces" })] })
    );
    expect(refused.message).toContain("table interne");
  });

  test("composant manquant refusé", () => {
    const refused = expectRefused(
      draftToConfig({
        events: [
          draftEvent({ fields: [{ ...emptyFieldDraft(), column: "ndevis", component: "" }] }),
        ],
      })
    );
    expect(refused.message).toContain("composant");
  });

  test("libellés identiques refusés", () => {
    const refused = expectRefused(
      draftToConfig({
        events: [
          draftEvent({
            fields: [
              {
                ...emptyFieldDraft(),
                column: "actif",
                component: "requestPriority",
                transform: "booleanFromLabels",
                trueLabel: "Oui",
                falseLabel: "Oui",
              },
            ],
          }),
        ],
      })
    );
    expect(refused.message).toContain("identiques");
  });
});

// ---------------------------------------------------------------------------
// Avertissements et valeurs par défaut
// ---------------------------------------------------------------------------

describe("draftWarning", () => {
  test("signale une source `row` non supportée à l'exécution", () => {
    expect(draftWarning(draftEvent({ recordKind: "row" }))).toContain("row");
  });

  test("ne signale rien pour une source supportée", () => {
    expect(draftWarning(draftEvent())).toBeNull();
  });

  test("ne signale rien pour une création", () => {
    expect(draftWarning(draftEvent({ operation: "create", recordKind: "row" }))).toBeNull();
  });
});

describe("valeurs par défaut du brouillon", () => {
  test("un événement neuf demande CONFIRMATION", () => {
    expect(emptyEventDraft().confirm).toBe(true);
  });

  test("un événement neuf propose une colonne et une source sélectionnée", () => {
    const event = emptyEventDraft();
    expect(event.fields).toHaveLength(1);
    expect(event.recordKind).toBe("selectedRecord");
    expect(event.operation).toBe("update");
  });

  test("une colonne neuve propose les libellés booléens usuels", () => {
    const field = emptyFieldDraft();
    expect(field.transform).toBe("none");
    expect(field.trueLabel).toBe("Actif");
    expect(field.falseLabel).toBe("Inactif");
  });
});
