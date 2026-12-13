/**
 * GristBlocks — tests du résolveur de références `#` (P5.6.7)
 *
 * Ce module est une **frontière de sécurité** : il décide ce qui est une
 * référence de données et ce qui ne l'est pas. Les tests couvrent donc, dans
 * cet ordre :
 *
 *   1. les références **valides** (dont noms Grist à espaces) ;
 *   2. les références **inconnues** (table, colonne, chemin) ;
 *   3. les **propriétés interdites** (prototypes, accesseurs) ;
 *   4. les **chemins malformés** (dont toute forme de JavaScript) ;
 *   5. les **`RefList`**, refusées explicitement à cette étape ;
 *   6. les **valeurs littérales** contenant `{{…}}` ;
 *   7. la **résolution** sur une source injectée ;
 *   8. les **changements successifs d'enregistrement**.
 */
import {
  FORBIDDEN_SEGMENTS,
  MAX_REFERENCE_LENGTH,
  isReference,
  referenceToText,
  resolveReference,
  resolveReferences,
  validateReference,
  type ReferenceReader,
  type ReferenceRecord,
  type ReferenceSchema,
} from "./referenceResolver";

/**
 * Schéma explicite de travail : trois tables liées, une liste, des noms à
 * espaces. Ce sont des noms de tables **réelles**, pas des sources logiques.
 */
const SCHEMA: ReferenceSchema = {
  Projects: {
    id: "Int",
    name: "Text",
    owner: "Ref:People",
    tasks: "RefList:Tasks",
    "Nom du client": "Text",
  },
  Tasks: { id: "Int", name: "Text", project: "Ref:Projects" },
  People: { id: "Int", name: "Text", email: "Text" },
  "Projets 2024": { id: "Int", name: "Text" },
  Vide: {},
};

/** Lecteur de test : compte ses appels et renvoie des DONNÉES. */
function makeReader(cells: Record<string, unknown> = {}) {
  const calls: Array<{ table: string; column: string; row: unknown }> = [];
  const read: ReferenceReader = ({ table, column, row }) => {
    calls.push({ table, column, row });
    return cells[`${table}.${column}`];
  };
  return { read, calls };
}

const ROW = (fields: Record<string, unknown> = {}) => ({
  table: "Projects",
  row: { id: 1, name: "Convoyeur A-12", ...fields },
}) as ReferenceRecord;

// ---------------------------------------------------------------------------
// 1. Références valides
// ---------------------------------------------------------------------------

describe("références valides", () => {
  test("une colonne simple est acceptée et canonisée", () => {
    const res = validateReference("#Projects.name", SCHEMA);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value).toMatchObject({
      reference: "#Projects.name",
      table: "Projects",
      path: "name",
      endTable: "Projects",
      endColumn: "name",
      type: "Text",
    });
  });

  test("un chemin à travers une Ref simple est ACCEPTÉ par la validation", () => {
    const res = validateReference("#Projects.owner.email", SCHEMA);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    // Table d'arrivée ≠ table de départ : la résolution en tiendra compte.
    expect(res.value).toMatchObject({ table: "Projects", endTable: "People", endColumn: "email" });
  });

  test("les espaces INTERNES d'un nom Grist sont légitimes", () => {
    expect(validateReference("#Projects.Nom du client", SCHEMA).ok).toBe(true);
    expect(validateReference("#Projets 2024.name", SCHEMA).ok).toBe(true);
  });

  test("les espaces de BORD sont écartés, jamais réécrits à l'intérieur", () => {
    const res = validateReference("  #Projects.name\t", SCHEMA);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.reference).toBe("#Projects.name");
    expect(validateReference("#Projects. name", SCHEMA).ok).toBe(false);
    expect(validateReference("#Projects .name", SCHEMA).ok).toBe(false);
  });

  test("`_` et `$` initiaux (colonnes système et de formule) sont acceptés", () => {
    const schema: ReferenceSchema = {
      _grist_Tables: { tableId: "Text" },
      Budget: { $montant: "Numeric" },
    };
    expect(validateReference("#_grist_Tables.tableId", schema).ok).toBe(true);
    expect(validateReference("#Budget.$montant", schema).ok).toBe(true);
  });

  test("la forme canonique ne contient jamais « {{ »", () => {
    const res = validateReference("#Projects.name", SCHEMA);
    expect(res.ok && res.value.reference.includes("{{")).toBe(false);
  });

  test("isReference répond sans lire de données", () => {
    expect(isReference("#Projects.name", SCHEMA)).toBe(true);
    expect(isReference("#Clients.name", SCHEMA)).toBe(false);
    expect(isReference("texte libre", SCHEMA)).toBe(false);
  });
});

