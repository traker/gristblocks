/**
 * GristBlocks — binding déclaratif Input ↔ champ Grist (P5.6.4)
 *
 * ## Principe : quatre couches séparées
 *
 *   1. **DSL natif Lowcoder** — structure des composants. Persisté, gardé par
 *      `assertDslAllowed`. Ne contient AUCUNE référence à Grist.
 *   2. **Configuration du binding** (ce fichier) — associe un composant à un champ.
 *      Vit HORS du DSL.
 *   3. **Données Grist** — l'enregistrement courant. Jamais persisté.
 *   4. **État du composant** — la valeur affichée (`value`, un `stateComp`).
 *
 * ## La règle qui rend ce module sûr
 *
 * > **La configuration stocke une RÉFÉRENCE, jamais une VALEUR.**
 *
 * Elle dit « *cet Input lit le champ `nom`* », jamais « *cet Input vaut Conv. A-12* ».
 * C'est ce qui l'indépend d'un DSL de démonstration et de toute donnée réelle.
 *
 * ## Pourquoi la valeur ne peut pas devenir du code
 *
 * La valeur traverse `setValue` — une méthode native Lowcoder qui ÉCRIT une valeur,
 * sans jamais l'évaluer. Vérifié expérimentalement (P5.6.1, P5.6.3) : une chaîne
 * `"{{ 6 * 7 }}"` reste **littérale**. Aucune expression n'est construite ici.
 */
import type { RootComp } from "comps/comps/rootComp";

/**
 * Association entre un composant du DSL et un champ logique Grist.
 *
 * - `component` : le **`name`** du composant dans le DSL. On utilise le nom et NON la
 *   clé technique (`ui.items`), car la clé est générée aléatoirement par `genRandomKey`
 *   et change à chaque création : elle est inutilisable dans une configuration
 *   persistée. Le `name` est stable et unique (garanti par `nextButtonName`).
 * - `field` : le **nom logique** du champ. Ce n'est PAS une expression, ni un nom de
 *   colonne Grist en dur : c'est la clé que le mapping natif de Grist
 *   (`grist.mapColumnNames`) résoudra vers la colonne réellement choisie par
 *   l'utilisateur.
 */
export type GristBlocksInputBinding = {
  readonly component: string;
  readonly field: string;
};

/** Un enregistrement : un ensemble de champs logiques déjà mappés. */
export type GristBlocksRecord = Record<string, unknown>;

/**
 * Convertit explicitement une valeur d'enregistrement en texte.
 *
 * L'Input n'accepte qu'une chaîne. La conversion est **explicite** et **totale** :
 * aucun cas ne produit `"undefined"` ni `"null"`.
 *
 * On ne convertit que des types simples. Un objet ou un tableau n'a pas de
 * représentation textuelle naturelle pour un Input : on renvoie une chaîne vide
 * plutôt qu'une sérialisation JSON, qui ferait apparaître des caractères `{}` dans
 * un champ destiné à l'utilisateur.
 */
export function toInputText(value: unknown): string {
  if (value === null || value === undefined) return "";
  if (typeof value === "string") return value;
  if (typeof value === "number") return Number.isFinite(value) ? String(value) : "";
  if (typeof value === "boolean") return value ? "true" : "false";
  // Objets, tableaux, fonctions : pas de représentation textuelle utile.
  return "";
}

/**
 * Applique une valeur à un composant Input par son nom, via `setValue`.
 *
 * ## Le chemin d'écriture
 *
 * On invoque la méthode exposée `setValue` par une action `CUSTOM` portant
 * `value.type === "execute"` :
 *
 *   - `isCustomAction` (`lowcoder-core/src/actions/actions.tsx:57-59`) exige
 *     `action.value.type === "execute"`, sinon l'action est **silencieusement ignorée** ;
 *   - `executeMethod` (`withMethodExposing.tsx:37-54`) résout la méthode par nom et
 *     l'exécute ;
 *   - `setValue` écrit dans le `stateComp` `value` — **non persisté**.
 *
 * ⚠️ On n'utilise **jamais** `setDefaultValue` : celui-ci persisterait la valeur dans
 * le DSL, y figeant la valeur d'UN enregistrement donné.
 *
 * ## Retour
 *
 * Renvoie `true` si la valeur a été appliquée, `false` si le composant est
 * introuvable ou n'expose pas `setValue`. **Aucun plantage silencieux** : l'appelant
 * décide quoi faire de l'échec.
 */
export function applyInputValue(
  root: RootComp,
  componentName: string,
  value: unknown
): boolean {
  const item = findItemByName(root, componentName);
  if (!item) return false;

  const comp = (item as any).children?.comp;
  const valueComp = comp?.children?.value;
  if (!valueComp || typeof valueComp.executeMethod !== "function") {
    return false;
  }

  const text = toInputText(value);
  try {
    valueComp.executeMethod({
      type: "custom",
      path: [],
      editDSL: true,
      value: { type: "execute", methodName: "setValue", params: [text] },
    });
    return true;
  } catch {
    // Une méthode exposée peut lever (promesse rejetée) : on ne laisse pas
    // l'exception remonter, un binding défaillant ne doit pas casser le rendu.
    return false;
  }
}

/**
 * Applique un enregistrement complet à tous les bindings.
 *
 * Renvoie la liste des composants **non résolus**, pour que l'appelant puisse
 * signaler explicitement un binding orphelin au lieu de l'ignorer.
 */
export function applyRecord(
  root: RootComp,
  record: GristBlocksRecord,
  bindings: readonly GristBlocksInputBinding[]
): { applied: number; unresolved: string[] } {
  let applied = 0;
  const unresolved: string[] = [];

  for (const binding of bindings) {
    const ok = applyInputValue(root, binding.component, record[binding.field]);
    if (ok) applied += 1;
    else unresolved.push(binding.component);
  }

  return { applied, unresolved };
}

/**
 * Résout un item de `ui.items` par le `name` de son composant.
 *
 * On parcourt les items plutôt que d'utiliser la clé technique, qui est aléatoire.
 * Renvoie `undefined` si aucun composant ne porte ce nom — l'appelant décide.
 */
function findItemByName(root: RootComp, componentName: string): unknown {
  const ui = (root as any).children?.ui?.getComp?.();
  const items = ui?.children?.items?.children;
  if (!items) return undefined;

  for (const item of Object.values(items)) {
    const name = (item as any)?.children?.name?.getView?.();
    if (name === componentName) return item;
  }
  return undefined;
}

/**
 * Configuration de démonstration — **hors du DSL**.
 *
 * Elle ne contient qu'une association `composant → champ`, jamais de valeur
 * d'enregistrement. Ce n'est PAS un format de persistance définitif : c'est une
 * constante d'expérimentation, destinée à être remplacée par la configuration
 * native du widget Grist (`grist.ready({columns})` + `mapColumnNames`).
 */
export const demoInputBindings: readonly GristBlocksInputBinding[] = [
  { component: "myInput", field: "nom" },
];

/**
 * Enregistrements simulés — remplacent `grist.onRecord()` à cette étape.
 *
 * Ils imitent la forme produite par le mapping natif de Grist : des **champs
 * logiques** (`nom`, `section`, `actif`), pas des noms de colonnes réels.
 */
export const demoRecords: readonly GristBlocksRecord[] = [
  { nom: "Convoyeur A-12", section: "Nord", actif: true },
  { nom: "Pompe P-08", section: "Sud", actif: false },
  { nom: "CVC H-03", section: "Est", actif: true },
];
