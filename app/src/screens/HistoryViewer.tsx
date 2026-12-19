import { useEffect, useMemo, useRef, useState } from 'preact/hooks';

import { EmptyState, ErrorState, LoadingState } from '../components/States';
import { BattleFxLayers } from '../components/BattleFxLayers';
import { BattleTeamStrip } from '../components/BattleTeamStrip';
import { FieldBar } from '../components/FieldBar';
import { HistoryTeamSprites } from '../components/HistoryTeamSprites';
import { Icon } from '../components/Icon';
import { MonPanel } from '../components/MonPanel';
import { OwnPokemonContextMenu, OwnPokemonDetailsDialog } from '../components/OwnPokemonDetails';
import { replayFixture } from '../../../coach/src/replay';
import { BattleTracker } from '../../../coach/src/protocol/battle-tracker';
import type {
  ActivePokemon,
  BattleEvent,
  BattleProjection,
} from '../../../coach/src/protocol/types';
import { formatLabel, isTeraAllowedInFormat } from '../../../coach/src/dex';
import type { PokemonSet } from '../../../teambuilder/src/set-editor';
import {
  activeSlotShinyBefore,
  activeSlotSpeciesBefore,
  activeWithDisplayedHp,
  deriveBattleFxSequence,
  displayedHpAfterPanelFx,
  displayedHpFromActive,
  panelFxClassForSlot,
  panelFxForSlot,
  prefersReducedMotion,
  type BattleFxState,
  type DisplayedHp,
} from '../state/battle-animations';
import type { BattleHistoryEntry } from '../state/history';
import { settingsStore, type SettingsStore } from '../state/settings';
import { toxicStageForSide } from '../state/status-info';
import {
  buildOwnPokemonView,
  findOwnPokemonDetails,
  type OwnPokemonView,
} from '../state/own-pokemon';
import { CoachFeed } from './CoachFeed';
import { HISTORY_RESULT_META, formatHistoryDate, historyFormatCategory } from './HistoryList';

export interface HistoryViewerProps {
  entry: BattleHistoryEntry | null;
  log?: string | null;
  loading?: boolean;
  error?: string | null;
  onBack?: () => void;
  onRetry?: () => void;
  settings?: SettingsStore;
  /** Saved sets for the team used in the battle, when still available locally. */
  ownTeamSets?: readonly PokemonSet[];
}

function speciesKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function distinctNickname(nickname: string | null | undefined, species: string): string | null {
  const value = (nickname ?? '').trim();
  if (!value) return null;
  return speciesKey(value) === speciesKey(species) ? null : value;
}

function battleDisplayName(
  species: string,
  ...nicknames: Array<string | null | undefined>
): string {
  for (const nickname of nicknames) {
    const value = distinctNickname(nickname, species);
    if (value) return value;
  }
  return species;
}

function normalizeName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

interface DisplayedEventPosition {
  turn: number;
  lineIndex: number;
}

type ActiveSlotArrays = {
  self: Array<ActivePokemon | null>;
  opponent: Array<ActivePokemon | null>;
};

type DisplayedSlotHpState = {
  self: Array<DisplayedHp | null>;
  opponent: Array<DisplayedHp | null>;
};

function slotIndexForSideRef(ref: { slot?: 'a' | 'b' } | null | undefined): number {
  return ref?.slot === 'b' ? 1 : 0;
}

function projectionActiveSlots(projection: BattleProjection | null | undefined): ActiveSlotArrays {
  const sideSlots = (side: 'self' | 'opponent'): Array<ActivePokemon | null> => {
    const slots = projection?.activeSlots?.[side];
    if (slots && slots.length > 0) return [...slots];
    return [projection?.actives?.[side] ?? null];
  };
  return { self: sideSlots('self'), opponent: sideSlots('opponent') };
}

function syncSlotDisplayedHp(slots: ActiveSlotArrays): DisplayedSlotHpState {
  return {
    self: slots.self.map((pokemon) => displayedHpFromActive(pokemon)),
    opponent: slots.opponent.map((pokemon) => displayedHpFromActive(pokemon)),
  };
}

function displayedSlotHpAfterFx(
  current: DisplayedSlotHpState,
  fx: BattleFxState,
  slots: ActiveSlotArrays,
): DisplayedSlotHpState {
  const applySide = (side: 'self' | 'opponent'): Array<DisplayedHp | null> => {
    const targetSlots = slots[side];
    const fxSlots = fx.slots[side];
    return targetSlots.map((active, slotIndex) =>
      displayedHpAfterPanelFx(
        current[side][slotIndex] ?? null,
        fxSlots[slotIndex === 1 ? 1 : 0] ?? null,
        active,
      ),
    );
  };
  return { self: applySide('self'), opponent: applySide('opponent') };
}

/**
 * Map each event to the logged turn (matching the Battle Log cards) and its raw log line.
 * Post-upkeep replacement switches stay on the turn that just ended, after its residual effects.
 */
function displayedEventsForLog(
  log: string,
  events: readonly BattleEvent[],
): Map<number, DisplayedEventPosition> {
  const positions = new Map<number, DisplayedEventPosition>();
  const lines = log.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  let eventIndex = 0;
  let currentTurn = 0;
  for (let lineIndex = 0; lineIndex < lines.length; lineIndex += 1) {
    const line = lines[lineIndex] ?? '';
    const turnMatch = /^\|turn\|(\d+)/.exec(line);
    if (turnMatch) {
      const parsedTurn = Number.parseInt(turnMatch[1] ?? '', 10);
      if (Number.isFinite(parsedTurn)) currentTurn = parsedTurn;
    }
    const event = events[eventIndex];
    if (!event || event.rawMessage !== line) continue;
    eventIndex += 1;
    positions.set(event.seq, { turn: currentTurn, lineIndex });
  }
  return positions;
}

