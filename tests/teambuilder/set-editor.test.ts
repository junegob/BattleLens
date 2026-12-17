import { describe, expect, it } from 'vitest';

import {
  STAT_ORDER,
  computeDerivedStats,
  createDefaultEvs,
  createDefaultIvs,
  createSetForSpecies,
  getNatureEffect,
  getNatureNames,
  updateEv,
  updateIv,
  updateLevel,
  updateNature,
  validateSetLimits,
  type PokemonSet,
} from '../../teambuilder/src/set-editor';

const ALL_NATURES = [
  'Hardy',
  'Lonely',
  'Brave',
  'Adamant',
  'Naughty',
  'Bold',
  'Docile',
  'Relaxed',
  'Impish',
  'Lax',
  'Timid',
  'Hasty',
  'Serious',
  'Jolly',
  'Naive',
  'Modest',
  'Mild',
  'Quiet',
  'Bashful',
  'Rash',
  'Calm',
  'Gentle',
  'Sassy',
  'Careful',
  'Quirky',
];

describe('set editor model (T056, FR-030-FR-032)', () => {
  it('exposes the 25 natures and stat order from the shared dex', () => {
    expect(STAT_ORDER).toEqual(['hp', 'atk', 'def', 'spa', 'spd', 'spe']);
    const natures = getNatureNames();
    expect(natures).toHaveLength(25);
    expect(new Set(natures).size).toBe(25);
    for (const nature of ALL_NATURES) {
      expect(natures, `missing nature ${nature}`).toContain(nature);
    }
    expect(getNatureEffect('Adamant')).toEqual({ plus: 'atk', minus: 'spa' });
    expect(getNatureEffect('Timid')).toEqual({ plus: 'spe', minus: 'atk' });
    expect(getNatureEffect('Serious')).toEqual({ plus: null, minus: null });
    expect(getNatureEffect('NotANature')).toBeNull();
  });

  it('creates a complete default set with level 100 and legal ability', () => {
    const set = createSetForSpecies('Pikachu', 'Electric');
    expect(set.species).toBe('Pikachu');
    expect(set.nickname).toBe('');
    expect(set.gender).toBe('');
    expect(set.shiny).toBe(false);
    expect(set.level).toBe(100);
    expect(set.teraType).toBeNull();
    expect(['Static', 'Lightning Rod']).toContain(set.ability);
    expect(set.item).toBe('');
    expect(set.moves).toEqual([]);
    expect(set.nature).toBe('Serious');
    expect(set.evs).toEqual({ hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 });
    expect(set.ivs).toEqual({ hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 });
    expect(set.derivedStats).toEqual({
      hp: 211,
      atk: 146,
      def: 116,
      spa: 136,
      spd: 136,
      spe: 216,
    });
    expect(createDefaultEvs()).toEqual({ hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 });
    expect(createDefaultIvs()).toEqual({ hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 });
  });

  it('computes derived stats from base stats, level, nature, IVs, and EVs', () => {
    const pikachu = createSetForSpecies('Pikachu', 'Electric');
    // Serious, level 100, 31 IVs, 0 EVs.
    expect(computeDerivedStats(pikachu)).toEqual({
      hp: 211,
      atk: 146,
      def: 116,
      spa: 136,
      spd: 136,
      spe: 216,
    });

    const adamant = computeDerivedStats({
      ...pikachu,
      nature: 'Adamant',
      evs: { hp: 0, atk: 252, def: 0, spa: 0, spd: 4, spe: 252 },
      ivs: createDefaultIvs(),
    });
    expect(adamant).toEqual({ hp: 211, atk: 229, def: 116, spa: 122, spd: 137, spe: 279 });

    const timidZeroAtk = computeDerivedStats({
      ...pikachu,
      nature: 'Timid',
      evs: { hp: 0, atk: 0, def: 0, spa: 252, spd: 4, spe: 252 },
      ivs: { ...createDefaultIvs(), atk: 0 },
    });
    expect(timidZeroAtk.atk).toBe(103);
    expect(timidZeroAtk.spa).toBe(199);
    expect(timidZeroAtk.spe).toBe(306);

    const level50 = computeDerivedStats({ ...pikachu, level: 50 });
    expect(level50.hp).toBe(110);
    expect(level50.atk).toBe(75);

    const shedinja = createSetForSpecies('Shedinja', 'Bug');
    expect(computeDerivedStats({ ...shedinja, level: 100 }).hp).toBe(1);
  });

  it('enforces 0-252 per EV and 510 total EVs', () => {
    const base = createSetForSpecies('Pikachu', 'Electric');

    const overStat = updateEv(base, 'atk', 300);
    expect(overStat.set.evs.atk).toBe(252);
    expect(overStat.error).toMatch(/252/);
    expect(overStat.set.derivedStats.atk).toBeGreaterThan(base.derivedStats.atk);

    const negative = updateEv(base, 'atk', -5);
    expect(negative.set.evs.atk).toBe(0);
    expect(negative.error).toMatch(/0/);

    const nearCap: PokemonSet = {
      ...base,
      evs: { hp: 252, atk: 252, def: 0, spa: 0, spd: 0, spe: 0 },
    };
    const overTotal = updateEv(nearCap, 'def', 10);
    expect(overTotal.error).toMatch(/510/);
    expect(overTotal.set.evs.def).toBe(6);
    const total = STAT_ORDER.reduce((sum, stat) => sum + overTotal.set.evs[stat], 0);
    expect(total).toBe(510);

    const valid = updateEv(updateEv(base, 'hp', 252).set, 'atk', 252);
    expect(valid.error).toBeNull();
    expect(validateSetLimits(valid.set).errors).toEqual([]);
  });

  it('enforces IV bounds 0-31 and reports violations', () => {
    const base = createSetForSpecies('Pikachu', 'Electric');
    const high = updateIv(base, 'atk', 40);
    expect(high.set.ivs.atk).toBe(31);
    expect(high.error).toMatch(/31/);

    const low = updateIv(base, 'spa', -1);
    expect(low.set.ivs.spa).toBe(0);
    expect(low.error).toMatch(/0/);

    const zeroAtk = updateIv(base, 'atk', 0);
    expect(zeroAtk.error).toBeNull();
    expect(zeroAtk.set.ivs.atk).toBe(0);
    expect(zeroAtk.set.derivedStats.atk).toBeLessThan(base.derivedStats.atk);
  });

  it('updates natures (all 25), level, and recomputes derived stats', () => {
    const base = createSetForSpecies('Pikachu', 'Electric');
    for (const nature of ALL_NATURES) {
      const updated = updateNature(base, nature);
      expect(updated.error).toBeNull();
      expect(updated.set.nature).toBe(nature);
    }
    const invalidNature = updateNature(base, 'Bogus');
    expect(invalidNature.error).toMatch(/nature/i);
    expect(invalidNature.set.nature).toBe(base.nature);

    const leveled = updateLevel(base, 50);
    expect(leveled.error).toBeNull();
    expect(leveled.set.level).toBe(50);
    expect(leveled.set.derivedStats.hp).toBe(110);

    const badLevel = updateLevel(base, 101);
    expect(badLevel.error).toMatch(/level/i);
    expect(badLevel.set.level).toBe(base.level);
  });

  it('validates all set limits and flags invalid values', () => {
    const base = createSetForSpecies('Pikachu', 'Electric');
    expect(validateSetLimits(base).errors).toEqual([]);

    const invalid: PokemonSet = {
      ...base,
      level: 0,
      nature: 'Bogus',
      moves: ['Thunderbolt', 'Quick Attack', 'Protect', 'Thunder Wave', 'Surf'],
      evs: { hp: 300, atk: 252, def: 252, spa: 0, spd: 0, spe: 0 },
      ivs: { hp: 31, atk: 40, def: 31, spa: 31, spd: 31, spe: 31 },
    };
    const errors = validateSetLimits(invalid).errors.join('\n');
    expect(errors).toMatch(/level/i);
    expect(errors).toMatch(/nature/i);
    expect(errors).toMatch(/move/i);
    expect(errors).toMatch(/252/);
    expect(errors).toMatch(/510/);
    expect(errors).toMatch(/31/);
  });
});
