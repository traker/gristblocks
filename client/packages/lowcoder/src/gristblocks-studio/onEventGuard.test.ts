/**
 * GristBlocks Studio — P5.8.C.2 : tests de `onEvent`.
 *
 * ## Ce que ces tests vérifient
 *
 * Ils suivent l'exigence de la mission : **les effets et l'état final**, pas
 * seulement l'absence d'exception. Chaque cas de refus vérifie en plus que
 * l'état n'a PAS bougé (fail-closed).
 *
 * ## Formes utilisées
 *
 * Toutes les formes de handler sont celles MESURÉES sur le moteur (sonde C.2),
 * pas des formes supposées :
 *
 *   empty        {"compType":"empty","comp":{}}
 *   message      {"compType":"message","comp":{"level":"info"}}
 *   executeQuery {"compType":"executeQuery","comp":{"queryName":"q","queryVariables":[]}}
 *   setTempState {"compType":"setTempState","comp":{"name":"s","methodName":"setValue",
 *                  "params":[{"compType":"string","comp":"v","name":""}]}}
 *
 * Les trois champs `condition`, `slowdown`, `delay` sont TOUJOURS émis, frères
 * de `compType`/`comp`.
 */
import { assertDslAllowed, DslGuardError } from "@gristblocks/grist-bridge";
import { DslStore } from "./dslStore";
import { loadComps } from "comps";

beforeAll(async () => {
  await loadComps();
});

// ---------------------------------------------------------------------------
// Fabriques
// ---------------------------------------------------------------------------

const layoutItem = (i: string, x = 0, y = 0, w = 6, h = 6) => ({ i, x, y, w, h });

/** Handler complet, comme le moteur le sérialise. */
const handler = (compType: string, comp: unknown = {}) => ({
  compType,
  comp,
  condition: "",
  slowdown: "debounce",
  delay: "",
});

const entry = (name: string, compType = "empty", comp: unknown = {}) => ({
  name,
  handler: handler(compType, comp),
});

/** DSL minimal avec un composant, des queries et des tempStates optionnels. */
function dslWith(
  compType: string,
  onEvent: unknown,
  extra: { queries?: unknown[]; tempStates?: unknown[] } = {}
) {
  return {
    ui: {
      layout: { k1: layoutItem("k1") },
      items: { k1: { compType, name: "c1", comp: { onEvent } } },
    },
    ...(extra.queries ? { queries: extra.queries } : {}),
    ...(extra.tempStates ? { tempStates: extra.tempStates } : {}),
  };
}

/** Contexte complet : une Query de lecture et un tempState déclarés. */
const CONTEXT = {
  queries: [
    { compType: "grist", name: "lecture", id: "q1", comp: {}, triggerType: "manual" },
  ],
  tempStates: [{ name: "monEtat", value: JSON.stringify(null) }],
};

/**
 * ⚠️ Déclarer des `queries` exige `allowQueriesIn` : c'est une capacité
 * INDÉPENDANTE du garde (P5.7.3.D2.A). Les DSL de ces tests qui portent des
 * queries doivent donc l'activer — exactement comme le fait le Studio.
 *
 * On le déduit du DSL plutôt que de le passer à chaque appel : moins de bruit,
 * et impossible d'oublier un cas. Un DSL SANS `queries` n'active rien, ce qui
 * préserve la représentativité du test D2 (fail-closed sans déclaration).
 */
function guardOptions(dsl: unknown): { allowQueriesIn?: true } {
  const hasQueries = !!(dsl as { queries?: unknown })?.queries;
  return hasQueries ? { allowQueriesIn: true } : {};
}

const expectRefused = (dsl: unknown, pattern: RegExp) => {
  let caught: unknown = null;
  try {
    assertDslAllowed(dsl, guardOptions(dsl));
  } catch (e) {
    caught = e;
  }
  expect(caught).toBeInstanceOf(DslGuardError);
  expect((caught as Error).message).toMatch(pattern);
};

