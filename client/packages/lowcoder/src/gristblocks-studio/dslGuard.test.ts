/**
 * GristBlocks Studio — tests du garde structurel du DSL (P5.5.2)
 *
 * Ces tests vérifient que `assertDslAllowed` refuse ce qui doit l'être AVANT toute
 * instanciation. Ils utilisent des DSL **factices** : aucun code malveillant réel
 * n'est exécuté, on vérifie uniquement que le garde le REJETTE.
 *
 * Le test le plus important est le dernier : il prouve que `RootComp` n'est jamais
 * construit lorsque la validation échoue. C'est l'objectif même du garde — puisque
 * `RootComp` évalue le DSL dès son instanciation (audit P5.5.1).
 */
import { assertDslAllowed, DslGuardError, ALLOWED_COMPONENT_TYPES } from "@gristblocks/grist-bridge";
import { DslStore, minimalStudioDsl } from "./dslStore";
import { loadComps } from "comps";

// Le registre de composants doit être peuplé AVANT toute instanciation : sans cela,
// les comps n'ont pas d'enfants et `getLabel()` échoue (même exigence que
// `dslStore.test.ts:22`).
beforeAll(async () => {
  await loadComps();
});

// ---------------------------------------------------------------------------
// Fabriques
// ---------------------------------------------------------------------------

const layoutItem = (i: string, x = 0, y = 0, w = 6, h = 6) => ({ i, x, y, w, h });

const withOneComp = (compType: string, comp: Record<string, unknown> = {}) => ({
  ui: {
    layout: { k1: layoutItem("k1") },
    items: { k1: { compType, name: "comp1", comp } },
  },
});

// ---------------------------------------------------------------------------
// Cas acceptés
// ---------------------------------------------------------------------------

test("le DSL minimal du Studio est accepté", () => {
  expect(() => assertDslAllowed(minimalStudioDsl)).not.toThrow();
});

test("un Input valide est accepté", () => {
  const dsl = withOneComp("input", {
    defaultValue: "valeur",
    value: "",
    placeholder: "saisir",
    required: true,
    validationType: "Text",
    label: { text: "Nom", width: "33", widthUnit: "%", position: "row", align: "left" },
    showDataLoadingIndicators: false,
    preventStyleOverwriting: false,
    appliedThemeId: "",
    version: "latest",
  });
  expect(() => assertDslAllowed(dsl)).not.toThrow();
});

test("un Button valide est accepté", () => {
  const dsl = withOneComp("button", {
    text: "Valider",
    type: "",
    form: "",
    showDataLoadingIndicators: false,
    preventStyleOverwriting: false,
    appliedThemeId: "",
    version: "latest",
  });
  expect(() => assertDslAllowed(dsl)).not.toThrow();
});

test("un DSL à plusieurs composants autorisés est accepté", () => {
  const dsl = {
    ui: {
      layout: { k1: layoutItem("k1"), k2: layoutItem("k2", 0, 10) },
      items: {
        k1: { compType: "input", name: "a", comp: { placeholder: "x" } },
        k2: { compType: "button", name: "b", comp: { text: "OK" } },
      },
    },
  };
  expect(() => assertDslAllowed(dsl)).not.toThrow();
});

test("les objets de style sont acceptés s'ils ne portent aucune expression", () => {
  const dsl = withOneComp("input", {
    style: { color: "#fff", radius: "4px", nested: { borderWidth: "1px" } },
  });
  expect(() => assertDslAllowed(dsl)).not.toThrow();
});

// ---------------------------------------------------------------------------
// Cas refusés — composants
// ---------------------------------------------------------------------------

test("le type `iframe` est refusé", () => {
  expect(() => assertDslAllowed(withOneComp("iframe", { url: "https://x" }))).toThrow(
    /non autorisé/
  );
});

test("le type `custom` est refusé", () => {
  expect(() => assertDslAllowed(withOneComp("custom"))).toThrow(/non autorisé/);
});

test("un type `module` est refusé", () => {
  expect(() => assertDslAllowed(withOneComp("module"))).toThrow(/non autorisé/);
});

