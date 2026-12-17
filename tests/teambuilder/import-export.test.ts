import { readFileSync, readdirSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  parseShowdownTeam,
  serializeShowdownTeam,
  type PokemonSet,
  type Stat,
} from '../../teambuilder/src/teams';

const FIXTURES_DIR = resolve('tests/fixtures/teams');
const GOLDEN_DIR = join(FIXTURES_DIR, 'golden');
const STATS: Stat[] = ['hp', 'atk', 'def', 'spa', 'spd', 'spe'];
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

const fixtureFiles = readdirSync(FIXTURES_DIR)
  .filter((name) => name.endsWith('.txt'))
  .sort();

function semantic(sets: PokemonSet[]) {
  return sets.map((set) => ({
    species: set.species,
    nickname: set.nickname,
    gender: set.gender,
    shiny: set.shiny,
    level: set.level,
    teraType: set.teraType,
    ability: set.ability,
    item: set.item,
    moves: [...set.moves],
    nature: set.nature,
    evs: { ...set.evs },
    ivs: { ...set.ivs },
    derivedStats: { ...set.derivedStats },
  }));
}

describe('team fixture corpus (T054, FR-035, SC-005)', () => {
  it('contains at least 30 fixtures spanning all 18 types with provenance README', () => {
    expect(fixtureFiles.length).toBeGreaterThanOrEqual(30);
    const typesRepresented = new Set(
      fixtureFiles
        .filter((file) => file !== 'edge-illegal.txt')
        .map((file) => {
          const prefix = file.split('-')[0] ?? '';
          return prefix.charAt(0).toUpperCase() + prefix.slice(1);
        }),
    );
    for (const type of ALL_TYPES) {
      expect(typesRepresented.has(type), `missing fixtures for ${type}`).toBe(true);
    }
    const readme = readFileSync(join(FIXTURES_DIR, 'README.md'), 'utf8');
    expect(readme).toContain('1926a241109d15260626dbdb1aa3dd6edc976a54');
    expect(readme).toContain('@pkmn/dex');
    expect(readme).toContain('@pkmn/sim');
    expect(readme).toContain('edge-illegal.txt');
    for (const file of fixtureFiles) {
      expect(readme).toContain(file);
    }
  });

  it('golden outputs exist and are canonical (idempotent) upstream output', () => {
    const goldenFiles = readdirSync(GOLDEN_DIR)
      .filter((name) => name.endsWith('.txt'))
      .sort();
    expect(goldenFiles).toEqual(fixtureFiles);
    for (const file of fixtureFiles) {
      const golden = readFileSync(join(GOLDEN_DIR, file), 'utf8');
      const reserialized = serializeShowdownTeam(parseShowdownTeam(golden));
      expect(reserialized, `golden not canonical for ${file}`).toBe(golden);
    }
  });
});

describe('Showdown team text import/export (T055, FR-035, contracts/team-format.md)', () => {
  it.each(fixtureFiles)('round-trips %s losslessly to canonical upstream bytes', (file) => {
    const text = readFileSync(join(FIXTURES_DIR, file), 'utf8');
    const golden = readFileSync(join(GOLDEN_DIR, file), 'utf8');

    const parsed = parseShowdownTeam(text);
    expect(parsed.length).toBeGreaterThan(0);
    for (const set of parsed) {
      expect(set.level).toBeGreaterThanOrEqual(1);
      expect(set.nature.length).toBeGreaterThan(0);
      expect(set.moves.length).toBeLessThanOrEqual(4);
      expect(set.moves.every((move) => move.length > 0)).toBe(true);
      for (const stat of STATS) {
        expect(set.evs[stat], `${file} ${set.species} EV ${stat}`).toBeGreaterThanOrEqual(0);
        expect(set.evs[stat], `${file} ${set.species} EV ${stat}`).toBeLessThanOrEqual(252);
        expect(set.ivs[stat], `${file} ${set.species} IV ${stat}`).toBeGreaterThanOrEqual(0);
        expect(set.ivs[stat], `${file} ${set.species} IV ${stat}`).toBeLessThanOrEqual(31);
        expect(Number.isInteger(set.derivedStats[stat])).toBe(true);
      }
      const totalEvs = STATS.reduce((sum, stat) => sum + set.evs[stat], 0);
      if (file !== 'edge-illegal.txt') {
        expect(totalEvs).toBeLessThanOrEqual(510);
      }
    }

    const exported = serializeShowdownTeam(parsed);
    expect(exported, `serialize(parse(text)) must byte-equal canonical upstream for ${file}`).toBe(
      golden,
    );

    const reparsed = parseShowdownTeam(exported);
    expect(semantic(reparsed), `parse(serialize(t)) must equal t for ${file}`).toEqual(
      semantic(parsed),
    );
  });

  it('preserves additional Showdown export fields losslessly', () => {
    const text = [
      'Snorlax @ Leftovers',
      'Ability: Thick Fat',
      'Happiness: 0',
      'Pokeball: Heavy Ball',
      'EVs: 252 HP / 4 Atk / 252 SpD',
      'Careful Nature',
      '- Body Slam',
      '- Rest',
      '',
    ].join('\n');
    const parsed = parseShowdownTeam(text);
    expect(parsed).toHaveLength(1);
    expect(parsed[0]).toMatchObject({
      species: 'Snorlax',
      ability: 'Thick Fat',
      item: 'Leftovers',
      happiness: 0,
      pokeball: 'Heavy Ball',
    });
    const exported = serializeShowdownTeam(parsed);
    expect(exported).toContain('Happiness: 0');
    expect(exported).toContain('Pokeball: Heavy Ball');
    expect(parseShowdownTeam(exported)[0]).toMatchObject({
      species: 'Snorlax',
      happiness: 0,
      pokeball: 'Heavy Ball',
    });
  });

  it('handles empty input and preserves all editor fields', () => {
    expect(parseShowdownTeam('')).toEqual([]);
    expect(serializeShowdownTeam([])).toBe('');

    const text = [
      'Sparky (Pikachu) (M) @ Light Ball',
      'Ability: Lightning Rod',
      'Tera Type: Ice',
      'EVs: 4 HP / 252 SpA / 252 Spe',
      'IVs: 0 Atk / 30 SpD',
      'Timid Nature',
      'Shiny: Yes',
      'Level: 99',
      '- Thunderbolt',
      '- Quick Attack',
      '',
    ].join('\n');
    const [set] = parseShowdownTeam(text);
    expect(set).toBeTruthy();
    expect(set).toMatchObject({
      species: 'Pikachu',
      nickname: 'Sparky',
      gender: 'M',
      shiny: true,
      level: 99,
      teraType: 'Ice',
      ability: 'Lightning Rod',
      item: 'Light Ball',
      moves: ['Thunderbolt', 'Quick Attack'],
      nature: 'Timid',
    });
    expect(set!.evs).toEqual({ hp: 4, atk: 0, def: 0, spa: 252, spd: 0, spe: 252 });
    expect(set!.ivs).toEqual({ hp: 31, atk: 0, def: 31, spa: 31, spd: 30, spe: 31 });
    expect(serializeShowdownTeam([set!])).toContain('Sparky (Pikachu) (M) @ Light Ball');
    expect(serializeShowdownTeam([set!])).toContain('Level: 99');
    expect(serializeShowdownTeam([set!])).toContain('Shiny: Yes');
    expect(serializeShowdownTeam([set!])).toContain('Tera Type: Ice');
  });
});
