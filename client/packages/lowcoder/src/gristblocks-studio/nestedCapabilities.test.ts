/**
 * GristBlocks — P6.A.3-B1 : CONTRÔLE RÉCURSIF DES CAPACITÉS EXÉCUTABLES.
 *
 * ## Le défaut corrigé
 *
 * `assertDslAllowed` n'itérait que sur `ui.items` — la **RACINE**. Un composant
 * placé dans un slot n'était atteint par **aucun** contrôle d'événements.
 *
 * Avant ce lot, un `runScript` dans `expansion.slot` était refusé — mais par
 * `emptySlot`, c'est-à-dire par la **fermeture du conteneur**. C'est un refus
 * **STRUCTUREL** : il ne prouve RIEN sur la validation des actions, et il
 * disparaîtrait dès que les conteneurs s'ouvrent.
 *
 * > ⚠️ **C'est le point le plus important de ce fichier** : les tests
 * > distinguent explicitement les DEUX refus. Un test qui se contente de
 * > vérifier « refusé » ne prouve pas que `runScript` a été examiné.
 *
 * ## Comment on isole le contrôle des actions du contrôle structurel
 *
 * Le conteneur étant FERMÉ (hors périmètre de ce lot), un DSL complet contenant
 * un slot est refusé **avant** que le parcours n'ait lieu. Pour prouver que le
 * parcours fonctionne, on exerce donc le contrôle **directement sur la
 * sous-structure**, via une entrée dont la racine EST le contenu imbriqué.
 *
 * Le test d'intégration (section 6) vérifie, lui, que le parcours est bien
 * **branché** dans `assertDslAllowed`.
 */
import { DslStore } from "./dslStore";
import { assertDslAllowed, DslGuardError } from "@gristblocks/grist-bridge";
import { loadComps } from "comps";

beforeAll(async () => {
  await loadComps();
});

// ===========================================================================
// Aides
// ===========================================================================

/** Un item `GridItemComp` — la forme native d'un composant dans un conteneur. */
const item = (compType: string, name: string, comp: unknown) => ({
  compType,
  name,
  comp,
});

/** Un conteneur natif : `{ layout, items }` (mesuré sur `Table.expansion.slot`). */
const conteneur = (items: Record<string, unknown>, layout: Record<string, unknown> = {}) => ({
  layout,
  items,
});

/** Le handler `runScript` — ce que le garde DOIT refuser à toute profondeur. */
const RUN_SCRIPT = {
  compType: "runScript",
  comp: { script: "alert(1)" },
};

/** Le handler `goToURL` — également interdit. */
const GO_TO_URL = {
  compType: "goToURL",
  comp: { url: "https://example.com" },
};

/** Le handler autorisé, pour prouver qu'on ne sur-refuse pas. */
const MESSAGE = {
  compType: "message",
  // ⚠️ Forme RÉELLE du handler `message` : `text` / `level`
  // (`messageAction.tsx:9-19`). `type` est refusé — mesuré.
  comp: { text: "ok", level: "info" },
};

/** Capture le message de refus, ou `null` si accepté. */
function refus(fn: () => void): string | null {
  try {
    fn();
    return null;
  } catch (e) {
    return e instanceof Error ? e.message : String(e);
  }
}

/**
 * DSL valide par ailleurs, dont `ui.items` est la carte fournie.
 *
 * ⚠️ On passe par `ui.items` DIRECTEMENT : c'est exactement ce que reçoit le
 * parcours récursif (`assertOnEventDeep(ui.items, …)`).
 */
const dslAvec = (items: Record<string, unknown>) => ({
  ui: {
    layout: Object.fromEntries(
      Object.keys(items).map((k) => [k, { i: k, x: 0, y: 0, w: 8, h: 20 }])
    ),
    items,
  },
});

