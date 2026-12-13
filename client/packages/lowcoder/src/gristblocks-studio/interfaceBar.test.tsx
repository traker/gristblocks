/**
 * GristBlocks — barre d'interfaces : disponibilité de « Créer une interface ».
 *
 * ⚠️ NON-RÉGRESSION : le bouton était conditionné à `interfaces.length === 0`.
 * Dès la première création il disparaissait — et comme c'est le SEUL point
 * d'entrée de la création, plus aucune seconde interface n'était possible.
 */
jest.mock("rehype-raw", () => ({ __esModule: true, default: (o: unknown) => o }), {
  virtual: true,
});

import * as React from "react";
import { render, cleanup, fireEvent } from "@testing-library/react";
import { InterfaceBar } from "./interfaceBar";
import type { PersistedInterface } from "@gristblocks/grist-bridge";

afterEach(cleanup);

const interfaceDe = (id: number, nom: string): PersistedInterface =>
  ({
    id,
    nom,
    dsl: "{}",
    dateModif: null,
    estParDefaut: id === 1,
    formatVersion: 1,
  }) as PersistedInterface;

function renderBar(over: Partial<React.ComponentProps<typeof InterfaceBar>> = {}) {
  const props = {
    mode: "studio" as const,
    onModeChange: () => {},
    interfaces: [] as readonly PersistedInterface[],
    currentId: null,
    pendingName: "",
    dirty: false,
    canWrite: true,
    statusMessage: null,
    isErrorStatus: false,
    onSelectInterface: () => {},
    onCreateInterface: () => {},
    onRenameCommit: () => {},
    onSave: () => {},
    onDiscardChanges: () => {},
    onConfirmSave: () => {},
    onConfirmDiscard: () => {},
    onCancelConfirm: () => {},
    confirm: null,
    ...over,
  };
  return render(<InterfaceBar {...props} />);
}

const boutonCreation = (container: HTMLElement) =>
  container.querySelector('[data-testid="gristblocks-create-interface"]');

// ---------------------------------------------------------------------------
describe("« Créer une interface »", () => {
  test("visible quand AUCUNE interface n'existe", () => {
    const { container } = renderBar();
    expect(boutonCreation(container)).not.toBeNull();
  });

  test("⚠️ TOUJOURS visible quand une interface existe déjà", () => {
    // C'est la régression corrigée : le bouton disparaissait ici.
    const { container } = renderBar({
      interfaces: [interfaceDe(1, "Interface 1")],
      currentId: 1,
    });
    expect(boutonCreation(container)).not.toBeNull();
  });

  test("⚠️ toujours visible avec PLUSIEURS interfaces", () => {
    const { container } = renderBar({
      interfaces: [interfaceDe(1, "Interface 1"), interfaceDe(2, "Interface 2")],
      currentId: 2,
    });
    expect(boutonCreation(container)).not.toBeNull();
  });

  test("⚠️ ABSENT hors document Grist (`canWrite` faux)", () => {
    // Sans droit d'écriture, créer n'a pas de sens : le bouton est masqué.
    const { container } = renderBar({ canWrite: false });
    expect(boutonCreation(container)).toBeNull();
  });

  test("le clic déclenche bien la création, même avec des interfaces existantes", () => {
    let appels = 0;
    const { container } = renderBar({
      interfaces: [interfaceDe(1, "Interface 1")],
      onCreateInterface: () => {
        appels += 1;
      },
    });
    (boutonCreation(container) as HTMLButtonElement).click();
    expect(appels).toBe(1);
  });
});

// ---------------------------------------------------------------------------
// ⚠️ Bascule Runtime ↔ Studio : UN SEUL bouton, libellé = DESTINATION
// ---------------------------------------------------------------------------

const toggleMode = (container: HTMLElement) =>
  container.querySelector('[data-testid="gristblocks-mode-toggle"]');

