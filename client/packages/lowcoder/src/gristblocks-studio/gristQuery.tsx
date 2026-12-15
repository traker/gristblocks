/**
 * GristBlocks — type de Query `grist` : Query frontend NATIVE, sans backend.
 *
 * ## Rôle réel (P5.8.D.2.C.2.B.3 — en-tête corrigé)
 *
 * Ce module est le **connecteur Grist** des Queries natives Lowcoder. Il porte
 * **deux responsabilités** :
 *
 *   1. **Configuration native** — déclare le type `grist` dans `QueryMap`
 *      (`constants/queryConstants.ts:43-56`) et son unique champ DSL, `table`.
 *   2. **Exécution** — `getView()` LIT les données via le SDK Grist et rend un
 *      `QueryResult` conforme au contrat natif.
 *
 * Chaîne complète, entièrement frontend :
 *
 *     QueryView → EXECUTE_QUERY → getTypeSafeView() → GristQuery
 *               → dataSource.fetchRows() → docApi Grist (SDK)
 *               → processResult → query.data → {{…}} → composant
 *
 * ⚠️ **Aucun backend Lowcoder n'est requis.** Le SDK Grist est chargé par la
 * page (`gristblocks-studio.html`), et la lecture passe par `docApi`.
 *
 * ## ⚠️ Historique — l'en-tête précédent était FAUX
 *
 * Il déclarait : « Ce n'est **pas** un connecteur Grist. Il retourne une donnée
 * **fictive** (…) sans aucun accès à Grist (`window.grist`, `docApi`) ».
 *
 * Ce texte datait de P5.7.2 C2, où le type n'était qu'un pilote de démonstration.
 * Il était **contredit par le code** depuis P5.7.3 : `readGristSdk()`,
 * `createGristDataSource()`, `primeColumnTypes(docApi)` sont bien appelés.
 * Un lecteur s'y fiait et concluait à tort qu'aucune lecture Grist n'existait.
 *
 * ## Deux régimes d'exécution
 *
 *   - **widget Grist** (`window.grist` présent) → **lecture RÉELLE** de la table
 *     configurée (`table`), ou de la section courante si `table` est vide ;
 *   - **standalone** (hors Grist) → pilote de démonstration (`Alice`, ou `Bob`
 *     via `run({ name })`). Ce régime n'existe que pour la démo et les tests.
 *
 * ## Configuration : un seul champ, et pourquoi
 *
 * Le `childrenMap` se limite à `table`. Les types `js` et `alasql` portent
 * respectivement un `FunctionControl` et un `ParamsStringControl` — donc du
 * JavaScript et du SQL **persistés dans le DSL**, puis exécutés. Ici, aucun
 * champ exécutable : c'est ce qui rend le type bornable par le garde DSL.
 *
 * ## `@section` vs table ciblée — distinction essentielle
 *
 * | Cas | Lecture | Réactivité (`onRecords`) |
 * |---|---|---|
 * | `table` **vide** → `@section` | table de la **section** hôte | ✅ le flux alimente ET réexécute |
 * | `table` **renseignée** | cette table précise | ⚠️ **le flux reste celui de la section** |
 *
 * ⚠️ Conséquence **mesurée** (P5.8.D.2.C.2.A.1) : une Query visant une table
 * explicite **ne s'actualise pas spontanément** quand les données changent —
 * elle est à jour **à la réexécution**. Le SDK Grist ne permet pas de
 * s'abonner par table sans fuiter (`onRecords` ne rend aucun désabonnement).
 * C'est un **compromis assumé**, pas un oubli.
 *
 * ## Contrat, vérifié dans le code
 *
 *   - sélection : `QueryMap[resourceType]`            (`queryComp.tsx:186`)
 *   - `getView()` rend une fonction async             (`queryComp.tsx:509`)
 *   - appelée avec `{ queryId, args, … }`             (`queryComp.tsx:523`)
 *   - doit rendre un `QueryResult`                    (`queryComp.tsx:89-96`)
 */
