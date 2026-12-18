// Additive shim wiring the vendored Showdown `battle-teams` parser/serializer to the shared coach
// dex. No vendored upstream file is modified; see teambuilder/vendor/VENDOR.md.

import { getDex, normalizeDexId } from '@battle-lens/coach/dex';
import type { Stat } from '../types';

type CoachDex = ReturnType<typeof getDex>;

export type ID = string;

// eslint-disable-next-line @typescript-eslint/no-namespace
export declare namespace Dex {
  type NatureName = string;
  type TypeName = string;
  type StatsTable = Record<Stat, number>;
  type StatName = Stat;
  type StatNameExceptHP = Exclude<Stat, 'hp'>;
  type GenderName = 'M' | 'F' | 'N';
  type PokemonSet = {
    species: string;
    name?: string;
    item?: string;
    ability?: string;
    moves: string[];
    nature?: NatureName;
    gender?: string;
    evs?: Partial<StatsTable>;
    ivs?: StatsTable;
    level?: number;
    shiny?: boolean;
    happiness?: number;
    pokeball?: string;
    hpType?: string;
    dynamaxLevel?: number;
    gigantamax?: boolean;
    teraType?: string;
  };
  type Species = ReturnType<CoachDex['species']['get']>;
  type Move = ReturnType<CoachDex['moves']['get']>;
}

export interface ModdedDex {
  gen: number;
  modid: string;
  statNames: readonly Stat[];
  species: CoachDex['species'];
  items: CoachDex['items'];
  abilities: CoachDex['abilities'];
  moves: CoachDex['moves'];
}

const shared = getDex();

const STAT_ORDER: readonly Stat[] = Object.freeze(['hp', 'atk', 'def', 'spa', 'spd', 'spe']);

export const Dex: ModdedDex = {
  gen: shared.gen,
  modid: shared.modid,
  statNames: STAT_ORDER,
  species: shared.species,
  items: shared.items,
  abilities: shared.abilities,
  moves: shared.moves,
};

export const toID = normalizeDexId;
