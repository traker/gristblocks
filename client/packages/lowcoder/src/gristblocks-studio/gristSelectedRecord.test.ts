/**
 * GristBlocks — P7.34 / P8 : source virtuelle `selectedRecord`.
 *
 * ⚠️ P8 — LE TEST CENTRAL : `useGristSelectedRecord` ne doit PAS ouvrir
 * d'abonnement SDK. Le SDK n'offre aucun désabonnement et les abonnements
 * s'empilent : un par montage de composant ferait croître la liste à chaque
 * changement d'interface.
 */
jest.mock("rehype-raw", () => ({ __esModule: true, default: (o: unknown) => o }), {
  virtual: true,
});

import { act, renderHook } from "@testing-library/react";
import {
  SELECTED_RECORD,
  selectedRecordRows,
  useGristSelectedRecord,
} from "./gristSelectedRecord";
import { __resetGristSubscriptionForTests, __selectionConsumerCountForTests } from "@gristblocks/grist-bridge";

type AnyWin = Record<string, unknown>;
const win = () => window as unknown as AnyWin;

/** SDK factice au contrat MESURÉ : `onRecord` rend `undefined`. */
function installFakeSdk() {
  const callbacks: Array<(record: unknown) => void> = [];
  const state = { abonnements: 0 };

  win().grist = {
    onRecords: () => undefined,
    onRecord: (cb: (record: unknown) => void) => {
      state.abonnements += 1;
      callbacks.push(cb);
      return undefined;
    },
  };

  return {
    selecter: (record: unknown) => callbacks.forEach((cb) => cb(record)),
    get abonnements() {
      return state.abonnements;
    },
  };
}

beforeEach(() => {
  __resetGristSubscriptionForTests();
  delete win().grist;
});

afterEach(() => {
  __resetGristSubscriptionForTests();
  delete win().grist;
});

describe("selectedRecordRows", () => {
  test("record → une ligne ; null → aucune", () => {
    expect(selectedRecordRows({ id: 1, nom: "A" })).toEqual([{ id: 1, nom: "A" }]);
    expect(selectedRecordRows(null)).toEqual([]);
  });

  test("identifiant de la source virtuelle", () => {
    expect(SELECTED_RECORD).toBe("selectedRecord");
  });
});

describe("useGristSelectedRecord — pas de fuite d'abonnement (P8)", () => {
  test("UNE seule souscription SDK pour N montages", () => {
    const sdk = installFakeSdk();

    const hooks = Array.from({ length: 5 }, () => renderHook(() => useGristSelectedRecord()));

    // Le point du correctif : 5 composants, UN abonnement.
    expect(sdk.abonnements).toBe(1);
    hooks.forEach((hook) => hook.unmount());
  });

  test("les montages successifs n'empilent pas d'abonnement", () => {
    const sdk = installFakeSdk();

    for (let i = 0; i < 10; i += 1) {
      const hook = renderHook(() => useGristSelectedRecord());
      hook.unmount();
    }

    expect(sdk.abonnements).toBe(1);
  });

  test("le démontage retire le consommateur du registre", () => {
    installFakeSdk();
    const a = renderHook(() => useGristSelectedRecord());
    const b = renderHook(() => useGristSelectedRecord());
    expect(__selectionConsumerCountForTests()).toBe(2);

    a.unmount();
    expect(__selectionConsumerCountForTests()).toBe(1);

    b.unmount();
    expect(__selectionConsumerCountForTests()).toBe(0);
  });

  test("deux composants reçoivent la même sélection", () => {
    const sdk = installFakeSdk();
    const a = renderHook(() => useGristSelectedRecord());
    const b = renderHook(() => useGristSelectedRecord());

    act(() => sdk.selecter({ id: 7, nom: "Maya" }));

    expect(a.result.current).toEqual({ id: 7, nom: "Maya" });
    expect(b.result.current).toEqual({ id: 7, nom: "Maya" });
  });

  test("un composant démonté ne reçoit plus rien, l'autre continue", () => {
    const sdk = installFakeSdk();
    const a = renderHook(() => useGristSelectedRecord());
    const b = renderHook(() => useGristSelectedRecord());

    a.unmount();
    act(() => sdk.selecter({ id: 2, nom: "Leon" }));

    expect(b.result.current).toEqual({ id: 2, nom: "Leon" });
  });

  test("un montage tardif voit la sélection DÉJÀ reçue", () => {
    const sdk = installFakeSdk();
    const first = renderHook(() => useGristSelectedRecord());
    act(() => sdk.selecter({ id: 3, nom: "Sam" }));
    first.unmount();

    // Nouveau composant, après la notification : il ne doit pas attendre.
    const second = renderHook(() => useGristSelectedRecord());
    expect(second.result.current).toEqual({ id: 3, nom: "Sam" });
  });

  test("sans SDK : null, et aucun abonnement tenté", () => {
    const hook = renderHook(() => useGristSelectedRecord());
    expect(hook.result.current).toBeNull();
    // Aucun SDK : rien à compter côté SDK, mais le registre doit rester propre.
    hook.unmount();
    expect(__selectionConsumerCountForTests()).toBe(0);
  });

  test("null normalisé : une sélection effacée devient null", () => {
    const sdk = installFakeSdk();
    const hook = renderHook(() => useGristSelectedRecord());

    act(() => sdk.selecter({ id: 4 }));
    expect(hook.result.current).toEqual({ id: 4 });

    act(() => sdk.selecter(null));
    expect(hook.result.current).toBeNull();
  });
});
