/**
 * GristBlocks — P5.8.C.3.EXP : expressions natives sous drapeau expérimental.
 *
 * ## Ce que ce lot ouvre — et ce qu'il n'ouvre pas
 *
 * Sous `?gbExperimentalExpressions=1` UNIQUEMENT, `message.text` accepte du
 * texte contenant `{{…}}`. Ce texte est ensuite **compilé et exécuté** par le
 * moteur natif (`evalScript` → `new Function`).
 *
 * ⛔ **Ce n'est PAS une protection contre du JavaScript malveillant.** Le bac à
 * sable de Lowcoder est contournable (mesuré en P5.8.C.3.A :
 * `input1.constructor.constructor("return 6*7")()` → `42`). Ces tests vérifient
 * qu'on OUVRE une capacité de développement, pas qu'on la sécurise.
 *
 * Les tests « standard » vérifient que le refus reste STRICT hors drapeau.
 */
import { assertDslAllowed, DslGuardError } from "@gristblocks/grist-bridge";
import { DslStore } from "./dslStore";
import { loadComps } from "comps";
import React from "react";
import { render, act } from "@testing-library/react";

beforeAll(async () => {
  await loadComps();
});

// ---------------------------------------------------------------------------
// Fabriques
// ---------------------------------------------------------------------------

const layoutItem = (i: string, x = 0, y = 0, w = 6, h = 6) => ({ i, x, y, w, h });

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

function dslWith(compType: string, onEvent: unknown, extra: any = {}) {
  return {
    ui: {
      layout: { k1: layoutItem("k1") },
      items: { k1: { compType, name: "c1", comp: { onEvent } } },
    },
    ...extra,
  };
}

/** Le DSL typique : un Input nommé `input1` + un Button dont `text` est dynamique. */
const inputAndButton = (messageText: string) => ({
  ui: {
    layout: { i: layoutItem("i"), b: layoutItem("b", 0, 6) },
    items: {
      i: { compType: "input", name: "input1", comp: { defaultValue: "Alice" } },
      b: {
        compType: "button",
        name: "monBouton",
        comp: {
          text: "Cliquer",
          onEvent: [entry("click", "message", { text: messageText, level: "info" })],
        },
      },
    },
  },
});

/** Les deux régimes de capacité, tels que `deriveGuardCapabilities` les produit. */
const STANDARD = { allowQueriesIn: false, allowExpressionsIn: false } as const;
const EXPERIMENTAL = { allowQueriesIn: true, allowExpressionsIn: true } as const;

const expectRefused = (dsl: unknown, pattern: RegExp, options?: any) => {
  let caught: unknown = null;
  try {
    assertDslAllowed(dsl, options);
  } catch (e) {
    caught = e;
  }
  expect(caught).toBeInstanceOf(DslGuardError);
  expect((caught as Error).message).toMatch(pattern);
};

const expectAccepted = (dsl: unknown, options?: any) => {
  expect(() => assertDslAllowed(dsl, options)).not.toThrow();
};

// ===========================================================================
// GROUPE A — MODE STANDARD : refus STRICT (non-régression)
// ===========================================================================

test("A1 — standard : `{{input1.value}}` est REFUSÉ dans `message.text`", () => {
  expectRefused(
    inputAndButton("{{input1.value}}"),
    /expression dynamique/,
    STANDARD
  );
  // Sans options du tout : même refus (aucun élargissement implicite).
  expectRefused(inputAndButton("{{input1.value}}"), /expression dynamique/);
});

test("A2 — standard : `Bonjour {{input1.value}}` est REFUSÉ", () => {
  expectRefused(inputAndButton("Bonjour {{input1.value}}"), /expression dynamique/, STANDARD);
});

test("A3 — standard : le texte LITTÉRAL reste accepté", () => {
  expectAccepted(inputAndButton("Bonjour tout le monde"), STANDARD);
  expectAccepted(inputAndButton(""), STANDARD);
});

