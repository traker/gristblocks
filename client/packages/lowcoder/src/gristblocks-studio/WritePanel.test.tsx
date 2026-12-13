/**
 * GristBlocks — P8 / C2 : panneau « Écriture ».
 *
 * Le panneau est CONTRÔLÉ : chaque test vérifie donc le brouillon produit par
 * une interaction (le `onChange`), pas un état interne. C'est exactement le
 * contrat dont dépend le Studio.
 */
import React from "react";
import { fireEvent, render, screen } from "@testing-library/react";
import { WritePanel, type WritePanelProps } from "./WritePanel";
import { EMPTY_WRITE_DRAFT, emptyEventDraft, type WriteDraft } from "@gristblocks/grist-bridge";
import type { SchemaCatalog } from "@gristblocks/grist-bridge";


// ---------------------------------------------------------------------------
// Harnais : porte l'état, comme le fera le Studio
// ---------------------------------------------------------------------------

function Harness(props: {
  initial?: WriteDraft;
  components?: readonly string[];
  notice?: string | null;
  problem?: string | null;
  usages?: readonly { component: string; event: string; rule: string }[];
  catalog?: SchemaCatalog | null;
}) {
  const [draft, setDraft] = React.useState<WriteDraft>(props.initial ?? EMPTY_WRITE_DRAFT);
  const onChange: WritePanelProps["onChange"] = (next) => setDraft(next);

  return (
    <>
      <WritePanel
        draft={draft}
        onChange={onChange}
        components={props.components ?? ["requestOwner", "requestPriority"]}
        notice={props.notice}
        problem={props.problem}
        usages={props.usages ?? []}
        catalog={props.catalog ?? null}
      />
      <pre data-testid="draft">{JSON.stringify(draft)}</pre>
    </>
  );
}

/** Brouillon courant, tel que le Studio le recevrait. */
function draft(): WriteDraft {
  return JSON.parse(screen.getByTestId("draft").textContent ?? "{}") as WriteDraft;
}

/** Un événement valide, prêt à éditer. */
function validEvent(name = "saveProject") {
  return {
    ...emptyEventDraft(name),
    table: "Projects",
    fields: [{ column: "ndevis", component: "requestOwner", transform: "none" as const, trueLabel: "Actif", falseLabel: "Inactif" }],
  };
}

// ---------------------------------------------------------------------------
// État vide et création
// ---------------------------------------------------------------------------

describe("WritePanel — état vide", () => {
  test("aucune règle : message explicite", () => {
    render(<Harness />);
    expect(screen.getByText(/en crée une/)).toBeTruthy();
    expect(screen.getByTestId("gristblocks-write-validation").textContent).toContain(
      "n'écrira rien"
    );
  });

  test("« + Règle » crée un brouillon avec confirmation activée", () => {
    render(<Harness />);
    fireEvent.click(screen.getByTestId("gristblocks-write-add-event"));

    const current = draft();
    expect(current.events).toHaveLength(1);
    expect(current.events[0].confirm).toBe(true);
    expect(current.events[0].fields).toHaveLength(1);
    // Le nom proposé est unique, pas vide (sinon la validation bloquerait tout de suite).
    expect(current.events[0].name).not.toBe("");
  });

  test("deux créations proposent deux noms différents", () => {
    render(<Harness />);
    fireEvent.click(screen.getByTestId("gristblocks-write-add-event"));
    fireEvent.click(screen.getByTestId("gristblocks-write-add-event"));

    const noms = draft().events.map((e) => e.name);
    expect(new Set(noms).size).toBe(2);
  });
});

// ---------------------------------------------------------------------------
// Édition d'un événement
// ---------------------------------------------------------------------------