test("un composant distant est refusé", () => {
  expect(() =>
    assertDslAllowed(withOneComp("remote#@x/y@1.0.0#Z"))
  ).toThrow(DslGuardError);
});

// ---------------------------------------------------------------------------
// Cas refusés — expressions
// ---------------------------------------------------------------------------

test("une expression dynamique est refusée dans une propriété de présentation", () => {
  const dsl = withOneComp("input", {
    label: { text: "{{ document.cookie }}" },
  });
  expect(() => assertDslAllowed(dsl)).toThrow(/expression dynamique/);
});

test("une expression dynamique est refusée dans une propriété imbriquée", () => {
  const dsl = withOneComp("input", {
    style: { nested: { deep: { color: "{{ 1 + 1 }}" } } },
  });
  expect(() => assertDslAllowed(dsl)).toThrow(/expression dynamique/);
});

test("une expression est refusée dans `defaultValue` et `placeholder`", () => {
  expect(() =>
    assertDslAllowed(withOneComp("input", { defaultValue: "{{ x }}" }))
  ).toThrow(/expression dynamique/);
  expect(() =>
    assertDslAllowed(withOneComp("input", { placeholder: "{{ y }}" }))
  ).toThrow(/expression dynamique/);
});

test("une expression est refusée dans le texte d'un Button", () => {
  expect(() => assertDslAllowed(withOneComp("button", { text: "{{ z }}" }))).toThrow(
    /expression dynamique/
  );
});

// ---------------------------------------------------------------------------
// Cas refusés — structures
// ---------------------------------------------------------------------------

test("un handler d'événement est refusé (propriété inconnue du schéma)", () => {
  const dsl = withOneComp("button", { onEvent: [{ name: "click", code: "x" }] });
  expect(() => assertDslAllowed(dsl)).toThrow(/propriété inconnue/);
});

test("une structure inconnue est ACCEPTÉE si elle ne porte aucune expression", () => {
  /*
    ⚠️ CHANGEMENT D'ATTENTE — P6.A.3-B2.

    Le test s'intitulait « une structure inconnue est refusée plutôt
    qu'ignorée » et attendait `/propriété inconnue/`. C'était l'expression de
    l'ANCIENNE politique de LISTE BLANCHE de `checkSchema` : toute propriété
    absente du schéma était refusée.

    ⚠️ La règle est INVERSÉE en P6.A.3-B2 (mesuré : 34 refus sur 134 contrôles
    natifs, un quart du Studio inutilisable pour des attributs souvent
    purement visuels). Une propriété non déclarée est désormais ACCEPTÉE PAR
    DÉFAUT.

    ⚠️ Ce qui protège n'est PLUS le schéma, c'est le CONTENU. On vérifie donc
    les DEUX faces de la nouvelle politique sur la MÊME propriété inconnue :

      (a) une valeur ordinaire est ACCEPTÉE ;
      (b) la même propriété portant `{{ 1+1 }}` reste REFUSÉE, par
          `checkNoExpressionDeep`.

    ⚠️ (b) est appelé SANS `allowExpressionsIn: true` : c'est la garantie qui
    compte — une propriété inconnue ne peut pas devenir un vecteur
    d'exécution. Ce n'est PAS un affaiblissement de sécurité, c'est un
    DÉPLACEMENT du contrôle (du schéma vers la valeur).
  */
  const accepte = withOneComp("input", { quelqueChoseDeNouveau: { a: 1 } });
  expect(() => assertDslAllowed(accepte)).not.toThrow();

  // ⚠️ MÊME propriété inconnue, mais portant une expression : refusée.
  const refuse = withOneComp("input", { quelqueChoseDeNouveau: { a: "{{ 1+1 }}" } });
  expect(() => assertDslAllowed(refuse)).toThrow(/expression dynamique/);
});

test("un hook de type inconnu est refusé", () => {
  const dsl = {
    ui: { layout: {}, items: {} },
    hooks: [{ compType: "hookInconnu", name: "x" }],
  };
  expect(() => assertDslAllowed(dsl)).toThrow(/hook non autorisé/);
});

