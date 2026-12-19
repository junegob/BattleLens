// Shared protocol, battle, and helper types matching specs/001-monotype-learning-client/data-model.md.

export type Stat = 'hp' | 'atk' | 'def' | 'spa' | 'spd' | 'spe';
export type TypeName = string;
export type AttackingType = TypeName;
export type DefendingType = TypeName;

/**
 * `slot` is the active position within a side (`a` = first/only active, `b` = second active).
 * Omitted when the message refers to the side as a whole.
 */
export interface SideRef {
  side: 'self' | 'opponent';
  slot?: 'a' | 'b';
}

/** Display name only; no account id, no history, never carried across battles. */
export interface PlayerInfo {
  name: string;
}

/** Server-reported timer/grace state; display only, never acted on automatically. */
export interface TimerState {
  turnSecondsLeft: number | null;
  totalSecondsLeft: number | null;
  inGrace: boolean;
}

/** One expandable detail row inside a Coach Card. */
export interface DetailItem {
  label: string;
  value: string;
  kind: 'number' | 'text' | 'formula';
}

export type ReferenceEntryKind =
  | 'species'
  | 'move'
  | 'ability'
  | 'item'
  | 'type'
  | 'status'
  | 'weather'
  | 'terrain'
  | 'screen'
  | 'hazard'
  | 'boost'
  | 'term';

/** Link from a Coach Card to a Reference Entry resolved in CoachResult.referenceEntries. */
export interface ReferenceEntryRef {
  kind: ReferenceEntryKind;
  entryId: string;
  label: string;
}

/** Pinned package versions plus build time; one canonical shape everywhere. */
export interface DataVersion {
  pkmnDex: string;
  pkmnSim: string;
  clientPin: string;
  generatedAt: string;
}

export type BattleResult = 'win' | 'loss' | 'tie' | null;

export interface ActivePokemon {
  species: string;
  /** Displayed nickname (or species name when the Pokemon is not nicknamed). */
  nickname?: string;
  level: number | null;
  hp: number;
  hpMax: number;
  /** True when hp/hpMax are the actual totals (own request secret), not percentage-placeholder 100. */
  hpMaxKnown: boolean;
  hpPercent: number;
  status: string | null;
  boosts: Record<Stat, number>;
  ability: string | null;
  item: string | null;
  /** True when the revealed item has been consumed, used up, or knocked off. */
  itemRemoved: boolean;
  teraType: string | null;
  terastallized: boolean;
  shiny: boolean;
  fainted: boolean;
  /** Volatile confusion condition on the active Pokemon, when revealed. */
  confusion?: boolean;
  /** Whether the active Pokemon currently has a Substitute in place. */
  substitute?: boolean;
}

/** One party member's publicly known (or own-side) condition for the battle HUD strips. */
export interface PartyPokemon {
  species: string;
  /** Revealed or own-side nickname when it differs from the species name. */
  nickname?: string | null;
  shiny: boolean;
  hp: number | null;
  hpMax: number | null;
  /** True when hpMax is the actual total HP, not a percentage-placeholder 100. */
  hpMaxKnown: boolean;
  hpPercent: number | null;
  status: string | null;
  fainted: boolean;
  active: boolean;
  /** True only when HP/status have actually been revealed (own requests or opponent public events). */
  healthKnown: boolean;
}

/** Request-provided details for one of the player's own Pokemon (never opponent scouting). */
export interface OwnPokemonDetails {
  species: string;
  nickname?: string | null;
  level: number | null;
  ability: string | null;
  item: string | null;
  teraType: string | null;
  stats: Partial<Record<Stat, number>> | null;
  /** Move ids from the player's own request. */
  moves: string[];
}

export interface BattleProjection {
  /** First/primary active on each side (singles or the first doubles slot). */
  actives: { self: ActivePokemon | null; opponent: ActivePokemon | null };
  /** Per-slot active Pokémon for doubles/multi-active formats; singles has one entry. */
  activeSlots: {
    self: Array<ActivePokemon | null>;
    opponent: Array<ActivePokemon | null>;
  };
  party: { self: PartyPokemon[]; opponent: PartyPokemon[] };
  /** Player-side request details (moves, stats, ability, item, Tera) when a request was seen. */
  ownTeam?: OwnPokemonDetails[];
  field: {
    weather: string | null;
    terrain: string | null;
    pseudoWeather: string[];
    hazards: { self: string[]; opponent: string[] };
    screens: { self: string[]; opponent: string[] };
    tailwind: { self: boolean; opponent: boolean };
  };
  remaining: { self: string[]; opponent: string[] };
  remainingShiny: { self: boolean[]; opponent: boolean[] };
  turn: number;
  timer: TimerState | null;
  result: BattleResult;
}

/** Alias named in data-model.md; BattleProjection is the canonical name in contracts. */
export type BattleStateProjection = BattleProjection;

export type BattleEventKind = 'move' | 'switch' | 'faint' | 'turn' | 'end' | 'other' | 'unknown';

export type ParsedEventPayload =
  | { type: 'move'; name: string; moveId: string; target?: SideRef; fromEffect?: string }
  | { type: 'switch'; pokemon: string; species: string; from?: 'self' | 'opponent' | 'recycle' }
  | { type: 'faint'; pokemon: string }
  | { type: 'turn'; turn: number }
  | { type: 'end'; winner: 'self' | 'opponent' | 'tie' | 'none'; reason?: string }
  | { type: 'other'; subtype: string }
  | { type: 'raw'; raw: string };

export type ReportedEffect =
  | {
      type: 'damage';
      target: SideRef;
      amount: number;
      hpAfter: number;
      hpMax: number;
      percent: number;
      cause?: string;
    }
  | {
      type: 'heal';
      target: SideRef;
      amount: number;
      hpAfter: number;
      hpMax: number;
      percent: number;
      cause?: string;
    }
  | { type: 'status'; target: SideRef; status: string; cause?: string }
  | { type: 'curestatus'; target: SideRef; status: string; cause?: string }
  | { type: 'boost' | 'unboost'; target: SideRef; stat: Stat; stages: number; cause?: string }
  | { type: 'protect'; target: SideRef; name: string }
  | { type: 'faint'; target: SideRef }
  | { type: 'substitute'; target: SideRef; state: 'start' | 'hold' | 'end' }
  | {
      type: 'fail' | 'immune' | 'miss' | 'activate' | 'prepare' | 'cant';
      target: SideRef;
      cause?: string;
    }
  | {
      type: 'field';
      effect: 'weather' | 'terrain' | 'hazard' | 'screen' | 'tailwind';
      name: string;
      side?: 'self' | 'opponent';
      state: 'start' | 'end' | 'upkeep';
    }
  | { type: 'volatile' | 'enditem' | 'endability'; target: SideRef; name: string };

export interface BattleEvent {
  id: string;
  turn: number;
  kind: BattleEventKind;
  actor: SideRef | null;
  target: SideRef | null;
  rawMessage: string;
  parsed: ParsedEventPayload;
  reportedEffects: ReportedEffect[];
  seq: number;
  /** True once the battle log has entered the end-of-turn residual phase. */
  residual?: boolean;
}
