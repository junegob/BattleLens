// Reference Entry builder over the shared dex (moves, abilities, items, types, conditions, terms).

import { toID } from '@pkmn/dex';

import type { ReferenceEntry } from '../cards/types';
import {
  getAbility,
  getDataVersion,
  getDex,
  getItem,
  getMove,
  getSpecies,
  getTypeChart,
} from '../dex';
import type { ReferenceEntryKind, ReferenceEntryRef } from '../protocol/types';
import {
  HAZARD_INFO,
  SCREEN_INFO,
  STATUS_INFO,
  TAILWIND_INFO,
  TERM_INFO,
  TERRAIN_INFO,
  TRICK_ROOM_INFO,
  WEATHER_ALIASES,
  WEATHER_INFO,
  formatMultiplier,
  statLabel,
  type ConditionInfo,
} from './labels';

const STATUS_ALIASES: Record<string, string> = {
  burn: 'brn',
  burned: 'brn',
  brn: 'brn',
  paralysis: 'par',
  paralyzed: 'par',
  par: 'par',
  sleep: 'slp',
  asleep: 'slp',
  slp: 'slp',
  freeze: 'frz',
  frozen: 'frz',
  frz: 'frz',
  poison: 'psn',
  poisoned: 'psn',
  psn: 'psn',
  badlypoisoned: 'tox',
  toxic: 'tox',
  tox: 'tox',
};

const TERM_ALIASES: Record<string, string> = {
  stab: 'stab',
  sametypeattackbonus: 'stab',
  tera: 'tera',
  terastallization: 'tera',
  terastallize: 'tera',
  statstages: 'statstages',
  statstage: 'statstages',
  boost: 'statstages',
  priority: 'priority',
  residual: 'residual',
  endofturn: 'residual',
  trickroom: 'trickroom',
  tailwind: 'tailwind',
  supereffective: 'supereffective',
  typeeffectiveness: 'supereffective',
  criticalhit: 'criticalhit',
  crit: 'criticalhit',
  hazards: 'hazards',
  entryhazards: 'hazards',
  hazard: 'hazards',
  screens: 'screens',
  screen: 'screens',
};

const BOOST_STAT_IDS = new Set(['atk', 'def', 'spa', 'spd', 'spe', 'accuracy', 'evasion']);

function targetLabel(target: string): string {
  switch (target) {
    case 'normal':
    case 'any':
    case 'adjacentFoe':
    case 'randomNormal':
      return 'One target';
    case 'self':
      return 'The user';
    case 'allAdjacentFoes':
      return 'All adjacent opponents';
    case 'allAdjacent':
      return 'All adjacent Pokémon';
    case 'all':
      return 'All Pokémon on the field';
    case 'allySide':
      return "The user's side";
    case 'foeSide':
      return "The opponent's side";
    case 'allyTeam':
      return "The user's team";
    case 'adjacentAlly':
      return 'An adjacent ally';
    case 'adjacentAllyOrSelf':
      return 'An adjacent ally or the user';
    case 'scripted':
      return 'Special';
    default:
      return target || 'One target';
  }
}

interface ResolvedRef {
  id: string;
  kind: ReferenceEntryKind;
  name: string;
}

function resolveRef(kind: ReferenceEntryKind, nameOrId: string): ResolvedRef | null {
  const raw = String(nameOrId ?? '').trim();
  if (!raw) return null;
  switch (kind) {
    case 'move': {
      const move = getMove(raw);
      if (!move.exists) return null;
      return { id: move.id, kind, name: move.name };
    }
    case 'ability': {
      const ability = getAbility(raw);
      if (!ability.exists) return null;
      return { id: ability.id, kind, name: ability.name };
    }
    case 'item': {
      const item = getItem(raw);
      if (!item.exists) return null;
      return { id: item.id, kind, name: item.name };
    }
    case 'species': {
      const species = getSpecies(raw);
      if (!species.exists) return null;
      return { id: species.id, kind, name: species.name };
    }
    case 'type': {
      const type = getDex().types.get(raw);
      if (!type.exists) return null;
      return { id: type.id, kind, name: type.name };
    }
    case 'status': {
      const key = STATUS_ALIASES[toID(raw)] ?? toID(raw);
      const info = STATUS_INFO[key];
      if (!info) return null;
      return { id: key, kind, name: info.name };
    }
    case 'weather': {
      const key = WEATHER_ALIASES[toID(raw)] ?? toID(raw);
      const info = WEATHER_INFO[key];
      if (!info) return null;
      return { id: info.id, kind, name: info.name };
    }
    case 'terrain': {
      const key = toID(raw);
      const info = TERRAIN_INFO[key];
      if (!info) return null;
      return { id: info.id, kind, name: info.name };
    }
    case 'screen': {
      const key = toID(raw);
      const info = SCREEN_INFO[key];
      if (!info) return null;
      return { id: info.id, kind, name: info.name };
    }
    case 'hazard': {
      const key = toID(raw);
      const info = HAZARD_INFO[key];
      if (!info) return null;
      return { id: info.id, kind, name: info.name };
    }
    case 'boost': {
      const key = raw.toLowerCase();
      if (!BOOST_STAT_IDS.has(key)) return null;
      const label = statLabel(key);
      const name =
        key === 'accuracy' || key === 'evasion' ? label[0]!.toUpperCase() + label.slice(1) : label;
      return { id: key, kind, name };
    }
    case 'term': {
      const key = TERM_ALIASES[toID(raw)] ?? toID(raw);
      const info = TERM_INFO[key];
      if (!info) return null;
      return { id: info.id, kind, name: info.name };
    }
    default:
      return null;
  }
}