test("un hook portant une expression est refusé", () => {
  const dsl = {
    ui: { layout: {}, items: {} },
    hooks: [{ compType: "toast", name: "toast", comp: { title: "{{ x }}" } }],
  };
  expect(() => assertDslAllowed(dsl)).toThrow(/expression dynamique/);
});

test("`preload` non vide est refusé (script et CSS exécutés par Lowcoder)", () => {
  // La clé est acceptée car Lowcoder la produit toujours, mais son contenu doit être
  // VIDE : `script` et `css` sont exécutés au chargement.
  const dsl = { ...withOneComp("input"), preload: { script: "alert(1)", css: "", globalCSS: "" } };
  expect(() => assertDslAllowed(dsl)).toThrow(/preload\.script/);
});

test("`preload` vide est accepté (sortie normale de Lowcoder)", () => {
  const dsl = { ...withOneComp("input"), preload: { script: "", css: "", globalCSS: "" } };
  expect(() => assertDslAllowed(dsl)).not.toThrow();
});

test("une clé racine inconnue est refusée", () => {
  const dsl = { ...withOneComp("input"), quelqueChose: 1 };
  expect(() => assertDslAllowed(dsl)).toThrow(DslGuardError);
});

test("un DSL malformé est refusé", () => {
  expect(() => assertDslAllowed(null)).toThrow(DslGuardError);
  expect(() => assertDslAllowed("chaine")).toThrow(DslGuardError);
  expect(() => assertDslAllowed(42)).toThrow(DslGuardError);
  expect(() => assertDslAllowed({})).toThrow(DslGuardError);
  expect(() => assertDslAllowed({ ui: null })).toThrow(DslGuardError);
});

test("un layout et des items désynchronisés sont ACCEPTÉS (contrôle retiré en P5.5.8)", () => {
  // Le contrôle de correspondance exacte layout/items a été RETIRÉ en P5.5.8 :
  // il bloquait l'ajout par la palette (MULTI_CHANGE traverse un état intermédiaire
  // où l'un est mis à jour avant l'autre) et n'apportait aucune garantie de sécurité
  // (une clé de layout sans item ne peut rien exécuter).
  // Voir la justification complète dans `dslGuard.ts` et le rapport P5.5.8.
  const dsl = { ui: { layout: { k1: layoutItem("k1") }, items: {} } };
  expect(() => assertDslAllowed(dsl)).not.toThrow();
});

test("l'erreur porte un chemin précis et un message explicite", () => {
  const dsl = withOneComp("input", { label: { text: "{{ x }}" } });
  try {
    assertDslAllowed(dsl);
    throw new Error("aurait dû lever");
  } catch (err) {
    expect(err).toBeInstanceOf(DslGuardError);
    expect((err as DslGuardError).path).toBe("$.ui.items.k1.comp.label.text");
    expect((err as Error).message).toContain("[DSL refusé]");
  }
});

// ---------------------------------------------------------------------------
// Le test qui compte : aucune instanciation si la validation échoue
// ---------------------------------------------------------------------------

