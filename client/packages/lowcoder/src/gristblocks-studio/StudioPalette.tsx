/**
 * GristBlocks Studio — palette contrôlée (P5.4.3)
 *
 * Palette de composants à **liste blanche**, montée dans la colonne droite du Studio.
 *
 * Pourquoi ne pas réutiliser `UICompPanel` directement ?
 *   L'audit P5.4.1 et l'expérimentation P5.4.2 ont montré que :
 *     - `UICompPanel` (`pages/editor/right/uiCompPanel.tsx:103`) n'accepte AUCUNE prop
 *       et lit `uiCompRegistry` directement : il est impossible de le filtrer ;
 *     - il exposerait les 113 composants du registre, dont `iframe` (URL externe
 *       arbitraire) et `custom` (composant utilisateur), incompatibles avec les
 *       contraintes produit de GristBlocks.
 *
 * Ce que ce composant fait, et ne fait pas :
 *   - il ne réimplémente QUE la présentation (itération sur une liste blanche) ;
 *   - il réutilise les briques natives : `CompIconDiv`, `BaseSection`, `labelCss` ;
 *   - il reproduit à l'identique le déclenchement natif du drag, et RIEN de plus.
 *
 * Le chemin de création reste intégralement natif : `onDrop`
 * (`containerView.tsx:208-296`) assure la création, le nommage, le positionnement,
 * la sélection et la mise à jour du DSL. Aucune logique de création ici.
 */
import { uiCompRegistry, type UICompType } from "comps/uiCompRegistry";
import { draggingUtils } from "layout";
import { BaseSection, labelCss, PropertySectionContext } from "lowcoder-design";
import React, { useCallback, useMemo, useState } from "react";
import styled from "styled-components";
import { CompIconDiv } from "pages/editor/right/styledComponent";
import { TransparentImg } from "util/commonUtils";
import { paletteEntryMatches, type PaletteSearchEntry, ALLOWED_COMPONENT_TYPES, ALLOWED_CONTAINER_TYPES, ALLOWED_FORM_COMPONENT_TYPES, ALLOWED_NATIVE_COMPONENT_TYPES, ALLOWED_PRESENTATION_COMPONENT_TYPES } from "@gristblocks/grist-bridge";

/**
 * Liste blanche des composants exposés dans le Studio.
 *
 * Volontairement **par inclusion** : tout composant absent de cette liste est
 * invisible dans la palette, y compris ceux ajoutés ultérieurement au registre
 * Lowcoder. C'est le sens de « moindre privilège » attendu ici.
 *
 * Sont notamment exclus : `iframe` et `custom` (catégorie `integration`), les
 * composants de `collaboration` (backend Lowcoder requis) et de `legacy`.
 */
// P5.5.2 — la liste blanche vit désormais dans `dslGuard.ts` : elle doit être
// PARTAGÉE entre la palette (ce qu'on peut ajouter) et le garde de chargement
// (ce qu'on peut instancier). Deux listes séparées divergeraient.
export { ALLOWED_COMPONENT_TYPES } from "@gristblocks/grist-bridge";