describe("WritePanel — édition", () => {
  test("le nom est modifiable", () => {
    render(<Harness initial={{ events: [validEvent()] }} />);
    fireEvent.change(screen.getByTestId("gristblocks-write-name"), {
      target: { value: "saveProjet" },
    });
    expect(draft().events[0].name).toBe("saveProjet");
  });

  test("la table est modifiable", () => {
    render(<Harness initial={{ events: [validEvent()] }} />);
    fireEvent.change(screen.getByTestId("gristblocks-write-table"), {
      target: { value: "Chantiers" },
    });
    expect(draft().events[0].table).toBe("Chantiers");
  });

  test("passer en « créer » retire la source de ligne", () => {
    render(<Harness initial={{ events: [validEvent()] }} />);
    fireEvent.change(screen.getByTestId("gristblocks-write-operation"), {
      target: { value: "create" },
    });
    expect(draft().events[0].operation).toBe("create");
    expect(screen.queryByTestId("gristblocks-write-record")).toBeNull();
  });

  test("la confirmation se décoche", () => {
    render(<Harness initial={{ events: [validEvent()] }} />);
    fireEvent.click(screen.getByTestId("gristblocks-write-confirm"));
    expect(draft().events[0].confirm).toBe(false);
  });

  test("supprimer la dernière règle revient à l'état vide", () => {
    render(<Harness initial={{ events: [validEvent()] }} />);
    fireEvent.click(screen.getByTestId("gristblocks-write-remove-event"));
    expect(draft().events).toEqual([]);
    expect(screen.getByText(/en crée une/)).toBeTruthy();
  });

  test("la source « row » demande une Query et signale la limite v1", () => {
    render(<Harness initial={{ events: [validEvent()] }} />);
    fireEvent.change(screen.getByTestId("gristblocks-write-record"), {
      target: { value: "row" },
    });

    expect(screen.getByTestId("gristblocks-write-query")).toBeTruthy();
    expect(screen.getByTestId("gristblocks-write-warning").textContent).toContain("row");
    expect(draft().events[0].recordKind).toBe("row");
  });
});

// ---------------------------------------------------------------------------
// Colonnes
// ---------------------------------------------------------------------------

describe("WritePanel — colonnes", () => {
  test("la liste des composants vient des props", () => {
    render(<Harness initial={{ events: [validEvent()] }} components={["monInput", "monSelect"]} />);
    const select = screen.getByTestId("gristblocks-write-field-component-0") as HTMLSelectElement;
    const valeurs = Array.from(select.options).map((option) => option.value);
    expect(valeurs).toEqual(["", "monInput", "monSelect"]);
  });

  test("changer la colonne et le composant remonte les deux", () => {
    render(<Harness initial={{ events: [validEvent()] }} />);

    fireEvent.change(screen.getByTestId("gristblocks-write-field-column-0"), {
      target: { value: "actif" },
    });
    fireEvent.change(screen.getByTestId("gristblocks-write-field-component-0"), {
      target: { value: "requestPriority" },
    });

    const champ = draft().events[0].fields[0];
    expect(champ.column).toBe("actif");
    expect(champ.component).toBe("requestPriority");
  });

  test("« + Colonne » ajoute une colonne vide", () => {
    render(<Harness initial={{ events: [validEvent()] }} />);
    fireEvent.click(screen.getByTestId("gristblocks-write-add-field"));

    const champs = draft().events[0].fields;
    expect(champs).toHaveLength(2);
    expect(champs[1].column).toBe("");
  });

  test("« − » retire la bonne colonne", () => {
    render(<Harness initial={{ events: [validEvent()] }} />);
    fireEvent.click(screen.getByTestId("gristblocks-write-add-field"));
    fireEvent.change(screen.getByTestId("gristblocks-write-field-column-1"), {
      target: { value: "actif" },
    });

    fireEvent.click(screen.getByTestId("gristblocks-write-field-remove-0"));

    const champs = draft().events[0].fields;
    expect(champs).toHaveLength(1);
    expect(champs[0].column).toBe("actif");
  });

  test("la transformation booléenne affiche les deux libellés et les remonte", () => {
    render(<Harness initial={{ events: [validEvent()] }} />);
    fireEvent.change(screen.getByTestId("gristblocks-write-field-transform-0"), {
      target: { value: "booleanFromLabels" },
    });

    fireEvent.change(screen.getByTestId("gristblocks-write-field-true-0"), {
      target: { value: "Oui" },
    });

    const champ = draft().events[0].fields[0];
    expect(champ.transform).toBe("booleanFromLabels");
    expect(champ.trueLabel).toBe("Oui");
    expect(champ.falseLabel).toBe("Inactif");
  });
});

// ---------------------------------------------------------------------------
// Validation et état
// ---------------------------------------------------------------------------