test("A4 — standard : le message de refus INDIQUE la solution", () => {
  // Point de vigilance de la mission : diagnostic explicite, jamais un écran vide.
  let msg = "";
  try {
    assertDslAllowed(inputAndButton("{{input1.value}}"), STANDARD);
  } catch (e) {
    msg = (e as Error).message;
  }
  expect(msg).toMatch(/gbExperimentalExpressions/);
});

// ===========================================================================
// GROUPE B — MODE EXPÉRIMENTAL : ouverture de `message.text`
// ===========================================================================

test("B1 — expérimental : `{{input1.value}}` est ACCEPTÉ", () => {
  expectAccepted(inputAndButton("{{input1.value}}"), EXPERIMENTAL);
});

test("B2 — expérimental : `Bonjour {{input1.value}}` est ACCEPTÉ", () => {
  expectAccepted(inputAndButton("Bonjour {{input1.value}}"), EXPERIMENTAL);
});

test("B3 — expérimental : la valeur est PERSISTÉE telle quelle dans le DSL", () => {
  const store = new DslStore(inputAndButton("Bonjour {{input1.value}}") as any, EXPERIMENTAL);
  const written: any = (store.toJsonValue() as any).ui.items.b.comp.onEvent[0].handler.comp.text;
  // Le texte brut est conservé (le moteur l'évaluera) — pas de résolution à l'écriture.
  expect(written).toBe("Bonjour {{input1.value}}");
});

test("B4 — expérimental : le DSL survit à un aller-retour (sauvegarde/rechargement)", () => {
  const store = new DslStore(inputAndButton("Bonjour {{input1.value}}") as any, EXPERIMENTAL);
  const saved = JSON.parse(JSON.stringify(store.toJsonValue()));
  // Rechargement AVEC la même capacité.
  const reloaded = new DslStore(saved, EXPERIMENTAL);
  expect((reloaded.toJsonValue() as any).ui.items.b.comp.onEvent[0].handler.comp.text).toBe(
    "Bonjour {{input1.value}}"
  );
});

// ===========================================================================
// GROUPE C — PÉRIMÈTRE : seule `message.text` est ouverte
// ===========================================================================

test("C1 — expérimental : `duration` reste REFUSÉ (surface non élargie)", () => {
  const dsl = {
    ui: {
      layout: { b: layoutItem("b") },
      items: {
        b: {
          compType: "button",
          name: "b",
          comp: {
            text: "x",
            onEvent: [entry("click", "message", { level: "info", duration: "{{delai}}" })],
          },
        },
      },
    },
  };
  expectRefused(dsl, /expression dynamique/, EXPERIMENTAL);
});

test("C2 — expérimental : `condition` et `delay` restent REFUSÉS", () => {
  const withCondition = {
    ui: {
      layout: { b: layoutItem("b") },
      items: {
        b: {
          compType: "button",
          name: "b",
          comp: {
            text: "x",
            onEvent: [
              { name: "click", handler: { ...handler("message", { text: "ok" }), condition: "{{x}}" } },
            ],
          },
        },
      },
    },
  };
  expectRefused(withCondition, /condition/, EXPERIMENTAL);

  const withDelay = {
    ui: {
      layout: { b: layoutItem("b") },
      items: {
        b: {
          compType: "button",
          name: "b",
          comp: {
            text: "x",
            onEvent: [{ name: "click", handler: { ...handler("message", { text: "ok" }), delay: "{{x}}" } }],
          },
        },
      },
    },
  };
  expectRefused(withDelay, /delay/, EXPERIMENTAL);
});

test("C3 — expérimental : les CIBLES (`queryName`, `tempState.name`) restent strictes", () => {
  const dsl = {
    ui: {
      layout: { b: layoutItem("b") },
      items: {
        b: {
          compType: "button",
          name: "b",
          comp: { text: "x", onEvent: [entry("click", "executeQuery", { queryName: "{{q}}" })] },
        },
      },
    },
    queries: [{ compType: "grist", name: "lecture", id: "q1", comp: {}, triggerType: "manual" }],
  };
  expectRefused(dsl, /expression dynamique/, EXPERIMENTAL);
});

