import { useEffect, useMemo, useRef, useState } from 'preact/hooks';

import { EmptyState, ErrorState, LoadingState } from '../components/States';
import { BattleFxLayers } from '../components/BattleFxLayers';
import { BattleTeamStrip } from '../components/BattleTeamStrip';
import { FieldBar } from '../components/FieldBar';
import { HistoryTeamSprites } from '../components/HistoryTeamSprites';
import { Icon } from '../components/Icon';
import { MonPanel } from '../components/MonPanel';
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
  activeShinyBefore,
  activeSpeciesBefore,
  activeWithDisplayedHp,
  deriveBattleFxSequence,
  displayedHpAfterFx,
  displayedHpFromActive,
  panelFxClass,
  prefersReducedMotion,
  syncDisplayedHp,
  type BattleFxState,
  type DisplayedHpState,
} from '../state/battle-animations';
import type { BattleHistoryEntry } from '../state/history';
import { settingsStore, type SettingsStore } from '../state/settings';
import { toxicStageForSide } from '../state/status-info';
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
  endActives: {
    self: ActivePokemon | null | undefined;
    opponent: ActivePokemon | null | undefined;
  },
): DisplayedHpState | null {
  if (turnEvents.length === 0) return null;
  const lines = log.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  let firstLine = Number.POSITIVE_INFINITY;
  for (const event of turnEvents) {
    const position = displayedEvents.get(event.seq);
    if (position) firstLine = Math.min(firstLine, position.lineIndex);
  }
  if (!Number.isFinite(firstLine)) return null;
  const defaultCut = firstLine - 1;
  const cutForSide = (side: 'self' | 'opponent'): number => {
    const endActive = endActives[side];
    if (!endActive) return defaultCut;
    let lastSwitch: BattleEvent | null = null;
    for (const event of turnEvents) {
      if (event.parsed.type !== 'switch' || event.actor?.side !== side) continue;
      if (speciesKey(event.parsed.species) === speciesKey(endActive.species)) {
        lastSwitch = event;
      }
    }
    if (!lastSwitch) return defaultCut;
    return displayedEvents.get(lastSwitch.seq)?.lineIndex ?? defaultCut;
  };
  const selfCut = cutForSide('self');
  const opponentCut = cutForSide('opponent');
  const maxCut = Math.max(selfCut, opponentCut);
  if (maxCut < 0) return null;
  try {
    const tracker = new BattleTracker({ player });
    let selfActive: ActivePokemon | null | undefined = null;
    let opponentActive: ActivePokemon | null | undefined = null;
    for (let index = 0; index <= maxCut; index += 1) {
      tracker.add(lines[index] ?? '');
      if (index === selfCut) selfActive = tracker.getProjection().actives.self;
      if (index === opponentCut) opponentActive = tracker.getProjection().actives.opponent;
    }
    const initial = {
      self: displayedHpFromActive(selfActive),
      opponent: displayedHpFromActive(opponentActive),
    };
    if (!initial.self && !initial.opponent) return null;
    return initial;
  } catch {
    return null;
  }
}

