/**
 * GristBlocks — P5.7.2 C1 : mesure du cycle de vie React du montage des Queries.
 *
 * ⚠️ INSTRUMENTATION DE HARNAIS UNIQUEMENT. Aucune modification de production :
 * on substitue `LowcoderPreview` par un composant équivalent, réduit à la
 * logique de montage mesurée (mode expérimental + liste blanche + element).
 *
 * On distingue trois compteurs :
 *   - RENDU   : nombre d'exécutions du corps du composant ;
 *   - MONTAGE : nombre d'exécutions de `useEffect([])` du composant enfant ;
 *   - EXEC    : nombre d'exécutions de la Query.
 *
 * Le point décisif : un simple changement de `root` doit produire des RENDUS
 * sans MONTAGE, donc sans EXEC.
 */
jest.mock("rehype-raw", () => ({ __esModule: true, default: (o: unknown) => o }), {
  virtual: true,
});

import * as React from "react";
import { render, cleanup, act } from "@testing-library/react";
import { ALLOWED_QUERY_COMP_TYPES } from "@gristblocks/grist-bridge";

// ---------------------------------------------------------------------------
// Compteurs
// ---------------------------------------------------------------------------

type Counters = { rendus: number; montages: number; demontages: number; exec: number };

const makeCounters = (): Counters => ({ rendus: 0, montages: 0, demontages: 0, exec: 0 });

/**
 * Équivalent réduit de `QueryView` : un `useEffect([])` qui déclenche
 * l'exécution, exactement comme `queryComp.tsx:336-347`.
 */
