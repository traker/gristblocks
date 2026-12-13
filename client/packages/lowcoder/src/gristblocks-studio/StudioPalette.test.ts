/**
 * GristBlocks Studio — tests de la palette contrôlée (P5.4.3)
 *
 * Vérifie deux propriétés essentielles :
 *   1. la liste blanche est bien RESPECTÉE (aucun composant à risque exposé) ;
 *   2. le déclenchement du drag est IDENTIQUE au natif Lowcoder, de sorte que
 *      `containerView.onDrop` fonctionne sans modification.
 *
 * Convention du dépôt : tests au niveau du modèle / de la source (pas de rendu DOM).
 */
import { ALLOWED_COMPONENT_TYPES } from "./StudioPalette";
import { loadComps } from "comps";
import { uiCompRegistry } from "comps/uiCompRegistry";
import fs from "fs";
import path from "path";

beforeAll(() => {
  loadComps();
});

// ---------------------------------------------------------------------------
// Liste blanche
// ---------------------------------------------------------------------------

test("la liste blanche reste EXPLICITE et FERMÉE", () => {
  /*
    ⚠️ P5.8.D.2.C.3.B — `table` ajoutée. ⚠️ P5.8.D.2.C.4.B — `select` ajouté.

    Ce test figeait `["input","button"]`. La Table et le Select sont les deux
    composants de restitution nécessaires à GristBlocks, alimentés par une
    Query Grist.

    ⚠️ L'intention qui compte est conservée : la liste doit rester **courte et
    fermée**. On vérifie donc son contenu exact ET le fait qu'aucun composant
    « dangereux ou hors périmètre » n'y figure.
  */
  expect([...ALLOWED_COMPONENT_TYPES]).toEqual(["input", "button", "table", "select"]);
  for (const horsPerimetre of ["iframe", "custom", "module", "codeEditor", "chart"]) {
    expect([...ALLOWED_COMPONENT_TYPES]).not.toContain(horsPerimetre);
  }
});

test("chaque type de la liste blanche existe dans le registre Lowcoder", () => {
  for (const compType of ALLOWED_COMPONENT_TYPES) {
    const manifest = uiCompRegistry[compType];
    expect(manifest).toBeDefined();
    // Les métadonnées viennent du registre : on ne les redéfinit pas.
    expect(typeof manifest.name).toBe("string");
    expect(manifest.name.length).toBeGreaterThan(0);
    expect(manifest.icon).toBeDefined();
  }
});

test("aucun composant à risque n'est exposé dans la palette", () => {
  // Ces composants sont présents dans le registre partagé mais ne doivent JAMAIS
  // figurer dans la liste blanche du Studio : `iframe` charge une URL externe
  // arbitraire et `custom` un composant utilisateur.
  const dangerous = ["iframe", "custom", "module"];
  for (const compType of dangerous) {
    expect(ALLOWED_COMPONENT_TYPES).not.toContain(compType);
  }
});

test("la palette n'expose qu'un sous-ensemble STRICT du registre", () => {
  const registrySize = Object.keys(uiCompRegistry).length;
  // Garde-fou : si le registre grossit, la palette ne doit pas grossir avec lui.
  expect(registrySize).toBeGreaterThan(ALLOWED_COMPONENT_TYPES.length);
  expect(ALLOWED_COMPONENT_TYPES.length).toBeLessThan(10);
});

// ---------------------------------------------------------------------------
// Déclenchement natif du drag
// ---------------------------------------------------------------------------

