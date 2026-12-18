// Lightweight retrospective battle animation cues derived from already-logged battle events.
// No network assets, no prediction, no hidden-information inference.

import { getMove } from '../../../coach/src/dex';
import type { ActivePokemon, BattleEvent, SideRef, Stat } from '../../../coach/src/protocol/types';

export type BattleFxSide = 'self' | 'opponent';
export type PanelFxAnimation = 'lunge-up' | 'lunge-down' | 'hit' | 'faint';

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

export interface PanelFx {
  animation: PanelFxAnimation | null;
  status: string | null;
  boost: PanelBoostFx | null;
  protect: string | null;
  hp: PanelHpFx | null;
}

export interface DisplayedHp {
  speciesKey: string;
  hp: number;
  hpMax: number;
  fainted: boolean;
}

export interface DisplayedHpState {
  self: DisplayedHp | null;
  opponent: DisplayedHp | null;
}

export interface ProjectileFx {
  actorSide: BattleFxSide;
  targetSide: BattleFxSide;
  moveType: string;
  category: 'Physical' | 'Special' | 'Status';
  sameSide: boolean;
}

export type FieldFxKind = 'terrain' | 'hazard' | 'screen' | 'tailwind';

export interface WeatherFx {
  name: string;
  state: 'start' | 'end';
}

export interface FieldFx {
  kind: FieldFxKind;
  name: string;
  side: BattleFxSide | null;
  state: 'start' | 'end';
}

