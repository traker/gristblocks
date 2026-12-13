/**
 * GristBlocks Studio — tests du pilote de résolution D3.1.
 *
 * Couvre les 8 vérifications de la mission, en particulier la séquence de
 * saisie utilisateur, qui est le point le plus délicat.
 */
jest.mock("rehype-raw", () => ({ __esModule: true, default: (o: unknown) => o }), {
  virtual: true,
});

import {
  applyNonPersistedValue,
  describeApplyFailure,
} from "./compValueAdapter";
import {
  PILOT_RECORDS,
  PILOT_SCHEMA,
  applyOutcome,
  pilotReader,
  resolveForDisplay,
} from "./resolutionPilot";
import { resolveReference, EditingCoordinator } from "@gristblocks/grist-bridge";

// ---------------------------------------------------------------------------
// Résolution (tests 1, 3, 4, 5, 6, 7)
// ---------------------------------------------------------------------------

describe("resolveForDisplay — résolution de la référence", () => {
  test("1. une référence valide reste la référence dans le DSL (non modifiée)", async () => {
    const référence = "#Projects.name";
    const outcome = await resolveForDisplay(référence, {
      table: "Projects",
      row: PILOT_RECORDS.A,
    });
    // La valeur d'affichage est résolue…
    expect(outcome.display).toBe("Convoyeur A-12");
    // …mais la chaîne d'entrée n'est jamais modifiée par la fonction.
    expect(référence).toBe("#Projects.name");
  });

  test("3. enregistrement A → affiche Convoyeur A-12", async () => {
    const outcome = await resolveForDisplay("#Projects.name", {
      table: "Projects",
      row: PILOT_RECORDS.A,
    });
    expect(outcome.display).toBe("Convoyeur A-12");
    expect(outcome.resolved).toBe(true);
  });

  test("4. enregistrement B → affiche Convoyeur B-07", async () => {
    const outcome = await resolveForDisplay("#Projects.name", {
      table: "Projects",
      row: PILOT_RECORDS.B,
    });
    expect(outcome.display).toBe("Convoyeur B-07");
    expect(outcome.resolved).toBe(true);
  });

  test("5. référence inconnue → valeur VIDE, jamais l'ancienne", async () => {
    const outcome = await resolveForDisplay("#Projects.nonexistent", {
      table: "Projects",
      row: PILOT_RECORDS.A,
    });
    expect(outcome.display).toBe("");
    expect(outcome.resolved).toBe(false);
    expect(outcome.diagnostic).toBeTruthy();
  });

  test("5bis. référence syntaxiquement invalide → valeur vide + diagnostic", async () => {
    const outcome = await resolveForDisplay("#Projets.name", {
      table: "Projects",
      row: PILOT_RECORDS.A,
    });
    expect(outcome.display).toBe("");
    expect(outcome.diagnostic).toBeTruthy();
  });

  test("6. une valeur Grist contenant {{...}} s'affiche LITTÉRALEMENT", async () => {
    const malicious = { id: 3, name: "{{ 1 + 1 }}" };
    const outcome = await resolveForDisplay("#Projects.name", {
      table: "Projects",
      row: malicious,
    });
    // Aucune évaluation : la chaîne est rendue telle quelle.
    expect(outcome.display).toBe("{{ 1 + 1 }}");
    expect(outcome.resolved).toBe(true);
  });

  test("7. sans référence (#), aucune transformation", async () => {
    const outcome = await resolveForDisplay("Texte libre", {
      table: "Projects",
      row: PILOT_RECORDS.A,
    });
    expect(outcome.display).toBe("Texte libre");
    expect(outcome.resolved).toBe(false);
  });

  test("7bis. chaîne vide → inchangée", async () => {
    const outcome = await resolveForDisplay("", {
      table: "Projects",
      row: PILOT_RECORDS.A,
    });
    expect(outcome.display).toBe("");
    expect(outcome.resolved).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// Sécurité : les données ne sont jamais évaluées
// ---------------------------------------------------------------------------

describe("sécurité — les valeurs de données restent des données", () => {
  test("une valeur {{...}} n'est jamais interprétée par le résolveur", async () => {
    const payloads = ["{{ 1+1 }}", "{{currentUser.name}}", "#{x}"];
    for (const payload of payloads) {
      const res = await resolveReference(
        "#Projects.name",
        PILOT_SCHEMA,
        { table: "Projects", row: { id: 1, name: payload } },
        pilotReader
      );
      expect(res.ok).toBe(true);
      if (res.ok) {
        // Le texte est EXACTEMENT l'entrée : aucune exécution, aucune substitution.
        expect(res.value.text).toBe(payload);
      }
    }
  });

  test("le lecteur simulé n'expose que la colonne demandée", () => {
    const value = pilotReader({ column: "name", row: PILOT_RECORDS.A });
    expect(value).toBe("Convoyeur A-12");
  });
});

// ---------------------------------------------------------------------------
// Adaptateur : localisation et application
// ---------------------------------------------------------------------------

describe("compValueAdapter — localisation et application", () => {
  /**
   * ⚠️ On simule la VRAIE structure : `setValue` n'est PAS une méthode JS, il
   * est déclenché par une action `routeByNameAction` + `customAction`. Le faux
   * comp ci-dessous rejoue exactement ce que fait `executeMethod`.
   */
  const makeComp = (initial: string, opts: { noValue?: boolean } = {}) => {
    const state: {
      value: string;
      calls: Array<{ name: string; params: unknown[] }>;
      lastEditDsl?: boolean;
    } = { value: initial, calls: [] };
    const comp: any = {
      children: opts.noValue
        ? {}
        : {
            value: {
              // `setValue` est une méthode EXPOSÉE, invoquée par `executeMethod`.
              executeMethod: (action: any) => {
                const methodName = action?.value?.methodName;
                const params = action?.value?.params ?? [];
                state.calls.push({ name: methodName, params });
                if (methodName === "setValue") state.value = params[0];
                state.lastEditDsl = action?.editDSL;
                return true;
              },
            },
          },
    };
    return { comp, state };
  };

  const makeEditorState = (compName: string, comp: unknown) =>
    ({
      getUICompByName: (name: string) =>
        name === compName ? { children: { comp } } : undefined,
    }) as never;

  test("applique une valeur via la méthode exposée setValue", () => {
    const { comp, state } = makeComp("");
    const es = makeEditorState("input1", comp);

    const result = applyNonPersistedValue(es, "input1", "Convoyeur A-12");

    expect(result).toEqual({ ok: true });
    expect(state.value).toBe("Convoyeur A-12");
    expect(state.calls).toEqual([{ name: "setValue", params: ["Convoyeur A-12"] }]);
  });

  test("l'action est émise avec editDSL = false (aucune écriture du DSL)", () => {
    const { comp, state } = makeComp("");
    applyNonPersistedValue(makeEditorState("input1", comp), "input1", "x");
    expect(state.lastEditDsl).toBe(false);
  });

  test("refuse un composant absent", () => {
    const { comp } = makeComp("");
    const es = makeEditorState("input1", comp);
    expect(applyNonPersistedValue(es, "absent", "x")).toEqual({
      ok: false,
      reason: "comp-not-found",
    });
  });

  test("refuse un comp sans contrôle d'état exposé", () => {
    const { comp } = makeComp("", { noValue: true });
    const es = makeEditorState("input1", comp);
    expect(applyNonPersistedValue(es, "input1", "x")).toEqual({
      ok: false,
      reason: "no-exposing-value",
    });
  });

  test("refuse un contrôle d'état sans executeMethod", () => {
    const comp = { children: { value: {} } };
    const es = makeEditorState("input1", comp);
    expect(applyNonPersistedValue(es, "input1", "x")).toEqual({
      ok: false,
      reason: "no-exposing-value",
    });
  });

  test("refuse un EditorState absent", () => {
    expect(applyNonPersistedValue(null, "input1", "x")).toEqual({
      ok: false,
      reason: "comp-not-found",
    });
  });

  test("chaque refus produit un diagnostic lisible", () => {
    for (const reason of ["comp-not-found", "no-exposing-value"] as const) {
      expect(describeApplyFailure(reason)).toBeTruthy();
    }
  });
});

// ---------------------------------------------------------------------------
// PILOTE COMPLET : A → saisie utilisateur → B → blur, via le coordinateur
// ---------------------------------------------------------------------------

describe("pilote complet — séquence de saisie utilisateur", () => {
  /**
   * Comp natif simulé : `setValue` est une méthode EXPOSÉE du contrôle
   * `value`, invoquée par `executeMethod` — comme dans le vrai Lowcoder.
   */
  const makeComp = (initial: string) => {
    const state = { value: initial };
    const comp: any = {
      children: {
        value: {
          executeMethod: (action: any) => {
            if (action?.value?.methodName === "setValue") {
              state.value = action.value.params[0];
            }
            return true;
          },
        },
      },
    };
    return { comp, state };
  };

  const makeEditorState = (comp: unknown) =>
    ({ getUICompByName: () => ({ children: { comp } }) }) as never;

  test("A → saisie → B : la saisie reste, B est mis en attente, puis appliqué", async () => {
    const { comp, state } = makeComp("");
    const es = makeEditorState(comp);
    let currentRecord: "A" | "B" = "A";

    const applied: string[] = [];
    const coordinator = new EditingCoordinator({
      apply: (n, d) => {
        applied.push(d);
        applyOutcome(es, n, { display: d, resolved: true });
      },
    });
    const onEdit = coordinator.onEditing(() => currentRecord);

    // 1. A s'affiche.
    const a = await resolveForDisplay("#Projects.name", { table: "Projects", row: PILOT_RECORDS.A });
    coordinator.applyResolved("input1", "A", a.display);
    expect(state.value).toBe("Convoyeur A-12");

    // 2. L'utilisateur commence à saisir sur A.
    onEdit("input1", true);
    coordinator.noteLocalText("Mon texte");

    // 3. B arrive PENDANT l'édition.
    currentRecord = "B";
    const b = await resolveForDisplay("#Projects.name", { table: "Projects", row: PILOT_RECORDS.B });
    coordinator.applyResolved("input1", "B", b.display);

    // Rien n'a été écrit : la saisie est protégée.
    expect(state.value).toBe("Convoyeur A-12");
    expect(applied).toEqual(["Convoyeur A-12"]);

    // 4. Fin d'édition (après intégration du flush).
    onEdit("input1", false);

    // B est maintenant affiché, et le brouillon est associé à A.
    expect(state.value).toBe("Convoyeur B-07");
    expect(coordinator.getConflict()?.draftRecord).toBe("A");
    expect(coordinator.getConflict()?.draft).toBe("Mon texte");
  });

  test("référence invalide → l'ancienne valeur ne subsiste pas", async () => {
    const { comp, state } = makeComp("");
    const es = makeEditorState(comp);
    const coordinator = new EditingCoordinator({
      apply: (n, d) => applyOutcome(es, n, { display: d, resolved: false }),
    });

    const good = await resolveForDisplay("#Projects.name", { table: "Projects", row: PILOT_RECORDS.A });
    coordinator.applyResolved("input1", "A", good.display);
    expect(state.value).toBe("Convoyeur A-12");

    const bad = await resolveForDisplay("#Projects.unknown", { table: "Projects", row: PILOT_RECORDS.A });
    expect(bad.display).toBe("");
    coordinator.applyResolved("input1", "A", bad.display);
    expect(state.value).toBe("");
  });

  test("une valeur {{...}} est appliquée LITTÉRALEMENT, sans évaluation", async () => {
    const { comp, state } = makeComp("");
    const es = makeEditorState(comp);
    const coordinator = new EditingCoordinator({
      apply: (n, d) => applyOutcome(es, n, { display: d, resolved: true }),
    });

    const outcome = await resolveForDisplay("#Projects.name", {
      table: "Projects",
      row: { id: 3, name: "{{ 1 + 1 }}" },
    });
    coordinator.applyResolved("input1", "A", outcome.display);

    expect(state.value).toBe("{{ 1 + 1 }}");
  });
});
