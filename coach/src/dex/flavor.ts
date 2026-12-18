// Species Pokédex flavor text from the generated, PokeAPI-derived static table.
// Kept separate from the coach explanation engine: this lookup is deterministic and reference-only,
// while the UI picks a random generation entry when a species hover card opens.

import speciesFlavorData from './species-flavor.json';

export interface SpeciesFlavorGeneration {
  generation: number;
  entries: readonly string[];
}

type SpeciesFlavorTable = Record<string, Record<string, readonly string[]>>;

const FLAVOR_BY_SPECIES_NUMBER = speciesFlavorData as SpeciesFlavorTable;

/** Return available flavor entries for a dex species, one group per generation from its debut on. */
export function getSpeciesFlavorGenerationsFor(species: {
  num: number;
  gen: number;
}): SpeciesFlavorGeneration[] {
  const byGeneration = FLAVOR_BY_SPECIES_NUMBER[String(species.num)];
  if (!byGeneration) return [];
  const groups: SpeciesFlavorGeneration[] = [];
  const generations = Object.keys(byGeneration)
    .map(Number)
    .filter((generation) => Number.isInteger(generation) && generation >= species.gen)
    .sort((left, right) => left - right);
  for (const generation of generations) {
    const entries = (byGeneration[String(generation)] ?? []).filter(
      (text) => text.trim().length > 0,
    );
    if (entries.length > 0) groups.push({ generation, entries });
  }
  return groups;
}