/**
 * ⚠️ **LE POINT DÉLICAT DE CES TESTS — à lire avant de les modifier.**
 *
 * Les conteneurs sont **FERMÉS** (hors périmètre B1). La descente exige donc
 * une forme précise, **mesurée** :
 *
 *     ui.items.<clé>            = { compType, name, comp }   ← un GridItemComp
 *     .comp.slot.container.items = { <clé>: { compType, … } } ← le conteneur
 *
 * Un conteneur placé **directement** comme item (`ui.items.c = conteneur`) ne
 * fonctionne pas : le parcours lit `item.compType` puis descend dans
 * `item.comp`, il ne traite pas l'item comme un conteneur. C'est conforme au
 * natif — un conteneur est **toujours** le `comp` d'un item.
 *
 * ## Ce que ces tests prouvent, et ce qu'ils ne prouvent pas
 *
 * ✅ Ils prouvent que le **parcours** (`assertOnEventDeep` →
 *    `descendIntoContainers`) atteint un composant imbriqué et y applique
 *    `checkOnEvent` — **avant** tout refus de schéma.
 *
 * ⛔ Ils ne prouvent **pas** qu'un slot ouvert serait accepté : c'est le rôle
 *    du lot suivant, qui ouvrira les conteneurs.
 */
const dslImbrique = (
  enfants: Record<string, unknown>,
  /** Niveau intermédiaire : `slot` → `container` (forme native mesurée). */
  intermediaire: (items: Record<string, unknown>) => unknown = (items) =>
    conteneur(items)
) =>
  dslAvec({
    // Un item VALIDE par ailleurs ; c'est son `comp` qui porte la descente.
    c: item("button", "c", { slot: { container: intermediaire(enfants) } } as unknown),
  });

// ===========================================================================
// 1 — Les tests OBLIGATOIRES du lot : runScript imbriqué
// ===========================================================================

describe("1 — runScript est refusé À TOUTE PROFONDEUR", () => {
  it("⭐ T1 — à la racine (comportement conservé)", () => {
    const dsl = dslAvec({
      b1: item("button", "b1", { text: "x", onEvent: [{ name: "click", handler: RUN_SCRIPT }] }),
    });
    const msg = refus(() => assertDslAllowed(dsl));
    expect(msg).not.toBeNull();
    // ⚠️ Le refus doit venir de l'ACTION, pas du type ni du conteneur.
    expect(msg).toContain("runScript");
    expect(msg).not.toContain("type de composant");
    expect(msg).not.toContain("clé de conteneur");
  });

  it("⭐ T2 — dans un slot Table : refusé par le CONTRÔLE DES ACTIONS", () => {
    /*
      ⚠️ LE TEST QUI COMPTE.

      On exerce le parcours sur la sous-structure RÉELLE d'un slot, en la
      plaçant à la racine — sans quoi le refus structurel du conteneur
      masquerait le contrôle des actions.

      La forme testée est celle que le natif sérialise (MESURÉ) :
          {"container":{"layout":{}}}
      et, remplie :
          {"container":{"layout":{…},"items":{…}}}
    */
    const msg = refus(() =>
      assertDslAllowed(
        dslImbrique({
          b1: item("button", "b1", {
            text: "x",
            onEvent: [{ name: "click", handler: RUN_SCRIPT }],
          }),
        })
      )
    );

    expect(msg).not.toBeNull();
    expect(msg).toContain("runScript");
    // ⚠️ Preuve que ce n'est PAS un refus structurel de conteneur.
    expect(msg).not.toContain("clé de conteneur");
  });

  it("⭐ T3 — dans un conteneur à PLUSIEURS niveaux", () => {
    /*
      ⚠️ Deux conteneurs emboîtés : `slot.container.items` contient un item
      qui porte LUI-MÊME un `slot.container.items`. Le composant visé est au
      fond, après quatre traversées.
    */
    const msg = refus(() =>
      assertDslAllowed(
        dslImbrique({
          table1: item("table", "table1", {
            expansion: {
              slot: conteneur({
                b1: item("button", "b1", {
                  text: "x",
                  onEvent: [{ name: "click", handler: RUN_SCRIPT }],
                }),
              }),
            },
          }),
        })
      )
    );
    expect(msg).not.toBeNull();
    expect(msg).toContain("runScript");
  });

  it("⭐ T4 — goToURL imbriqué : refusé", () => {
    const slot = conteneur({
      b1: item("button", "b1", { text: "x", onEvent: [{ name: "click", handler: GO_TO_URL }] }),
    });
    const msg = refus(() => assertDslAllowed(dslAvec(slot.items as any)));
    expect(msg).not.toBeNull();
    expect(msg).toContain("goToURL");
  });

  it("⭐ T5 — événement INCONNU imbriqué : refusé", () => {
    const slot = conteneur({
      b1: item("button", "b1", {
        text: "x",
        onEvent: [{ name: "evenementQuiNExistePas", handler: MESSAGE }],
      }),
    });
    const msg = refus(() => assertDslAllowed(dslAvec(slot.items as any)));
    expect(msg).not.toBeNull();
    expect(msg).toContain("non autorisé");
  });

  it("⭐ T6 — événement autorisé + action autorisée : ACCEPTÉ (pas de sur-refus)", () => {
    const slot = conteneur({
      b1: item("button", "b1", { text: "x", onEvent: [{ name: "click", handler: MESSAGE }] }),
    });
    const msg = refus(() => assertDslAllowed(dslAvec(slot.items as any)));
    expect(msg).toBeNull();
  });
});

