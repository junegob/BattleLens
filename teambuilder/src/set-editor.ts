// Set editor model and stat calculations (FR-030-FR-032).
// All game data (base stats, natures, legal abilities) comes from the shared coach dex.

import { getDex, getSpecies } from '@showdown-enhanced/coach/dex';
import type { PokemonSet, Stat } from './types';

export type { PokemonSet, Stat } from './types';

export const STAT_ORDER: readonly Stat[] = Object.freeze(['hp', 'atk', 'def', 'spa', 'spd', 'spe']);

export const STAT_LABELS: Record<Stat, string> = Object.freeze({
  hp: 'HP',
  atk: 'Atk',
  def: 'Def',
  spa: 'SpA',
  spd: 'SpD',
  spe: 'Spe',
});

export const DEFAULT_LEVEL = 100;
export const MAX_STAT_EVS = 252;
export const MAX_TOTAL_EVS = 508;

export interface NatureEffect {
  plus: Exclude<Stat, 'hp'> | null;
  minus: Exclude<Stat, 'hp'> | null;
}

export function getNatureNames(): string[] {
  return getDex()
    .natures.all()
    .filter((nature) => nature.exists)
    .map((nature) => nature.name);
}

export function getNatureEffect(name: string): NatureEffect | null {
  const nature = getDex().natures.get(name);
  if (!nature.exists) return null;
  const plus = nature.plus ? (nature.plus as Exclude<Stat, 'hp'>) : null;
  const minus = nature.minus ? (nature.minus as Exclude<Stat, 'hp'>) : null;
  return { plus, minus };
}

