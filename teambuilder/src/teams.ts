// Lossless Showdown team text import/export (T060, FR-035, contracts/team-format.md).
// Parsing and serialization are delegated to the unmodified vendored upstream client module.

import { getSpecies } from '@showdown-enhanced/coach/dex';
import { Teams as UpstreamTeams } from '../vendor/battle-teams.ts';
import {
  STAT_ORDER,
  computeDerivedStats,
  createDefaultEvs,
  createDefaultIvs,
  getNatureNames,
} from './set-editor';
import type { PokemonSet, Stat } from './types';

export type { PokemonSet, Stat, Team } from './types';

interface UpstreamSet {
  name?: string;
  species: string;
  item?: string;
  ability?: string;
  moves?: string[];
  nature?: string;
  gender?: string;
  evs?: Partial<Record<Stat, number>>;
  ivs?: Partial<Record<Stat, number>>;
  level?: number;
  shiny?: boolean;
  teraType?: string;
  happiness?: number;
  pokeball?: string;
  hpType?: string;
  dynamaxLevel?: number;
  gigantamax?: boolean;
}

function toNumber(value: unknown, fallback: number): number {
  const parsed = typeof value === 'number' ? value : Number(value);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function normalizeParsedSet(raw: UpstreamSet): PokemonSet {
  const speciesInfo = getSpecies(raw.species ?? '');
  const species = speciesInfo.exists ? speciesInfo.name : (raw.species ?? '');
  const evs = createDefaultEvs();
  for (const stat of STAT_ORDER) {
    evs[stat] = toNumber(raw.evs?.[stat], 0);
  }
  const ivs = createDefaultIvs();
  if (raw.ivs) {
    for (const stat of STAT_ORDER) {
      ivs[stat] = toNumber(raw.ivs[stat], 31);
    }
  }
  const legalNatures = getNatureNames();
  const rawNature = raw.nature ? String(raw.nature) : '';
  const canonicalNature = legalNatures.find(
    (nature) => nature.toLowerCase() === rawNature.toLowerCase(),
  );
  const nature = canonicalNature ?? 'Serious';
  const gender = raw.gender === 'M' || raw.gender === 'F' || raw.gender === 'N' ? raw.gender : '';
  const nickname = raw.name && raw.name !== species ? raw.name : '';
  const level = raw.level !== undefined ? toNumber(raw.level, 100) : 100;
  const moves = (raw.moves ?? []).filter(
    (move): move is string => typeof move === 'string' && move.trim().length > 0,
  );

  const set: PokemonSet = {
    species,
    nickname,
    gender,
    shiny: Boolean(raw.shiny),
    level,
    teraType: raw.teraType ? String(raw.teraType) : null,
    ability: raw.ability ? String(raw.ability) : '',
    item: raw.item ? String(raw.item) : '',
    moves,
    nature,
    evs,
    ivs,
    derivedStats: createDefaultEvs(),
  };
  if (typeof raw.happiness === 'number' && Number.isFinite(raw.happiness)) {
    set.happiness = raw.happiness;
  }
  if (typeof raw.pokeball === 'string' && raw.pokeball.trim().length > 0) {
    set.pokeball = raw.pokeball;
  }
  if (typeof raw.hpType === 'string' && raw.hpType.trim().length > 0) {
    set.hpType = raw.hpType;
  }
  if (typeof raw.dynamaxLevel === 'number' && Number.isFinite(raw.dynamaxLevel)) {
    set.dynamaxLevel = raw.dynamaxLevel;
  }
  if (raw.gigantamax === true) {
    set.gigantamax = true;
  }
  set.derivedStats = computeDerivedStats(set);
  return set;
}

export function parseShowdownTeam(text: string): PokemonSet[] {
  if (typeof text !== 'string' || text.trim() === '') return [];
  const rawSets = UpstreamTeams.import(text) as unknown as UpstreamSet[];
  return rawSets.map((raw) => normalizeParsedSet(raw));
}

function toUpstreamSet(set: PokemonSet): UpstreamSet {
  const moves = set.moves.filter((move) => typeof move === 'string' && move.trim().length > 0);
  const upstream: UpstreamSet = {
    name: set.nickname || '',
    species: set.species,
    item: set.item || undefined,
    ability: set.ability || undefined,
    moves: moves.length > 0 ? moves : [],
    nature: set.nature,
    gender: set.gender || undefined,
    evs: { ...set.evs },
    ivs: { ...set.ivs },
    level: set.level,
    shiny: set.shiny,
    teraType: set.teraType || undefined,
  };
  if (typeof set.happiness === 'number') upstream.happiness = set.happiness;
  if (set.pokeball) upstream.pokeball = set.pokeball;
  if (set.hpType) upstream.hpType = set.hpType;
  if (typeof set.dynamaxLevel === 'number') upstream.dynamaxLevel = set.dynamaxLevel;
  if (set.gigantamax) upstream.gigantamax = true;
  return upstream;
}

export function serializeShowdownTeam(sets: PokemonSet[]): string {
  if (!Array.isArray(sets) || sets.length === 0) return '';
  const upstreamSets = sets.map(toUpstreamSet);
  return UpstreamTeams.export(upstreamSets as never);
}

export function serializeTeam(team: PokemonSet[] | { sets: PokemonSet[] }): string {
  if (Array.isArray(team)) return serializeShowdownTeam(team);
  return serializeShowdownTeam(team.sets);
}

export function parseTeam(text: string): { showdownText: string; sets: PokemonSet[] } {
  const sets = parseShowdownTeam(text);
  return { sets, showdownText: serializeShowdownTeam(sets) };
}