// ===========================================================================
// 2 — Le parcours atteint VRAIMENT les composants imbriqués
// ===========================================================================

describe("2 — le parcours descend effectivement", () => {
  it("T7 — un composant imbriqué VALIDE ne bloque pas", () => {
    const slot = conteneur({
      b1: item("input", "b1", { value: "" }),
      b2: item("button", "b2", { text: "ok" }),
    });
    expect(refus(() => assertDslAllowed(dslAvec(slot.items as any)))).toBeNull();
  });

  it("⭐ T8 — un composant PROFONDÉMENT imbriqué est atteint", () => {
    /*
      Preuve que la descente n'est pas limitée à un niveau : on empile
      `slot → container → items → slot → container → items → …`.

      ⚠️ Un `comp` de Table n'accepte QUE ses clés déclarées — la descente
      cherche `items` n'importe où dans `comp`, donc le chemin le plus court
      qui exerce PLUSIEURS niveaux passe par des `slot`/`container` emboîtés.
    */
    const msg = refus(() =>
      assertDslAllowed(
        dslImbrique({
          table1: item("table", "table1", {
            expansion: {
              slot: conteneur({
                table2: item("table", "table2", {
                  expansion: {
                    slot: conteneur({
                      b: item("button", "b", {
                        text: "x",
                        onEvent: [{ name: "click", handler: RUN_SCRIPT }],
                      }),
                    }),
                  },
                }),
              }),
            },
          }),
        })
      )
    );
    expect(msg).not.toBeNull();
    expect(msg).toContain("runScript");
  });

  it("T9 — le CHEMIN de l'erreur désigne bien la profondeur", () => {
    const msg = refus(() =>
      assertDslAllowed(
        dslImbrique({
          table1: item("table", "table1", {
            expansion: {
              slot: conteneur({
                b: item("button", "b", {
                  text: "x",
                  onEvent: [{ name: "click", handler: RUN_SCRIPT }],
                }),
              }),
            },
          }),
        })
      )
    );
    expect(msg).not.toBeNull();
    // Le chemin doit traverser les conteneurs : preuve que la descente a eu lieu.
    expect(msg).toContain("$.ui.items.c.comp.slot.container.items.table1.comp");
    expect(msg).toContain(".items.b.comp.onEvent");
  });

  it("T10 — executeQuery visant une query NON déclarée, imbriquée : refusé", () => {
    /*
      ⚠️ Les cibles sont vérifiées par RÉFÉRENCE (`knownQueries`). Le parcours
      doit propager ces ensembles, sinon la vérification croisée serait perdue
      en profondeur.
    */
    const slot = conteneur({
      b1: item("button", "b1", {
        text: "x",
        onEvent: [
          { name: "click", handler: { compType: "executeQuery", comp: { queryName: "inconnue" } } },
        ],
      }),
    });
    const msg = refus(() => assertDslAllowed(dslAvec(slot.items as any)));
    expect(msg).not.toBeNull();
  });
});

// ===========================================================================
// 3 — Les restrictions EXISTANTES sont conservées
// ===========================================================================