/** Build a stable ReferenceEntryRef (entryId + display label) for a card link. */
export function referenceRef(kind: ReferenceEntryKind, nameOrId: string): ReferenceEntryRef | null {
  const resolved = resolveRef(kind, nameOrId);
  if (!resolved) return null;
  return { kind, entryId: `${kind}:${resolved.id}`, label: resolved.name };
}

function typeMatchupLists(typeId: string): {
  dealsDoubleTo: string[];
  dealsHalfTo: string[];
  dealsNoDamageTo: string[];
  weakTo: string[];
  resists: string[];
  immuneTo: string[];
} {
  const chart = getTypeChart();
  const typeName = getDex().types.get(typeId).name;
  const attacking = chart[typeName] ?? {};
  const dealsDoubleTo: string[] = [];
  const dealsHalfTo: string[] = [];
  const dealsNoDamageTo: string[] = [];
  for (const [defender, mult] of Object.entries(attacking)) {
    if (mult === 2) dealsDoubleTo.push(defender);
    else if (mult === 0.5) dealsHalfTo.push(defender);
    else if (mult === 0) dealsNoDamageTo.push(defender);
  }
  const weakTo: string[] = [];
  const resists: string[] = [];
  const immuneTo: string[] = [];
  for (const [attacker, row] of Object.entries(chart)) {
    const mult = row[typeName] ?? 1;
    if (mult === 2) weakTo.push(attacker);
    else if (mult === 0.5) resists.push(attacker);
    else if (mult === 0) immuneTo.push(attacker);
  }
  const sort = (a: string[]) => a.sort((x, y) => x.localeCompare(y));
  return {
    dealsDoubleTo: sort(dealsDoubleTo),
    dealsHalfTo: sort(dealsHalfTo),
    dealsNoDamageTo: sort(dealsNoDamageTo),
    weakTo: sort(weakTo),
    resists: sort(resists),
    immuneTo: sort(immuneTo),
  };
}

function joinOrNone(list: string[]): string {
  return list.length > 0 ? list.join(', ') : 'none';
}

function conditionEntry(resolved: ResolvedRef, info: ConditionInfo): ReferenceEntry {
  const properties: Record<string, string | number> = {};
  if (typeof info.duration === 'number') properties.duration = info.duration;
  return {
    id: `${resolved.kind}:${resolved.id}`,
    kind: resolved.kind,
    name: resolved.name,
    description: info.description,
    properties,
    dataVersion: getDataVersion(),
  };
}

/**
 * Build a Reference Entry for any supported kind from the shared pinned dex.
 * Returns null when the id is unknown for that kind.
 */