describe("WritePanel — validation", () => {
  test("une règle valide est annoncée comme enregistrable", () => {
    render(<Harness initial={{ events: [validEvent()] }} />);
    expect(screen.getByTestId("gristblocks-write-validation").textContent).toContain(
      "Règles valides"
    );
  });

  test("une table vide est signalée par le message du SCHÉMA", () => {
    render(<Harness initial={{ events: [validEvent()] }} />);
    fireEvent.change(screen.getByTestId("gristblocks-write-table"), {
      target: { value: "" },
    });
    expect(screen.getByTestId("gristblocks-write-validation").textContent).toContain(
      "nom de table invalide"
    );
  });

  test("une table interne est refusée à l'écran aussi", () => {
    render(<Harness initial={{ events: [validEvent()] }} />);
    fireEvent.change(screen.getByTestId("gristblocks-write-table"), {
      target: { value: "Gristblocks_Interfaces" },
    });
    expect(screen.getByTestId("gristblocks-write-validation").textContent).toContain(
      "table interne"
    );
  });
});

describe("WritePanel — états d'environnement", () => {
  test("hors widget : un avis s'affiche, mais l'édition RESTE possible", () => {
    // Le brouillon est un état local : préparer ses règles en démonstration
    // doit rester possible, seul l'enregistrement exige un document.
    render(
      <Harness
        initial={{ events: [validEvent()] }}
        notice="Hors document Grist : les règles ne peuvent pas être enregistrées."
      />
    );

    expect(screen.getByTestId("gristblocks-write-notice").textContent).toContain(
      "Hors document Grist"
    );
    const name = screen.getByTestId("gristblocks-write-name") as HTMLInputElement;
    expect(name.disabled).toBe(false);

    fireEvent.change(name, { target: { value: "autreNom" } });
    expect(draft().events[0].name).toBe("autreNom");
  });

  test("des règles stockées illisibles sont signalées en tête", () => {
    render(<Harness problem="« Actions » JSON invalide" />);
    expect(screen.getByTestId("gristblocks-write-problem").textContent).toContain("illisibles");
  });

  test("sans problème de stockage, aucun bandeau", () => {
    render(<Harness initial={{ events: [validEvent()] }} problem={null} />);
    expect(screen.queryByTestId("gristblocks-write-problem")).toBeNull();
  });
});


// ---------------------------------------------------------------------------
// Ergonomie : ce que la capture navigateur a révélé
// ---------------------------------------------------------------------------