import { MultiCompBuilder } from "comps/generators/multi";
// ⚠️ P5.8.D.2.C.2.A — `valueComp` (et NON `StringControl`) : une chaîne stockée
// telle quelle, jamais évaluée. Voir la justification du `childrenMap`.
import { valueComp } from "comps/generators";
// ⚠️ P5.8.D.2.C.2.B — contrôles NATIFS pour éditer le nom de table.
// `valueComp` seul ne rend RIEN (voir `GristTableControl`).
import { ControlPropertyViewWrapper, Input } from "lowcoder-design";
// ⚠️ `changeValueAction` du CŒUR : `valueComp` fige `editDSL: false`
// (`simpleGenerators.tsx:68`), or une saisie utilisateur doit être marquée
// comme telle (`editDSL: true`) — c'est ce que fait `TableNameComp`
// (`sqlQuery/tableNameComp.tsx:28`).
import { changeValueAction } from "lowcoder-core";
import type { QueryResult } from "comps/queries/queryComp";
import { readGristSdk, createGristDataSource, CURRENT_SECTION, primeColumnTypes } from "@gristblocks/grist-bridge";

/** Nom par défaut, quand l'exécution ne fournit aucun argument. */
const DEFAULT_NAME = "Alice";

/**
 * Construit le jeu de données fictif du pilote.
 *
 * ## ⚠️ Pourquoi ce n'est PAS un état mutable
 *
 * Le nom vient de `params.args`, c'est-à-dire de l'**action** d'exécution
 * (`executeQueryAction({ args })`, `actions.tsx:66-75`). Or cette action est
 * créée avec `editDSL: false` : **elle n'entre jamais dans le DSL**.
 *
 * Il n'y a donc ni compteur caché, ni état global, ni configuration
 * persistée — seulement un paramètre d'appel, choisi par l'hôte.
 */
function pilotRows(name: string): readonly Record<string, unknown>[] {
  return Object.freeze([Object.freeze({ name })]);
}

/**
 * Valide `args.name` avant usage.
 *
 * Retourne `undefined` si la valeur est absente ou n'est pas une chaîne, ce
 * qui laisse l'exécuteur retomber sur le nom par défaut. Aucune donnée
 * arbitraire n'est injectée dans le résultat.
 */
function readNameArg(args: unknown): string | undefined {
  if (args === null || typeof args !== "object") return undefined;
  const name = (args as Record<string, unknown>).name;
  return typeof name === "string" && name.length > 0 ? name : undefined;
}

/**
 * Configuration du type `grist`.
 *
 * ## ⚠️ P5.8.D.2.C.2.A — pourquoi ce `childrenMap` n'est plus vide
 *
 * Il était vide, ce qui garantissait qu'aucun champ **exécutable** ne pouvait
 * être persisté. On y ajoute **un seul** champ, `table`, et la garantie est
 * préservée — voici pourquoi.
 *
 * ### Ce que `table` est
 *
 * Un **nom de table Grist**, destiné à `createGristDataSource(table)`
 * (`dataSource.ts:443`), qui l'utilise comme sélecteur de lecture :
 *
 *     sdk.fetchTable(table, …) / abonnement sur cette table
 *
 * ### Ce que `table` n'est PAS
 *
 *   - **pas du code** : `valueComp<string>("")` est une valeur simple, pas un
 *     `codeControl`. Elle n'est **jamais évaluée** : `{{…}}` y reste une chaîne
 *     littérale, sans effet ;
 *   - **pas un accès** : le nom est une **chaîne**, pas un objet SDK. Il ne peut
 *     désigner qu'une table **du document courant**, jamais un autre document,
 *     une URL ou un fichier ;
 *   - **pas une écriture** : il n'alimente que `fetchRows()`, en lecture seule.
 *
 * ### ⚠️ Pourquoi `valueComp` et non `StringControl`
 *
 * `StringControl` (`codeControl<string>`) **évalue** son contenu : c'est
 * précisément ce qui rend `JSONValue` dangereux (mesuré en B.3). Un nom de
 * table ne doit **pas** pouvoir exécuter quoi que ce soit, fût-ce sous
 * `?gbExperimentalExpressions=1`. `valueComp` stocke la chaîne **telle quelle**.
 *
 * Cette distinction est vérifiée par test : une expression `{{…}}` dans `table`
 * est refusée par le garde **et** resterait inerte si elle y parvenait.
 */
