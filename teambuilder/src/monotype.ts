// Monotype shared-type helper (T062, FR-033). Type data comes from the shared coach dex;
// format bans/exceptions are deliberately left to validation.

import { getDex, getSpecies } from '@showdown-enhanced/coach/dex';

const EXCLUDED_TYPES = new Set(['Stellar', '???', 'Shadow']);

function buildMonotypeTypes(): readonly string[] {
  const names = getDex()
    .types.all()
    .filter((type) => type.exists && !EXCLUDED_TYPES.has(type.name))
    .map((type) => type.name);
  return Object.freeze(names);
}

export const MONOTYPE_TYPES: readonly string[] = buildMonotypeTypes();

export function isMonotypeType(type: string): boolean {
  const needle = String(type ?? '')
    .trim()
    .toLowerCase();
  return MONOTYPE_TYPES.some((candidate) => candidate.toLowerCase() === needle);
}

export function getSpeciesTypes(speciesName: string): string[] {
  const species = getSpecies(speciesName);
  if (!species.exists) return [];
  return [...species.types].filter((type) => !EXCLUDED_TYPES.has(type));
}

export function isSpeciesEligibleForType(speciesName: string, type: string): boolean {
  const needle = String(type ?? '')
    .trim()
    .toLowerCase();
  if (!needle) return false;
  const types = getSpeciesTypes(speciesName);
  return types.some((candidate) => candidate.toLowerCase() === needle);
}

export function filterSpeciesByType(speciesNames: readonly string[], type: string): string[] {
  return speciesNames.filter((species) => isSpeciesEligibleForType(species, type));
}