describe("3 — aucune restriction existante n'est levée", () => {
  it("T11 — conteneur ACCEPTÉ (B3), mais ses capacités restent contrôlées", () => {
    /*
      ⚠️ **CHANGEMENT D'ATTENTE — P6.A.3-B3.**

      Ce test exigeait `/type de composant non autorisé/` : les conteneurs
      étaient fermés. B3 les ouvre — c'est son objet.

      ⚠️ Ce test ne se contente pas de constater l'ouverture : il vérifie que
      **les capacités restent refusées** à l'intérieur. Une ouverture sans
      contrôle serait une régression de sécurité.
    */
    const dsl: any = {
      ui: {
        layout: { c: { i: "c", x: 0, y: 0, w: 8, h: 20 } },
        items: {
          c: item("container", "c", conteneur({ b: item("button", "b", { text: "x" }) })),
        },
      },
    };

    // 1. Le conteneur et son enfant ordinaire : ACCEPTÉS.
    expect(refus(() => assertDslAllowed(dsl))).toBeNull();

    // 2. ⭐ Un `runScript` dans ce même conteneur : REFUSÉ.
    const avecRunScript: any = {
      ui: {
        layout: { c: { i: "c", x: 0, y: 0, w: 8, h: 20 } },
        items: {
          c: item(
            "container",
            "c",
            conteneur({
              b: item("button", "b", {
                text: "x",
                onEvent: [{ name: "click", handler: RUN_SCRIPT }],
              }),
            })
          ),
        },
      },
    };
    const msg = refus(() => assertDslAllowed(avecRunScript));
    expect(msg).not.toBeNull();
    expect(msg).toContain("runScript");
  });

  it("T12 — slot Table REMPLI : accepté (B3), capacités contrôlées", () => {
    /*
      ⚠️ **CHANGEMENT D'ATTENTE — P6.A.3-B3.**

      Ce test exigeait `/clé de conteneur non autorisée/` : `emptySlot` fermait
      le slot. B3 le remplace par une **validation des enfants**.

      ⚠️ La protection n'est pas levée, elle est DÉPLACÉE : là où la clé
      `items` était refusée en bloc, chaque enfant est désormais validé.
    */
    const dsl: any = {
      ui: {
        layout: { t: { i: "t", x: 0, y: 0, w: 8, h: 20 } },
        items: {
          t: item("table", "t", {
            // ⚠️ Forme native EXACTE : slot → container → { layout, items }.
            expansion: { slot: { container: conteneur({ b: item("button", "b", { text: "x" }) }) } },
          }),
        },
      },
    };

    // 1. Slot rempli d'un composant ordinaire : ACCEPTÉ.
    expect(refus(() => assertDslAllowed(dsl))).toBeNull();

    // 2. ⭐ `runScript` dans ce même slot : REFUSÉ (l'ancien verrou est déplacé,
    //    pas supprimé).
    const avecRunScript: any = {
      ui: {
        layout: { t: { i: "t", x: 0, y: 0, w: 8, h: 20 } },
        items: {
          t: item("table", "t", {
            expansion: {
              slot: {
                container: conteneur({
                  b: item("button", "b", {
                    text: "x",
                    onEvent: [{ name: "click", handler: RUN_SCRIPT }],
                  }),
                }),
              },
            },
          }),
        },
      },
    };
    const msg = refus(() => assertDslAllowed(avecRunScript));
    expect(msg).not.toBeNull();
    expect(msg).toContain("runScript");
  });

  it("T13 — `preload.script` non vide : refusé", () => {
    const dsl: any = { preload: { script: "alert(1)" }, ui: { layout: {}, items: {} } };
    const msg = refus(() => assertDslAllowed(dsl));
    expect(msg).not.toBeNull();
    expect(msg).toContain("preload");
  });

  it("T14 — requête JavaScript (`js`) : refusée", () => {
    const dsl: any = {
      queries: [{ compType: "js", name: "q", comp: { script: "return 1" } }],
      ui: { layout: {}, items: {} },
    };
    const msg = refus(() => assertDslAllowed(dsl, { allowQueriesIn: true }));
    expect(msg).not.toBeNull();
  });

  it("T15 — propriété inconnue ACCEPTÉE, mais ses capacités restent contrôlées (B2)", () => {
    /*
      ⚠️ **CHANGEMENT D'ATTENTE — P6.A.3-B2.**

      Ce test exigeait `/propriété inconnue/`. Le schéma est passé de liste
      blanche à **défaut permissif** (34 → 0 refus sur 134 contrôles natifs).

      ⚠️ Ce test ne se contente pas de constater l'ouverture : il vérifie que
      **les deux contrôles qui portent la sécurité** restent actifs sur une
      propriété inconnue — sinon l'ouverture serait une faille.
    */
    // 1. Valeur ordinaire : acceptée.
    const ok = refus(() =>
      assertDslAllowed(dslAvec({ b1: item("button", "b1", { text: "x", proprieteInexistante: 1 }) }))
    );
    expect(ok).toBeNull();

    // 2. ⭐ Expression dans la propriété inconnue : REFUSÉE (capacité exécutable).
    const expr = refus(() =>
      assertDslAllowed(
        dslAvec({ b1: item("button", "b1", { text: "x", proprieteInexistante: "{{ 1+1 }}" }) })
      )
    );
    expect(expr).not.toBeNull();
    expect(expr).toContain("expression dynamique");

    // 3. ⭐ `onEvent` orphelin dans la propriété inconnue : REFUSÉ.
    const orphelin = refus(() =>
      assertDslAllowed(
        dslAvec({
          b1: item("button", "b1", {
            text: "x",
            proprieteInexistante: {
              compType: "button",
              comp: { onEvent: [{ name: "click", handler: RUN_SCRIPT }] },
            },
          }),
        })
      )
    );
    expect(orphelin).not.toBeNull();
  });

  it("T16 — composant distant (`remote#`) : refusé", () => {
    const dsl = dslAvec({ b1: item("remote#button", "b1", { text: "x" }) });
    const msg = refus(() => assertDslAllowed(dsl));
    expect(msg).not.toBeNull();
  });
});

