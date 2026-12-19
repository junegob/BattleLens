// Type-chart effectiveness helpers shared by the engine and move rule family.

import { getMove, getSimDex, getTypeChart } from '../dex';

/** Multiplier of an attacking type against a target's current defending types. */
export function moveTypeMultiplier(
  moveType: string,
  defendingTypes: readonly string[],
): number | null {
  if (!moveType || defendingTypes.length === 0) return null;
  const chart = getTypeChart();
  let multiplier = 1;
  for (const type of defendingTypes) {
    const value = chart[moveType]?.[type];
    if (typeof value !== 'number') return null;
    multiplier *= value;
  }
  return multiplier;
}

export interface StatusImmunityTarget {
  types: readonly string[];
  ability?: string | null;
  item?: string | null;
}

export interface StatusImmunityUser {
  ability?: string | null;
}

const STATUS_MOVE_OPPONENT_TARGETS = new Set([
  'normal',
  'any',
  'adjacentfoe',
  'alladjacentfoes',
  'alladjacent',
  'randomnormal',
]);

const TYPE_ABSORB_ABILITIES: Record<string, readonly string[]> = {
  electric: ['voltabsorb', 'lightningrod', 'motordrive'],
  water: ['waterabsorb', 'stormdrain', 'dryskin'],
  fire: ['flashfire', 'wellbakedbody'],
  grass: ['sapsipper'],
  ground: ['eartheater'],
};

const STATUS_IMMUNITY_ABILITIES: Record<string, readonly string[]> = {
  brn: ['waterveil', 'waterbubble', 'thermalexchange'],
  par: ['limber'],
  psn: ['immunity', 'pastelveil', 'purifyingsalt'],
  tox: ['immunity', 'pastelveil', 'purifyingsalt'],
  slp: ['insomnia', 'vitalspirit', 'sweetveil', 'purifyingsalt'],
  frz: ['magmaarmor', 'purifyingsalt'],
};

const ALL_STATUS_IMMUNITY_ABILITIES = new Set(['comatose', 'purifyingsalt']);

function normalizeLookupId(value: string | null | undefined): string {
  return String(value ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
}

function typeChartBlocksStatus(types: readonly string[], statusKey: string): boolean {
  if (!statusKey) return false;
  const dex = getSimDex();
  return types.some((type) => {
    const data = dex.types.get(type) as { damageTaken?: Record<string, number> } | null | undefined;
    return data?.damageTaken?.[statusKey] === 3;
  });
}

/**
 * Whether an opposing target is immune to a Status move's primary effect, derived only from
 * public move data plus the target's known typing and any revealed ability/item.
 */
export function statusMoveImmunity(
  moveIdOrName: string,
  target: StatusImmunityTarget,
  user?: StatusImmunityUser | null,
): boolean {
  let move: ReturnType<typeof getMove> | null = null;
  try {
    const found = getMove(moveIdOrName);
    if (found?.exists) move = found;
  } catch {
    return false;
  }
  if (!move || move.category !== 'Status') return false;
  if (!STATUS_MOVE_OPPONENT_TARGETS.has(String(move.target ?? '').toLowerCase())) return false;

  const types = target.types.filter((type) => typeof type === 'string' && type.trim().length > 0);
  const ability = normalizeLookupId(target.ability);
  const item = normalizeLookupId(target.item);
  const userAbility = normalizeLookupId(user?.ability);
  const moveType = String(move.type ?? '');
  const moveTypeKey = moveType.toLowerCase();
  const moveId = normalizeLookupId(move.id || moveIdOrName);
  const flags = (move.flags ?? {}) as Record<string, unknown>;
  const volatileStatus = normalizeLookupId(move.volatileStatus);
  const statusKey = normalizeLookupId(move.status) || (volatileStatus === 'yawn' ? 'slp' : '');

  // Good as Gold blocks opposing Status moves outright.
  if (ability === 'goodasgold') return true;
  // Type-absorbing abilities block matching-type status moves as well as attacks.
  if (ability && (TYPE_ABSORB_ABILITIES[moveTypeKey] ?? []).includes(ability)) return true;
  if (flags.sound && ability === 'soundproof') return true;
  if (flags.bullet && ability === 'bulletproof') return true;
  if (flags.wind && ability === 'windrider') return true;
  if (flags.powder) {
    if (typeChartBlocksStatus(types, 'powder')) return true;
    if (ability === 'overcoat') return true;
    if (item === 'safetygoggles') return true;
  }
  if (moveId === 'leechseed' && types.some((type) => normalizeLookupId(type) === 'grass')) {
    return true;
  }
  if (volatileStatus === 'confusion' && ability === 'owntempo') return true;
  if (
    (moveId === 'attract' || moveId === 'captivate' || moveId === 'taunt') &&
    ability === 'oblivious'
  ) {
    return true;
  }
  if (statusKey) {
    if (typeChartBlocksStatus(types, statusKey)) return true;
    if (ALL_STATUS_IMMUNITY_ABILITIES.has(ability)) return true;
    if ((STATUS_IMMUNITY_ABILITIES[statusKey] ?? []).includes(ability)) return true;
    if (ability === 'flowerveil' && types.some((type) => normalizeLookupId(type) === 'grass')) {
      return true;
    }
  }
  // Status moves default to ignoring type immunity, except moves such as Thunder Wave.
  if (move.ignoreImmunity === false && moveTypeMultiplier(moveType, types) === 0) return true;
  // Prankster-boosted Status moves cannot affect Dark-type targets.
  if (userAbility === 'prankster' && typeChartBlocksStatus(types, 'prankster')) return true;
  return false;
}

export function effectivenessWord(multiplier: number): string {
  if (multiplier === 0) return 'no effect';
  if (multiplier >= 2) return 'super effective';
  if (multiplier === 1) return 'neutral';
  return 'not very effective';
}

export function effectivenessDisplay(multiplier: number | null): string {
  if (multiplier === null) return 'Neutral (1×)';
  if (multiplier === 0) return 'Immune (0×)';
  if (multiplier >= 2) return `Super effective (${multiplier}×)`;
  if (multiplier === 1) return 'Neutral (1×)';
  return `Not very effective (${multiplier}×)`;
}
