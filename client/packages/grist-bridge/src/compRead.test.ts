/**
 * GristBlocks — P8 : lecture de la valeur d'un composant (`readCompValue`).
 *
 * Le module est **sans dépendance** : les tests construisent des arbres
 * simulés, ce qui vérifie la forme lue sans monter le moteur Lowcoder.
 */
import {
  readCompValue,
  listCompNamesWithValue,
  describeCompReadFailure,
  type CompReadResult,
} from "./compRead";

// ---------------------------------------------------------------------------
// Fabriques d'arbres simulés
// ---------------------------------------------------------------------------

type ItemOptions = {
  /** Contrôle `value` présent (état du composant). */
  readonly state?: unknown;
  /** `false` pour simuler un composant sans contrôle d'état. */
  readonly withoutState?: boolean;
  /** Valeurs exposées. */
  readonly exposed?: Record<string, unknown>;
  /** `getView` qui lève, pour vérifier la robustesse. */
  readonly stateThrows?: boolean;
  /** `getView` qui rend un non-objet. */
  readonly stateNotObject?: boolean;
};

function item(name: string, options: ItemOptions = {}) {
  const children: Record<string, unknown> = {};
  if (!options.withoutState) {
    children.value = {
      getView: () => {
        if (options.stateThrows) throw new Error("réduction en cours");
        if (options.stateNotObject) return "vue-brute";
        return { value: options.state };
      },
    };
  }
  return {
    children: {
      name: { getView: () => name },
      comp: { children, exposingValues: options.exposed },
    },
  };
}

function root(items: Record<string, unknown>) {
  return { children: { ui: { getAllCompItems: () => items } } };
}

function expectOk(result: CompReadResult): unknown {
  expect(result.ok).toBe(true);
  return result.ok ? result.value : undefined;
}

function expectFailure(result: CompReadResult): string {
  expect(result.ok).toBe(false);
  return result.ok ? "" : result.reason;
}

// ---------------------------------------------------------------------------
// Lectures nominales
// ---------------------------------------------------------------------------

describe("readCompValue — état (`value`)", () => {
  test("rend la valeur du contrôle d'état", () => {
    const tree = root({ a: item("requestOwner", { state: "Maya" }) });
    expect(expectOk(readCompValue(tree, "requestOwner", "value"))).toBe("Maya");
  });

  test("rend une chaîne vide telle quelle (« vide » n'est pas « absente »)", () => {
    const tree = root({ a: item("requestOwner", { state: "" }) });
    expect(expectOk(readCompValue(tree, "requestOwner", "value"))).toBe("");
  });

  test("rend `undefined` quand le contrôle existe mais n'a pas de valeur", () => {
    const tree = root({ a: item("requestOwner", { state: undefined }) });
    expect(expectOk(readCompValue(tree, "requestOwner", "value"))).toBeUndefined();
  });

  test("trouve le composant par son NAME, pas par sa clé de layout", () => {
    // La clé est aléatoire dans le DSL réel ; seul `name` est stable.
    const tree = root({ "gen-42-x": item("requestPriority", { state: "Actif" }) });
    expect(expectOk(readCompValue(tree, "requestPriority", "value"))).toBe("Actif");
  });

  test("lit le bon composant parmi plusieurs", () => {
    const tree = root({
      a: item("input1", { state: "un" }),
      b: item("input2", { state: "deux" }),
    });
    expect(expectOk(readCompValue(tree, "input2", "value"))).toBe("deux");
  });
});

describe("readCompValue — valeurs exposées", () => {
  test("lit une propriété exposée", () => {
    const tree = root({ a: item("table1", { exposed: { selectedRow: { id: 3 } } }) });
    expect(expectOk(readCompValue(tree, "table1", "selectedRow"))).toEqual({ id: 3 });
  });

  test("distingue « exposé mais undefined » d'« absent »", () => {
    const present = root({ a: item("table1", { exposed: { selectedRow: undefined } }) });
    expect(readCompValue(present, "table1", "selectedRow").ok).toBe(true);

    const absent = root({ a: item("table1", { exposed: {} }) });
    expect(expectFailure(readCompValue(absent, "table1", "selectedRow"))).toBe("no-value");
  });

  test("ne lit pas une propriété héritée du prototype", () => {
    const tree = root({ a: item("table1", { exposed: {} }) });
    expect(expectFailure(readCompValue(tree, "table1", "toString"))).toBe("no-value");
  });
});

// ---------------------------------------------------------------------------
// Refus
// ---------------------------------------------------------------------------