/*
  ⚠️ P6.A.3-B4 — la palette propose les COMPOSANTS, les COMPOSANTS DE
  PRÉSENTATION et les CONTENEURS.

  Historique : B3 a ouvert les conteneurs au garde et les a ajoutés à la
  palette, mais 9/14 dépôts étaient refusés parce que leur MODÈLE PAR DÉFAUT
  embarque des types encore fermés. B4 ouvre `text`, `toggleButton` et
  `navigation` — les types réellement présents dans ces modèles — et les
  expose eux aussi : ils sont utiles seuls, et ils rendent les conteneurs
  déposables.

  ⚠️ La source reste UNIQUE : les trois listes viennent de `dslGuard.ts`, donc
  la palette ne peut pas diverger du garde.

  ## ⚠️ ÉTAT MESURÉ APRÈS B4 (à re-mesurer dans le Studio)

  Déposables : les 5 de B3 (`tabbedContainer`, `card`, `splitLayout`,
  `columnLayout`, `responsiveLayout`) + `container`, `floatTextContainer`,
  `form` (via `text`) + `pageLayout` (via `navigation`).

  Encore refusés, pour des raisons DOCUMENTÉES et hors périmètre :

      collapsibleContainer → son modèle porte `showBody: "{{…}}"` : expression
                             refusée en mode strict, même si `text` et
                             `toggleButton` sont désormais ouverts ;
      listView, grid       → modèles `image`/`link`/`rating` avec expressions
                             ET action `goToURL` : décision hors B4.

  ⚠️ Proposer n'est pas pouvoir déposer : la liste reste COMPLÈTE et issue du
  garde. Figer un sous-ensemble créerait une seconde source de vérité, qui
  divergerait à la première ouverture.

  ## ⚠️ P6.A.4-B5 — MODE NATIF : `image`, `link`, `rating`

  Ces trois types ne sont autorisés par le garde **qu'en mode natif**
  (`ALLOWED_NATIVE_COMPONENT_TYPES`). La palette suit la même règle : elle ne
  les propose que si `nativeMode` est vrai. Les afficher en strict produirait un
  dépôt refusé — exactement le défaut corrigé en B4.
*/
/**
 * ⚠️ P6.F — SECTIONS de la palette.
 *
 * ## Ce que ceci est, et n'est PAS
 *
 * C'est une **présentation** : un regroupement lisible pour l'auteur. Ce n'est
 * PAS une autorisation — celle-ci reste dans `dslGuard.ts`, et la palette la
 * lit (aucune liste recopiée).
 *
 * ## L'invariant qui évite la dérive
 *
 * Chaque type autorisé dans le mode courant apparaît dans **exactement une**
 * section. `StudioPalette.test.ts` le vérifie : un type ajouté au garde mais
 * oublié ici (ou placé deux fois) fait échouer la suite.
 *
 * Le placement est purement sémantique : `toggleButton` est un contrôle, le
 * Button est une action, et les types natifs ont leur propre section
 * (expressions requises). ⚠️ `icon` et `floatingButton` restent exclus : leur
 * rendu suspend (mesuré) et remplace la page par un écran vide.
 */
export interface PaletteSection {
  readonly name: string;
  readonly types: readonly UICompType[];
}

const BASE = ALLOWED_COMPONENT_TYPES as readonly UICompType[];
const PRESENTATION = ALLOWED_PRESENTATION_COMPONENT_TYPES as readonly UICompType[];
const FORMS = ALLOWED_FORM_COMPONENT_TYPES as readonly UICompType[];
const CONTAINERS = ALLOWED_CONTAINER_TYPES as readonly UICompType[];
const NATIVES = ALLOWED_NATIVE_COMPONENT_TYPES as readonly UICompType[];
/**
 * ⚠️ P7 — graphiques locaux (ECharts) et diagramme Mermaid local.
 * ⚠️ Types MODERNES `barChart`/`lineChart`/`pieChart` ; le legacy `chart`
 * n'est ni local ni autorisé.
 */
const CHARTS: readonly UICompType[] = [
  "barChart",
  "lineChart",
  "pieChart",
  "scatterChart",
  "gaugeChart",
  "funnelChart",
  "radarChart",
  "heatmapChart",
  "treemapChart",
  "ganttChart",
  "mermaid",
];

/** Sections de la palette pour le mode courant. */
export function paletteSections(nativeMode: boolean): readonly PaletteSection[] {
  /*
    ⚠️ Dérivation depuis les listes du garde : ces filtres disent OÙ va chaque
    type, pas s'il est autorisé. Un type ajouté au garde sans section fait
    échouer le test de couverture.
  */
  const formBase = BASE.filter((type) => type === "input" || type === "select");
  const dataTypes = BASE.filter((type) => type === "table");
  const actionBase = BASE.filter((type) => type === "button");
  const toggle = PRESENTATION.filter((type) => type === "toggleButton");
  const display = PRESENTATION.filter(
    (type) => type !== "toggleButton" && !CHARTS.includes(type)
  );
  const sections: PaletteSection[] = [
    {
      name: "Formulaire",
      types: [...formBase, ...toggle, ...FORMS],
    },
    { name: "Affichage", types: display },
    { name: "Graphiques", types: CHARTS },
    { name: "Actions", types: actionBase },
    { name: "Données", types: dataTypes },
    { name: "Mise en page", types: CONTAINERS },
  ];
  if (nativeMode) {
    sections.push({ name: "Natif (expressions)", types: NATIVES });
  }
  return sections;
}