function eventsForDisplayedTurn(
  events: readonly BattleEvent[],
  displayedEvents: ReadonlyMap<number, DisplayedEventPosition>,
  turn: number,
): BattleEvent[] {
  return events.filter(
    (event) =>
      event.parsed.type !== 'turn' &&
      event.parsed.type !== 'end' &&
      displayedEvents.get(event.seq)?.turn === turn,
  );
}

/**
 * Stage HP/status for the selected turn before its animations play: start from the board state
 * just before that turn's first event, or from the switch-in state for a Pokémon that enters
 * during the turn, so stepping backward never keeps a later turn's HP or status.
 */
function initialDisplayedHpForTurn(
  log: string,
  player: 'p1' | 'p2',
  turnEvents: readonly BattleEvent[],
  displayedEvents: ReadonlyMap<number, DisplayedEventPosition>,
  endSlots: ActiveSlotArrays,
): DisplayedSlotHpState | null {
  if (turnEvents.length === 0) return null;
  const lines = log.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  let firstLine = Number.POSITIVE_INFINITY;
  for (const event of turnEvents) {
    const position = displayedEvents.get(event.seq);
    if (position) firstLine = Math.min(firstLine, position.lineIndex);
  }
  if (!Number.isFinite(firstLine)) return null;
  const defaultCut = firstLine - 1;
  const targets: Array<{ side: 'self' | 'opponent'; slot: number; cut: number }> = [];
  for (const side of ['self', 'opponent'] as const) {
    endSlots[side].forEach((target, slotIndex) => {
      if (!target) return;
      let lastSwitch: BattleEvent | null = null;
      for (const event of turnEvents) {
        if (event.parsed.type !== 'switch' || event.actor?.side !== side) continue;
        if (slotIndexForSideRef(event.actor) !== slotIndex) continue;
        if (speciesKey(event.parsed.species) === speciesKey(target.species)) {
          lastSwitch = event;
        }
      }
      const cut = lastSwitch
        ? (displayedEvents.get(lastSwitch.seq)?.lineIndex ?? defaultCut)
        : defaultCut;
      targets.push({ side, slot: slotIndex, cut });
    });
  }
  if (targets.length === 0) return null;
  const maxCut = Math.max(...targets.map((target) => target.cut));
  if (maxCut < 0) return null;
  try {
    const tracker = new BattleTracker({ player });
    const result: DisplayedSlotHpState = {
      self: endSlots.self.map(() => null),
      opponent: endSlots.opponent.map(() => null),
    };
    for (let index = 0; index <= maxCut; index += 1) {
      tracker.add(lines[index] ?? '');
      const due = targets.filter((target) => target.cut === index);
      if (due.length === 0) continue;
      const projection = tracker.getProjection();
      const slots = projectionActiveSlots(projection);
      for (const target of due) {
        const active =
          slots[target.side][target.slot] ??
          (target.slot === 0 ? projection.actives[target.side] : null);
        result[target.side][target.slot] = displayedHpFromActive(active);
      }
    }
    if (!result.self.some(Boolean) && !result.opponent.some(Boolean)) return null;
    return result;
  } catch {
    return null;
  }
}

/** Switch-in HP/status for slots whose Pokemon enter during the selected turn. */
function switchInDisplayedHpForTurn(
  log: string,
  player: 'p1' | 'p2',
  turnEvents: readonly BattleEvent[],
  displayedEvents: ReadonlyMap<number, DisplayedEventPosition>,
  targetSlots: ActiveSlotArrays,
): DisplayedSlotHpState {
  const empty: DisplayedSlotHpState = {
    self: targetSlots.self.map(() => null),
    opponent: targetSlots.opponent.map(() => null),
  };
  if (turnEvents.length === 0) return empty;
  const lines = log.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const targets: Array<{ side: 'self' | 'opponent'; slot: number; cut: number }> = [];
  for (const side of ['self', 'opponent'] as const) {
    targetSlots[side].forEach((target, slotIndex) => {
      if (!target) return;
      let lastSwitch: BattleEvent | null = null;
      for (const event of turnEvents) {
        if (event.parsed.type !== 'switch' || event.actor?.side !== side) continue;
        if (slotIndexForSideRef(event.actor) !== slotIndex) continue;
        if (speciesKey(event.parsed.species) === speciesKey(target.species)) {
          lastSwitch = event;
        }
      }
      if (!lastSwitch) return;
      const cut = displayedEvents.get(lastSwitch.seq)?.lineIndex ?? -1;
      if (cut >= 0) targets.push({ side, slot: slotIndex, cut });
    });
  }
  const maxCut = Math.max(-1, ...targets.map((target) => target.cut));
  if (maxCut < 0) return empty;
  try {
    const tracker = new BattleTracker({ player });
    const result: DisplayedSlotHpState = {
      self: targetSlots.self.map(() => null),
      opponent: targetSlots.opponent.map(() => null),
    };
    for (let index = 0; index <= maxCut; index += 1) {
      tracker.add(lines[index] ?? '');
      const due = targets.filter((target) => target.cut === index);
      if (due.length === 0) continue;
      const projection = tracker.getProjection();
      const slots = projectionActiveSlots(projection);
      for (const target of due) {
        const active =
          slots[target.side][target.slot] ??
          (target.slot === 0 ? projection.actives[target.side] : null);
        result[target.side][target.slot] = displayedHpFromActive(active);
      }
    }
    return result;
  } catch {
    return empty;
  }
}

