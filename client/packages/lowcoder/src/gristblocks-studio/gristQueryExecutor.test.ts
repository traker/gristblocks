/**
 * GristBlocks — P5.7.2 C3.B : exécuteur de `GristQuery`.
 *
 * Test CIBLÉ du seul contrat de l'exécuteur : `getView()` et `params.args`.
 *
 * ⚠️ Ce fichier ne monte AUCUN composant React. Les harnais React de C2
 * donnaient des résultats contradictoires et ont été supprimés ; la validité
 * du montage du véritable `QueryView` reste une vérification NAVIGATEUR.
 */
jest.mock("rehype-raw", () => ({ __esModule: true, default: (o: unknown) => o }), {
  virtual: true,
});

import { loadComps } from "comps";
import { RootComp } from "comps/comps/rootComp";
import { evalAndReduceWithExposing } from "comps/utils";
import type { QueryResult } from "comps/queries/queryComp";

beforeAll(async () => {
  await loadComps();
});

/** Construit une Query `grist` réelle dans un arbre réel, et rend son exécuteur. */
function buildExecutor() {
  const dsl = {
    ui: { layout: {}, items: {} },
    queries: [
      { compType: "grist", name: "demoUsers", id: "q1", comp: {}, triggerType: "automatic" },
    ],
    settings: { title: "T", themeId: "default-theme-id" },
  };
  const root: any = evalAndReduceWithExposing(
    new RootComp({ value: dsl as any, dispatch: () => {} })
  );
  const q: any = Object.values(root.children.queries.children)[0];
  return {
    q,
    run: (args?: Record<string, unknown>): Promise<QueryResult> =>
      q.getTypeSafeView()({ queryId: "q1", args }),
  };
}

// ---------------------------------------------------------------------------
describe("GristQuery.getView() — contrat de l'exécuteur", () => {
  test("sans argument → Alice (défaut)", async () => {
    const { run } = buildExecutor();
    const r = await run();
    expect(r.data).toEqual([{ name: "Alice" }]);
  });

  test("argument absent explicitement (undefined) → Alice", async () => {
    const { run } = buildExecutor();
    const r = await run(undefined);
    expect(r.data).toEqual([{ name: "Alice" }]);
  });

  test("objet sans `name` → Alice", async () => {
    const { run } = buildExecutor();
    const r = await run({ autre: 1 });
    expect(r.data).toEqual([{ name: "Alice" }]);
  });

  test("argument {name:'Bob'} → Bob", async () => {
    const { run } = buildExecutor();
    const r = await run({ name: "Bob" });
    expect(r.data).toEqual([{ name: "Bob" }]);
  });

  test("les arguments INVALIDES retombent explicitement sur Alice", async () => {
    const { run } = buildExecutor();
    // Type non-chaîne, chaîne vide, null, objet : tous refusés.
    const cas: Array<unknown> = [
      { name: 42 },
      { name: "" },
      { name: null },
      { name: { nested: "x" } },
      { name: ["Bob"] },
      "chaine",
      42,
      null,
    ];
    for (const args of cas) {
      const r = await run(args as Record<string, unknown>);
      expect(r.data).toEqual([{ name: "Alice" }]);
    }
  });

  test("un nom valide est repris tel quel", async () => {
    const { run } = buildExecutor();
    for (const name of ["Bob", "Carol", "A", "avec espaces", "0"]) {
      const r = await run({ name });
      expect(r.data).toEqual([{ name }]);
    }
  });
});

