import { customAction } from "lowcoder-core";
import { MultiCompBuilder } from "comps/generators/multi";
import RuleSelectControl from "comps/controls/ruleSelectControl";

export const HOST_EVENT_ACTION_TYPE = "gristblocks_host_event";

export interface HostEventAction {
  type: typeof HOST_EVENT_ACTION_TYPE;
  name: string;
}

const childrenMap = {
  /*
    ⚠️ P8 — une LISTE des règles déclarées, pas une saisie libre.

    Le nom était saisi deux fois (ici et dans le panneau « Écriture ») : deux
    saisies libres pour la même valeur produisent une faute de frappe, donc un
    bouton qui ne fait rien. Le contrôle conserve néanmoins une valeur inconnue
    et retombe sur une saisie libre quand aucune règle n'existe encore.
  */
  name: RuleSelectControl,
};

const Base = new MultiCompBuilder(
  childrenMap,
  () => () => {}
).build();

export class TriggerHostEventActionComp extends Base {
  /**
   * ⚠️ P8 — VUE DE PROPRIÉTÉS, indispensable.
   *
   * Un `MultiCompBuilder` sans `setPropertyViewFn` ni surcharge de
   * `propertyView()` rend un **conteneur vide** : c'est exactement le défaut
   * constaté dans l'inspecteur (le champ du nom n'apparaissait pas du tout,
   * alors que la valeur était bien sérialisée — mesuré en navigateur).
   *
   * Le contrôle du nom porte lui-même son libellé : on lui passe donc le label
   * et il rend la liste déroulante des règles déclarées.
   */
  propertyView() {
    return this.children.name.propertyView({ label: "Règle déclenchée" });
  }

  override getView() {
    const name = this.children.name.getView();

    return () => {
      if (!name) return;

      this.dispatch(
        customAction<HostEventAction>(
          {
            type: HOST_EVENT_ACTION_TYPE,
            name,
          },
          false
        )
      );
    };
  }

  displayName() {
    return "Trigger host event";
  }
}