/** Determine which side the player was on by matching the saved opponent name. */
function detectSelfSide(log: string, opponent: string): 'p1' | 'p2' {
  const names: Record<'p1' | 'p2', string> = { p1: '', p2: '' };
  for (const line of log.split(/\r?\n/)) {
    const match = /^\|player\|(p1|p2)\|([^|]*)/.exec(line);
    if (match) names[match[1] as 'p1' | 'p2'] = match[2] ?? '';
  }
  const wanted = normalizeName(opponent);
  const p1 = normalizeName(names.p1);
  const p2 = normalizeName(names.p2);
  if (wanted && p1 === wanted && p2 !== wanted) return 'p2';
  if (wanted && p2 === wanted && p1 !== wanted) return 'p1';
  return 'p1';
}

function replayPrefixProjection(
  prefix: readonly string[],
  player: 'p1' | 'p2',
): BattleProjection | null {
  try {
    const tracker = new BattleTracker({ player });
    tracker.add(prefix.join('\n'));
    const projection = tracker.getProjection();
    const slots = projectionActiveSlots(projection);
    const actives = { ...projection.actives };
    let patched = false;
    for (const sideKey of ['self', 'opponent'] as const) {
      const sideId = sideKey === 'self' ? player : player === 'p1' ? 'p2' : 'p1';
      for (let slotIndex = 0; slotIndex < slots[sideKey].length; slotIndex += 1) {
        if (slots[sideKey][slotIndex]) continue;
        const slotLetter = slotIndex === 1 ? 'b' : 'a';
        const faintPrefix = `|faint|${sideId}${slotLetter}:`;
        let faintIndex = -1;
        for (let index = prefix.length - 1; index >= 0; index -= 1) {
          if ((prefix[index] ?? '').startsWith(faintPrefix)) {
            faintIndex = index;
            break;
          }
        }
        if (faintIndex < 0) continue;
        // @pkmn/client clears the active slot on the faint line; replay just before that line so
        // the selected turn still shows the Pokemon that was fielded for it as fainted.
        const beforeFaint = new BattleTracker({ player });
        beforeFaint.add(prefix.slice(0, faintIndex).join('\n'));
        const fallbackProjection = beforeFaint.getProjection();
        const fallbackSlots = projectionActiveSlots(fallbackProjection);
        const fallback =
          fallbackSlots[sideKey][slotIndex] ??
          (slotIndex === 0 ? fallbackProjection.actives[sideKey] : null);
        if (fallback) {
          slots[sideKey][slotIndex] = fallback;
          patched = true;
        }
      }
      const primary =
        slots[sideKey].find((pokemon): pokemon is ActivePokemon => Boolean(pokemon)) ?? null;
      if (!actives[sideKey] && primary) {
        actives[sideKey] = primary;
        patched = true;
      }
    }
    return patched ? { ...projection, actives, activeSlots: slots } : projection;
  } catch {
    return null;
  }
}

/**
 * Replay the saved log through all events logged on the selected turn, including post-upkeep
 * replacement switches and their entry effects before the next turn marker.
 */
function projectionAtTurn(log: string, turn: number, player: 'p1' | 'p2'): BattleProjection | null {
  const prefix: string[] = [];
  for (const line of log.split(/\r?\n/)) {
    const match = /^\|turn\|(\d+)/.exec(line);
    if (match) {
      const parsedTurn = Number.parseInt(match[1] ?? '', 10);
      if (Number.isFinite(parsedTurn) && parsedTurn > turn) break;
    }
    prefix.push(line);
  }
  return replayPrefixProjection(prefix, player);
}

/**
 * Replay up to the start of the selected turn (or the opening leads for turn 0) so the board
 * begins with the Pokémon fielded for that turn before any in-turn or post-upkeep switches.
 */
function projectionAtTurnStart(
  log: string,
  turn: number,
  player: 'p1' | 'p2',
): BattleProjection | null {
  if (turn <= 0) return projectionAtTurn(log, turn, player);
  const prefix: string[] = [];
  for (const line of log.split(/\r?\n/)) {
    const match = /^\|turn\|(\d+)/.exec(line);
    if (match) {
      const parsedTurn = Number.parseInt(match[1] ?? '', 10);
      if (Number.isFinite(parsedTurn) && parsedTurn >= turn) break;
    }
    prefix.push(line);
  }
  return replayPrefixProjection(prefix, player);
}

function findOwnTeamSet(
  sets: readonly PokemonSet[] | undefined,
  active: { species: string; nickname?: string } | null,
): PokemonSet | null {
  if (!sets || sets.length === 0 || !active) return null;
  const activeSpecies = speciesKey(active.species);
  const activeNickname = speciesKey(active.nickname ?? '');
  const hasDistinctNickname = activeNickname.length > 0 && activeNickname !== activeSpecies;
  if (hasDistinctNickname) {
    const byNickname = sets.find((set) => speciesKey(set.nickname) === activeNickname);
    if (byNickname) return byNickname;
  }
  const speciesMatches = sets.filter((set) => speciesKey(set.species) === activeSpecies);
  if (speciesMatches.length === 0) return null;
  return (
    speciesMatches.find((set) => !set.nickname || speciesKey(set.nickname) === activeSpecies) ??
    speciesMatches[0]!
  );
}

