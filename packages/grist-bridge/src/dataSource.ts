/**
 * GristBlocks Studio — couche de données.
 *
 * Sépare conceptuellement les deux environnements cibles :
 *
 *   - "standalone" : données simulées, pour développer et tester hors Grist ;
 *   - "grist"      : données réelles via l'API Grist.
 *
 * Le même DSL et les mêmes bindings doivent être utilisables dans les deux
 * modes : c'est pourquoi l'interface ne manipule que des lignes déjà mappées
 * (tableaux d'objets), exactement comme le pont Grist déclaratif existant.
 *
 * ## P5.7.3.D1 — lecture réelle et abonnement partagé
 *
 * `fetchRows()` reste une **lecture ponctuelle**. Le flux temps réel est une
 * capacité DISTINCTE, déclarée par `subscribe?()` — on ne détourne pas une API
 * de lecture pour y loger un abonnement permanent.
 *
 * ⚠️ Le SDK Grist n'offre AUCUN désabonnement : `onRecords()` rend `undefined`
 * (mesuré). Chaque appel AJOUTE un abonné, définitivement. La stratégie est
 * donc un **abonnement SDK unique**, créé paresseusement, qui diffuse à des
 * consommateurs internes. Le « désabonnement » rendu par `subscribe()` est
 * purement LOGIQUE : il retire le consommateur de notre registre, sans rien
 * annuler côté SDK — ce qu'il est impossible de faire.
 */

import {
  readGristSdk,
  gristColumnsToRows,
  normalizeGristRow,
  normalizeGristRows,
  type GristRow,
  type GristColumnData,
} from "./gristTypes";

export type GristBlocksMode = "standalone" | "grist";

/** Une ligne de données métier, déjà mappée depuis Grist vers les clés du DSL. */
export type GristBlocksRow = Record<string, unknown>;

/** Fonction rendue par `subscribe()` : retire le consommateur du registre local. */
export type Unsubscribe = () => void;

/**
 * Contrat commun aux deux modes.
 *
 * `subscribe` est OPTIONNEL : toutes les sources ne poussent pas de mises à
 * jour. Le mode standalone ne l'implémente pas — il n'a pas de flux.
 */
export interface GristBlocksDataSource {
  readonly mode: GristBlocksMode;
  readonly table: string;
  /**
   * ⚠️ P5.8.D.2.C.2.A.1 — la table est-elle un **choix explicite** de l'auteur ?
   *
   * ## Pourquoi ce drapeau est nécessaire
   *
   * `table` est une simple chaîne, et les appelants lui donnent deux sens :
   *
   *   - `studioPage.tsx:978` passe `"Projects"` pour désigner **la table de la
   *     SECTION** (le nom est celui de la section, pas une cible distincte) ;
   *   - `gristQuery.tsx:223` passe un nom **choisi par l'utilisateur** dans le
   *     DSL, qui peut différer de la section.
   *
   * Deviner l'intention depuis la chaîne est impossible : `"Projects"` et
   * `"Contacts"` sont également opaques. On rend donc l'intention EXPLICITE.
   *
   * ## Effet
   *
   * `true` → la source lit la table nommée et n'utilise PAS le cache de section.
   * `false` (défaut) → comportement historique : cache du flux `onRecords`.
   */
  readonly tableIsExplicit?: boolean;
  /** Charge les lignes de la table liée. Lecture PONCTUELLE. */
  fetchRows(): Promise<GristBlocksRow[]>;
  /** S'abonne aux changements de données. Absent si la source ne pousse rien. */
  subscribe?(callback: (rows: GristBlocksRow[]) => void): Unsubscribe;
}

/**
 * Identifiant interne de la **section courante**.
 *
 * ⚠️ Ce n'est PAS un identifiant de table Grist. C'est une constante interne
 * qui désigne « la table liée à la section qui héberge ce widget » — celle que
 * `onRecords` alimente, et dont le nom réel est connu de Grist seul.
 *
 * Pourquoi une constante nommée plutôt qu'une chaîne vide : `""` serait
 * ambigu (table absente ? nom vide ? oubli ?), alors que ce marqueur dit
 * exactement ce qu'il désigne. Il évite aussi de faire croire qu'on manipule
 * un identifiant Grist.
 */
export const CURRENT_SECTION = "@section";

/** Vrai si l'identifiant désigne la section courante plutôt qu'une table nommée. */
export function isCurrentSection(table: string): boolean {
  return table === CURRENT_SECTION;
}