describe("bascule Runtime / Studio", () => {
  test("⚠️ un SEUL bouton de bascule (pas deux)", () => {
    const { container } = renderBar({ mode: "runtime" });
    expect(toggleMode(container)).not.toBeNull();
    // Les deux anciens boutons ne doivent plus exister.
    expect(container.querySelector('[data-testid="gristblocks-mode-runtime"]')).toBeNull();
    expect(container.querySelector('[data-testid="gristblocks-mode-studio"]')).toBeNull();
  });

  test("⚠️ en Runtime, le libellé dit la DESTINATION : « Studio »", () => {
    const { container } = renderBar({ mode: "runtime" });
    expect(toggleMode(container)!.textContent).toBe("Studio");
  });

  test("⚠️ en Studio, le libellé dit la DESTINATION : « Runtime »", () => {
    const { container } = renderBar({ mode: "studio" });
    expect(toggleMode(container)!.textContent).toBe("Runtime");
  });

  test("depuis Runtime, cliquer demande le passage en STUDIO", () => {
    const demandes: string[] = [];
    const { container } = renderBar({
      mode: "runtime",
      onModeChange: (m) => demandes.push(m),
    });
    (toggleMode(container) as HTMLButtonElement).click();
    expect(demandes).toEqual(["studio"]);
  });

  test("depuis Studio, cliquer demande le passage en RUNTIME", () => {
    const demandes: string[] = [];
    const { container } = renderBar({
      mode: "studio",
      onModeChange: (m) => demandes.push(m),
    });
    (toggleMode(container) as HTMLButtonElement).click();
    expect(demandes).toEqual(["runtime"]);
  });

  test("l'action est annoncée pour les lecteurs d'écran", () => {
    const { container: enRuntime } = renderBar({ mode: "runtime" });
    expect(toggleMode(enRuntime)!.getAttribute("aria-label")).toBe("Passer en Studio");

    const { container: enStudio } = renderBar({ mode: "studio" });
    expect(toggleMode(enStudio)!.getAttribute("aria-label")).toBe("Passer en Runtime");
  });

  test("le toggle est présent dans les deux modes", () => {
    expect(toggleMode(renderBar({ mode: "runtime" }).container)).not.toBeNull();
    expect(toggleMode(renderBar({ mode: "studio" }).container)).not.toBeNull();
  });
});

// ---------------------------------------------------------------------------
// ⚠️ Position de la bascule : EXTRÊME DROITE
// ---------------------------------------------------------------------------

