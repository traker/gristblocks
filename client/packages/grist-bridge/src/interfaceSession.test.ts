/**
 * GristBlocks — P5.7.5.C : tests de la logique de session du bandeau.
 *
 * ⚠️ Tout est fictif : DSL locaux, listes d'interfaces forgées, aucune
 * donnée réelle, aucun Grist, aucun réseau.
 */
import {
  PendingNavigation,
  afterSaveFailure,
  deriveGuardCapabilities,
  isInterfaceDirty,
  isWidgetContext,
  parseDslForStore,
  pickStartupInterface,
} from "./interfaceSession";
import type { PersistedInterface } from "./interfacesStore";

const PLAIN_DSL = {
  ui: { layout: {}, items: {} },
  settings: { title: "Test", themeId: "default-theme-id" },
} as const;

const QUERY_DSL = {
  ui: { layout: {}, items: {} },
  settings: { title: "Test", themeId: "default-theme-id" },
  queries: [
    { compType: "grist", name: "demoRows", id: "q1", comp: {}, triggerType: "automatic" },
  ],
} as const;

const EXPRESSION_DSL = {
  ui: {
    layout: { b1: { i: "b1", x: 0, y: 0, w: 6, h: 6 } },
    items: {
      b1: { compType: "button", name: "bouton", comp: { text: "{{ User.value.name }}" } },
    },
  },
  tempStates: [{ name: "User", value: JSON.stringify({ name: "Alice" }) }],
  settings: { title: "Test", themeId: "default-theme-id" },
} as const;

function row(overrides: Partial<PersistedInterface>): PersistedInterface {
  return {
    id: 1,
    nom: "Interface A",
    dsl: JSON.stringify(PLAIN_DSL),
    dateModif: null,
    estParDefaut: false,
    formatVersion: 1,
    // ⚠️ P8 — colonne `Actions` : aucune règle d'écriture dans cette fixture.
    actions: { events: {} },
    actionsProblem: null,
    ...overrides,
  };
}

describe("interfaceSession — capacités du garde", () => {
  /**
   * ⚠️ MISE À JOUR P5.7.5.C — la règle a été INVERSÉE.
   *
   * Avant : sans paramètre, le Studio était « standalone strict » (aucune
   * Query). Maintenant : sans paramètre, le contrat WIDGET s'applique — les
   * Queries sont admises. C'est `?demo=1` qui déclare le standalone.
   */
  it("défaut (widget) : queries admises, expressions NON", () => {
    expect(deriveGuardCapabilities("")).toEqual({
      allowExpressionsIn: false,
      allowQueriesIn: true,
    });
  });

  it("widget explicite : même résultat que le défaut (clé historique sans effet)", () => {
    expect(deriveGuardCapabilities("?gbWidget=1")).toEqual({
      allowExpressionsIn: false,
      allowQueriesIn: true,
    });
    expect(deriveGuardCapabilities("?gbWidget=1&gbExperimentalExpressions=1")).toEqual({
      allowExpressionsIn: true,
      allowQueriesIn: true,
    });
  });

  /**
   * ⚠️ MISE À JOUR 14/12 — `?demo=1` n'exclut plus les QUERIES.
   *
   * Le standalone « strict » refusait le DSL de départ du Studio, qui déclare
   * une Query `grist` (`currentTable`, P5.8.2) pour proposer `selectedRecord` à
   * l'autocomplétion : le Studio refusait son propre point de départ (page
   * blanche, mesurée). La capacité ne borne que la PRÉSENCE des Queries, dont
   * le contenu reste borné par `querySchema` — elle n'a donc pas à varier avec
   * le mode. Les EXPRESSIONS, elles, restent fermées.
   */
  it("`?demo=1` : standalone — expressions fermées, queries admises", () => {
    expect(deriveGuardCapabilities("?demo=1")).toEqual({
      allowExpressionsIn: false,
      allowQueriesIn: true,
    });
  });

  it("standalone expérimental : expressions admises ; le pilote de Query ajoute les queries", () => {
    expect(deriveGuardCapabilities("?demo=1&gbExperimentalExpressions=1")).toEqual({
      allowExpressionsIn: true,
      allowQueriesIn: true,
    });
    expect(deriveGuardCapabilities("?demo=1&gbPilotQuery=1").allowQueriesIn).toBe(true);
  });

  it("isWidgetContext : le widget est le DÉFAUT, `?demo=1` l'exclut", () => {
    expect(isWidgetContext("")).toBe(true);
    expect(isWidgetContext("?gbWidget=1")).toBe(true);
    expect(isWidgetContext("?demo=1")).toBe(false);
  });
});