/**
 * Mode standalone : données simulées, aucun accès réseau.
 * Ces lignes imitent la forme produite par le mapping Grist du démonstrateur.
 */
export const standaloneSource: GristBlocksDataSource = {
  mode: "standalone",
  table: "Projects",
  async fetchRows() {
    return [
      { Asset: "Conveyor A-12", Owner: "Maya", Priority: "High" },
      { Asset: "Pump P-08", Owner: "Leon", Priority: "Routine" },
      { Asset: "HVAC H-03", Owner: "Sam", Priority: "Review" },
    ];
  },
  // Pas de `subscribe` : une source statique ne notifie rien.
};

// ---------------------------------------------------------------------------
// Abonnement SDK PARTAGÉ + snapshot
// ---------------------------------------------------------------------------

/**
 * Consommateurs du flux, partagés par TOUTES les instances de source.
 *
 * ⚠️ Registre de MODULE, et non d'instance : le SDK n'accepte qu'un seul
 * abonnement utile, donc deux instances de source doivent partager le même.
 */
const consumers = new Set<(rows: GristBlocksRow[]) => void>();

/** Vrai dès que l'abonnement SDK a été posé — il ne peut plus être retiré. */
let sdkSubscribed = false;

/**
 * Dernier snapshot VALIDE reçu de `onRecords`.
 *
 * ⚠️ `null` signifie **aucune notification reçue**, et se distingue de `[]`
 * qui signifie **table vide**. Les deux sont des états légitimes et différents.
 *
 * Ce n'est PAS un store : c'est une variable de cache dans la seule couche qui
 * reçoit déjà les données. Aucun abonnement supplémentaire, aucun état React.
 */
let lastSnapshot: GristBlocksRow[] | null = null;

/**
 * Compteur MONOTONE de snapshots acceptés.
 *
 * ⚠️ Pourquoi un compteur, et non une comparaison de contenu :
 *   - il permet à un consommateur de savoir s'il a DÉJÀ traité ce snapshot,
 *     sans comparer des tableaux (coûteux et fragile sur des objets imbriqués) ;
 *   - c'est une simple variable, PAS un moteur de réactivité.
 *
 * Usage typique (P5.7.3.D2.B) : un abonné note la version courante à
 * l'abonnement, puis ignore toute notification dont la version n'a pas bougé.
 * Cela évite une réexécution là où les données n'ont pas changé.
 */
let snapshotVersion = 0;

/** Attentes en cours de première notification. */
const pendingWaiters = new Set<{
  resolve: (rows: GristBlocksRow[]) => void;
  reject: (reason: unknown) => void;
}>();

/**
 * Délai maximal d'attente d'une première notification.
 *
 * ⚠️ CHOIX DOCUMENTÉ.
 *
 * Pourquoi un délai, et pas seulement une annulation :
 *   - le widget peut être chargé alors que Grist n'a pas encore poussé — un
 *     `fetchRows()` qui attendrait indéfiniment bloquerait l'appelant ;
 *   - `onRecords` est un FLUX : il n'existe aucun moyen de « demander » les
 *     données, donc aucune attente active n'est possible.
 *
 * Pourquoi cette valeur : assez longue pour couvrir le démarrage du widget
 * (mesuré : notification reçue en moins d'une seconde), assez courte pour ne
 * pas figer une interface.
 *
 * Dépasser ce délai est une ERREUR EXPLICITE, jamais un `[]` silencieux.
 */
export const FIRST_NOTIFICATION_TIMEOUT_MS = 5000;

/**
 * Signale une notification inexploitable, sans jamais rejeter une promesse.
 *
 * Une notification invalide n'écrase PAS le dernier snapshot valide : on la
 * signale et on conserve l'état précédent.
 */
function reportInvalidNotification(reason: string, received: unknown): void {
  // eslint-disable-next-line no-console
  console.warn(
    `[GristBlocks] notification onRecords ignorée (${reason}) :`,
    received
  );
}

/**
 * Enregistre un snapshot, s'il est valide, puis diffuse.
 *
 * Rend `true` si le snapshot a été accepté.
 */
