/**
 * GristBlocks — P7.17 : options de widget Grist (par vue).
 */
import {
  VIEW_INTERFACE_KEY,
  isViewOptionsAvailable,
  readViewInterfaceId,
  saveViewInterfaceId,
} from "./viewOptions";

describe("viewOptions", () => {
  const w = window as unknown as { grist?: unknown };
  afterEach(() => {
    delete w.grist;
  });

  test("absent hors Grist : lecture null, écriture false", async () => {
    delete w.grist;
    expect(isViewOptionsAvailable()).toBe(false);
    await expect(readViewInterfaceId()).resolves.toBeNull();
    await expect(saveViewInterfaceId(3)).resolves.toBe(false);
  });

  test("lecture d'un identifiant valide", async () => {
    w.grist = { getOption: async () => 4, setOption: async () => undefined };
    expect(isViewOptionsAvailable()).toBe(true);
    await expect(readViewInterfaceId()).resolves.toBe(4);
  });

  test("valeur invalide ou erreur : null", async () => {
    w.grist = { getOption: async () => "n/a", setOption: async () => undefined };
    await expect(readViewInterfaceId()).resolves.toBeNull();
    w.grist = {
      getOption: async () => {
        throw new Error("refus");
      },
      setOption: async () => undefined,
    };
    await expect(readViewInterfaceId()).resolves.toBeNull();
  });

  test("écriture : clé et valeur transmises", async () => {
    const calls: Array<[string, unknown]> = [];
    w.grist = {
      getOption: async () => null,
      setOption: async (key: string, value: unknown) => {
        calls.push([key, value]);
      },
    };
    await expect(saveViewInterfaceId(7)).resolves.toBe(true);
    expect(calls).toEqual([[VIEW_INTERFACE_KEY, 7]]);
  });
});
