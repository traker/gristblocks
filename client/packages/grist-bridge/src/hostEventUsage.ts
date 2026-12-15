/**
 * GristBlocks — P8 : QUI déclenche une règle d'écriture.
 *
 * ## Le problème de vocabulaire que ce module résout
 *
 * Deux choses distinctes portent (à tort) le mot « événement » :
 *
 *   1. l'**événement d'un composant** — natif Lowcoder : `click` d'un bouton,
 *      `change` d'un champ, `rowSelectChange` d'une table. C'est le DÉCLENCHEUR,
 *      et il existait bien avant GristBlocks ;
 *   2. la **règle d'écriture** — notre objet : un NOM qui décide de la table et
 *      des colonnes écrites. Ce n'est pas un événement, c'est un EFFET nommé.
 *
 * Le lien entre les deux est un simple NOM, saisi à la main :
 *
 *     Button ─ onEvent "click" ─ action triggerHostEvent(comp.name = "saveProject")
 *                                        │
 *                                        ▼
 *                            règle "saveProject" ─ table, colonnes…
 *
 * ## Pourquoi ce n'est pas qu'une question de mots
 *
 * Le nom est recopié **deux fois** (dans l'action du composant, dans la règle),
 * et rien ne vérifiait qu'il correspondait. Une faute de frappe produisait un
 * bouton qui ne fait **rien**, sans message. Ce module apporte les deux
 * diagnostics qui manquaient :
 *
 *   - `usagesWithoutRule` : le DSL déclenche un nom qui n'existe pas (faute de frappe) ;
 *   - `rulesWithoutTrigger` : une règle existe mais aucun composant ne l'émet.
 *
 * ## Source lue : le JSON du DSL, pas les comps
 *
 * On lit `toJsonValue()` : c'est la forme **persistée**, celle qui sera relue au
 * prochain chargement. Lire les comps vivants donnerait la même information avec
 * une dépendance de plus au moteur — et un risque de divergence avec ce qui est
 * réellement enregistré.
 *
 * ⚠️ Module PUR : aucune dépendance, aucun état.
 */

/** Un composant qui émet un nom, et l'événement qui le fait émettre. */
export type HostEventUsage = {
  /** `name` du composant déclencheur (`submitButton`). */
  readonly component: string;
  /** Événement du composant (`click`, `change`…). */
  readonly event: string;
  /** Nom émis — celui qui doit correspondre à une règle. */
  readonly rule: string;
};

/** Forme minimale lue dans le JSON du DSL. */
type RawHandler = {
  compType?: unknown;
  comp?: { name?: unknown } | null;
};
type RawEntry = { name?: unknown; handler?: RawHandler | null };

function asString(value: unknown): string | undefined {
  return typeof value === "string" && value.length > 0 ? value : undefined;
}

/**
 * Relève, dans le DSL, tous les déclenchements d'action d'hôte.
 *
 * Ignore silencieusement tout ce qui n'est pas exploitable (handler vide, nom
 * absent, structure inattendue) : ce module décrit ce qui EST là, il ne valide
 * pas le DSL — c'est le rôle du garde.
 */
export function collectHostEventUsages(dsl: unknown): HostEventUsage[] {
  const items = (dsl as { ui?: { items?: Record<string, unknown> } } | null)?.ui?.items;
  if (!items || typeof items !== "object") return [];

  const usages: HostEventUsage[] = [];
  for (const [key, rawItem] of Object.entries(items)) {
    const item = rawItem as {
      name?: unknown;
      comp?: { onEvent?: unknown } | null;
    } | null;
    if (!item || typeof item !== "object") continue;

    const component = asString(item.name) ?? key;
    const onEvent = item.comp?.onEvent;
    if (!Array.isArray(onEvent)) continue;

    for (const rawEntry of onEvent) {
      const entry = rawEntry as RawEntry | null;
      const handler = entry?.handler;
      if (!handler || handler.compType !== "triggerHostEvent") continue;

      const rule = asString(handler.comp?.name);
      if (!rule) continue; // handler non configuré : inerte, pas un déclenchement

      usages.push({
        component,
        event: asString(entry?.name) ?? "?",
        rule: rule.trim(),
      });
    }
  }
  return usages;
}

/**
 * Noms déclenchés par le DSL mais ABSENTS des noms déclarés.
 *
 * C'est la faute de frappe : le composant croit déclencher `saveProjet`, aucune
 * règle ne porte ce nom — et à l'exécution, l'événement ne ferait rien.
 *
 * ⚠️ Prend des NOMS, pas une configuration validée : ces diagnostics doivent
 * fonctionner **pendant la saisie**, quand la règle n'est pas encore valide
 * (colonne vide, table absente…). C'est précisément là qu'ils servent.
 */
export function usagesWithoutRule(
  usages: readonly HostEventUsage[],
  declaredNames: readonly string[]
): HostEventUsage[] {
  const declared = new Set(declaredNames);
  return usages.filter((usage) => !declared.has(usage.rule));
}

/**
 * Noms déclarés qu'AUCUN composant n'émet.
 *
 * Ce n'est pas une erreur (on peut préparer une règle avant son bouton), mais
 * c'est exactement ce qu'il faut signaler pour éviter une règle morte.
 */
export function rulesWithoutTrigger(
  declaredNames: readonly string[],
  usages: readonly HostEventUsage[]
): string[] {
  const emitted = new Set(usages.map((usage) => usage.rule));
  return declaredNames.filter((name) => !emitted.has(name));
}

/** Noms déclarés exploitables : non vides, sans espaces parasites, sans doublon. */
export function declaredRuleNames(draftNames: readonly string[]): string[] {
  const names = draftNames.map((name) => name.trim()).filter((name) => name !== "");
  return Array.from(new Set(names));
}

/** Déclencheurs d'une règle donnée, pour l'affichage dans le panneau. */
export function triggersOf(
  usages: readonly HostEventUsage[],
  rule: string
): HostEventUsage[] {
  return usages.filter((usage) => usage.rule === rule);
}