function acceptSnapshot(rows: unknown): boolean {
  if (!Array.isArray(rows)) {
    reportInvalidNotification(
      rows === undefined ? "undefined" : rows === null ? "null" : typeof rows,
      rows
    );
    return false;
  }

  /*
    ⚠️ P5.7.3.D2.C.1 — MÊME normalisation que le repli.

    Le flux et `fetchTable` alimentent désormais `query.data` par la MÊME
    fonction pure (`normalizeGristRow`) : `undefined` y devient `null`, et rien
    d'autre n'est touché.

    Ce qui reste délibérément NON normalisé, faute de métadonnées de colonne :
      - `["L", id…]` n'est pas déballé (Ce format sert plusieurs types) ;
      - `{id, …}` n'est pas converti en nombre (le libellé serait perdu) ;
      - une Référence n'est jamais résolue vers son libellé.
  */
  lastSnapshot = normalizeGristRows(rows) as GristBlocksRow[];
  snapshotVersion += 1;

  for (const consumer of Array.from(consumers)) {
    consumer(lastSnapshot);
  }

  // Résout les attentes de première notification.
  for (const waiter of Array.from(pendingWaiters)) {
    pendingWaiters.delete(waiter);
    waiter.resolve(lastSnapshot);
  }

  return true;
}

/**
 * Pose l'abonnement SDK UNE SEULE FOIS, puis alimente le snapshot.
 *
 * Rend `false` si le SDK est absent : aucun abonnement n'est posé et les
 * consommateurs ne recevront rien — comportement attendu hors widget Grist.
 */
/**
 * Abonne le flux `onRecords` — UNE SEULE FOIS pour tout le module.
 *
 * ## ⚠️ P5.8.D.2.C.2.A — pourquoi l'abonnement n'est PAS par table
 *
 * J'ai d'abord fait porter la table à `onRecords` (`options.table`), ce qui
 * semblait le plus direct. **Mesuré : c'était une régression.**
 *
 * `onRecords` ne rend AUCUN désabonnement (`gristTypes.ts:13`) : les
 * abonnements **s'empilent définitivement**. S'abonner par table créerait donc
 * un abonnement de plus à chaque table ouverte, sans jamais pouvoir les
 * retirer — une fuite, et un test existant l'a détecté
 * (`dataSource.test.ts: « deux INSTANCES de source partagent le même
 * abonnement SDK »`, qui exige `abonnements === 1`).
 *
 * On conserve donc **un seul** abonnement, et c'est la **lecture** qui porte la
 * table : `fetchTableRows(table)` cible la table voulue via `fetchTable`.
 *
 * ⚠️ Conséquence assumée : le flux temps réel reste celui de la **section**.
 * Une table explicite est lue par `fetchTable` (lecture ponctuelle, exacte et
 * ciblée). C'est un compromis explicite, pas un oubli — le SDK ne permet pas
 * de faire mieux sans fuiter.
 */
function ensureSdkSubscription(): boolean {
  if (sdkSubscribed) return true;

  const sdk = readGristSdk();
  if (!sdk) return false;

  /*
    ⚠️ Aucune option `format` n'est passée : le format par défaut de
    `onRecords` est DÉJÀ un tableau de lignes (mesuré P5.7.3.C).

    Les lignes sont transmises TELLES QUELLES : aucune transposition, aucun
    filtrage de colonne, aucune conversion de valeur.
  */
  sdk.onRecords((rows: GristRow[]) => {
    acceptSnapshot(rows);
  });

  sdkSubscribed = true;
  return true;
}

/**
 * Attend la première notification, avec délai explicite.
 *
 * Utilise un minuteur — pas de rejet non géré : toute attente est résolue ou
 * rejetée par un chemin maîtrisé.
 */
function waitForFirstSnapshot(): Promise<GristBlocksRow[]> {
  return new Promise((resolve, reject) => {
    let timer: ReturnType<typeof setTimeout>;

    // L'objet enregistré porte la résolution ANNULANTE : c'est lui qui est
    // appelé par `acceptSnapshot`, jamais le `resolve` brut.
    const waiter = {
      resolve: (rows: GristBlocksRow[]) => {
        clearTimeout(timer);
        resolve(rows);
      },
      reject: (reason: unknown) => {
        clearTimeout(timer);
        reject(reason);
      },
    };

    timer = setTimeout(() => {
      pendingWaiters.delete(waiter);
      reject(
        new Error(
          `Aucune notification onRecords reçue en ${FIRST_NOTIFICATION_TIMEOUT_MS} ms. ` +
            "Le widget est-il bien connecté à une table Grist ?"
        )
      );
    }, FIRST_NOTIFICATION_TIMEOUT_MS);

    pendingWaiters.add(waiter);
  });
}