const Grid = styled.div`
  display: flex;
  flex-wrap: wrap;
  gap: 8px;
  padding: 4px 0 0 0;
  box-sizing: border-box;
`;

const Item = styled.div`
  display: flex;
  flex-direction: column;
  align-items: center;
  width: 64px;
  margin-top: 4px;
`;

const Name = styled.div`
  ${labelCss};
  line-height: 15px;
  display: table;
  margin: 3px auto 0;
  color: #333333;
  text-align: center;
  word-break: keep-all;
  font-size: 12px;
`;

const Draggable = styled.div`
  display: inline-block;
  border-radius: 4px;

  &:hover + ${Name} {
    color: #315efb;
  }
`;

/**
 * ⚠️ P6.A.3-B4 — valeur initiale NATIVE pour les comps dont le modèle par
 * défaut est incompatible avec le mode strict.
 *
 * ## Le seul cas mesuré : `text`
 *
 * Son défaut natif est `"### 👋 Hello, {{currentUser.name}}"`
 * (`textComp.tsx:142-145`) : une **expression**. Le garde la refuse en mode
 * strict — et c'est exactement ce qu'on lui demande. Résultat mesuré : le
 * dépôt d'un `text` échouait sur
 * `type de composant non autorisé` / `expression dynamique « {{…}} » interdite`.
 *
 * ## Pourquoi `compInitialValue` et pas un autre mécanisme
 *
 * C'est le protocole NATIF : `containerView.onDrop` lit déjà
 * `draggingUtils.getData("compInitialValue")` (`containerView.tsx:216`), et la
 * palette native s'en sert (`ModulePanel.tsx:242`). Aucune création parallèle.
 *
 * ⚠️ `toggleButton` et `navigation` n'en ont pas besoin : leurs modèles ne
 * contiennent aucune expression (vérifié au dépôt).
 */
const INITIAL_COMP_VALUES: Partial<Record<UICompType, unknown>> = {
  text: { text: "Texte" },
  /*
    ⚠️ P7.9 — médias natifs : leurs modèles par défaut pointent vers des URLs
    EXTERNES (`https://temp.im/...` pour le carrousel, fichiers d'exemple pour
    audio/vidéo). On les dépose VIDES : aucune requête réseau au dépôt.
  */
  carousel: { data: "[]" },
  fileViewer: { src: "" },
  gbAudio: { src: "" },
  gbVideo: { src: "" },
};

/**
 * Déclenche le drag natif Lowcoder.
 *
 * Reproduit EXACTEMENT ce que fait `UICompPanel` (`uiCompPanel.tsx:176-186`) : les
 * deux transports de données ci-dessous sont ceux que lit `containerView.onDrop`.
 * Aucune autre logique n'est ajoutée — la création est entièrement déléguée au
 * mécanisme natif.
 */
function startNativeDrag(
  e: React.DragEvent<HTMLDivElement>,
  compType: UICompType,
  /** `editorState.setDraggingCompType`, fourni par prop (voir plus bas). */
  notifyDragStart?: (compType: string) => void
) {
  e.dataTransfer.setData("compType", compType);
  e.dataTransfer.setDragImage(TransparentImg, 0, 0);
  draggingUtils.setData("compType", compType);
  /*
    ⚠️ P6.A.3-B4 — valeur initiale, uniquement pour les comps dont le défaut
    natif est refusé en strict (voir `INITIAL_COMP_VALUES`). Lue par le dépôt
    natif, comme le fait `ModulePanel`.
  */
  draggingUtils.setData("compInitialValue", INITIAL_COMP_VALUES[compType]);
  // ⚠️ P5.6.8 — l'appel MANQUANT, présent dans la palette native
  // (`uiCompPanel.tsx:182` : `onDrag(info[0])`).
  //
  // Il déclenche `setDraggingCompType` (`interactionSlice.ts:29`), donc
  // `isDragging = true`, ce qui active le mode grille du canvas
  // (`containerView.tsx:364`). Sans lui :
  //   - le canvas n'affiche pas la grille pendant le survol ;
  //   - et surtout le dépôt se fait sur un `positionParams` dont
  //     `containerWidth` vaut encore 0, ce qui donne `colWidth` négatif,
  //     `x` aberrant, puis `w = 0` par `narrow` (layout/utils.ts:633-644).
  notifyDragStart?.(compType);
}


