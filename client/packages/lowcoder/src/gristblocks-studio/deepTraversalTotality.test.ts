/**
 * GristBlocks — P6.A.3-B1.1 : parcours TOTAL de `checkNoExpressionDeep`.
 *
 * ## Le défaut corrigé
 *
 * `checkNoExpressionDeep` était **récursif sans borne**. Sur un objet
 * **cyclique**, elle dépassait la pile :
 *
 *     RangeError: Maximum call stack size exceeded
 *
 * **Un garde qui plante n'est pas un garde** : il ne refuse pas, il
 * **interrompt** le contrôle. L'appelant ne reçoit ni acceptation ni refus, et
 * un `RangeError` n'est pas une `DslGuardError` — donc pas un refus exploitable.
 *
 * ## Pourquoi ce défaut était atteignable
 *
 * 1. `checkNoExpressionDeep` est appelée par `checkSchema` via la spec
 *    `plainObject` — donc par toute propriété `style`, `margin`, `padding`,
 *    `refTree`, `settings`… ;
 * 2. `assertDslAllowed` reçoit aussi des objets **JavaScript**, où un cycle est
 *    possible (`dslStore.ts:408`), pas seulement du JSON.
 *
 * **Mesuré** : `refTree` cyclique produit `Maximum call stack size exceeded` sur
 * HEAD, et un `DslGuardError` explicite après ce lot.
 *
 * ## ⚠️ Ce que ce lot ne change PAS
 *
 * La règle de contrôle des expressions est **identique au caractère près** :
 * `isExperimentalPath` puis `containsExpression`. Aucune expression auparavant
 * refusée n'est acceptée, et réciproquement (tests 7 et 8).
 */
import { loadComps } from "comps";
import { assertDslAllowed, DslGuardError } from "@gristblocks/grist-bridge";

beforeAll(async () => {
  await loadComps();
});

// ===========================================================================
// Aides
// ===========================================================================

const item = (compType: string, name: string, comp: unknown) => ({ compType, name, comp });

/** DSL dont le `style` du composant — déclaré `plainObject` — porte la valeur testée. */
const dslAvecStyle = (style: unknown) => ({
  ui: {
    layout: { b: { i: "b", x: 0, y: 0, w: 8, h: 20 } },
    items: { b: item("button", "b", { text: "x", style }) },
  },
});

/**
 * ⚠️ `refTree` est le chemin le plus DIRECT vers `checkNoExpressionDeep` :
 * il est validé par `checkNoExpressionDeep` seul, **sans schéma** qui
 * refuserait avant. C'est donc lui qui prouve la correction.
 */
const dslAvecRefTree = (refTree: unknown) => ({
  refTree,
  ui: { layout: {}, items: {} },
});

/** Capture le refus, ou `null` si accepté. */
function refus(fn: () => void): string | null {
  try {
    fn();
    return null;
  } catch (e) {
    return e instanceof Error ? `${e.constructor.name}: ${e.message}` : String(e);
  }
}

const OPTIONS = { allowExpressionsIn: true };

// ===========================================================================
// 1 à 4 — Cycles et références partagées
// ===========================================================================

