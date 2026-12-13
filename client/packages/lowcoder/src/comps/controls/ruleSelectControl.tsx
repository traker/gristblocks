/**
 * GristBlocks — P8 : choix du NOM D'UNE RÈGLE d'écriture.
 *
 * ## Rôle
 *
 * Remplacer la saisie libre du nom de règle par une **liste déroulante des
 * règles réellement déclarées** dans l'interface. C'est le même nom qui est
 * saisi dans l'action du composant et déclaré dans le panneau « Écriture » :
 * deux saisies libres pour une même valeur produisent tôt ou tard une faute de
 * frappe, donc un bouton muet.
 *
 * ## ⚠️ Ce contrôle n'enferme PAS la valeur
 *
 * Trois cas, et un seul comportement acceptable :
 *
 *   1. **aucune règle déclarée** → saisie libre, avec un texte qui explique où
 *      créer la règle. Un menu vide serait une impasse : on doit pouvoir
 *      préparer un DSL avant la règle.
 *   2. **la valeur est dans la liste** → liste déroulante, sélection normale.
 *   3. **la valeur est ABSENTE** (configuration plus ancienne, faute de frappe
 *      corrigée ailleurs) → elle reste affichée, marquée comme inconnue, et
 *      **n'est jamais effacée** par un simple rendu de l'inspecteur.
 *
 * Ce dernier point est le piège classique : un `<select>` dont la valeur n'existe
 * pas dans ses options se rabat silencieusement sur la première.
 *
 * ## ⚠️ Pourquoi `valueComp` et non `StringControl`
 *
 * Le nom d'une règle est une **chaîne littérale**, jamais une expression.
 * `StringControl` est un `codeControl` : il évalue son contenu. On garde donc
 * `valueComp` (stockage tel quel) et on n'ajoute que l'affichage — même choix
 * que `GristTableControl` pour le nom de table (`gristQuery.tsx:183-193`).
 */
import { changeValueAction } from "lowcoder-core";
import { valueComp } from "comps/generators";
import { getRuleNames, subscribeRuleNames } from "@gristblocks/grist-bridge";
import { default as Input } from "antd/es/input";
import { default as Select } from "antd/es/select";
import React from "react";

/**
 * Options à proposer pour une valeur courante.
 *
 * ⚠️ Fonction PURE, exportée pour être testée sans React : c'est elle qui porte
 * la règle de conservation d'une valeur inconnue.
 *
 * @returns `mode: "input"` quand aucune règle n'existe (saisie libre),
 *          sinon les options et l'information « valeur inconnue ».
 */
export function ruleSelectOptions(
  current: string,
  names: readonly string[]
): { mode: "select"; names: string[]; unknown: boolean } | { mode: "input" } {
  const trimmed = typeof current === "string" ? current.trim() : "";
  if (names.length === 0) return { mode: "input" };

  const connus = names.slice();
  const unknown = trimmed !== "" && !connus.includes(trimmed);
  // Une valeur inconnue est AJOUTÉE aux options pour rester sélectionnable.
  const options = unknown ? [trimmed, ...connus] : connus;

  return { mode: "select", names: options, unknown };
}

/** ⚠️ Exporté pour être testé seul (le `propertyView` exige un comp instancié). */
export function RulePicker(props: { value: string; onChange: (value: string) => void }) {
  /*
    ⚠️ `useSyncExternalStore` : la liste publiée par le Studio change PENDANT
    que l'inspecteur est ouvert (l'auteur crée une règle dans le panneau). Sans
    abonnement, la liste resterait figée jusqu'au prochain rendu du comp.
  */
  const names = React.useSyncExternalStore(subscribeRuleNames, getRuleNames, getRuleNames);
  const choix = ruleSelectOptions(props.value, names);

  if (choix.mode === "input") {
    return (
      <Input
        value={props.value}
        placeholder="Aucune règle déclarée — onglet « Écriture »"
        onChange={(event) => props.onChange(event.target.value)}
        style={{ width: "100%" }}
      />
    );
  }

  return (
    <Select
      showSearch
      allowClear
      style={{ width: "100%" }}
      placeholder="Choisir une règle"
      value={props.value === "" ? undefined : props.value}
      options={choix.names.map((name) => ({
        // La valeur inconnue est signalée SANS être masquée ni remplacée.
        label: choix.unknown && name === props.value.trim() ? `${name} (inconnue)` : name,
        value: name,
      }))}
      onChange={(value: string | undefined) => props.onChange(value ?? "")}
    />
  );
}

/**
 * Contrôle du nom de règle.
 *
 * ⚠️ `editDSL: true` : une saisie de l'auteur est une édition du DSL, comme
 * pour le nom de table (`gristQuery.tsx:189`).
 */
const RuleSelectControl = class extends valueComp<string>("") {
  override getPropertyView() {
    return (
      <RulePicker
        value={this.value}
        onChange={(value) => this.dispatch(changeValueAction(value, true))}
      />
    );
  }
};

export default RuleSelectControl;