test("StudioPalette reproduit EXACTEMENT le drag natif de UICompPanel", () => {
  const studioSrc = fs.readFileSync(
    path.join(__dirname, "StudioPalette.tsx"),
    "utf8"
  );

  // Les deux transports que lit `containerView.onDrop` doivent être présents...
  expect(studioSrc).toMatch(/dataTransfer\.setData\(\s*"compType"/);
  expect(studioSrc).toMatch(/draggingUtils\.setData\(\s*"compType"/);

  // ...et IDENTIQUES à ceux de la palette native.
  const nativeSrc = fs.readFileSync(
    path.join(__dirname, "../pages/editor/right/uiCompPanel.tsx"),
    "utf8"
  );
  expect(nativeSrc).toMatch(/dataTransfer\.setData\(\s*"compType"/);
  expect(nativeSrc).toMatch(/draggingUtils\.setData\(\s*"compType"/);
});

test("StudioPalette n'implémente AUCUNE logique de création", () => {
  const src = fs.readFileSync(path.join(__dirname, "StudioPalette.tsx"), "utf8");

  // La création, le nommage, le positionnement et la sélection sont délégués au
  // chemin natif (`containerView.onDrop`). Aucune de ces actions ne doit apparaître.
  expect(src).not.toMatch(/simpleContainerAddAction/);
  expect(src).not.toMatch(/addMapChildAction/);
  expect(src).not.toMatch(/genRandomKey/);
  expect(src).not.toMatch(/genItemName/);
  expect(src).not.toMatch(/setSelectedCompNames/);

  // Le registre est LU, jamais modifié.
  expect(src).not.toMatch(/uiCompRegistry\s*\[[^\]]+\]\s*=/);
  expect(src).not.toMatch(/delete\s+uiCompRegistry/);
});

test("la palette ne dépend pas de UICompPanel (dont elle ne peut pas filtrer la liste)", () => {
  const src = fs.readFileSync(path.join(__dirname, "StudioPalette.tsx"), "utf8");
  // On réutilise ses BRIQUES, pas le composant lui-même : celui-ci itère le
  // registre entier et n'accepte aucune prop (audit P5.4.1, §3).
  expect(src).not.toMatch(/from\s+"pages\/editor\/right\/uiCompPanel"/);
});

test("⚠️ les comps dont le défaut natif est refusé reçoivent une valeur initiale", () => {
  /*
    ⚠️ P6.A.3-B4 — le défaut natif de `text` est
    `"### 👋 Hello, {{currentUser.name}}"` : une expression, refusée en strict.
    Le dépôt échouait donc avant que cette valeur initiale (transport NATIF
    `compInitialValue`, lu par `containerView.onDrop`) ne soit posée.

    Ce test vérifie que l'exception est EXPLICITE et reste UNIQUE : si un autre
    comp y entre un jour, il faudra le justifier ici.
  */
  const src = fs.readFileSync(path.join(__dirname, "StudioPalette.tsx"), "utf8");
  /*
    ⚠️ P7.9 — la table n'est plus limitée à `text` : `carousel`, `audio` et
    `video` y entrent aussi (URLs externes remplacées par du vide, aucune
    requête réseau au dépôt). On vérifie donc la présence de l'entrée `text` et
    le transport natif, pas l'exhaustivité.
  */
  expect(src).toMatch(/const INITIAL_COMP_VALUES/);
  expect(src).toMatch(/text:\s*\{\s*text:\s*"Texte"\s*\}/);
  expect(src).toMatch(/draggingUtils\.setData\(\s*"compInitialValue"/);
});

// ---------------------------------------------------------------------------
// ⚠️ P6.F — structure de la palette
// ---------------------------------------------------------------------------

import { paletteSections } from "./StudioPalette";
import { ALLOWED_COMPONENT_TYPES as BASE_TYPES, ALLOWED_PRESENTATION_COMPONENT_TYPES as PRESENTATION_TYPES, ALLOWED_FORM_COMPONENT_TYPES as FORM_TYPES, ALLOWED_CONTAINER_TYPES as CONTAINER_TYPES, ALLOWED_NATIVE_COMPONENT_TYPES as NATIVE_TYPES } from "@gristblocks/grist-bridge";

describe("P6.F — sections de la palette", () => {
  const flatten = (native: boolean) => paletteSections(native).flatMap((s) => [...s.types]);

  test("ordre des sections en strict", () => {
    expect(paletteSections(false).map((s) => s.name)).toEqual([
      "Formulaire",
      "Affichage",
      "Graphiques",
      "Actions",
      "Données",
      "Mise en page",
    ]);
  });

  test("le mode natif ajoute la section « Natif (expressions) »", () => {
    expect(paletteSections(true).map((s) => s.name)).toEqual([
      "Formulaire",
      "Affichage",
      "Graphiques",
      "Actions",
      "Données",
      "Mise en page",
      "Natif (expressions)",
    ]);
  });

  test("⭐ chaque type autorisé apparaît EXACTEMENT une fois (strict)", () => {
    const flat = flatten(false);
    const expected = [
      ...BASE_TYPES,
      ...PRESENTATION_TYPES,
      ...FORM_TYPES,
      ...CONTAINER_TYPES,
    ];
    expect(flat.slice().sort()).toEqual(expected.slice().sort());
    expect(new Set(flat).size).toBe(flat.length);
  });

  test("⭐ chaque type autorisé apparaît EXACTEMENT une fois (natif)", () => {
    const flat = flatten(true);
    const expected = [
      ...BASE_TYPES,
      ...PRESENTATION_TYPES,
      ...FORM_TYPES,
      ...CONTAINER_TYPES,
      ...NATIVE_TYPES,
    ];
    expect(flat.slice().sort()).toEqual(expected.slice().sort());
    expect(new Set(flat).size).toBe(flat.length);
  });

  test("les types natifs ne sont PAS proposés en strict", () => {
    const flat = flatten(false);
    for (const type of NATIVE_TYPES) expect(flat).not.toContain(type);
  });

  test("les sections de formulaire commencent par input et select", () => {
    const form = paletteSections(false).find((s) => s.name === "Formulaire")!;
    expect(form.types.slice(0, 2)).toEqual(["input", "select"]);
  });
});
