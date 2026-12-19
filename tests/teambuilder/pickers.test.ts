import { describe, expect, it } from 'vitest';

import { getSpecies } from '../../coach/src/dex';
import {
  filterMoveNames,
  getLearnableMoves,
  getLegalAbilities,
  isAbilityLegalForSpecies,
  isMoveLegalForSpecies,
  searchAbilities,
  searchItems,
  searchMoves,
  searchSpecies,
  suggestSearchFilters,
} from '../../teambuilder/src/pickers';
import { applySearchSuggestion } from '../../teambuilder/src/query-filters';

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
    // Mega Stones remain selectable even though the pinned gen-9 dex marks them Past/Future.
    expect(searchItems('charizardite').map((entry) => entry.name)).toEqual(
      expect.arrayContaining(['Charizardite X', 'Charizardite Y']),
    );
    expect(searchItems('gyaradosite').map((entry) => entry.name)).toContain('Gyaradosite');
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
    expect(thunder).toEqual(expect.arrayContaining(['Electric Terrain', 'Fly']));
    expect(await searchMoves('Pikachu', '"thunder wave"')).toEqual(['Thunder Wave']);
    expect(await searchMoves('Pikachu', 'judgment')).toEqual([]);

    expect(await isMoveLegalForSpecies('Pikachu', 'Thunderbolt')).toBe(true);
    expect(await isMoveLegalForSpecies('Pikachu', 'Judgment')).toBe(false);
    expect(await getLearnableMoves('Not A Real Species')).toEqual([]);
  });

  it('filters legal moves by type, category, rules text, and numeric stat comparisons', async () => {
    const electric = await searchMoves('Pikachu', 'type:electric');
    expect(electric).toEqual(
      expect.arrayContaining(['Thunderbolt', 'Thunder Wave', 'Volt Switch']),
    );
    expect(electric).not.toContain('Quick Attack');
    expect(electric).not.toContain('Nasty Plot');

    const special = await searchMoves('Pikachu', 'category:special');
    expect(special).toEqual(expect.arrayContaining(['Thunderbolt', 'Surf']));
    expect(special).not.toContain('Quick Attack');
    expect(special).not.toContain('Thunder Wave');

    const physical = await searchMoves('Pikachu', 'cat:physical');
    expect(physical).toEqual(expect.arrayContaining(['Quick Attack', 'Nuzzle']));
    expect(physical).not.toContain('Thunderbolt');

    const status = await searchMoves('Pikachu', 'category:stat');
    expect(status).toEqual(expect.arrayContaining(['Thunder Wave', 'Nasty Plot', 'Protect']));
    expect(status).not.toContain('Thunderbolt');

    const ruleText = await searchMoves('Pikachu', 'text:paralyz');
    expect(ruleText).toEqual(
      expect.arrayContaining(['Thunder Wave', 'Thunderbolt', 'Body Slam', 'Nuzzle']),
    );
    expect(ruleText).not.toContain('Quick Attack');
    const freeRuleText = await searchMoves('Pikachu', 'recoil');
    expect(freeRuleText).toEqual(expect.arrayContaining(['Take Down', 'Wild Charge']));
    expect(freeRuleText).not.toContain('Thunderbolt');

    const strongElectric = await searchMoves(
      'Pikachu',
      'type:electric category:special power>=90 accuracy>=100',
    );
    expect(strongElectric).toEqual(['Thunderbolt']);
    expect(await searchMoves('Pikachu', 'power>100')).toEqual(['Focus Punch', 'Thunder']);
    expect(await searchMoves('Pikachu', 'pp<=10')).toEqual(
      expect.arrayContaining(['Thunder', 'Protect', 'Rest', 'Substitute']),
    );
    expect(await searchMoves('Pikachu', 'pp=15')).toEqual(
      expect.arrayContaining(['Thunderbolt', 'Surf']),
    );
    expect(await searchMoves('Pikachu', 'pp=15')).not.toContain('Thunder Wave');
    expect(await searchMoves('Pikachu', 'priority>0')).toEqual(
      expect.arrayContaining(['Protect', 'Quick Attack', 'Feint']),
    );
    expect(await searchMoves('Pikachu', 'priority>=3')).toEqual(
      expect.arrayContaining(['Protect', 'Endure', 'Helping Hand', 'Upper Hand']),
    );
    expect(await searchMoves('Pikachu', 'priority>=3')).not.toContain('Quick Attack');
    expect(await searchMoves('Pikachu', 'accuracy>=101')).toEqual(
      expect.arrayContaining(['Agility', 'Protect', 'Swift']),
    );
    expect(filterMoveNames(['Thunderbolt', 'Quick Attack'], 'power>=90')).toEqual(['Thunderbolt']);
  });

  it('filters items by rules/effect text and free text', () => {
    const restoring = searchItems('text:restores');
    expect(restoring.map((entry) => entry.name)).toEqual(
      expect.arrayContaining(['Leftovers', 'Black Sludge']),
    );
    expect(restoring.map((entry) => entry.name)).not.toContain('Choice Band');
    expect(searchItems('restores').map((entry) => entry.name)).toEqual(
      expect.arrayContaining(['Leftovers', 'Black Sludge']),
    );
    expect(searchItems('text:"first move it executes"').map((entry) => entry.name)).toEqual(
      expect.arrayContaining(['Choice Band', 'Choice Specs', 'Choice Scarf']),
    );
    expect(searchItems('restores').map((entry) => entry.name)).not.toContain('Choice Band');
  });

  it('filters species by types, possible abilities, free text, and base stats', () => {
    const waterFlying = searchSpecies('type:water type:flying');
    expect(waterFlying.map((entry) => entry.name)).toEqual(
      expect.arrayContaining(['Gyarados', 'Pelipper']),
    );
    expect(waterFlying.map((entry) => entry.name)).not.toContain('Squirtle');
    expect(waterFlying.map((entry) => entry.name)).not.toContain('Charizard');

    const fireFlying = searchSpecies('type:fire type:flying');
    expect(fireFlying.map((entry) => entry.name)).toContain('Charizard');
    expect(fireFlying.map((entry) => entry.name)).not.toContain('Pikachu');

    const levitate = searchSpecies('ability:levitate');
    expect(levitate.map((entry) => entry.name)).toEqual(
      expect.arrayContaining(['Bronzong', 'Rotom']),
    );
    expect(levitate.map((entry) => entry.name)).not.toContain('Pikachu');
    expect(searchSpecies('ability:"Lightning Rod"').map((entry) => entry.name)).toContain(
      'Pikachu',
    );
    expect(searchSpecies('ab:torrent').map((entry) => entry.name)).toContain('Squirtle');
    expect(searchSpecies('static').map((entry) => entry.name)).toContain('Pikachu');
    expect(searchSpecies('water').map((entry) => entry.name)).toContain('Squirtle');

    const speed = searchSpecies('speed>=200');
    expect(speed.map((entry) => entry.name)).toContain('Regieleki');
    for (const entry of speed) {
      expect(getSpecies(entry.name).baseStats.spe).toBeGreaterThanOrEqual(200);
    }
    const hp = searchSpecies('hp=255');
    expect(hp.map((entry) => entry.name)).toContain('Blissey');
    for (const entry of hp) {
      expect(getSpecies(entry.name).baseStats.hp).toBe(255);
    }
    const bulky = searchSpecies('defense>=200');
    expect(bulky.map((entry) => entry.name)).toContain('Regirock');
    for (const entry of bulky) {
      expect(getSpecies(entry.name).baseStats.def).toBeGreaterThanOrEqual(200);
    }
    const offensive = searchSpecies('attack>150');
    expect(offensive.map((entry) => entry.name)).toEqual(
      expect.arrayContaining(['Rampardos', 'Deoxys-Attack']),
    );
    for (const entry of offensive) {
      expect(getSpecies(entry.name).baseStats.atk).toBeGreaterThan(150);
    }
    const slow = searchSpecies('speed<=15');
    expect(slow.map((entry) => entry.name)).toContain('Slowpoke');
    for (const entry of slow) {
      expect(getSpecies(entry.name).baseStats.spe).toBeLessThanOrEqual(15);
    }
    const special = searchSpecies('spatk>=180');
    expect(special.map((entry) => entry.name)).toContain('Deoxys-Attack');
    const specialDefense = searchSpecies('spdef>=200');
    expect(specialDefense.map((entry) => entry.name)).toContain('Regice');
    const bst = searchSpecies('bst>=600');
    expect(bst.map((entry) => entry.name)).toContain('Dragonite');
    for (const entry of bst) {
      const stats = getSpecies(entry.name).baseStats;
      expect(
        stats.hp + stats.atk + stats.def + stats.spa + stats.spd + stats.spe,
      ).toBeGreaterThanOrEqual(600);
    }
    const combined = searchSpecies('type:water type:flying speed>=70');
    expect(combined.map((entry) => entry.name)).toContain('Gyarados');
    expect(combined.map((entry) => entry.name)).not.toContain('Pelipper');
  });

  it('suggests composable search filters, operators, and values for autocomplete', () => {
    expect(suggestSearchFilters('move', '')).toEqual([]);
    expect(suggestSearchFilters('move', 'ty').map((entry) => entry.label)).toEqual(['type:']);
    expect(suggestSearchFilters('move', 'cat')).toEqual([
      expect.objectContaining({
        label: 'category:',
        insert: 'category:',
        appendSpace: false,
      }),
    ]);
    expect(suggestSearchFilters('move', 'pow').map((entry) => entry.label)).toEqual(['power']);
    expect(suggestSearchFilters('move', 'power').map((entry) => entry.label)).toEqual([
      'power>=',
      'power<=',
      'power>',
      'power<',
      'power=',
    ]);
    expect(suggestSearchFilters('move', 'power>=')).toEqual([]);
    expect(suggestSearchFilters('move', 'type:fi').map((entry) => entry.label)).toEqual([
      'type:fighting',
      'type:fire',
    ]);
    expect(suggestSearchFilters('move', 'type:fi')[1]).toMatchObject({
      insert: 'type:fire',
      appendSpace: true,
    });
    expect(suggestSearchFilters('move', 'category:').map((entry) => entry.label)).toEqual([
      'category:physical',
      'category:special',
      'category:status',
    ]);
    expect(suggestSearchFilters('move', 'text:')).toEqual([]);
    expect(suggestSearchFilters('item', 'te').map((entry) => entry.label)).toEqual(['text:']);
    expect(suggestSearchFilters('species', 'ab').map((entry) => entry.label)).toEqual(['ability:']);
    expect(
      suggestSearchFilters('species', 'ability:lightning').map((entry) => entry.label),
    ).toEqual(['ability:"Lightning Rod"']);
    expect(suggestSearchFilters('species', 'type:wa').map((entry) => entry.label)).toEqual([
      'type:water',
    ]);
    expect(suggestSearchFilters('species', 'spee').map((entry) => entry.label)).toEqual(['speed']);
    expect(suggestSearchFilters('species', 'speed').map((entry) => entry.label)).toEqual([
      'speed>=',
      'speed<=',
      'speed>',
      'speed<',
      'speed=',
    ]);
    expect(suggestSearchFilters('species', 'speed>=')).toEqual([]);

    const suggestion = suggestSearchFilters('move', 'type:fi')[1]!;
    expect(applySearchSuggestion('type:fi', 7, suggestion)).toEqual({
      value: 'type:fire ',
      cursor: 10,
    });
    expect(applySearchSuggestion('type:fi power>=80', 7, suggestion)).toEqual({
      value: 'type:fire power>=80',
      cursor: 9,
    });
  });
});
