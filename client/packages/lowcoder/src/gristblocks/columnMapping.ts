export type ColumnMapping = Record<string, string>;

export type ColumnTransform = {
  type: "booleanLabels";
  trueLabel: string;
  falseLabel: string;
};

export type ColumnTransforms = Record<string, ColumnTransform>;

export function mapColumns(
  rows: Record<string, unknown>[],
  mapping: ColumnMapping,
  transforms: ColumnTransforms = {}
): Record<string, unknown>[] {
  return rows.map(row =>
    Object.fromEntries(
      Object.entries(mapping).map(([target, source]) => {
        const value = row[source];
        const transform = transforms[target];

        if (transform?.type === "booleanLabels") {
          return [
            target,
            value === true
              ? transform.trueLabel
              : transform.falseLabel,
          ];
        }

        return [target, value ?? ""];
      })
    )
  );
}
