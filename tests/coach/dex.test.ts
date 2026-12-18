import { describe, expect, it } from 'vitest';

import {
  formatLabel,
  getAbility,
  getDataVersion,
  getDex,
  getFormat,
  getGameFormat,
  getItem,
  getMove,
  getSpecies,
  getSpeciesFlavorGenerations,
  getTypeChart,
  isTeraAllowedInFormat,
  listGameFormats,
  previewValidateTeam,
} from '../../coach/src/dex';

const VALID_TEAM = [
  'Pikachu @ Light Ball',
  'Ability: Static',
  'Tera Type: Electric',
  'EVs: 252 SpA / 4 SpD / 252 Spe',
  'Timid Nature',
  '- Thunderbolt',
  '- Quick Attack',
  '- Protect',
  '- Thunder Wave',
].join('\n');

describe('shared dex wrapper', () => {
  it('exposes game data lookups from the pinned dex', () => {
    const dex = getDex();
    expect(dex.gen).toBe(9);
    expect(getSpecies('Pikachu').name).toBe('Pikachu');
    expect(getSpecies('pikachu').types).toEqual(['Electric']);

    const thunderbolt = getMove('Thunderbolt');
    expect(thunderbolt.name).toBe('Thunderbolt');
    expect(thunderbolt.type).toBe('Electric');
    expect(thunderbolt.category).toBe('Special');
    expect(thunderbolt.basePower).toBe(90);

    expect(getAbility('Levitate').name).toBe('Levitate');
    expect(getAbility('Levitate').shortDesc.toLowerCase()).toContain('ground');
    expect(getItem('Leftovers').name).toBe('Leftovers');
  });

  it('returns shared-dex Pokédex flavor entries grouped by generation with form filtering', () => {
    const wooperPaldea = getSpeciesFlavorGenerations('Wooper-Paldea');
    expect(wooperPaldea.map((group) => group.generation)).toEqual([9]);
    expect(wooperPaldea[0]!.entries).toEqual([
      'A transparent mucous membrane covers its body. Touching it bare-handed will cause a tingling numbness.',
      'When it walks around on land, it coats its body with a slimy, poisonous film.',
    ]);
    expect(wooperPaldea.flatMap((group) => group.entries).join(' ')).not.toMatch(/cold water|mud/i);

    const wooper = getSpeciesFlavorGenerations('Wooper');
    expect(wooper.map((group) => group.generation)).toEqual(
      expect.arrayContaining([2, 3, 4, 5, 6, 8, 9]),
    );
    expect(new Set(wooper.flatMap((group) => group.entries)).size).toBeGreaterThan(8);

    const gyarados = getSpeciesFlavorGenerations('Gyarados');
    expect(gyarados.length).toBeGreaterThan(5);
    for (const group of gyarados) {
      for (const text of group.entries) {
        expect(text.length).toBeGreaterThan(0);
        expect(text).not.toMatch(/[\f\r\n\u00ad\uFFFD]/);
      }
    }
    expect(getSpeciesFlavorGenerations('Notamon')).toEqual([]);
  });

  it('returns the pinned gen9monotype format definition', () => {
    const format = getFormat('gen9monotype');
    expect(format.id).toBe('gen9monotype');
    expect(format.name).toBe('[Gen 9] Monotype');
    expect(format.ruleset).toContain('Same Type Clause');
  });

  it('lists Showdown formats across generations and modes for team building and battling', () => {
    const formats = listGameFormats();
    const ids = formats.map((format) => format.id);
    expect(ids).toEqual(
      expect.arrayContaining([
        'gen9monotype',
        'gen9ou',
        'gen9uu',
        'gen9nationaldex',
        'gen9randombattle',
        'gen9doublesou',
        'gen9vgc2025regi',
        'gen9bssfactory',
        'gen9freeforall',
        'gen8ou',
        'gen1ou',
      ]),
    );
    expect(formats.length).toBeGreaterThan(100);
    expect(getGameFormat('gen9monotype')).toMatchObject({
      teamMode: 'team',
      isMonotype: true,
      generation: 9,
      category: 'Singles',
      isTeambuilderFormat: true,
    });
    expect(getGameFormat('gen9ou')).toMatchObject({
      teamMode: 'team',
      isMonotype: false,
      label: 'OU',
    });
    expect(getGameFormat('gen9randombattle')).toMatchObject({
      teamMode: 'random',
      category: 'Randomized Metas',
      isTeambuilderFormat: false,
    });
    expect(getGameFormat('gen9bssfactory')).toMatchObject({ teamMode: 'random' });
    expect(getGameFormat('gen9doublesou')).toMatchObject({
      gameType: 'doubles',
      category: 'Doubles',
      isTeambuilderFormat: true,
    });
    expect(getGameFormat('gen8ou')).toMatchObject({
      generation: 8,
      label: '[Gen 8] OU',
      isTeambuilderFormat: true,
    });
    expect(getGameFormat('gen91v1')).toMatchObject({ generation: 9, label: '1v1' });
    expect(getGameFormat('gen92v2doubles')).toMatchObject({
      generation: 9,
      label: '2v2 Doubles',
    });
    expect(getGameFormat('gen11v1')).toMatchObject({ generation: 1, label: '[Gen 1] 1v1' });
    expect(getGameFormat('gen9customgame')?.isTeambuilderFormat).toBe(false);
    expect(getGameFormat('not-a-format')).toBeNull();
    expect(formatLabel('gen9monotype')).toBe('Gen 9 Monotype');
    expect(formatLabel('gen9ou')).toBe('OU');
    expect(getGameFormat('gen9monotype')?.teraAllowed).toBe(false);
    expect(getGameFormat('gen9ou')?.teraAllowed).toBe(true);
    expect(isTeraAllowedInFormat('gen9monotype')).toBe(false);
    expect(isTeraAllowedInFormat('gen9nationaldex')).toBe(false);
    expect(isTeraAllowedInFormat('gen9ou')).toBe(true);
    expect(isTeraAllowedInFormat('not-a-format')).toBe(false);
  });

  it('returns the type chart multipliers from dex data', () => {
    const chart = getTypeChart();
    expect(chart.Fire?.Grass).toBe(2);
    expect(chart.Water?.Fire).toBe(2);
    expect(chart.Fire?.Water).toBe(0.5);
    expect(chart.Normal?.Ghost).toBe(0);
    expect(chart.Electric?.Water).toBe(2);
    expect(chart.Grass?.Water).toBe(2);
  });

  it('returns one canonical data version object', () => {
    const version = getDataVersion();
    expect(version).toEqual({
      pkmnDex: '0.11.3',
      pkmnSim: '0.11.3',
      clientPin: '1926a241109d15260626dbdb1aa3dd6edc976a54',
      generatedAt: expect.stringMatching(/^\d{4}-\d{2}-\d{2}T/),
    });
    expect(getDataVersion()).toBe(version);
  });

  it('previews team validity locally and labels it as local-preview only', () => {
    const accepted = previewValidateTeam(VALID_TEAM, 'gen9monotype');
    expect(accepted.verdict).toBe('accepted');
    expect(accepted.source).toBe('local-preview');
    expect(accepted.messages).toEqual([]);
    expect(accepted.checkedAt).toMatch(/^\d{4}-\d{2}-\d{2}T/);

    const rejected = previewValidateTeam(
      'Notamon @ Leftovers\nAbility: Static\n- Fake Move',
      'gen9monotype',
    );
    expect(rejected.verdict).toBe('rejected');
    expect(rejected.source).toBe('local-preview');
    expect(rejected.messages.length).toBeGreaterThan(0);

    const ouPreview = previewValidateTeam(VALID_TEAM, 'gen9ou');
    expect(ouPreview.verdict).toBe('accepted');
    expect(ouPreview.source).toBe('local-preview');
    const randomPreview = previewValidateTeam(VALID_TEAM, 'gen9randombattle');
    expect(randomPreview.verdict).toBe('rejected');
    expect(randomPreview.messages.join(' ')).toMatch(/generated teams/i);
    const unknownPreview = previewValidateTeam(VALID_TEAM, 'not-a-format');
    expect(unknownPreview.verdict).toBe('rejected');
  });
});
