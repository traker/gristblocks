/**
 * GristBlocks — P8 : l'action « Trigger host event » expose un CHOIX de règle.
 *
 * ⚠️ Pourquoi ce test existe : dans l'inspecteur natif, le rendu des paramètres
 * d'une action passe par `comp.children.comp.propertyView(...)`
 * (`actionSelectorControl.tsx:185`). Une surcharge mal placée ne s'afficherait
 * pas — et le contrôle serait silencieusement absent de l'écran.
 */
import React from "react";
import { render } from "@testing-library/react";
import { evalAndReduce } from "comps/utils";
import { __resetRuleNamesForTests, setRuleNames } from "@gristblocks/grist-bridge";
import { TriggerHostEventActionComp } from "./triggerHostEventAction";

afterEach(() => __resetRuleNamesForTests());

/** Instancie l'action comme le fait le moteur, à partir de sa valeur DSL. */
function action(value: Record<string, unknown>) {
  const comp = evalAndReduce(
    new TriggerHostEventActionComp({
      value: value as never,
      dispatch: () => undefined,
    })
  );
  return comp;
}

describe("TriggerHostEventActionComp", () => {
  test("le champ `name` est sérialisé comme une CHAÎNE (contrat du DSL)", () => {
    const comp = action({ name: "saveProject" });
    expect(comp.toJsonValue()).toEqual({ name: "saveProject" });
  });

  test("le panneau de paramètres rend un contrôle (jamais un fragment vide)", () => {
    setRuleNames(["saveProject"]);
    const comp = action({ name: "" });

    const { container } = render(<>{comp.children.name.propertyView({ label: "Règle" })}</>);

    // Un menu déroulant (des règles existent) — pas un fragment vide.
    expect(container.querySelector(".ant-select")).not.toBeNull();
  });

  test("sans règle déclarée, le contrôle retombe sur une SAISIE LIBRE", () => {
    setRuleNames([]);
    const comp = action({ name: "" });

    const { container } = render(<>{comp.children.name.propertyView({ label: "Règle" })}</>);

    const input = container.querySelector("input");
    expect(input).not.toBeNull();
    expect(input?.getAttribute("placeholder")).toContain("Écriture");
  });

  test("une valeur existante reste affichée même sans règle déclarée", () => {
    setRuleNames([]);
    const comp = action({ name: "saveProject" });

    const { container } = render(<>{comp.children.name.propertyView({ label: "Règle" })}</>);

    // La valeur reste dans le champ : elle n'est ni effacée ni remplacée.
    expect((container.querySelector("input") as HTMLInputElement).value).toBe("saveProject");
  });
});
