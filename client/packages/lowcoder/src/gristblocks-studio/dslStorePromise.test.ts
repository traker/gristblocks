/**
 * GristBlocks Studio — tests du raccordement promesses (D3.1, option A).
 *
 * Vérifie que le `dispatch` du Studio règle réellement les promesses natives
 * (`getPromiseAfterDispatch`), sans affaiblir le garde DSL.
 */
jest.mock("rehype-raw", () => ({ __esModule: true, default: (o: unknown) => o }), {
  virtual: true,
});

import { DslStore, minimalStudioDsl } from "./dslStore";
import { loadComps } from "comps";
import { DslGuardError } from "@gristblocks/grist-bridge";
import { changeChildAction } from "lowcoder-core";

beforeAll(async () => {
  await loadComps();
});

const freshDsl = () => JSON.parse(JSON.stringify(minimalStudioDsl));

// ---------------------------------------------------------------------------
test("1. change() natif : la promesse est EFFECTIVEMENT réglée après réduction", async () => {
  const store = new DslStore(freshDsl());
  await store.prime();

  // ⚠️ `reduce` produit un NOUVEL arbre : on relit le contrôle depuis
  // `store.getRoot()` après l'action, jamais depuis l'instance d'avant.
  const readValue = () => {
    const input: any = (store.getRoot() as any).children.ui.children.comp.children.items
      .children.studioInput.children.comp;
    return input.children.value.getView().value;
  };

  const input: any = (store.getRoot() as any).children.ui.children.comp.children.items
    .children.studioInput.children.comp;

  let reglee = false;
  const p = input.children.value.change("VALEUR_TEST");
  expect(p).toBeInstanceOf(Promise);
  p.then(
    () => {
      reglee = true;
    },
    () => {
      reglee = true;
    }
  );

  // Sans le raccordement, cette promesse ne se réglerait JAMAIS.
  await p;
  expect(reglee).toBe(true);

  // Et la valeur est bien intégrée dans l'arbre courant.
  expect(readValue()).toBe("VALEUR_TEST");
});

test("1bis. la valeur résolue n'entre PAS dans le DSL persisté", async () => {
  const store = new DslStore(freshDsl());
  await store.prime();

  const input: any = (store.getRoot() as any).children.ui.children.comp.children.items
    .children.studioInput.children.comp;
  await input.children.value.change("VALEUR_RESOLUE").catch(() => undefined);

  const json = store.getRoot().toJsonValue() as any;
  const persisted = json.ui.items.studioInput.comp;

  // `value` est un stateComp : jamais sérialisé.
  expect(persisted.defaultValue).toBe("valeur initiale");
  expect(JSON.stringify(json)).not.toContain("VALEUR_RESOLUE");
});

// ---------------------------------------------------------------------------
/**
 * INVARIANT 2a — une expression interdite dans le DSL PERSISTANT est rejetée
 * avant évaluation, sans faux succès.
 *
 * On mute une propriété PERSISTÉE (`defaultValue`) avec une expression : le
 * garde doit voir la valeur réduite et refuser. C'est le contrôle qui garantit
 * que le raccordement à `wrapWithPromiseHandling` ne transforme pas un refus en
 * succès.
 */
test("2a. mutation interdite du DSL persisté : rejet, aucun faux succès", async () => {
  const store = new DslStore(freshDsl());
  await store.prime();

  const before = store.getJsonString();

  // On écrit directement une expression dans le DSL persisté, via le dispatch
  // du Studio — le chemin que le garde surveille.
  let resultat: "resolue" | "rejetee" = "resolue";
  try {
    (store as any).dispatch(
      changeChildAction("defaultValue", "{{ 1 + 1 }}", false)
    );
    // Le dispatch est synchrone : si le garde a laissé passer, la valeur est là.
    const input: any = (store.getRoot() as any).children.ui.children.comp.children.items
      .children.studioInput.children.comp;
    if (input.children.defaultValue.getView().value !== "{{ 1 + 1 }}") {
      resultat = "rejetee";
    }
  } catch (e) {
    resultat = "rejetee";
    expect(String(e)).toMatch(/DSL|interdit|expression|garde/i);
  }

  expect(resultat).toBe("rejetee");
  expect(store.getJsonString()).toBe(before);
});

