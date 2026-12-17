import { describe, expect, it } from 'vitest';

import {
  getAbility,
  getDataVersion,
  getDex,
  getFormat,
  getItem,
  getMove,
  getSpecies,
  getTypeChart,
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

  it('returns the pinned gen9monotype format definition', () => {
    const format = getFormat('gen9monotype');
    expect(format.id).toBe('gen9monotype');
    expect(format.name).toBe('[Gen 9] Monotype');
    expect(format.ruleset).toContain('Same Type Clause');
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
  });
});
