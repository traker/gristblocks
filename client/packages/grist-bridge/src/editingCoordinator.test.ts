/**
 * GristBlocks Studio — tests du coordinateur d'édition (D3.1).
 *
 * ⚠️ Les promesses sont testées avec un différé RÉEL (résolution contrôlée
 * manuellement), jamais avec un mock synchrone : le bug visé par cette étape
 * vient précisément du fait que `dispatch` n'est pas immédiat
 * (`promiseUtils.ts:47`).
 */
import { EditingCoordinator, type ConflictDiagnostic } from "./editingCoordinator";

// ---------------------------------------------------------------------------
// Utilitaires : différés contrôlés
// ---------------------------------------------------------------------------

type Deferred<T> = {
  promise: Promise<T>;
  resolve: (v: T) => void;
  reject: (e: unknown) => void;
  settled: () => boolean;
};

function deferred<T = void>(): Deferred<T> {
  let resolve!: (v: T) => void;
  let reject!: (e: unknown) => void;
  let done = false;
  const promise = new Promise<T>((res, rej) => {
    resolve = (v) => {
      done = true;
      res(v);
    };
    reject = (e) => {
      done = true;
      rej(e);
    };
  });
  return { promise, resolve, reject, settled: () => done };
}

const flushMicrotasks = () => new Promise((r) => setTimeout(r, 0));

// ---------------------------------------------------------------------------
describe("EditingCoordinator — hors édition", () => {
  test("A → B met immédiatement l'Input à jour", () => {
    const applied: Array<[string, string]> = [];
    const c = new EditingCoordinator({ apply: (n, d) => applied.push([n, d]) });

    c.applyResolved("input1", "A", "Convoyeur A-12");
    c.applyResolved("input1", "B", "Convoyeur B-07");

    expect(applied).toEqual([
      ["input1", "Convoyeur A-12"],
      ["input1", "Convoyeur B-07"],
    ]);
  });

  test("une référence invalide applique une chaîne VIDE", () => {
    const applied: string[] = [];
    const c = new EditingCoordinator({ apply: (_n, d) => applied.push(d) });

    c.applyResolved("input1", "A", "Convoyeur A-12");
    c.applyResolved("input1", "A", ""); // résolution refusée

    expect(applied).toEqual(["Convoyeur A-12", ""]);
  });
});

// ---------------------------------------------------------------------------
describe("EditingCoordinator — pendant l'édition", () => {
  test("B arrivant pendant la saisie de A n'est PAS appliqué", () => {
    const applied: string[] = [];
    let currentRecord = "A";
    const c = new EditingCoordinator({ apply: (_n, d) => applied.push(d) });

    c.onEditing(() => currentRecord)("input1", true);
    expect(c.isEditing("input1")).toBe(true);

    currentRecord = "B";
    c.applyResolved("input1", "B", "Convoyeur B-07");

    // Rien n'a été écrit : la saisie est protégée.
    expect(applied).toEqual([]);
  });

  test("la dernière valeur en attente remplace la précédente", () => {
    const applied: string[] = [];
    let currentRecord = "A";
    const c = new EditingCoordinator({ apply: (_n, d) => applied.push(d) });
    const onEdit = c.onEditing(() => currentRecord);

    onEdit("input1", true);
    c.applyResolved("input1", "B", "valeur B1");
    c.applyResolved("input1", "C", "valeur C");

    currentRecord = "C";
    onEdit("input1", false);

    // Seule la dernière survit.
    expect(applied).toEqual(["valeur C"]);
  });

  test("l'enregistrement d'édition est GELÉ : A→B→A ne change pas le brouillon", () => {
    const applied: string[] = [];
    let currentRecord = "A";
    const c = new EditingCoordinator({ apply: (_n, d) => applied.push(d) });
    const onEdit = c.onEditing(() => currentRecord);

    onEdit("input1", true); // gel sur A
    currentRecord = "B";
    c.applyResolved("input1", "B", "B-07");
    currentRecord = "A"; // retour à A
    c.applyResolved("input1", "A", "A-12");

    currentRecord = "A";
    onEdit("input1", false);

    // La valeur appliquée est celle de A (dernière en attente), pas celle de B.
    expect(applied).toEqual(["A-12"]);
  });
});

