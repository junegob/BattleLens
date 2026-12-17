// Plain-language labels and descriptions for reference entries and coach text.
// Game data (types, stats, move/ability/item text) comes from the shared dex; this module only
// supplies novice-readable wording for conditions that the pinned dex does not text-describe.

export interface StatusInfo {
  name: string;
  /** Verb used in "was <verb>" / "it <verb> the target". */
  verb: string;
  /** Adjective-ish form used after "was". */
  adjective: string;
  description: string;
  residualDamage: boolean;
}

export const STATUS_INFO: Record<string, StatusInfo> = {
  brn: {
    name: 'Burn',
    verb: 'burned',
    adjective: 'burned',
    description:
      'A burned Pokémon loses 1/16 of its max HP at the end of each turn and deals half as much damage with physical moves.',
    residualDamage: true,
  },
  par: {
    name: 'Paralysis',
    verb: 'paralyzed',
    adjective: 'paralyzed',
    description:
      'A paralyzed Pokémon has its Speed halved and has a 25% chance of being unable to move each turn.',
    residualDamage: false,
  },
  slp: {
    name: 'Sleep',
    verb: 'put to sleep',
    adjective: 'asleep',
    description: 'A sleeping Pokémon cannot move for one to three turns.',
    residualDamage: false,
  },
  frz: {
    name: 'Freeze',
    verb: 'froze',
    adjective: 'frozen',
    description:
      'A frozen Pokémon cannot move until it thaws, with a 20% chance to thaw at the start of each turn.',
    residualDamage: false,
  },
  psn: {
    name: 'Poison',
    verb: 'poisoned',
    adjective: 'poisoned',
    description: 'A poisoned Pokémon loses 1/8 of its max HP at the end of each turn.',
    residualDamage: true,
  },
  tox: {
    name: 'Badly Poisoned',
    verb: 'badly poisoned',
    adjective: 'badly poisoned',
    description:
      'A badly poisoned Pokémon loses 1/16 of its max HP at the end of each turn, increasing by 1/16 each turn up to 15/16.',
    residualDamage: true,
  },
};

export function statusInfo(status: string): StatusInfo {
  return (
    STATUS_INFO[status] ?? {
      name: status,
      verb: 'afflicted',
      adjective: status,
      description: `The Pokémon has the ${status} status condition.`,
      residualDamage: false,
    }
  );
}

export interface ConditionInfo {
  /** Canonical entry id suffix (e.g. `sunnyday`). */
  id: string;
  name: string;
  description: string;
  duration?: number;
}

export const WEATHER_INFO: Record<string, ConditionInfo> = {
  sunnyday: {
    id: 'sunnyday',
    name: 'Harsh Sunlight',
    description:
      'Harsh sunlight boosts the power of Fire-type moves by 50% and weakens Water-type moves by 50% for five turns.',
    duration: 5,
  },
  raindance: {
    id: 'raindance',
    name: 'Rain',
    description:
      'Rain boosts Water-type moves by 50%, weakens Fire-type moves by 50%, and lets Thunder and Hurricane always hit for five turns.',
    duration: 5,
  },
  sandstorm: {
    id: 'sandstorm',
    name: 'Sandstorm',
    description:
      'Sandstorm damages Pokémon that are not Rock, Ground or Steel types by 1/16 of their max HP at the end of each turn and boosts the Special Defense of Rock types by 50% for five turns.',
    duration: 5,
  },
  snowscape: {
    id: 'snowscape',
    name: 'Snow',
    description: 'Snow boosts the Defense of Ice-type Pokémon by 50% for five turns.',
    duration: 5,
  },
};

export const WEATHER_ALIASES: Record<string, string> = {
  sunny: 'sunnyday',
  sun: 'sunnyday',
  harshsunlight: 'sunnyday',
  sunnyday: 'sunnyday',
  rain: 'raindance',
  raindance: 'raindance',
  sand: 'sandstorm',
  sandstorm: 'sandstorm',
  snow: 'snowscape',
  snowscape: 'snowscape',
  hail: 'snowscape',
};

