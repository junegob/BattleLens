import { describe, expect, it } from 'vitest';

import {
  getAbility,
  getDataVersion,
  getDex,
  getItem,
  getMove,
  getTypeChart,
} from '../../coach/src/dex';
import {
  buildReferenceEntries,
  buildReferenceEntry,
  getReferenceEntryById,
  referenceRef,
} from '../../coach/src/reference/entries';
import { explainBattle } from '../../coach/src/index';
import { basicBattle } from './fixtures/logs';

describe('reference entries from the shared dex (FR-026, FR-042)', () => {
  it('builds a move entry with pinned-dex description and properties', () => {
    const dexMove = getMove('Thunderbolt');
    const entry = buildReferenceEntry('move', 'Thunderbolt')!;
    expect(entry).not.toBeNull();
    expect(entry.id).toBe('move:thunderbolt');
    expect(entry.kind).toBe('move');
    expect(entry.name).toBe('Thunderbolt');
    expect(entry.description).toBe(dexMove.desc || dexMove.shortDesc);
    expect(entry.description.length).toBeGreaterThan((dexMove.shortDesc || '').length);
    expect(entry.properties).toMatchObject({
      type: 'Electric',
      category: 'Special',
      power: 90,
      accuracy: '100%',
      priority: 0,
      target: 'One target',
    });
    expect(typeof entry.properties.pp).toBe('number');

    const morningSunDex = getMove('Morning Sun');
    const morningSun = buildReferenceEntry('move', 'Morning Sun')!;
    expect(morningSun.description).toBe(morningSunDex.desc || morningSunDex.shortDesc);
    expect(morningSun.description.length).toBeGreaterThan(200);
    expect(morningSun.description).toMatch(/2\/3/);
    expect(morningSun.description).toMatch(/1\/4/);

    const statusMove = buildReferenceEntry('move', 'Stealth Rock')!;
    expect(statusMove.properties).toMatchObject({
      type: 'Rock',
      category: 'Status',
      power: '—',
      accuracy: 'always hits',
      target: "The opponent's side",
    });
  });

  it('builds species entries with base stats and base stat total', () => {
    const gyarados = buildReferenceEntry('species', 'Gyarados')!;
    expect(gyarados.id).toBe('species:gyarados');
    expect(gyarados.properties).toMatchObject({
      types: 'Water, Flying',
      hp: 95,
      attack: 125,
      defense: 79,
      specialAttack: 60,
      specialDefense: 100,
      speed: 81,
      baseStatTotal: 540,
    });

    const pikachu = buildReferenceEntry('species', 'Pikachu')!;
    expect(pikachu.properties.hp).toBe(35);
  });

  it('builds ability and item entries from the shared dex', () => {
    const abilityDex = getAbility('Intimidate');
    const ability = buildReferenceEntry('ability', 'Intimidate')!;
    expect(ability.id).toBe('ability:intimidate');
    expect(ability.name).toBe('Intimidate');
    expect(ability.description).toBe(abilityDex.shortDesc || abilityDex.desc);
    expect(ability.description).toMatch(/lowers the Attack of opponents/i);
    expect(typeof ability.properties.effect).toBe('string');

    const itemDex = getItem('Leftovers');
    const item = buildReferenceEntry('item', 'Leftovers')!;
    expect(item.id).toBe('item:leftovers');
    expect(item.name).toBe('Leftovers');
    expect(item.description).toBe(itemDex.shortDesc || itemDex.desc);
    expect(item.description).toMatch(/restores 1\/16/i);
  });

  it('builds status, weather, terrain, screen, hazard, and boost entries', () => {
    const burn = buildReferenceEntry('status', 'brn')!;
    expect(burn.id).toBe('status:brn');
    expect(burn.name).toBe('Burn');
    expect(burn.description).toMatch(/1\/16/);
    expect(burn.properties).toMatchObject({ status: 'brn', residualDamage: 'yes' });
    expect(buildReferenceEntry('status', 'Burn')!.id).toBe('status:brn');
    expect(buildReferenceEntry('status', 'par')!.name).toBe('Paralysis');

    const sun = buildReferenceEntry('weather', 'SunnyDay')!;
    expect(sun.id).toBe('weather:sunnyday');
    expect(sun.name).toBe('Harsh Sunlight');
    expect(sun.description).toMatch(/Fire-type/);
    expect(sun.properties.duration).toBe(5);
    expect(buildReferenceEntry('weather', 'Harsh Sunlight')!.id).toBe('weather:sunnyday');
    expect(buildReferenceEntry('weather', 'RainDance')!.name).toBe('Rain');
    expect(buildReferenceEntry('weather', 'none')).toBeNull();

    const terrain = buildReferenceEntry('terrain', 'Electric Terrain')!;
    expect(terrain.id).toBe('terrain:electricterrain');
    expect(terrain.name).toBe('Electric Terrain');
    expect(terrain.description).toMatch(/Electric-type/);
    expect(terrain.properties.duration).toBe(5);
    expect(buildReferenceEntry('terrain', 'Grassy Terrain')!.properties.duration).toBe(5);

    const reflect = buildReferenceEntry('screen', 'Reflect')!;
    expect(reflect.id).toBe('screen:reflect');
    expect(reflect.name).toBe('Reflect');
    expect(reflect.description).toMatch(/physical moves/i);

    const stealthRock = buildReferenceEntry('hazard', 'Stealth Rock')!;
    expect(stealthRock.id).toBe('hazard:stealthrock');
    expect(stealthRock.name).toBe('Stealth Rock');
    expect(stealthRock.description).toMatch(/switch in/i);
    expect(buildReferenceEntry('hazard', 'Spikes')!.id).toBe('hazard:spikes');

    const attackBoost = buildReferenceEntry('boost', 'atk')!;
    expect(attackBoost.id).toBe('boost:atk');
    expect(attackBoost.name).toBe('Attack');
    expect(attackBoost.description).toMatch(/stage/);
    expect(attackBoost.properties).toMatchObject({
      stat: 'Attack',
      minStage: -6,
      maxStage: 6,
      'stage +1': '1.5×',
      'stage -1': '0.67×',
    });
    expect(buildReferenceEntry('boost', 'nonsense')).toBeNull();
  });

  it('builds type entries whose matchups agree with the shared type chart', () => {
    const chart = getTypeChart();
    const electric = buildReferenceEntry('type', 'Electric')!;
    expect(electric.id).toBe('type:electric');
    expect(electric.name).toBe('Electric');
    const doubles = String(electric.properties.dealsDoubleTo).split(', ');
    for (const type of doubles) expect(chart.Electric![type]).toBe(2);
    const half = String(electric.properties.dealsHalfTo).split(', ');
    for (const type of half) expect(chart.Electric![type]).toBe(0.5);
    const none = String(electric.properties.dealsNoDamageTo).split(', ');
    for (const type of none) expect(chart.Electric![type]).toBe(0);
    const weak = String(electric.properties.weakTo).split(', ');
    for (const type of weak) expect(chart[type]!.Electric).toBe(2);
    expect(doubles).toEqual(expect.arrayContaining(['Water', 'Flying']));
    expect(weak).toEqual(expect.arrayContaining(['Ground']));
    expect(electric.description).toMatch(/super effective against/i);
    expect(getDex().types.get('Electric').name).toBe('Electric');
  });

  it('builds term entries for STAB, Tera, stat stages, hazards-oriented novice terms, etc.', () => {
    const stab = buildReferenceEntry('term', 'stab')!;
    expect(stab.id).toBe('term:stab');
    expect(stab.kind).toBe('term');
    expect(stab.description).toMatch(/50% more damage/);
    const tera = buildReferenceEntry('term', 'tera')!;
    expect(tera.description).toMatch(/Terastal/i);
    expect(tera.description).toMatch(/Monotype/);
    const stages = buildReferenceEntry('term', 'statstages')!;
    expect(stages.description).toMatch(/-6 to \+6|stages range/i);
    expect(buildReferenceEntry('term', 'priority')!.name).toBe('Move Priority');
    expect(buildReferenceEntry('term', 'tailwind')!.description).toMatch(/doubled/i);
    expect(buildReferenceEntry('term', 'trickroom')!.name).toBe('Trick Room');
    expect(buildReferenceEntry('term', 'supereffective')!.name).toBe('Type Effectiveness');
    expect(buildReferenceEntry('term', 'criticalhit')!.name).toBe('Critical Hit');
    const hazards = buildReferenceEntry('term', 'hazards')!;
    expect(hazards.id).toBe('term:hazards');
    expect(hazards.name).toBe('Entry Hazards');
    expect(hazards.description).toMatch(/Stealth Rock/);
    expect(referenceRef('term', 'hazards')!.entryId).toBe('term:hazards');
    const screens = buildReferenceEntry('term', 'screens')!;
    expect(screens.id).toBe('term:screens');
    expect(screens.name).toBe('Screens');
    expect(screens.description).toMatch(/Reflect/);
    expect(referenceRef('term', 'screens')!.entryId).toBe('term:screens');
    expect(buildReferenceEntry('term', 'unknownterm')).toBeNull();
  });

  it('stamps the exact same DataVersion object on every entry (FR-042)', () => {
    const version = getDataVersion();
    const kinds: Array<Parameters<typeof buildReferenceEntry>> = [
      ['move', 'Thunderbolt'],
      ['ability', 'Intimidate'],
      ['item', 'Leftovers'],
      ['type', 'Electric'],
      ['status', 'brn'],
      ['weather', 'sunnyday'],
      ['terrain', 'electricterrain'],
      ['screen', 'reflect'],
      ['hazard', 'stealthrock'],
      ['boost', 'atk'],
      ['term', 'stab'],
      ['species', 'Gyarados'],
    ];
    for (const [kind, id] of kinds) {
      const entry = buildReferenceEntry(kind, id)!;
      expect(entry, `${kind}:${id}`).not.toBeNull();
      expect(entry.dataVersion).toBe(version);
      expect(entry.dataVersion).toEqual({
        pkmnDex: '0.11.3',
        pkmnSim: '0.11.3',
        clientPin: '1926a241109d15260626dbdb1aa3dd6edc976a54',
        generatedAt: '2026-12-17T00:00:00.000Z',
      });
      expect(
        Object.values(entry.properties).every(
          (v) => typeof v === 'string' || typeof v === 'number',
        ),
      ).toBe(true);
    }
  });

  it('resolves card references into unique reference entries (kind and label match)', () => {
    const log = basicBattle(
      [
        '|move|p2a: Gyarados|Thunder Wave|p1a: Pikachu',
        '|-status|p1a: Pikachu|par|[from] move: Thunder Wave',
        '|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados',
        '|-supereffective|p2a: Gyarados',
        '|-damage|p2a: Gyarados|10/100',
        '|-ability|p2a: Gyarados|Intimidate|boost',
        '|-unboost|p1a: Pikachu|atk|1',
        '|-heal|p1a: Pikachu|100/100|[from] item: Leftovers',
        '|upkeep',
      ].join('\n'),
    );
    const result = explainBattle({ log, format: 'gen9monotype' });
    const entriesById = new Map(result.referenceEntries.map((entry) => [entry.id, entry]));
    expect(entriesById.size).toBe(result.referenceEntries.length);
    for (const card of result.cards) {
      for (const ref of card.references) {
        const entry = entriesById.get(ref.entryId);
        expect(entry, `${card.id} -> ${ref.entryId}`).toBeDefined();
        expect(entry!.kind).toBe(ref.kind);
        expect(entry!.name).toBe(ref.label);
        expect(entry!.dataVersion).toBe(getDataVersion());
      }
    }
    const entryIds = result.referenceEntries.map((entry) => entry.id);
    expect(entryIds).toEqual(
      expect.arrayContaining([
        'move:thunderwave',
        'move:thunderbolt',
        'type:electric',
        'status:par',
        'ability:intimidate',
        'boost:atk',
        'item:leftovers',
      ]),
    );
    const deduped = buildReferenceEntries([
      { kind: 'move', entryId: 'move:thunderbolt', label: 'Thunderbolt' },
      { kind: 'move', entryId: 'move:thunderbolt', label: 'Thunderbolt' },
      { kind: 'type', entryId: 'type:electric', label: 'Electric' },
    ]);
    expect(deduped.map((entry) => entry.id)).toEqual(['move:thunderbolt', 'type:electric']);
    expect(getReferenceEntryById('move:thunderbolt')!.name).toBe('Thunderbolt');
    expect(getReferenceEntryById('bogus')).toBeNull();
    expect(referenceRef('move', 'Thunderbolt')).toEqual({
      kind: 'move',
      entryId: 'move:thunderbolt',
      label: 'Thunderbolt',
    });
    expect(referenceRef('move', 'Definitely Not A Move')).toBeNull();
  });
});
