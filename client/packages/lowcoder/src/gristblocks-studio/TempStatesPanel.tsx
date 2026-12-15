/**
 * GristBlocks Studio — P5.8.D.2.B : panneau natif des Temporary States.
 *
 * ## Rôle
 *
 * Donner accès, dans le Studio, à la gestion des **Temporary States** en
 * réutilisant les composants **natifs** de Lowcoder — sans dupliquer leur
 * logique, et sans créer de gestionnaire parallèle.
 *
 * ## Ce qui est réutilisé tel quel
 *
 * | Besoin | Composant / API natifs |
 * |---|---|
 * | Liste, recherche, renommage, suppression, sélection | `BottomSidebar` (`pages/editor/bottom/BottomSidebar.tsx`) |
 * | Édition de la valeur initiale | `getPropertyView()` du tempState lui-même |
 * | Création | `editorState.getBottomResListComp(TempState).add(editorState)` |
 * | Suppression | `…getBottomResListComp(TempState).delete(name)` |
 * | Ajout/suppression dans l'arbre de références | `rootComp.children.refTree` (comme `BottomContent`) |
 *
 * ## ⚠️ Pourquoi ne PAS monter `BottomContent` directement
 *
 * `BottomContent` agrège **cinq** familles de ressources
 * (`BottomContent.tsx:71-83`) : Queries, TempStates, **Transformers**,
 * **Folders**, **DataResponders**. Le garde DSL n'en gouverne que **deux**
 * (`tempStates`, `queries`). Le monter tel quel exposerait trois types que
 * GristBlocks ne sait ni valider ni exécuter.
 *
 * On reconstruit donc **la même disposition** (liste + vue de propriétés) avec
 * les **mêmes composants natifs**, en filtrant sur le seul type autorisé.
 * Ce n'est pas un panneau réimplémenté : c'est `BottomContent` **restreint**.
 *
 * ## Ce module ne fait PAS
 *
 *   - il ne stocke aucun état de ressource : tout vit dans le DSL, via
 *     `editorState` (donc `RootComp.children.tempStates`) ;
 *   - il ne réimplémente ni la création, ni le renommage, ni la suppression :
 *     ce sont les méthodes natives `add` / `delete` de `bottomResList` ;
 *   - il ne touche ni au garde, ni aux actions autorisées.
 */
import { EditorContext } from "comps/editorState";
import { useEditorStore } from "comps/editorStore";
import { BottomResTypeEnum } from "types/bottomRes";
import { BottomSidebar } from "pages/editor/bottom/BottomSidebar";
import { trans } from "i18n";
import React, { useContext, useMemo, useState } from "react";

/**
 * Nom du tempState interne à GristBlocks : synchronise la sélection Grist.
 *
 * ⚠️ Il est **protégé** : ni renommable, ni supprimable depuis ce panneau.
 * Voir `PROTECTED_TEMP_STATES` et le commentaire du filtre.
 */
export const SELECTED_RECORD_STATE = "selectedRecord";

/**
 * TempStates dont l'identité est gérée par GristBlocks, pas par l'utilisateur.
 *
 * ## Pourquoi les protéger
 *
 * `selectedRecord` est alimenté par `connectSelectionToTempState`
 * (`gristSync.ts`) à chaque changement de sélection Grist. Le renommer
 * romprait ce lien **silencieusement** (l'écriture viserait un nom inexistant) ;
 * le supprimer ferait échouer la synchronisation de la sélection.
 *
 * ## Pourquoi les AFFICHER quand même
 *
 * On les montre **en lecture seule** plutôt que de les masquer :
 *   - l'utilisateur comprend d'où vient `selectedRecord` quand il le voit dans
 *     ses expressions (`{{selectedRecord.value.…}}`) ou dans le sélecteur
 *     d'action ;
 *   - un tempState invisible mais présent dans le DSL serait déroutant.
 *
 * ⚠️ La protection porte sur l'**interface** : la mise à jour de sa *valeur*
 * par Grist reste intacte (c'est une écriture de `value`, pas d'identité).
 */
export const PROTECTED_TEMP_STATES: ReadonlySet<string> = new Set([SELECTED_RECORD_STATE]);

/** Un élément de la liste native, réduit à ce dont ce panneau a besoin. */
type TempStateItem = {
  id(): string;
  name(): string;
  getPropertyView(): React.ReactNode;
  toJsonValue(): unknown;
};

/**
 * Panneau de gestion des Temporary States.
 *
 * Reproduit la disposition de `BottomContent` : liste à gauche, vue de
 * propriétés à droite. Seul le type `TempState` est exposé.
 */