test("C4 — expérimental : les paramètres de `setTempState` restent stricts", () => {
  const dsl = {
    ui: {
      layout: { b: layoutItem("b") },
      items: {
        b: {
          compType: "button",
          name: "b",
          comp: {
            text: "x",
            onEvent: [
              entry("click", "setTempState", {
                name: "etat",
                methodName: "setValue",
                params: [{ compType: "string", comp: "{{x}}", name: "" }],
              }),
            ],
          },
        },
      },
    },
    tempStates: [{ name: "etat", value: JSON.stringify(null) }],
  };
  expectRefused(dsl, /expression dynamique/, EXPERIMENTAL);
});

test("C5 — expérimental : `runScript` reste REFUSÉ", () => {
  expectRefused(
    dslWith("button", [entry("click", "runScript", { script: "return 1" })]),
    /non autorisée/,
    EXPERIMENTAL
  );
  // Et les autres actions hors liste.
  for (const a of ["openAppPage", "triggerModuleEvent", "download"]) {
    expectRefused(dslWith("button", [entry("click", a, {})]), /non autorisée/, EXPERIMENTAL);
  }
});

test("C5bis — ⚠️ P6.A.4 : `goToURL` ouvert EN MODE NATIF, et seulement là", () => {
  /*
    ⚠️ Décision P6.A.4 (G1) : en strict, aucune navigation. En mode natif,
    `goToURL` est natif et assumé — le document exécute déjà du JavaScript
    arbitraire, donc l'action n'ajoute pas de capacité (rapport P6.A.4).
  */
  const statique = dslWith("button", [
    entry("click", "goToURL", { url: "https://example.test", inNewTab: true }),
  ]);
  // Strict : toujours refusé.
  expectRefused(statique, /goToURL|non autorisée/, undefined);
  // Natif : accepté.
  expect(() => assertDslAllowed(statique, EXPERIMENTAL)).not.toThrow();

  // URL en expression : c'est le canal d'exfiltration assumé du mode natif.
  const dynamique = dslWith("button", [
    entry("click", "goToURL", { url: "{{currentItem.url}}", inNewTab: true }),
  ]);
  expect(() => assertDslAllowed(dynamique, EXPERIMENTAL)).not.toThrow();
});

test("C6 — expérimental : les champs du COMPOSANT restent régis par leur propre garde", () => {
  // `checkSafeString` gère les champs du composant via `isExperimentalPath` :
  // un chemin HORS `$.ui.items.<id>.comp…` reste refusé même en expérimental.
  const dsl = {
    ui: { layout: { k1: layoutItem("k1") }, items: { k1: { compType: "input", name: "i", comp: { defaultValue: "{{x}}" } } } },
  };
  // `defaultValue` EST dans `comp` → autorisé en expérimental (comportement P5.7.4 existant).
  expectAccepted(dsl, EXPERIMENTAL);
});

// ===========================================================================
// GROUPE D — CHARGEMENT D'UNE INTERFACE STOCKÉE (point de vigilance)
// ===========================================================================

test("D1 — une interface stockée AVEC expression est REFUSÉE si le drapeau est absent", () => {
  // C'est le cas critique : l'interface a été enregistrée en expérimental,
  // puis rechargée SANS le drapeau. Le refus doit être EXPLICITE.
  const stored = JSON.stringify(inputAndButton("Bonjour {{input1.value}}"));
  let caught: unknown = null;
  try {
    assertDslAllowed(JSON.parse(stored), STANDARD);
  } catch (e) {
    caught = e;
  }
  expect(caught).toBeInstanceOf(DslGuardError);
  // Le message nomme le champ ET la solution : pas d'écran vide.
  const msg = (caught as Error).message;
  expect(msg).toMatch(/message|text/i);
  expect(msg).toMatch(/gbExperimentalExpressions/);
});