describe("WritePanel — lisibilité du diagnostic", () => {
  test("la validation est au-DESSUS du formulaire (visible pendant la saisie)", () => {
    render(<Harness initial={{ events: [validEvent()] }} />);

    const validation = screen.getByTestId("gristblocks-write-validation");
    const nom = screen.getByTestId("gristblocks-write-name");

    // `compareDocumentPosition` : FOLLOWING signifie que `nom` vient après.
    const position = validation.compareDocumentPosition(nom);
    expect(position & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test("une liste de composants vide est EXPLIQUÉE, pas silencieuse", () => {
    render(<Harness initial={{ events: [validEvent()] }} components={[]} />);

    expect(screen.getByTestId("gristblocks-write-no-components").textContent).toContain(
      "Aucun composant ne porte de valeur"
    );
    const select = screen.getByTestId("gristblocks-write-field-component-0") as HTMLSelectElement;
    expect(select.options[0].textContent).toContain("aucun composant");
  });

  test("avec des composants, l'indice disparaît", () => {
    render(<Harness initial={{ events: [validEvent()] }} />);
    expect(screen.queryByTestId("gristblocks-write-no-components")).toBeNull();
  });
});


// ---------------------------------------------------------------------------
// Le lien déclencheur ↔ règle (le point qui prêtait à confusion)
// ---------------------------------------------------------------------------

describe("WritePanel — déclencheurs", () => {
  const usage = { component: "submitButton", event: "click", rule: "saveProject" };

  test("⭐ un nom mal orthographié dans le DSL est SIGNALÉ", () => {
    // Le bouton émet « saveProjet », la règle s'appelle « saveProject ».
    render(
      <Harness
        initial={{ events: [validEvent("saveProject")] }}
        usages={[{ component: "submitButton", event: "click", rule: "saveProjet" }]}
      />
    );

    const alerte = screen.getByTestId("gristblocks-write-orphans");
    expect(alerte.textContent).toContain("saveProjet");
    expect(alerte.textContent).toContain("submitButton");
    expect(alerte.textContent).toContain("orthographe");
  });

  test("le déclencheur de la règle affichée est nommé", () => {
    render(<Harness initial={{ events: [validEvent("saveProject")] }} usages={[usage]} />);

    const bloc = screen.getByTestId("gristblocks-write-triggers");
    expect(bloc.textContent).toContain("submitButton");
    expect(bloc.textContent).toContain("click");
  });

  test("une règle que personne n'émet est signalée comme telle", () => {
    render(<Harness initial={{ events: [validEvent("saveProject")] }} usages={[]} />);

    expect(screen.getByTestId("gristblocks-write-triggers").textContent).toContain(
      "Aucun composant ne déclenche"
    );
  });

  test("pas d'alerte quand tout est correctement branché", () => {
    render(<Harness initial={{ events: [validEvent("saveProject")] }} usages={[usage]} />);
    expect(screen.queryByTestId("gristblocks-write-orphans")).toBeNull();
  });

  test("plusieurs déclencheurs pour une même règle sont listés", () => {
    render(
      <Harness
        initial={{ events: [validEvent("saveProject")] }}
        usages={[usage, { component: "secondButton", event: "doubleClick", rule: "saveProject" }]}
      />
    );
    const bloc = screen.getByTestId("gristblocks-write-triggers").textContent ?? "";
    expect(bloc).toContain("submitButton");
    expect(bloc).toContain("secondButton");
  });
});


describe("WritePanel — robustesse des diagnostics", () => {
  test("⭐ le diagnostic s'affiche même si la règle est encore INCOMPLÈTE", () => {
    // Défaut mesuré dans le navigateur : une colonne vide faisait disparaître
    // « qui déclenche », alors que c'est justement le moment où on remplit.
    render(
      <Harness
        initial={{
          events: [
            {
              ...validEvent("saveProject"),
              fields: [{ column: "", component: "", transform: "none", trueLabel: "Actif", falseLabel: "Inactif" }],
            },
          ],
        }}
        usages={[{ component: "submitButton", event: "click", rule: "saveProject" }]}
      />
    );

    // La validation signale bien l'incomplétude…
    expect(screen.getByTestId("gristblocks-write-validation").textContent).toContain("À corriger");
    // …et le déclencheur est quand même nommé.
    expect(screen.getByTestId("gristblocks-write-triggers").textContent).toContain("submitButton");
  });

  test("un nom vide invite à le renseigner", () => {
    render(<Harness initial={{ events: [{ ...validEvent("saveProject"), name: "" }] }} />);
    expect(screen.getByTestId("gristblocks-write-triggers").textContent).toContain(
      "Renseignez un nom"
    );
  });
});


// ---------------------------------------------------------------------------
// Le bug du focus perdu (mesuré par l'auteur : une lettre, puis éjection)
// ---------------------------------------------------------------------------

describe("WritePanel — saisie continue", () => {
  test("⭐ taper dans « Colonne Grist » ne fait PAS perdre le focus", () => {
    render(<Harness initial={{ events: [validEvent()] }} />);
    const champ = screen.getByTestId("gristblocks-write-field-column-0") as HTMLInputElement;

    champ.focus();
    // Une frappe par appel, comme un humain : la clé React contenait la valeur,
    // ce qui remontait la ligne et éjectait le curseur.
    fireEvent.change(champ, { target: { value: "n" } });
    const apres1 = screen.getByTestId("gristblocks-write-field-column-0") as HTMLInputElement;
    expect(apres1).toBe(champ);
    expect(document.activeElement).toBe(champ);

    fireEvent.change(apres1, { target: { value: "nd" } });
    const apres2 = screen.getByTestId("gristblocks-write-field-column-0") as HTMLInputElement;
    expect(apres2).toBe(champ);
    expect(draft().events[0].fields[0].column).toBe("nd");
  });

  test("taper dans le nom de la règle garde le focus", () => {
    render(<Harness initial={{ events: [validEvent()] }} />);
    const champ = screen.getByTestId("gristblocks-write-name") as HTMLInputElement;
    champ.focus();
    fireEvent.change(champ, { target: { value: "saveProject2" } });
    expect(screen.getByTestId("gristblocks-write-name")).toBe(champ);
    expect(document.activeElement).toBe(champ);
  });
});

// ---------------------------------------------------------------------------
// Le message doit désigner LA règle fautive
// ---------------------------------------------------------------------------

describe("WritePanel — attribution du diagnostic", () => {
  const incomplète = {
    ...emptyEventDraft("ancienne"),
    table: "",
    fields: [{ column: "a", component: "requestOwner", transform: "none" as const, trueLabel: "Actif", falseLabel: "Inactif" }],
  };

  test("⭐ une règle incomplète AILLEURS est nommée, pas attribuée à celle qu'on édite", () => {
    render(<Harness initial={{ events: [validEvent("saveProject"), incomplète] }} />);

    const message = screen.getByTestId("gristblocks-write-validation").textContent ?? "";
    expect(message).toContain("Règle incomplète");
    expect(message).toContain("ancienne");
    expect(message).toContain("nom de table invalide");
  });

  test("éditer la règle fautive donne SON message, sans détour", () => {
    render(<Harness initial={{ events: [incomplète] }} />);
    const message = screen.getByTestId("gristblocks-write-validation").textContent ?? "";
    expect(message).toContain("À corriger");
    expect(message).toContain("nom de table invalide");
    expect(message).not.toContain("Règle incomplète");
  });

  test("deux règles de même nom sont signalées", () => {
    render(
      <Harness initial={{ events: [validEvent("doublon"), validEvent("doublon")] }} />
    );
    expect(screen.getByTestId("gristblocks-write-validation").textContent).toContain(
      "même nom"
    );
  });
});

// ---------------------------------------------------------------------------
// Listes de suggestions (schéma Grist)
// ---------------------------------------------------------------------------

describe("WritePanel — catalogue du document", () => {
  const catalog: SchemaCatalog = {
    tables: ["Projects", "Soudeurs"],
    columns: { Projects: ["actif", "ndevis", "nom"], Soudeurs: ["nom"] },
    types: { Projects: { actif: "Bool", ndevis: "Text" }, Soudeurs: { nom: "Text" } },
  };

  test("les tables du document sont proposées, la valeur reste libre", () => {
    render(<Harness initial={{ events: [validEvent()] }} catalog={catalog} />);

    const options = Array.from(
      screen.getByTestId("gristblocks-write-tables").querySelectorAll("option")
    ).map((option) => option.getAttribute("value"));
    expect(options).toEqual(["Projects", "Soudeurs"]);
    // `datalist` : le champ reste un input libre.
    expect(screen.getByTestId("gristblocks-write-table")).toBeTruthy();
  });

  test("les colonnes de la table choisie sont proposées", () => {
    render(<Harness initial={{ events: [validEvent()] }} catalog={catalog} />);

    const options = Array.from(
      screen.getByTestId("gristblocks-write-columns-0").querySelectorAll("option")
    ).map((option) => option.getAttribute("value"));
    expect(options).toEqual(["actif", "ndevis", "nom"]);
  });

  test("changer de table change les colonnes proposées", () => {
    render(<Harness initial={{ events: [validEvent()] }} catalog={catalog} />);
    fireEvent.change(screen.getByTestId("gristblocks-write-table"), {
      target: { value: "Soudeurs" },
    });

    const options = Array.from(
      screen.getByTestId("gristblocks-write-columns-0").querySelectorAll("option")
    ).map((option) => option.getAttribute("value"));
    expect(options).toEqual(["nom"]);
  });

  test("une table absente du document est signalée", () => {
    render(<Harness initial={{ events: [validEvent()] }} catalog={catalog} />);
    fireEvent.change(screen.getByTestId("gristblocks-write-table"), {
      target: { value: "Projets" },
    });
    expect(screen.getByTestId("gristblocks-write-unknown-table")).toBeTruthy();
  });

  test("sans catalogue, aucune suggestion et aucun signalement", () => {
    render(<Harness initial={{ events: [validEvent()] }} catalog={null} />);
    expect(screen.getByTestId("gristblocks-write-tables").querySelectorAll("option")).toHaveLength(0);
    expect(screen.queryByTestId("gristblocks-write-unknown-table")).toBeNull();
  });

  test("une colonne booléenne sans transformation est signalée avant l'échec", () => {
    render(
      <Harness
        initial={{
          events: [
            {
              ...validEvent(),
              fields: [
                { column: "actif", component: "requestOwner", transform: "none", trueLabel: "Actif", falseLabel: "Inactif" },
              ],
            },
          ],
        }}
        catalog={catalog}
      />
    );
    expect(screen.getByTestId("gristblocks-write-bool-hint-0").textContent).toContain("booléenne");
  });

  test("avec la transformation, l'indice disparaît", () => {
    render(
      <Harness
        initial={{
          events: [
            {
              ...validEvent(),
              fields: [
                { column: "actif", component: "requestOwner", transform: "booleanFromLabels", trueLabel: "Actif", falseLabel: "Inactif" },
              ],
            },
          ],
        }}
        catalog={catalog}
      />
    );
    expect(screen.queryByTestId("gristblocks-write-bool-hint-0")).toBeNull();
  });
});