/** Switch-in HP/status for Pokémon that enter during the selected turn. */
function switchInDisplayedHpForTurn(
  log: string,
  player: 'p1' | 'p2',
  turnEvents: readonly BattleEvent[],
  displayedEvents: ReadonlyMap<number, DisplayedEventPosition>,
  targetActives: {
    self: ActivePokemon | null | undefined;
    opponent: ActivePokemon | null | undefined;
  },
): DisplayedHpState {
  const empty: DisplayedHpState = { self: null, opponent: null };
  if (turnEvents.length === 0) return empty;
  const lines = log.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const cutForSide = (side: 'self' | 'opponent'): number => {
    const target = targetActives[side];
    if (!target) return -1;
    let lastSwitch: BattleEvent | null = null;
    for (const event of turnEvents) {
      if (event.parsed.type !== 'switch' || event.actor?.side !== side) continue;
      if (speciesKey(event.parsed.species) === speciesKey(target.species)) {
        lastSwitch = event;
      }
    }
    if (!lastSwitch) return -1;
    return displayedEvents.get(lastSwitch.seq)?.lineIndex ?? -1;
  };
  const selfCut = cutForSide('self');
  const opponentCut = cutForSide('opponent');
  const maxCut = Math.max(selfCut, opponentCut);
  if (maxCut < 0) return empty;
  try {
    const tracker = new BattleTracker({ player });
    let selfActive: ActivePokemon | null | undefined = null;
    let opponentActive: ActivePokemon | null | undefined = null;
    for (let index = 0; index <= maxCut; index += 1) {
      tracker.add(lines[index] ?? '');
      if (index === selfCut) selfActive = tracker.getProjection().actives.self;
      if (index === opponentCut) opponentActive = tracker.getProjection().actives.opponent;
    }
    return {
      self: displayedHpFromActive(selfActive),
      opponent: displayedHpFromActive(opponentActive),
    };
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
    const actives = { ...projection.actives };
    let patched = false;
    for (const sideKey of ['self', 'opponent'] as const) {
      if (actives[sideKey]) continue;
      const sideId = sideKey === 'self' ? player : player === 'p1' ? 'p2' : 'p1';
      const faintPrefix = `|faint|${sideId}`;
      let faintIndex = -1;
      for (let index = prefix.length - 1; index >= 0; index -= 1) {
        const line = prefix[index] ?? '';
        if (
          line.startsWith(faintPrefix) &&
          (line[faintPrefix.length] === ':' || /^[a-z]:/.test(line.slice(faintPrefix.length)))
        ) {
          faintIndex = index;
          break;
        }
      }
      if (faintIndex < 0) continue;
      // @pkmn/client clears the active slot on the faint line; replay just before that line so
      // the selected turn still shows the Pokemon that was fielded for it as fainted.
      const beforeFaint = new BattleTracker({ player });
      beforeFaint.add(prefix.slice(0, faintIndex).join('\n'));
      const fallback = beforeFaint.getProjection().actives[sideKey];
      if (fallback) {
        actives[sideKey] = fallback;
        patched = true;
      }
    }
    return patched ? { ...projection, actives } : projection;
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
 * Replay through the selected turn's upkeep so the board reflects the turn's own active Pokémon
 * before any post-upkeep replacement switch and its entry effects.
 */
function projectionThroughUpkeep(
  log: string,
  turn: number,
  player: 'p1' | 'p2',
): BattleProjection | null {
  const prefix: string[] = [];
  let inSelectedTurn = false;
  let selectedTurnDone = false;
  for (const line of log.split(/\r?\n/)) {
    const match = /^\|turn\|(\d+)/.exec(line);
    if (match) {
      const parsedTurn = Number.parseInt(match[1] ?? '', 10);
      if (Number.isFinite(parsedTurn)) {
        if (parsedTurn > turn) break;
        if (parsedTurn === turn && turn > 0) {
          inSelectedTurn = true;
          selectedTurnDone = false;
          prefix.push(line);
          continue;
        }
      }
    }
    if (inSelectedTurn) {
      if (selectedTurnDone) continue;
      prefix.push(line);
      if (/^\|upkeep(?:\||$)/.test(line)) selectedTurnDone = true;
      continue;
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
  const [activePlaybackKey, setActivePlaybackKey] = useState('');
  const [playedSwitch, setPlayedSwitch] = useState<{
    key: string;
    self: boolean;
    opponent: boolean;
  }>({ key: '', self: false, opponent: false });
  const [displayedHp, setDisplayedHp] = useState<DisplayedHpState>({
    self: null,
    opponent: null,
  });
  const fxTokenRef = useRef(0);
  const activeFxRef = useRef<BattleFxState | null>(null);
  const pendingFxRef = useRef<BattleFxState[]>([]);
  const fxKeyRef = useRef<string | null>(null);
  const displayedEntryRef = useRef<string | null | undefined>(undefined);
  const turnKeyRef = useRef('');
  const preActivesRef = useRef<{
    self: ActivePokemon | null | undefined;
    opponent: ActivePokemon | null | undefined;
  }>({ self: null, opponent: null });
  const finalActivesRef = useRef<{
    self: ActivePokemon | null | undefined;
    opponent: ActivePokemon | null | undefined;
  }>({ self: null, opponent: null });
  const switchInHpRef = useRef<DisplayedHpState>({ self: null, opponent: null });
  const snapshotActivesRef = useRef<{
    self: ActivePokemon | null | undefined;
    opponent: ActivePokemon | null | undefined;
  }>({ self: null, opponent: null });

  const activateFx = (next: BattleFxState | null): void => {
    activeFxRef.current = next;
    if (next) {
      const key = turnKeyRef.current;
      const selfSwitch = next.self.animation === 'switch-in';
      const opponentSwitch = next.opponent.animation === 'switch-in';
      if (selfSwitch || opponentSwitch) {
        setPlayedSwitch((previous) => ({
          key,
          self: previous.key === key ? previous.self || selfSwitch : selfSwitch,
          opponent: previous.key === key ? previous.opponent || opponentSwitch : opponentSwitch,
        }));
        setDisplayedHp((previous) => ({
          self:
            selfSwitch && switchInHpRef.current.self ? switchInHpRef.current.self : previous.self,
          opponent:
            opponentSwitch && switchInHpRef.current.opponent
              ? switchInHpRef.current.opponent
              : previous.opponent,
        }));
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
      displayedHpAfterFx(previous, completed, snapshotActivesRef.current),
    );
    const next = pendingFxRef.current.shift() ?? null;
    if (next) {
      activateFx(next);
    } else {
      activateFx(null);
      setDisplayedHp(syncDisplayedHp(finalActivesRef.current));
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
      projectionThroughUpkeep(log, currentTurn, selfSide) ??
      projectionAtTurn(log, currentTurn, selfSide) ??
      replay.result.battle
    );
  }, [entry, log, replay.result, currentTurn, selfSide]);
  const currentProjection = turnProjection ?? replay.result?.battle ?? null;
  const preProjection = preEndProjection ?? currentProjection;
  const finalActives = currentProjection?.actives ?? { self: null, opponent: null };
  const preActives = preProjection?.actives ?? { self: null, opponent: null };
  const postSwitchPending = {
    self: Boolean(
      finalActives.self &&
      (!preActives.self ||
        speciesKey(finalActives.self.species) !== speciesKey(preActives.self.species)),
    ),
    opponent: Boolean(
      finalActives.opponent &&
      (!preActives.opponent ||
        speciesKey(finalActives.opponent.species) !== speciesKey(preActives.opponent.species)),
    ),
  };
  const turnKey = `${entry?.id ?? ''}|${currentTurn}|${typeof log === 'string' ? log.length : 0}`;
  const playbackStarted = activePlaybackKey === turnKey;
  const playbackIdle = playbackStarted && fx === null;
  const showFinalSelf =
    !postSwitchPending.self ||
    playbackIdle ||
    (playedSwitch.key === turnKey && playedSwitch.self) ||
    (playbackStarted && fx?.self.animation === 'switch-in');
  const showFinalOpponent =
    !postSwitchPending.opponent ||
    playbackIdle ||
    (playedSwitch.key === turnKey && playedSwitch.opponent) ||
    (playbackStarted && fx?.opponent.animation === 'switch-in');
  const showFinalBoard =
    (!postSwitchPending.self && !postSwitchPending.opponent) ||
    playbackIdle ||
    ((!postSwitchPending.self || showFinalSelf) &&
      (!postSwitchPending.opponent || showFinalOpponent));
  const stagedActives = {
    self: showFinalSelf ? finalActives.self : preActives.self,
    opponent: showFinalOpponent ? finalActives.opponent : preActives.opponent,
  };
  const baseProjection = showFinalBoard ? currentProjection : preProjection;
  const stagedProjection = baseProjection ? { ...baseProjection, actives: stagedActives } : null;
  snapshotActivesRef.current = stagedActives;
  turnKeyRef.current = turnKey;
  preActivesRef.current = preActives;
  finalActivesRef.current = finalActives;

  useEffect(() => {
    setAnimationsEnabled(fxSettings.get().battleAnimations !== false);
    return fxSettings.subscribe((next) => setAnimationsEnabled(next.battleAnimations !== false));
  }, [fxSettings]);

  useEffect(() => {
    const entryId = entry?.id ?? null;
    if (displayedEntryRef.current === entryId) return;
    displayedEntryRef.current = entryId;
    setDisplayedHp(syncDisplayedHp(snapshotActivesRef.current));
  }, [entry?.id]);

  useEffect(() => {
    setTurnIndex(0);
  }, [entry?.id, log]);

  useEffect(() => {
    const key = turnKey;
    if (!animationsEnabled) {
      fxKeyRef.current = null;
      clearFxQueue();
      setActivePlaybackKey(key);
      setPlayedSwitch({ key, self: false, opponent: false });
      setDisplayedHp(syncDisplayedHp(finalActivesRef.current));
      return;
    }
    if (fxKeyRef.current === key) return;
    fxKeyRef.current = key;
    clearFxQueue();
    setActivePlaybackKey(key);
    setPlayedSwitch({ key, self: false, opponent: false });
    if (!replay.result || prefersReducedMotion()) {
      setDisplayedHp(syncDisplayedHp(finalActivesRef.current));
      return;
    }
    const turnEvents = eventsForDisplayedTurn(replay.result.events, displayedEvents, currentTurn);
    const initialActives = turnEvents[0]
      ? activeSpeciesBefore(replay.result.events, turnEvents[0].seq)
      : { self: null, opponent: null };
    const initialShiny = turnEvents[0]
      ? activeShinyBefore(replay.result.events, turnEvents[0].seq)
      : { self: null, opponent: null };
    const steps = deriveBattleFxSequence(turnEvents, fxTokenRef.current + 1, {
      initialActives,
      initialShiny,
    });
    if (steps.length === 0) {
      setDisplayedHp(syncDisplayedHp(finalActivesRef.current));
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
        : { self: null, opponent: null };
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
  const selfSet = findOwnTeamSet(ownTeamSets, projection.actives.self);
  const activeSelf = projection.actives.self
    ? {
        ...projection.actives.self,
        nickname: battleDisplayName(
          projection.actives.self.species,
          projection.actives.self.nickname,
          selfSet?.nickname,
        ),
      }
    : null;
  const activeOpponent = projection.actives.opponent;
  const activeSelfPanel = activeWithDisplayedHp(activeSelf, displayedHp.self);
  const activeOpponentPanel = activeWithDisplayedHp(activeOpponent, displayedHp.opponent);

  const partyHpLabel = (member: (typeof projection.party.self)[number]): string | null =>
    member.healthKnown && member.hpPercent !== null
      ? member.hpMaxKnown && member.hp !== null && member.hpMax !== null
        ? `HP ${member.hpPercent}% (${member.hp}/${member.hpMax})`
        : `HP ${member.hpPercent}%`
      : null;
  const ownMembers = projection.party.self.map((member) => ({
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
                  <MonPanel
                    side="opponent"
                    pokemon={activeOpponentPanel}
                    teraAllowed={teraAllowed}
                    fxClass={panelFxClass(fx, 'opponent')}
                    fxToken={fx?.token ?? 0}
                    fxStatus={fx?.opponent.status ?? null}
                    fxBoost={fx?.opponent.boost ?? null}
                    fxProtect={fx?.opponent.protect ?? null}
                    fxItem={fx?.opponent.item ?? null}
                    fxSwitchLabel={fx?.opponent.switchLabel ?? null}
                    fxSwitchOut={fx?.opponent.switchOut ?? null}
                    fxSwitchOutLabel={fx?.opponent.switchOutLabel ?? null}
                    fxSwitchOutShiny={fx?.opponent.switchOutShiny ?? false}
                    fxIncap={fx?.opponent.incap ?? null}
                    fxSubstituteNotice={fx?.opponent.substituteNotice ?? null}
                    toxicStage={opponentToxicStage}
                  />
                </div>
              </div>
              <div class="battle-arena-row battle-arena-row-self">
                <div class="battle-arena-combatant battle-arena-combatant-self">
                  <MonPanel
                    side="self"
                    pokemon={activeSelfPanel}
                    pokemonSet={selfSet}
                    teraAllowed={teraAllowed}
                    fxClass={panelFxClass(fx, 'self')}
                    fxToken={fx?.token ?? 0}
                    fxStatus={fx?.self.status ?? null}
                    fxBoost={fx?.self.boost ?? null}
                    fxProtect={fx?.self.protect ?? null}
                    fxItem={fx?.self.item ?? null}
                    fxSwitchLabel={fx?.self.switchLabel ?? null}
                    fxSwitchOut={fx?.self.switchOut ?? null}
                    fxSwitchOutLabel={fx?.self.switchOutLabel ?? null}
                    fxSwitchOutShiny={fx?.self.switchOutShiny ?? false}
                    fxIncap={fx?.self.incap ?? null}
                    fxSubstituteNotice={fx?.self.substituteNotice ?? null}
                    toxicStage={selfToxicStage}
                  />
                  <div class="battle-bench-row battle-bench-row-self">
                    <span class="battle-bench-spacer" aria-hidden="true" />
                    {ownMembers.length > 0 && <BattleTeamStrip side="self" members={ownMembers} />}
                    <span
                      class="battle-arena-aside battle-arena-aside-forfeit"
                      aria-hidden="true"
                    />
                  </div>
                </div>
              </div>
              <BattleFxLayers
                fx={fx}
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
    </section>
  );
}
