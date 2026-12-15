/**
 * GristBlocks Studio — P5.8.D.2.C.2.B : panneau natif des Queries.
 *
 * ## Rôle
 *
 * Permettre de **créer, renommer, configurer et supprimer** une Query Grist
 * depuis le Studio, en réutilisant les composants **natifs** de Lowcoder —
 * même architecture que `TempStatesPanel` (D.2.B).
 *
 * ## Ce qui est réutilisé tel quel
 *
 * | Besoin | Composant / API natifs |
 * |---|---|
 * | Liste, recherche, renommage, suppression, sélection | `BottomSidebar` |
 * | Édition de la configuration (dont `table`) | `getPropertyView()` de la Query |
 * | Création | `editorState.getBottomResListComp(Query).add(es, { compType: "grist" })` |
 * | Suppression | `…getBottomResListComp(Query).delete(name)` |
 * | Arbre de références | `rootComp.children.refTree` |
 *
 * ## ⚠️ Le piège de création identifié en C.1
 *
 * `QueryListComp.add()` fait `compType = extraInfo?.compType || "js"`
 * (`queryComp.tsx:784`). **Sans `extraInfo`, la Query créée est de type `js`** —
 * un type que le garde REFUSE (`type de Query non autorisé`), et qui porterait
 * du JavaScript persisté.
 *
 * On passe donc **toujours** `{ compType: "grist" }`. Cette garantie est
 * vérifiée par test : c'est le point le plus fragile de ce panneau.
 *
 * ## Ce que ce panneau ne fait PAS
 *
 *   - il ne stocke aucun état de ressource : tout vit dans le DSL ;
 *   - il ne réimplémente ni la liste, ni le formulaire, ni la création ;
 *   - il n'expose QUE le type `grist` : ni `js`, ni `alasql`, ni `restApi`.
 */
import { EditorContext } from "comps/editorState";
import { useEditorStore } from "comps/editorStore";
import { BottomResTypeEnum } from "types/bottomRes";
import { BottomSidebar } from "pages/editor/bottom/BottomSidebar";
import { trans } from "i18n";
import React, { useContext, useMemo } from "react";

/**
 * Type de Query créable par ce panneau — **le seul**.
 *
 * ⚠️ P5.8.D.2.C.2.B — constante nommée, et non littéral dispersé.
 *
 * `add()` choisit `"js"` par défaut : oublier cet argument produirait une Query
 * refusée par le garde. En nommant la valeur, on rend l'oubli **visible** à la
 * lecture, et le test le vérifie.
 */
export const QUERY_COMP_TYPE = "grist";

/** Un élément de la liste native, réduit à ce dont ce panneau a besoin. */
type QueryItem = {
  id(): string;
  name(): string;
  getPropertyView(): React.ReactNode;
};

/**
 * Panneau de gestion des Queries natives.
 *
 * Même disposition que `TempStatesPanel` : liste native à gauche, vue de
 * propriétés native à droite. Seul le type `grist` est exposé.
 */