/**
 * INVARIANT 2b — une chaîne `{{…}}` injectée comme DONNÉE MÉTIER dans `value`
 * (stateComp NON persisté) est acceptée comme TEXTE LITTÉRAL.
 *
 * Elle n'est pas évaluée, et ne pollue pas le DSL : `stateComp` porte
 * `NO_PERSISTENCE = true` et son `toJsonValue()` rend la valeur initiale.
 *
 * ⚠️ Ce n'est PAS un contournement du garde : le garde protège le DSL persisté,
 * et cette valeur n'y entre jamais. Le vecteur `value` ne passe par aucun
 * évaluateur — vérifié séparément ci-dessous.
 */
test("2b. donnée {{...}} dans value : texte littéral, sans évaluation ni pollution", async () => {
  const store = new DslStore(freshDsl());
  await store.prime();

  const payload = "{{ 1 + 1 }}";
  const input: any = (store.getRoot() as any).children.ui.children.comp.children.items
    .children.studioInput.children.comp;
  await input.children.value.change(payload).catch(() => undefined);

  const readValue = () => {
    const i: any = (store.getRoot() as any).children.ui.children.comp.children.items
      .children.studioInput.children.comp;
    return i.children.value.getView().value;
  };

  // 1. Le texte est rendu À L'IDENTIQUE : aucune évaluation.
  expect(readValue()).toBe(payload);

  // 2. Le DSL persisté est intact.
  const json = store.getJsonString();
  expect(json).not.toContain("1 + 1");
  const persisted: any = store.getRoot().toJsonValue();
  expect(persisted.ui.items.studioInput.comp.defaultValue).toBe("valeur initiale");
});

test("2c. le vecteur `value` ne passe par AUCUN évaluateur", async () => {
  const store = new DslStore(freshDsl());
  await store.prime();

  // Charges représentatives de ce que Grist peut contenir.
  const payloads = ["{{ 1 + 1 }}", "{{currentUser.name}}", "{{window.location}}"];

  for (const payload of payloads) {
    const input: any = (store.getRoot() as any).children.ui.children.comp.children.items
      .children.studioInput.children.comp;
    await input.children.value.change(payload).catch(() => undefined);

    const readValue = () => {
      const i: any = (store.getRoot() as any).children.ui.children.comp.children.items
        .children.studioInput.children.comp;
      return i.children.value.getView().value;
    };

    // Le rendu est EXACTEMENT l'entrée : ni exécution, ni substitution.
    expect(readValue()).toBe(payload);
  }
});

test("2bis. le garde reste exécuté AVANT toute évaluation", async () => {
  // Un DSL interdit est refusé à la CONSTRUCTION, avant `evalAndReduce`.
  expect(() => new DslStore({ ui: { layout: {}, items: {} }, evil: "{{ 1 }}" })).toThrow(
    DslGuardError
  );
});

// ---------------------------------------------------------------------------
test("5. les actions ordinaires du Studio ne régressent pas", async () => {
  const store = new DslStore(freshDsl());
  await store.prime();

  const avant = store.getLabel();

  // Action ordinaire, sans paramètres de promesse : chemin inchangé.
  store.setLabel("Nouveau libellé");
  expect(store.getLabel()).toBe("Nouveau libellé");
  expect(store.getLabel()).not.toBe(avant);

  // Les abonnés sont bien notifiés.
  let notifie = 0;
  const off = store.subscribe(() => notifie++);
  store.setLabel("Encore");
  expect(notifie).toBeGreaterThan(0);
  off();
});

test("5bis. une action ordinaire reste synchrone", async () => {
  const store = new DslStore(freshDsl());
  await store.prime();

  // Pas de `await` : la valeur doit être à jour immédiatement.
  store.setLabel("Synchrone");
  expect(store.getLabel()).toBe("Synchrone");
});