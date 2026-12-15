/**
 * GristBlocks — P8 : pont des noms de règles.
 *
 * Le point qui compte : la liste est **live** (relue à chaque appel) et un
 * fournisseur défaillant ne casse pas l'inspecteur.
 */
import { __resetRuleNamesForTests, getRuleNames, setRuleNames, subscribeRuleNames } from "./ruleBridge";

afterEach(() => __resetRuleNamesForTests());

describe("ruleBridge", () => {
  test("sans publication : liste vide", () => {
    expect(getRuleNames()).toEqual([]);
  });

  test("rend les noms publiés", () => {
    setRuleNames(["saveProject", "createProject"]);
    expect(getRuleNames()).toEqual(["saveProject", "createProject"]);
  });

  test("⭐ identité STABLE entre deux lectures (exigence de useSyncExternalStore)", () => {
    setRuleNames(["a"]);
    expect(getRuleNames()).toBe(getRuleNames());
  });

  test("⭐ les abonnés sont notifiés à chaque publication", () => {
    const appels: number[] = [];
    const off = subscribeRuleNames(() => appels.push(1));

    setRuleNames(["a"]);
    setRuleNames(["a", "b"]);

    expect(appels).toHaveLength(2);
    off();
    setRuleNames(["c"]);
    expect(appels).toHaveLength(2);
  });

  test("un abonné qui lève n'empêche pas les autres", () => {
    const vus: string[] = [];
    const off1 = subscribeRuleNames(() => {
      throw new Error("abonné cassé");
    });
    const off2 = subscribeRuleNames(() => vus.push("ok"));

    setRuleNames(["a"]);

    expect(vus).toEqual(["ok"]);
    off1();
    off2();
  });

  test("un tableau vide publié reste une liste vide", () => {
    setRuleNames([]);
    expect(getRuleNames()).toEqual([]);
  });
});