describe("readCompValue — refus", () => {
  test("arbre absent → no-tree", () => {
    expect(expectFailure(readCompValue(undefined, "input1", "value"))).toBe("no-tree");
    expect(expectFailure(readCompValue(null, "input1", "value"))).toBe("no-tree");
    expect(expectFailure(readCompValue({}, "input1", "value"))).toBe("no-tree");
    expect(
      expectFailure(readCompValue({ children: { ui: {} } }, "input1", "value"))
    ).toBe("no-tree");
  });

  test("arbre qui lève → no-tree (jamais d'exception propagée)", () => {
    const boom = {
      children: {
        ui: {
          getAllCompItems: () => {
            throw new Error("arbre en cours de réduction");
          },
        },
      },
    };
    expect(expectFailure(readCompValue(boom, "input1", "value"))).toBe("no-tree");
  });

  test("composant inconnu → comp-not-found", () => {
    const tree = root({ a: item("input1", { state: "x" }) });
    expect(expectFailure(readCompValue(tree, "absent", "value"))).toBe("comp-not-found");
  });

  test("nom vide → comp-not-found", () => {
    const tree = root({ a: item("input1", { state: "x" }) });
    expect(expectFailure(readCompValue(tree, "", "value"))).toBe("comp-not-found");
  });

  test("propriété vide → no-value", () => {
    const tree = root({ a: item("input1", { state: "x" }) });
    expect(expectFailure(readCompValue(tree, "input1", ""))).toBe("no-value");
  });

  test("composant sans contrôle d'état → no-value", () => {
    const tree = root({ a: item("text1", { withoutState: true }) });
    expect(expectFailure(readCompValue(tree, "text1", "value"))).toBe("no-value");
  });

  test("getView qui lève → no-value", () => {
    const tree = root({ a: item("input1", { stateThrows: true }) });
    expect(expectFailure(readCompValue(tree, "input1", "value"))).toBe("no-value");
  });

  test("getView qui rend un non-objet → no-value", () => {
    const tree = root({ a: item("input1", { stateNotObject: true }) });
    expect(expectFailure(readCompValue(tree, "input1", "value"))).toBe("no-value");
  });
});

// ---------------------------------------------------------------------------
// Diagnostic
// ---------------------------------------------------------------------------

describe("describeCompReadFailure", () => {
  test("les trois motifs ont une phrase distincte", () => {
    const phrases = [
      describeCompReadFailure("no-tree"),
      describeCompReadFailure("comp-not-found"),
      describeCompReadFailure("no-value"),
    ];
    expect(new Set(phrases).size).toBe(3);
    expect(phrases.every((phrase) => phrase.length > 0)).toBe(true);
  });

  test("ne divulgue jamais de valeur", () => {
    expect(describeCompReadFailure("no-value")).not.toContain("Maya");
  });
});


// ---------------------------------------------------------------------------
// Composants saisissables
// ---------------------------------------------------------------------------

describe("listCompNamesWithValue", () => {
  test("ne retient que les composants porteurs d'un contrôle d'état", () => {
    const tree = root({
      a: item("requestOwner", { state: "Maya" }),
      b: item("text1", { withoutState: true }),
      c: item("table1", { state: undefined }),
    });
    expect(listCompNamesWithValue(tree)).toEqual(["requestOwner", "table1"]);
  });

  test("trie les noms et déduplique", () => {
    const tree = root({
      a: item("zeta", { state: "" }),
      b: item("alpha", { state: "" }),
      c: item("alpha", { state: "" }),
    });
    expect(listCompNamesWithValue(tree)).toEqual(["alpha", "zeta"]);
  });

  test("ignore un item sans nom lisible", () => {
    const tree = root({
      a: { children: { comp: { children: { value: { getView: () => ({ value: 1 }) } } } } },
      b: item("ok", { state: 1 }),
    });
    expect(listCompNamesWithValue(tree)).toEqual(["ok"]);
  });

  test("arbre indisponible : liste vide, jamais une erreur", () => {
    expect(listCompNamesWithValue(undefined)).toEqual([]);
    expect(listCompNamesWithValue({})).toEqual([]);
    expect(
      listCompNamesWithValue({ children: { ui: { getAllCompItems: () => { throw new Error("x"); } } } })
    ).toEqual([]);
  });

  test("cohérent avec readCompValue : tout nom listé est lisible", () => {
    const tree = root({ a: item("requestOwner", { state: "Maya" }) });
    const [nom] = listCompNamesWithValue(tree);
    expect(nom).toBe("requestOwner");
    expect(readCompValue(tree, nom, "value").ok).toBe(true);
  });
});