describe("position de la bascule", () => {
  test("⚠️ un SEUL élément absorbe l'espace libre (la bascule)", () => {
    /*
      Deux `marginLeft: "auto"` se PARTAGENT l'espace libre : le bouton se
      serait retrouvé au milieu du vide, pas à l'extrême droite. Le message
      d'état a donc perdu le sien.
    */
    const { container } = renderBar({ mode: "studio", statusMessage: "Enregistré." });
    const avecAuto = [...container.querySelectorAll<HTMLElement>("*")].filter(
      (el) => el.style.marginLeft === "auto"
    );
    expect(avecAuto).toHaveLength(1);
    expect(avecAuto[0].getAttribute("data-testid")).toBe("gristblocks-mode-toggle");
  });

  test("⚠️ le message d'état précède la bascule dans le DOM", () => {
    const { container } = renderBar({ mode: "studio", statusMessage: "Enregistré." });
    const message = container.querySelector('[data-testid="gristblocks-bar-status"]')!;
    const toggle = toggleMode(container)!;
    // `compareDocumentPosition` : le message est AVANT le toggle.
    const position = message.compareDocumentPosition(toggle);
    expect(position & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
  });

  test("⚠️ la bascule reste en dernière position, commandes Studio comprises", () => {
    const { container } = renderBar({
      mode: "studio",
      interfaces: [interfaceDe(1, "Interface 1")],
      currentId: 1,
      statusMessage: "Prêt.",
    });
    // Le toggle est après « Enregistrer » (commande du Studio).
    const enregistrer = container.querySelector('[data-testid="gristblocks-save"]');
    const toggle = toggleMode(container)!;
    if (enregistrer) {
      expect(
        enregistrer.compareDocumentPosition(toggle) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
    }
    expect(toggle).not.toBeNull();
  });

  test("en Runtime, la bascule est aussi présente et unique", () => {
    const { container } = renderBar({ mode: "runtime", statusMessage: "Chargement…" });
    const avecAuto = [...container.querySelectorAll<HTMLElement>("*")].filter(
      (el) => el.style.marginLeft === "auto"
    );
    expect(avecAuto).toHaveLength(1);
    expect(avecAuto[0].getAttribute("data-testid")).toBe("gristblocks-mode-toggle");
  });
});

// ---------------------------------------------------------------------------
// ⚠️ P6.B — rangée « Gestion » (supprimer / dupliquer / défaut / export / import)
// ---------------------------------------------------------------------------

describe("rangée Gestion", () => {
  const manage = (container: HTMLElement) =>
    container.querySelector('[data-testid="gristblocks-manage"]');
  const bouton = (container: HTMLElement, id: string) =>
    container.querySelector(`[data-testid="${id}"]`) as HTMLButtonElement | null;

  const actions = {
    onSetDefault: () => {},
    onDuplicate: () => {},
    onDelete: () => {},
    onExport: () => {},
    onImportFile: () => {},
  };

  test("ABSENTE sans interface courante", () => {
    const { container } = renderBar({
      interfaces: [interfaceDe(1, "A")],
      currentId: null,
      ...actions,
    });
    expect(manage(container)).toBeNull();
  });

  test("ABSENTE en Runtime (le Runtime n'édite rien)", () => {
    const { container } = renderBar({
      mode: "runtime",
      interfaces: [interfaceDe(1, "A")],
      currentId: 1,
      ...actions,
    });
    expect(manage(container)).toBeNull();
  });

  test("présente en Studio avec une interface courante : les 5 actions", () => {
    const { container } = renderBar({
      interfaces: [interfaceDe(1, "A")],
      currentId: 1,
      ...actions,
    });
    expect(manage(container)).not.toBeNull();
    for (const id of [
      "gristblocks-set-default",
      "gristblocks-duplicate",
      "gristblocks-export",
      "gristblocks-import",
      "gristblocks-delete",
    ]) {
      expect(bouton(container, id)).not.toBeNull();
    }
  });

  test("« Par défaut » est désactivé quand l'interface EST déjà le défaut", () => {
    const { container } = renderBar({
      interfaces: [interfaceDe(1, "A")],
      currentId: 1,
      isDefault: true,
      ...actions,
    });
    const boutonDefaut = bouton(container, "gristblocks-set-default")!;
    expect(boutonDefaut.disabled).toBe(true);
    expect(boutonDefaut.textContent).toContain("Par défaut");
  });

  test("sans droit d'écriture : écritures désactivées, EXPORT actif", () => {
    const { container } = renderBar({
      interfaces: [interfaceDe(1, "A")],
      currentId: 1,
      canWrite: false,
      ...actions,
    });
    expect(bouton(container, "gristblocks-delete")!.disabled).toBe(true);
    expect(bouton(container, "gristblocks-duplicate")!.disabled).toBe(true);
    expect(bouton(container, "gristblocks-set-default")!.disabled).toBe(true);
    expect(bouton(container, "gristblocks-import")!.disabled).toBe(true);
    expect(bouton(container, "gristblocks-export")!.disabled).toBe(false);
  });

  test("les clics appellent les handlers (défaut, duplication, suppression)", () => {
    const appels: string[] = [];
    const { container } = renderBar({
      interfaces: [interfaceDe(1, "A")],
      currentId: 1,
      onSetDefault: () => appels.push("defaut"),
      onDuplicate: () => appels.push("dupliquer"),
      onDelete: () => appels.push("supprimer"),
      onExport: () => appels.push("exporter"),
      onImportFile: () => {},
    });
    bouton(container, "gristblocks-set-default")!.click();
    bouton(container, "gristblocks-duplicate")!.click();
    bouton(container, "gristblocks-delete")!.click();
    bouton(container, "gristblocks-export")!.click();
    expect(appels).toEqual(["defaut", "dupliquer", "supprimer", "exporter"]);
  });

  test("le fichier choisi est transmis à `onImportFile`, puis l'input est vidé", () => {
    const recus: File[] = [];
    const { container } = renderBar({
      interfaces: [interfaceDe(1, "A")],
      currentId: 1,
      ...actions,
      onImportFile: (file) => recus.push(file),
    });
    const input = container.querySelector(
      '[data-testid="gristblocks-import-input"]'
    ) as HTMLInputElement;
    const fichier = new File(['{"gristblocks":"interface"}'], "x.gristblocks.json", {
      type: "application/json",
    });
    fireEvent.change(input, { target: { files: [fichier] } });
    expect(recus).toHaveLength(1);
    expect(recus[0].name).toBe("x.gristblocks.json");
    // ⚠️ Vidé AVANT le traitement : réimporter le même fichier re-déclenche.
    expect(input.value).toBe("");
  });
});

describe("sélecteur d'interface — état vide (P6.B)", () => {
  const select = (container: HTMLElement) =>
    container.querySelector('[data-testid="gristblocks-interface-select"]') as HTMLSelectElement;

  test("⚠️ aucune interface courante : option explicite, pas la première par défaut", () => {
    const { container } = renderBar({
      interfaces: [interfaceDe(1, "Mon interface")],
      currentId: null,
    });
    const s = select(container);
    expect(s.value).toBe("");
    expect(s.options[0].textContent).toContain("aucune interface sélectionnée");
  });

  test("avec une interface courante : pas de placeholder", () => {
    const { container } = renderBar({
      interfaces: [interfaceDe(1, "Mon interface")],
      currentId: 1,
    });
    const s = select(container);
    expect(s.value).toBe("1");
    expect(s.options[0].value).toBe("1");
  });
});

describe("commandes Studio — store vide modifié (P6.B)", () => {
  test("sans interface courante mais DIRTY : Enregistrer est visible", () => {
    const { container } = renderBar({ currentId: null, dirty: true });
    expect(container.querySelector('[data-testid="gristblocks-save"]')).not.toBeNull();
  });

  test("sans interface courante et PROPRE : aucune commande d'édition", () => {
    const { container } = renderBar({ currentId: null, dirty: false });
    expect(container.querySelector('[data-testid="gristblocks-save"]')).toBeNull();
  });
});