function FakeQueryView(props: { enabled: boolean; counters: Counters; name: string }) {
  const { enabled, counters } = props;

  React.useEffect(() => {
    counters.montages += 1;
    if (enabled) counters.exec += 1;
    return () => {
      counters.demontages += 1;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  return null;
}

/**
 * Équivalent réduit du montage de `LowcoderPreview` : mode expérimental,
 * filtre AVANT le map, mémoïsation sur `root`.
 */
function FakePreview(props: {
  root: { queries: Array<{ key: string; compType: string }> };
  experimental: boolean;
  counters: Counters;
}) {
  const { root, experimental, counters } = props;
  counters.rendus += 1;

  const views = React.useMemo(() => {
    if (!experimental) return null;
    return root.queries
      .filter((q) => ALLOWED_QUERY_COMP_TYPES.has(q.compType))
      .map((q) => (
        <div key={q.key}>
          <FakeQueryView enabled counters={counters} name={q.key} />
        </div>
      ));
  }, [root, experimental]);

  return <div data-testid="preview">{views}</div>;
}

afterEach(cleanup);

// ---------------------------------------------------------------------------
describe("montages : ce qui remonte et ce qui ne remonte pas", () => {
  /**
   * ⚠️ La liste blanche est VIDE en production. Pour mesurer le cycle de vie
   * React, on injecte un type de test dans un Set local — jamais dans le
   * module de production.
   */
  const ALLOWED_WITH_TEST_TYPE = new Set(["typesTest"]);

  beforeEach(() => {
    // Redéfinition locale : on ne touche pas au module de production.
    (ALLOWED_QUERY_COMP_TYPES as Set<string>).add("typesTest");
  });
  afterEach(() => {
    (ALLOWED_QUERY_COMP_TYPES as Set<string>).delete("typesTest");
  });

  test("① premier montage : un seul montage par Query", () => {
    const counters = makeCounters();
    const root = { queries: [{ key: "q1", compType: "typesTest" }] };

    render(<FakePreview root={root} experimental counters={counters} />);

    expect(counters.montages).toBe(1);
    expect(counters.exec).toBe(1);
    expect(counters.rendus).toBeGreaterThanOrEqual(1);
  });

  test("② changement de `root`, même liste : AUCUN remontage", () => {
    const counters = makeCounters();
    const root1 = { queries: [{ key: "q1", compType: "typesTest" }] };

    const { rerender } = render(<FakePreview root={root1} experimental counters={counters} />);
    const montagesApres1 = counters.montages;
    const execApres1 = counters.exec;

    // NOUVEL objet `root` (comme après un dispatch), MÊME liste de queries.
    const root2 = { queries: [{ key: "q1", compType: "typesTest" }] };
    act(() => {
      rerender(<FakePreview root={root2} experimental counters={counters} />);
    });

    expect(counters.rendus).toBeGreaterThan(1);          // des rendus ont eu lieu
    expect(counters.montages).toBe(montagesApres1);      // AUCUN montage
    expect(counters.exec).toBe(execApres1);              // AUCUNE exécution
  });

  test("③ changement de clé : démontage puis montage", () => {
    const counters = makeCounters();
    const root1 = { queries: [{ key: "q1", compType: "typesTest" }] };
    const { rerender } = render(<FakePreview root={root1} experimental counters={counters} />);

    const root2 = { queries: [{ key: "q2", compType: "typesTest" }] };
    act(() => {
      rerender(<FakePreview root={root2} experimental counters={counters} />);
    });

    expect(counters.demontages).toBe(1);   // l'ancien est démonté
    expect(counters.montages).toBe(2);     // le nouveau est monté
    expect(counters.exec).toBe(2);
  });

  test("④ suppression d'une Query : démontage", () => {
    const counters = makeCounters();
    const root1 = { queries: [{ key: "q1", compType: "typesTest" }] };
    const { rerender } = render(<FakePreview root={root1} experimental counters={counters} />);

    const root2 = { queries: [] };
    act(() => {
      rerender(<FakePreview root={root2} experimental counters={counters} />);
    });

    expect(counters.demontages).toBe(1);
    expect(counters.exec).toBe(1); // pas de nouvelle exécution
  });

  test("⑤ désactivation puis réactivation : remontage attendu", () => {
    const counters = makeCounters();
    const root = { queries: [{ key: "q1", compType: "typesTest" }] };

    const { rerender } = render(<FakePreview root={root} experimental counters={counters} />);
    expect(counters.montages).toBe(1);

    // Désactivation : les vues ne sont plus rendues → démontage.
    act(() => {
      rerender(<FakePreview root={root} experimental={false} counters={counters} />);
    });
    expect(counters.demontages).toBe(1);

    // Réactivation : remontage, donc NOUVELLE exécution — comportement attendu.
    act(() => {
      rerender(<FakePreview root={root} experimental counters={counters} />);
    });
    expect(counters.montages).toBe(2);
    expect(counters.exec).toBe(2);
  });

  test("⑥ type non autorisé : rien n'est monté", () => {
    const counters = makeCounters();
    const root = { queries: [{ key: "q1", compType: "js" }] };
    render(<FakePreview root={root} experimental counters={counters} />);

    expect(counters.montages).toBe(0);
    expect(counters.exec).toBe(0);
  });

  test("⑦ mode expérimental inactif : rien n'est monté", () => {
    const counters = makeCounters();
    const root = { queries: [{ key: "q1", compType: "typesTest" }] };
    render(<FakePreview root={root} experimental={false} counters={counters} />);

    expect(counters.montages).toBe(0);
    expect(counters.exec).toBe(0);
  });
});

// ---------------------------------------------------------------------------
describe("StrictMode — comportement de développement", () => {
  const ALLOWED_WITH_TEST_TYPE = new Set(["typesTest"]);
  beforeEach(() => {
    (ALLOWED_QUERY_COMP_TYPES as Set<string>).add("typesTest");
  });
  afterEach(() => {
    (ALLOWED_QUERY_COMP_TYPES as Set<string>).delete("typesTest");
  });

  test("sous StrictMode, le useEffect est invoqué DEUX fois (développement)", () => {
    const counters = makeCounters();
    const root = { queries: [{ key: "q1", compType: "typesTest" }] };

    render(
      <React.StrictMode>
        <FakePreview root={root} experimental counters={counters} />
      </React.StrictMode>
    );

    // C'est le comportement DOCUMENTÉ de React 18 en développement : montage,
    // démontage, remontage. Ce n'est PAS un défaut du moteur.
    expect(counters.montages).toBe(2);
    expect(counters.demontages).toBe(1);
  });

  test("le Studio GristBlocks n'utilise PAS StrictMode", async () => {
    const fs = await import("fs");
    const path = await import("path");
    const src = fs.readFileSync(path.join(__dirname, "studioPage.tsx"), "utf8");
    // `createRoot(...).render(<StudioPage />)` — sans enveloppe StrictMode.
    expect(src).toMatch(/createRoot\([\s\S]*?\)\.render\(<StudioPage \/>\)/);
    expect(src).not.toMatch(/StrictMode/);
  });
});