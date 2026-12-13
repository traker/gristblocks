/**
 * GristBlocks — P8 : rendu du choix de règle dans l'inspecteur.
 *
 * ⚠️ Vérifie le CONTRÔLE, pas le clic dans l'inspecteur natif : l'ancien
 * `Dropdown` de Lowcoder est un composant maison, dont la manipulation DOM est
 * fragile. Ce qui compte ici — liste vs saisie libre, valeur inconnue
 * conservée — est déterministe à ce niveau.
 */
import React from "react";
import { render, screen } from "@testing-library/react";
import { RulePicker } from "./ruleSelectControl";
import { __resetRuleNamesForTests, setRuleNames } from "@gristblocks/grist-bridge";

afterEach(() => __resetRuleNamesForTests());

describe("RulePicker", () => {
  test("aucune règle déclarée : SAISIE LIBRE, avec le renvoi vers l'onglet", () => {
    setRuleNames([]);
    render(<RulePicker value="" onChange={() => undefined} />);

    const input = document.querySelector("input");
    expect(input).not.toBeNull();
    expect(input?.getAttribute("placeholder")).toContain("Écriture");
    // Aucun menu déroulant tant qu'il n'y a rien à choisir.
    expect(document.querySelector(".ant-select")).toBeNull();
  });

  test("des règles existent : LISTE déroulante, pas de saisie libre", () => {
    setRuleNames(["saveProject", "createProject"]);
    render(<RulePicker value="saveProject" onChange={() => undefined} />);

    expect(document.querySelector(".ant-select")).not.toBeNull();
    expect(screen.getByText("saveProject")).toBeTruthy();
  });

  test("⭐ une valeur INCONNUE est affichée et marquée, jamais remplacée", () => {
    setRuleNames(["saveProject"]);
    render(<RulePicker value="saveProjet" onChange={() => undefined} />);

    // Le piège du <select> : sans option correspondante, il bascule sur la
    // première et l'inspecteur réécrirait la configuration en silence.
    expect(screen.getByText(/saveProjet/)).toBeTruthy();
    expect(screen.getByText(/inconnue/)).toBeTruthy();
  });

  test("valeur vide : aucune sélection affichée", () => {
    setRuleNames(["saveProject"]);
    render(<RulePicker value="" onChange={() => undefined} />);

    expect(document.querySelector(".ant-select")).not.toBeNull();
    expect(screen.queryByText("saveProject")).toBeNull();
  });
});
