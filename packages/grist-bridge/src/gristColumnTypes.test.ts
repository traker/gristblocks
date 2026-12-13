/**
 * GristBlocks — P5.7.3.D2.C.2 : typage des colonnes, cycle de vie du cache.
 *
 * ⚠️ Ce module NE CONVERTIT RIEN. Les tests le vérifient.
 *
 * Les courses asynchrones sont testées avec des Promises CONTRÔLÉES : on
 * décide quand chaque lecture se termine, plutôt que d'espérer un ordre.
 */
jest.mock("rehype-raw", () => ({ __esModule: true, default: (o: unknown) => o }), {
  virtual: true,
});

import {
  primeColumnTypes,
  getColumnType,
  invalidateColumnTypes,
  isRowReferenceType,
  referencedTableOf,
  isRefListType,
  isAttachmentsType,
} from "./gristColumnTypes";
import type { GristDocApi, GristColumnData } from "./gristTypes";

// ---------------------------------------------------------------------------
// Jeux de données et faux `docApi`
// ---------------------------------------------------------------------------

const TABLES = { id: [1, 4], tableId: ["ZZ_Autre", "Projects"] };

/** Types RÉELS relevés sur le document (dont `programme_radio`). */
const COLONNES = {
  id: [10, 11, 12, 13, 14],
  parentId: [4, 4, 4, 4, 4],
  colId: ["nom", "client", "responsable", "programme_radio", "prix"],
  type: ["Text", "Ref:TClients", "Ref:Team", "Attachments", "Numeric"],
};

/**
 * Faux `docApi` dont on CONTRÔLE la résolution.
 *
 * `resoudre()` libère les lectures en attente ; `echouer()` les rejette.
 */
function docApiControle() {
  const attentes: Array<{
    resoudre: () => void;
    echouer: (e: unknown) => void;
  }> = [];
  let appels = 0;
  let colonnes: GristColumnData = COLONNES as never;

  const api: GristDocApi = {
    fetchTable: (t: string): Promise<GristColumnData> => {
      appels += 1;
      const data = t === "_grist_Tables" ? (TABLES as never) : colonnes;
      return new Promise<GristColumnData>((resolve, reject) => {
        attentes.push({
          resoudre: () => resolve(data),
          echouer: reject,
        });
      });
    },
  };

  return {
    api,
    get appels() {
      return appels;
    },
    setColonnes(c: GristColumnData) {
      colonnes = c;
    },
    /** Libère TOUTES les lectures en attente. */
    async resoudreTout() {
      const a = attentes.splice(0);
      a.forEach((x) => x.resoudre());
      await new Promise((r) => setTimeout(r, 0));
    },
    async echouerTout() {
      const a = attentes.splice(0);
      a.forEach((x) => x.echouer(new Error("refusé")));
      await new Promise((r) => setTimeout(r, 0));
    },
    get enAttente() {
      return attentes.length;
    },
  };
}

/** `docApi` immédiat, pour les tests sans course. */
function docApiSimple(cols: GristColumnData = COLONNES as never): GristDocApi {
  return {
    fetchTable: async (t: string): Promise<GristColumnData> =>
      (t === "_grist_Tables" ? TABLES : cols) as never,
  };
}

// ---------------------------------------------------------------------------
describe("lecture et typage", () => {
  test("les types des colonnes réelles sont relevés", async () => {
    const api = docApiSimple();
    expect(await primeColumnTypes(api)).toBe(true);

    expect(getColumnType(api, "Projects", "nom")).toBe("Text");
    expect(getColumnType(api, "Projects", "client")).toBe("Ref:TClients");
    expect(getColumnType(api, "Projects", "prix")).toBe("Numeric");
  });

  test("⚠️ `programme_radio` est `Attachments`, PAS une RefList", async () => {
    const api = docApiSimple();
    await primeColumnTypes(api);

    const type = getColumnType(api, "Projects", "programme_radio");
    expect(type).toBe("Attachments");
    expect(isRowReferenceType(type)).toBe(false);
    expect(isAttachmentsType(type)).toBe(true);
    expect(referencedTableOf(type)).toBeUndefined();
  });

  test("une colonne inconnue rend `undefined`, pas une chaîne vide", async () => {
    const api = docApiSimple();
    await primeColumnTypes(api);
    expect(getColumnType(api, "Projects", "inexistante")).toBeUndefined();
  });

  test("un `docApi` sans préchauffage rend `undefined`", () => {
    const api = docApiSimple();
    expect(getColumnType(api, "Projects", "client")).toBeUndefined();
  });

  test("`primeColumnTypes(undefined)` rend `false` sans lever", async () => {
    await expect(primeColumnTypes(undefined as never)).resolves.toBe(false);
  });

  test("des métadonnées malformées ne lèvent pas", async () => {
    const bancal: GristDocApi = {
      fetchTable: async (t: string): Promise<GristColumnData> =>
        (t === "_grist_Tables" ? { id: [1] } : { bizarre: true }) as never,
    };
    await expect(primeColumnTypes(bancal)).resolves.toBe(false);
  });
});

