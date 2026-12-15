export type WriteTransform =
  | {
      type: "booleanFromLabels";
      trueLabel: string;
      falseLabel: string;
    };

export type WriteFieldBinding = {
  component: string;
  property: string;
  transform?: WriteTransform;
};

export type WriteBindings = {
  table: string;
  fields: Record<string, WriteFieldBinding>;
};

export function transformWriteValue(
  value: unknown,
  transform?: WriteTransform
): unknown {
  if (!transform) {
    return value;
  }

  switch (transform.type) {
    case "booleanFromLabels":
      if (value === transform.trueLabel) {
        return true;
      }

      if (value === transform.falseLabel) {
        return false;
      }

      throw new Error(
        `GristBlocks: valeur booléenne invalide : ${String(value)}`
      );
  }
}

export function resolveWriteFields(
  bindings: WriteBindings,
  getValue: (component: string, property: string) => unknown
): Record<string, unknown> {
  const fields: Record<string, unknown> = {};

  for (const [column, binding] of Object.entries(bindings.fields)) {
    const value = getValue(binding.component, binding.property);

    fields[column] = transformWriteValue(value, binding.transform);
  }

  return fields;
}