/*
  ⚠️ P6.G — barre de recherche et état « aucun résultat ».
  Le repli des sections est délégué au `BaseSection` NATIF (voir le provider
  `PropertySectionContext` plus bas) : même chevron, même comportement.
*/
const Toolbar = styled.div`
  display: flex;
  align-items: center;
  gap: 6px;
  padding: 8px 0 2px;
`;

const SearchInput = styled.input`
  flex: 1;
  min-width: 0;
  height: 28px;
  padding: 0 8px;
  border: 1px solid #d9dbe4;
  border-radius: 4px;
  font-size: 13px;
  color: #333333;
  outline: none;
  box-sizing: border-box;

  &:focus {
    border-color: #315efb;
  }
`;

const ClearButton = styled.button`
  border: none;
  background: none;
  cursor: pointer;
  color: #8b8fa3;
  font-size: 16px;
  line-height: 1;
  padding: 2px 4px;

  &:hover {
    color: #333333;
  }
`;

const PaletteMeta = styled.div`
  display: flex;
  align-items: center;
  justify-content: space-between;
  font-size: 12px;
  color: #8b8fa3;
  padding-bottom: 2px;
`;

const CollapseAllButton = styled.button`
  border: none;
  background: none;
  cursor: pointer;
  color: #315efb;
  font-size: 12px;
  padding: 2px 0;

  &:hover {
    text-decoration: underline;
  }
`;

const EmptyResult = styled.div`
  padding: 16px 4px;
  font-size: 13px;
  color: #8b8fa3;
  line-height: 1.4;
`;

