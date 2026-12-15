/**
 * GristBlocks — P5.7.2 C1 : montage conditionnel des vues de Queries.
 *
 * Vérifie que le montage est (1) conditionné au mode expérimental,
 * (2) restreint aux types autorisés, (3) sans exécution en double.
 */
jest.mock("rehype-raw", () => ({ __esModule: true, default: (o: unknown) => o }), {
  virtual: true,
});

import * as fs from "fs";
import * as path from "path";
import { ALLOWED_QUERY_COMP_TYPES, ALLOWED_QUERY_FIELDS, isAllowedQueryCompType } from "@gristblocks/grist-bridge";

const readSrc = (f: string) => fs.readFileSync(path.join(__dirname, f), "utf8");

// ---------------------------------------------------------------------------
describe("liste blanche des types de Query", () => {
  /**
   * ⚠️ MISE À JOUR P5.7.2 C2 — un type est désormais autorisé : `grist`.
   *
   * Le test vérifiait la vacuité de la liste ; il vérifie désormais qu'elle
   * contient EXACTEMENT ce type, et rien d'autre. C'est la garantie
   * équivalente : aucun type exécutable n'a été ajouté au passage.
   */
  test("seul `grist` est autorisé", () => {
    expect(Array.from(ALLOWED_QUERY_COMP_TYPES)).toEqual(["grist"]);
  });

  test("les types EXÉCUTABLES connus sont refusés", () => {
    // JavaScript persisté : le vecteur le plus direct.
    expect(isAllowedQueryCompType("js")).toBe(false);
    // `sql` est un codeControl, et alasql embarque un moteur LOCALSTORAGE.
    expect(isAllowedQueryCompType("alasql")).toBe(false);
  });

  test("les types exécutés par un BACKEND sont refusés", () => {
    for (const t of [
      "restApi",
      "graphql",
      "sql",
      "mongo",
      "redis",
      "es",
      "smtp",
      "library",
      "plugin",
    ]) {
      expect(isAllowedQueryCompType(t)).toBe(false);
    }
  });

  test("un type inconnu, vide ou non-chaîne est refusé", () => {
    expect(isAllowedQueryCompType("inconnu")).toBe(false);
    expect(isAllowedQueryCompType("")).toBe(false);
    expect(isAllowedQueryCompType(undefined)).toBe(false);
    expect(isAllowedQueryCompType(null)).toBe(false);
    expect(isAllowedQueryCompType(42)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
/**
 * Tranche de source allant de `const queryViews` jusqu'au `return (` qui suit.
 *
 * ⚠️ Exportée par souci de lisibilité : deux tests en dépendent, et un calcul
 * fait deux fois finit par diverger.
 */
function trancheQueryViews(src: string): string {
  const debut = src.indexOf("const queryViews");
  if (debut === -1) throw new Error("bloc `queryViews` introuvable dans LowcoderPreview");
  const fin = src.indexOf("return (", debut);
  return src.slice(debut, fin === -1 ? undefined : fin);
}

describe("la restriction intervient AVANT le montage", () => {
  const src = readSrc("LowcoderPreview.tsx");

  test("le montage est conditionné à une CAPACITÉ, par sortie anticipée", () => {
    /*
      ⚠️ P8 — cette assertion ne fige plus une expression littérale.

      Elle exigeait `if (!isExperimentalExpressionsAllowed()) return null;`.
      Le critère a changé une fois (expressions et queries ont été DÉCOUPLÉES,
      P5.7.3.D2.A) : le test est devenu rouge alors qu'AUCUN comportement
      n'était cassé. Un test qui lit le source doit vérifier un INVARIANT, pas
      une tournure de phrase.

      Invariant : une capacité explicite, évaluée AVANT l'instanciation, avec
      sortie anticipée. Le nom de la capacité reste soumis à `grep` — c'est
      assumé : c'est le contrat (les queries ne se montent pas sans capacité).
    */
    /*
      ⚠️ Tranche bornée APRÈS `const queryViews` : `return (` apparaît plusieurs
      fois dans le fichier, et un `indexOf` naïf coupait la tranche à VIDE — le
      test « pas de display:none » passait alors sans rien examiner.
    */
    const bloc = trancheQueryViews(src);

    expect(bloc).toMatch(/isWidgetPilotEnabled|isExperimentalExpressionsAllowed/);
    expect(bloc).toMatch(/return null/);
    // L'early return précède l'instanciation des vues (`getView()`).
    expect(bloc.indexOf("return null")).toBeLessThan(bloc.indexOf(".getView()"));
  });

  test("le filtre porte sur le compType, pas sur le rendu", () => {
    // Le filtre s'applique dans le `.filter(...)`, AVANT le `.map(...)`.
    const iFilter = src.indexOf(".filter((key) =>");
    const iMap = src.indexOf(".map((key) => <div key={key}>");
    expect(iFilter).toBeGreaterThan(-1);
    expect(iMap).toBeGreaterThan(iFilter);
    expect(src).toMatch(/ALLOWED_QUERY_COMP_TYPES\.has\(compType\)/);
  });

  test("`display: none` n'est PAS utilisé comme garde", () => {
    // Un `display: none` masquerait sans empêcher l'instanciation.
    /*
      ⚠️ Tranche bornée APRÈS `const queryViews` : `return (` apparaît plusieurs
      fois dans le fichier, et un `indexOf` naïf coupait la tranche à VIDE — le
      test « pas de display:none » passait alors sans rien examiner.
    */
    const bloc = trancheQueryViews(src);
    expect(bloc).not.toMatch(/display:\s*["']none["']/);
  });

  test("le montage utilise `getView()`, la forme native", () => {
    expect(src).toMatch(/all\[key\]\.getView\(\)/);
  });
});

// ---------------------------------------------------------------------------
describe("absence d'exécution en double", () => {
  const src = readSrc("LowcoderPreview.tsx");

  test("le Studio ne reproduit PAS le useEffect de QueryView", () => {
    // Aucun `executeQueryAction` côté Studio : c'est le QueryView natif qui
    // déclenche, une seule fois, à son montage.
    expect(src).not.toMatch(/executeQueryAction/);
    expect(src).not.toMatch(/dispatchExecuteAction/);
  });

  test("aucun minuteur de déclenchement n'est ajouté", () => {
    expect(src).not.toMatch(/setTimeout\([^)]*executeQuery/);
  });

  test("le montage est mémoïsé sur `root` (pas de remontage par rendu)", () => {
    // Un nouveau tableau à chaque rendu remonterait les QueryView, donc
    // redéclencherait leur `useEffect` — exactement ce qu'il faut éviter.
    expect(src).toMatch(/\}, \[root\]\);/);
  });
});

// ---------------------------------------------------------------------------
describe("champs de Query acceptés", () => {
  test("la forme relevée sur QueryListComp est reprise", () => {
    for (const f of ["compType", "comp", "name", "triggerType", "datasourceId"]) {
      expect(ALLOWED_QUERY_FIELDS).toContain(f);
    }
  });

  test("aucun champ exécutable isolé n'est accepté sans son type", () => {
    // `comp` est le seul porteur de la configuration ; il est validé par type.
    expect(ALLOWED_QUERY_FIELDS).toContain("comp");
    expect(ALLOWED_QUERY_FIELDS).not.toContain("script");
    expect(ALLOWED_QUERY_FIELDS).not.toContain("sql");
  });
});
