// Lightweight retrospective battle animation cues derived from already-logged battle events.
// No network assets, no prediction, no hidden-information inference.

import { getMove } from '../../../coach/src/dex';
import type { ActivePokemon, BattleEvent, SideRef, Stat } from '../../../coach/src/protocol/types';

export type BattleFxSide = 'self' | 'opponent';
export type PanelFxAnimation =
  | 'lunge-up'
  | 'lunge-down'
  | 'hit'
  | 'dodge'
  | 'faint'
  | 'switch-in'
  | 'asleep'
  | 'paralyzed'
  | 'confused'
  | 'substitute'
  | 'substitute-block'
  | 'substitute-break';

export interface PanelIncapFx {
  kind: 'slp' | 'par' | 'confusion';
  label: string;
  detail: string;
}

function incapFxForCause(cause: string | undefined): {
  animation: PanelFxAnimation;
  kind: PanelIncapFx['kind'];
  label: string;
} | null {
  const normalized = String(cause ?? '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '');
  if (normalized === 'slp' || normalized === 'sleep') {
    return { animation: 'asleep', kind: 'slp', label: 'Asleep' };
  }
  if (normalized === 'par' || normalized === 'paralysis') {
    return { animation: 'paralyzed', kind: 'par', label: 'Paralyzed' };
  }
  if (normalized === 'confusion' || normalized === 'confused') {
    return { animation: 'confused', kind: 'confusion', label: 'Confused' };
  }
  return null;
}

function isConfusionDamage(event: BattleEvent): boolean {
  return event.reportedEffects.some(
    (effect) =>
      effect.type === 'damage' &&
      String(effect.cause ?? '')
        .trim()
        .toLowerCase() === 'confusion',
  );
}

export interface PanelBoostFx {
  direction: 'up' | 'down';
  stat: string;
  stages: number;
}

export interface PanelHpFx {
  hp: number;
  hpMax: number | null;
  fainted: boolean;
}

export interface PanelItemFx {
  name: string;
  tone: 'heal' | 'damage' | 'trigger';
}

export interface PanelFx {
  animation: PanelFxAnimation | null;
  moveName: string | null;
  moveType: string | null;
  status: string | null;
  /** True when this step cures, clears, or faints away the displayed status. */
  statusCleared: boolean;
  boost: PanelBoostFx | null;
  protect: string | null;
  item: PanelItemFx | null;
  /** Incoming switch banner, e.g. "Garchomp switched in". */
  switchLabel: string | null;
  /** Species entering on a switch step; used to stage the displayed active until this step. */
  switchSpecies: string | null;
  /** HP condition reported on the switch line, before later steps change it. */
  switchHp: { hp: number; hpMax: number } | null;
  /** Outgoing species shown briefly before the incoming Pokémon enters. */
  switchOut: string | null;
  switchOutLabel: string | null;
  switchOutShiny: boolean;
  /** Missed-turn condition animation (sleep, paralysis, or confusion self-hit). */
  incap: PanelIncapFx | null;
  /** Staged Substitute presence after this step, or null when unchanged. */
  substitute: boolean | null;
  substituteNotice: string | null;
  hp: PanelHpFx | null;
}

export interface DisplayedHp {
  speciesKey: string;
  hp: number;
  hpMax: number;
  hpMaxKnown: boolean;
  fainted: boolean;
  /** Active major status shown in the status icon, staged with the animation step. */
  status: string | null;
  /** Whether the Substitute volatile is shown on the active panel. */
  substitute: boolean;
}

export interface DisplayedHpState {
  self: DisplayedHp | null;
  opponent: DisplayedHp | null;
}

export interface ProjectileFx {
  actorSide: BattleFxSide;
  actorSlot: number;
  targetSide: BattleFxSide;
  /** Primary target slot for single-target moves; null for cleave/field-wide moves. */
  targetSlot: number | null;
  /** True when the move hits multiple active Pokémon (spread/cleave). */
  cleave: boolean;
  moveType: string;
  category: 'Physical' | 'Special' | 'Status';
  sameSide: boolean;
  missed: boolean;
  outcome: 'miss' | 'no-effect' | 'critical' | null;
}

export type FieldFxKind = 'terrain' | 'hazard' | 'screen' | 'tailwind';

export interface WeatherFx {
  name: string;
  state: 'start' | 'end' | 'upkeep';
}

export interface FieldFx {
  kind: FieldFxKind;
  name: string;
  side: BattleFxSide | null;
  state: 'start' | 'end' | 'upkeep';
}

export interface BattleFxState {
  token: number;
  self: PanelFx;
  opponent: PanelFx;
  /** Per-active-slot panel effects (doubles slots 0/1; singles uses slot 0). */
  slots: {
    self: [PanelFx, PanelFx];
    opponent: [PanelFx, PanelFx];
  };
  projectile: ProjectileFx | null;
  /** Per-slot target refs of the current move, used for miss/immune dodge cues. */
  projectileTargets: Array<{ side: BattleFxSide; slot: number }>;
  weather: WeatherFx | null;
  field: FieldFx | null;
}

function slotIndexFromRef(ref: SideRef | null | undefined, fallback = 0): number {
  if (!ref?.slot) return fallback;
  return ref.slot === 'b' ? 1 : 0;
}

const STAT_LABEL: Record<Stat, string> = {
  hp: 'HP',
  atk: 'Atk',
  def: 'Def',
  spa: 'Sp. Atk',
  spd: 'Sp. Def',
  spe: 'Spe',
};

function emptyPanelFx(): PanelFx {
  return {
    animation: null,
    moveName: null,
    moveType: null,
    status: null,
    statusCleared: false,
    boost: null,
    protect: null,
    item: null,
    switchLabel: null,
    switchSpecies: null,
    switchHp: null,
    switchOut: null,
    switchOutLabel: null,
    switchOutShiny: false,
    incap: null,
    substitute: null,
    substituteNotice: null,
    hp: null,
  };
}

function weatherNameFromCause(cause: string | undefined): string | null {
  if (!cause) return null;
  const normalized = cause.trim().toLowerCase();
  if (normalized.includes('sandstorm')) return 'Sandstorm';
  if (normalized.includes('hail')) return 'Hail';
  if (normalized.includes('snow')) return 'Snow';
  if (normalized.includes('raindance') || /\brain\b/.test(normalized)) return 'RainDance';
  if (normalized.includes('sunnyday') || normalized.includes('sunny')) return 'SunnyDay';
  const ability = normalized.replace(/^ability:\s*/i, '').replace(/[^a-z0-9]/g, '');
  if (ability === 'raindish' || ability === 'dryskin') return 'RainDance';
  if (ability === 'icebody') return 'Snow';
  if (ability === 'solarpower') return 'SunnyDay';
  return null;
}

function weatherFromEvent(event: BattleEvent): WeatherFx | null {
  for (const effect of event.reportedEffects) {
    if (effect.type === 'field' && effect.effect === 'weather') {
      return { name: effect.name, state: effect.state };
    }
  }
  const rawCause = /\[from\]\s*([^|\]]+)/i.exec(event.rawMessage)?.[1];
  if (rawCause) {
    const name = weatherNameFromCause(rawCause);
    if (name) return { name, state: 'upkeep' };
  }
  for (const effect of event.reportedEffects) {
    if ('cause' in effect && effect.cause) {
      const name = weatherNameFromCause(effect.cause);
      if (name) return { name, state: 'upkeep' };
    }
  }
  return null;
}