/**
 * Contrôle NATIF de nom de table.
 *
 * ## ⚠️ P5.8.D.2.C.2.B — pourquoi une SOUS-CLASSE et non `children.table.propertyView()`
 *
 * Le correctif C.2.A affichait `children.table.propertyView({...})` en supposant
 * qu'un `valueComp` rendrait un champ. **C'est faux, et mesuré** :
 *
 *     valueComp = propertyOnlyComp(() => <></>, defaultValue)   (simpleGenerators.tsx:43)
 *
 * Son `getPropertyView()` rend donc un **fragment vide** : le libellé
 * s'affichait, mais **aucun champ de saisie n'était rendu** (mesuré : 0 input,
 * `propertyView` valant `undefined` sur le comp parent). La table était
 * persistée mais **inéditable**.
 *
 * ## Le patron suivi — `TableNameComp` (SQL natif)
 *
 * `sqlQuery/tableNameComp.tsx` résout exactement ce cas : une sous-classe de
 * `valueComp<string>` qui **surcharge `getPropertyView()`** pour rendre un
 * contrôle réel et dispatcher `changeValueAction(value, true)`.
 *
 * On suit ce patron, avec le champ texte NATIF de `lowcoder-design`.
 *
 * ## ⚠️ Pourquoi PAS `StringControl`
 *
 * `StringControl` est un `codeControl` : il **évalue** son contenu — c'est ce
 * qui rend `JSONValue` dangereux (mesuré en B.3 : `"{{ 6 * 7 }}"` → `42`).
 * Un nom de table ne doit jamais exécuter quoi que ce soit, y compris sous
 * `?gbExperimentalExpressions=1`. On reste donc sur `valueComp` (chaîne
 * stockée telle quelle) et on n'ajoute QUE l'affichage.
 */
const GristTableControl = class extends valueComp<string>("") {
  override getPropertyView() {
    return (
      <Input
        value={this.value}
        placeholder="@section"
        onChange={(e) => this.dispatch(changeValueAction(e.target.value, true))}
      />
    );
  }
};

const childrenMap = {
  table: GristTableControl,
};

/**
 * ⚠️ Le `propertyView` passe par le CONTRÔLE, pas par `children.table`.
 *
 * `children.table` est une instance de `GristTableControl` : c'est SON
 * `getPropertyView()` qui rend le champ (voir ci-dessus).
 */
const GristTmpQuery = new MultiCompBuilder(childrenMap, () => null as any)
  .setPropertyViewFn((children) => (
    <ControlPropertyViewWrapper
      label="Table Grist (vide = section courante)"
      tooltip="Nom de la table à lire. Laisser vide pour lire la table de la section Grist courante (@section)."
    >
      {children.table.getPropertyView()}
    </ControlPropertyViewWrapper>
  ))
  .build();

