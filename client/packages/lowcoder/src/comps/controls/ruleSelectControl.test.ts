/**
 * GristBlocks — P8 : options du choix de règle.
 *
 * `ruleSelectOptions` est la fonction qui décide quoi afficher — c'est elle qui
 * porte la règle de CONSERVATION d'une valeur inconnue. Le composant React ne
 * fait que la rendre.
 */
import { ruleSelectOptions } from "./ruleSelectControl";

describe("ruleSelectOptions", () => {
  test("aucune règle déclarée : saisie libre (jamais une impasse)", () => {
    expect(ruleSelectOptions("", [])).toEqual({ mode: "input" });
    expect(ruleSelectOptions("saveProject", [])).toEqual({ mode: "input" });
  });

  test("valeur connue : liste simple, sans doublon", () => {
    expect(ruleSelectOptions("saveProject", ["saveProject", "createProject"])).toEqual({
      mode: "select",
      names: ["saveProject", "createProject"],
      unknown: false,
    });
  });

  test("valeur vide : liste simple, aucune sélection", () => {
    const choix = ruleSelectOptions("", ["saveProject"]);
    expect(choix).toEqual({ mode: "select", names: ["saveProject"], unknown: false });
  });

  test("⭐ valeur INCONNUE : conservée et ajoutée aux options", () => {
    // Piège du <select> : une valeur absente des options se rabat sur la
    // première — l'inspecteur réécrirait alors la configuration en silence.
    const choix = ruleSelectOptions("saveProjet", ["saveProject"]);
    expect(choix).toEqual({
      mode: "select",
      names: ["saveProjet", "saveProject"],
      unknown: true,
    });
  });

  test("les espaces parasites sont normalisés pour la comparaison", () => {
    const choix = ruleSelectOptions("  saveProject  ", ["saveProject"]);
    expect(choix).toEqual({ mode: "select", names: ["saveProject"], unknown: false });
  });

  test("une valeur faite d'espaces est traitée comme vide", () => {
    const choix = ruleSelectOptions("   ", ["saveProject"]);
    expect(choix).toEqual({ mode: "select", names: ["saveProject"], unknown: false });
  });
});
