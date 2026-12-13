/**
 * GristBlocks — P5.2.1 : premier test d'édition du DSL
 *
 * Objectif : valider expérimentalement l'approche B de l'audit P5.1.
 * Le libellé d'un InputComp est modifié via les actions internes de Lowcoder
 * (wrapChildAction + changeValueAction), puis sérialisé par toJsonValue().
 *
 * Contraintes respectées :
 *  - aucun serveur Lowcoder, aucun accès Grist, aucune dépendance nouvelle ;
 *  - aucune modification directe d'objet JSON : seule la voie « actions » est utilisée ;
 *  - périmètre volontairement minimal : un composant (Input), une propriété (label.text).
 */
import { loadComps } from "comps";
import { InputComp } from "comps/comps/textInputComp/inputComp";
import { evalAndReduce } from "comps/utils";
import { changeValueAction, wrapChildAction } from "lowcoder-core";

beforeAll(async () => {
  await loadComps();
});

test("InputComp : le libellé est créé, puis modifié par une action Lowcoder", () => {
  // --- 1. Création du composant avec une configuration minimale -----------------
  // `label` est un comp imbriqué (MultiCompBuilder) dont l'enfant `text` porte le libellé.
  let comp = new InputComp({
    value: {
      label: { text: "Nom initial" },
    },
  });
  comp = evalAndReduce(comp);

  // --- 2. Vérification de la valeur initiale ------------------------------------
  expect(comp.children.label.children.text.getView()).toBe("Nom initial");

  // --- 3. Modification par une action interne Lowcoder ---------------------------
  // Le libellé vit dans le comp imbriqué `label`, enfant `text`. On construit donc
  // le chemin complet depuis la racine : label -> text, via wrapChildAction.
  const action = wrapChildAction(
    "label",
    wrapChildAction("text", changeValueAction("Nom modifié", true))
  );
  comp = evalAndReduce(comp.reduce(action));

  // --- 4. Vérification en mémoire ------------------------------------------------
  expect(comp.children.label.children.text.getView()).toBe("Nom modifié");

  // --- 5. Sérialisation -----------------------------------------------------------
  const json = comp.toJsonValue();

  // --- 6. Le JSON sérialisé contient bien la nouvelle valeur ---------------------
  expect(json.label.text).toBe("Nom modifié");
  expect(JSON.stringify(json)).toContain("Nom modifié");
  expect(JSON.stringify(json)).not.toContain("Nom initial");
});
