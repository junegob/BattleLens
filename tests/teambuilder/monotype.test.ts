import { describe, expect, it } from 'vitest';

import {
  MONOTYPE_TYPES,
  filterSpeciesByType,
  getSpeciesTypes,
  isSpeciesEligibleForType,
} from '../../teambuilder/src/monotype';

const ALL_TYPES = [
  'Bug',
  'Dark',
  'Dragon',
  'Electric',
  'Fairy',
  'Fighting',
  'Fire',
  'Flying',
  'Ghost',
  'Grass',
  'Ground',
  'Ice',
  'Normal',
  'Poison',
  'Psychic',
  'Rock',
  'Steel',
  'Water',
];

describe('Monotype shared-type helpers (T056, FR-033)', () => {
  it('exposes exactly the 18 shared types', () => {
    expect([...MONOTYPE_TYPES].sort()).toEqual([...ALL_TYPES].sort());
    expect(MONOTYPE_TYPES).toHaveLength(18);
    expect(MONOTYPE_TYPES).not.toContain('Stellar');
    expect(MONOTYPE_TYPES).not.toContain('???');
  });

  it('checks species eligibility by primary or secondary type from the shared dex', () => {
    expect(getSpeciesTypes('Charizard')).toEqual(['Fire', 'Flying']);
    expect(isSpeciesEligibleForType('Charizard', 'Fire')).toBe(true);
    expect(isSpeciesEligibleForType('Charizard', 'Flying')).toBe(true);
    expect(isSpeciesEligibleForType('Charizard', 'Water')).toBe(false);
    expect(isSpeciesEligibleForType('charizard', 'fire')).toBe(true);

    expect(isSpeciesEligibleForType('Pikachu', 'Electric')).toBe(true);
    expect(isSpeciesEligibleForType('Pikachu', 'Fire')).toBe(false);

    // Dual-type by primary/secondary type.
    expect(isSpeciesEligibleForType('Gengar', 'Ghost')).toBe(true);
    expect(isSpeciesEligibleForType('Gengar', 'Poison')).toBe(true);
    expect(isSpeciesEligibleForType('Gengar', 'Dark')).toBe(false);

    // Alternate formes resolve through the shared dex.
    expect(isSpeciesEligibleForType('Charizard-Mega-X', 'Dragon')).toBe(true);

    expect(isSpeciesEligibleForType('Not A Real Species', 'Water')).toBe(false);
    expect(getSpeciesTypes('Not A Real Species')).toEqual([]);
  });

  it('filters species lists and leaves bans/exceptions to validation', () => {
    const species = ['Pikachu', 'Squirtle', 'Charizard', 'Blastoise', 'Gengar', 'Wartortle'];
    expect(filterSpeciesByType(species, 'Water')).toEqual(['Squirtle', 'Blastoise', 'Wartortle']);
    expect(filterSpeciesByType(species, 'Electric')).toEqual(['Pikachu']);
    expect(filterSpeciesByType([...species, 'Not A Real Species'], 'Water')).toEqual([
      'Squirtle',
      'Blastoise',
      'Wartortle',
    ]);

    // Banned species are still type-eligible; validation decides bans.
    expect(getSpeciesTypes('Annihilape')).toEqual(['Fighting', 'Ghost']);
    expect(isSpeciesEligibleForType('Annihilape', 'Fighting')).toBe(true);
  });
});