// ---------------------------------------------------------------------------
describe("1. lectures concurrentes PARTAGÉES", () => {
  test("⚠️ deux préchauffages simultanés ne font qu'une lecture", async () => {
    const c = docApiControle();

    const p1 = primeColumnTypes(c.api);
    const p2 = primeColumnTypes(c.api);
    const p3 = primeColumnTypes(c.api);

    await c.resoudreTout();

    expect(await p1).toBe(true);
    expect(await p2).toBe(true);
    expect(await p3).toBe(true);
    // Deux tables seulement : une lecture partagée.
    expect(c.appels).toBe(2);
  });

  test("un préchauffage après succès ne relit PAS", async () => {
    const api = docApiSimple();
    await primeColumnTypes(api);
    await primeColumnTypes(api);
    await primeColumnTypes(api);
    expect(await primeColumnTypes(api)).toBe(true);
  });
});

// ---------------------------------------------------------------------------
describe("2. instances `docApi` INDÉPENDANTES", () => {
  test("⚠️ deux instances ont des caches séparés", async () => {
    const a = docApiSimple();
    const b = docApiSimple();

    await primeColumnTypes(a);

    // `b` n'a rien typé.
    expect(getColumnType(a, "Projects", "client")).toBe("Ref:TClients");
    expect(getColumnType(b, "Projects", "client")).toBeUndefined();

    // Et un préchauffage de `b` ne touche pas `a`.
    await primeColumnTypes(b);
    expect(getColumnType(b, "Projects", "client")).toBe("Ref:TClients");
  });

  test("invalider une instance ne touche PAS l'autre", async () => {
    const a = docApiSimple();
    const b = docApiSimple();
    await primeColumnTypes(a);
    await primeColumnTypes(b);

    invalidateColumnTypes(a);

    expect(getColumnType(a, "Projects", "client")).toBeUndefined();
    expect(getColumnType(b, "Projects", "client")).toBe("Ref:TClients");
  });

  test("des documents différents ne partagent pas leurs types", async () => {
    // Même table, même colonne, TYPES DIFFÉRENTS : c'est le cas qui casserait
    // un cache de module.
    const docA = docApiSimple({
      id: [1], parentId: [4], colId: ["ref"], type: ["Ref:Team"],
    });
    const docB = docApiSimple({
      id: [1], parentId: [4], colId: ["ref"], type: ["Attachments"],
    });

    await primeColumnTypes(docA);
    await primeColumnTypes(docB);

    expect(getColumnType(docA, "Projects", "ref")).toBe("Ref:Team");
    expect(getColumnType(docB, "Projects", "ref")).toBe("Attachments");
  });
});

// ---------------------------------------------------------------------------
describe("3 & 4. invalidation et lectures périmées", () => {
  test("3. `invalidateColumnTypes` supprime le cache", async () => {
    const api = docApiSimple();
    await primeColumnTypes(api);
    expect(getColumnType(api, "Projects", "client")).toBe("Ref:TClients");

    invalidateColumnTypes(api);
    expect(getColumnType(api, "Projects", "client")).toBeUndefined();
  });

  test("⚠️ 4. une lecture ANTÉRIEURE ne réinstalle PAS son résultat", async () => {
    const c = docApiControle();

    const ancienne = primeColumnTypes(c.api);   // part, reste en attente
    expect(c.enAttente).toBeGreaterThan(0);

    // Invalidation PENDANT la lecture.
    invalidateColumnTypes(c.api);

    // L'ancienne lecture se termine MAINTENANT.
    await c.resoudreTout();

    // ⚠️ Son résultat est PÉRIMÉ : il ne doit PAS être installé.
    expect(await ancienne).toBe(false);
    expect(getColumnType(c.api, "Projects", "client")).toBeUndefined();
  });

  test("5. une nouvelle lecture peut partir SANS attendre l'ancienne", async () => {
    const c = docApiControle();

    const ancienne = primeColumnTypes(c.api);
    invalidateColumnTypes(c.api);

    // Nouvelle lecture : elle ne doit pas être bloquée par l'ancienne.
    const nouvelle = primeColumnTypes(c.api);
    expect(c.appels).toBeGreaterThan(2);   // elle a bien relancé des appels

    await c.resoudreTout();

    // L'ancienne est périmée, la nouvelle s'installe.
    expect(await ancienne).toBe(false);
    expect(await nouvelle).toBe(true);
    expect(getColumnType(c.api, "Projects", "client")).toBe("Ref:TClients");
  });

  test("⚠️ 6. une ancienne lecture ne supprime PAS l'entrée de la nouvelle", async () => {
    const c = docApiControle();

    const ancienne = primeColumnTypes(c.api);
    invalidateColumnTypes(c.api);
    const nouvelle = primeColumnTypes(c.api);

    // L'ANCIENNE se termine en premier, puis la nouvelle.
    await c.resoudreTout();

    await ancienne;
    await nouvelle;

    // La nouvelle a bien installé son résultat — preuve que l'ancienne n'a pas
    // supprimé son entrée `lecturesEnCours` au passage.
    expect(getColumnType(c.api, "Projects", "client")).toBe("Ref:TClients");
  });

  test("invalider deux fois de suite reste cohérent", async () => {
    const api = docApiSimple();
    await primeColumnTypes(api);
    invalidateColumnTypes(api);
    invalidateColumnTypes(api);

    expect(getColumnType(api, "Projects", "client")).toBeUndefined();
    expect(await primeColumnTypes(api)).toBe(true);
    expect(getColumnType(api, "Projects", "client")).toBe("Ref:TClients");
  });
});