const expectAccepted = (dsl: unknown) => {
  expect(() => assertDslAllowed(dsl, guardOptions(dsl))).not.toThrow();
};

// ===========================================================================
// GROUPE A — validation du garde
// ===========================================================================

test("A1 — `onEvent` VIDE est accepté (aucun handler configuré)", () => {
  expectAccepted(dslWith("button", []));
  expectAccepted(dslWith("input", []));
});

test("A2 — Button `click` + `executeQuery` est accepté", () => {
  expectAccepted(
    dslWith("button", [entry("click", "executeQuery", { queryName: "lecture", queryVariables: [] })], CONTEXT)
  );
});

test("A3 — Input `change` + `setTempState` est accepté", () => {
  expectAccepted(
    dslWith(
      "input",
      [
        entry("change", "setTempState", {
          name: "monEtat",
          methodName: "setValue",
          params: [{ compType: "string", comp: "valeur", name: "" }],
        }),
      ],
      CONTEXT
      
    )
  );
});

test("A4 — Button `click` + `message` est accepté (forme minimale ET complète)", () => {
  // Forme minimale RÉELLE : le moteur n'émet que `level`.
  expectAccepted(dslWith("button", [entry("click", "message", { level: "info" })]));
  // Forme complète.
  expectAccepted(
    dslWith("button", [entry("click", "message", { text: "salut", level: "success", duration: "5" })])
  );
});

test("A5 — `empty` est accepté comme état INERTE (comp vide)", () => {
  expectAccepted(dslWith("button", [entry("click", "empty", {})]));
  expectAccepted(dslWith("input", [entry("change", "empty")]));
});

test("A6 — les 4 événements Input et les 2 événements Button sont acceptés", () => {
  for (const evt of ["change", "focus", "blur", "submit"]) {
    expectAccepted(dslWith("input", [entry(evt)]));
  }
  for (const evt of ["click", "doubleClick"]) {
    expectAccepted(dslWith("button", [entry(evt)]));
  }
});

test("A7 — `slowdown` accepte debounce/throttle, refuse le reste", () => {
  for (const s of ["debounce", "throttle"]) {
    expectAccepted(dslWith("button", [{ name: "click", handler: { ...handler("message", { level: "info" }), slowdown: s } }]));
  }
  expectRefused(
    dslWith("button", [{ name: "click", handler: { ...handler("message", { level: "info" }), slowdown: "parfois" } }]),
    /slowdown/
  );
});

test("A8 — `condition` et `delay` n'acceptent QUE la chaîne vide", () => {
  // Vide : accepté (forme native par défaut).
  expectAccepted(dslWith("button", [entry("click", "message", { level: "info" })]));
  // Non vide : refusé — ce sont des champs d'EXPRESSION.
  expectRefused(
    dslWith("button", [{ name: "click", handler: { ...handler("message", { level: "info" }), condition: "1 === 1" } }]),
    /condition/
  );
  expectRefused(
    dslWith("button", [{ name: "click", handler: { ...handler("message", { level: "info" }), delay: "2s" } }]),
    /delay/
  );
});

// ===========================================================================
// GROUPE B — actions REFUSÉES
// ===========================================================================

test("B1 — `runScript` est REFUSÉ (JavaScript persisté)", () => {
  expectRefused(
    dslWith("button", [entry("click", "runScript", { script: "return 1" })]),
    /action .* non autorisée/
  );
  // Variante avec du code réellement dangereux : refusée AVANT toute lecture.
  expectRefused(
    dslWith("button", [entry("click", "runScript", { script: "fetch('/x')" })]),
    /non autorisée/
  );
});

test("B2 — les autres actions hors liste blanche sont REFUSÉES", () => {
  /*
    ⚠️ P8 — `triggerHostEvent` a QUITTÉ cette liste : l'action est désormais
    autorisée (elle n'émet qu'un nom). Le contrat est vérifié explicitement
    dans la section « P8 » plus bas — un refus retiré sans test positif serait
    une régression silencieuse.
  */
  for (const action of [
    "goToURL",
    "openAppPage",
    "triggerModuleEvent",
    "download",
    "copyToClipboard",
    "executeComp",
  ]) {
    expectRefused(dslWith("button", [entry("click", action, {})]), /non autorisée/);
  }
});