function itemFromEvent(
  event: BattleEvent,
): { side: BattleFxSide; slot: number; name: string; tone: PanelItemFx['tone'] } | null {
  let name: string | null = null;
  let side: BattleFxSide | null = null;
  let slot = 0;
  for (const effect of event.reportedEffects) {
    if (effect.type === 'enditem' && effect.name) {
      name = effect.name;
      side = effect.target.side;
      slot = slotIndexFromRef(effect.target);
      break;
    }
  }
  const rawItem = /\[from\]\s*item:\s*([^|\]]+)/i.exec(event.rawMessage)?.[1];
  if (!name && rawItem) name = rawItem.trim();
  if (!name) {
    const activateItem = /\|-(?:activate|block)\|[^|]*\|item:\s*([^|]+)/i.exec(
      event.rawMessage,
    )?.[1];
    if (activateItem) name = activateItem.trim();
  }
  if (!name) return null;
  if (!side) {
    for (const effect of event.reportedEffects) {
      if (
        effect.type === 'damage' ||
        effect.type === 'heal' ||
        effect.type === 'status' ||
        effect.type === 'boost' ||
        effect.type === 'unboost' ||
        effect.type === 'volatile'
      ) {
        side = effect.target.side;
        slot = slotIndexFromRef(effect.target);
        break;
      }
    }
  }
  if (!side && event.actor?.side) {
    side = event.actor.side;
    slot = slotIndexFromRef(event.actor);
  }
  if (!side) return null;
  const tone: PanelItemFx['tone'] = event.reportedEffects.some((effect) => effect.type === 'heal')
    ? 'heal'
    : event.reportedEffects.some((effect) => effect.type === 'damage')
      ? 'damage'
      : 'trigger';
  return { side, slot, name, tone };
}

function isDeferredEvent(event: BattleEvent): boolean {
  // Post-upkeep replacement switches carry the residual flag but start the next visible action.
  if (event.parsed.type === 'switch') return false;
  return (
    Boolean(event.residual) || itemFromEvent(event) !== null || weatherFromEvent(event) !== null
  );
}

function switchShinyFromEvent(event: BattleEvent): boolean {
  const details = /^\|(?:switch|drag|replace)\|[^|]*\|([^|]*)/i.exec(event.rawMessage)?.[1] ?? '';
  return /(?:^|,)\s*shiny\s*(?:,|$)/i.test(details);
}

function switchHpFromEvent(event: BattleEvent): { hp: number; hpMax: number } | null {
  const condition =
    /^\|(?:switch|drag|replace)\|[^|]*\|[^|]*\|([^|]*)/i.exec(event.rawMessage)?.[1] ?? '';
  const match = /^(\d+)\/(\d+)/.exec(condition.trim());
  if (!match) return null;
  const hp = Number.parseInt(match[1] ?? '', 10);
  const hpMax = Number.parseInt(match[2] ?? '', 10);
  if (!Number.isFinite(hp) || !Number.isFinite(hpMax) || hpMax <= 0) return null;
  return { hp: Math.max(0, hp), hpMax };
}

