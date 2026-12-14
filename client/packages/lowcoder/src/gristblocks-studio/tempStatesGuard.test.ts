/**
 * GristBlocks — P5.6.8 / D3.2 : validation de `tempStates`.
 *
 * `tempStates` expose des valeurs NOMMÉES au moteur d'expressions natif. Le nom
 * devient donc une clé accessible dans `{{…}}`, et le contenu décodé est
 * exposé. Ces tests vérifient que le garde encadre les deux.
 */
import { assertDslAllowed, DslGuardError } from "@gristblocks/grist-bridge";

/** DSL minimal valide, auquel on ajoute des `tempStates`. */
const dslWith = (tempStates: unknown) => ({
  ui: {
    layout: { b1: { i: "b1", x: 0, y: 0, w: 6, h: 5 } },
    items: { b1: { compType: "button", name: "b", comp: { text: "ok" } } },
  },
  settings: { title: "T", themeId: "default-theme-id" },
  tempStates,
});

/** Forme NATIVE confirmée : `value` est une chaîne JSON. */
const userState = (value: unknown, name = "User") => [
  { name, value: JSON.stringify(value) },
];

// ---------------------------------------------------------------------------
describe("tempStates — forme acceptée", () => {
  test("un tempState conforme est accepté", () => {
    expect(() => assertDslAllowed(dslWith(userState({ name: "Alice" })))).not.toThrow();
  });

  test("la forme sérialisée native (chaîne JSON) est celle attendue", () => {
    // `jsonValueStateControl` sérialise : `{name:"Alice"}` → `'{"name":"Alice"}'`.
    const dsl = dslWith(userState({ name: "Alice" }));
    expect(typeof (dsl.tempStates as any)[0].value).toBe("string");
    expect(JSON.parse((dsl.tempStates as any)[0].value)).toEqual({ name: "Alice" });
    expect(() => assertDslAllowed(dsl)).not.toThrow();
  });

  test("`tempStates` absent reste accepté", () => {
    expect(() => assertDslAllowed(dslWith(undefined))).not.toThrow();
  });

  test("plusieurs tempStates aux noms distincts sont acceptés", () => {
    expect(() =>
      assertDslAllowed(
        dslWith([
          { name: "User", value: JSON.stringify({ name: "Alice" }) },
          { name: "Org", value: JSON.stringify({ id: 1 }) },
        ])
      )
    ).not.toThrow();
  });

  test("une valeur JSON imbriquée est acceptée", () => {
    expect(() =>
      assertDslAllowed(dslWith(userState({ name: "Alice", adresse: { ville: "Lyon" } })))
    ).not.toThrow();
  });
});

// ---------------------------------------------------------------------------
describe("tempStates — structure refusée", () => {
  test("`tempStates` doit être un TABLEAU", () => {
    expect(() => assertDslAllowed(dslWith({ name: "User" }))).toThrow(/tableau/);
  });

  test("une entrée doit être un objet", () => {
    expect(() => assertDslAllowed(dslWith(["User"]))).toThrow(/objet attendu/);
  });

  test("une clé inconnue est refusée", () => {
    expect(() =>
      assertDslAllowed(dslWith([{ name: "User", value: "{}", extra: 1 }]))
    ).toThrow(/clé « extra » inconnue/);
  });
});

// ---------------------------------------------------------------------------
describe("tempStates — validation du NOM", () => {
  test("un nom vide est refusé", () => {
    expect(() => assertDslAllowed(dslWith(userState({}, "")))).toThrow(/chaîne non vide/);
  });

  test("un nom non-identifiant est refusé", () => {
    for (const bad of ["User-name", "User name", "1User", "User.name", "User;", "User){"]) {
      expect(() => assertDslAllowed(dslWith(userState({}, bad)))).toThrow(/identifiant invalide/);
    }
  });

  test("un nom dupliqué est refusé", () => {
    expect(() =>
      assertDslAllowed(
        dslWith([
          { name: "User", value: "{}" },
          { name: "User", value: "{}" },
        ])
      )
    ).toThrow(/dupliqué/);
  });

  test("les identifiants valides sont acceptés", () => {
    for (const good of ["User", "_user", "$user", "user1", "USER_2"]) {
      expect(() => assertDslAllowed(dslWith(userState({}, good)))).not.toThrow();
    }
  });
});