export function StudioPalette(props: {
  /**
   * P5.6.8 — signale le début du glisser à l'éditeur.
   *
   * ⚠️ Fourni par PROP, et non par `EditorContext` : la palette est rendue hors
   * des providers de l'aperçu (`studioPage`), donc un `useContext` y renverrait
   * `undefined` et l'appel serait silencieusement perdu. C'est la voie de
   * Lowcoder lui-même (`editorView.tsx:453` → `RightPanel` → `UICompPanel`).
   */
  onCompDrag?: (compType: string) => void;
  /**
   * ⚠️ P6.A.4-B5 — mode natif (expressions + `goToURL` + types natifs).
   * Fourni par `studioPage` depuis `deriveGuardCapabilities()`, pour que la
   * palette et le garde lisent **le même** drapeau.
   */
  nativeMode?: boolean;
}) {
  /*
    ⚠️ P6.G — recherche et sections repliables.

    - `query` filtre les entrées (nom traduit, nom anglais, compType,
      mots-clés), insensible aux accents et à la casse ;
    - le repli utilise le `BaseSection` NATIF via `PropertySectionContext` :
      notre état ne fait que dire « ouverte / fermée », le chevron et le clic
      restent natifs ;
    - pendant une recherche, les sections sont FORCÉES ouvertes (voir `open`)
      pour montrer tous les résultats, et les sections vides disparaissent.
  */
  const [query, setQuery] = useState("");
  /** `true` = section repliée. L'absence de clé vaut « ouverte ». */
  const [closed, setClosed] = useState<Record<string, boolean>>({});

  const search = query.trim();
  const searching = search !== "";

  const baseSections = paletteSections(props.nativeMode === true)
    .map((section) => ({
      name: section.name,
      entries: section.types
        .map((compType) => ({ compType, manifest: uiCompRegistry[compType] }))
        .filter((entry) => Boolean(entry.manifest)),
    }))
    .filter((section) => section.entries.length > 0);

  const sections = baseSections
    .map((section) => ({
      name: section.name,
      entries: searching
        ? section.entries.filter(({ compType, manifest }) =>
            paletteEntryMatches(
              {
                compType,
                name: manifest.name,
                enName: manifest.enName,
                keywords: manifest.keywords,
              } as PaletteSearchEntry,
              search
            )
          )
        : section.entries,
    }))
    .filter((section) => section.entries.length > 0);

  const totalCount = baseSections.reduce((sum, section) => sum + section.entries.length, 0);
  const visibleCount = sections.reduce((sum, section) => sum + section.entries.length, 0);
  const allClosed =
    baseSections.length > 0 && baseSections.every((section) => closed[section.name] === true);

  const toggleSection = useCallback((_compName: string, name: string) => {
    setClosed((previous) => ({ ...previous, [name]: !previous[name] }));
  }, []);

  /*
    ⚠️ `BaseSection` considère une section OUVERTE quand la valeur n'est PAS
    `false` (`Section.tsx:129`). On inverse donc notre carte « repliée ».
  */
  const sectionContext = useMemo(
    () => ({
      compName: "gristblocks-palette",
      state: {
        "gristblocks-palette": Object.fromEntries(
          Object.entries(closed).map(([name, isClosed]) => [name, !isClosed])
        ),
      },
      toggle: toggleSection,
    }),
    [closed, toggleSection]
  );

  const toggleAll = useCallback(() => {
    if (allClosed) {
      setClosed({});
      return;
    }
    setClosed(Object.fromEntries(baseSections.map((section) => [section.name, true])));
  }, [allClosed, baseSections]);

  const renderGrid = (entries: (typeof sections)[number]["entries"]) => (
    <Grid>
      {entries.map(({ compType, manifest }) => (
        <Item key={compType}>
          <Draggable
            draggable
            data-comp-type={compType}
            onDragStart={(e) => startNativeDrag(e, compType, props.onCompDrag)}
            title={manifest.name}
          >
            <CompIconDiv $w={64} $h={64}>
              <manifest.icon />
            </CompIconDiv>
          </Draggable>
          <Name>{manifest.name}</Name>
        </Item>
      ))}
    </Grid>
  );

  return (
    <div
      id="gristblocks-studio-palette"
      style={{ height: "100%", overflowY: "auto", padding: "0 12px 12px" }}
    >
      <Toolbar>
        <SearchInput
          data-testid="gristblocks-palette-search"
          aria-label="Rechercher un composant"
          placeholder="Rechercher un composant…"
          type="search"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
        {searching && (
          <ClearButton
            type="button"
            aria-label="Effacer la recherche"
            data-testid="gristblocks-palette-clear"
            onClick={() => setQuery("")}
          >
            ×
          </ClearButton>
        )}
      </Toolbar>
      <PaletteMeta>
        <span data-testid="gristblocks-palette-count">
          {searching
            ? `${visibleCount} résultat${visibleCount > 1 ? "s" : ""}`
            : `${totalCount} composants`}
        </span>
        {!searching && baseSections.length > 1 && (
          <CollapseAllButton
            type="button"
            data-testid="gristblocks-palette-collapse-all"
            onClick={toggleAll}
          >
            {allClosed ? "Tout déplier" : "Tout réduire"}
          </CollapseAllButton>
        )}
      </PaletteMeta>
      {sections.length === 0 ? (
        <EmptyResult data-testid="gristblocks-palette-empty">
          Aucun composant ne correspond à « {search} ».
        </EmptyResult>
      ) : (
        <PropertySectionContext.Provider value={sectionContext}>
          {sections.map((section) => (
            <BaseSection
              key={section.name}
              noMargin
              width={280}
              name={section.name}
              // ⚠️ P6.G — une recherche force l'ouverture pour tout voir.
              open={searching ? true : undefined}
            >
              {renderGrid(section.entries)}
            </BaseSection>
          ))}
        </PropertySectionContext.Provider>
      )}
    </div>
  );
}
