// ⚠️ P7.33 — modules sans types utilisés par le visualiseur (imports
// dynamiques uniquement).
declare module "mammoth/mammoth.browser.js" {
  export function convertToHtml(input: {
    arrayBuffer: ArrayBuffer;
  }): Promise<{ value: string; messages: unknown[] }>;
}