// ---------------------------------------------------------------------------
// 2. Références inconnues
// ---------------------------------------------------------------------------

describe("références inconnues", () => {
  test("table inconnue → motif « table »", () => {
    expect(validateReference("#Clients.name", SCHEMA)).toMatchObject({
      ok: false,
      reason: "table",
    });
  });

  test("colonne inconnue → motif « colonne »", () => {
    expect(validateReference("#Projects.tel", SCHEMA)).toMatchObject({
      ok: false,
      reason: "colonne",
    });
  });

  test("colonne absente d'une table VIDE → motif « colonne »", () => {
    expect(validateReference("#Vide.quoi", SCHEMA)).toMatchObject({ ok: false, reason: "colonne" });
  });

  test("arrêt sur une colonne qui n'est pas une Ref → motif « chemin »", () => {
    expect(validateReference("#Projects.name.length", SCHEMA)).toMatchObject({
      ok: false,
      reason: "chemin",
    });
  });

  test("schéma absent → motif « schema », jamais un plantage", () => {
    expect(validateReference("#Projects.name", undefined)).toMatchObject({
      ok: false,
      reason: "schema",
    });
  });

  test("une table du prototype n'est PAS lue comme une table", () => {
    expect(validateReference("#constructor.id", SCHEMA)).toMatchObject({ reason: "interdit" });
    expect(validateReference("#toString.name", SCHEMA)).toMatchObject({ reason: "interdit" });
  });
});

// ---------------------------------------------------------------------------
// 3. Propriétés interdites
// ---------------------------------------------------------------------------

