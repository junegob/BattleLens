// Short, color-coded status/volatile badge definitions and hover explanations.

import type { BattleEvent } from '../../../coach/src/protocol/types';

export interface StatusInfo {
  key: string;
  short: string;
  name: string;
  description: string;
}

const STATUS_INFO: Record<string, StatusInfo> = {
  brn: {
    key: 'brn',
    short: 'BRN',
    name: 'Burn',
    description:
      'Physical moves deal 50% damage. Loses 1/16 max HP (6.25%) at the end of each turn.',
  },
  par: {
    key: 'par',
    short: 'PAR',
    name: 'Paralysis',
    description:
      'Speed is reduced by 50%. Each turn has a 25% chance that the Pokémon cannot move.',
  },
  psn: {
    key: 'psn',
    short: 'PSN',
    name: 'Poison',
    description: 'Loses 1/8 max HP (12.5%) at the end of each turn.',
  },
  tox: {
    key: 'tox',
    short: 'TOX',
    name: 'Badly poisoned',
    description:
      'Loses 1/16, 2/16, 3/16… max HP (6.25%, 12.5%, 18.75%…) at the end of each turn, increasing every turn.',
  },
  slp: {
    key: 'slp',
    short: 'SLP',
    name: 'Sleep',
    description: 'Cannot move for 1–3 turns.',
  },
  frz: {
    key: 'frz',
    short: 'FRZ',
    name: 'Frozen',
    description:
      'Cannot move. Has a 20% chance to thaw at the end of each turn; damaging Fire-type moves also thaw it.',
  },
  confusion: {
    key: 'confusion',
    short: 'CNF',
    name: 'Confusion',
    description:
      'Each turn has a 33% chance to hit itself with a 40-power typeless physical attack instead of moving. Wears off after a few turns.',
  },
};

export function getStatusInfo(key: string): StatusInfo {
  const normalized = String(key ?? '')
    .trim()
    .toLowerCase();
  return (
    STATUS_INFO[normalized] ?? {
      key: normalized,
      short: normalized.slice(0, 3).toUpperCase() || '?',
      name: normalized || 'Status',
      description: 'No description available.',
    }
  );
}

export interface StatusTickContext {
  /** Revealed or own ability name, when known. */
  ability?: string | null;
  /** Stage the next badly-poisoned tick will use (1-15). */
  toxicStage?: number;
}

function tickAmount(hpMax: number, divisor: number): number | null {
  if (!Number.isFinite(hpMax) || hpMax <= 0) return null;
  return Math.max(1, Math.floor(Math.floor(hpMax) / divisor));
}

/**
 * Plain-language end-of-turn damage (or heal) for the next status tick. Uses only the visible
 * maximum HP and the revealed/own ability; unrevealed abilities are never inferred.
 */
export function statusNextTickText(
  statusKey: string,
  hpMax: number,
  context: StatusTickContext = {},
): string | null {
  const key = String(statusKey ?? '')
    .trim()
    .toLowerCase();
  const ability = String(context.ability ?? '')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  const maxHp = Number.isFinite(hpMax) ? Math.floor(hpMax) : 0;

  if (key === 'brn') {
    if (ability === 'magicguard') return 'Next tick: 0 HP (Magic Guard)';
    const base = tickAmount(maxHp, 16);
    if (base === null) {
      return ability === 'heatproof'
        ? 'Next tick: 1/32 max HP (Heatproof)'
        : 'Next tick: 1/16 max HP';
    }
    if (ability === 'heatproof') {
      const halved = Math.max(1, Math.floor(base / 2));
      return `Next tick: ${halved} HP (1/32 max HP, Heatproof)`;
    }
    return `Next tick: ${base} HP (1/16 max HP)`;
  }

  if (key === 'psn' || key === 'tox') {
    if (ability === 'poisonheal') {
      const heal = tickAmount(maxHp, 8);
      return heal === null
        ? 'Next tick: heals 1/8 max HP (Poison Heal)'
        : `Next tick: heals ${heal} HP (Poison Heal)`;
    }
    if (ability === 'magicguard') return 'Next tick: 0 HP (Magic Guard)';
    if (key === 'psn') {
      const damage = tickAmount(maxHp, 8);
      return damage === null ? 'Next tick: 1/8 max HP' : `Next tick: ${damage} HP (1/8 max HP)`;
    }
    const rawStage = Number.isFinite(context.toxicStage)
      ? Math.trunc(context.toxicStage as number)
      : 1;
    const stage = Math.max(1, Math.min(15, rawStage || 1));
    const base = tickAmount(maxHp, 16);
    const fraction = `${stage}/16`;
    const stageNote = stage > 1 ? `, toxic stage ${stage}` : '';
    if (base === null) return `Next tick: ${fraction} max HP${stageNote}`;
    return `Next tick: ${base * stage} HP (${fraction} max HP${stageNote})`;
  }

  if (key === 'par' || key === 'slp' || key === 'frz' || key === 'confusion') {
    return 'Next tick: no damage';
  }
  return null;
}

/**
 * Derive the next toxic stage from already-logged events: swaps, cures, faints and fresh status
 * applications reset the counter, and each logged poison tick advances it up to stage 15.
 */
export function toxicStageForSide(
  events: readonly BattleEvent[],
  side: 'self' | 'opponent',
): number {
  let ticks = 0;
  for (const event of events) {
    if (event.parsed.type === 'switch' && event.actor?.side === side) ticks = 0;
    for (const effect of event.reportedEffects) {
      if (
        (effect.type === 'curestatus' || effect.type === 'faint' || effect.type === 'status') &&
        effect.target.side === side
      ) {
        ticks = 0;
      } else if (effect.type === 'damage' && effect.target.side === side) {
        const cause = String(effect.cause ?? '')
          .trim()
          .toLowerCase();
        if (cause === 'psn' || cause === 'tox') {
          ticks = Math.min(15, ticks + 1);
        }
      }
    }
  }
  return Math.min(15, ticks + 1);
}