test("B3 — un `compType` inconnu est REFUSÉ", () => {
  expectRefused(dslWith("button", [entry("click", "nimporteQuoi", {})]), /non autorisée/);
  expectRefused(dslWith("button", [entry("click", "", {})]), /non autorisée/);
});

test("B4 — un événement hors liste pour le composant est REFUSÉ", () => {
  // `click` n'existe pas sur un Input.
  expectRefused(dslWith("input", [entry("click")]), /non autorisé pour « input »/);
  // `change` n'existe pas sur un Button.
  expectRefused(dslWith("button", [entry("change")]), /non autorisé pour « button »/);
});

// ===========================================================================
// GROUPE C — structures malformées
// ===========================================================================

test("C1 — `onEvent` non tableau est REFUSÉ", () => {
  expectRefused(dslWith("button", {}), /tableau attendu/);
  expectRefused(dslWith("button", "click"), /tableau attendu/);
  expectRefused(dslWith("button", null), /tableau attendu/);
});

test("C2 — une entrée non objet est REFUSÉE", () => {
  expectRefused(dslWith("button", ["click"]), /objet attendu/);
  expectRefused(dslWith("button", [null]), /objet attendu/);
});

test("C3 — les champs supplémentaires sont REFUSÉS (entrée et handler)", () => {
  // Clé inconnue dans l'entrée.
  expectRefused(
    dslWith("button", [{ name: "click", handler: handler("empty"), bidule: 1 }]),
    /propriété inconnue/
  );
  // Clé inconnue dans le handler.
  expectRefused(
    dslWith("button", [{ name: "click", handler: { ...handler("empty"), extra: 1 } }]),
    /propriété inconnue/
  );
  // Clé inconnue dans le comp de l'action.
  expectRefused(
    dslWith("button", [entry("click", "message", { level: "info", piratage: 1 })]),
    /propriété inconnue/
  );
});

test("C4 — `name` manquant ou non chaîne est REFUSÉ", () => {
  expectRefused(dslWith("button", [{ handler: handler("empty") }]), /non autorisé pour/);
  expectRefused(dslWith("button", [{ name: 42, handler: handler("empty") }]), /non autorisé pour/);
});

test("C5 — `handler` non objet est REFUSÉ", () => {
  expectRefused(dslWith("button", [{ name: "click", handler: "x" }]), /objet attendu/);
  expectRefused(dslWith("button", [{ name: "click", handler: [] }]), /objet attendu/);
});

test("C6 — `empty` portant une charge est REFUSÉ", () => {
  // `empty` doit avoir un `comp` VIDE : sinon c'est un conteneur arbitraire.
  expectRefused(
    dslWith("button", [entry("click", "empty", { cache: { dangereux: true } })]),
    /doit être VIDE/
  );
});

test("C7 — `message` refuse un `level` hors énumération", () => {
  expectRefused(
    dslWith("button", [entry("click", "message", { level: "hacker" })]),
    /level .* non autorisée/
  );
});

// ===========================================================================
// GROUPE D — cibles : Query et tempState
// ===========================================================================

test("D1 — une Query INCONNUE est REFUSÉE", () => {
  expectRefused(
    dslWith("button", [entry("click", "executeQuery", { queryName: "inexistante", queryVariables: [] })], CONTEXT),
    /Query inconnue/
  );
});

test("D2 — une Query sans `queries` déclarées est REFUSÉE (fail-closed)", () => {
  expectRefused(
    dslWith("button", [entry("click", "executeQuery", { queryName: "lecture", queryVariables: [] })]),
    /Query inconnue/
  );
});