// ---------------------------------------------------------------------------
// Abonnement à la SÉLECTION — flux `onRecord`, DISTINCT des données
// ---------------------------------------------------------------------------

/**
 * Consommateurs de la sélection courante.
 *
 * ⚠️ Registre SÉPARÉ de `consumers` : `onRecord` (sélection) et `onRecords`
 * (données) sont DEUX flux distincts (mesuré). Les confondre ferait réexécuter
 * les Queries à chaque changement de sélection — ce qui est explicitement
 * interdit.
 */
const selectionConsumers = new Set<(record: GristBlocksRow | null) => void>();

/** Dernier enregistrement sélectionné reçu. `null` tant que rien n'est arrivé. */
let lastSelected: GristBlocksRow | null = null;

/** Vrai dès que l'abonnement de sélection a été posé — non retirable. */
let selectionSubscribed = false;

/**
 * Pose l'abonnement `onRecord` UNE SEULE FOIS.
 *
 * Rend `false` si le SDK ou `onRecord` est absent — le Studio standalone n'a
 * pas de sélection, et ce n'est pas une erreur.
 */
function ensureSelectionSubscription(): boolean {
  if (selectionSubscribed) return true;

  const sdk = readGristSdk();
  if (!sdk || typeof sdk.onRecord !== "function") return false;

  /*
    ⚠️ Grist n'a pas d'`offRecord` et ne rejoue pas les messages : l'abonnement
    est posé ici, au premier besoin, et ne peut plus être retiré. C'est la même
    contrainte que pour `onRecords` (Publipostage-Plus, `grist-api.js:298-332`).

    ⚠️ Grist garantit TOUJOURS une ligne sélectionnée dans une section (vérifié)
    : `null` est donc un état transitoire (avant la première notification),
    jamais un état durable.
  */
  sdk.onRecord((record) => {
    lastSelected = record ? normalizeGristRow(record) : null;
    for (const consumer of Array.from(selectionConsumers)) {
      consumer(lastSelected);
    }
  });

  selectionSubscribed = true;
  return true;
}

/**
 * S'abonne à la SÉLECTION courante.
 *
 * Rend une fonction de retrait **logique** : l'abonnement SDK, lui, reste en
 * place (aucun désabonnement n'existe).
 *
 * ⚠️ Ne déclenche JAMAIS de réexécution de Query : c'est un flux de sélection.
 */
export function subscribeToSelection(
  callback: (record: GristBlocksRow | null) => void
): Unsubscribe {
  selectionConsumers.add(callback);
  ensureSelectionSubscription();
  return () => {
    selectionConsumers.delete(callback);
  };
}

/** Dernier enregistrement sélectionné, ou `null`. */
export function getSelectedRecord(): GristBlocksRow | null {
  return lastSelected;
}

/** Nombre de consommateurs de sélection — RÉSERVÉ AUX TESTS. */
export function __selectionConsumerCountForTests(): number {
  return selectionConsumers.size;
}

/** Réinitialise tout l'état de module — RÉSERVÉ AUX TESTS. */
export function __resetGristSubscriptionForTests(): void {
  consumers.clear();
  selectionConsumers.clear();
  pendingWaiters.clear();
  sdkSubscribed = false;
  selectionSubscribed = false;
  lastSnapshot = null;
  lastSelected = null;
  snapshotVersion = 0;
}

/**
 * Version courante du snapshot.
 *
 * Rend `0` tant qu'aucune notification n'a été acceptée. Un consommateur qui
 * note cette valeur à l'abonnement peut ignorer les notifications ultérieures
 * portant la MÊME version — c'est-à-dire sans nouvelle donnée.
 */
export function getSnapshotVersion(): number {
  return snapshotVersion;
}

/** Nombre de consommateurs enregistrés — RÉSERVÉ AUX TESTS. */
export function __consumerCountForTests(): number {
  return consumers.size;
}

/** Snapshot courant, sans attendre — RÉSERVÉ AUX TESTS. */
export function __snapshotForTests(): GristBlocksRow[] | null {
  return lastSnapshot;
}