test("D2 — `parseDslForStore` rend un refus EXPLICITE, jamais un repli", async () => {
  const { parseDslForStore } = await import("@gristblocks/grist-bridge");
  const stored = JSON.stringify(inputAndButton("Bonjour {{input1.value}}"));

  const sansDrapeau = parseDslForStore(stored, { allowExpressionsIn: false });
  expect(sansDrapeau.ok).toBe(false);
  if (!sansDrapeau.ok) {
    expect(sansDrapeau.message).toMatch(/expression dynamique/);
    expect(sansDrapeau.path).toBeTruthy();
  }

  const avecDrapeau = parseDslForStore(stored, { allowExpressionsIn: true });
  expect(avecDrapeau.ok).toBe(true);
});

test("D3 — aucun écran vide : le refus porte toujours un message exploitable", async () => {
  const { parseDslForStore } = await import("@gristblocks/grist-bridge");
  const r = parseDslForStore(JSON.stringify(inputAndButton("{{input1.value}}")), {});
  expect(r.ok).toBe(false);
  if (!r.ok) {
    expect(typeof r.message).toBe("string");
    expect(r.message.length).toBeGreaterThan(20);
  }
});

// ===========================================================================
// GROUPE E — DÉSACTIVATION : retour au refus strict
// ===========================================================================

test("E1 — désactiver le drapeau REFUSE à nouveau la même expression", () => {
  const dsl = inputAndButton("Bonjour {{input1.value}}");
  // Actif : accepté.
  expectAccepted(dsl, EXPERIMENTAL);
  // Désactivé : refusé — la bascule est effective dans les deux sens.
  expectRefused(dsl, /expression dynamique/, STANDARD);
  expectRefused(dsl, /expression dynamique/, { allowExpressionsIn: false });
});

test("E2 — `allowQueriesIn` SEUL n'ouvre PAS les expressions de `message.text`", () => {
  // Les deux capacités restent INDÉPENDANTES (découplage P5.7.3.D2.A).
  expectRefused(inputAndButton("{{input1.value}}"), /expression dynamique/, {
    allowQueriesIn: true,
  });
});

// ===========================================================================
// GROUPE F — AUCUN IMPACT SUR LES ÉCRITURES GRIST
// ===========================================================================

test("F1 — le mode expérimental n'ajoute AUCUNE action d'écriture", async () => {
  const fs = await import("fs");
  const path = await import("path");
  const src = await fs.promises.readFile(
    require.resolve("@gristblocks/grist-bridge/src/onEventGuard.ts"),
    "utf8"
  );
  // La liste blanche reste identique : ni écriture Grist, ni nouvelle action.
  for (const interdit of ["AddRecord", "UpdateRecord", "RemoveRecord", "applyUserActions", "runScript"]) {
    expect(src).not.toMatch(new RegExp(`ALLOWED_ACTIONS[\\s\\S]{0,120}"${interdit}"`));
  }
});

// ===========================================================================
// GROUPE G — EXÉCUTION RÉELLE : l'expression est ÉVALUÉE par le moteur natif
//
// ⚠️ Ces tests montent le vrai couple `<App><GlobalInstances/></App>` et
// déclenchent l'événement `click` sur l'arbre natif : ils vérifient l'EFFET,
// pas l'acceptation du garde (groupes A–F).
//
// ⛔ Rappel : le moteur COMPILE et EXÉCUTE ce texte. Ce n'est pas une
// protection — c'est une capacité de développement sous drapeau.
// ===========================================================================

