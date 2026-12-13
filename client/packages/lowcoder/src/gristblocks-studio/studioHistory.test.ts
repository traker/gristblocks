/**
 * GristBlocks Studio — P6.D : historique du canvas.
 *
 * L'historique réutilise `HistoryManager` (natif) et des comps racine ANTÉRIEURS.
 * Ces tests figent : une entrée par geste (regroupement), le dédoublonnage, le
 * rétablissement, et la perte de la branche de rétablissement après une nouvelle
 * modification.
 */
import type { RootComp } from "comps/comps/rootComp";
import type { DslStore } from "./dslStore";
import { StudioHistory } from "./studioHistory";

interface FakeRoot {
  readonly name: string;
  toJsonValue(): unknown;
}

const comp = (name: string): FakeRoot => ({ name, toJsonValue: () => ({ name }) });

function fakeStore(initial: FakeRoot) {
  let root = initial;
  return {
    getRoot: () => root as unknown as RootComp,
    replaceRoot: (next: RootComp) => {
      if (next === (root as unknown as RootComp)) return false;
      root = next as unknown as FakeRoot;
      return true;
    },
    /** Simule une modification du canvas : la racine change PUIS on notifie. */
    set: (next: FakeRoot) => {
      root = next;
    },
    current: () => root,
  };
}

const historyOf = (store: ReturnType<typeof fakeStore>) =>
  new StudioHistory(store as unknown as DslStore);

describe("StudioHistory", () => {
  test("⭐ annuler puis rétablir un changement", () => {
    const a = comp("a");
    const b = comp("b");
    const store = fakeStore(a);
    const history = historyOf(store);

    store.set(b);
    history.onRoot(b as unknown as RootComp);
    expect(history.undo()).toBe("done");
    expect(store.current()).toBe(a);

    expect(history.redo()).toBe("done");
    expect(store.current()).toBe(b);
  });

  test("rien à annuler / rien à rétablir : statut explicite", () => {
    const store = fakeStore(comp("a"));
    const history = historyOf(store);
    expect(history.undo()).toBe("empty");
    expect(history.redo()).toBe("empty");
  });

  test("⚠️ plusieurs changements d'un même geste = UN SEUL pas d'annulation", () => {
    const a = comp("a");
    const b = comp("b");
    const c = comp("c");
    const store = fakeStore(a);
    const history = historyOf(store);

    // Un drag produit une rafale de remplacements : seul le dernier compte.
    store.set(b);
    history.onRoot(b as unknown as RootComp);
    store.set(c);
    history.onRoot(c as unknown as RootComp);

    expect(history.undo()).toBe("done");
    expect(store.current()).toBe(a);
    expect(history.redo()).toBe("done");
    expect(store.current()).toBe(c);
  });

  test("un remplacement au DSL identique n'entre pas dans l'historique", () => {
    const a = comp("a");
    const store = fakeStore(a);
    const history = historyOf(store);

    // Même JSON : l'événement est ignoré, aucune entrée n'est ajoutée.
    history.onRoot(comp("a") as unknown as RootComp);
    expect(history.undo()).toBe("empty");
    expect(store.current()).toBe(a);
  });

  test("après une annulation, une nouvelle modification invalide le rétablissement", () => {
    const a = comp("a");
    const b = comp("b");
    const c = comp("c");
    const store = fakeStore(a);
    const history = historyOf(store);

    store.set(b);
    history.onRoot(b as unknown as RootComp);
    expect(history.undo()).toBe("done");
    expect(store.current()).toBe(a);

    store.set(c);
    history.onRoot(c as unknown as RootComp);
    expect(history.redo()).toBe("empty"); // « b » n'est plus atteignable
    expect(store.current()).toBe(c);
  });

  test("la restauration n'est PAS réenregistrée (pas de ré-entrée)", () => {
    const a = comp("a");
    const b = comp("b");
    const store = fakeStore(a);
    const history = historyOf(store);

    store.set(b);
    history.onRoot(b as unknown as RootComp);
    history.undo(); // restaure a
    // Un second rétablissement doit retrouver b : l'annulation ne s'est pas ajoutée.
    expect(history.redo()).toBe("done");
    expect(store.current()).toBe(b);
  });

  test("dispose annule l'ajout en attente", () => {
    const a = comp("a");
    const store = fakeStore(a);
    const history = historyOf(store);
    store.set(comp("b"));
    history.onRoot(comp("b") as unknown as RootComp);
    history.dispose();
    expect(history.undo()).toBe("empty");
  });
});

describe("StudioHistory — propriétés dérivées", () => {
  test("⚠️ un changement de `refTree` seul ne crée AUCUNE entrée", () => {
    // `refTree` est recalculé à chaque évaluation : ce n'est pas une édition.
    const root = (refTree: number) => ({
      toJsonValue: () => ({ ui: { items: {} }, refTree }),
    });
    const store = fakeStore(root(1) as unknown as FakeRoot);
    const history = historyOf(store);

    history.onRoot(root(2) as unknown as RootComp);
    expect(history.undo()).toBe("empty");
  });

  test("un vrai changement du `ui` est bien enregistré malgré l'exclusion de refTree", () => {
    const root = (items: string[], refTree: number) => ({
      toJsonValue: () => ({ ui: { items }, refTree }),
    });
    const a = root([], 1);
    const b = root(["b1"], 2);
    const store = fakeStore(a as unknown as FakeRoot);
    const history = historyOf(store);

    store.set(b as unknown as FakeRoot);
    history.onRoot(b as unknown as RootComp);
    expect(history.undo()).toBe("done");
    expect(store.current()).toBe(a);
  });
});
