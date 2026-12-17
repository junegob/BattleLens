import { describe, expect, it } from 'vitest';

import {
  getLearnableMoves,
  getLegalAbilities,
  isAbilityLegalForSpecies,
  isMoveLegalForSpecies,
  searchAbilities,
  searchItems,
  searchMoves,
  searchSpecies,
} from '../../teambuilder/src/pickers';

describe('team builder pickers (T056, FR-031, FR-036)', () => {
  it('searches and browses species by name or type using the shared dex', () => {
    const pika = searchSpecies('pika');
    expect(pika.map((entry) => entry.name)).toContain('Pikachu');
    const pikachu = pika.find((entry) => entry.name === 'Pikachu');
    expect(pikachu).toEqual({ id: 'pikachu', name: 'Pikachu', types: ['Electric'] });

    const water = searchSpecies('', { type: 'Water', limit: 500 });
    expect(water.length).toBeGreaterThan(0);
    expect(water.every((entry) => entry.types.includes('Water'))).toBe(true);
    expect(water.map((entry) => entry.name)).toContain('Squirtle');
    expect(water.map((entry) => entry.name)).not.toContain('Pikachu');

    expect(searchSpecies('pika', { type: 'Water' })).toEqual([]);
    expect(searchSpecies('squirtle', { limit: 1 })).toHaveLength(1);
  });

  it('searches items by name from the shared dex', () => {
    const results = searchItems('left');
    expect(results.map((entry) => entry.name)).toContain('Leftovers');
    expect(results.every((entry) => /left/i.test(entry.name))).toBe(true);
    expect(searchItems('choice').map((entry) => entry.name)).toEqual(
      expect.arrayContaining(['Choice Band', 'Choice Specs', 'Choice Scarf']),
    );
    expect(searchItems('choice-band-invalid')).toEqual([]);
    expect(searchItems('', 3)).toHaveLength(3);
  });

  it('offers only legal abilities for a species', () => {
    const abilities = getLegalAbilities('Pikachu');
    expect(abilities).toContain('Static');
    expect(abilities).toContain('Lightning Rod');
    expect(abilities).not.toContain('Levitate');

    expect(searchAbilities('Pikachu', 'light')).toEqual(['Lightning Rod']);
    expect(searchAbilities('Pikachu', '')).toEqual(expect.arrayContaining(['Static']));
    expect(isAbilityLegalForSpecies('Pikachu', 'Static')).toBe(true);
    expect(isAbilityLegalForSpecies('Pikachu', 'Levitate')).toBe(false);
    expect(getLegalAbilities('Not A Real Species')).toEqual([]);
  });

  it('returns every match when no explicit result limit is supplied', async () => {
    expect(searchSpecies('').length).toBeGreaterThan(50);
    expect(searchSpecies('', { type: 'Water' }).length).toBeGreaterThan(20);
    expect(searchItems('').length).toBeGreaterThan(50);

    const moves = await getLearnableMoves('Pikachu');
    expect(moves.length).toBeGreaterThan(20);
    expect(await searchMoves('Pikachu')).toEqual(moves);
    expect(await searchMoves('Pikachu', '', 5)).toHaveLength(5);
  });

  it('offers only format-learnable moves for a species', async () => {
    const moves = await getLearnableMoves('Pikachu');
    expect(moves).toContain('Thunderbolt');
    expect(moves).toContain('Quick Attack');
    expect(moves).toContain('Nasty Plot');
    expect(moves).toContain('Thunder Wave');
    // Gen 7-only / unavailable moves are excluded.
    expect(moves).not.toContain('Toxic');
    expect(moves).not.toContain('Judgment');
    expect(moves).not.toContain('Flamethrower');

    const thunder = await searchMoves('Pikachu', 'thunder');
    expect(thunder).toEqual(expect.arrayContaining(['Thunder', 'Thunderbolt', 'Thunder Wave']));
    expect(thunder.every((move) => /thunder/i.test(move))).toBe(true);
    expect(await searchMoves('Pikachu', 'judgment')).toEqual([]);

    expect(await isMoveLegalForSpecies('Pikachu', 'Thunderbolt')).toBe(true);
    expect(await isMoveLegalForSpecies('Pikachu', 'Judgment')).toBe(false);
    expect(await getLearnableMoves('Not A Real Species')).toEqual([]);
  });
});
