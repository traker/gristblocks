export type UpdateRecordAction = [
  "UpdateRecord",
  string,
  number,
  Record<string, unknown>
];

export function buildUpdateRecordAction(
  tableId: string,
  recordId: number,
  fields: Record<string, unknown>
): UpdateRecordAction {
  if (!tableId.trim()) {
    throw new Error("GristBlocks: tableId manquant");
  }

  if (!Number.isInteger(recordId) || recordId <= 0) {
    throw new Error("GristBlocks: recordId invalide");
  }

  if (Object.keys(fields).length === 0) {
    throw new Error("GristBlocks: aucun champ à modifier");
  }

  return ["UpdateRecord", tableId, recordId, fields];
}