// ---------------------------------------------------------------------------
describe("EditingCoordinator — politique P3 et brouillon", () => {
  test("la saisie de A n'est JAMAIS transférée à B", () => {
    const applied: string[] = [];
    let currentRecord = "A";
    const c = new EditingCoordinator({ apply: (_n, d) => applied.push(d) });
    const onEdit = c.onEditing(() => currentRecord);

    onEdit("input1", true);
    c.noteLocalText("Texte saisi sur A"); // brouillon
    currentRecord = "B";
    c.applyResolved("input1", "B", "Convoyeur B-07");
    onEdit("input1", false);

    // ⚠️ POINT CLÉ : la valeur appliquée est celle de B, JAMAIS le brouillon.
    expect(applied).toEqual(["Convoyeur B-07"]);
    expect(applied).not.toContain("Texte saisi sur A");
  });

  test("le brouillon est conservé et associé à A dans le diagnostic", () => {
    const applied: string[] = [];
    let currentRecord = "A";
    const c = new EditingCoordinator({ apply: (_n, d) => applied.push(d) });
    const onEdit = c.onEditing(() => currentRecord);

    onEdit("input1", true);
    c.noteLocalText("Mon brouillon");
    currentRecord = "B";
    c.applyResolved("input1", "B", "Convoyeur B-07");
    onEdit("input1", false);

    const conflict: ConflictDiagnostic | undefined = c.getConflict();
    expect(conflict).toBeDefined();
    expect(conflict?.draftRecord).toBe("A"); // ← associé à A
    expect(conflict?.currentRecord).toBe("B");
    expect(conflict?.draft).toBe("Mon brouillon");
  });

  test("sans changement d'enregistrement, aucun conflit n'est signalé", () => {
    let currentRecord = "A";
    const c = new EditingCoordinator({ apply: () => {} });
    const onEdit = c.onEditing(() => currentRecord);

    onEdit("input1", true);
    c.noteLocalText("Mon brouillon");
    onEdit("input1", false);

    expect(c.getConflict()).toBeUndefined();
  });

  test("le diagnostic se consomme une fois", () => {
    let currentRecord = "A";
    const c = new EditingCoordinator({ apply: () => {} });
    const onEdit = c.onEditing(() => currentRecord);

    onEdit("input1", true);
    c.noteLocalText("brouillon");
    currentRecord = "B";
    c.applyResolved("input1", "B", "B-07");
    onEdit("input1", false);

    expect(c.getConflict()).toBeDefined();
    c.clearConflict();
    expect(c.getConflict()).toBeUndefined();
  });
});

// ---------------------------------------------------------------------------
describe("EditingCoordinator — promesses différées (dispatch non immédiat)", () => {
  test("une résolution lente ne s'applique pas si une plus récente est arrivée", async () => {
    const applied: string[] = [];
    const c = new EditingCoordinator({ apply: (_n, d) => applied.push(d) });

    const slow = deferred<string>();
    const fast = deferred<string>();

    const p1 = c.applyResolvedAsync("input1", "A", () => slow.promise);
    const p2 = c.applyResolvedAsync("input1", "B", () => fast.promise);

    // La plus récente se règle d'abord.
    fast.resolve("B-07");
    await p2;
    expect(applied).toEqual(["B-07"]);

    // La plus ancienne se règle ENSUITE : elle doit être ignorée.
    slow.resolve("A-12");
    await p1;
    expect(applied).toEqual(["B-07"]); // ← non écrasée
  });

  test("une résolution rejetée produit une valeur VIDE, pas un crash", async () => {
    const applied: string[] = [];
    const c = new EditingCoordinator({ apply: (_n, d) => applied.push(d) });

    await c.applyResolvedAsync("input1", "A", () => Promise.reject(new Error("échec")));

    expect(applied).toEqual([""]);
  });

  test("un rejet n'est PAS considéré comme une intégration réussie", async () => {
    const applied: string[] = [];
    const c = new EditingCoordinator({ apply: (_n, d) => applied.push(d) });

    await c.applyResolvedAsync("input1", "A", () => Promise.reject(new Error("échec")));

    // La valeur transmise est vide : l'ancienne valeur ne subsiste pas.
    expect(applied).toEqual([""]);
    expect(applied[0]).toBe("");
  });

  test("le jeton invalide aussi les résolutions en vol au dispose()", async () => {
    const applied: string[] = [];
    const c = new EditingCoordinator({ apply: (_n, d) => applied.push(d) });

    const slow = deferred<string>();
    const p = c.applyResolvedAsync("input1", "A", () => slow.promise);

    c.dispose();
    slow.resolve("valeur tardive");
    await p;

    expect(applied).toEqual([]); // ignorée
  });
});

// ---------------------------------------------------------------------------
describe("EditingCoordinator — démontage et robustesse", () => {
  test("le démontage termine l'édition sans appliquer de valeur", () => {
    const applied: string[] = [];
    let currentRecord = "A";
    const c = new EditingCoordinator({ apply: (_n, d) => applied.push(d) });
    const onEdit = c.onEditing(() => currentRecord);

    onEdit("input1", true);
    currentRecord = "B";
    c.applyResolved("input1", "B", "B-07");

    // Le comp est démonté : le hook émet `false` depuis son cleanup.
    onEdit("input1", false);

    expect(c.isEditing("input1")).toBe(false);
    // B est appliqué (le comp affiché reste cohérent), mais aucune écriture
    // supplémentaire n'est faite sur un comp disparu.
    expect(applied).toEqual(["B-07"]);
    c.dispose("input1");
    expect(applied).toEqual(["B-07"]);
  });

  test("un `false` sans édition préalable est ignoré", () => {
    const applied: string[] = [];
    const c = new EditingCoordinator({ apply: (_n, d) => applied.push(d) });
    const onEdit = c.onEditing(() => "A");

    onEdit("input1", false);

    expect(applied).toEqual([]);
    expect(c.getConflict()).toBeUndefined();
  });

  test("un événement d'édition d'un AUTRE comp n'affecte pas l'édition en cours", () => {
    const applied: string[] = [];
    const c = new EditingCoordinator({ apply: (_n, d) => applied.push(d) });
    const onEdit = c.onEditing(() => "A");

    onEdit("input1", true);
    onEdit("input2", false); // autre comp

    expect(c.isEditing("input1")).toBe(true);
    expect(applied).toEqual([]);
  });

  test("dispose d'un autre comp ne nettoie pas l'édition en cours", () => {
    const c = new EditingCoordinator({ apply: () => {} });
    c.onEditing(() => "A")("input1", true);

    c.dispose("input2");

    expect(c.isEditing("input1")).toBe(true);
  });
});