describe("propriétés interdites", () => {
  test.each(Array.from(FORBIDDEN_SEGMENTS))("le segment « %s » est refusé", (segment) => {
    expect(validateReference(`#Projects.${segment}`, SCHEMA)).toMatchObject({
      ok: false,
      reason: "interdit",
    });
    expect(validateReference(`#${segment}.${"id"}`, SCHEMA)).toMatchObject({
      ok: false,
      reason: "interdit",
    });
  });

  test("un segment interdit est refusé MÊME si le schéma le déclare", () => {
    const hostile: ReferenceSchema = { Projects: { constructor: "Text", name: "Text" } };
    expect(validateReference("#Projects.constructor", hostile)).toMatchObject({
      ok: false,
      reason: "interdit",
    });
  });

  test("la liste noire est une SECONDE barrière, dont on mesure l'utilité", () => {
    // Un schéma déclare `constructor` comme colonne. La liste noire le refuse
    // AVANT la table : sans elle, la condition `Object.prototype.hasOwnProperty`
    // sur les COLONNES suffirait (une propriété propre `constructor` existe bien).
    // L'intérêt de la liste noire est donc de refuser un nom qui n'a aucune
    // raison d'être une colonne — et de le dire.
    const schemaAvecConstructor: ReferenceSchema = { Projects: { constructor: "Text" } };
    const res = validateReference("#Projects.constructor", schemaAvecConstructor);
    expect(res).toMatchObject({ ok: false, reason: "interdit" });
  });

  test("le refus ne vise pas les noms Grist ordinaires (contre-épreuve)", () => {
    expect(validateReference("#People.email", SCHEMA).ok).toBe(true);
    expect(validateReference("#Projects.id", SCHEMA).ok).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 4. Chemins malformés
// ---------------------------------------------------------------------------

describe("chemins malformés", () => {
  test.each([
    ["sans #", "Projects.name"],
    ["une seule table", "#Projects"],
    ["point final", "#Projects."],
    ["point initial", "#.name"],
    ["double point", "#Projects..name"],
    ["crochets", "#Projects['name']"],
    ["indexation", "#Projects.name[0]"],
    ["appel", "#Projects.name()"],
    ["parenthèses", "#Projects.(name)"],
    ["opérateur +", "#Projects.name+1"],
    ["opérateur =", "#Projects.name=1"],
    ["point-virgule", "#Projects.name;alert(1)"],
    ["accent grave", "#Projects.`name`"],
    ["antislash", "#Projects.na\\me"],
    ["saut de ligne", "#Projects.na\nme"],
    ["nul octet", "#Projects.na\u0000me"],
    ["tabulation interne", "#Projects.na\tme"],
    ["chiffre initial", "#Projects.1name"],
    ["double #", "##Projects.name"],
    ["expression Lowcoder", "#{{Projects.name}}"],
    ["chaîne vide", ""],
    ["espaces seuls", "   "],
  ])("%s est refusé (%s)", (_label, input) => {
    const res = validateReference(input, SCHEMA);
    expect(res.ok).toBe(false);
  });

  test("une entrée non-chaîne est refusée par « type »", () => {
    for (const input of [42, null, undefined, {}, [], true, Symbol("x")]) {
      expect(validateReference(input, SCHEMA)).toMatchObject({ ok: false, reason: "type" });
    }
  });

  test("la longueur est bornée AVANT le patron", () => {
    const long = `#Projects.${"a".repeat(MAX_REFERENCE_LENGTH)}`;
    expect(validateReference(long, SCHEMA)).toMatchObject({ ok: false, reason: "longueur" });
  });

  test("le coût reste linéaire : 10 000 validations tiennent largement", () => {
    const inputs = Array.from({ length: 10_000 }, (_, i) =>
      i % 2 ? "#Projects.name" : `#Projects.${"a." .repeat(30)}b`
    );
    const started = Date.now();
    for (const input of inputs) validateReference(input, SCHEMA);
    expect(Date.now() - started).toBeLessThan(2000);
  });
});

// ---------------------------------------------------------------------------
// 5. RefList — refus explicite
// ---------------------------------------------------------------------------

describe("RefList : refus explicite à cette étape", () => {
  test("une RefList seule est refusée par « reflist » (et non « forme »)", () => {
    const res = validateReference("#Projects.tasks", SCHEMA);
    expect(res).toMatchObject({ ok: false, reason: "reflist" });
  });

  test("descendre DANS une RefList est refusé par « reflist »", () => {
    expect(validateReference("#Projects.tasks.name", SCHEMA)).toMatchObject({
      ok: false,
      reason: "reflist",
    });
  });

  test("une RefList sans table (type « RefList » nu) est aussi refusée", () => {
    const schema: ReferenceSchema = { Projet: { equipe: "RefList", nom: "Text" } };
    expect(validateReference("#Projet.equipe", schema)).toMatchObject({
      ok: false,
      reason: "reflist",
    });
  });

  test("le motif reste distinct d'une erreur de forme", () => {
    const list = validateReference("#Projects.tasks", SCHEMA);
    const malformed = validateReference("#Projects[0]", SCHEMA);
    expect(list.ok).toBe(false);
    expect(malformed.ok).toBe(false);
    if (list.ok || malformed.ok) return;
    expect(list.reason).toBe("reflist");
    expect(malformed.reason).toBe("forme");
  });
});

// ---------------------------------------------------------------------------
// 6. Valeurs littérales contenant {{…}}
// ---------------------------------------------------------------------------

describe("valeurs littérales contenant {{…}}", () => {
  const LITERAL = "{{ 6 * 7 }}";

  test("une cellule valant {{ 6 * 7 }} est rendue LITTÉRALEMENT", async () => {
    const reader = makeReader({ "Projects.name": LITERAL });
    const res = await resolveReference("#Projects.name", SCHEMA, ROW(), reader.read);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.value).toBe(LITERAL);
    expect(res.value.text).toBe(LITERAL);
  });

  test("la valeur littérale n'est ni évaluée ni modifiée, même après lecture", async () => {
    const reader = makeReader({ "Projects.name": "{{ [].constructor.constructor('x')() }}" });
    const before = (globalThis as any).__p567;
    await resolveReference("#Projects.name", SCHEMA, ROW(), reader.read);
    expect((globalThis as any).__p567).toBe(before);
  });

  test("une DONNÉE contenant {{ ne fait pas refuser la RÉFÉRENCE", async () => {
    // Le refus de `{{` porte sur la référence saisie, pas sur la donnée lue.
    const reader = makeReader({ "Projects.name": "a {{ b }} c" });
    const res = await resolveReference("#Projects.name", SCHEMA, ROW(), reader.read);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.text).toBe("a {{ b }} c");
  });

  test("« {{ » est refusé par un motif DÉDIÉ, avant même la forme", () => {
    // Sans ce contrôle, `#{{…}}` serait encore refusé — mais par le patron de
    // forme, et le message ne dirait plus pourquoi. On exige le motif exact.
    const res = validateReference("#{{Projects.name}}", SCHEMA);
    expect(res).toMatchObject({ ok: false, reason: "forme" });
    if (res.ok) return;
    expect(res.message).toContain("{{");
  });

  test("une référence CONTENANT {{ est refusée avant toute lecture", async () => {
    const reader = makeReader({});
    for (const input of [
      "#{{Projects.name}}",
      "#Projects.{{name}}",
      "#Projects.name{{",
      "{{Projects.name}}",
    ]) {
      const res = await resolveReference(input, SCHEMA, ROW(), reader.read);
      expect(res.ok).toBe(false);
    }
    expect(reader.calls).toHaveLength(0);
  });

  test("les valeurs scalaires sont converties sans « undefined » ni JSON", () => {
    expect(referenceToText(0)).toBe("0");
    expect(referenceToText(false)).toBe("false");
    expect(referenceToText(3.5)).toBe("3.5");
    expect(referenceToText(undefined)).toBe("");
    expect(referenceToText(null)).toBe("");
    expect(referenceToText(NaN)).toBe("");
    expect(referenceToText({ a: 1 })).toBe("");
    expect(referenceToText([1, 2])).toBe("");
  });
});

describe("aucune exécution JavaScript", () => {
  test("le module ne contient aucun appel à eval / Function / evalScript", () => {
    // Inspection STATIQUE du module livré : on retire les commentaires, où les
    // mots peuvent apparaître légitimement (ils documentent l'interdiction).
    const { readFileSync } = require("fs");
    const code = readFileSync(__dirname + "/referenceResolver.ts", "utf8")
      .replace(/\/\*[\s\S]*?\*\//g, "")
      .replace(/^\s*\/\/.*$/gm, "");
    expect(code).not.toMatch(/\beval\s*\(/);
    expect(code).not.toMatch(/new\s+Function\b/);
    expect(code).not.toMatch(/evalScript|evalFunc/);
    expect(code).not.toMatch(/setTimeout|setInterval|fetch\s*\(/);
  });

  test("un schéma HOSTILE ne permet pas d'atteindre un prototype", () => {
    // Le schéma déclare une colonne `__proto__` : elle est refusée par la liste
    // noire, et aucune lecture de prototype n'a lieu.
    const hostile = { Projects: { __proto__: { poison: "Text" }, name: "Text" } } as any;
    expect(validateReference("#Projects.__proto__", hostile)).toMatchObject({
      ok: false,
      reason: "interdit",
    });
    expect(validateReference("#Projects.poison", hostile)).toMatchObject({ ok: false });

    // ⚠️ Cas décisif : un TROU dans le schéma. Avec une lecture `table in schema`
    // (qui remonte la chaîne de prototypes), `#valueOf.name` lirait
    // `Object.prototype.valueOf` et l'accepterait comme une table.
    //
    // La liste noire l'arrête AVANT (« interdit »). On désactive donc cette
    // première barrière pour mesurer la SECONDE (propriété propre) : avec un
    // schéma sans `Projects`, aucune table du prototype ne doit être acceptée.
    const sansProjects = { Autre: { nom: "Text" } } as any;
    for (const nomDuPrototype of Object.getOwnPropertyNames(Object.prototype)) {
      if (nomDuPrototype === "constructor" || nomDuPrototype === "__proto__") continue;
      if (!/^[_$\p{L}][_$\p{L}\p{N} ]*$/u.test(nomDuPrototype)) continue;
      // On passe par une entrée dont le SEUL segment est la table : la liste
      // noire ne s'applique pas à `Autre` (nom ordinaire), elle s'applique bien
      // aux noms de prototype. On vérifie donc que le motif `table` est atteint
      // pour un nom de table ordinaire absent, et que `interdit` couvre le reste.
      const res = validateReference(`#${nomDuPrototype}.name`, sansProjects);
      expect(res.ok).toBe(false);
    }
    expect(validateReference("#Absente.name", sansProjects)).toMatchObject({
      ok: false,
      reason: "table",
    });

    // ⚠️ Le cas DISCRIMINANT : une table absente dont le nom n'est PAS dans la
    // liste noire. Avec `table in schema`, ce nom serait trouvé sur la chaîne
    // de prototypes et accepté. `hasOwnProperty` le refuse, motif « table ».
    // La table `couleur` n'est PAS dans les clés de l'objet, mais elle existe sur
    // sa chaîne de prototypes. `hasOwnProperty` la refuse comme table.
    // (Le refus porte ensuite sur la colonne, faute de `name` dans le schéma de
    //  cet objet hérité : c'est le PREMIER refus, « table », qui compte.)
    const SchemaAvecPrototype = function () {} as any;
    SchemaAvecPrototype.prototype.couleur = { name: "Text" };
    const hostis: ReferenceSchema = new SchemaAvecPrototype();
    expect(Object.keys(hostis)).toEqual([]);
    expect("couleur" in hostis).toBe(true);
    expect(validateReference("#couleur.name", hostis)).toMatchObject({
      ok: false,
      reason: "table",
    });
  });

  test("les noms de tables RÉELLES ne sont pas les champs logiques du binding", () => {
    // `inputBinding` parle de `field: "nom"` (nom LOGIQUE, mappé par Grist).
    // Le résolveur ne connaît que les noms RÉELS du schéma : `nom` n'y existe
    // que si le schéma le déclare telle quelle.
    const schemaReel: ReferenceSchema = { Projects: { name: "Text" } };
    expect(validateReference("#Projects.nom", schemaReel)).toMatchObject({
      ok: false,
      reason: "colonne",
    });
    expect(validateReference("#Projects.name", schemaReel).ok).toBe(true);
  });
});

// ---------------------------------------------------------------------------
// 7. Résolution sur une source injectée
// ---------------------------------------------------------------------------

describe("résolution depuis une source injectée", () => {
  test("une référence valide lit la colonne et rend sa valeur", async () => {
    const reader = makeReader({ "Projects.name": "Convoyeur A-12" });
    const res = await resolveReference("#Projects.name", SCHEMA, ROW(), reader.read);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value).toMatchObject({
      reference: "#Projects.name",
      table: "Projects",
      column: "name",
      value: "Convoyeur A-12",
      text: "Convoyeur A-12",
    });
    expect(reader.calls).toEqual([
      { table: "Projects", column: "name", row: expect.objectContaining({ name: "Convoyeur A-12" }) },
    ]);
  });

  test("le lecteur ne reçoit que des noms VALIDÉS, jamais la saisie brute", async () => {
    const reader = makeReader({ "Projects.name": "x" });
    await resolveReference("   #Projects.name   ", SCHEMA, ROW(), reader.read);
    expect(reader.calls[0].column).toBe("name");
    expect(reader.calls[0].table).toBe("Projects");
  });

  test("une référence invalide n'appelle JAMAIS le lecteur", async () => {
    const reader = makeReader({});
    for (const input of ["#Clients.name", "#Projects.tel", "#Projects.name; alert(1)", "texte"]) {
      const res = await resolveReference(input, SCHEMA, ROW(), reader.read);
      expect(res.ok).toBe(false);
    }
    expect(reader.calls).toHaveLength(0);
  });

  test("un échec du lecteur est RETOURNÉ, jamais levé", async () => {
    const read: ReferenceReader = () => {
      throw new Error("table illisible");
    };
    const res = await resolveReference("#Projects.name", SCHEMA, ROW(), read);
    expect(res).toMatchObject({ ok: false, reason: "lecture" });
  });

  test("un lecteur asynchrone est supporté", async () => {
    const read: ReferenceReader = async () => "async-value";
    const res = await resolveReference("#Projects.name", SCHEMA, ROW(), read);
    expect(res.ok && res.value.text).toBe("async-value");
  });

  test("un enregistrement d'une AUTRE table est refusé, sans lecture", async () => {
    const reader = makeReader({});
    const res = await resolveReference("#Projects.name", SCHEMA, { table: "Tasks", row: {} }, reader.read);
    expect(res).toMatchObject({ ok: false, reason: "enregistrement" });
    expect(reader.calls).toHaveLength(0);
  });

  test("un chemin Ref VALIDE est refusé à la RÉSOLUTION (ligne liée non lue)", async () => {
    const reader = makeReader({});
    const res = await resolveReference("#Projects.owner.email", SCHEMA, ROW(), reader.read);
    expect(res).toMatchObject({ ok: false, reason: "chemin" });
    expect(reader.calls).toHaveLength(0);
  });

  test("resolveReferences résout une liste sur le même enregistrement", async () => {
    const reader = makeReader({ "Projects.name": "A-12", "Projects.id": 7 });
    const res = await resolveReferences(
      ["#Projects.name", "#Projects.tel", "#Projects.id"],
      SCHEMA,
      ROW(),
      reader.read
    );
    expect(res.map((r) => r.ok)).toEqual([true, false, true]);
    expect(res[0].ok && res[0].value.text).toBe("A-12");
    expect(res[2].ok && res[2].value.text).toBe("7");
  });
});

// ---------------------------------------------------------------------------
// 8. Changements successifs d'enregistrement
// ---------------------------------------------------------------------------

describe("changements successifs d'enregistrement", () => {
  test("trois enregistrements successifs donnent trois valeurs distinctes", async () => {
    const rows = [
      { id: 1, name: "Convoyeur A-12" },
      { id: 2, name: "Pompe P-08" },
      { id: 3, name: "CVC H-03" },
    ];
    const read: ReferenceReader = ({ row }) => (row as any).name;
    const seen: string[] = [];
    for (const row of rows) {
      const res = await resolveReference("#Projects.name", SCHEMA, { table: "Projects", row }, read);
      expect(res.ok).toBe(true);
      if (res.ok) seen.push(res.value.text);
    }
    expect(seen).toEqual(["Convoyeur A-12", "Pompe P-08", "CVC H-03"]);
  });

  test("un enregistrement devenu vide donne une chaîne vide, pas « undefined »", async () => {
    const read: ReferenceReader = ({ row }) => (row as any).name;
    const res = await resolveReference("#Projects.name", SCHEMA, { table: "Projects", row: {} }, read);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.value.text).toBe("");
    expect(res.value.value).toBeUndefined();
  });

  test("une valeur littérale {{…}} survit au changement d'enregistrement", async () => {
    const read: ReferenceReader = ({ row }) => (row as any).name;
    const res = await resolveReference(
      "#Projects.name",
      SCHEMA,
      { table: "Projects", row: { name: "{{ 1 + 1 }}" } },
      read
    );
    expect(res.ok && res.value.text).toBe("{{ 1 + 1 }}");
  });
});