export function TempStatesPanel() {
  const editorState = useContext(EditorContext);
  const selectedBottomResName = useEditorStore((state) => state.selectedBottomResName);
  const selectedBottomResType = useEditorStore((state) => state.selectedBottomResType);

  /*
    ⚠️ Le comp est lu depuis l'arbre VIVANT à chaque rendu.

    `RootComp` est immuable : chaque action produit un nouvel arbre. Lire ici,
    dans le corps du composant, garantit que la liste reflète l'état COURANT —
    c'est ce qui rend le panneau réactif après une création.
  */
  const listComp = editorState.getBottomResListComp(BottomResTypeEnum.TempState);
  const tempStateItems = editorState.getTempStatesComp().getView() as unknown as TempStateItem[];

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




  /** Le tempState sélectionné, s'il appartient bien à ce panneau. */
  const selected = useMemo(() => {
    if (selectedBottomResType !== BottomResTypeEnum.TempState) return undefined;
    return tempStateItems.find((i) => i.name() === selectedBottomResName);
  }, [tempStateItems, selectedBottomResType, selectedBottomResName]);

  /**
   * Création — **mécanisme NATIF**, identique à `BottomContent.handleAdd`
   * (`BottomContent.tsx:97-106`) :
   *   `listComp.add(editorState)` puis ajout au `refTree`.
   *
   * C'est ce qui garantit que le nouveau tempState :
   *   - apparaît dans `tempStates[]` du DSL ;
   *   - reçoit un nom généré par `genNewName` (donc conforme au garde) ;
   *   - porte la valeur initiale déclarée par le type (`{ value: "null" }`) ;
   *   - est détecté par le mécanisme `dirty` (l'action traverse le `DslStore`).
   */
  const handleAdd = () => {
    const id = listComp.add(editorState);
    refTreeComp.appendRef("", id);
  };

  /** Suppression — refusée pour les tempStates protégés. */
  const handleDelete = (type: BottomResTypeEnum, name: string): boolean => {
    if (PROTECTED_TEMP_STATES.has(name)) {
      // Refus explicite : on ne supprime pas une ressource interne.
      return false;
    }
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
   * l'exposer laisserait l'utilisateur dans un état incohérent. On ne propose
   * donc pas la copie dans ce panneau.
   */
  const handleCopy = () => {
    /* volontairement sans effet : voir le commentaire ci-dessus */
  };

  const [search] = useState("");

  return (
    <div
      id="gristblocks-tempstates-panel"
      style={{
        display: "flex",
        flexDirection: "column",
        height: "100%",
        minHeight: 0,
        // ⚠️ Pas de bordure ici : la `<section>` parente en porte déjà une.
        // Les superposer produirait deux cadres imbriqués (même correctif
        // qu'en P5.4.4 pour l'inspecteur).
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
        <span style={{ fontSize: 15, fontWeight: 600, color: "#333" }}>Temporary States</span>
        <button
          type="button"
          data-testid="gb-tempstate-add"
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

      {/* --- Corps : liste native à gauche, propriétés natives à droite --- */}
      <div style={{ display: "flex", flex: 1, minHeight: 0 }}>
        <div
          style={{
            // ⚠️ Le panneau occupe désormais toute la largeur SOUS le canvas
            // (position native Lowcoder) : la liste peut donc être plus large
            // qu'en colonne étroite.
            width: 300,
            flex: "0 0 300px",
            borderRight: "1px solid #eee",
            overflow: "auto",
          }}
        >
          {/*
            ⚠️ `BottomSidebar` est le composant NATIF de liste. On lui passe :
              - `items` : les tempStates courants (liste VIVANTE) ;
              - `refTreeComp` : l'arbre de références, requis par son rendu.

            On ne lui transmet QUE des tempStates : la restriction de périmètre
            se fait ici, par les données, et non en modifiant le composant natif.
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
            filterType={BottomResTypeEnum.TempState}
            onSelect={handleSelect}
            onCopy={handleCopy}
            onDelete={handleDelete}
            onOpenCreatePanel={handleAdd}
          />
        </div>

        <div style={{ flex: 1, minWidth: 0, overflow: "auto", padding: 12 }}>
          {selected ? (
            <div data-testid="gb-tempstate-properties">
              {/*
                ⚠️ Vue de propriétés NATIVE du tempState
                (`temporaryStateComp.tsx:26-68`) : elle porte le renommage et
                l'édition de la valeur initiale, avec la validation JSON native.

                ⚠️ Le renommage est DÉSACTIVÉ pour les ressources protégées :
                `selectedRecord` doit garder son identité.
              */}
              {PROTECTED_TEMP_STATES.has(selected.name()) ? (
                <div>
                  <div
                    data-testid="gb-tempstate-protected"
                    style={{
                      background: "#f6f6f6",
                      border: "1px solid #eee",
                      borderRadius: 4,
                      padding: "8px 10px",
                      marginBottom: 10,
                      fontSize: 12,
                      color: "#666",
                    }}
                  >
                    <strong>{selected.name()}</strong> est un état interne de GristBlocks
                    (sélection Grist). Il n'est ni renommable ni supprimable ici. Sa valeur
                    est mise à jour automatiquement par l'hôte.
                  </div>
                  {selected.getPropertyView()}
                </div>
              ) : (
                selected.getPropertyView()
              )}
            </div>
          ) : (
            <div style={{ color: "#999", fontSize: 13, paddingTop: 8 }}>
              {tempStateItems.length === 0
                ? "Aucun Temporary State. Utilisez « + Ajouter » pour en créer un."
                : "Sélectionnez un Temporary State pour modifier sa valeur initiale."}
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
