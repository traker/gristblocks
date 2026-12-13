/**
 * GristBlocks — P5.7.3.D2.B : synchronisation Grist → Query native.
 *
 * ## Rôle
 *
 * Réexécuter la Query `grist` quand — et seulement quand — les DONNÉES de la
 * section changent, en passant par le cycle natif :
 *
 *     dataSource.subscribe()            (unique abonnement SDK, partagé)
 *       → executeQueryAction()          (action NATIVE)
 *         → QueryComp.executeQuery
 *           → GristQuery.getView() → fetchRows()
 *             → processResult → query.data
 *
 * ## ⚠️ Deux sources d'événements DISTINCTES
 *
 *     DSL change       → DslStore.subscribe      (déjà utilisé par le Studio)
 *     Données changent → dataSource.subscribe    (raccordé ICI)
 *
 * On raccorde la SECONDE, jamais la première : s'abonner au store ferait
 * réexécuter la Query à chaque frappe dans l'inspecteur, ce qui est
 * exactement le déclenchement excessif à éviter.
 *
 * ## ⚠️ Éviter la double exécution au démarrage
 *
 * `QueryView` déclenche DÉJÀ une exécution au montage (`triggerType:
 * automatic`). Or le premier snapshot arrive souvent APRÈS, et notifierait une
 * seconde exécution pour des données que la Query vient de lire.
 *
 * On IGNORE donc la première notification reçue après l'abonnement : elle
 * correspond au chargement, déjà lu par l'exécution initiale. Le compteur de
 * version (`getSnapshotVersion`) sert ensuite à dédupliquer deux notifications
 * successives sans changement réel. Ce sont des VARIABLES, pas un moteur de
 * réactivité.
 *
 * ## Aucune file d'attente, aucun debounce
 *
 * Les exécutions concurrentes sont DÉJÀ gérées par le moteur :
 * `latestExecution[queryId]` et `lastQueryStartTime` font qu'un résultat tardif
 * est ignoré (`queryComp.tsx:465-470`). Ajouter une temporisation serait une
 * complexité inutile tant que ce mécanisme suffit.
 */

import { executeQueryAction, customAction } from "lowcoder-core";
import type { RootComp } from "comps/comps/rootComp";
import { getSnapshotVersion, createGristDataSource, subscribeToSelection, readGristSdk } from "@gristblocks/grist-bridge";


/** Ce qui est nécessaire pour lire les Queries d'un arbre. */
interface QueryHost {
  getRoot(): RootComp;
}

/**
 * Rend les vrais `QueryComp` de type `grist` d'un arbre.
 *
 * ⚠️ On passe par `root.children.queries.children` et NON par
 * `findCompByName`, qui rend `queryComp.children.comp` — c'est-à-dire le
 * `GristQuery` (l'exécuteur), pas le conteneur qui porte la méthode exposée
 * `run` et qui reçoit `EXECUTE_QUERY`. Constat mesuré en C3.B.
 */
function findGristQueries(root: RootComp): Array<{ name: string; dispatch: (a: unknown) => void }> {
  const queries = (root as unknown as { children: { queries: { children: Record<string, unknown> } } })
    .children.queries.children;

  const resultat: Array<{ name: string; dispatch: (a: unknown) => void }> = [];

  for (const key of Object.keys(queries)) {
    const q = queries[key] as {
      children?: { compType?: { getView(): unknown }; name?: { getView(): unknown } };
      dispatch?: (a: unknown) => void;
    };
    const compType = q?.children?.compType?.getView?.();
    if (compType !== "grist") continue;
    if (typeof q.dispatch !== "function") continue;
    const name = q.children?.name?.getView?.();
    resultat.push({ name: typeof name === "string" ? name : key, dispatch: q.dispatch.bind(q) });
  }

  return resultat;
}

/**
 * Réexécute TOUTES les Queries de type `grist` d'un arbre, par l'action
 * NATIVE (`executeQueryAction`) — la même que `QueryView` dispatche lui-même.
 *
 * ⚠️ P8 — exporté pour être réutilisé **après une écriture** : une écriture
 * réussie doit rafraîchir ce que l'interface affiche. Le mécanisme est
 * strictement le même que pour un changement de données Grist, ce qui évite
 * deux voies de rafraîchissement à maintenir.
 *
 * Rend le nombre de Queries sollicitées. Ne lève jamais : un arbre
 * indisponible ou un dispatch en échec n'interrompt pas les autres.
 */
export function reexecuteGristQueries(host: QueryHost): number {
  let queries: Array<{ name: string; dispatch: (a: unknown) => void }>;
  try {
    queries = findGristQueries(host.getRoot());
  } catch {
    return 0;
  }

  let dispatched = 0;
  for (const q of queries) {
    try {
      q.dispatch(executeQueryAction({}));
      dispatched += 1;
    } catch {
      // Un dispatch qui échoue ne doit pas interrompre les autres Queries.
    }
  }
  return dispatched;
}

/**
 * Raccorde les changements de données Grist à la réexécution des Queries.
 *
 * Rend une fonction de DÉCONNEXION, à appeler au démontage.
 *
 * ⚠️ Sans SDK Grist, ne fait RIEN et rend une fonction inerte : le pilote
 * standalone conserve exactement son comportement.
 */
