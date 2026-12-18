// Short, color-coded status/volatile badge definitions and hover explanations.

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