export const TERRAIN_INFO: Record<string, ConditionInfo> = {
  electricterrain: {
    id: 'electricterrain',
    name: 'Electric Terrain',
    description:
      'For five turns, Electric-type moves used by grounded Pokémon are boosted by 30% and grounded Pokémon cannot fall asleep.',
    duration: 5,
  },
  grassyterrain: {
    id: 'grassyterrain',
    name: 'Grassy Terrain',
    description:
      'For five turns, Grass-type moves used by grounded Pokémon are boosted by 30%, grounded Pokémon recover 1/16 of their max HP each turn, and moves like Earthquake deal half damage.',
    duration: 5,
  },
  psychicterrain: {
    id: 'psychicterrain',
    name: 'Psychic Terrain',
    description:
      'For five turns, Psychic-type moves used by grounded Pokémon are boosted by 30% and grounded Pokémon cannot be hit by priority moves.',
    duration: 5,
  },
  mistyterrain: {
    id: 'mistyterrain',
    name: 'Misty Terrain',
    description:
      'For five turns, grounded Pokémon are protected from status conditions and Dragon-type moves deal half damage to them.',
    duration: 5,
  },
};

export const SCREEN_INFO: Record<string, ConditionInfo> = {
  reflect: {
    id: 'reflect',
    name: 'Reflect',
    description: 'For five turns, physical moves used against the protected side deal half damage.',
    duration: 5,
  },
  lightscreen: {
    id: 'lightscreen',
    name: 'Light Screen',
    description: 'For five turns, special moves used against the protected side deal half damage.',
    duration: 5,
  },
  auroraveil: {
    id: 'auroraveil',
    name: 'Aurora Veil',
    description:
      'For five turns in snow, both physical and special moves used against the protected side deal half damage.',
    duration: 5,
  },
};

export const HAZARD_INFO: Record<string, ConditionInfo> = {
  stealthrock: {
    id: 'stealthrock',
    name: 'Stealth Rock',
    description:
      'Stealth Rock damages opposing Pokémon when they switch in, based on how effective Rock-type moves are against them.',
  },
  spikes: {
    id: 'spikes',
    name: 'Spikes',
    description:
      'Spikes damages grounded opposing Pokémon by 1/8, 1/6 or 1/4 of their max HP when they switch in, depending on how many layers were set.',
  },
  toxicspikes: {
    id: 'toxicspikes',
    name: 'Toxic Spikes',
    description:
      'Toxic Spikes badly poison grounded opposing Pokémon when they switch in; a second layer poisons instead, and Poison-type Pokémon absorb them.',
  },
  stickyweb: {
    id: 'stickyweb',
    name: 'Sticky Web',
    description:
      'Sticky Web lowers the Speed of grounded opposing Pokémon by one stage when they switch in.',
  },
  gmaxsteelsurge: {
    id: 'gmaxsteelsurge',
    name: 'G-Max Steelsurge',
    description:
      'Damages opposing Pokémon when they switch in, as if they were hit by a Steel-type attack.',
  },
};

export const TAILWIND_INFO: ConditionInfo = {
  id: 'tailwind',
  name: 'Tailwind',
  description: 'For four turns, the Speed of the protected side’s Pokémon is doubled.',
  duration: 4,
};

export const TRICK_ROOM_INFO: ConditionInfo = {
  id: 'trickroom',
  name: 'Trick Room',
  description: 'For five turns, slower Pokémon move first within each priority bracket.',
  duration: 5,
};

