// Own-Pokemon detail views derived only from the player's own request data or saved sets.
// Used for random-battle own move hover/details and for any own side in live/History battles.

import { getAbility, getItem, getMove, getSpecies } from '../../../coach/src/dex';
import type { OwnPokemonDetails, Stat } from '../../../coach/src/protocol/types';
import {
  STAT_ORDER,
  computeDerivedStats,
  type PokemonSet,
} from '../../../teambuilder/src/set-editor';

export interface MoveTypeContext {
  species?: string | null;
  item?: string | null;
  ability?: string | null;
  types?: readonly string[];
  terastallized?: boolean;
  teraType?: string | null;
}

export interface OwnPokemonMoveView {
  id: string;
  name: string;
  type: string;
  category: string;
  power: string;
  accuracy: string;
  priority: string;
  description: string;
}

export interface OwnPokemonStatView {
  stat: Stat;
  label: string;
  value: number;
}

export interface OwnPokemonView {
  species: string;
  displayName: string;
  nickname: string | null;
  level: number | null;
  types: string[];
  nature: string | null;
  ability: string | null;
  abilityDescription: string | null;
  item: string | null;
  itemDescription: string | null;
  teraType: string | null;
  stats: OwnPokemonStatView[];
  moves: OwnPokemonMoveView[];
  hpLabel: string | null;
  status: string | null;
  active: boolean;
  fainted: boolean;
}

const STAT_LABELS: Record<Stat, string> = {
  hp: 'HP',
  atk: 'Attack',
  def: 'Defense',
  spa: 'Sp. Atk',
  spd: 'Sp. Def',
  spe: 'Speed',
};