test("G1 — `{{input1.value}}` est un texte DYNAMIQUE : la notification suit l'Input", async () => {
  const { default: AntApp } = await import("antd/es/app");
  const { default: GlobalInstances } = await import(
    "lowcoder-design/src/components/GlobalInstances"
  );
  const { customAction } = await import("lowcoder-core");

  render(React.createElement(AntApp, null, React.createElement(GlobalInstances)));

  const build = (text: string, val: string) => ({
    ui: {
      layout: { i: layoutItem("i"), b: layoutItem("b", 0, 6) },
      items: {
        i: { compType: "input", name: "input1", comp: { defaultValue: val } },
        b: {
          compType: "button",
          name: "monBouton",
          comp: {
            text: "C",
            onEvent: [entry("click", "message", { text, level: "info", duration: "3" })],
          },
        },
      },
    },
  });

  /** Déclenche le clic et rend le texte de la DERNIÈRE notification. */
  const click = async (text: string, val: string): Promise<string> => {
    const store = new DslStore(build(text, val) as any, { allowExpressionsIn: true });
    const root: any = store.getRoot();
    const inp = root.children.ui.children.comp.children.items.children.i.children.comp;
    // Voie native : même appel que `compValueAdapter`.
    inp.children.value.executeMethod(
      customAction({ type: "execute", methodName: "setValue", params: [val] }, false)
    );
    const btn = root.children.ui.children.comp.children.items.children.b.children.comp;
    const dispatch = btn.children.onEvent.getView();
    await act(async () => {
      const r = dispatch("click");
      if (Array.isArray(r)) await Promise.allSettled(r);
    });
    const notices = Array.from(document.querySelectorAll(".ant-message-notice"));
    return notices.length ? (notices[notices.length - 1].textContent || "") : "";
  };

  // 1. Interpolation : « Bonjour » + la valeur de l'Input.
  expect(await click("Bonjour {{input1.value}}", "Alice")).toContain("Bonjour Alice");
  // 2. ⭐ La valeur CHANGE : la notification suit — c'est le comportement dynamique.
  expect(await click("Bonjour {{input1.value}}", "Bob")).toContain("Bonjour Bob");
  // 3. Expression NUE : la valeur seule.
  expect(await click("{{input1.value}}", "Zoe")).toContain("Zoe");
  // 4. Texte littéral : inchangé.
  expect(await click("texte fixe", "Zoe")).toContain("texte fixe");
});

// ===========================================================================
// GROUPE H — CONTRÔLE 1 : `onEvent` validé EXACTEMENT UNE FOIS, sans bypass
//
// ⚠️ Ce groupe vérifie une invariant STRUCTUREL, pas seulement des cas : le
// retrait de `onEvent` avant `checkSchema(ITEM_SCHEMA…)` (P5.8.C.3.EXP) ne doit
// pas créer de chemin où les restrictions de `onEventGuard` seraient évitées.
// ===========================================================================

test("H1 — `onEvent` est validé par UN SEUL chemin (appel unique)", async () => {
  const fs = await import("fs");
  const path = await import("path");
  const src = await fs.promises.readFile(require.resolve("@gristblocks/grist-bridge/src/dslGuard.ts"), "utf8");
  const code = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/\/\/.*/g, "");
  // Un seul APPEL (l'import et les commentaires sont exclus par le nettoyage).
  const appels = code.match(/checkOnEvent\(/g) || [];
  expect(appels.length).toBe(1);
});