/** Species active on each side just before the event with sequence number `beforeSeq`. */
export function activeSpeciesBefore(
  events: readonly BattleEvent[],
  beforeSeq: number,
): { self: string | null; opponent: string | null } {
  const species: { self: string | null; opponent: string | null } = {
    self: null,
    opponent: null,
  };
  for (const event of events) {
    if (event.seq >= beforeSeq) break;
    if (event.parsed.type === 'switch' && event.actor?.side && event.parsed.species) {
      species[event.actor.side] = event.parsed.species;
    }
  }
  return species;
}

/** Species active in each left/right slot just before `beforeSeq`. */
export function activeSlotSpeciesBefore(
  events: readonly BattleEvent[],
  beforeSeq: number,
): { self: Array<string | null>; opponent: Array<string | null> } {
  const slots: { self: Array<string | null>; opponent: Array<string | null> } = {
    self: [null, null],
    opponent: [null, null],
  };
  for (const event of events) {
    if (event.seq >= beforeSeq) break;
    if (event.parsed.type === 'switch' && event.actor?.side && event.parsed.species) {
      const slot = event.actor.slot === 'b' ? 1 : 0;
      while (slots[event.actor.side].length <= slot) slots[event.actor.side].push(null);
      slots[event.actor.side][slot] = event.parsed.species;
    }
  }
  return slots;
}

/** Shiny state of the active Pokémon on each side before `beforeSeq`, when logged. */
export function activeShinyBefore(
  events: readonly BattleEvent[],
  beforeSeq: number,
): { self: boolean | null; opponent: boolean | null } {
  const shiny: { self: boolean | null; opponent: boolean | null } = {
    self: null,
    opponent: null,
  };
  for (const event of events) {
    if (event.seq >= beforeSeq) break;
    if (event.parsed.type === 'switch' && event.actor?.side) {
      shiny[event.actor.side] = switchShinyFromEvent(event);
    }
  }
  return shiny;
}

/** Shiny state of each left/right active slot before `beforeSeq`, when logged. */
export function activeSlotShinyBefore(
  events: readonly BattleEvent[],
  beforeSeq: number,
): { self: boolean[]; opponent: boolean[] } {
  const shiny: { self: boolean[]; opponent: boolean[] } = {
    self: [false, false],
    opponent: [false, false],
  };
  for (const event of events) {
    if (event.seq >= beforeSeq) break;
    if (event.parsed.type === 'switch' && event.actor?.side) {
      const slot = event.actor.slot === 'b' ? 1 : 0;
      while (shiny[event.actor.side].length <= slot) shiny[event.actor.side].push(false);
      shiny[event.actor.side][slot] = switchShinyFromEvent(event);
    }
  }
  return shiny;
}

function deferredGroupKey(event: BattleEvent): string {
  const item = itemFromEvent(event);
  if (item) return `item:${item.side}:${item.name.toLowerCase()}`;
  const weather = weatherFromEvent(event);
  if (weather) return `weather:${weather.name.toLowerCase()}`;
  return `residual:${event.id}`;
}