export function buildReferenceEntry(
  kind: ReferenceEntryKind,
  nameOrId: string,
): ReferenceEntry | null {
  const resolved = resolveRef(kind, nameOrId);
  if (!resolved) return null;
  const id = `${kind}:${resolved.id}`;
  const dataVersion = getDataVersion();

  switch (kind) {
    case 'move': {
      const move = getMove(resolved.id);
      const properties: Record<string, string | number> = {
        type: move.type,
        category: move.category,
        power: move.basePower > 0 ? move.basePower : '—',
        accuracy: move.accuracy === true ? 'always hits' : `${move.accuracy}%`,
        priority: move.priority,
        target: targetLabel(move.target),
        pp: move.pp,
      };
      return {
        id,
        kind,
        name: move.name,
        description:
          move.shortDesc ||
          move.desc ||
          `${move.name} is a ${move.type}-type ${move.category.toLowerCase()} move.`,
        properties,
        dataVersion,
      };
    }
    case 'ability': {
      const ability = getAbility(resolved.id);
      const description =
        ability.shortDesc || ability.desc || `${ability.name} is a Pokémon ability.`;
      return {
        id,
        kind,
        name: ability.name,
        description,
        properties: { effect: ability.desc || description },
        dataVersion,
      };
    }
    case 'item': {
      const item = getItem(resolved.id);
      const description = item.shortDesc || item.desc || `${item.name} is a held item.`;
      return {
        id,
        kind,
        name: item.name,
        description,
        properties: { effect: item.desc || description },
        dataVersion,
      };
    }
    case 'species': {
      const species = getSpecies(resolved.id);
      const stats = species.baseStats as Record<string, number>;
      const bst = Object.values(stats).reduce((sum, n) => sum + n, 0);
      return {
        id,
        kind,
        name: species.name,
        description: `${species.name} is a ${species.types.join('/')}-type Pokémon.`,
        properties: {
          types: species.types.join(', '),
          hp: stats.hp ?? 0,
          attack: stats.atk ?? 0,
          defense: stats.def ?? 0,
          specialAttack: stats.spa ?? 0,
          specialDefense: stats.spd ?? 0,
          speed: stats.spe ?? 0,
          baseStatTotal: bst,
        },
        dataVersion,
      };
    }
    case 'type': {
      const type = getDex().types.get(resolved.id);
      const lists = typeMatchupLists(resolved.id);
      const properties: Record<string, string | number> = {
        dealsDoubleTo: joinOrNone(lists.dealsDoubleTo),
        dealsHalfTo: joinOrNone(lists.dealsHalfTo),
        dealsNoDamageTo: joinOrNone(lists.dealsNoDamageTo),
        weakTo: joinOrNone(lists.weakTo),
        resists: joinOrNone(lists.resists),
        immuneTo: joinOrNone(lists.immuneTo),
      };
      return {
        id,
        kind,
        name: type.name,
        description:
          `${type.name}-type moves are super effective against ${joinOrNone(lists.dealsDoubleTo)} and ` +
          `not very effective against ${joinOrNone(lists.dealsHalfTo)}. ` +
          `${type.name}-type Pokémon are weak to ${joinOrNone(lists.weakTo)}.`,
        properties,
        dataVersion,
      };
    }
    case 'status': {
      const info = STATUS_INFO[resolved.id]!;
      return {
        id,
        kind,
        name: info.name,
        description: info.description,
        properties: {
          status: resolved.id,
          residualDamage: info.residualDamage ? 'yes' : 'no',
        },
        dataVersion,
      };
    }
    case 'weather': {
      return conditionEntry(resolved, WEATHER_INFO[resolved.id]!);
    }
    case 'terrain': {
      return conditionEntry(resolved, TERRAIN_INFO[resolved.id]!);
    }
    case 'screen': {
      return conditionEntry(resolved, SCREEN_INFO[resolved.id]!);
    }
    case 'hazard': {
      return conditionEntry(resolved, HAZARD_INFO[resolved.id]!);
    }
    case 'boost': {
      const label = statLabel(resolved.id);
      return {
        id,
        kind,
        name: resolved.name,
        description:
          `Each stage of ${label} changes it by the standard stat-stage multiplier, from -6 ` +
          `(0.25×) up to +6 (4×). Positive stages use (2 + stage) / 2; negative stages use 2 / (2 - stage).`,
        properties: {
          stat: label,
          minStage: -6,
          maxStage: 6,
          'stage +1': formatMultiplier(1),
          'stage +2': formatMultiplier(2),
          'stage -1': formatMultiplier(-1),
          'stage -2': formatMultiplier(-2),
          formula: 'Above 0: (2 + stage) / 2. Below 0: 2 / (2 - stage).',
        },
        dataVersion,
      };
    }
    case 'term': {
      if (resolved.id === 'tailwind') return conditionEntry(resolved, TAILWIND_INFO);
      if (resolved.id === 'trickroom') return conditionEntry(resolved, TRICK_ROOM_INFO);
      return conditionEntry(resolved, TERM_INFO[resolved.id]!);
    }
    default:
      return null;
  }
}

/** Resolve card references into unique Reference Entries, preserving first-reference order. */
export function buildReferenceEntries(refs: readonly ReferenceEntryRef[]): ReferenceEntry[] {
  const seen = new Set<string>();
  const entries: ReferenceEntry[] = [];
  for (const ref of refs) {
    if (seen.has(ref.entryId)) continue;
    seen.add(ref.entryId);
    const colon = ref.entryId.indexOf(':');
    if (colon < 0) continue;
    const kind = ref.entryId.slice(0, colon) as ReferenceEntryKind;
    const idPart = ref.entryId.slice(colon + 1);
    const entry = buildReferenceEntry(kind, idPart);
    if (entry) entries.push(entry);
  }
  return entries;
}

export function getReferenceEntryById(entryId: string): ReferenceEntry | null {
  const colon = entryId.indexOf(':');
  if (colon < 0) return null;
  const kind = entryId.slice(0, colon) as ReferenceEntryKind;
  const idPart = entryId.slice(colon + 1);
  return buildReferenceEntry(kind, idPart);
}