// ---------------------------------------------------------------------------
describe("tempStates — validation de la VALEUR", () => {
  test("une valeur non-chaîne est refusée", () => {
    expect(() => assertDslAllowed(dslWith([{ name: "User", value: { name: "A" } }]))).toThrow(
      /chaîne JSON attendue/
    );
  });

  test("un JSON invalide est refusé", () => {
    expect(() => assertDslAllowed(dslWith([{ name: "User", value: "{invalide" }]))).toThrow(
      /JSON invalide/
    );
  });

  test("une EXPRESSION dans le contenu décodé est refusée", () => {
    // ⚠️ Contrôle décisif : la valeur exposée deviendrait interprétable.
    expect(() =>
      assertDslAllowed(dslWith(userState({ name: "{{ 1 + 1 }}" })))
    ).toThrow(/expression dynamique/);
  });

  test("une expression IMBRIQUÉE dans le contenu décodé est refusée", () => {
    expect(() =>
      assertDslAllowed(dslWith(userState({ profil: { alias: "{{ window.location }}" } })))
    ).toThrow(/expression dynamique/);
  });

  test("une expression dans un TABLEAU du contenu décodé est refusée", () => {
    expect(() =>
      assertDslAllowed(dslWith(userState({ tags: ["ok", "{{ x }}"] })))
    ).toThrow(/expression dynamique/);
  });

  test("le contenu décodé reste soumis à la règle, même en mode expérimental", () => {
    // Le mode expérimental ne couvre QUE `$.ui.items.<id>.comp.text` :
    // une valeur de tempState n'est pas un chemin autorisé.
    expect(() =>
      assertDslAllowed(dslWith(userState({ name: "{{ x }}" })), { allowExpressionsIn: true })
    ).toThrow(/expression dynamique/);
  });
});

// ---------------------------------------------------------------------------
describe("tempStates — non-régression du garde", () => {
  test("le texte du Button reste refusé sans option", () => {
    const dsl: any = dslWith(userState({ name: "Alice" }));
    dsl.ui.items.b1.comp.text = "{{ User.value.name }}";
    expect(() => assertDslAllowed(dsl)).toThrow(/expression dynamique/);
  });

  test("le texte du Button reste accepté AVEC l'option", () => {
    const dsl: any = dslWith(userState({ name: "Alice" }));
    dsl.ui.items.b1.comp.text = "Hello {{ User.value.name }}.";
    expect(() => assertDslAllowed(dsl, { allowExpressionsIn: true })).not.toThrow();
  });

  test("`settings` reste protégé, même en mode expérimental", () => {
    const dsl: any = dslWith(userState({ name: "Alice" }));
    dsl.settings.title = "{{ x }}";
    expect(() => assertDslAllowed(dsl, { allowExpressionsIn: true })).toThrow(
      /expression dynamique/
    );
  });

  test("`refTree` reste protégé, même en mode expérimental", () => {
    const dsl: any = dslWith(userState({ name: "Alice" }));
    dsl.refTree = { value: "{{ x }}" };
    expect(() => assertDslAllowed(dsl, { allowExpressionsIn: true })).toThrow(
      /expression dynamique/
    );
  });

  test("une clé racine inconnue reste refusée", () => {
    const dsl: any = dslWith(userState({ name: "Alice" }));
    dsl.uneCleInconnue = [];
    expect(() => assertDslAllowed(dsl)).toThrow(DslGuardError);
    expect(() => assertDslAllowed(dsl)).toThrow(/clé racine inconnue/);
  });

  /**
   * ⚠️ MISE À JOUR P5.7.2 C2 — `queries` a été ajouté aux clés racines.
   *
   * Ce test vérifiait son ABSENCE ; il vérifie désormais son REFUS HORS MODE
   * EXPÉRIMENTAL, qui est la garantie équivalente : un document ordinaire ne
   * peut toujours pas déclarer de Query.
   */
  test("une Query DÉCLARÉE reste REFUSÉE sans `allowQueriesIn`", () => {
    // ⚠️ MISE À JOUR P5.7.3.D2.A — les capacités « queries » et
    // « expressions » sont distinctes. La garantie est la même : un DSL
    // ordinaire ne peut pas déclarer de Query.
    expect(() =>
      assertDslAllowed({
        ...dslWith(undefined),
        queries: [{ compType: "grist", name: "q", id: "q1", comp: {} }],
      })
    ).toThrow(/pas autorisé/);
  });

  test("⭐ un conteneur `queries` VIDE est accepté sans la capacité", () => {
    /*
      Le comp racine natif produit `queries: []` sur TOUT DSL, même sans Query.
      Refuser ce conteneur rendait inutilisable un DSL que le moteur vient de
      produire : mesuré en navigateur, le Studio en mode autonome refusait son
      propre DSL de départ (`$.queries : « queries » n'est pas autorisé`).

      Un conteneur vide n'accorde rien : la capacité ne borne que ce qui
      EXÉCUTE, ce que le test précédent continue de vérifier.
    */
    expect(() => assertDslAllowed({ ...dslWith(undefined), queries: [] })).not.toThrow();
  });
});