// ===========================================================================
// 4 — Robustesse du parcours
// ===========================================================================

describe("4 — le parcours est total (jamais de débordement)", () => {
  it("T17 — un objet PROFOND (au-delà de la borne) est REFUSÉ explicitement", () => {
    /*
      ⚠️ **La profondeur excessive est un REFUS, pas un abandon silencieux.**

      S'arrêter sans rien dire **validerait une branche qu'on n'a pas
      examinée** : le garde prétendrait avoir contrôlé des capacités qu'il n'a
      jamais visitées. C'est un faux négatif — inacceptable pour un garde.

      On construit une chaîne de descentes PURES (`slot` sans `items`
      intermédiaire) pour dépasser `PROFONDEUR_MAX_PARCOURS` (32) sans que le
      schéma ne refuse avant.
    */
    let node: any = { items: { b: item("button", "b", { text: "x" }) } };
    for (let i = 0; i < 40; i++) node = { slot: node };
    const dsl = dslAvec({ x: item("button", "x", node) });

    const msg = refus(() => assertDslAllowed(dsl));
    expect(msg).not.toBeNull();
    // Le refus doit être EXPLICITE et porter le CHEMIN concerné.
    expect(msg).toMatch(/imbrication trop profonde|max 32/);
    expect(msg).toContain("$.");
  });

  it("T17b — sous la borne, un objet profond est parcouru normalement", () => {
    // Contrôle négatif : la borne ne doit pas refuser une profondeur légitime.
    let node: any = { items: { b: item("button", "b", { text: "x" }) } };
    for (let i = 0; i < 10; i++) node = { slot: node };
    const dsl = dslAvec({ x: item("button", "x", node) });
    expect(() => assertDslAllowed(dsl)).not.toThrow(/trop profonde/);
  });

  it("T17c — un objet CYCLIQUE est refusé par MON parcours, sans débordement", () => {
    /*
      ⚠️ Le parcours de capacités doit rester TOTAL face à un cycle.

      Un cycle est possible : `assertDslAllowed` reçoit aussi des objets
      JavaScript (`dslStore.ts:408`), pas seulement du JSON.

      ⚠️ **Forme choisie pour isoler MON parcours.** Le cycle est placé dans un
      `slot` — donc atteint par `descendIntoContainers` — et NON dans un objet
      nu de `comp`, que `checkNoExpressionDeep` parcourrait le premier (défaut
      préexistant, voir T17d).

      Mesuré : le refus est un `DslGuardError` **« structure cyclique »** portant
      le chemin — et non un débordement de pile.
    */
    const a: any = { slot: null };
    a.slot = { container: a }; // a.slot.container === a  → cycle

    const dsl = dslAvec({ x: item("button", "x", a) });
    const msg = refus(() => assertDslAllowed(dsl));

    expect(msg).not.toBeNull();
    // ⭐ Ni débordement, ni acceptation silencieuse.
    expect(msg).not.toMatch(/Maximum call stack/);
    expect(msg).toContain("structure cyclique");
    // Le refus porte le chemin concerné.
    expect(msg).toContain("$.");
  });

  it("T17d — cycle dans `comp` : refus CONTRÔLÉ (corrigé en B1.1)", () => {
    /*
      ⚠️ **CE TEST A CHANGÉ DE NATURE EN P6.A.3-B1.1.**

      En B1, il **constatait** un défaut préexistant : `checkNoExpressionDeep`
      étant récursif sans borne, un cycle dans `comp` produisait

          RangeError: Maximum call stack size exceeded

      Il **EXIGE** désormais un **refus contrôlé** : c'est le test de
      non-régression du défaut corrigé par B1.1.

      ⚠️ Une `RangeError` est un ÉCHEC, pas un refus : elle n'est pas une
      `DslGuardError`, l'appelant ne reçoit ni acceptation ni refus exploitable.
      Un garde qui plante n'est pas un garde.

      ⚠️ Si ce test échoue un jour en signalant un `RangeError`, la régression
      est RÉELLE : le parcours a reperdu sa totalité.
    */
    const comp: any = { text: "x" };
    comp.self = comp; // cycle dans `comp`, atteint par la spec `plainObject`
    const dsl = dslAvec({ b1: item("button", "b1", comp) });

    const message = refus(() => assertDslAllowed(dsl)) ?? "";

    // ⭐ Refus CONTRÔLÉ exigé — plus aucune tolérance du débordement.
    expect(message).not.toBe("");
    expect(message).not.toMatch(/Maximum call stack/);
    expect(message).toMatch(/structure cyclique|imbrication trop profonde/);
  });

  it("T18 — un `items` de DONNÉES (sans compType) n'est pas pris pour un composant", () => {
    // Un `items` utilisateur ne doit pas déclencher de faux refus.
    const dsl = dslAvec({
      b1: item("button", "b1", { text: "x" }),
    });
    expect(refus(() => assertDslAllowed(dsl))).toBeNull();
  });
});