// ---------------------------------------------------------------------------
describe("GristQuery.getView() — conformité au contrat QueryResult", () => {
  test("rend un QueryResult complet et valide", async () => {
    const { run } = buildExecutor();
    const r = await run({ name: "Bob" });

    expect(r.success).toBe(true);
    expect(Array.isArray(r.data)).toBe(true);
    expect(r.code).toBe("SUCCESS");
    expect(typeof r.message).toBe("string");
    expect(typeof r.runTime).toBe("number");
  });

  test("le résultat ne dépend d'AUCUN état mutable", async () => {
    const { run } = buildExecutor();
    // Trois appels successifs et entrelacés : chaque résultat ne dépend que
    // de SON argument.
    const [a, b, c] = await Promise.all([
      run({ name: "Bob" }),
      run(),
      run({ name: "Carol" }),
    ]);
    expect(a.data).toEqual([{ name: "Bob" }]);
    expect(b.data).toEqual([{ name: "Alice" }]);
    expect(c.data).toEqual([{ name: "Carol" }]);

    // Un appel répété avec le même argument rend le même résultat.
    const encore = await run({ name: "Bob" });
    expect(encore.data).toEqual([{ name: "Bob" }]);
  });

  test("l'exécuteur ne lit NI le document NI l'environnement", async () => {
    const fs = await import("fs");
    const path = await import("path");
    const src = fs.readFileSync(path.join(__dirname, "gristQuery.tsx"), "utf8");

    // ⚠️ On retire les COMMENTAIRES avant de chercher : l'en-tête cite
    // précisément les API auxquelles ce type n'accède PAS.
    const code = src
      .replace(/\/\*[\s\S]*?\*\//g, "")   // blocs /* … */
      .replace(/\/\/[^\n]*/g, "");          // lignes //

    expect(code).not.toMatch(/window\.grist/);
    expect(code).not.toMatch(/\bfetch\s*\(/);
    expect(code).not.toMatch(/localStorage|IndexedDB|sessionStorage/);

    /*
      ⚠️ MISE À JOUR P5.7.3.D2.C.2 — `docApi` est désormais référencé.

      Ce n'est plus une lecture de DONNÉES : c'est le PRÉCHAUFFAGE du cache de
      TYPES de colonnes (`primeColumnTypes`), qui lit `_grist_Tables` et
      `_grist_Tables_column` pour rendre le TYPE consultable.

      Ce qui reste garanti, et que le test vérifie : aucune valeur de donnée
      n'est convertie, et le typage n'est jamais attendu (il ne peut donc ni
      retarder ni faire échouer la lecture).
    */
    expect(code).toMatch(/primeColumnTypes/);
    // Jamais attendu : `void` et non `await`.
    expect(code).not.toMatch(/await\s+primeColumnTypes/);
    // Aucune conversion de donnée dans ce fichier.
    expect(code).not.toMatch(/gristColumnsToRows|normalizeGristRow/);
    expect(code).not.toMatch(/gristHelper_Display/);
    /*
      ⚠️ P5.8.D.2.C.2.A — assertion MISE À JOUR, intention PRÉSERVÉE.

      Elle vérifiait `const childrenMap = {}` : « aucune lecture du DSL ».
      Le lot de sélection de table ajoute `table`, donc cette lecture existe
      désormais — par conception.

      L'intention qui compte reste : **la configuration lue ne peut pas
      exécuter de code**. On vérifie donc que le SEUL champ persisté est
      `table`, et qu'il est déclaré avec `valueComp` (chaîne stockée telle
      quelle) et NON avec un `codeControl` qui l'évaluerait.
    */
    /*
      ⚠️ P5.8.D.2.C.2.B — assertion MISE À JOUR, intention PRÉSERVÉE.

      Elle exigeait `table: valueComp<string>("")`. Le panneau Queries a rendu ce
      champ ÉDITABLE en le remplaçant par `GristTableControl`, une sous-classe de
      `valueComp` qui surcharge `getPropertyView()` (patron `TableNameComp` de
      `sqlQuery/tableNameComp.tsx`).

      L'intention qui compte reste : **le champ n'exécute rien**. On vérifie donc
      qu'il DÉRIVE de `valueComp` (chaîne stockée telle quelle) et NON d'un
      `codeControl` qui l'évaluerait.
    */
    expect(code).toMatch(/GristTableControl = class extends valueComp<string>\(""\)/);
    expect(code).toMatch(/table:\s*GristTableControl/);
    // ⚠️ Jamais un contrôle de code — y compris pour l'AFFICHAGE.
    expect(code).not.toMatch(/extends StringControl/);
    expect(code).not.toMatch(/extends CodeControl/);
  });
});

// ---------------------------------------------------------------------------
describe("la Query est bien instanciée par le registre natif", () => {
  test("le compType `grist` résout un comp dont l'exécuteur est conforme", async () => {
    const { q, run } = buildExecutor();
    expect(q.children.compType.getView()).toBe("grist");
    expect(typeof q.getTypeSafeView()).toBe("function");
    const r = await run({ name: "Bob" });
    expect(r.success).toBe(true);
  });

  test("`run` est une méthode EXPOSÉE du QueryComp", () => {
    const { q } = buildExecutor();
    const methodes = q.getMethodConfig().map((m: any) => m.name);
    expect(methodes).toContain("run");
    // `run` attend un paramètre nommé `args`.
    const runCfg = q.getMethodConfig().find((m: any) => m.name === "run");
    expect(runCfg.params?.[0]?.name).toBe("args");
  });
});