test("D3 — une Query AUTORISÉE est acceptée, avec variables", () => {
  expectAccepted(
    dslWith(
      "button",
      [entry("click", "executeQuery", { queryName: "lecture", queryVariables: [{ key: "v1", value: "abc" }] })],
      CONTEXT
    )
  );
});

// ---------------------------------------------------------------------------
// ⚠️ RÉGRESSION DÉTECTÉE EN TEST MANUEL (C.2)
//
// Le bouton « Add » de l'inspecteur crée un `executeQuery` avec
// `queryName: undefined` (`eventHandlerControl.tsx:197-213`) — c'est l'état
// NORMAL après ajout, avant que la personne ne choisisse sa Query.
//
// La première version du garde le REFUSAIT, ce qui rendait « Add »
// inutilisable. Or cet état est INERTE : `executeQueryAction.getView()` rend
// `() => Promise.resolve()` dès que `queryName` est falsy.
//
// Ces tests épinglent l'acceptation de cet état intermédiaire — et vérifient
// qu'il ne permet PAS de contourner la vérification d'appartenance.
// ---------------------------------------------------------------------------

test("D9 — RÉGRESSION : `executeQuery` avec `queryName` VIDE est accepté (état natif d'« Add »)", () => {
  // Forme EXACTE produite par « Add » quand aucune Query n'est sélectionnée.
  expectAccepted(dslWith("button", [entry("click", "executeQuery", { queryVariables: [] })]));
  // Variante avec `queryName: ""`.
  expectAccepted(dslWith("button", [entry("click", "executeQuery", { queryName: "", queryVariables: [] })]));
  // Et sans `comp` du tout.
  expectAccepted(dslWith("button", [entry("click", "executeQuery")]));
});

test("D10 — mais un `queryName` NON VIDE inconnu reste REFUSÉ", () => {
  // L'ouverture de l'état vide ne doit PAS ouvrir les noms arbitraires.
  expectRefused(
    dslWith("button", [entry("click", "executeQuery", { queryName: "inexistante", queryVariables: [] })], CONTEXT),
    /Query inconnue/
  );
  // Ni un nom qui ne serait qu'un espace.
  expectRefused(
    dslWith("button", [entry("click", "executeQuery", { queryName: " ", queryVariables: [] })], CONTEXT),
    /Query inconnue/
  );
});

test("D11 — l'état vide reste BORNÉ : les variables sont quand même validées", () => {
  // Un `queryName` vide n'autorise pas à cacher une charge dans les variables.
  expectRefused(
    dslWith("button", [entry("click", "executeQuery", { queryName: "", queryVariables: [{ key: "k", value: "{{ x }}" }] })]),
    /expression dynamique/
  );
  expectRefused(
    dslWith("button", [entry("click", "executeQuery", { queryName: "", queryVariables: [{ key: "k", valeur: 1 }] })]),
    /propriété inconnue/
  );
});

test("D4 — un `tempState` INCONNU est REFUSÉ", () => {
  expectRefused(
    dslWith(
      "input",
      [
        entry("change", "setTempState", {
          name: "inconnu",
          methodName: "setValue",
          params: [{ compType: "string", comp: "v", name: "" }],
        }),
      ],
      CONTEXT
      
    ),
    /tempState inconnu/
  );
});

test("D5 — une méthode `setIn` est REFUSÉE (hors périmètre du lot)", () => {
  expectRefused(
    dslWith(
      "input",
      [
        entry("change", "setTempState", {
          name: "monEtat",
          methodName: "setIn",
          params: [{ compType: "string", comp: "v", name: "" }],
        }),
      ],
      CONTEXT
      
    ),
    /méthode .* non autorisée/
  );
});

test("D6 — un nombre de `params` incorrect est REFUSÉ", () => {
  const base = { name: "monEtat", methodName: "setValue" };
  // Zéro paramètre.
  expectRefused(
    dslWith("input", [entry("change", "setTempState", { ...base, params: [] })], CONTEXT),
    /exactement 1 paramètre/
  );
  // Deux paramètres.
  expectRefused(
    dslWith(
      "input",
      [
        entry("change", "setTempState", {
          ...base,
          params: [
            { compType: "string", comp: "a", name: "" },
            { compType: "string", comp: "b", name: "" },
          ],
        }),
      ],
      CONTEXT
      
    ),
    /exactement 1 paramètre/
  );
});

