/**
 * GristBlocks — P7.32 : sélection d'une interface Grist pour un item de
 * navigation. La liste provient du Studio (`interfaceBridge`), jamais d'une
 * requête réseau.
 */
import { StringControl } from "./codeControl";
import { controlItem, ControlPropertyViewWrapper } from "lowcoder-design";
import { default as Input } from "antd/es/input";
import { default as Select } from "antd/es/select";
import { getInterfaceChoices } from "@gristblocks/grist-bridge";
import React from "react";
import { ControlParams } from "./controlParams";

export interface InterfaceSelectOptions extends ControlParams {
  /** Valeur vide autorisée (aucune navigation). */
  readonly allowEmpty?: boolean;
}

function InterfaceSelect(props: { value: string; onChange: (value: string) => void }) {
  const choices = getInterfaceChoices();
  if (choices.length === 0) {
    return (
      <Input
        value={props.value}
        onChange={(event) => props.onChange(event.target.value)}
        placeholder="Identifiant d'interface"
        style={{ width: "100%" }}
      />
    );
  }
  return (
    <Select
      showSearch
      allowClear
      style={{ width: "100%" }}
      placeholder="Aucune (pas de navigation)"
      value={props.value === "" ? undefined : props.value}
      options={choices.map((choice) => ({ label: choice.nom, value: String(choice.id) }))}
      onChange={(value: string | undefined) => props.onChange(value ?? "")}
    />
  );
}

class InterfaceSelectControl extends StringControl {
  propertyView(options: InterfaceSelectOptions) {
    return controlItem(
      { filterText: options.label },
      <ControlPropertyViewWrapper {...options}>
        <InterfaceSelect
          value={this.getView()}
          onChange={(value) => this.dispatchChangeValueAction(value)}
        />
      </ControlPropertyViewWrapper>
    );
  }
}

export default InterfaceSelectControl;