export interface BattleFxState {
  token: number;
  self: PanelFx;
  opponent: PanelFx;
  projectile: ProjectileFx | null;
  weather: WeatherFx | null;
  field: FieldFx | null;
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
  return { animation: null, status: null, boost: null, protect: null, hp: null };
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
    fainted: pokemon.fainted || hp <= 0,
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

/** Apply the delayed HP change carried by a completed animation step. */
export function displayedHpAfterFx(
  current: DisplayedHpState,
  fx: BattleFxState,
  actives: {
    self: ActivePokemon | null | undefined;
    opponent: ActivePokemon | null | undefined;
  },
): DisplayedHpState {
  const nextSide = (
    side: BattleFxSide,
    existing: DisplayedHp | null,
    active: ActivePokemon | null | undefined,
  ): DisplayedHp | null => {
    const hpFx = fx[side].hp;
    if (!hpFx || !active) return existing;
    const key = hpSpeciesKey(active.species);
    if (existing && existing.speciesKey !== key) return existing;
    const fallbackMax = existing ? existing.hpMax : active.hpMax;
    const hpMax = hpFx.hpMax && hpFx.hpMax > 0 ? hpFx.hpMax : fallbackMax;
    const safeMax = hpMax > 0 ? hpMax : active.hp;
    const hp = Math.max(0, Math.min(safeMax, hpFx.hp));
    return {
      speciesKey: key,
      hp,
      hpMax: safeMax,
      fainted: hpFx.fainted || hp <= 0,
    };
  };
  const self = nextSide('self', current.self, actives.self);
  const opponent = nextSide('opponent', current.opponent, actives.opponent);
  if (self === current.self && opponent === current.opponent) return current;
  return { self, opponent };
}

/** Return a copy of the active Pokemon using the delayed displayed HP values. */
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
    hpPercent,
    fainted: displayed.fainted || hp <= 0,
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

function moveFxInfo(name: string): { type: string; category: 'Physical' | 'Special' | 'Status' } {
  try {
    const move = getMove(name);
    if (move?.exists) {
      return {
        type: move.type || 'Normal',
        category: normalizeCategory((move as { category?: string }).category),
      };
    }
  } catch {
    // Fall back to neutral defaults for unknown move names.
  }
  return { type: 'Normal', category: 'Physical' };
}

export function formatBoostLabel(boost: PanelBoostFx): string {
  const stat = STAT_LABEL[boost.stat as Stat] ?? boost.stat.toUpperCase();
  const stages = Number.isFinite(boost.stages) ? Math.abs(boost.stages) : 0;
  const sign = boost.direction === 'down' ? '-' : '+';
  return `${stat} ${sign}${stages}`;
}

function eventHasFx(event: BattleEvent): boolean {
  if (event.parsed.type === 'move' || event.parsed.type === 'faint') {
    return Boolean(event.actor?.side);
  }
  return event.reportedEffects.some(
    (effect) =>
      effect.type === 'damage' ||
      effect.type === 'status' ||
      effect.type === 'boost' ||
      effect.type === 'unboost' ||
      effect.type === 'protect' ||
      effect.type === 'field' ||
      effect.type === 'faint',
  );
}

function applyEventFx(fx: BattleFxState, event: BattleEvent): boolean {
  let touched = false;

  if (event.parsed.type === 'move') {
    const actorSide = event.actor?.side;
    if (actorSide) {
      const info = moveFxInfo(event.parsed.name);
      const explicitTarget = event.parsed.target as SideRef | undefined;
      const targetSide =
        explicitTarget?.side ?? (info.category === 'Status' ? actorSide : otherSide(actorSide));
      const actorPanel = fx[actorSide];
      if (actorPanel.animation !== 'faint') {
        actorPanel.animation = actorSide === 'self' ? 'lunge-up' : 'lunge-down';
      }
      if (info.category !== 'Status' && targetSide !== actorSide) {
        const targetPanel = fx[targetSide];
        if (targetPanel.animation !== 'faint') targetPanel.animation = 'hit';
      }
      fx.projectile = {
        actorSide,
        targetSide,
        moveType: info.type,
        category: info.category,
        sameSide: actorSide === targetSide,
      };
      touched = true;
    }
  }

  for (const effect of event.reportedEffects) {
    if (effect.type === 'damage') {
      const panel = fx[effect.target.side];
      if (panel.animation !== 'faint') panel.animation = 'hit';
      panel.hp = {
        hp: effect.hpAfter,
        hpMax: effect.hpMax > 0 ? effect.hpMax : null,
        fainted: effect.hpAfter <= 0,
      };
      touched = true;
    } else if (effect.type === 'status') {
      fx[effect.target.side].status = effect.status;
      touched = true;
    } else if (effect.type === 'boost' || effect.type === 'unboost') {
      fx[effect.target.side].boost = {
        direction: effect.type === 'boost' ? 'up' : 'down',
        stat: effect.stat,
        stages: effect.stages,
      };
      touched = true;
    } else if (effect.type === 'protect') {
      fx[effect.target.side].protect = effect.name || 'Protect';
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
      const panel = fx[effect.target.side];
      panel.animation = 'faint';
      panel.status = null;
      panel.boost = null;
      panel.protect = null;
      panel.hp = {
        hp: 0,
        hpMax: panel.hp?.hpMax ?? null,
        fainted: true,
      };
      touched = true;
    }
  }

  if (event.parsed.type === 'faint') {
    const side = event.actor?.side;
    if (side) {
      const panel = fx[side];
      panel.animation = 'faint';
      panel.status = null;
      panel.boost = null;
      panel.protect = null;
      panel.hp = {
        hp: 0,
        hpMax: panel.hp?.hpMax ?? null,
        fainted: true,
      };
      touched = true;
    }
  }

  return touched;
}

/**
 * Derive one ordered animation step per move (plus any standalone visual-effect step),
 * so multiple moves in the same turn play one after another instead of simultaneously.
 */
export function deriveBattleFxSequence(
  events: readonly BattleEvent[],
  tokenStart: number,
): BattleFxState[] {
  const steps: BattleFxState[] = [];
  let current: BattleFxState | null = null;
  let nextToken = tokenStart;

  for (const event of events) {
    if (!eventHasFx(event)) continue;
    const isMove = event.parsed.type === 'move';
    if (!current || isMove) {
      current = {
        token: nextToken,
        self: emptyPanelFx(),
        opponent: emptyPanelFx(),
        projectile: null,
        weather: null,
        field: null,
      };
      nextToken += 1;
      steps.push(current);
    }
    applyEventFx(current, event);
  }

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

/** Panel classes for lunge/hit/faint cues; parity alternates so repeated cues restart cleanly. */
export function panelFxClass(fx: BattleFxState | null, side: BattleFxSide): string {
  if (!fx) return '';
  const animation = fx[side].animation;
  if (!animation) return '';
  return `fx-${animation} fx-parity-${fx.token % 2 === 0 ? 'a' : 'b'}`;
}

export function prefersReducedMotion(): boolean {
  return (
    typeof window !== 'undefined' &&
    typeof window.matchMedia === 'function' &&
    window.matchMedia('(prefers-reduced-motion: reduce)').matches
  );
}