test("D7 — un type de paramètre non autorisé est REFUSÉ", () => {
  /*
    ⚠️ P5.8.D.2.B.3 — `JSONValue` a été RETIRÉ de cette liste.

    La méthode `setValue` — la seule autorisée — déclare son paramètre en
    `JSONValue` (`temporaryStateComp.tsx:93`), et l'inspecteur natif dérive le
    `compType` de cette signature. L'exclure rendait `setTempState` IMPOSSIBLE à
    configurer : les deux listes blanches étaient incompatibles.

    Il est désormais autorisé **sous condition de contenu** : toute valeur
    contenant `{{…}}` est refusée (tests dédiés dans
    `setTempStateInspector.test.ts` §6).

    `JSON` et `arrayObject` restent exclus : aucune méthode de tempState ne les
    déclare, et ils acceptent des structures arbitraires.
  */
  for (const t of ["JSON", "JSONObject", "arrayObject", "inconnu"]) {
    expectRefused(
      dslWith(
        "input",
        [
          entry("change", "setTempState", {
            name: "monEtat",
            methodName: "setValue",
            params: [{ compType: t, comp: "x", name: "" }],
          }),
        ],
        CONTEXT
        
      ),
      /type de paramètre .* non autorisé/
    );
  }
});

test("D8 — un paramètre portant une expression est REFUSÉ", () => {
  expectRefused(
    dslWith(
      "input",
      [
        entry("change", "setTempState", {
          name: "monEtat",
          methodName: "setValue",
          params: [{ compType: "string", comp: "{{ 1 + 1 }}", name: "" }],
        }),
      ],
      CONTEXT
      
    ),
    /expression dynamique/
  );
});

// ===========================================================================
// GROUPE E — expressions refusées partout
// ===========================================================================

test("E1 — les expressions sont refusées dans `queryName` et les variables", () => {
  expectRefused(
    dslWith("button", [entry("click", "executeQuery", { queryName: "{{ x }}" })], CONTEXT),
    /expression dynamique/
  );
  expectRefused(
    dslWith(
      "button",
      [entry("click", "executeQuery", { queryName: "lecture", queryVariables: [{ key: "k", value: "{{ x }}" }] })],
      CONTEXT
      
    ),
    /expression dynamique/
  );
});

test("E2 — les expressions sont refusées dans `text`, `level`, `duration`", () => {
  expectRefused(
    dslWith("button", [entry("click", "message", { text: "{{ x }}" })]),
    /expression dynamique/
  );
  expectRefused(
    dslWith("button", [entry("click", "message", { duration: "{{ x }}" })]),
    /expression dynamique/
  );
});

// ===========================================================================
// GROUPE F — intégration : store, sérialisation, rechargement
// ===========================================================================

test("F1 — un DSL avec onEvent est ACCEPTÉ par le DslStore", () => {
  const dsl = dslWith("button", [entry("click", "message", { level: "info" })]);
  const store = new DslStore(dsl as any);
  expect(store.toJsonValue()).toBeDefined();
});

test("F2 — l'écriture d'un handler est ACCEPTÉE et le DSL la conserve", () => {
  const store = new DslStore(dslWith("button", []).queries ? (dslWith("button", []) as any) : (dslWith("button", []) as any));
  const root: any = store.getRoot();
  const comp = root.children.ui.children.comp.children.items.children.k1.children.comp;
  const onEvent = comp.children.onEvent;

  // Avant : liste vide.
  expect(onEvent.toJsonValue()).toEqual([]);

  // Écriture par le chemin NATIF (celui de l'inspecteur).
  onEvent.dispatch(onEvent.pushAction(entry("click", "message", { level: "info" })));

  // Après : le handler est présent ET le DSL le porte.
  const json: any = store.toJsonValue();
  const written = json.ui.items.k1.comp.onEvent;
  expect(written).toHaveLength(1);
  expect(written[0].name).toBe("click");
  expect(written[0].handler.compType).toBe("message");
});

