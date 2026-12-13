/**
 * GristBlocks — P7.2 : la hauteur des graphiques et de Mermaid est RÉGLABLE.
 *
 * ⚠️ Régression mesurée : `autoHeight()` vaut `true` par défaut
 * (`multiBaseComp.tsx:273`), et `getResizeHandles` (`layout/utils.ts:447`) ne
 * rend alors que les poignées `["e","w"]`. Les graphiques n'étaient
 * redimensionnables qu'horizontalement.
 */
import {
  GbBarChartComp,
  GbLineChartComp,
  GbPieChartComp,
} from "./gbChartComp";
import { GbMermaidComp } from "./gbMermaidComp";

describe("P7.2 — poignées de redimensionnement", () => {
  test("⭐ les trois graphiques autorisent la hauteur (autoHeight = false)", () => {
    for (const Comp of [GbBarChartComp, GbLineChartComp, GbPieChartComp]) {
      expect(Comp.prototype.autoHeight.call({})).toBe(false);
    }
  });

  test("⭐ Mermaid autorise aussi la hauteur", () => {
    expect(GbMermaidComp.prototype.autoHeight.call({})).toBe(false);
  });
});
