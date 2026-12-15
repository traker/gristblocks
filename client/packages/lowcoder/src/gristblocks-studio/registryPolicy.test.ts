/**
 * GristBlocks — la liste blanche et le registre ne peuvent pas diverger.
 *
 * ## Pourquoi ce test existe
 *
 * Deux listes décrivent les composants, et elles doivent dire **la même chose** :
 *
 *   - `ALLOWED_*` (`grist-bridge/src/dslGuard.ts`) : la POLITIQUE — ce qu'un DSL
 *     a le droit de contenir, donc ce que le widget acceptera d'afficher ;
 *   - `uiCompMap` (`comps/index.tsx`) : l'IMPLÉMENTATION — ce que le Studio sait
 *     construire et ce qui part dans le bundle.
 *
 * Elles ne peuvent pas fusionner : la garde est **pure** (aucun import de
 * composant, c'est ce qui la rend portable), le registre est **lourd** (il
 * embarque chaque composant). Mais une divergence silencieuse est pire que les
 * deux listes :
 *
 *   - un type autorisé mais non enregistré → un DSL valide que rien n'affiche ;
 *   - un composant enregistré mais non autorisé → du poids dans le bundle pour
 *     un composant qu'aucun DSL ne peut instancier.
 *
 * Ce test rend les deux cas impossibles à livrer.
 *
 * ## Ajouter un composant
 *
 * 1. l'ajouter à la liste `ALLOWED_*` correspondante dans `dslGuard.ts` ;
 * 2. l'ajouter à `uiCompMap` dans `comps/index.tsx`.
 * Ce test échoue tant que les deux ne sont pas faits — c'est voulu.
 */
import {
  ALLOWED_COMPONENT_TYPES,
  ALLOWED_CONTAINER_TYPES,
  ALLOWED_FORM_COMPONENT_TYPES,
  ALLOWED_NATIVE_COMPONENT_TYPES,
  ALLOWED_PRESENTATION_COMPONENT_TYPES,
} from "@gristblocks/grist-bridge";

/** Tous les types qu'un DSL a le droit de contenir. */
const AUTORISES: readonly string[] = [
  ...ALLOWED_COMPONENT_TYPES,
  ...ALLOWED_PRESENTATION_COMPONENT_TYPES,
  ...ALLOWED_FORM_COMPONENT_TYPES,
  ...ALLOWED_CONTAINER_TYPES,
  ...ALLOWED_NATIVE_COMPONENT_TYPES,
];

describe("politique ↔ registre", () => {
  /** Chargé dynamiquement : le registre instancie des composants React. */
  let enregistres: string[] = [];

  beforeAll(async () => {
    const { uiCompMap } = await import("comps");
    enregistres = Object.keys(uiCompMap);
  });

  test("aucun type autorisé n'est absent du registre", () => {
    const manquants = AUTORISES.filter((type) => !enregistres.includes(type));
    expect({ manquants }).toEqual({ manquants: [] });
  });

  test("⭐ aucun composant du registre n'est hors liste blanche", () => {
    const excedent = enregistres.filter((type) => !AUTORISES.includes(type));
    expect({ excedent }).toEqual({ excedent: [] });
  });

  test("les listes ne sont pas vides (un test qui ne teste rien)", () => {
    expect(AUTORISES.length).toBeGreaterThan(0);
    expect(enregistres.length).toBeGreaterThan(0);
  });
});