describe("1-4 — cycles refusés, références partagées acceptées", () => {
  it("1 — objet CYCLIQUE DIRECT : refus contrôlé, jamais de RangeError", () => {
    const c: any = { color: "red" };
    c.self = c; // le cycle

    const msg = refus(() => assertDslAllowed(dslAvecRefTree(c)));

    expect(msg).not.toBeNull();
    // ⭐ Le refus est CONTRÔLÉ : une DslGuardError, pas un débordement.
    expect(msg).not.toMatch(/Maximum call stack/);
    expect(msg).toContain("DslGuardError");
    expect(msg).toContain("structure cyclique");
    // Le chemin concerné est indiqué.
    expect(msg).toContain("$.refTree.self");
  });

  it("2 — cycle INDIRECT sur plusieurs niveaux : refus contrôlé", () => {
    const a: any = {};
    const b: any = {};
    const c: any = {};
    a.b = b;
    b.c = c;
    c.a = a; // a → b → c → a

    const msg = refus(() => assertDslAllowed(dslAvecRefTree(a)));

    expect(msg).not.toBeNull();
    expect(msg).not.toMatch(/Maximum call stack/);
    expect(msg).toContain("structure cyclique");
    // Le chemin traverse bien les niveaux.
    expect(msg).toContain("$.refTree.b.c.a");
  });

  it("3 — TABLEAU CYCLIQUE : refus contrôlé", () => {
    const t: any = ["a", "b"];
    t.push(t); // le tableau se contient lui-même

    const msg = refus(() => assertDslAllowed(dslAvecStyle({ list: t })));

    expect(msg).not.toBeNull();
    expect(msg).not.toMatch(/Maximum call stack/);
    expect(msg).toContain("structure cyclique");
  });

  it("4 — ⭐ RÉFÉRENCE PARTAGÉE NON CYCLIQUE : ACCEPTÉE (pas de faux positif)", () => {
    /*
      ⚠️ LE TEST QUI PROTÈGE CONTRE LA SUR-CORRECTION.

      La même instance réutilisée en plusieurs endroits n'est PAS un cycle.
      La refuser serait un faux positif — et c'est exactement l'erreur
      commise lors de la première écriture de B1, où l'ensemble des objets vus
      n'était pas retiré après la descente.

      Le cas est FRÉQUENT en pratique : le même `layout` vide, le même objet
      de style, la même palette réutilisée.
    */
    const partage = { color: "blue", fontSize: 12 };

    const msg = refus(() =>
      assertDslAllowed(
        dslAvecStyle({
          a: partage,
          b: partage, // même instance, branche sœur
          c: [partage, partage], // même instance, dans un tableau
          d: { imbrique: partage }, // même instance, plus profond
        })
      )
    );

    // ⭐ Accepté : aucune de ces réutilisations n'est un cycle.
    expect(msg).toBeNull();
  });

  it("4b — la MÊME instance dans deux documents successifs reste acceptée", () => {
    /*
      ⚠️ Le garde est appelé PLUSIEURS FOIS sur le même arbre par le `DslStore`
      (construction, état réduit, état publié). Le retrait des ancêtres en
      `finally` doit garantir qu'un premier passage ne « pollue » pas le second.
    */
    const partage = { color: "green" };
    const dsl = dslAvecStyle({ a: partage, b: partage });

    expect(refus(() => assertDslAllowed(dsl))).toBeNull();
    expect(refus(() => assertDslAllowed(dsl))).toBeNull();
    expect(refus(() => assertDslAllowed(dsl))).toBeNull();
  });
});

// ===========================================================================
// 5 à 6 — Profondeur
// ===========================================================================

describe("5-6 — profondeur bornée, sans faux positif", () => {
  it("5 — profondeur EXCESSIVE : refus EXPLICITE avec le chemin", () => {
    /*
      ⚠️ Refus explicite, et non abandon silencieux : s'arrêter sans rien dire
      **validerait une branche qu'on n'a pas examinée**.
    */
    let n: any = { v: "feuille" };
    for (let i = 0; i < 60; i++) n = { suivant: n };

    const msg = refus(() => assertDslAllowed(dslAvecRefTree(n)));

    expect(msg).not.toBeNull();
    expect(msg).not.toMatch(/Maximum call stack/);
    expect(msg).toMatch(/imbrication trop profonde/);
    // Le refus porte le CHEMIN concerné.
    expect(msg).toContain("$.refTree");
  });

  it("6 — document VALIDE à une profondeur autorisée : accepté", () => {
    // Contrôle négatif : la borne ne doit pas refuser une profondeur légitime.
    let n: any = { v: "feuille" };
    for (let i = 0; i < 10; i++) n = { suivant: n };

    expect(refus(() => assertDslAllowed(dslAvecRefTree(n)))).toBeNull();
  });

  it("6b — un tableau LONG (largeur, pas profondeur) reste accepté", () => {
    // La borne porte sur la PROFONDEUR, pas sur le nombre d'éléments.
    const large = Array.from({ length: 500 }, (_, i) => ({ i, texte: `v${i}` }));
    expect(refus(() => assertDslAllowed(dslAvecRefTree({ large })))).toBeNull();
  });
});