describe("interfaceSession — interface de démarrage", () => {
  const a = row({ id: 1, nom: "A" });
  const b = row({ id: 2, nom: "B" });
  const def = row({ id: 3, nom: "Défaut", estParDefaut: true });

  it("l'interface par défaut passe avant la première", () => {
    expect(pickStartupInterface([a, b, def])?.id).toBe(3);
  });

  it("sans défaut : la première ; sans interface : null (état vide, jamais de création)", () => {
    expect(pickStartupInterface([a, b])?.id).toBe(1);
    expect(pickStartupInterface([])).toBeNull();
  });
});

describe("interfaceSession — modifications non enregistrées (DSL ET nom, décision D1)", () => {
  // ⚠️ P6.B — `dateModif` fait partie de `SavedState` (détection de conflit),
  // même s'il ne participe pas au calcul « sale ».
  const saved = { nom: "Rapport", dslJson: JSON.stringify(PLAIN_DSL), dateModif: null };

  it("rien ne change → propre", () => {
    expect(isInterfaceDirty({ nom: "Rapport", dslJson: saved.dslJson }, saved)).toBe(false);
  });

  it("nom modifié seul → sale (décision D1)", () => {
    expect(isInterfaceDirty({ nom: "Rapport (2)", dslJson: saved.dslJson }, saved)).toBe(true);
  });

  it("DSL modifié seul → sale", () => {
    expect(
      isInterfaceDirty({ nom: "Rapport", dslJson: JSON.stringify(QUERY_DSL) }, saved)
    ).toBe(true);
  });

  it("pas d'état de référence (nouvelle interface) : sale dès qu'un contenu existe", () => {
    expect(isInterfaceDirty({ nom: "", dslJson: null }, null)).toBe(false);
    expect(isInterfaceDirty({ nom: "Brouillon", dslJson: null }, null)).toBe(true);
    expect(isInterfaceDirty({ nom: "", dslJson: JSON.stringify(PLAIN_DSL) }, null)).toBe(true);
  });
});

describe("interfaceSession — garde avant construction du DslStore", () => {
  it("DSL valide : la valeur est rendue prête pour new DslStore", () => {
    const result = parseDslForStore(JSON.stringify(PLAIN_DSL), {});
    expect(result.ok).toBe(true);
  });

  it("JSON invalide : refus explicite, jamais de repli", () => {
    const result = parseDslForStore("{ pas du json", {});
    expect(result.ok).toBe(false);
    if (result.ok) return;
    expect(result.path).toBe("Dsl");
  });

  it("Query refusée en strict, acceptée avec sa capacité", () => {
    const json = JSON.stringify(QUERY_DSL);
    const strict = parseDslForStore(json, {});
    expect(strict.ok).toBe(false);
    const permissive = parseDslForStore(json, { allowQueriesIn: true });
    expect(permissive.ok).toBe(true);
  });

  it("expression refusée sans le mode expérimental, acceptée avec", () => {
    const json = JSON.stringify(EXPRESSION_DSL);
    const strict = parseDslForStore(json, { allowQueriesIn: true });
    expect(strict.ok).toBe(false);
    const permissive = parseDslForStore(json, {
      allowExpressionsIn: true,
      allowQueriesIn: true,
    });
    expect(permissive.ok).toBe(true);
  });

  it("clé racine inconnue : refusée quelles que soient les capacités", () => {
    const result = parseDslForStore(
      JSON.stringify({ ui: {}, intrus: {} }),
      { allowExpressionsIn: true, allowQueriesIn: true }
    );
    expect(result.ok).toBe(false);
  });
});

describe("interfaceSession — décision D3 (échec de sauvegarde = navigation annulée)", () => {
  it("quelle que soit la navigation en attente, l'échec ramène à « stay »", () => {
    const pendingSwitch: PendingNavigation = { kind: "switch", interfaceId: 42 };
    const pendingRuntime: PendingNavigation = { kind: "runtime" };
    expect(afterSaveFailure(pendingSwitch)).toBe("stay");
    expect(afterSaveFailure(pendingRuntime)).toBe("stay");
    expect(afterSaveFailure(null)).toBe("stay");
  });
});