/**
 * Lecture directe de la table de la section, par `docApi.fetchTable`.
 *
 * Rend `null` si l'API n'est pas disponible ou si la table est inconnue — dans
 * ce cas l'appelant retombe sur le flux.
 *
 * ⚠️ `getSelectedTableId()` fournit le nom de la table liée à la section. Sans
 * lui, on ne peut pas nommer la table : on rend `null` plutôt que de deviner.
 */
/**
 * Lecture directe d'une table par `fetchTable`.
 *
 * ## ⚠️ P5.8.D.2.C.2.A — la table est désormais un PARAMÈTRE
 *
 * La fonction n'en prenait aucun : elle résolvait systématiquement la table de
 * la SECTION via `getSelectedTableId()`. Le paramètre `table` de
 * `createGristDataSource` était **stocké mais jamais lu** — conséquence
 * mesurée : une Query configurée sur `Contacts` lisait la section courante.
 *
 * ## Résolution de la cible
 *
 *   - `table` **renseigné** et différent de `CURRENT_SECTION` → cette table ;
 *   - sinon → `getSelectedTableId()`, c'est-à-dire le comportement historique.
 *
 * Le repli n'est pas un détail : `CURRENT_SECTION` (`"@section"`) n'est **pas**
 * un identifiant de table Grist. Le passer tel quel à `fetchTable` échouerait.
 * On le traduit donc explicitement en table de section.
 *
 * @param requested table demandée par la Query (`CURRENT_SECTION` = défaut)
 */
function fetchTableRows(requested: string): Promise<GristBlocksRow[]> | null {
  /*
    ⚠️ Les vérifications sont SYNCHRONES, et la fonction rend `null` — et non
    une promesse résolue — quand le repli est impossible.

    Pourquoi : rendre une promesse créerait une microtâche inutile, repoussant
    d'autant le démarrage de l'attente de secours. En production c'est
    invisible ; mais cela rend aussi l'attente plus difficile à raisonner (et
    à tester). Ne rien payer quand il n'y a rien à faire est plus juste.
  */
  if (typeof window === "undefined") return null;
  const sdk = (window as unknown as {
    grist?: {
      docApi?: { fetchTable?: (t: string) => Promise<GristColumnData> };
      getSelectedTableId?: () => string;
    };
  }).grist;

  const fetchTable = sdk?.docApi?.fetchTable;
  const getTableId = sdk?.getSelectedTableId;
  if (typeof fetchTable !== "function" || typeof getTableId !== "function") return null;

  /*
    ⚠️ On ne résout `getSelectedTableId()` QUE si nécessaire.
    L'appeler inutilement pourrait lever dans un contexte où l'API est absente,
    alors que la table explicite suffit.
  */
  let table: string;
  if (requested && requested !== CURRENT_SECTION) {
    table = requested;
  } else {
    try {
      table = getTableId();
    } catch {
      return null;
    }
  }
  if (!table) return null;

  return fetchTable(table).then(
    (data) => gristColumnsToRows(data) as GristBlocksRow[]
  );
}

/**
 * Mode Grist : lecture de la table associée à la section du widget.
 *
 * `fetchRows()` reste ponctuelle. Les données temps réel passent par
 * `subscribe()`, adossé à l'abonnement SDK partagé.
 */