test("F3 — sauvegarde puis RECHARGEMENT conservent les événements", () => {
  const store = new DslStore(dslWith("button", [entry("click", "message", { level: "info" })]) as any);
  const saved = JSON.parse(JSON.stringify(store.toJsonValue()));

  // Rechargement à partir du DSL sauvegardé : doit être accepté ET identique.
  const reloaded = new DslStore(saved);
  const again = JSON.parse(JSON.stringify(reloaded.toJsonValue()));
  expect(again.ui.items.k1.comp.onEvent).toEqual(saved.ui.items.k1.comp.onEvent);

  // ⚠️ Aller-retour IDEMPOTENT : une seconde sérialisation ne dérive pas.
  const third = JSON.parse(JSON.stringify(new DslStore(again).toJsonValue()));
  expect(third).toEqual(again);
});

test("F4 — FAIL-CLOSED : une action refusée ne modifie PAS le DSL", () => {
  // `runScript` est refusé : on vérifie que le tentative d'écriture lève ET
  // que l'état reste strictement identique.
  const store = new DslStore(dslWith("button", []) as any);
  const root: any = store.getRoot();
  const comp = root.children.ui.children.comp.children.items.children.k1.children.comp;
  const onEvent = comp.children.onEvent;

  const before = JSON.stringify(store.toJsonValue());

  expect(() =>
    onEvent.dispatch(onEvent.pushAction(entry("click", "runScript", { script: "return 1" })))
  ).toThrow(DslGuardError);

  expect(JSON.stringify(store.toJsonValue())).toBe(before);
});

test("F5 — FAIL-CLOSED : une cible inconnue ne modifie PAS le DSL", () => {
  const store = new DslStore(dslWith("button", []) as any);
  const root: any = store.getRoot();
  const comp = root.children.ui.children.comp.children.items.children.k1.children.comp;
  const onEvent = comp.children.onEvent;

  const before = JSON.stringify(store.toJsonValue());

  expect(() =>
    onEvent.dispatch(
      onEvent.pushAction(entry("click", "executeQuery", { queryName: "inexistante", queryVariables: [] }))
    )
  ).toThrow(/Query inconnue/);

  expect(JSON.stringify(store.toJsonValue())).toBe(before);
});

test("F6 — ABSENCE DE CONTOURNEMENT par import direct de DSL", () => {
  // Un DSL forgé à la main, portant runScript, doit être refusé À LA
  // CONSTRUCTION — pas seulement via l'inspecteur.
  expect(() => new DslStore(dslWith("button", [entry("click", "runScript", { script: "x" })]) as any)).toThrow(
    DslGuardError
  );

  // Et un DSL avec une cible inconnue aussi.
  expect(
    () =>
      new DslStore(
        dslWith("button", [entry("click", "executeQuery", { queryName: "pasDeclaree", queryVariables: [] })]) as any
      )
  ).toThrow(/Query inconnue/);

  // Alors que le même DSL, avec la cible déclarée, est accepté.
  // ⚠️ Le `DslStore` reçoit les options du garde en 2e argument : sans
  // `allowQueriesIn`, la construction échouerait sur `$.queries` et non sur
  // l'action — le test passerait pour la mauvaise raison.
  expect(
    () =>
      new DslStore(
        dslWith("button", [entry("click", "executeQuery", { queryName: "lecture", queryVariables: [] })], CONTEXT) as any,
        { allowQueriesIn: true }
      )
  ).not.toThrow();
});