export const TERM_INFO: Record<string, ConditionInfo> = {
  stab: {
    id: 'stab',
    name: 'Same-Type Attack Bonus (STAB)',
    description:
      'A move whose type matches one of the user’s types deals 50% more damage. Terastallized Pokémon also gain STAB for their Tera type.',
  },
  tera: {
    id: 'tera',
    name: 'Terastallization',
    description:
      'Terastallizing changes a Pokémon’s type to its Tera type for the rest of the battle and powers up moves of that type. Terastal Clause forbids it in Gen 9 Monotype.',
  },
  statstages: {
    id: 'statstages',
    name: 'Stat Stages',
    description:
      'Stat stages range from -6 to +6. Each stage above 0 multiplies the stat by (2 + stage) / 2; each stage below 0 multiplies it by 2 / (2 - stage).',
  },
  priority: {
    id: 'priority',
    name: 'Move Priority',
    description:
      'Higher-priority moves act first within a turn. Most moves have priority 0; protective moves usually have positive priority.',
  },
  residual: {
    id: 'residual',
    name: 'End-of-Turn Effects',
    description:
      'After both sides act, the game resolves end-of-turn effects such as weather damage, status damage and held item healing.',
  },
  hazards: {
    id: 'hazards',
    name: 'Entry Hazards',
    description:
      'Entry hazards such as Stealth Rock, Spikes, Toxic Spikes and Sticky Web affect opposing Pokémon when they switch in.',
  },
  screens: {
    id: 'screens',
    name: 'Screens',
    description:
      'Reflect, Light Screen and Aurora Veil reduce damage from opposing moves for five turns.',
  },
  trickroom: TRICK_ROOM_INFO,
  tailwind: TAILWIND_INFO,
  supereffective: {
    id: 'supereffective',
    name: 'Type Effectiveness',
    description:
      'A move deals double damage for each attacking-type matchup the target is weak to, half damage for each resistance, and no damage if the target is immune.',
  },
  criticalhit: {
    id: 'criticalhit',
    name: 'Critical Hit',
    description: 'A critical hit deals 50% more damage (1.5×) in Gen 9.',
  },
};

export const BOOST_STATS: Record<string, string> = {
  atk: 'Attack',
  def: 'Defense',
  spa: 'Special Attack',
  spd: 'Special Defense',
  spe: 'Speed',
  accuracy: 'accuracy',
  evasion: 'evasiveness',
};

export function statLabel(stat: string): string {
  return BOOST_STATS[stat.toLowerCase()] ?? stat;
}

export const STAT_MULTIPLIERS: Record<number, number> = {
  '-6': 2 / 8,
  '-5': 2 / 7,
  '-4': 2 / 6,
  '-3': 2 / 5,
  '-2': 2 / 4,
  '-1': 2 / 3,
  0: 1,
  1: 3 / 2,
  2: 2,
  3: 2.5,
  4: 3,
  5: 3.5,
  6: 4,
};

export function formatMultiplier(stage: number): string {
  const clamped = Math.max(-6, Math.min(6, stage));
  const value = STAT_MULTIPLIERS[clamped] ?? 1;
  if (value === 1) return '1×';
  if (value >= 2) {
    const rounded = Math.round(value * 100) / 100;
    return `${Number.isInteger(rounded) ? rounded.toFixed(0) : rounded}×`;
  }
  const rounded = Math.round(value * 100) / 100;
  return `${rounded}×`;
}

export function multiplierFormula(stage: number): string {
  const clamped = Math.max(-6, Math.min(6, stage));
  if (clamped >= 0) {
    return `(2 + ${clamped}) / 2 = ${formatMultiplier(stage)}`;
  }
  return `2 / (2 - (${clamped})) = ${formatMultiplier(stage)}`;
}

const NUMBER_WORDS = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
];

export function numberWord(n: number): string {
  return NUMBER_WORDS[n] ?? String(n);
}

export function capFirst(text: string): string {
  if (!text) return text;
  return text[0]!.toUpperCase() + text.slice(1);
}

export function lowerFirst(text: string): string {
  if (!text) return text;
  // Keep the opponent's/your wording lowercase for clauses appended after a semicolon.
  return text[0]!.toLowerCase() + text.slice(1);
}

export function stripMovePrefix(effect: string): string {
  const trimmed = effect.trim();
  return /^move:\s*/i.test(trimmed) ? trimmed.replace(/^move:\s*/i, '').trim() : trimmed;
}

export function stripConditionPrefix(effect: string): string {
  return effect
    .trim()
    .replace(/^move:\s*/i, '')
    .trim();
}