/**
 * Offline battle history viewer (T078, FR-040, FR-045): replays the stored raw log through the
 * deterministic coach pipeline into the same battle-screen board and two-column layout, minus the
 * move controls and chat, with turn stepping/scrolling and faithful CoachFeed cards.
 */
export function HistoryViewer({
  entry,
  log = null,
  loading = false,
  error = null,
  onBack,
  onRetry,
  settings,
  ownTeamSets,
}: HistoryViewerProps) {
  const [turnIndex, setTurnIndex] = useState(0);
  const fxSettings = settings ?? settingsStore;
  const [animationsEnabled, setAnimationsEnabled] = useState<boolean>(
    () => fxSettings.get().battleAnimations !== false,
  );
  const [fx, setFx] = useState<BattleFxState | null>(null);
  const [ownContextMenu, setOwnContextMenu] = useState<{
    x: number;
    y: number;
    view: OwnPokemonView;
  } | null>(null);
  const [ownDetailsView, setOwnDetailsView] = useState<OwnPokemonView | null>(null);
  const [activePlaybackKey, setActivePlaybackKey] = useState('');
  const [playedSwitch, setPlayedSwitch] = useState<{
    key: string;
    self: boolean[];
    opponent: boolean[];
  }>({ key: '', self: [], opponent: [] });
  const [displayedHp, setDisplayedHp] = useState<DisplayedSlotHpState>({
    self: [],
    opponent: [],
  });
  const fxTokenRef = useRef(0);
  const activeFxRef = useRef<BattleFxState | null>(null);
  const pendingFxRef = useRef<BattleFxState[]>([]);
  const fxKeyRef = useRef<string | null>(null);
  const displayedEntryRef = useRef<string | null | undefined>(undefined);
  const turnKeyRef = useRef('');
  const preActivesRef = useRef<ActiveSlotArrays>({ self: [], opponent: [] });
  const finalActivesRef = useRef<ActiveSlotArrays>({ self: [], opponent: [] });
  const switchInHpRef = useRef<DisplayedSlotHpState>({ self: [], opponent: [] });
  const snapshotActivesRef = useRef<ActiveSlotArrays>({ self: [], opponent: [] });

  const activateFx = (next: BattleFxState | null): void => {
    activeFxRef.current = next;
    if (next) {
      const key = turnKeyRef.current;
      const selfSwitches = next.slots.self.map((panel) => panel.animation === 'switch-in');
      const opponentSwitches = next.slots.opponent.map((panel) => panel.animation === 'switch-in');
      if (selfSwitches.some(Boolean) || opponentSwitches.some(Boolean)) {
        setPlayedSwitch((previous) => {
          const self = previous.key === key ? [...previous.self] : [];
          const opponent = previous.key === key ? [...previous.opponent] : [];
          selfSwitches.forEach((switched, slotIndex) => {
            if (switched) self[slotIndex] = true;
          });
          opponentSwitches.forEach((switched, slotIndex) => {
            if (switched) opponent[slotIndex] = true;
          });
          return { key, self, opponent };
        });
        setDisplayedHp((previous) => {
          const applySide = (
            side: 'self' | 'opponent',
            switches: boolean[],
          ): Array<DisplayedHp | null> => {
            const nextSlots = [...(previous[side] ?? [])];
            switches.forEach((switched, slotIndex) => {
              if (!switched) return;
              const switchHp = switchInHpRef.current[side][slotIndex];
              if (switchHp) nextSlots[slotIndex] = switchHp;
            });
            return nextSlots;
          };
          return {
            self: applySide('self', selfSwitches),
            opponent: applySide('opponent', opponentSwitches),
          };
        });
      }
    }
    setFx(next);
  };

  const showNextFx = (): void => {
    activateFx(pendingFxRef.current.shift() ?? null);
  };

  const clearFxQueue = (): void => {
    pendingFxRef.current = [];
    activeFxRef.current = null;
    setFx(null);
  };

  const completeActiveFx = (): void => {
    const completed = activeFxRef.current;
    if (!completed) return;
    setDisplayedHp((previous) =>
      displayedSlotHpAfterFx(previous, completed, snapshotActivesRef.current),
    );
    const next = pendingFxRef.current.shift() ?? null;
    if (next) {
      activateFx(next);
    } else {
      activateFx(null);
      setDisplayedHp(syncSlotDisplayedHp(finalActivesRef.current));
    }
  };

  const selfSide = useMemo(
    () => detectSelfSide(typeof log === 'string' ? log : '', entry?.opponent ?? ''),
    [log, entry?.opponent],
  );
  const replay = useMemo(() => {
    if (!entry || typeof log !== 'string' || log.trim() === '') {
      return { result: null, error: null as string | null };
    }
    try {
      return {
        result: replayFixture(log, entry.format, selfSide),
        error: null as string | null,
      };
    } catch (err) {
      return {
        result: null,
        error: err instanceof Error ? err.message : String(err),
      };
    }
  }, [entry, log, selfSide]);

  const turnNumbers = useMemo(
    () =>
      replay.result
        ? [...new Set(replay.result.cards.map((card) => card.turn))].sort((a, b) => a - b)
        : [],
    [replay],
  );

  const currentTurn = turnNumbers[turnIndex] ?? 0;
  const displayedEvents = useMemo(() => {
    if (!replay.result || typeof log !== 'string' || log.trim() === '') {
      return new Map<number, DisplayedEventPosition>();
    }
    return displayedEventsForLog(log, replay.result.events);
  }, [log, replay.result]);
  const turnProjection = useMemo(() => {
    if (!entry || typeof log !== 'string' || !replay.result) return null;
    return projectionAtTurn(log, currentTurn, selfSide) ?? replay.result.battle;
  }, [entry, log, replay.result, currentTurn, selfSide]);
  const preEndProjection = useMemo(() => {
    if (!entry || typeof log !== 'string' || !replay.result) return null;
    return (
      projectionAtTurnStart(log, currentTurn, selfSide) ??
      projectionAtTurn(log, currentTurn, selfSide) ??
      replay.result.battle
    );
  }, [entry, log, replay.result, currentTurn, selfSide]);
  const currentProjection = turnProjection ?? replay.result?.battle ?? null;
  const preProjection = preEndProjection ?? currentProjection;
  const finalSlots = projectionActiveSlots(currentProjection);
  const preSlots = projectionActiveSlots(preProjection);
  const turnKey = `${entry?.id ?? ''}|${currentTurn}|${typeof log === 'string' ? log.length : 0}`;
  const playbackStarted = activePlaybackKey === turnKey;
  const playbackIdle = playbackStarted && fx === null;
  const stagedSlots: ActiveSlotArrays = { self: [], opponent: [] };
  const switchStates: Array<{ pending: boolean; shown: boolean }> = [];
  for (const side of ['self', 'opponent'] as const) {
    const slotCount = Math.max(finalSlots[side].length, preSlots[side].length, 1);
    const slots: Array<ActivePokemon | null> = [];
    for (let slotIndex = 0; slotIndex < slotCount; slotIndex += 1) {
      const final = finalSlots[side][slotIndex] ?? null;
      const pre = preSlots[side][slotIndex] ?? null;
      const pending = Boolean(
        final && (!pre || speciesKey(final.species) !== speciesKey(pre.species)),
      );
      const played = playedSwitch.key === turnKey && Boolean(playedSwitch[side][slotIndex]);
      const fxSlot = fx?.slots[side][slotIndex === 1 ? 1 : 0];
      const showFinal =
        !pending ||
        playbackIdle ||
        played ||
        (playbackStarted && fxSlot?.animation === 'switch-in');
      switchStates.push({ pending, shown: showFinal });
      slots.push(showFinal ? final : pre);
    }
    stagedSlots[side] = slots;
  }
  const showFinalBoard = switchStates.every((state) => !state.pending || state.shown);
  const primaryFor = (side: 'self' | 'opponent'): ActivePokemon | null =>
    stagedSlots[side].find((pokemon): pokemon is ActivePokemon => Boolean(pokemon)) ?? null;
  const stagedActives = { self: primaryFor('self'), opponent: primaryFor('opponent') };
  const baseProjection = showFinalBoard ? currentProjection : preProjection;
  const stagedProjection = baseProjection
    ? {
        ...baseProjection,
        actives: stagedActives,
        activeSlots: { self: stagedSlots.self, opponent: stagedSlots.opponent },
      }
    : null;
  const multiSlotDisplay =
    finalSlots.self.length > 1 ||
    finalSlots.opponent.length > 1 ||
    preSlots.self.length > 1 ||
    preSlots.opponent.length > 1;
  snapshotActivesRef.current = stagedSlots;
  turnKeyRef.current = turnKey;
  preActivesRef.current = preSlots;
  finalActivesRef.current = finalSlots;
  useEffect(() => {
    setAnimationsEnabled(fxSettings.get().battleAnimations !== false);
    return fxSettings.subscribe((next) => setAnimationsEnabled(next.battleAnimations !== false));
  }, [fxSettings]);

  useEffect(() => {
    const entryId = entry?.id ?? null;
    if (displayedEntryRef.current === entryId) return;
    displayedEntryRef.current = entryId;
    setDisplayedHp(syncSlotDisplayedHp(snapshotActivesRef.current));
  }, [entry?.id]);

  useEffect(() => {
    setTurnIndex(0);
  }, [entry?.id, log]);

  useEffect(() => {
    setOwnContextMenu(null);
    setOwnDetailsView(null);
  }, [entry?.id]);

  useEffect(() => {
    const key = turnKey;
    if (!animationsEnabled) {
      fxKeyRef.current = null;
      clearFxQueue();
      setActivePlaybackKey(key);
      setPlayedSwitch({ key, self: [], opponent: [] });
      setDisplayedHp(syncSlotDisplayedHp(finalActivesRef.current));
      return;
    }
    if (fxKeyRef.current === key) return;
    fxKeyRef.current = key;
    clearFxQueue();
    setActivePlaybackKey(key);
    setPlayedSwitch({ key, self: [], opponent: [] });
    if (!replay.result || prefersReducedMotion()) {
      setDisplayedHp(syncSlotDisplayedHp(finalActivesRef.current));
      return;
    }
    const turnEvents = eventsForDisplayedTurn(replay.result.events, displayedEvents, currentTurn);
    const initialSlotActives = turnEvents[0]
      ? activeSlotSpeciesBefore(replay.result.events, turnEvents[0].seq)
      : undefined;
    const initialSlotShiny = turnEvents[0]
      ? activeSlotShinyBefore(replay.result.events, turnEvents[0].seq)
      : undefined;
    const steps = deriveBattleFxSequence(turnEvents, fxTokenRef.current + 1, {
      initialSlotActives,
      initialSlotShiny,
    });
    if (steps.length === 0) {
      setDisplayedHp(syncSlotDisplayedHp(finalActivesRef.current));
      return;
    }
    const initialHp =
      typeof log === 'string'
        ? initialDisplayedHpForTurn(
            log,
            selfSide,
            turnEvents,
            displayedEvents,
            preActivesRef.current,
          )
        : null;
    const switchInHp =
      typeof log === 'string'
        ? switchInDisplayedHpForTurn(
            log,
            selfSide,
            turnEvents,
            displayedEvents,
            finalActivesRef.current,
          )
        : {
            self: finalActivesRef.current.self.map(() => null),
            opponent: finalActivesRef.current.opponent.map(() => null),
          };
    switchInHpRef.current = switchInHp;
    if (initialHp) setDisplayedHp(initialHp);
    fxTokenRef.current += steps.length;
    pendingFxRef.current.push(...steps);
    if (!activeFxRef.current) showNextFx();
  }, [
    entry?.id,
    currentTurn,
    log,
    replay.result,
    displayedEvents,
    selfSide,
    animationsEnabled,
    turnKey,
  ]);

  if (loading) {
    return <LoadingState label="Loading saved battle log." />;
  }
  if (error) {
    return (
      <ErrorState
        title="Could not load saved battle"
        message={error}
        onRetry={onRetry ? () => void Promise.resolve(onRetry()).catch(() => {}) : undefined}
      />
    );
  }
  if (!entry) {
    return (
      <EmptyState
        title="No battle selected"
        description="Open a saved battle from History to revisit its battle log entries offline."
      />
    );
  }
  if (typeof log !== 'string' || log.trim() === '') {
    return (
      <EmptyState
        title="No battle log saved"
        description="This history entry does not have a readable raw battle log yet."
      />
    );
  }
  if (replay.error || !replay.result) {
    return (
      <ErrorState
        title="Could not replay saved battle log"
        message={replay.error ?? 'The saved battle log could not be replayed.'}
        onRetry={onRetry ? () => void Promise.resolve(onRetry()).catch(() => {}) : undefined}
      />
    );
  }

  const result = replay.result;
  const projection = stagedProjection ?? result.battle;
  const stageEvents = result.events.filter(
    (event) => (displayedEvents.get(event.seq)?.turn ?? -1) <= currentTurn,
  );
  const selfToxicStage = toxicStageForSide(stageEvents, 'self');
  const opponentToxicStage = toxicStageForSide(stageEvents, 'opponent');
  const resultMeta = HISTORY_RESULT_META[entry.result];
  const progress = turnNumbers.length > 0 ? ((turnIndex + 1) / turnNumbers.length) * 100 : 0;
  const teraAllowed = isTeraAllowedInFormat(entry.format);
  const selfSlotPanels = stagedSlots.self.map((active, slotIndex) => {
    if (!active) return { pokemon: null as ActivePokemon | null, set: null as PokemonSet | null };
    const set = findOwnTeamSet(ownTeamSets, active);
    const named = {
      ...active,
      nickname: battleDisplayName(active.species, active.nickname, set?.nickname),
    };
    return {
      pokemon: activeWithDisplayedHp(named, displayedHp.self[slotIndex] ?? null),
      set,
    };
  });
  const opponentSlotPanels = stagedSlots.opponent.map((active, slotIndex) =>
    active ? activeWithDisplayedHp(active, displayedHp.opponent[slotIndex] ?? null) : null,
  );
  const slotCountForSide = (side: 'self' | 'opponent'): number =>
    side === 'self' ? selfSlotPanels.length : opponentSlotPanels.length;
  const ownDetailsTeam = projection.ownTeam ?? [];
  const ownViewForActive = (
    active: ActivePokemon | null,
    set: PokemonSet | null,
  ): OwnPokemonView | null => {
    if (!active) return null;
    const hp = active.hpMaxKnown
      ? `HP ${active.hpPercent}% (${active.hp}/${active.hpMax})`
      : `HP ${active.hpPercent}%`;
    return buildOwnPokemonView({
      species: active.species,
      nickname: active.nickname,
      details: findOwnPokemonDetails(ownDetailsTeam, active),
      set,
      hpLabel: hp,
      status: active.status,
      active: true,
      fainted: active.fainted,
    });
  };
  const ownViewForMember = (member: {
    species: string;
    nickname?: string | null;
    hpLabel?: string | null;
    status?: string | null;
    active?: boolean;
    fainted?: boolean;
  }): OwnPokemonView =>
    buildOwnPokemonView({
      species: member.species,
      nickname: member.nickname ?? null,
      details: findOwnPokemonDetails(ownDetailsTeam, member),
      set: findOwnTeamSet(ownTeamSets, {
        species: member.species,
        nickname: member.nickname ?? undefined,
      }),
      hpLabel: member.hpLabel ?? null,
      status: member.status ?? null,
      active: member.active === true,
      fainted: member.fainted === true,
    });
  const openOwnContextMenu = (event: MouseEvent, view: OwnPokemonView): void => {
    event.preventDefault();
    setOwnContextMenu({ x: event.clientX, y: event.clientY, view });
  };
  const monPanelFor = (
    side: 'self' | 'opponent',
    slotIndex: number,
    pokemon: ActivePokemon | null,
    pokemonSet: PokemonSet | null = null,
  ) => {
    const panelFx = panelFxForSlot(fx, side, slotIndex);
    return (
      <MonPanel
        key={`${side}-${pokemon?.species ?? 'empty'}-${slotIndex}`}
        side={side}
        doublesLayout={slotCountForSide(side) > 1}
        pokemon={pokemon}
        pokemonSet={pokemonSet}
        battleDetails={side === 'self' ? findOwnPokemonDetails(ownDetailsTeam, pokemon) : null}
        onContextMenu={
          side === 'self' && pokemon
            ? (event) => {
                const view = ownViewForActive(pokemon, pokemonSet);
                if (view) openOwnContextMenu(event, view);
              }
            : undefined
        }
        teraAllowed={teraAllowed}
        fxClass={panelFxClassForSlot(fx, side, slotIndex)}
        fxToken={fx?.token ?? 0}
        fxStatus={panelFx?.status ?? null}
        fxBoost={panelFx?.boost ?? null}
        fxProtect={panelFx?.protect ?? null}
        fxItem={panelFx?.item ?? null}
        fxSwitchLabel={panelFx?.switchLabel ?? null}
        fxSwitchOut={panelFx?.switchOut ?? null}
        fxSwitchOutLabel={panelFx?.switchOutLabel ?? null}
        fxSwitchOutShiny={panelFx?.switchOutShiny ?? false}
        fxIncap={panelFx?.incap ?? null}
        fxSubstituteNotice={panelFx?.substituteNotice ?? null}
        toxicStage={side === 'self' ? selfToxicStage : opponentToxicStage}
      />
    );
  };

  const partyHpLabel = (member: (typeof projection.party.self)[number]): string | null =>
    member.healthKnown && member.hpPercent !== null
      ? member.hpMaxKnown && member.hp !== null && member.hpMax !== null
        ? `HP ${member.hpPercent}% (${member.hp}/${member.hpMax})`
        : `HP ${member.hpPercent}%`
      : null;
  const projectedOwnMembers = projection.party.self.map((member) => ({
    species: member.species,
    nickname: member.nickname,
    shiny: member.shiny,
    active: member.active,
    fainted: member.fainted,
    hpLabel: partyHpLabel(member),
    hpPercent: member.healthKnown ? member.hpPercent : null,
    status: member.healthKnown ? member.status : null,
    healthKnown: member.healthKnown,
    switchSlot: null,
  }));
  // Saved logs can omit the opening |poke| team list; fill the own bench from the saved team
  // snapshot so the party strip still shows all six team members.
  const ownMembers: typeof projectedOwnMembers = [];
  const usedProjected = new Set<number>();
  for (const saved of entry.teamUsed.pokemon) {
    const species = saved.species.trim();
    if (!species) continue;
    const key = speciesKey(species);
    const nicknameKey = speciesKey(saved.nickname ?? '');
    const matchIndex = projectedOwnMembers.findIndex(
      (member, index) =>
        !usedProjected.has(index) &&
        (speciesKey(member.species) === key ||
          (nicknameKey.length > 0 && speciesKey(member.nickname ?? '') === nicknameKey)),
    );
    if (matchIndex >= 0) {
      usedProjected.add(matchIndex);
      const existing = projectedOwnMembers[matchIndex]!;
      ownMembers.push({
        ...existing,
        nickname: existing.nickname ?? distinctNickname(saved.nickname, species),
        shiny: existing.shiny || saved.shiny,
      });
    } else {
      ownMembers.push({
        species,
        nickname: distinctNickname(saved.nickname, species),
        shiny: saved.shiny,
        active: false,
        fainted: false,
        hpLabel: null,
        hpPercent: null,
        status: null,
        healthKnown: false,
        switchSlot: null,
      });
    }
  }
  projectedOwnMembers.forEach((member, index) => {
    if (!usedProjected.has(index)) ownMembers.push(member);
  });
  const ownStripMembers = ownMembers.map((member) => ({
    ...member,
    moves: ownViewForMember(member).moves,
  }));
  const opponentMembers = projection.party.opponent.map((member) => ({
    species: member.species,
    nickname: member.nickname,
    shiny: member.shiny,
    active: member.active,
    fainted: member.fainted,
    hpLabel: partyHpLabel(member) ?? (member.healthKnown ? null : 'HP not revealed'),
    hpPercent: member.healthKnown ? member.hpPercent : null,
    status: member.healthKnown ? member.status : null,
    healthKnown: member.healthKnown,
    switchSlot: null,
  }));
  const opponentSlotCount = Math.max(
    ownMembers.length,
    opponentMembers.length,
    entry.teamUsed.pokemon.length,
  );

  const goToTurn = (nextIndex: number): void => {
    if (nextIndex < 0 || nextIndex >= turnNumbers.length) return;
    setTurnIndex(nextIndex);
  };

  return (
    <section
      class="screen-section battle-screen history-viewer-screen"
      aria-labelledby="history-viewer-heading"
    >
      <header class="battle-header history-viewer-header state-panel">
        <div class="history-entry-main">
          {onBack && (
            <button
              type="button"
              class="button team-editor-back history-viewer-back"
              aria-label="Back to history"
              title="Back to history"
              onClick={onBack}
            >
              <Icon name="arrow-left" />
            </button>
          )}
          <div class="history-entry-body">
            <h3 id="history-viewer-heading" class="section-heading">
              Saved battle vs {entry.opponent || 'Unknown opponent'}
            </h3>
            <p class="history-entry-meta">
              <span>
                Date: <time dateTime={entry.date}>{formatHistoryDate(entry.date)}</time>
              </span>{' '}
              -{' '}
              <span>
                Format:{' '}
                <strong
                  class="history-format-badge"
                  data-format-category={historyFormatCategory(entry.format)}
                >
                  <span class="history-format-name">{formatLabel(entry.format)}</span>
                </strong>
              </span>{' '}
              -{' '}
              <span>
                Opponent: <strong>{entry.opponent || 'Unknown'}</strong>
              </span>{' '}
              -{' '}
              <span>
                Result:{' '}
                <strong>
                  <span aria-hidden="true">{resultMeta.symbol}</span> {resultMeta.label}
                </strong>
              </span>
              {entry.teamUsed.pokemon.some((member) => member.species.trim().length > 0) && (
                <>
                  {' '}
                  -{' '}
                  <span class="history-viewer-team-used">
                    <HistoryTeamSprites
                      members={entry.teamUsed.pokemon}
                      class="history-team-sprites-inline"
                    />
                  </span>
                </>
              )}
            </p>
            {entry.reason && <p class="history-entry-reason">Reason: {entry.reason}</p>}
          </div>
        </div>
      </header>

      <section class="history-turn-controls" aria-label="Turn stepping">
        <button
          type="button"
          class="button button-small"
          disabled={turnNumbers.length === 0 || turnIndex <= 0}
          onClick={() => goToTurn(turnIndex - 1)}
        >
          Previous turn
        </button>
        <div class="history-turn-progress">
          <p class="history-turn-status" role="status" aria-live="polite">
            {turnNumbers.length > 0
              ? `Viewing turn ${currentTurn} - ${turnIndex + 1} of ${turnNumbers.length}`
              : 'No battle log turns to step through'}
          </p>
          <div class="history-progress-track" aria-hidden="true">
            <div class="history-progress-fill" style={{ width: `${progress}%` }} />
          </div>
        </div>
        <button
          type="button"
          class="button button-small"
          disabled={turnNumbers.length === 0 || turnIndex >= turnNumbers.length - 1}
          onClick={() => goToTurn(turnIndex + 1)}
        >
          Next turn
        </button>
      </section>

      <div class="battle-layout">
        <div class="battle-main-column">
          <div
            class="battle-actives"
            data-weather={projection.field.weather ?? 'None'}
            data-terrain={projection.field.terrain ?? 'None'}
          >
            <div class="battle-arena-stage">
              <div class="battle-arena-row battle-arena-row-opponent">
                <div class="battle-arena-combatant battle-arena-combatant-opponent">
                  <div class="battle-bench-row battle-bench-row-opponent">
                    <span class="battle-arena-aside battle-arena-aside-timer" aria-hidden="true" />
                    {opponentSlotCount > 0 && (
                      <BattleTeamStrip
                        side="opponent"
                        members={opponentMembers}
                        totalSlots={opponentSlotCount}
                      />
                    )}
                    <span class="battle-bench-spacer" aria-hidden="true" />
                  </div>
                  {opponentSlotPanels.length > 1 ? (
                    <div class="battle-active-panels is-doubles">
                      {opponentSlotPanels.map((panel, slotIndex) =>
                        monPanelFor('opponent', slotIndex, panel),
                      )}
                    </div>
                  ) : (
                    monPanelFor('opponent', 0, opponentSlotPanels[0] ?? null)
                  )}
                </div>
              </div>
              <div class="battle-arena-row battle-arena-row-self">
                <div class="battle-arena-combatant battle-arena-combatant-self">
                  {selfSlotPanels.length > 1 ? (
                    <div class="battle-active-panels is-doubles">
                      {selfSlotPanels.map(({ pokemon, set }, slotIndex) =>
                        monPanelFor('self', slotIndex, pokemon, set),
                      )}
                    </div>
                  ) : (
                    monPanelFor(
                      'self',
                      0,
                      selfSlotPanels[0]?.pokemon ?? null,
                      selfSlotPanels[0]?.set ?? null,
                    )
                  )}
                  <div class="battle-bench-row battle-bench-row-self">
                    <span class="battle-bench-spacer" aria-hidden="true" />
                    {ownStripMembers.length > 0 && (
                      <BattleTeamStrip
                        side="self"
                        members={ownStripMembers}
                        onMemberContextMenu={(event, member) =>
                          openOwnContextMenu(event, ownViewForMember(member))
                        }
                      />
                    )}
                    <span
                      class="battle-arena-aside battle-arena-aside-forfeit"
                      aria-hidden="true"
                    />
                  </div>
                </div>
              </div>
              <BattleFxLayers
                fx={fx}
                doubles={multiSlotDisplay}
                onLifecycleEnd={() => {
                  if (!fx || activeFxRef.current?.token !== fx.token) return;
                  completeActiveFx();
                }}
              />
            </div>
          </div>
        </div>

        <aside class="battle-side-column" aria-label="Battle field and battle log">
          <FieldBar field={projection.field} />
          <CoachFeed
            cards={result.cards}
            referenceEntries={result.referenceEntries}
            settings={settings}
            scrollToTurn={currentTurn}
            autoFollow={false}
          />
        </aside>
      </div>
      {ownContextMenu && (
        <OwnPokemonContextMenu
          x={ownContextMenu.x}
          y={ownContextMenu.y}
          label={ownContextMenu.view.displayName}
          onDetails={() => {
            const view = ownContextMenu.view;
            setOwnContextMenu(null);
            setOwnDetailsView(view);
          }}
          onClose={() => setOwnContextMenu(null)}
        />
      )}
      {ownDetailsView && (
        <OwnPokemonDetailsDialog view={ownDetailsView} onClose={() => setOwnDetailsView(null)} />
      )}
    </section>
  );
}