function hpSpeciesKey(species: string): string {
  return species.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Initial or synced displayed HP for an active Pokemon. */
export function displayedHpFromActive(
  pokemon: ActivePokemon | null | undefined,
): DisplayedHp | null {
  if (!pokemon) return null;
  const hpMax = pokemon.hpMax > 0 ? pokemon.hpMax : Math.max(0, pokemon.hp);
  const hp = Math.max(0, Math.min(hpMax, pokemon.hp));
  return {
    speciesKey: hpSpeciesKey(pokemon.species),
    hp,
    hpMax,
    hpMaxKnown: Boolean(pokemon.hpMaxKnown),
    fainted: pokemon.fainted || hp <= 0,
    status: pokemon.status,
    substitute: !pokemon.fainted && hp > 0 && pokemon.substitute === true,
  };
}

export function syncDisplayedHp(actives: {
  self: ActivePokemon | null | undefined;
  opponent: ActivePokemon | null | undefined;
}): DisplayedHpState {
  return {
    self: displayedHpFromActive(actives.self),
    opponent: displayedHpFromActive(actives.opponent),
  };
}

/** Keep displayed HP for the same active species, resetting when the active switches. */
export function alignDisplayedHpWithActives(
  current: DisplayedHpState,
  actives: {
    self: ActivePokemon | null | undefined;
    opponent: ActivePokemon | null | undefined;
  },
): DisplayedHpState {
  const align = (
    existing: DisplayedHp | null,
    active: ActivePokemon | null | undefined,
  ): DisplayedHp | null => {
    const fresh = displayedHpFromActive(active);
    if (!fresh) return null;
    return existing && existing.speciesKey === fresh.speciesKey ? existing : fresh;
  };
  const self = align(current.self, actives.self);
  const opponent = align(current.opponent, actives.opponent);
  if (self === current.self && opponent === current.opponent) return current;
  return { self, opponent };
}

/** Apply the delayed HP and status changes carried by one panel's completed animation step. */
export function displayedHpAfterPanelFx(
  existing: DisplayedHp | null,
  panelFx: PanelFx | null,
  active: ActivePokemon | null | undefined,
): DisplayedHp | null {
  if (!active || !panelFx) return existing;
  const key = hpSpeciesKey(active.species);
  if (existing && existing.speciesKey !== key) return existing;
  const base = existing ?? {
    speciesKey: key,
    hp: active.hp,
    hpMax: active.hpMax,
    hpMaxKnown: Boolean(active.hpMaxKnown),
    fainted: active.fainted,
    status: active.status,
    substitute: active.substitute === true,
  };
  const hpFx = panelFx.hp;
  let hp = base.hp;
  let hpMax = base.hpMax;
  let hpMaxKnown = base.hpMaxKnown;
  let fainted = base.fainted;
  if (hpFx) {
    const fallbackMax = base.hpMax > 0 ? base.hpMax : active.hpMax;
    hpMax = hpFx.hpMax && hpFx.hpMax > 0 ? hpFx.hpMax : fallbackMax;
    const safeMax = hpMax > 0 ? hpMax : active.hp;
    hp = Math.max(0, Math.min(safeMax, hpFx.hp));
    hpMax = safeMax;
    if (hpFx.hpMax && hpFx.hpMax > 0) {
      hpMaxKnown = hpMaxKnown && hpFx.hpMax === base.hpMax;
    }
    fainted = hpFx.fainted || hp <= 0;
  }
  let status = base.status;
  if (panelFx.status !== null) {
    status = panelFx.status;
  } else if (panelFx.statusCleared || panelFx.animation === 'faint') {
    status = null;
  }
  let substitute = base.substitute;
  if (panelFx.substitute !== null) substitute = panelFx.substitute;
  if (panelFx.animation === 'faint' || fainted) substitute = false;
  if (
    existing &&
    hp === base.hp &&
    hpMax === base.hpMax &&
    hpMaxKnown === base.hpMaxKnown &&
    fainted === base.fainted &&
    status === base.status &&
    substitute === base.substitute
  ) {
    return existing;
  }
  return { speciesKey: key, hp, hpMax, hpMaxKnown, fainted, status, substitute };
}

/** Apply the delayed HP and status changes carried by a completed animation step. */
export function displayedHpAfterFx(
  current: DisplayedHpState,
  fx: BattleFxState,
  actives: {
    self: ActivePokemon | null | undefined;
    opponent: ActivePokemon | null | undefined;
  },
): DisplayedHpState {
  const self = displayedHpAfterPanelFx(current.self, fx.self, actives.self);
  const opponent = displayedHpAfterPanelFx(current.opponent, fx.opponent, actives.opponent);
  if (self === current.self && opponent === current.opponent) return current;
  return { self, opponent };
}

/** Return a copy of the active Pokemon using the delayed displayed HP and status values. */
export function activeWithDisplayedHp(
  pokemon: ActivePokemon | null,
  displayed: DisplayedHp | null,
): ActivePokemon | null {
  if (!pokemon || !displayed || displayed.speciesKey !== hpSpeciesKey(pokemon.species)) {
    return pokemon;
  }
  const hpMax = displayed.hpMax > 0 ? displayed.hpMax : pokemon.hpMax;
  const hp = Math.max(0, Math.min(hpMax, displayed.hp));
  const hpPercent = hpMax > 0 ? Math.max(0, Math.min(100, Math.round((hp / hpMax) * 100))) : 0;
  return {
    ...pokemon,
    hp,
    hpMax,
    hpMaxKnown: Boolean(displayed.hpMaxKnown && pokemon.hpMaxKnown),
    hpPercent,
    status: displayed.status,
    fainted: displayed.fainted || hp <= 0,
    substitute: displayed.substitute && hp > 0,
  };
}

function otherSide(side: BattleFxSide): BattleFxSide {
  return side === 'self' ? 'opponent' : 'self';
}

function normalizeCategory(category: unknown): 'Physical' | 'Special' | 'Status' {
  const value = typeof category === 'string' ? category.toLowerCase() : '';
  if (value === 'physical') return 'Physical';
  if (value === 'special') return 'Special';
  return 'Status';
}

function moveFxInfo(name: string): {
  type: string;
  category: 'Physical' | 'Special' | 'Status';
  target: string;
} {
  try {
    const move = getMove(name);
    if (move?.exists) {
      return {
        type: move.type || 'Normal',
        category: normalizeCategory((move as { category?: string }).category),
        target: typeof move.target === 'string' ? move.target : '',
      };
    }
  } catch {
    // Fall back to neutral defaults for unknown move names.
  }
  return { type: 'Normal', category: 'Physical', target: '' };
}

function moveTargetSide(
  actorSide: BattleFxSide,
  info: ReturnType<typeof moveFxInfo>,
): BattleFxSide {
  const target = info.target.trim().toLowerCase();
  if (
    target === 'allyside' ||
    target === 'adjacentally' ||
    target === 'adjacentallyorself' ||
    target === 'allyteam' ||
    target === 'self' ||
    target === 'all'
  ) {
    return actorSide;
  }
  if (
    target === 'foeside' ||
    target === 'adjacentfoe' ||
    target === 'normal' ||
    target === 'any' ||
    target === 'randomnormal' ||
    target === 'alladjacent' ||
    target === 'alladjacentfoes' ||
    target === 'scripted'
  ) {
    return otherSide(actorSide);
  }
  return info.category === 'Status' ? actorSide : otherSide(actorSide);
}

export function formatBoostLabel(boost: PanelBoostFx): string {
  const stat = STAT_LABEL[boost.stat as Stat] ?? boost.stat.toUpperCase();
  const stages = Number.isFinite(boost.stages) ? Math.abs(boost.stages) : 0;
  const sign = boost.direction === 'down' ? '-' : '+';
  return `${stat} ${sign}${stages}`;
}

function eventHasFx(event: BattleEvent): boolean {
  if (
    event.parsed.type === 'move' ||
    event.parsed.type === 'faint' ||
    event.parsed.type === 'switch'
  ) {
    return Boolean(event.actor?.side);
  }
  if (/^\|-crit(\||$)/i.test(event.rawMessage)) return true;
  if (itemFromEvent(event) || weatherFromEvent(event)) return true;
  return event.reportedEffects.some(
    (effect) =>
      effect.type === 'damage' ||
      effect.type === 'heal' ||
      effect.type === 'status' ||
      effect.type === 'curestatus' ||
      effect.type === 'miss' ||
      effect.type === 'immune' ||
      effect.type === 'boost' ||
      effect.type === 'unboost' ||
      effect.type === 'protect' ||
      effect.type === 'field' ||
      effect.type === 'faint' ||
      effect.type === 'substitute' ||
      (effect.type === 'cant' && incapFxForCause(effect.cause) !== null),
  );
}

function applyEventFx(
  fx: BattleFxState,
  event: BattleEvent,
  previousSpecies: string | null = null,
  previousShiny = false,
): boolean {
  let touched = false;
  const slotPanel = (side: BattleFxSide, slotIndex: number): PanelFx =>
    fx.slots[side][slotIndex === 1 ? 1 : 0]!;
  const updateRefPanels = (ref: SideRef, update: (panel: PanelFx) => void): void => {
    update(fx[ref.side]);
    update(slotPanel(ref.side, slotIndexFromRef(ref)));
  };

  if (event.parsed.type === 'move') {
    const actorSide = event.actor?.side;
    if (actorSide) {
      const actorSlot = slotIndexFromRef(event.actor);
      const info = moveFxInfo(event.parsed.name);
      const explicitTarget = event.parsed.target as SideRef | undefined;
      const targetSide = explicitTarget?.side ?? moveTargetSide(actorSide, info);
      const targetType = info.target.trim().toLowerCase();
      for (const panel of [fx[actorSide], slotPanel(actorSide, actorSlot)]) {
        panel.moveName = event.parsed.name;
        panel.moveType = info.type;
        if (panel.animation !== 'faint') {
          panel.animation = actorSide === 'self' ? 'lunge-up' : 'lunge-down';
        }
      }
      const announcedMiss = /\[miss\]/i.test(event.rawMessage);
      const isSideFieldTarget =
        targetType === 'foeside' || targetType === 'allyside' || targetType === 'allyteam';
      const isCleaveTarget =
        targetType === 'alladjacentfoes' || targetType === 'alladjacent' || targetType === 'all';
      const targetRefs: Array<{ side: BattleFxSide; slot: number }> = [];
      if (targetType === 'alladjacentfoes') {
        targetRefs.push({ side: otherSide(actorSide), slot: 0 });
        targetRefs.push({ side: otherSide(actorSide), slot: 1 });
      } else if (targetType === 'alladjacent') {
        targetRefs.push({ side: otherSide(actorSide), slot: 0 });
        targetRefs.push({ side: otherSide(actorSide), slot: 1 });
        targetRefs.push({ side: actorSide, slot: actorSlot === 0 ? 1 : 0 });
      } else if (targetType === 'all') {
        targetRefs.push({ side: 'self', slot: 0 });
        targetRefs.push({ side: 'self', slot: 1 });
        targetRefs.push({ side: 'opponent', slot: 0 });
        targetRefs.push({ side: 'opponent', slot: 1 });
      } else if (!isSideFieldTarget) {
        const resolvedSide = explicitTarget?.side ?? targetSide;
        const resolvedSlot = explicitTarget
          ? slotIndexFromRef(explicitTarget, resolvedSide === actorSide ? actorSlot : 0)
          : resolvedSide === actorSide
            ? actorSlot
            : 0;
        targetRefs.push({ side: resolvedSide, slot: resolvedSlot });
      }
      const impactRefs = isCleaveTarget
        ? targetRefs.filter((target) => !(target.side === actorSide && target.slot === actorSlot))
        : targetRefs;
      for (const target of impactRefs) {
        if (target.side === actorSide && target.slot === actorSlot) continue;
        const panel = slotPanel(target.side, target.slot);
        if (panel.animation !== 'faint') {
          panel.animation = announcedMiss
            ? 'dodge'
            : info.category === 'Status'
              ? panel.animation
              : 'hit';
        }
        if (target.side !== actorSide && fx[target.side].animation !== 'faint') {
          fx[target.side].animation = announcedMiss
            ? 'dodge'
            : info.category === 'Status'
              ? fx[target.side].animation
              : 'hit';
        }
      }
      const targetSlot =
        !isCleaveTarget && !isSideFieldTarget && targetRefs.length > 0 ? targetRefs[0]!.slot : null;
      fx.projectileTargets = impactRefs;
      fx.projectile = {
        actorSide,
        actorSlot,
        targetSide,
        targetSlot,
        cleave: isCleaveTarget,
        moveType: info.type,
        category: info.category,
        sameSide: actorSide === targetSide,
        missed: announcedMiss,
        outcome: announcedMiss ? 'miss' : null,
      };
      touched = true;
    }
  }

  if (event.parsed.type === 'switch') {
    const side = event.actor?.side;
    if (side) {
      const species = event.parsed.species || 'A Pok\u00e9mon';
      const command = /^\|(switch|drag|replace)\|/i.exec(event.rawMessage)?.[1]?.toLowerCase();
      const switchLabel =
        command === 'drag'
          ? `${species} was dragged in`
          : command === 'replace'
            ? `${species} was revealed`
            : `${species} switched in`;
      const switchHp = switchHpFromEvent(event);
      const outgoing =
        command === 'replace'
          ? null
          : previousSpecies && hpSpeciesKey(previousSpecies) !== hpSpeciesKey(species)
            ? previousSpecies
            : null;
      const updateSwitch = (panel: PanelFx): void => {
        panel.animation = 'switch-in';
        panel.switchLabel = switchLabel;
        panel.switchSpecies = species;
        panel.switchHp = switchHp;
        panel.switchOut = outgoing;
        panel.switchOutShiny = outgoing ? previousShiny : false;
        panel.switchOutLabel = outgoing
          ? command === 'drag'
            ? `${outgoing} was dragged out`
            : `${outgoing} switched out`
          : null;
      };
      updateRefPanels(event.actor!, updateSwitch);
      touched = true;
    }
  }

  const itemInfo = itemFromEvent(event);
  if (itemInfo) {
    const item = { name: itemInfo.name, tone: itemInfo.tone };
    fx[itemInfo.side].item = item;
    slotPanel(itemInfo.side, itemInfo.slot).item = item;
    touched = true;
  }
  const weatherInfo = weatherFromEvent(event);
  if (weatherInfo) {
    fx.weather = weatherInfo;
    touched = true;
  }
  if (/^\|-crit(\||$)/i.test(event.rawMessage) && fx.projectile) {
    if (fx.projectile.outcome === null) fx.projectile.outcome = 'critical';
    touched = true;
  }

  for (const effect of event.reportedEffects) {
    if (effect.type === 'damage') {
      const confusionSelfHit =
        String(effect.cause ?? '')
          .trim()
          .toLowerCase() === 'confusion';
      updateRefPanels(effect.target, (panel) => {
        if (confusionSelfHit) {
          if (panel.animation !== 'faint' && panel.animation !== 'switch-in') {
            panel.animation = 'confused';
          }
          panel.incap = {
            kind: 'confusion',
            label: 'Confused',
            detail: 'Hurt itself in confusion',
          };
        } else if (
          panel.animation !== 'faint' &&
          panel.animation !== 'switch-in' &&
          panel.animation !== 'substitute' &&
          panel.animation !== 'substitute-block' &&
          panel.animation !== 'substitute-break'
        ) {
          panel.animation = 'hit';
        }
        panel.hp = {
          hp: effect.hpAfter,
          hpMax: effect.hpMax > 0 ? effect.hpMax : null,
          fainted: effect.hpAfter <= 0,
        };
      });
      touched = true;
    } else if (effect.type === 'cant') {
      const info = incapFxForCause(effect.cause);
      if (info) {
        updateRefPanels(effect.target, (panel) => {
          if (panel.animation !== 'faint') panel.animation = info.animation;
          panel.incap = {
            kind: info.kind,
            label: info.label,
            detail: "Can't move",
          };
        });
        touched = true;
      }
    } else if (effect.type === 'heal') {
      updateRefPanels(effect.target, (panel) => {
        panel.hp = {
          hp: effect.hpAfter,
          hpMax: effect.hpMax > 0 ? effect.hpMax : null,
          fainted: false,
        };
      });
      touched = true;
    } else if (effect.type === 'status') {
      updateRefPanels(effect.target, (panel) => {
        panel.status = effect.status;
        panel.statusCleared = false;
      });
      touched = true;
    } else if (effect.type === 'curestatus') {
      updateRefPanels(effect.target, (panel) => {
        panel.status = null;
        panel.statusCleared = true;
      });
      touched = true;
    } else if (effect.type === 'miss' || effect.type === 'immune') {
      if (fx.projectile) {
        fx.projectile.missed = true;
        fx.projectile.outcome = effect.type === 'immune' ? 'no-effect' : 'miss';
        for (const target of fx.projectileTargets) {
          if (target.side === fx.projectile.actorSide && target.side === fx.projectile.targetSide) {
            continue;
          }
          const panel = slotPanel(target.side, target.slot);
          if (panel.animation !== 'faint') panel.animation = 'dodge';
        }
        if (fx.projectile.targetSide !== fx.projectile.actorSide) {
          const aggregate = fx[fx.projectile.targetSide];
          if (aggregate.animation !== 'faint') aggregate.animation = 'dodge';
        }
        touched = true;
      } else if (effect.type === 'immune') {
        updateRefPanels(effect.target, (panel) => {
          if (panel.animation !== 'faint') panel.animation = 'dodge';
        });
        touched = true;
      }
    } else if (effect.type === 'boost' || effect.type === 'unboost') {
      updateRefPanels(effect.target, (panel) => {
        panel.boost = {
          direction: effect.type === 'boost' ? 'up' : 'down',
          stat: effect.stat,
          stages: effect.stages,
        };
      });
      touched = true;
    } else if (effect.type === 'protect') {
      updateRefPanels(effect.target, (panel) => {
        panel.protect = effect.name || 'Protect';
      });
      touched = true;
    } else if (effect.type === 'field') {
      if (effect.effect === 'weather') {
        fx.weather = { name: effect.name, state: effect.state };
      } else {
        fx.field = {
          kind: effect.effect,
          name: effect.name,
          side: effect.side ?? null,
          state: effect.state,
        };
      }
      touched = true;
    } else if (effect.type === 'faint') {
      updateRefPanels(effect.target, (panel) => {
        panel.animation = 'faint';
        panel.status = null;
        panel.statusCleared = true;
        panel.boost = null;
        panel.protect = null;
        panel.substitute = false;
        panel.hp = {
          hp: 0,
          hpMax: panel.hp?.hpMax ?? null,
          fainted: true,
        };
      });
      touched = true;
    } else if (effect.type === 'substitute') {
      updateRefPanels(effect.target, (panel) => {
        if (effect.state === 'start') {
          if (panel.animation !== 'faint') panel.animation = 'substitute';
          panel.substitute = true;
          panel.substituteNotice = 'Substitute in place';
        } else if (effect.state === 'hold') {
          if (panel.animation !== 'faint') panel.animation = 'substitute-block';
          panel.substitute = true;
          panel.substituteNotice = 'Substitute took the hit';
        } else {
          if (panel.animation !== 'faint') panel.animation = 'substitute-break';
          panel.substitute = false;
          panel.substituteNotice = 'Substitute broke';
        }
      });
      touched = true;
    }
  }

  if (event.parsed.type === 'faint' && event.actor?.side) {
    updateRefPanels(event.actor, (panel) => {
      panel.animation = 'faint';
      panel.status = null;
      panel.statusCleared = true;
      panel.boost = null;
      panel.protect = null;
      panel.substitute = false;
      panel.hp = {
        hp: 0,
        hpMax: panel.hp?.hpMax ?? null,
        fainted: true,
      };
    });
    touched = true;
  }

  return touched;
}

function createFxStep(): BattleFxState {
  return {
    token: 0,
    self: emptyPanelFx(),
    opponent: emptyPanelFx(),
    slots: {
      self: [emptyPanelFx(), emptyPanelFx()],
      opponent: [emptyPanelFx(), emptyPanelFx()],
    },
    projectile: null,
    projectileTargets: [],
    weather: null,
    field: null,
  };
}

function isPrimaryHitDamage(event: BattleEvent, fx: BattleFxState): boolean {
  const projectile = fx.projectile;
  if (!projectile || projectile.missed || projectile.actorSide === projectile.targetSide) {
    return false;
  }
  return event.reportedEffects.some(
    (effect) =>
      effect.type === 'damage' && !effect.cause && effect.target.side === projectile.targetSide,
  );
}

function isHitModifierEvent(event: BattleEvent): boolean {
  if (/^\|-crit(\||$)/i.test(event.rawMessage)) return true;
  return event.reportedEffects.some((effect) => effect.type === 'miss');
}

/**
 * Derive one ordered animation step per move or switch plus trailing end-of-turn steps for item
 * triggers, weather effects, and residual damage/healing so those happen after both moves resolve.
 */
export function deriveBattleFxSequence(
  events: readonly BattleEvent[],
  tokenStart: number,
  options: {
    initialActives?: Partial<Record<BattleFxSide, string | null>>;
    initialShiny?: Partial<Record<BattleFxSide, boolean | null>>;
    initialSlotActives?: Partial<Record<BattleFxSide, Array<string | null>>>;
    initialSlotShiny?: Partial<Record<BattleFxSide, boolean[]>>;
  } = {},
): BattleFxState[] {
  const primary: BattleFxState[] = [];
  const trailing: BattleFxState[] = [];
  let currentPrimary: BattleFxState | null = null;
  let currentTrailing: BattleFxState | null = null;
  let trailingKey: string | null = null;
  let currentMoveEvent: BattleEvent | null = null;
  let currentHitResolved = false;
  const slotSpecies: Record<BattleFxSide, Array<string | null>> = {
    self: options.initialSlotActives?.self
      ? [...options.initialSlotActives.self]
      : [options.initialActives?.self ?? null, null],
    opponent: options.initialSlotActives?.opponent
      ? [...options.initialSlotActives.opponent]
      : [options.initialActives?.opponent ?? null, null],
  };
  const slotShiny: Record<BattleFxSide, boolean[]> = {
    self: options.initialSlotShiny?.self
      ? [...options.initialSlotShiny.self]
      : [options.initialShiny?.self === true, false],
    opponent: options.initialSlotShiny?.opponent
      ? [...options.initialSlotShiny.opponent]
      : [options.initialShiny?.opponent === true, false],
  };
  const switchSlot = (event: BattleEvent): number => (event.actor?.slot === 'b' ? 1 : 0);
  const previousSwitchSpecies = (event: BattleEvent): string | null => {
    if (event.parsed.type !== 'switch' || !event.actor?.side) return null;
    const slots = slotSpecies[event.actor.side];
    while (slots.length <= switchSlot(event)) slots.push(null);
    return slots[switchSlot(event)] ?? null;
  };
  const previousSwitchShiny = (event: BattleEvent): boolean => {
    if (event.parsed.type !== 'switch' || !event.actor?.side) return false;
    const shiny = slotShiny[event.actor.side];
    while (shiny.length <= switchSlot(event)) shiny.push(false);
    return shiny[switchSlot(event)] ?? false;
  };
  const recordSwitch = (event: BattleEvent): void => {
    if (event.parsed.type === 'switch' && event.actor?.side && event.parsed.species) {
      const slot = switchSlot(event);
      const species = slotSpecies[event.actor.side];
      const shiny = slotShiny[event.actor.side];
      while (species.length <= slot) species.push(null);
      while (shiny.length <= slot) shiny.push(false);
      species[slot] = event.parsed.species;
      shiny[slot] = switchShinyFromEvent(event);
    }
  };

  for (const event of events) {
    if (!eventHasFx(event)) continue;
    // Initial lead switches have no outgoing Pokémon, so there is no switch transition to show.
    // In doubles the opening turn contains two switches per side (a/b), so treat every opening
    // turn-0 switch as lead setup instead of only the first switch for each side.
    if (
      event.parsed.type === 'switch' &&
      (event.turn === 0 || previousSwitchSpecies(event) === null)
    ) {
      recordSwitch(event);
      continue;
    }
    if (isDeferredEvent(event)) {
      const key = deferredGroupKey(event);
      if (!currentTrailing || key !== trailingKey) {
        currentTrailing = createFxStep();
        trailing.push(currentTrailing);
        trailingKey = key;
      }
      applyEventFx(
        currentTrailing,
        event,
        previousSwitchSpecies(event),
        previousSwitchShiny(event),
      );
      recordSwitch(event);
      continue;
    }
    const isFaint =
      event.parsed.type === 'faint' ||
      event.reportedEffects.some((effect) => effect.type === 'faint');
    if (isFaint && currentPrimary) {
      // Fainting happens after taking damage: give the faint its own step so it cannot replace
      // the hit/damage animation or start fading the Pok�mon before the damage resolves.
      currentPrimary = createFxStep();
      primary.push(currentPrimary);
      currentMoveEvent = null;
      currentHitResolved = false;
    }
    const isMove = event.parsed.type === 'move';
    const isSwitch = event.parsed.type === 'switch';
    const isMissedTurn =
      isConfusionDamage(event) ||
      event.reportedEffects.some(
        (effect) => effect.type === 'cant' && incapFxForCause(effect.cause) !== null,
      );
    if (isMove || isSwitch || isMissedTurn) {
      currentPrimary = createFxStep();
      if (isSwitch && trailing.length > 0) {
        // Post-upkeep replacement switches happen after residual effects in the log.
        trailing.push(currentPrimary);
        currentTrailing = null;
        trailingKey = null;
      } else {
        primary.push(currentPrimary);
      }
      currentMoveEvent = isMove ? event : null;
      currentHitResolved = false;
    } else if (currentPrimary && currentMoveEvent && currentHitResolved) {
      const nextHit = isPrimaryHitDamage(event, currentPrimary) || isHitModifierEvent(event);
      if (nextHit) {
        currentPrimary = createFxStep();
        applyEventFx(currentPrimary, currentMoveEvent);
        primary.push(currentPrimary);
        currentHitResolved = false;
      }
    } else if (!currentPrimary) {
      currentPrimary = createFxStep();
      primary.push(currentPrimary);
      currentMoveEvent = null;
      currentHitResolved = false;
    }
    if (currentPrimary) {
      applyEventFx(currentPrimary, event, previousSwitchSpecies(event), previousSwitchShiny(event));
      recordSwitch(event);
      if (!isMove && isPrimaryHitDamage(event, currentPrimary)) {
        currentHitResolved = true;
      }
    }
  }

  const steps = [...primary, ...trailing];
  steps.forEach((step, index) => {
    step.token = tokenStart + index;
  });
  return steps;
}

/**
 * Derive the first transient animation cue from newly received battle events.
 * Returns null when the batch has nothing visually animate-able.
 */
export function deriveBattleFx(
  events: readonly BattleEvent[],
  token: number,
): BattleFxState | null {
  return deriveBattleFxSequence(events, token)[0] ?? null;
}

/** Panel classes for lunge/hit/dodge/faint cues; parity alternates so repeated cues restart cleanly. */
export function panelFxClass(fx: BattleFxState | null, side: BattleFxSide): string {
  if (!fx) return '';
  const animation = fx[side].animation;
  if (!animation) return '';
  const delayedHit =
    animation === 'hit' &&
    fx.projectile !== null &&
    !fx.projectile.missed &&
    fx.projectile.targetSide === side &&
    fx.projectile.actorSide !== side
      ? ' fx-hit-delayed'
      : '';
  return `fx-${animation}${delayedHit} fx-parity-${fx.token % 2 === 0 ? 'a' : 'b'}`;
}

export function panelFxForSlot(
  fx: BattleFxState | null,
  side: BattleFxSide,
  slotIndex: number,
): PanelFx | null {
  if (!fx) return null;
  return fx.slots[side][slotIndex === 1 ? 1 : 0] ?? null;
}

/** Per-slot panel animation class for doubles (slot 0/1); singles uses slot 0. */
export function panelFxClassForSlot(
  fx: BattleFxState | null,
  side: BattleFxSide,
  slotIndex: number,
): string {
  if (!fx) return '';
  const index = slotIndex === 1 ? 1 : 0;
  const animation = fx.slots[side][index]?.animation ?? null;
  if (!animation) return '';
  const delayedHit =
    animation === 'hit' &&
    fx.projectile !== null &&
    !fx.projectile.missed &&
    fx.projectile.targetSide === side &&
    fx.projectile.actorSide !== side
      ? ' fx-hit-delayed'
      : '';
  return `fx-${animation}${delayedHit} fx-parity-${fx.token % 2 === 0 ? 'a' : 'b'}`;
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}