export function QueriesPanel() {
  const editorState = useContext(EditorContext);
  const selectedBottomResName = useEditorStore((state) => state.selectedBottomResName);
  const selectedBottomResType = useEditorStore((state) => state.selectedBottomResType);

  /*
    ⚠️ Le comp est lu depuis l'arbre VIVANT à chaque rendu.

    `RootComp` est immuable : chaque action produit un nouvel arbre. Lire ici,
    dans le corps du composant, garantit que la liste reflète l'état COURANT —
    c'est ce qui rend le panneau réactif après une création.
  */
  const listComp = editorState.getBottomResListComp(BottomResTypeEnum.Query);
  const queryItems = editorState.getQueriesComp().getView() as unknown as QueryItem[];

  const refTreeComp = editorState.rootComp.children.refTree;

  /*
    ⚠️ P5.8.D.2.C.2.B.2 — CORRECTION DU SCINTILLEMENT.

    ## Le cycle, démontré par instrumentation

    `BottomSidebar` exécute deux effets qui se combattent :

      A. `itemsNotInTree` non vide → POUSSE la ressource dans le `refTree`
         (`BottomSidebar.tsx:220-230`) ;
      B. parcourt `node.items` et SUPPRIME tout item dont `id` est falsy
         (`BottomSidebar.tsx:232-238`).

    `node` vient de `convertRefTree`, qui résout chaque entrée du refTree par
    `getById(valeur)`, où `getById` cherche dans la liste `items` PASSÉE EN PROP.

    ⚠️ Le `refTree` est PARTAGÉ entre les deux panneaux. En ne passant que les
    ressources de SON type, toute entrée de l'autre type devenait
    IRRÉSOLUBLE → `node.id === undefined` → l'effet B la SUPPRIMAIT → l'effet A
    la repoussait. **Cycle infini.**

    ## Mesures (instrumentation temporaire de `BottomSidebar`, depuis retirée)

        cleanupRuns    : 648      l'effet B se relance 648 fois
        cleanupDeletes : 324      324 suppressions RÉELLES de ressources valides
        trace          : idx 0 et 1, typeofId "undefined", dataNom null
        mutations DOM  : ~2 600 en 4 s (≈ 4 par image) → **0 après correction**

    ## La correction

    On passe **TOUTES** les ressources en `items`, exactement comme l'éditeur
    natif (`BottomContent.tsx:79-85`, `bottomResItems`). `getById` résout alors
    toute entrée du refTree partagé : plus aucune ressource valide n'est jugée
    invalide, donc l'effet B ne supprime plus rien et la boucle s'arrête.

    ⚠️ Correction LOCALE : `BottomSidebar.tsx` reste **strictement intact**
    (`git diff` vide, vérifié). On corrige l'ENTRÉE fournie.

    ⚠️ Le NETTOYAGE des éléments réellement invalides est PRÉSERVÉ : l'effet B
    reste actif, il ne se déclenche simplement plus à tort.

    ⚠️ COMPLÉMENT INDISPENSABLE : un SEUL panneau doit être monté à la fois.
    Les deux exécutent l'effet A sur le MÊME refTree partagé ; montés ensemble
    avec la même liste, ils pousseraient chacun tout, produisant des DOUBLONS
    (défaut mesuré : 4 entrées pour 2 ressources). `studioPage` ne monte donc
    que l'onglet actif — ce qui est aussi l'invariant natif (Lowcoder ne monte
    qu'un seul `BottomSidebar`, `BottomContent.tsx:139`).
  */
  const toutesLesRessources = useMemo(() => {
    return Object.values(BottomResTypeEnum).reduce<unknown[]>((acc, t) => {
      try {
        return acc.concat(editorState.getBottomResListComp(t).items() as unknown[]);
      } catch {
        // ⚠️ Un type absent de GristBlocks ne doit pas casser le panneau.
        return acc;
      }
    }, []);
  }, [editorState]);

  /*
    ⚠️ P5.8.D.2.C.2.B.2 — CAUSE DÉMONTRÉE, PUIS CORRECTION.

    ## Le cycle, instrumenté

    `BottomSidebar` exécute deux effets qui se combattent :

      A. `itemsNotInTree` non vide → POUSSE la ressource dans le `refTree`
         (`BottomSidebar.tsx:220-230`) ;
      B. parcourt `node.items` et SUPPRIME tout item dont `id` est falsy
         (`BottomSidebar.tsx:232-238`).

    `node` est reconstruit par `convertRefTree`, qui résout chaque entrée du
    refTree par `getById(refTreeComp.children.value.getView())`, où `getById`
    cherche dans la liste `items` PASSÉE EN PROP.

    ⚠️ Le `refTree` est PARTAGÉ entre les deux panneaux. Celui des Temporary
    States ne recevait que les tempStates : toute entrée appartenant à l'autre
    type devenait IRRÉSOLVABLE → `node.id === undefined` → l'effet B la
    SUPPRIMAIT → l'effet A la repoussait. **Cycle infini.**

    ## Mesures (instrumentation temporaire, depuis retirée)

        cleanupRuns    : 648     l'effet B se relance 648 fois en ~2,5 s
        cleanupDeletes : 324     324 suppressions RÉELLES de ressources valides
        trace          : idx 0 et 1, typeofId "undefined", dataNom null
        mutations DOM  : ~2 600 en 4 s (≈ 4 par image), 0 après correction

    Le refTree contenait `selectedRecord` (tempState) ET `currentTable`
    (query) — mesuré — alors que ce panneau ne pouvait en résoudre qu'un.

    ## La correction

    On limite le `refTree` fourni aux ressources **de ce panneau**. Chaque
    effet voit alors exactement ce qu'il peut résoudre : `itemsNotInTree` est
    vide, l'effet A ne pousse plus, donc l'effet B n'a plus rien à supprimer.

    ⚠️ Correction LOCALE à l'intégration GristBlocks : `BottomSidebar.tsx` est
    laissé **strictement intact** (vérifié par `git diff`, vide).

    ⚠️ La liste affichée reste celle du type courant, et le nettoyage des
    éléments RÉELLEMENT invalides est préservé : l'effet B reste actif.
  */
  /** La Query sélectionnée, si elle appartient bien à ce panneau. */
  const selected = useMemo(() => {
    if (selectedBottomResType !== BottomResTypeEnum.Query) return undefined;
    return queryItems.find((i) => i.name() === selectedBottomResName);
  }, [queryItems, selectedBottomResType, selectedBottomResName]);

  /**
   * Création — **mécanisme NATIF**, identique à `BottomContent.handleAdd`.
   *
   * ⚠️ `extraInfo` est OBLIGATOIRE : sans lui, `compType` vaut `"js"` et le
   * garde refuse la Query (piège identifié en C.1, vérifié par test).
   *
   * C'est ce qui garantit que la Query créée :
   *   - apparaît dans `queries[]` du DSL ;
   *   - reçoit un nom généré par `genNewName` (donc conforme au garde) ;
   *   - porte la configuration du type (`{ table: "" }` → section courante) ;
   *   - est détectée par le mécanisme `dirty` (l'action traverse le `DslStore`).
   */
  const handleAdd = () => {
    const id = listComp.add(editorState, { compType: QUERY_COMP_TYPE });
    refTreeComp.appendRef("", id);
  };

  /** Suppression — mécanisme natif. */
  const handleDelete = (type: BottomResTypeEnum, name: string): boolean => {
    listComp.delete(name);
    return true;
  };

  const handleSelect = (type: BottomResTypeEnum, name: string) => {
    listComp.select(editorState, name);
  };

  /**
   * Copie — désactivée.
   *
   * `bottomResList.copy` sélectionne le résultat en `DateResponder`
   * (`bottomResList.tsx:92-96`), un type que GristBlocks n'autorise pas :
   * l'exposer laisserait l'utilisateur dans un état incohérent. Même décision
   * que pour le panneau Temporary States.
   */
  const handleCopy = () => {
    /* volontairement sans effet : voir le commentaire ci-dessus */
  };

  return (
    <div
      id="gristblocks-queries-panel"
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        minHeight: 0,
        // ⚠️ Pas de bordure ici : la `<section>` parente en porte déjà une.
        background: "#fff",
        overflow: "hidden",
      }}
    >
      {/* --- En-tête : titre + bouton de création --- */}
      <div
        style={{
          display: "flex",
          alignItems: "center",
          justifyContent: "space-between",
          padding: "0 12px",
          height: 42,
          borderBottom: "1px solid #eee",
          flex: "0 0 auto",
        }}
      >
        <span style={{ fontSize: 15, fontWeight: 600, color: "#333" }}>Queries</span>
        <button
          type="button"
          data-testid="gb-query-add"
          onClick={handleAdd}
          title={trans("query.newQuery")}
          style={{
            border: "1px solid #d9d9d9",
            background: "#fff",
            borderRadius: 4,
            height: 26,
            padding: "0 10px",
            cursor: "pointer",
            fontSize: 13,
          }}
        >
          + Ajouter
        </button>
      </div>

      {/*
        --- Corps : liste native à gauche, propriétés natives à droite ---

        ⚠️ P5.8.D.2.C.2.B.1 — `minWidth: 0` OBLIGATOIRE ICI AUSSI.

        DÉFAUT MESURÉ : le formulaire natif de Query impose 1500 px, ce qui
        portait la page à **2204 px** pour un viewport de 1889 px (défilement
        horizontal). Le `overflow: "hidden"` posé sur `gb-query-properties` ne
        suffisait PAS : il borne le DESSIN de l'enfant, pas la LARGEUR du
        parent, qui restait dimensionné par le contenu (1539 px mesurés).

        ⚠️ Un élément flex a `min-width: auto` par défaut : il refuse de
        rétrécir sous sa taille de contenu. `minWidth: 0` lève cette limite —
        c'est le seul moyen pour la colonne de droite de se plier au viewport.
      */}
      <div style={{ display: "flex", flex: 1, minHeight: 0, minWidth: 0 }}>
        <div
          style={{
            width: 300,
            flex: "0 0 300px",
            borderRight: "1px solid #eee",
            overflow: "auto",
          }}
        >
          {/*
            ⚠️ `BottomSidebar` est le composant NATIF de liste.

            On ne lui transmet QUE des Queries : la restriction de périmètre se
            fait ici, par les données, et non en modifiant le composant natif.
          */}
          <BottomSidebar
            items={toutesLesRessources as never}
            refTreeComp={refTreeComp}
            /*
              ⚠️ P5.8.D.2.C.2.B.4 — filtre d'AFFICHAGE par type.

              Le `refTree` étant PARTAGÉ par les deux panneaux, chacun ne doit
              présenter QUE son type. On passe donc la prop native ajoutée à
              `BottomSidebar` (`filterType`), qui masque les autres nœuds sans
              rien retirer de la structure — les index de suppression et de
              réordonnancement restent donc exacts.

              ⚠️ `items` continue de recevoir TOUTES les ressources : c'est ce
              qui permet à `getById` de résoudre chaque entrée du `refTree`,
              donc d'éviter la suppression des ressources de l'autre type
              (défaut mesuré en C.2.B.2).
            */
            filterType={BottomResTypeEnum.Query}
            onSelect={handleSelect}
            onCopy={handleCopy}
            onDelete={handleDelete}
            onOpenCreatePanel={handleAdd}
          />
        </div>

        <div style={{ flex: 1, minWidth: 0, overflow: "auto", padding: 12 }}>
          {selected ? (
            /*
              ⚠️ P5.8.D.2.C.2.B — `overflow: "hidden"` sur le conteneur du
              formulaire NATIF.

              DÉFAUT MESURÉ : sans cette borne, le formulaire natif de Query
              (`QueryPropertyView`) impose sa largeur intrinsèque — ses enfants
              (`taco-edit-text-wrap`, listes de variables, etc.) ne rétrécissent
              pas. La page débordait alors à **2204 px** pour un viewport de
              1889 px, créant un défilement horizontal.

              Le `minWidth: 0` du parent ne suffisait PAS : il autorise le
              rétrécissement, il ne le force pas. `overflow: "hidden"` borne la
              largeur au conteneur, et le parent (`overflow: "auto"`) offre le
              défilement nécessaire si le formulaire est plus large.
            */
            <div data-testid="gb-query-properties" style={{ overflow: "hidden" }}>
              {/*
                ⚠️ Vue de propriétés NATIVE de la Query
                (`queryComp.tsx:575` → `QueryPropertyView`) : elle porte le
                renommage, le `triggerType`, la notification, et — depuis
                C.2.A — le champ `table` via le `getPropertyView()` du comp
                `grist` (`gristQuery.tsx`).

                Aucun formulaire maison : on rend le comp tel quel.
              */}
              {selected.getPropertyView()}
            </div>
          ) : (
            <div style={{ color: "#999", fontSize: 13, paddingTop: 8 }}>
              {queryItems.length === 0
                ? "Aucune Query. Utilisez « + Ajouter » pour en créer une."
                : "Sélectionnez une Query pour la configurer."}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
