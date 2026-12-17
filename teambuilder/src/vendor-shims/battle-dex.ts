// Additive shim wiring vendored Showdown client `battle-dex` imports to the shared coach dex.
// No vendored upstream file is modified; see teambuilder/vendor/VENDOR.md.

import { getDex, getSimFormat, normalizeDexId } from '@showdown-enhanced/coach/dex';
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
  types: {
    all(): Dex.Species[];
    get(nameOrId: string): Record<string, unknown>;
    names(): string[];
  };
  text: { get(value: unknown): Record<string, unknown> };
  formats: { get(formatId: string): Record<string, unknown> };
  mod(formatId: string): ModdedDex;
  forGen(gen: number): ModdedDex;
  resourcePrefix: string;
  IMMUNE: number;
  RESIST: number;
  WEAK: number;
  hasAbility(species: { abilities?: Record<string, string | undefined> }, ability: string): boolean;
  getPokemonIconNum(speciesId: string): number;
  getPokemonIcon(speciesId: string): string;
  getItemIcon(item: unknown): string;
  getTeambuilderSprite(set: Dex.PokemonSet | undefined, dex: ModdedDex): string;
  getTeambuilderSpriteData(set: Dex.PokemonSet | undefined, dex: ModdedDex): { pixelated: boolean };
  getChampionsStat(...args: unknown[]): number;
}

const shared = getDex();

const STAT_ORDER: readonly Stat[] = Object.freeze(['hp', 'atk', 'def', 'spa', 'spd', 'spe']);

const typesCollection = {
  all: () =>
    shared.types
      .all()
      .filter(
        (type) => type.exists && type.name !== 'Stellar' && type.name !== '???',
      ) as unknown as Dex.Species[],
  get: (nameOrId: string) => shared.types.get(nameOrId) as unknown as Record<string, unknown>,
  names: () =>
    shared.types
      .all()
      .filter((type) => type.exists && type.name !== 'Stellar' && type.name !== '???')
      .map((type) => type.name),
};

const DexObject: ModdedDex = {
  gen: shared.gen,
  modid: shared.modid,
  statNames: STAT_ORDER,
  species: shared.species,
  items: shared.items,
  abilities: shared.abilities,
  moves: shared.moves,
  types: typesCollection,
  text: { get: (value: unknown) => value as Record<string, unknown> },
  formats: {
    get: (formatId: string) => {
      const format = getSimFormat(toID(formatId) || formatId);
      return format as unknown as Record<string, unknown>;
    },
  },
  mod: () => DexObject,
  forGen: () => DexObject,
  resourcePrefix: 'https://play.pokemonshowdown.com/',
  IMMUNE: 3,
  RESIST: 2,
  WEAK: 1,
  hasAbility: (species, ability) => {
    const abilities = Object.values(species.abilities ?? {});
    const wanted = toID(ability);
    return (
      Boolean(wanted) && abilities.some((name) => typeof name === 'string' && toID(name) === wanted)
    );
  },
  getPokemonIconNum: (speciesId: string) => (shared.species.get(speciesId).exists ? 1 : 0),
  getPokemonIcon: () => '',
  getItemIcon: () => '',
  getTeambuilderSprite: (set) => {
    if (!set?.species) return '';
    const species = shared.species.get(set.species);
    if (!species.exists) return '';
    return (
      `background:url(https://play.pokemonshowdown.com/sprites/gen5/${species.id}.png) no-repeat;` +
      `background-position:-0px -0px;image-rendering:pixelated;`
    );
  },
  getTeambuilderSpriteData: () => ({ pixelated: true }),
  getChampionsStat: () => 0,
};

export const Dex: ModdedDex = DexObject;

export const toID = normalizeDexId;

export const PSUtils = {
  sortBy<T>(array: T[], keyFunction: (value: T) => Array<string | number>): T[] {
    array.sort((a, b) => {
      const left = keyFunction(a);
      const right = keyFunction(b);
      for (let index = 0; index < Math.max(left.length, right.length); index += 1) {
        const lv = left[index];
        const rv = right[index];
        if (lv === rv) continue;
        if (lv === undefined) return -1;
        if (rv === undefined) return 1;
        return lv < rv ? -1 : 1;
      }
      return 0;
    });
    return array;
  },
};

const STAT_SHORT: Record<string, string> = {
  hp: 'HP',
  atk: 'Atk',
  def: 'Def',
  spa: 'SpA',
  spd: 'SpD',
  spe: 'Spe',
};
const STAT_MEDIUM: Record<string, string> = {
  hp: 'HP',
  atk: 'Attack',
  def: 'Defense',
  spa: 'Sp. Atk',
  spd: 'Sp. Def',
  spe: 'Speed',
};
const TYPE_NAMES: Record<string, string> = {};
for (const type of shared.types.all()) {
  if (type.exists) TYPE_NAMES[type.name] = type.name;
}

interface TranslateFunction {
  (strings: TemplateStringsArray | string | { name?: string }, ...values: unknown[]): string;
  label(value: string): string;
  statShort: Record<string, string>;
  statMedium: Record<string, string>;
  type: Record<string, string>;
  gender: Record<string, string>;
  nature: Record<string, string>;
  stat: Record<string, string>;
  status: Record<string, string>;
  tag: Record<string, string>;
  tagHint: Record<string, string>;
  target: Record<string, string>;
  egggroup: Record<string, string>;
}

function translate(
  strings: TemplateStringsArray | string | { name?: string },
  ...values: unknown[]
): string {
  if (Array.isArray(strings) && 'raw' in strings) {
    let out = '';
    for (let index = 0; index < strings.length; index += 1) {
      out += strings[index] ?? '';
      if (index < values.length) out += String(values[index] ?? '');
    }
    return out;
  }
  if (typeof strings === 'string') return strings;
  if (strings && typeof strings === 'object' && 'name' in strings) {
    return typeof strings.name === 'string' ? strings.name : '';
  }
  return '';
}

export const TL: TranslateFunction = Object.assign(translate, {
  label: (value: string) => value,
  statShort: STAT_SHORT,
  statMedium: STAT_MEDIUM,
  type: TYPE_NAMES,
  gender: { M: 'Male', F: 'Female', N: 'Genderless' },
  nature: {},
  stat: STAT_MEDIUM,
  status: {},
  tag: {},
  tagHint: {},
  target: {},
  egggroup: {},
});

// The official client injects a generated search index; the app's own pickers use the shared dex
// directly and the vendored editor's search stays empty unless the host supplies an index.
const globalScope = globalThis as unknown as Record<string, unknown>;
if (!Array.isArray(globalScope.BattleSearchIndex)) globalScope.BattleSearchIndex = [];
if (!Array.isArray(globalScope.BattleSearchIndexOffset)) globalScope.BattleSearchIndexOffset = [];