export function createGristDataSource(
  table: string,
  options?: { explicit?: boolean }
): GristBlocksDataSource {
  return {
    mode: "grist",
    table,
    tableIsExplicit: options?.explicit === true,

    /**
     * Lecture PONCTUELLE des lignes de la table liée.
     *
     * ## Contrat
     *
     *   - **snapshot disponible** → rendu IMMÉDIATEMENT (même `[]`) ;
     *   - **aucune notification encore reçue** → attend la première, avec un
     *     délai maximal (`FIRST_NOTIFICATION_TIMEOUT_MS`) ;
     *   - **délai dépassé** → REJET EXPLICITE.
     *
     * ⚠️ On ne rend JAMAIS `[]` « parce que les données ne sont pas encore
     * arrivées ». Une table vide et une absence de données sont deux états
     * distincts, et les confondre masquerait une panne de connexion.
     *
     * ⚠️ Aucune annulation externe n'est offerte : le SDK ne permet pas
     * d'interrompre une attente de flux, et l'appelant n'a pas de signal à
     * fournir ici. Le délai borné EST la sortie de secours.
     */
    async fetchRows(): Promise<GristBlocksRow[]> {
      /*
        ⚠️ ABONNEMENT D'ABORD — avant tout `await`.

        Mesuré, et corroboré par Publipostage-Plus (`grist-api.js:298-332`) :
        « Grist n'a pas d'offRecord et ne rejoue pas les messages ». Une
        souscription posée APRES un `await` PERD l'événement qui l'a précédée.

        Le repli `fetchTable` ci-dessous introduit précisément un `await` : si
        l'on s'abonnait après lui, le flux `onRecords` resterait SANS abonné
        dès que le repli réussit — c'est-à-dire dans le cas normal. Les
        notifications suivantes seraient alors perdues.
      */
      ensureSdkSubscription();

      /*
        ⚠️ P5.8.D.2.C.2.A.1 — `lastSnapshot` ne sert QUE la SECTION.

        ## Le défaut corrigé ici

        `lastSnapshot` est un cache de MODULE, alimenté par `onRecords`, dont le
        flux est celui de la **section courante**. Il était rendu sans condition.

        Depuis l'ajout de la sélection de table, cela produisait une
        **réutilisation involontaire de données anciennes**, MESURÉE :

            exec1 (Contacts) → ["Alice"]      puis lastSnapshot = ["Alice"]
            source modifiée → Bob
            exec2 (Contacts) → ["Alice"]      ← ANCIEN, `fetchTable` jamais rappelé
            autre source (Projets) → ["Alice"] ← reçoit le cache d'une AUTRE table

        ## La règle

        Le cache n'est rendu que si la source vise la SECTION — c'est-à-dire
        exactement le flux qu'il reflète. Une table explicite est TOUJOURS relue
        par `fetchTable(table)`.

        ⚠️ Cette condition est nécessaire et suffisante : pour la section, le
        cache reste le bon comportement (éviter une lecture quand le flux a déjà
        poussé la donnée) ; pour une table nommée, il n'a jamais été valide.
      */
      /*
        ⚠️ P5.8.D.2.C.2.A.1 — le cache de section ne sert QUE les sources qui
        visent la section. Un choix explicite de l'auteur est TOUJOURS relu.
      */
      const viseSection = options?.explicit !== true;
      if (viseSection && lastSnapshot !== null) return lastSnapshot;

      /*
        2. REPLI par lecture directe — P5.7.3.D2.B.

        ⚠️ Sur le modèle du Runtime (`gristblocks-test.tsx:133-146`) : quand le
        flux `onRecords` n'a encore rien poussé, on lit la table directement
        plutôt que d'attendre.

        `fetchTable` rend des COLONNES ; on transpose comme le Runtime
        (`gristToRows`). La table visée est celle de la SECTION, que Grist
        connaît — d'où `getSelectedTableId()` quand il est disponible.

        Si le repli échoue (API absente, table inconnue), on retombe sur
        l'attente bornée du flux : jamais de `[]` silencieux.
      */
      const repli = fetchTableRows(table);
      if (repli) {
        try {
          const rows = await repli;
          /*
            ⚠️ P5.8.D.2.C.2.A.1 — on n'écrit le cache QUE pour la section.

            Sinon, lire `Contacts` empoisonnerait le cache de la section : la
            prochaine source visant la section recevrait les lignes d'une AUTRE
            table (défaut mesuré : `Projets` recevait les données de `Contacts`).
          */
          if (viseSection) {
            lastSnapshot = rows;
            snapshotVersion += 1;
          }
          return rows;
        } catch {
          // On passe à l'attente : le repli est un CONFORT, pas une exigence.
        }
      }

      // 3. Dernier recours : attendre une notification, avec délai borné.
      // (L'abonnement a déjà été posé en tête, avant tout `await`.)
      return waitForFirstSnapshot();
    },

    /**
     * S'abonne aux changements de données de la table liée.
     *
     * Rend une fonction de retrait **logique** : l'abonnement SDK, lui, reste
     * en place jusqu'au rechargement de la page (le SDK ne permet pas de le
     * retirer).
     */
    subscribe(callback: (rows: GristBlocksRow[]) => void): Unsubscribe {
      consumers.add(callback);
      ensureSdkSubscription();
      return () => {
        consumers.delete(callback);
      };
    },
  };
}

/** Sélectionne la source selon la présence du SDK Grist dans la page hôte. */
export function resolveDataSource(table: string): GristBlocksDataSource {
  const hasGristSdk =
    typeof window !== "undefined" && Boolean((window as any).grist);
  return hasGristSdk ? createGristDataSource(table) : standaloneSource;
}