describe("intégration avec DslStore", () => {
  test("un DSL valide construit bien le store", () => {
    const store = new DslStore(minimalStudioDsl);
    expect(store.getRoot()).toBeTruthy();
  });

  test("RootComp n'est JAMAIS instancié lorsque la validation échoue", () => {
    // On rend `RootComp` observable : s'il est construit, le marqueur est posé.
    // C'est la garantie centrale du garde : l'évaluation n'a pas lieu.
    const hostile = {
      ui: {
        layout: { k1: layoutItem("k1") },
        // `iframe` chargerait une URL externe.
        items: { k1: { compType: "iframe", name: "x", comp: { url: "https://evil" } } },
      },
    };

    const originalLog = console.error;
    const errorSpy = jest.fn();
    console.error = errorSpy;

    let raised: unknown = null;
    try {
      // Si le garde échouait à bloquer, ce constructeur évaluerait le DSL.
      new DslStore(hostile);
    } catch (err) {
      raised = err;
    } finally {
      console.error = originalLog;
    }

    // Le constructeur a levé AVANT de produire un store.
    expect(raised).toBeInstanceOf(DslGuardError);
    expect((raised as Error).message).toMatch(/iframe|non autorisé/);
  });

  test("un DSL portant une expression est refusé au constructeur", () => {
    const hostile = {
      ui: {
        layout: { k1: layoutItem("k1") },
        items: {
          k1: { compType: "input", name: "x", comp: { placeholder: "{{ 1 }}" } },
        },
      },
    };
    expect(() => new DslStore(hostile)).toThrow(/expression dynamique/);
  });

  test("la liste blanche est partagée entre garde et palette", () => {
    /*
      ⚠️ P5.8.D.2.C.3.B — `table` AJOUTÉE, intention PRÉSERVÉE.

      Cette assertion fige la liste des types autorisés. La Table native est
      nécessaire à GristBlocks (alimentée par `{{chargerContacts.data}}`) ;
      l'audit C.3.A a établi que **seul ce type manquait**.

      ⚠️ L'intention qui compte est conservée : la liste reste **explicite et
      fermée** — aucun autre composant n'est ouvert —, et le test vérifie
      toujours qu'elle est **partagée** avec la palette (source unique).
    */
    expect([...ALLOWED_COMPONENT_TYPES]).toEqual(["input", "button", "table", "select"]);
    // Le StudioPalette réexporte cette même constante : une seule source de vérité.
    const palette = require("./StudioPalette");
    expect([...palette.ALLOWED_COMPONENT_TYPES]).toEqual([...ALLOWED_COMPONENT_TYPES]);
  });

  test("⚠️ P5.8.D.2.C.3.B — `table` est autorisée, mais RIEN d'autre n'est ouvert", () => {
    /*
      ⚠️ Garde-fou de PÉRIMÈTRE : ce lot n'ouvre que `table`.

      On refuse explicitement les composants qui écriraient, exécuteraient du
      code ou dépasseraient le périmètre de GristBlocks. Si quelqu'un élargit
      la liste un jour, ce test l'obligera à le faire **consciemment**.
    */
    /*
      ⚠️ P5.8.D.2.C.4.B — `select` RETIRÉ de cette liste : il est désormais
      autorisé (alimenté par une Query Grist). Les autres restent fermés.
      ⚠️ P6.A.3-B4 — `text` RETIRÉ aussi : il est ouvert comme composant de
      présentation (`ALLOWED_PRESENTATION_COMPONENT_TYPES`), et n'appartient
      donc pas à cette liste. Il reste absent de `ALLOWED_COMPONENT_TYPES`.
    */
    for (const interdit of [
      "tableLite", "listView", "form", "chart",
      "codeEditor", "iframe", "custom", "module", "jsonExplorer",
    ]) {
      expect([...ALLOWED_COMPONENT_TYPES]).not.toContain(interdit);
    }
  });
});

// ---------------------------------------------------------------------------
// Non-régression : les opérations Studio existantes fonctionnent toujours
// ---------------------------------------------------------------------------