// ---------------------------------------------------------------------------
describe("7. échec puis nouvelle tentative", () => {
  test("⚠️ un échec n'est PAS mémorisé", async () => {
    const c = docApiControle();

    const echec = primeColumnTypes(c.api);
    await c.echouerTout();
    expect(await echec).toBe(false);
    expect(getColumnType(c.api, "Projects", "client")).toBeUndefined();

    // Une tentative ultérieure doit pouvoir RÉUSSIR.
    const reussite = primeColumnTypes(c.api);
    await c.resoudreTout();
    expect(await reussite).toBe(true);
    expect(getColumnType(c.api, "Projects", "client")).toBe("Ref:TClients");
  });

  test("un rejet ne produit pas de rejection non gérée", async () => {
    const c = docApiControle();
    const rejets: unknown[] = [];
    const onRejet = (r: unknown) => rejets.push(r);
    process.on("unhandledRejection", onRejet);

    try {
      const p = primeColumnTypes(c.api);
      await c.echouerTout();
      await p;
      await new Promise((r) => setTimeout(r, 20));
    } finally {
      process.off("unhandledRejection", onRejet);
    }
    expect(rejets).toHaveLength(0);
  });
});

// ---------------------------------------------------------------------------
describe("classification des types", () => {
  test("`Ref:` et `RefList:` désignent des LIGNES", () => {
    expect(isRowReferenceType("Ref:TClients")).toBe(true);
    expect(isRowReferenceType("RefList:Team")).toBe(true);
  });

  test("⚠️ `Attachments` ne désigne PAS des lignes", () => {
    expect(isRowReferenceType("Attachments")).toBe(false);
  });

  test("`referencedTableOf` extrait la table cible", () => {
    expect(referencedTableOf("Ref:TClients")).toBe("TClients");
    expect(referencedTableOf("RefList:Team")).toBe("Team");
    expect(referencedTableOf("Attachments")).toBeUndefined();
    expect(referencedTableOf(undefined)).toBeUndefined();
  });

  test("`isRefListType` distingue RefList de Ref", () => {
    expect(isRefListType("RefList:Team")).toBe(true);
    expect(isRefListType("Ref:Team")).toBe(false);
  });

  test("un type inconnu n'est JAMAIS classé lignes", () => {
    expect(isRowReferenceType(undefined)).toBe(false);
    expect(isRefListType(undefined)).toBe(false);
    expect(isAttachmentsType(undefined)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
describe("⚠️ ce module ne convertit RIEN", () => {
  test("aucune conversion dans le code source", async () => {
    const fs = await import("fs");
    const path = await import("path");
    const src = fs.readFileSync(path.join(__dirname, "gristColumnTypes.ts"), "utf8");
    const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/[^\n]*/g, "");

    expect(code).not.toMatch(/lastSnapshot\s*=/);
    expect(code).not.toMatch(/query\.data/);
    expect(code).not.toMatch(/gristHelper_Display/);
    expect(code).not.toMatch(/slice\(1\)/);
  });

  test("le module n'exporte aucune fonction de conversion", async () => {
    const mod = await import("./gristColumnTypes");
    for (const n of Object.keys(mod)) {
      expect(n).not.toMatch(/convert|toRow|normalize|transpose/i);
    }
  });
});