export class GristQuery extends GristTmpQuery {
  /**
   * Rend l'exécuteur attendu par `QueryComp.executeQuery` (`queryComp.tsx:523`).
   *
   * ## Deux régimes, choisis par la présence du SDK
   *
   *   - **widget Grist** (`window.grist` présent) → lecture de la table de la
   *     section courante via `fetchRows()`. Les lignes reçues sont transmises
   *     TELLES QUELLES : aucune transposition, aucun filtrage.
   *
   *   - **standalone** → pilote de démonstration INCHANGÉ : `Alice` par défaut,
   *     `Bob` via `params.args.name`. On ne remplace PAS le pilote par la source
   *     simulée, pour que les tests et la démo existants restent valables.
   *
   * ⚠️ La Query ne transporte JAMAIS de données par `params.args` : ce
   * paramètre reste réservé au pilote standalone.
   *
   * ⚠️ **Correction d'un commentaire périmé** : il affirmait « aucun champ
   * `table` n'est lu depuis le DSL — la Query n'a pas de configuration ».
   * C'est FAUX depuis P5.8.D.2.C.2.A : `this.children.table.getView()` est lu
   * juste en dessous, et c'est la configuration de lecture. Le champ reste
   * bornable par le garde parce qu'il est un `valueComp` (chaîne jamais
   * évaluée), et non parce qu'il serait absent.
   */
  override getView() {
    return async (params: {
      queryId: string;
      args?: Record<string, unknown>;
    }): Promise<QueryResult> => {
      const start = Date.now();

      // --- Régime Grist : lecture réelle ---------------------------------
      if (readGristSdk()) {
        /*
          ⚠️ P5.7.3.D2.C.2 — préchauffage du TYPAGE des colonnes.

          `primeColumnTypes` lit `_grist_Tables` + `_grist_Tables_column` UNE
          fois (lecture partagée) et alimente le cache consulté par les couches
          suivantes. Aucune donnée n'est convertie, aucun `query.data` n'est
          modifié : le type devient simplement DISPONIBLE.

          On ne l'attend PAS : un typage indisponible ne doit pas retarder ni
          faire échouer la lecture des données.
        */
        const docApi = (window as unknown as { grist?: { docApi?: unknown } }).grist
          ?.docApi;
        if (docApi) {
          void primeColumnTypes(docApi as never).catch(() => false);
        }

        try {
          /*
            ⚠️ P5.8.D.2.C.2.A — table CONFIGURÉE, avec repli sur la section.

            `this.children.table.getView()` rend la chaîne stockée dans le DSL
            (`valueComp`, jamais évaluée). Le repli sur `CURRENT_SECTION` couvre
            les trois cas équivalents — champ absent (interface antérieure),
            chaîne vide, chaîne blanche — et préserve donc **exactement** le
            comportement historique.

            ⚠️ Aucune validation d'existence ici : un nom inconnu est transmis
            tel quel à `createGristDataSource`, qui produira une erreur Gérée
            par le chemin d'erreur natif (`success: false`). On ne masque pas
            l'erreur, et on ne fait pas planter le Studio.
          */
          const configured = this.children.table.getView();
          /*
            ⚠️ P5.8.D.2.C.2.A.1 — `explicit` distingue les DEUX intentions.

            Le cache de section de `dataSource.ts` reflète le flux `onRecords`,
            donc la table de la SECTION. Il ne doit jamais servir une table
            choisie par l'auteur — sinon une Query relirait des données
            anciennes (défaut MESURÉ : `Alice` rendu après passage à `Bob`).

            On ne peut pas le déduire de la chaîne (`"Projects"` et
            `"Contacts"` sont également opaques, et `studioPage` utilise
            `"Projects"` pour désigner la SECTION). L'intention est donc passée
            EXPLICITEMENT : elle est vraie dès que l'auteur a saisi un nom.
          */
          const aUneTableChoisie =
            typeof configured === "string" && configured.trim() !== "";
          const target = aUneTableChoisie ? configured : CURRENT_SECTION;
          const source = createGristDataSource(target, { explicit: aUneTableChoisie });
          const rows = await source.fetchRows();
          return {
            success: true,
            data: rows as unknown as QueryResult["data"],
            code: "SUCCESS",
            message: "",
            runTime: Date.now() - start,
          };
        } catch (error) {
          /*
            ⚠️ Une lecture impossible n'est PAS un succès avec des données
            vides. On rend un échec EXPLICITE, que `processResult` traduira en
            `success: false` et `message` — visible dans l'inspecteur.

            Cas couverts : délai d'attente dépassé, SDK retiré entre-temps.
          */
          return {
            success: false,
            data: [] as unknown as QueryResult["data"],
            code: "GRIST_READ_FAILED",
            message:
              error instanceof Error ? error.message : "Lecture Grist impossible.",
            runTime: Date.now() - start,
          };
        }
      }

      // --- Régime standalone : pilote de démonstration INCHANGÉ ----------
      const name = readNameArg(params?.args) ?? DEFAULT_NAME;
      return {
        success: true,
        data: pilotRows(name) as unknown as QueryResult["data"],
        code: "SUCCESS",
        message: "",
        runTime: Date.now() - start,
      };
    };
  }
}