export function ownPokemonKey(value: string | null | undefined): string {
  return String(value ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function fallbackMoveName(value: string): string {
  const cleaned = value.replace(/[_-]+/g, ' ').replace(/\s+/g, ' ').trim();
  if (!cleaned) return 'Unknown move';
  return cleaned.replace(/\b[a-z]/g, (letter) => letter.toUpperCase());
}

/**
 * Resolve a move's actual type for a specific user where the dex's base type is only a
 * placeholder (for example Judgment follows the holder's Plate / Arceus forme).
 */
export function resolveMoveTypeForPokemon(
  moveIdOrName: string,
  baseType: string,
  context?: MoveTypeContext | null,
): string {
  const id = ownPokemonKey(moveIdOrName);
  if (id === 'judgment') {
    const itemName = (context?.item ?? '').trim();
    if (itemName) {
      try {
        const item = getItem(itemName) as { onPlate?: unknown; zMove?: unknown };
        if (typeof item.onPlate === 'string' && item.onPlate.trim() && item.zMove !== true) {
          return item.onPlate.trim();
        }
      } catch {
        // Fall through to the forme type or base type.
      }
    }
    const species = (context?.species ?? '').trim();
    if (/^arceus/i.test(species) && ownPokemonKey(species) !== 'arceus') {
      const types = context?.types && context.types.length > 0 ? context.types : safeTypes(species);
      if (types[0]) return types[0];
      const suffix = species.split('-').filter(Boolean).slice(1).pop();
      if (suffix) return suffix.charAt(0).toUpperCase() + suffix.slice(1).toLowerCase();
    }
  }
  return baseType || 'Normal';
}

export function describeOwnMove(
  value: string,
  context?: MoveTypeContext | null,
): OwnPokemonMoveView {
  const id = ownPokemonKey(value);
  let move: ReturnType<typeof getMove> | null = null;
  try {
    const found = getMove(value);
    if (found?.exists) move = found;
  } catch {
    move = null;
  }
  const baseType = move?.type || 'Normal';
  return {
    id: move?.id || id || value,
    name: move?.name || fallbackMoveName(value),
    type: resolveMoveTypeForPokemon(move?.id || id || value, baseType, context),
    category: move?.category || '',
    power: move && move.basePower > 0 ? String(move.basePower) : '-',
    accuracy: move ? (typeof move.accuracy === 'number' ? `${move.accuracy}%` : 'Always') : '-',
    priority: move ? (move.priority > 0 ? `+${move.priority}` : String(move.priority)) : '-',
    description: move?.shortDesc || move?.desc || '',
  };
}

function safeTypes(species: string): string[] {
  try {
    const found = getSpecies(species);
    return found?.exists ? [...found.types] : [];
  } catch {
    return [];
  }
}

function describeAbility(value: string | null): {
  name: string | null;
  description: string | null;
} {
  const raw = (value ?? '').trim();
  if (!raw) return { name: null, description: null };
  try {
    const ability = getAbility(raw);
    if (ability?.exists) {
      return {
        name: ability.name || raw,
        description: ability.shortDesc || ability.desc || null,
      };
    }
  } catch {
    // Fall through to the raw request/set value.
  }
  return { name: raw, description: null };
}

function describeItem(value: string | null): { name: string | null; description: string | null } {
  const raw = (value ?? '').trim();
  if (!raw) return { name: null, description: null };
  try {
    const item = getItem(raw);
    if (item?.exists) {
      return {
        name: item.name || raw,
        description: item.shortDesc || item.desc || null,
      };
    }
  } catch {
    // Fall through to the raw request/set value.
  }
  return { name: raw, description: null };
}

export function findOwnPokemonDetails(
  team: readonly OwnPokemonDetails[] | null | undefined,
  target: { species: string; nickname?: string | null } | null | undefined,
): OwnPokemonDetails | null {
  if (!team || team.length === 0 || !target) return null;
  const speciesKey = ownPokemonKey(target.species);
  const bySpecies = team.find((entry) => ownPokemonKey(entry.species) === speciesKey);
  if (bySpecies) return bySpecies;
  const nicknameKey = ownPokemonKey(target.nickname);
  if (!nicknameKey) return null;
  return (
    team.find(
      (entry) =>
        ownPokemonKey(entry.nickname) === nicknameKey ||
        ownPokemonKey(entry.species) === nicknameKey,
    ) ?? null
  );
}

export interface OwnPokemonViewInput {
  species: string;
  nickname?: string | null;
  details?: OwnPokemonDetails | null;
  set?: PokemonSet | null;
  hpLabel?: string | null;
  status?: string | null;
  active?: boolean;
  fainted?: boolean;
}

export function buildOwnPokemonView(input: OwnPokemonViewInput): OwnPokemonView {
  const details = input.details ?? null;
  const set = input.set ?? null;
  const species = details?.species || set?.species || input.species;
  const rawNickname = (input.nickname ?? details?.nickname ?? set?.nickname ?? '').trim();
  const nickname =
    rawNickname && ownPokemonKey(rawNickname) !== ownPokemonKey(species) ? rawNickname : null;
  const abilityInfo = describeAbility(details?.ability ?? set?.ability ?? null);
  const itemInfo = describeItem(details?.item ?? set?.item ?? null);

  const detailStats = details?.stats ?? null;
  const setStats = set ? computeDerivedStats(set) : null;
  const stats: OwnPokemonStatView[] = [];
  for (const stat of STAT_ORDER) {
    // Saved sets already provide a complete computed stat line; random battles use request stats.
    const value = setStats
      ? setStats[stat]
      : detailStats && typeof detailStats[stat] === 'number'
        ? detailStats[stat]
        : undefined;
    if (typeof value === 'number' && Number.isFinite(value)) {
      stats.push({ stat, label: STAT_LABELS[stat], value });
    }
  }

  const speciesTypes = safeTypes(species);
  const teraType = details?.teraType ?? set?.teraType ?? null;
  const moveTypeContext: MoveTypeContext = {
    species,
    item: itemInfo.name,
    types: speciesTypes,
    teraType,
  };
  const moves = (
    details?.moves && details.moves.length > 0 ? details.moves : (set?.moves ?? [])
  ).map((move) => describeOwnMove(move, moveTypeContext));

  return {
    species,
    displayName: nickname ?? species,
    nickname,
    level: details?.level ?? set?.level ?? null,
    types: speciesTypes,
    nature: set?.nature ?? null,
    ability: abilityInfo.name,
    abilityDescription: abilityInfo.description,
    item: itemInfo.name,
    itemDescription: itemInfo.description,
    teraType,
    stats,
    moves,
    hpLabel: input.hpLabel ?? null,
    status: input.status ?? null,
    active: input.active === true,
    fainted: input.fainted === true,
  };
}