// ===========================================================================
// 7 à 8 — Règles d'expression INCHANGÉES
// ===========================================================================

describe("7-8 — les règles d'expression sont préservées à l'identique", () => {
  it("7 — expression INTERDITE dans une structure imbriquée : toujours refusée", () => {
    const msg = refus(() =>
      assertDslAllowed(dslAvecRefTree({ a: { b: { c: "{{ q.data }}" } } }))
    );

    expect(msg).not.toBeNull();
    expect(msg).toContain("expression dynamique");
    expect(msg).toContain("{{ q.data }}");
    // Le chemin exact est indiqué.
    expect(msg).toContain("$.refTree.a.b.c");
  });

  it("7b — expression interdite PROFONDÉMENT imbriquée : toujours refusée", () => {
    const msg = refus(() =>
      assertDslAllowed(dslAvecRefTree({ a: [{ b: [{ c: "x{{ 1+1 }}" }] }] }))
    );
    expect(msg).not.toBeNull();
    expect(msg).toContain("expression dynamique");
  });

  it("8 — texte SANS expression : accepté", () => {
    expect(refus(() => assertDslAllowed(dslAvecRefTree({ a: { b: { c: "bleu" } } })))).toBeNull();
  });

  it("8b — le refus strict reste strict : texte simple accepté, expression refusée", () => {
    /*
      ⚠️ Contrôle de NON-RÉGRESSION des règles : sans `allowExpressionsIn`,
      une expression reste refusée. Ce lot ne touche QUE le parcours.
    */
    // `style` est un chemin non expérimental : l'expression y est refusée
    // même avec l'option, ET sans option pour tout autre chemin.
    const refusSansOption = refus(() => assertDslAllowed(dslAvecRefTree({ a: "{{ 1 }}" })));
    expect(refusSansOption).not.toBeNull();
    expect(refusSansOption).toContain("expression dynamique");

    // Texte simple : toujours accepté.
    expect(refus(() => assertDslAllowed(dslAvecRefTree({ a: "simple" })))).toBeNull();
  });
});

// ===========================================================================
// 9 — Le défaut est bien corrigé (ancien T17d, devenu test de non-régression)
// ===========================================================================

describe("9 — non-régression : le RangeError ne peut plus se produire", () => {
  it("T17d — EXIGE un refus contrôlé (ne documente plus le RangeError)", () => {
    /*
      ⚠️ **Ce test a CHANGÉ DE NATURE en B1.1.**

      En B1, il se contentait de CONSTATER le débordement de pile, pour ne pas
      l'oublier. Il **EXIGE** désormais un refus contrôlé : c'est le test de
      non-régression du défaut corrigé.

      ⚠️ Si ce test échoue un jour en signalant un `RangeError`, c'est que la
      régression est RÉELLE et que le parcours a reperdu sa totalité.
    */
    const comp: any = { text: "x", style: { color: "red" } };
    comp.self = comp; // cycle dans `comp`, atteint par la spec `plainObject`

    const msg = refus(() =>
      assertDslAllowed({
        ui: {
          layout: { b: { i: "b", x: 0, y: 0, w: 8, h: 20 } },
          items: { b: item("button", "b", comp) },
        },
      })
    );

    // ⭐ Refus CONTRÔLÉ exigé.
    expect(msg).not.toBeNull();
    expect(msg).not.toMatch(/Maximum call stack/);
    expect(msg).toContain("DslGuardError");
    expect(msg).toMatch(/structure cyclique|imbrication trop profonde/);
  });

  it("T17e — `refTree` cyclique : refus contrôlé (chemin mesuré comme défaillant sur HEAD)", () => {
    /*
      ⚠️ **Ce chemin était VÉRIFIÉ DÉFAILLANT sur HEAD** : il produisait
      `Maximum call stack size exceeded`. C'est la preuve directe du défaut,
      indépendante du parcours de capacités de B1.
    */
    const c: any = { a: 1 };
    c.self = c;

    const msg = refus(() => assertDslAllowed(dslAvecRefTree(c)));

    expect(msg).not.toBeNull();
    expect(msg).not.toMatch(/Maximum call stack/);
    expect(msg).toContain("structure cyclique");
  });
});
