/**
 * GristBlocks — P6.G : recherche dans la palette.
 *
 * Fonctions PURES, séparées du composant : la logique de correspondance est
 * testée sans DOM, et la palette ne fait que l'appliquer.
 *
 * ## Règles
 *
 * - insensible à la **casse** et aux **accents** (« reduire » trouve « Réduire ») ;
 * - multi-termes en **ET** : « number input » exige les deux termes ;
 * - champs fouillés : `compType`, nom traduit, nom anglais, mots-clés.
 */

export interface PaletteSearchEntry {
  readonly compType: string;
  readonly name?: string;
  readonly enName?: string;
  readonly keywords?: string;
}

/** Normalise une chaîne pour la recherche (sans accents, minuscules). */
export function normalizePaletteSearch(value: string): string {
  return (value || "")
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .trim();
}

/**
 * Vrai si l'entrée correspond à la requête.
 * Une requête vide correspond à TOUT (la palette n'est pas filtrée).
 */
export function paletteEntryMatches(
  entry: PaletteSearchEntry,
  query: string
): boolean {
  const normalized = normalizePaletteSearch(query);
  if (!normalized) return true;
  const haystack = normalizePaletteSearch(
    [entry.compType, entry.name, entry.enName, entry.keywords]
      .filter((part): part is string => typeof part === "string" && part.length > 0)
      .join(" ")
  );
  return normalized.split(/\s+/).every((term) => haystack.includes(term));
}