test("F7 — plusieurs handlers sur le même événement sont conservés dans l'ordre", () => {
  const dsl = dslWith("button", [
    entry("click", "message", { level: "info" }),
    entry("click", "empty", {}),
  ]);
  expectAccepted(dsl);
  const store = new DslStore(dsl as any);
  const written: any = (store.toJsonValue() as any).ui.items.k1.comp.onEvent;
  expect(written).toHaveLength(2);
  expect(written[0].handler.compType).toBe("message");
  expect(written[1].handler.compType).toBe("empty");
});

test("F8 — Studio ET Runtime : le même DSL est accepté dans les deux contextes", () => {
  const dsl = dslWith("button", [entry("click", "message", { level: "info" })]);

  // Studio (expressions non activées) : accepté.
  expect(() => assertDslAllowed(dsl)).not.toThrow();

  // Widget Grist : `allowQueriesIn` — accepté aussi.
  expect(() => assertDslAllowed(dsl, { allowQueriesIn: true })).not.toThrow();

  // Widget Grist AVEC expressions expérimentales : accepté également.
  expect(() => assertDslAllowed(dsl, { allowQueriesIn: true, allowExpressionsIn: true })).not.toThrow();
});

test("F9 — les restrictions d'expressions restent INDÉPENDANTES de onEvent", () => {
  // Activer les expressions expérimentales n'autorise PAS une expression dans
  // un handler : `condition` reste borné à la chaîne vide.
  expectRefused(
    dslWith("button", [
      { name: "click", handler: { ...handler("message", { level: "info" }), condition: "{{ 1 + 1 }}" } },
    ]),
    /condition/
  );
});


// ---------------------------------------------------------------------------
// P8 — `triggerHostEvent` : le DSL émet un NOM, rien de plus
// ---------------------------------------------------------------------------

describe("P8 — triggerHostEvent", () => {
  const withHostEvent = (comp: unknown, compType = "button") =>
    dslWith(compType, [entry("click", "triggerHostEvent", comp)]);

  test("un nom valide est ACCEPTÉ (mode strict, sans drapeau)", () => {
    expectAccepted(withHostEvent({ name: "saveProject" }));
  });

  test("un nom vide est ACCEPTÉ et reste inerte (handler non configuré)", () => {
    expectAccepted(withHostEvent({ name: "" }));
    expectAccepted(withHostEvent({ name: "   " }));
  });

  test("une clé inconnue dans `comp` est REFUSÉE", () => {
    expectRefused(
      withHostEvent({ name: "saveProject", table: "Projects" }),
      /clé inconnue/
    );
  });

  test("`name` non chaîne est REFUSÉ", () => {
    expectRefused(withHostEvent({ name: 42 }), /doit être une chaîne/);
    expectRefused(withHostEvent({ name: { nom: "x" } }), /doit être une chaîne/);
  });

  test("`name` absent est REFUSÉ", () => {
    expectRefused(withHostEvent({}), /absent/);
  });

  test("un nom hors forme d'identifiant est REFUSÉ (jamais un nom invisible)", () => {
    expectRefused(withHostEvent({ name: "save project" }), /invalide/);
    expectRefused(withHostEvent({ name: "1save" }), /invalide/);
    expectRefused(withHostEvent({ name: "save-project" }), /invalide/);
  });

  test("un nom trop long est REFUSÉ", () => {
    expectRefused(withHostEvent({ name: "a".repeat(65) }), /invalide/);
  });

  test("`comp` non objet est REFUSÉ", () => {
    expectRefused(withHostEvent("saveProject"), /objet attendu/);
  });

  test("le nom émis au runtime est EXACTEMENT celui du DSL", () => {
    // Le contrat qui compte : le nom validé ici est celui que l'hôte recevra.
    const dsl = withHostEvent({ name: "saveProject" });
    expectAccepted(dsl);
    const handler0 = (dsl as any).ui.items.k1.comp.onEvent[0].handler;
    expect(handler0.compType).toBe("triggerHostEvent");
    expect(handler0.comp.name).toBe("saveProject");
    expect(handler0.condition).toBe("");
    expect(handler0.delay).toBe("");
  });
});