export function createDefaultEvs(): Record<Stat, number> {
  return { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
}

export function createDefaultIvs(): Record<Stat, number> {
  return { hp: 31, atk: 31, def: 31, spa: 31, spd: 31, spe: 31 };
}

export function getLegalAbilitiesForSpecies(speciesName: string): string[] {
  const species = getSpecies(speciesName);
  if (!species.exists) return [];
  const abilities = Object.values(
    species.abilities as unknown as Record<string, string | undefined>,
  );
  const result: string[] = [];
  for (const ability of abilities) {
    if (!ability) continue;
    if (getDex().abilities.get(ability).exists && !result.includes(ability)) {
      result.push(ability);
    }
  }
  return result;
}

export function computeDerivedStats(
  set: Pick<PokemonSet, 'species' | 'level' | 'nature' | 'evs' | 'ivs'>,
): Record<Stat, number> {
  const species = getSpecies(set.species);
  const baseStats = species.exists
    ? species.baseStats
    : { hp: 0, atk: 0, def: 0, spa: 0, spd: 0, spe: 0 };
  const level = Number.isFinite(set.level) && set.level > 0 ? Math.trunc(set.level) : DEFAULT_LEVEL;
  const nature = getNatureEffect(set.nature) ?? { plus: null, minus: null };

  const derived = {} as Record<Stat, number>;
  for (const stat of STAT_ORDER) {
    const base = baseStats[stat];
    const iv = Number.isFinite(set.ivs?.[stat]) ? set.ivs[stat] : 31;
    const ev = Number.isFinite(set.evs?.[stat]) ? set.evs[stat] : 0;
    const raw = Math.floor(((2 * base + iv + Math.floor(ev / 4)) * level) / 100);
    if (stat === 'hp') {
      if (species.id === 'shedinja') {
        derived.hp = 1;
      } else {
        derived.hp = raw + level + 10;
      }
    } else {
      let value = raw + 5;
      if (nature.plus === stat) value = Math.floor(value * 1.1);
      if (nature.minus === stat) value = Math.floor(value * 0.9);
      derived[stat] = value;
    }
  }
  return derived;
}

export function recalculateSet(set: PokemonSet): PokemonSet {
  return { ...set, derivedStats: computeDerivedStats(set) };
}

export function createSetForSpecies(speciesName: string, _sharedType?: string): PokemonSet {
  const species = getSpecies(speciesName);
  const canonicalSpecies = species.exists ? species.name : speciesName;
  const abilities = getLegalAbilitiesForSpecies(canonicalSpecies);
  const base: PokemonSet = {
    species: canonicalSpecies,
    nickname: '',
    gender: '',
    shiny: false,
    level: DEFAULT_LEVEL,
    teraType: null,
    ability: abilities[0] ?? '',
    item: '',
    moves: [],
    nature: 'Serious',
    evs: createDefaultEvs(),
    ivs: createDefaultIvs(),
    derivedStats: createDefaultEvs(),
  };
  return recalculateSet(base);
}

export interface SetUpdateResult {
  set: PokemonSet;
  error: string | null;
}

export interface SetLimitValidation {
  errors: string[];
  valid: boolean;
}

export function validateSetLimits(set: PokemonSet): SetLimitValidation {
  const errors: string[] = [];
  if (!set.species || !getSpecies(set.species).exists) {
    errors.push('Species is required and must exist in the shared dex.');
  }
  if (!Number.isInteger(set.level) || set.level < 1 || set.level > 100) {
    errors.push('Level must be an integer between 1 and 100.');
  }
  if (!getNatureNames().includes(set.nature)) {
    errors.push('Nature must be one of the 25 standard natures.');
  }
  if (!Array.isArray(set.moves) || set.moves.length > 4) {
    errors.push('A set can have at most 4 moves.');
  } else if (set.moves.some((move) => typeof move !== 'string' || move.trim() === '')) {
    errors.push('Moves cannot be empty.');
  }
  if (!['', 'M', 'F', 'N'].includes(set.gender)) {
    errors.push('Gender must be M, F, N, or empty.');
  }

  let totalEvs = 0;
  for (const stat of STAT_ORDER) {
    const ev = set.evs?.[stat];
    if (!Number.isInteger(ev) || (ev as number) < 0) {
      errors.push(`EVs for ${STAT_LABELS[stat]} must be at least 0.`);
    } else if ((ev as number) > MAX_STAT_EVS) {
      errors.push(`EVs for ${STAT_LABELS[stat]} must not exceed ${MAX_STAT_EVS}.`);
    }
    if (Number.isFinite(ev)) totalEvs += Math.max(0, ev as number);
    const iv = set.ivs?.[stat];
    if (!Number.isInteger(iv) || (iv as number) < 0 || (iv as number) > 31) {
      errors.push(`IVs for ${STAT_LABELS[stat]} must be between 0 and 31.`);
    }
  }
  if (totalEvs > MAX_TOTAL_EVS) {
    errors.push(`Total EVs cannot exceed ${MAX_TOTAL_EVS}.`);
  }
  return { errors, valid: errors.length === 0 };
}

function parseInteger(value: number | string): number | null {
  if (typeof value === 'number') {
    return Number.isFinite(value) ? Math.trunc(value) : null;
  }
  if (typeof value !== 'string' || value.trim() === '') return null;
  const parsed = Number.parseInt(value, 10);
  return Number.isFinite(parsed) ? parsed : null;
}

export function updateEv(set: PokemonSet, stat: Stat, input: number | string): SetUpdateResult {
  let value = parseInteger(input);
  let error: string | null = null;
  if (value === null) {
    value = 0;
    error = `EVs must be a number between 0 and ${MAX_STAT_EVS}.`;
  }
  if (value < 0) {
    value = 0;
    error = 'EVs cannot be below 0.';
  } else if (value > MAX_STAT_EVS) {
    value = MAX_STAT_EVS;
    error = `EVs for a single stat cannot exceed ${MAX_STAT_EVS} (adjusted to ${MAX_STAT_EVS}).`;
  }

  const others = STAT_ORDER.filter((other) => other !== stat).reduce((sum, other) => {
    const raw = Number(set.evs?.[other]) || 0;
    return sum + Math.max(0, Math.min(MAX_STAT_EVS, Math.trunc(raw)));
  }, 0);
  const remaining = Math.max(0, MAX_TOTAL_EVS - others);
  if (value > remaining) {
    value = remaining;
    error = `Total EVs cannot exceed ${MAX_TOTAL_EVS} (adjusted to ${remaining}).`;
  }

  const evs = { ...set.evs, [stat]: value };
  const next = recalculateSet({ ...set, evs });
  return { set: next, error };
}

export function updateIv(set: PokemonSet, stat: Stat, input: number | string): SetUpdateResult {
  let value = parseInteger(input);
  let error: string | null = null;
  if (value === null) {
    value = 31;
    error = 'IVs must be a number between 0 and 31.';
  }
  if (value < 0) {
    value = 0;
    error = 'IVs cannot be below 0.';
  } else if (value > 31) {
    value = 31;
    error = 'IVs must not exceed 31 (adjusted to 31).';
  }
  const ivs = { ...set.ivs, [stat]: value };
  const next = recalculateSet({ ...set, ivs });
  return { set: next, error };
}

export function updateNature(set: PokemonSet, nature: string): SetUpdateResult {
  const canonical = getDex().natures.get(nature);
  if (!canonical.exists) {
    return { set, error: `Unknown nature "${nature}"; choose one of the 25 natures.` };
  }
  return { set: recalculateSet({ ...set, nature: canonical.name }), error: null };
}

export function updateLevel(set: PokemonSet, input: number | string): SetUpdateResult {
  const value = parseInteger(input);
  if (value === null || value < 1 || value > 100) {
    return { set, error: 'Level must be an integer between 1 and 100.' };
  }
  return { set: recalculateSet({ ...set, level: value }), error: null };
}