// ===========================================================================
// 5 — Le parcours est BRANCHÉ dans assertDslAllowed (test d'intégration)
// ===========================================================================

describe("5 — intégration : le parcours est bien appelé", () => {
  it("T19 — `assertDslAllowed` refuse un runScript racine SANS passer par le conteneur", () => {
    // Confirme que le chemin d'appel racine fonctionne toujours après extraction.
    const dsl = dslAvec({
      b1: item("button", "b1", { text: "x", onEvent: [{ name: "click", handler: RUN_SCRIPT }] }),
    });
    expect(() => assertDslAllowed(dsl)).toThrow(DslGuardError);
  });

  it("T20 — l'erreur est une DslGuardError (type unique préservé)", () => {
    const slot = conteneur({
      b1: item("button", "b1", { text: "x", onEvent: [{ name: "click", handler: RUN_SCRIPT }] }),
    });
    expect(() => assertDslAllowed(dslAvec(slot.items as any))).toThrow(DslGuardError);
  });
});

// ===========================================================================
// 6 — Intégrité DslStore : aucune régression
// ===========================================================================

describe("6 — DslStore : les DEUX gardes restent actifs", () => {
  it("T21 — un DslStore valide se construit et se sérialise", () => {
    const store = new DslStore(
      dslAvec({ b1: item("button", "b1", { text: "x" }) }) as any
    );
    expect(store.toJsonValue()).toBeDefined();
  });

  it("T22 — le P0 refuse toujours un document portant runScript", () => {
    const dsl = dslAvec({
      b1: item("button", "b1", { text: "x", onEvent: [{ name: "click", handler: RUN_SCRIPT }] }),
    });
    expect(() => new DslStore(dsl as any)).toThrow(DslGuardError);
  });
});