test("H2 — aucune validation concurrente de `onEvent` dans le garde", async () => {
  const fs = await import("fs");
  const path = await import("path");
  const src = await fs.promises.readFile(require.resolve("@gristblocks/grist-bridge/src/dslGuard.ts"), "utf8");
  // `onEvent` n'apparaît PAS dans les schémas : il est retiré avant `checkSchema`.
  expect(src).not.toMatch(/onEvent:\s*"/);
  // Le retrait est bien celui qui préserve les autres clés.
  expect(src).toMatch(/withoutOnEvent/);
});

test("H3 — `withoutOnEvent` ne perd AUCUNE autre clé de `comp`", async () => {
  // Une clé perdue échapperait au schéma : ce test le détecte.
  const fs = await import("fs");
  const path = await import("path");
  const src = await fs.promises.readFile(require.resolve("@gristblocks/grist-bridge/src/dslGuard.ts"), "utf8");
  const fn = src.slice(src.indexOf("function withoutOnEvent"));
  const body = fn.slice(0, fn.indexOf("\n}"));
  // Reste par destructuration : les autres clés sont conservées.
  expect(body).toMatch(/const \{ onEvent: _omis, \.\.\.rest \} = obj;/);
  expect(body).toMatch(/return rest;/);
});

test("H4 — `runScript` reste refusé DANS LES DEUX MODES (Button et Input)", () => {
  // ⚠️ Chaque composant n'accepte QUE ses propres événements : on utilise
  // `click` pour le Button et `change` pour l'Input, sinon le refus porterait
  // sur l'ÉVÉNEMENT et non sur l'ACTION — le test passerait pour la mauvaise
  // raison.
  const rs = (evt: string) => [
    { name: evt, handler: { compType: "runScript", comp: { script: "return 1" } } },
  ];
  const btn = {
    ui: { layout: { k1: layoutItem("k1") }, items: { k1: { compType: "button", name: "b", comp: { text: "ok", onEvent: rs("click") } } } },
  };
  const inp = {
    ui: { layout: { k1: layoutItem("k1") }, items: { k1: { compType: "input", name: "i", comp: { defaultValue: "x", onEvent: rs("change") } } } },
  };
  for (const dsl of [btn, inp]) {
    expectRefused(dsl, /non autorisée/, STANDARD);
    expectRefused(dsl, /non autorisée/, EXPERIMENTAL);
  }
});

test("H5 — `onEvent` placé HORS de `comp` est refusé (hors emplacement natif)", () => {
  /*
    ⚠️ CHANGEMENT D'ATTENTE — P6.A.3-B2.

    Ce test attendait `/propriété inconnue/` : l'`onEvent` était refusé parce
    que la clé `onEvent` n'appartient pas à `ITEM_SCHEMA` (politique de liste
    blanche).

    ⚠️ Sous B2, une clé non déclarée est acceptée par défaut — le refus ne peut
    donc PLUS venir du schéma. La tentative de contournement reste néanmoins
    fermée par le contrôle DÉDIÉ ajouté en B2 : `checkNoOrphanOnEvent` refuse
    tout `onEvent` rencontré hors de son emplacement natif.

    ⚠️⚠️ MESURE PRÉALABLE — deux formes DISTINCTES, à ne pas confondre :

      (a) `onEvent` sous une clé AUTRE que `onEvent` au niveau item, p.ex.
              items.k1.zz.onEvent
          → REFUSÉ par `checkNoOrphanOnEvent`
            (« onEvent » hors emplacement natif). C'est le cas testé ici.

      (b) `onEvent` DIRECTEMENT au niveau de l'item (frère de `comp`) :
              items.k1.onEvent
          → ✅ REFUSÉ depuis le correctif ci-dessous.

    ## ⚠️ Le trou (b) a été FERMÉ — l'assertion est donc inversée

    `checkSchema` écartait la clé `onEvent` (`if (key === "onEvent") continue;`)
    au motif qu'elle est validée par son propre parcours. Mais ce parcours
    (`assertOnEventForComp`) ne reçoit que `item.comp` : un `onEvent` posé au
    niveau de l'ITEM traversait `checkSchema` sans être ni retiré, ni contrôlé.

    Mesuré avant correctif : `items.k1.onEvent` portant `runScript` était
    **ACCEPTÉ**, alors que la même chose sous une clé arbitraire était refusée.
    La clé était simplement IGNORÉE, pas validée.

    Correctif : `checkSchema` refuse désormais la PRÉSENCE de la clé `onEvent`
    (`DslGuardError` « hors emplacement natif »). Deux pièges rencontrés :
    appeler `checkNoOrphanOnEvent` sur la VALEUR ne suffit pas — cette fonction
    cherche un `onEvent` DANS la valeur, jamais la clé qui la porte.

    ⚠️ Ce trou n'était pas exploitable : `GridItemComp.childrenMap` vaut
    `{ name, comp }` (gridItemComp.tsx:32-34) — le moteur natif ne lit jamais
    `onEvent` à ce niveau. Mais un contrôle ne doit pas reposer sur ce détail
    d'implémentation.

    ⚠️ L'assertion de sécurité n'est PAS affaiblie : les formes (a) et (b) sont
    toutes deux refusées, dans les DEUX modes.
  */
  const sousCleArbitraire = {
    ui: {
      layout: { k1: layoutItem("k1") },
      items: {
        k1: {
          compType: "button",
          name: "b",
          comp: { text: "ok" },
          // ⚠️ Sous une clé AUTRE que `onEvent` : visitée par le contrôle dédié.
          quelqueChose: { onEvent: [{ name: "click" }] },
        },
      },
    },
  };
  expectRefused(sousCleArbitraire, /onEvent.*hors emplacement natif/, EXPERIMENTAL);
  expectRefused(sousCleArbitraire, /onEvent.*hors emplacement natif/, STANDARD);

  /*
    ⚠️ FORME (b) — `onEvent` au niveau de l'ITEM (frère de `comp`).

    ⚠️ Ce test FIGEAIT un trou (assertion `not.toThrow()`), comme prévu par sa
    propre consigne : « il échouera dès que dslGuard.ts fermera ce chemin ».
    Le chemin est fermé — l'assertion est donc INVERSÉE, pas supprimée.

    Avant correctif : ACCEPTÉ (la clé était ignorée par `checkSchema`).
    Après correctif : REFUSÉ (« hors emplacement natif »), dans les deux modes.
  */
  const auNiveauItem = {
    ui: {
      layout: { k1: layoutItem("k1") },
      items: {
        k1: {
          compType: "button",
          name: "b",
          comp: { text: "ok" },
          onEvent: [{ name: "click" }],
        },
      },
    },
  };
  expectRefused(auNiveauItem, /onEvent.*hors emplacement natif/, STANDARD);
  expectRefused(auNiveauItem, /onEvent.*hors emplacement natif/, EXPERIMENTAL);
});

// ===========================================================================
// GROUPE I — R4 : le drapeau dans un widget Grist embarqué
//
// ⚠️ Un widget Grist s'exécute dans une IFRAME. Tous les drapeaux sont lus sur
// `window.location.search` de CETTE iframe — donc l'URL que l'utilisateur
// déclare pour le widget.
// ===========================================================================

test("R4 — le drapeau est lu sur la search de la page (donc de l'iframe widget)", async () => {
  const { isExperimentalExpressionsAllowed } = await import("@gristblocks/grist-bridge");
  // Avec le paramètre : actif.
  expect(isExperimentalExpressionsAllowed("?gbExperimentalExpressions=1")).toBe(true);
  // Sans : inactif — le widget garde le refus strict par défaut.
  expect(isExperimentalExpressionsAllowed("")).toBe(false);
  // `?access=full` (injecté par Grist) ne l'active PAS : les deux sont distincts.
  expect(isExperimentalExpressionsAllowed("?access=full")).toBe(false);
});

test("R4 — le drapeau n'altère PAS l'identité « widget »", async () => {
  const { isWidgetContext, deriveGuardCapabilities } = await import("@gristblocks/grist-bridge");
  // Un widget RESTE un widget avec le drapeau : `?demo=1` est le seul discriminant.
  expect(isWidgetContext("?gbExperimentalExpressions=1")).toBe(true);
  expect(isWidgetContext("")).toBe(true);
  expect(isWidgetContext("?demo=1")).toBe(false);

  // Et les capacités du widget : queries autorisées dans les deux cas,
  // expressions ouvertes par le SEUL drapeau.
  const avec = deriveGuardCapabilities("?gbExperimentalExpressions=1");
  const sans = deriveGuardCapabilities("");
  expect(avec.allowQueriesIn).toBe(true);
  expect(sans.allowQueriesIn).toBe(true);
  /*
    ⚠️ `?demo=1` n'y change RIEN (corrigé le 14/12) : la condition
    `!demo || …` rendait le mode autonome inutilisable, puisqu'il refusait le
    DSL de départ du Studio — qui contient une Query `grist`. La capacité ne
    borne que la présence des Queries, pas leur contenu (voir `querySchema`).
  */
  expect(deriveGuardCapabilities("?demo=1").allowQueriesIn).toBe(true);
  expect(avec.allowExpressionsIn).toBe(true);
  expect(sans.allowExpressionsIn).toBe(false);
});