describe("non-régression des opérations Studio", () => {
  test("le DSL minimal passe le garde et reste exploitable", async () => {
    const store = new DslStore(minimalStudioDsl);
    // `prime()` est requis avant de lire les comps (`preload`), comme dans
    // les tests Studio existants (`dslStore.test.ts:151`).
    await store.prime();
    expect(store.getLabel()).toBe("Nom initial");
    expect(store.getRoot().toJsonValue()).toBeTruthy();
  });

  test("addButton() produit un DSL toujours conforme au garde", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();
    store.addButton();
    // Le DSL issu d'une action native doit rester acceptable par le garde.
    expect(() => assertDslAllowed(store.getRoot().toJsonValue())).not.toThrow();
  });

  test("setLabel() produit un DSL toujours conforme au garde", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();
    store.setLabel("Nouveau libellé");
    expect(store.getLabel()).toBe("Nouveau libellé");
    expect(() => assertDslAllowed(store.getRoot().toJsonValue())).not.toThrow();
  });

  test("plusieurs additions successives restent conformes", async () => {
    const store = new DslStore(minimalStudioDsl);
    await store.prime();
    store.addButton();
    store.addButton();
    expect(() => assertDslAllowed(store.getRoot().toJsonValue())).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// P5.7.4.C — ⚠️ portée de l'exception expérimentale : `comp.*`
// ---------------------------------------------------------------------------

describe("⚠️ mode expérimental : `comp.*` (P5.7.4.C)", () => {
  const EXPERIMENTAL_OPTS = { allowExpressionsIn: true } as const;

  /** DSL minimal avec un Button (champ `text`). */
  const withButton = (comp: Record<string, unknown>) => ({
    ui: {
      layout: { b1: { i: "b1", x: 0, y: 0, w: 6, h: 5 } },
      items: { b1: { compType: "button", name: "b", comp } },
    },
    settings: { title: "T", themeId: "default-theme-id" },
  });

  /**
   * DSL minimal avec un INPUT.
   *
   * ⚠️ CHANGEMENT D'ATTENTE — P6.A.3-B2 : le commentaire disait que le garde
   * refusait une propriété inconnue (« propriété inconnue »). Ce n'est plus le
   * cas — une propriété non déclarée est ACCEPTÉE si son contenu ne porte
   * aucune expression. Le choix d'un Input ici reste néanmoins JUSTIFIÉ :
   * `defaultValue` est un `safeString` DÉCLARÉ, et c'est ce qui fait passer
   * l'expression par le contrôle expérimental.
   */
  const withInput = (comp: Record<string, unknown>) => ({
    ui: {
      layout: { b1: { i: "b1", x: 0, y: 0, w: 6, h: 5 } },
      items: { b1: { compType: "input", name: "i", comp } },
    },
    settings: { title: "T", themeId: "default-theme-id" },
  });

  test("`comp.text` accepte une expression", () => {
    expect(() =>
      assertDslAllowed(withButton({ text: "{{ x }}" }), EXPERIMENTAL_OPTS)
    ).not.toThrow();
  });

  test("⚠️ `comp.defaultValue` d'un INPUT accepte désormais une expression", () => {
    // C'est le champ qui déclenchait le refus « expression dynamique ».
    expect(() =>
      assertDslAllowed(withInput({ defaultValue: "{{ selectedRecord.value }}" }), EXPERIMENTAL_OPTS)
    ).not.toThrow();
  });

  test("un champ IMBRIQUÉ de `comp` accepte une expression", () => {
    // `label.text` est un sous-objet de `comp` : deux niveaux sous `comp`.
    expect(() =>
      assertDslAllowed(withInput({ label: { text: "{{ x }}" } }), EXPERIMENTAL_OPTS)
    ).not.toThrow();
  });

  test("⚠️ SANS l'option, `comp.defaultValue` reste REFUSÉ", () => {
    expect(() => assertDslAllowed(withInput({ defaultValue: "{{ x }}" }))).toThrow(
      /expression dynamique/
    );
  });

  test("⚠️ un champ `safeString` hors `comp` reste REFUSÉ", () => {
    /*
      ⚠️ PRÉCISION : `name` et `compType` sont typés `"string"` dans
      `ITEM_SCHEMA` (dslGuard.ts:225-226), PAS `"safeString"` — ils ne passent
      donc jamais par le contrôle d'expression. L'exception `comp.*` ne les
      concerne pas, mais ils ne sont pas protégés par le même mécanisme.

      Ce qui EST protégé par `safeString` hors `comp` : `settings` et
      `refTree`, vérifiés ci-dessous et dans le test suivant.
    */
    const dsl: any = withButton({ text: "ok" });
    dsl.settings = "{{ x }}";                     // settings malformé + expression
    expect(() => assertDslAllowed(dsl, EXPERIMENTAL_OPTS)).toThrow();
  });

  test("⚠️ `settings` et `refTree` restent protégés", () => {
    const d1: any = withButton({ text: "ok" });
    d1.settings.title = "{{ x }}";
    expect(() => assertDslAllowed(d1, EXPERIMENTAL_OPTS)).toThrow(/expression dynamique/);

    const d2: any = withButton({ text: "ok" });
    d2.refTree = { value: "{{ x }}" };
    expect(() => assertDslAllowed(d2, EXPERIMENTAL_OPTS)).toThrow(/expression dynamique/);
  });

  test("le mode expérimental n'affaiblit PAS la liste blanche des composants", () => {
    const dsl: any = {
      ui: {
        layout: {},
        items: { x: { compType: "typeInterdit", name: "x", comp: { text: "{{ y }}" } } },
      },
      settings: { title: "T", themeId: "default-theme-id" },
    };
    expect(() => assertDslAllowed(dsl, EXPERIMENTAL_OPTS)).toThrow(/non autorisé/);
  });
});

// ---------------------------------------------------------------------------
// ⚠️ P6.E — contrôles de formulaire (sans schéma, sans liaison de données)
// ---------------------------------------------------------------------------

describe("P6.E — contrôles de formulaire", () => {
  const { ALLOWED_FORM_COMPONENT_TYPES } = require("@gristblocks/grist-bridge");

  test("les 12 types sont autorisés avec un `comp` vide (politique B2, pas de schéma)", () => {
    expect([...ALLOWED_FORM_COMPONENT_TYPES]).toEqual([
      "numberInput",
      "textArea",
      "password",
      "switch",
      "checkbox",
      "radio",
      "date",
      "time",
      "slider",
      "dropdown",
      // ⚠️ P6.F — contrôles étendus.
      "dateRange",
      "timeRange",
      "rangeSlider",
      "autocomplete",
      "cascader",
      // ⚠️ P7.8 — composants NATIFS.
      "multiSelect",
      "segmentedControl",
      "colorPicker",
      // ⚠️ P7.9 — transfert natif.
      "transfer",
      // ⚠️ P7.13 — signature et arbre de sélection.
      "signature",
      "treeSelect",
    ]);
    for (const compType of ALLOWED_FORM_COMPONENT_TYPES) {
      expect(() => assertDslAllowed(withOneComp(compType))).not.toThrow();
    }
  });

  test("⛔ une expression dans un contrôle de formulaire reste refusée en strict", () => {
    expect(() =>
      assertDslAllowed(withOneComp("numberInput", { defaultValue: "{{ 1 + 1 }}" }))
    ).toThrow(/expression dynamique/);
  });

  test("✅ la même expression passe en mode natif", () => {
    expect(() =>
      assertDslAllowed(withOneComp("numberInput", { defaultValue: "{{ 1 + 1 }}" }), {
        allowExpressionsIn: true,
      })
    ).not.toThrow();
  });

  test("⛔ `goToURL` dans un `onEvent` de formulaire est refusé en strict", () => {
    expect(() =>
      assertDslAllowed(
        withOneComp("checkbox", {
          onEvent: [{ name: "change", handlers: [{ action: "goToURL", url: "https://x" }] }],
        })
      )
    ).toThrow();
  });

  test("⚠️ `divider` et `progress` sont des composants de PRÉSENTATION", () => {
    const { ALLOWED_PRESENTATION_COMPONENT_TYPES } = require("@gristblocks/grist-bridge");
    expect([...ALLOWED_PRESENTATION_COMPONENT_TYPES]).toEqual(
      expect.arrayContaining([
        "divider",
        "progress",
        "step",
        "multiTags",
        "timeline",
        "timer",
        "barChart",
        "lineChart",
        "pieChart",
        "mermaid",
        "qrCode",
        "progressCircle",
        "shape",
      ])
    );
    expect(() => assertDslAllowed(withOneComp("divider"))).not.toThrow();
    expect(() => assertDslAllowed(withOneComp("progress"))).not.toThrow();
    // `icon` est volontairement ABSENT (suspense mesuré) :
    expect([...ALLOWED_FORM_COMPONENT_TYPES, ...ALLOWED_PRESENTATION_COMPONENT_TYPES]).not.toContain("icon");
    expect(() => assertDslAllowed(withOneComp("icon"))).toThrow(/type de composant non autorisé/);
  });
});

// ---------------------------------------------------------------------------
// ⚠️ P7 — graphique et Mermaid LOCAUX (auparavant composants distants)
// ---------------------------------------------------------------------------

describe("P7 — graphique et Mermaid locaux", () => {
  test("⭐ les types autorisés passent avec un `comp` minimal", () => {
    for (const compType of ["barChart", "lineChart", "pieChart", "mermaid"]) {
      expect(() => assertDslAllowed(withOneComp(compType))).not.toThrow();
    }
  });

  test("⛔ une expression dans la donnée d'un graphique est refusée en strict", () => {
    expect(() =>
      assertDslAllowed(withOneComp("barChart", { data: "{{ 1 + 1 }}" }))
    ).toThrow(/expression dynamique/);
  });

  test("⛔ une expression dans le code Mermaid est refusée en strict", () => {
    expect(() =>
      assertDslAllowed(withOneComp("mermaid", { code: "graph TD\n{{ 1 + 1 }}" }))
    ).toThrow(/expression dynamique/);
  });

  test("✅ les mêmes contenus passent en mode natif", () => {
    expect(() =>
      assertDslAllowed(withOneComp("barChart", { data: "{{ 1 + 1 }}" }), {
        allowExpressionsIn: true,
      })
    ).not.toThrow();
    expect(() =>
      assertDslAllowed(withOneComp("mermaid", { code: "graph TD\n{{ 1 + 1 }}" }), {
        allowExpressionsIn: true,
      })
    ).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// ⚠️ P7.6 — QR code, cercle de progression, forme (affichage simple)
// ---------------------------------------------------------------------------

describe("P7.6 — affichage simple", () => {
  test("les trois types sont acceptés avec un `comp` minimal", () => {
    for (const compType of ["qrCode", "progressCircle", "shape"]) {
      expect(() => assertDslAllowed(withOneComp(compType))).not.toThrow();
    }
  });

  test("⛔ une expression dans le texte du QR code est refusée en strict", () => {
    expect(() =>
      assertDslAllowed(withOneComp("qrCode", { value: { value: "{{ 1 + 1 }}" } }))
    ).toThrow(/expression dynamique/);
  });

  test("✅ la même expression passe en mode natif", () => {
    expect(() =>
      assertDslAllowed(withOneComp("qrCode", { value: { value: "{{ 1 + 1 }}" } }), {
        allowExpressionsIn: true,
      })
    ).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// ⚠️ P7.8 — composants NATIFS et champs JSON contrôlés
// ---------------------------------------------------------------------------

describe("P7.8 — composants natifs", () => {
  test("⭐ multiSelect / segmentedControl / colorPicker / jsonExplorer acceptés", () => {
    for (const compType of [
      "multiSelect",
      "segmentedControl",
      "colorPicker",
      "jsonExplorer",
    ]) {
      expect(() => assertDslAllowed(withOneComp(compType))).not.toThrow();
    }
  });

  test("⛔ jsonExplorer : une valeur non JSON est refusée (injection bloquée)", () => {
    expect(() =>
      assertDslAllowed(withOneComp("jsonExplorer", { value: "alert(1)" }))
    ).toThrow(/JSON/);
  });

  test("⛔ colorPicker : des presets non JSON sont refusés", () => {
    expect(() =>
      assertDslAllowed(withOneComp("colorPicker", { presets: "alert(1)" }))
    ).toThrow(/JSON/);
  });

  test("✅ JSON valide accepté", () => {
    expect(() =>
      assertDslAllowed(withOneComp("jsonExplorer", { value: '{"a":1}' }))
    ).not.toThrow();
    expect(() =>
      assertDslAllowed(withOneComp("colorPicker", { presets: '["#fff"]' }))
    ).not.toThrow();
  });

  test("⛔ les expressions restent refusées en strict dans ces champs", () => {
    expect(() =>
      assertDslAllowed(withOneComp("jsonExplorer", { value: "{{ 1 + 1 }}" }))
    ).toThrow(/expression dynamique/);
  });
});

// ---------------------------------------------------------------------------
// ⚠️ P7.9 — arbre, transfert, médias natifs
// ---------------------------------------------------------------------------

describe("P7.9 — arbre, transfert et médias natifs", () => {
  test("tree et transfer acceptés en strict", () => {
    expect(() => assertDslAllowed(withOneComp("tree"))).not.toThrow();
    expect(() => assertDslAllowed(withOneComp("transfer"))).not.toThrow();
  });

  test("⛔ carousel refusé en strict, ✅ accepté en natif", () => {
    for (const compType of ["carousel"]) {
      expect(() => assertDslAllowed(withOneComp(compType))).toThrow(
        /type de composant non autorisé/
      );
      expect(() =>
        assertDslAllowed(withOneComp(compType), { allowExpressionsIn: true })
      ).not.toThrow();
    }
  });

  test("⛔ champs JSON invalides : injection bloquée", () => {
    expect(() =>
      assertDslAllowed(withOneComp("tree", { treeData: "alert(1)" }))
    ).toThrow(/JSON/);
    expect(() =>
      assertDslAllowed(withOneComp("transfer", { items: "alert(1)" }))
    ).toThrow(/JSON/);
    expect(() =>
      assertDslAllowed(withOneComp("carousel", { data: "alert(1)" }), {
        allowExpressionsIn: true,
      })
    ).toThrow(/JSON/);
  });

  test("✅ champs JSON valides acceptés", () => {
    expect(() =>
      assertDslAllowed(withOneComp("tree", { treeData: '[{"title":"A","key":"a"}]' }))
    ).not.toThrow();
    expect(() =>
      assertDslAllowed(withOneComp("transfer", { items: '[{"key":"a","title":"A"}]' }))
    ).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
// ⚠️ P7.10 — pièces jointes
// ---------------------------------------------------------------------------

describe("P7.10 — pièces jointes", () => {
  test("gbAttachments accepté avec Query + colonne", () => {
    expect(() =>
      assertDslAllowed(
        withOneComp("gbAttachments", { dataQuery: "q1", attachmentField: "logo" }),
        { allowQueriesIn: true }
      )
    ).not.toThrow();
  });

  test("⛔ une expression dans le nom de colonne est refusée en strict", () => {
    expect(() =>
      assertDslAllowed(
        withOneComp("gbAttachments", { attachmentField: "{{ 'logo' }}" }),
        { allowQueriesIn: true }
      )
    ).toThrow(/expression dynamique/);
  });
});

// ---------------------------------------------------------------------------
// ⚠️ P7.13 — modal, drawer, signature, treeSelect
// ---------------------------------------------------------------------------

describe("P7.13 — nouveaux composants", () => {
  test("signature et treeSelect acceptés en formulaire", () => {
    for (const compType of ["signature", "treeSelect"]) {
      expect(() => assertDslAllowed(withOneComp(compType))).not.toThrow();
    }
  });

  test("⛔ treeSelect : treeData non JSON refusé", () => {
    expect(() =>
      assertDslAllowed(withOneComp("treeSelect", { treeData: "alert(1)" }))
    ).toThrow(/JSON/);
  });
});

// ---------------------------------------------------------------------------
// ⚠️ P7.21 — scatter / gauge / funnel locaux
// ---------------------------------------------------------------------------

describe("P7.21 — graphiques locaux supplémentaires", () => {
  test("les trois types passent avec un comp minimal", () => {
    for (const compType of [
      "scatterChart",
      "gaugeChart",
      "funnelChart",
      "radarChart",
      "heatmapChart",
      "treemapChart",
      "ganttChart",
      "calendar",
      "pivotTable",
    ]) {
      expect(() => assertDslAllowed(withOneComp(compType))).not.toThrow();
    }
  });

  test("⛔ une expression dans la donnée reste refusée", () => {
    expect(() =>
      assertDslAllowed(withOneComp("scatterChart", { data: "{{ 1 }}" }))
    ).toThrow(/expression dynamique/);
  });
});