export function connectGristToQueries(host: QueryHost): () => void {
  // Hors widget Grist : aucune synchronisation, aucun abonnement.
  if (!readGristSdk()) return () => {};

  const source = createGristDataSource("");
  if (typeof source.subscribe !== "function") return () => {};

  let versionTraitee = getSnapshotVersion();
  let actif = true;

  /**
   * ⚠️ La PREMIÈRE notification est celle du CHARGEMENT.
   *
   * `QueryView` déclenche une exécution à son montage, laquelle appelle
   * `fetchRows()` et ATTEND cette notification. Quand elle arrive, elle est
   * donc DÉJÀ consommée — la compter comme un changement produirait une
   * SECONDE exécution à chaque chargement du widget.
   *
   * Vérifié par traçage : la version passe de 0 à 1 sur cette notification de
   * chargement, ce qui trompait une garde fondée sur la seule version.
   */
  let premiereNotificationVue = false;

  const off = source.subscribe(() => {
    // ⚠️ Garde de démontage : une notification reçue après déconnexion ne doit
    // produire AUCUN dispatch.
    if (!actif) return;

    const version = getSnapshotVersion();

    if (!premiereNotificationVue) {
      premiereNotificationVue = true;
      versionTraitee = version;
      return;
    }

    // Aucune nouvelle donnée depuis le dernier traitement : rien à réexécuter.
    if (version === versionTraitee) return;
    versionTraitee = version;

    // Action NATIVE, via le même chemin qu'après une écriture (P8).
    reexecuteGristQueries(host);
  });

  return () => {
    actif = false;
    off();
  };
}

// ---------------------------------------------------------------------------
// Sélection → `tempState` (flux `onRecord`, DISTINCT des données)
// ---------------------------------------------------------------------------

/** Nom du `tempState` alimenté par la sélection. */
export const SELECTED_RECORD_STATE = "selectedRecord";

/**
 * Raccorde la SÉLECTION Grist à un `tempState` exposé aux expressions.
 *
 * ## Chemin
 *
 *     onRecord → dataSource.subscribeToSelection()
 *       → executeMethod(setValue) sur le tempState NATIF
 *         → processResult… non : simple changement d'état du comp
 *           → {{ selectedRecord.value.nom }} se réévalue
 *
 * ## ⚠️ Ce raccordement ne réexécute AUCUNE Query
 *
 * C'est un flux de SÉLECTION, pas de données. Il est délibérément séparé de
 * `connectGristToQueries` : un changement de sélection ne doit pas déclencher
 * les Queries.
 *
 * ## Voie d'écriture
 *
 * `tempState.executeMethod(customAction({type:"execute", methodName:"setValue",
 * params:[record]}, false))` — mesuré : le conteneur expose `executeMethod` et
 * la méthode `setValue`. C'est le mécanisme natif déjà employé en D3.2.
 *
 * ⚠️ En l'absence de `tempState` dans le DSL, la fonction ne fait RIEN et rend
 * une fonction inerte : le Studio standalone, ou un DSL sans ce state, n'est
 * pas affecté.
 */
export function connectSelectionToTempState(host: QueryHost): () => void {
  if (!readGristSdk()) return () => {};

  let actif = true;

  const off = subscribeToSelection((record) => {
    if (!actif) return;

    let comp: TempStateComp | undefined;
    try {
      comp = findTempState(host.getRoot(), SELECTED_RECORD_STATE);
    } catch {
      return;
    }
    if (!comp || typeof comp.executeMethod !== "function") return;

    try {
      /*
        ⚠️ `setValue` attend un OBJET JSON — l'enregistrement de `onRecord` lui
        convient tel quel. Le piège de D3.2 (passer une CHAÎNE JSON) ne
        s'applique pas ici : c'est le contrôle DSL qui exige une chaîne, pas la
        méthode exposée.
      */
      comp.executeMethod(
        customAction(
          { type: "execute", methodName: "setValue", params: [record] },
          false
        )
      );
    } catch {
      // Un échec d'écriture ne doit pas casser la page.
    }
  });

  return () => {
    actif = false;
    off();
  };
}

/** Vue minimale d'un `tempState` : de quoi écrire sa valeur. */
interface TempStateComp {
  executeMethod(action: unknown): unknown;
}

/**
 * Trouve un `tempState` par son nom dans l'arbre VIVANT.
 *
 * ⚠️ On parcourt `root.children.tempStates.children` directement. Le garde
 * n'est pas consulté ici : c'est une lecture d'arbre, pas une validation DSL.
 */
function findTempState(root: RootComp, name: string): TempStateComp | undefined {
  const states = (root as unknown as {
    children: { tempStates: { children: Record<string, unknown> } };
  }).children.tempStates.children;

  for (const key of Object.keys(states)) {
    const c = states[key] as {
      children?: { name?: { getView(): unknown } };
    } & Partial<TempStateComp>;
    if (c?.children?.name?.getView?.() === name && typeof c.executeMethod === "function") {
      return c as TempStateComp;
    }
  }
  return undefined;
}
