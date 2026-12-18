import { useEffect, useRef, useState } from 'preact/hooks';

import { settingsStore, type SettingsStore } from '../state/settings';
import { toxicStageForSide } from '../state/status-info';
import {
  activeShinyBefore,
  activeSpeciesBefore,
  activeWithDisplayedHp,
  alignDisplayedHpWithActives,
  deriveBattleFxSequence,
  displayedHpAfterFx,
  displayedHpFromActive,
  panelFxClass,
  prefersReducedMotion,
  syncDisplayedHp,
  type BattleFxSide,
  type BattleFxState,
  type DisplayedHp,
  type DisplayedHpState,
} from '../state/battle-animations';
import type {
  BattleRequestActiveSlot,
  BattleRequestMove,
  BattleSnapshot,
  BattleSlotChoice,
} from '../state/battle';
import type { ActivePokemon } from '../../../coach/src/protocol/types';
import { formatLabel, getGameFormat, getMove, isTeraAllowedInFormat } from '../../../coach/src/dex';
import { buildReferenceEntry } from '../../../coach/src/reference/entries';
import { effectivenessDisplay, moveTypeMultiplier } from '../../../coach/src/rules/effectiveness';
import { getSpeciesTypes } from '../../../teambuilder/src/monotype';
import type { PokemonSet } from '../../../teambuilder/src/set-editor';
import { BattleChat } from '../components/BattleChat';
import { BattleFxLayers } from '../components/BattleFxLayers';
import { BattleSpectators } from '../components/BattleSpectators';
import { BattleTimer } from '../components/BattleTimer';
import { BattleTeamStrip } from '../components/BattleTeamStrip';
import { FieldBar } from '../components/FieldBar';
import { MonPanel } from '../components/MonPanel';
import { Icon } from '../components/Icon';
import { MoveCategoryIcon } from '../components/MoveCategoryIcon';
import { ReferenceCard } from '../components/ReferenceCard';
import { SpeciesSprite } from '../components/SpeciesSprite';
import { TypeBadge } from '../components/TypeIcon';
import { TypeMatchupBadges } from '../components/TypeMatchupBadges';
import { EmptyState, ErrorState, LoadingState } from '../components/States';
import { useReferenceTooltipPosition } from '../components/Tooltip';
import { CoachFeed } from './CoachFeed';
import type { ConnectionState } from '../state/session';

function safeTypes(species: string): string[] {
  try {
    return getSpeciesTypes(species);
  } catch {
    return [];
  }
}

function speciesKey(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** A nickname only when it is present and actually differs from the species name. */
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

function safeMoveType(moveName: string): string {
  try {
    const move = getMove(moveName);
    return move.exists ? move.type : 'Normal';
  } catch {
    return 'Normal';
  }
}

interface BattleMoveDetails {
  type: string;
  category: string;
  power: string;
  accuracy: string;
  priority: string;
  description: string;
}

function battleMoveDetails(moveName: string, moveId: string): BattleMoveDetails {
  let move: ReturnType<typeof getMove> | null = null;
  try {
    const found = getMove(moveId || moveName);
    if (found.exists) move = found;
    else {
      const byName = getMove(moveName);
      if (byName.exists) move = byName;
    }
  } catch {
    move = null;
  }
  return {
    type: move?.type ?? safeMoveType(moveName),
    category: move?.category ?? '',
    power: move && move.basePower > 0 ? String(move.basePower) : '-',
    accuracy: move ? (typeof move.accuracy === 'number' ? `${move.accuracy}%` : 'Always') : '-',
    priority: move ? (move.priority > 0 ? `+${move.priority}` : String(move.priority)) : '-',
    description: move?.shortDesc || move?.desc || 'No description available.',
  };
}

interface BattleMoveSelectionCardProps {
  move: BattleRequestMove;
  index: number;
  slotIndex?: number;
  selected?: boolean;
  blocked: boolean;
  defenderTypes: readonly string[];
  defenderName: string;
  onChooseMove?: (moveIndex: number) => Promise<void> | void;
}

function BattleMoveSelectionCard({
  move,
  index,
  slotIndex = 0,
  selected = false,
  blocked,
  defenderTypes,
  defenderName,
  onChooseMove,
}: BattleMoveSelectionCardProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const position = useReferenceTooltipPosition(open, triggerRef, cardRef);
  const details = battleMoveDetails(move.name, move.id);
  const entry = buildReferenceEntry('move', move.id || move.name);
  const showTooltip = open && entry !== null && position !== null;
  const tipId = `battle-move-tip-${(move.id || move.name).replace(/[^a-zA-Z0-9_-]/g, '-')}-${slotIndex}-${index}`;
  const isStatusMove = details.category === 'Status';
  const multiplier =
    !isStatusMove && defenderTypes.length > 0
      ? moveTypeMultiplier(details.type, defenderTypes)
      : null;
  const effectivenessGlyph =
    multiplier === null || multiplier === 1
      ? null
      : `${Number.isInteger(multiplier) ? multiplier : Number(multiplier.toFixed(2))}×`;
  const effectivenessTone =
    multiplier === null || multiplier === 1
      ? null
      : multiplier === 0
        ? 'immune'
        : multiplier > 1
          ? 'super'
          : 'resisted';
  const effectivenessTitle =
    multiplier === null
      ? undefined
      : `${effectivenessDisplay(multiplier)} against ${defenderName} (${defenderTypes.join('/') || 'unknown typing'}).`;

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open]);

  return (
    <div
      class="battle-move-slot"
      onMouseEnter={() => setOpen(true)}
      onMouseOver={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onMouseOut={(event) => {
        const next = (event as MouseEvent).relatedTarget as Node | null;
        const current = event.currentTarget as HTMLElement | null;
        if (!next || !current || !current.contains(next)) setOpen(false);
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        class={`button battle-move-button move-card battle-move-card${selected ? ' is-selected-choice' : ''}`}
        data-type={details.type}
        data-selected={selected ? 'true' : undefined}
        data-category={details.category || undefined}
        disabled={move.disabled || blocked}
        aria-describedby={showTooltip ? tipId : undefined}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={() => invoke(() => onChooseMove?.(index + 1))}
      >
        <span class="selected-move-head battle-move-head">
          <span class="move-card-name">{move.name}</span>
          <TypeBadge type={details.type} class="move-type-chip" />
          {details.category && <MoveCategoryIcon category={details.category} />}
          {effectivenessGlyph && (
            <span
              class="battle-move-effectiveness"
              role="img"
              data-multiplier={multiplier ?? undefined}
              data-tone={effectivenessTone ?? undefined}
              title={effectivenessTitle}
              aria-label={effectivenessTitle}
            >
              {effectivenessGlyph}
            </span>
          )}
        </span>
        <span class="selected-move-stats battle-move-stats">
          <span class="selected-move-stat">
            <span>Power</span>
            <strong>{details.power}</strong>
          </span>
          <span class="selected-move-stat">
            <span>Accuracy</span>
            <strong>{details.accuracy}</strong>
          </span>
          <span class="selected-move-stat">
            <span>PP</span>
            <strong>
              {move.pp}/{move.maxpp}
            </strong>
          </span>
          <span class="selected-move-stat">
            <span>Priority</span>
            <strong>{details.priority}</strong>
          </span>
        </span>
        <span class="selected-move-desc battle-move-desc">{details.description}</span>
      </button>
      {showTooltip && entry && (
        <ReferenceCard
          entry={entry}
          id={tipId}
          style={position}
          elementRef={(node) => {
            cardRef.current = node;
          }}
        />
      )}
    </div>
  );
}

export interface BattleProps {
  battle: BattleSnapshot | null;
  loading?: boolean;
  error?: string | null;
  onRetry?: () => void;
  connectionState?: ConnectionState;
  moderationNotice?: string | null;
  blocked?: boolean;
  onChooseMove?: (
    moveIndex: number,
    activeSlot?: number,
    targetLoc?: number,
  ) => Promise<void> | void;
  onChooseSwitch?: (slot: number, activeSlot?: number) => Promise<void> | void;
  onMovePreview?: (index: number, direction: -1 | 1) => Promise<void> | void;
  onSetPreviewLead?: (index: number, leadIndex?: number) => Promise<void> | void;
  onClearSlotChoice?: (activeSlot?: number) => void;
  onConfirmPreview?: () => Promise<void> | void;
  onRequestForfeit?: () => void;
  onConfirmForfeit?: () => Promise<void> | void;
  onCancelForfeit?: () => void;
  onCancelChoice?: () => Promise<void> | void;
  onQueueAgain?: () => Promise<void> | void;
  onSendChat?: (text: string) => Promise<void> | void;
  settings?: SettingsStore;
  onRetryCoach?: () => void;
  /** Saved sets for the team you brought into battle, used for your own active stat totals. */
  ownTeamSets?: readonly PokemonSet[];
}

function resultHeading(result: 'win' | 'loss' | 'tie' | null): string {
  if (result === 'win') return 'Victory — you won the battle';
  if (result === 'loss') return 'Defeat — you lost the battle';
  if (result === 'tie') return 'Tie — the battle ended even';
  return 'Battle ended';
}

function switchInDisplayedHp(
  active: ActivePokemon,
  switchHp: { hp: number; hpMax: number } | null,
): DisplayedHp {
  const fallback = displayedHpFromActive(active)!;
  if (!switchHp) return fallback;
  const percent = Math.max(0, Math.min(100, Math.round((switchHp.hp / switchHp.hpMax) * 100)));
  if (active.hpMaxKnown && active.hpMax > 0) {
    const hp = Math.max(0, Math.min(active.hpMax, Math.round((percent / 100) * active.hpMax)));
    return { ...fallback, hp, hpMax: active.hpMax, hpMaxKnown: true, fainted: hp <= 0 };
  }
  return {
    ...fallback,
    hp: Math.max(0, Math.min(switchHp.hpMax, switchHp.hp)),
    hpMax: switchHp.hpMax,
    hpMaxKnown: false,
    fainted: switchHp.hp <= 0,
  };
}

/** Safely dispatch a user-action callback without unhandled promise rejections. */
function invoke(action: (() => Promise<void> | void) | undefined): void {
  if (!action) return;
  try {
    const result = action();
    if (result && typeof (result as Promise<void>).catch === 'function') {
      void (result as Promise<void>).catch(() => {});
    }
  } catch {
    // Unavailable controls never surface as unhandled errors.
  }
}

/**
 * Battle screen and controls (FR-008-FR-012, FR-015, FR-045, FR-051): both actives, field, team
 * preview ordering/confirm, move/switch/forced replacement controls, timer display, plain-language
 * server messages, confirmed forfeit, result/queue-again, faithful log/messages, and integrated
 * retrospective-only CoachFeed. No timer or background code ever sends a game action.
 */
export function Battle({
  battle,
  loading = false,
  error = null,
  onRetry,
  connectionState,
  moderationNotice = null,
  blocked = false,
  onChooseMove,
  onChooseSwitch,
  onSetPreviewLead,
  onClearSlotChoice,
  onConfirmPreview,
  onRequestForfeit,
  onConfirmForfeit,
  onCancelForfeit,
  onCancelChoice,
  onQueueAgain,
  onSendChat,
  settings,
  onRetryCoach,
  ownTeamSets,
}: BattleProps) {
  const fxSettings = settings ?? settingsStore;
  const snapshotActives = battle?.battle.state.actives ?? { self: null, opponent: null };
  const [animationsEnabled, setAnimationsEnabled] = useState<boolean>(
    () => fxSettings.get().battleAnimations !== false,
  );
  const [fx, setFx] = useState<BattleFxState | null>(null);
  const [targetPrompt, setTargetPrompt] = useState<{
    slot: number;
    moveIndex: number;
    move: BattleRequestMove;
  } | null>(null);
  const [displayedHp, setDisplayedHp] = useState<DisplayedHpState>({
    self: null,
    opponent: null,
  });
  const [displayedActives, setDisplayedActives] = useState<{
    self: ActivePokemon | null;
    opponent: ActivePokemon | null;
  }>(() => ({
    self: snapshotActives.self ?? null,
    opponent: snapshotActives.opponent ?? null,
  }));
  const processedSeqRef = useRef<number | null>(null);
  const battleIdRef = useRef<string | null>(null);
  const displayedBattleIdRef = useRef<string | null | undefined>(undefined);
  const snapshotActivesRef = useRef<{
    self: ActivePokemon | null | undefined;
    opponent: ActivePokemon | null | undefined;
  }>({ self: null, opponent: null });
  snapshotActivesRef.current = snapshotActives;
  const fxTokenRef = useRef(0);
  const activeFxRef = useRef<BattleFxState | null>(null);
  const pendingFxRef = useRef<BattleFxState[]>([]);
  const displayedActivesRef = useRef(displayedActives);
  displayedActivesRef.current = displayedActives;
  const knownActivesRef = useRef<Record<string, ActivePokemon>>({});
  for (const active of [snapshotActives.self, snapshotActives.opponent]) {
    if (active) knownActivesRef.current[speciesKey(active.species)] = active;
  }

  const activateDisplayedSwitches = (step: BattleFxState | null): void => {
    if (!step) return;
    const snapshot = snapshotActivesRef.current;
    const resolveSwitch = (side: BattleFxSide): ActivePokemon | null => {
      const panel = step[side];
      if (panel.animation !== 'switch-in') return null;
      const incoming = snapshot[side] ?? null;
      const wanted = panel.switchSpecies;
      if (wanted) {
        if (incoming && speciesKey(incoming.species) === speciesKey(wanted)) return incoming;
        const known = knownActivesRef.current[speciesKey(wanted)];
        if (known) return known;
      }
      return incoming;
    };
    const switchSelf = resolveSwitch('self');
    const switchOpponent = resolveSwitch('opponent');
    if (!switchSelf && !switchOpponent) return;
    setDisplayedActives((previous) => ({
      self: switchSelf ?? previous.self,
      opponent: switchOpponent ?? previous.opponent,
    }));
    setDisplayedHp((previous) => ({
      self: switchSelf ? switchInDisplayedHp(switchSelf, step.self.switchHp) : previous.self,
      opponent: switchOpponent
        ? switchInDisplayedHp(switchOpponent, step.opponent.switchHp)
        : previous.opponent,
    }));
  };

  const showNextFx = (): void => {
    const next = pendingFxRef.current.shift() ?? null;
    activeFxRef.current = next;
    setFx(next);
    activateDisplayedSwitches(next);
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
      displayedHpAfterFx(previous, completed, displayedActivesRef.current),
    );
    const next = pendingFxRef.current.shift() ?? null;
    activeFxRef.current = next;
    if (next) {
      setFx(next);
      activateDisplayedSwitches(next);
    } else {
      setFx(null);
      const snapshot = snapshotActivesRef.current;
      setDisplayedActives((previous) => ({
        self: snapshot.self ?? previous.self,
        opponent: snapshot.opponent ?? previous.opponent,
      }));
      setDisplayedHp((previous) => ({
        self: snapshot.self ? displayedHpFromActive(snapshot.self) : previous.self,
        opponent: snapshot.opponent ? displayedHpFromActive(snapshot.opponent) : previous.opponent,
      }));
    }
  };

  useEffect(() => {
    setTargetPrompt(null);
  }, [battle?.request?.rqid, battle?.battle.id]);

  useEffect(() => {
    setAnimationsEnabled(fxSettings.get().battleAnimations !== false);
    return fxSettings.subscribe((next) => setAnimationsEnabled(next.battleAnimations !== false));
  }, [fxSettings]);

  useEffect(() => {
    const battleId = battle?.battle.id ?? null;
    if (displayedBattleIdRef.current !== battleId) {
      displayedBattleIdRef.current = battleId;
      const snapshot = snapshotActivesRef.current;
      setDisplayedActives({
        self: snapshot.self ?? null,
        opponent: snapshot.opponent ?? null,
      });
      setDisplayedHp(syncDisplayedHp(snapshot));
      return;
    }
    setDisplayedHp((previous) =>
      alignDisplayedHpWithActives(previous, displayedActivesRef.current),
    );
  }, [
    battle?.battle.id,
    displayedActives.self?.species ?? null,
    displayedActives.opponent?.species ?? null,
  ]);

  useEffect(() => {
    if (!animationsEnabled) {
      clearFxQueue();
      const snapshot = snapshotActivesRef.current;
      setDisplayedActives({
        self: snapshot.self ?? null,
        opponent: snapshot.opponent ?? null,
      });
      setDisplayedHp(syncDisplayedHp(snapshot));
      return;
    }
    const events = battle?.battle.events ?? [];
    const battleId = battle?.battle.id ?? null;
    const lastSeq = events.length > 0 ? events[events.length - 1]!.seq : -1;
    if (battleIdRef.current !== battleId) {
      battleIdRef.current = battleId;
      processedSeqRef.current = lastSeq;
      clearFxQueue();
      const snapshot = snapshotActivesRef.current;
      setDisplayedActives({
        self: snapshot.self ?? null,
        opponent: snapshot.opponent ?? null,
      });
      setDisplayedHp(syncDisplayedHp(snapshot));
      return;
    }
    if (processedSeqRef.current === null) {
      processedSeqRef.current = lastSeq;
      return;
    }
    const fresh = events.filter((event) => event.seq > (processedSeqRef.current as number));
    if (fresh.length === 0) return;
    processedSeqRef.current = fresh[fresh.length - 1]!.seq;
    if (battle?.battle.status === 'preview' || prefersReducedMotion()) {
      clearFxQueue();
      const snapshot = snapshotActivesRef.current;
      setDisplayedActives({
        self: snapshot.self ?? null,
        opponent: snapshot.opponent ?? null,
      });
      setDisplayedHp(syncDisplayedHp(snapshot));
      return;
    }
    const initialActives = activeSpeciesBefore(events, fresh[0]!.seq);
    const initialShiny = activeShinyBefore(events, fresh[0]!.seq);
    const steps = deriveBattleFxSequence(fresh, fxTokenRef.current + 1, {
      initialActives,
      initialShiny,
    });
    if (steps.length === 0) {
      if (!activeFxRef.current) {
        const snapshot = snapshotActivesRef.current;
        setDisplayedActives({
          self: snapshot.self ?? null,
          opponent: snapshot.opponent ?? null,
        });
        setDisplayedHp(syncDisplayedHp(snapshot));
      }
      return;
    }
    const snapshot = snapshotActivesRef.current;
    const currentDisplayed = displayedActivesRef.current;
    const hadPendingFx = activeFxRef.current !== null || pendingFxRef.current.length > 0;
    const twoSides: Array<BattleFxSide> = ['self', 'opponent'];
    const nextDisplayed = { ...currentDisplayed };
    for (const side of twoSides) {
      const incoming = snapshot[side] ?? null;
      const shown = currentDisplayed[side];
      const hasSwitchStep = steps.some((step) => step[side].animation === 'switch-in');
      const speciesChanged =
        (shown?.species ?? '').toLowerCase() !== (incoming?.species ?? '').toLowerCase();
      // A replacement switch is staged until its own switch-in step so the previous Pok�mon
      // remains visible through its hit/faint steps instead of the incoming one fainting. Keep
      // a fainted active on screen too when the server clears the active slot before the switch.
      if (!incoming) {
        nextDisplayed[side] = shown;
      } else if (shown && speciesChanged && (hadPendingFx || hasSwitchStep)) {
        nextDisplayed[side] = shown;
      } else if (hasSwitchStep && !shown) {
        nextDisplayed[side] = shown;
      } else {
        nextDisplayed[side] = incoming;
      }
    }
    if (
      nextDisplayed.self !== currentDisplayed.self ||
      nextDisplayed.opponent !== currentDisplayed.opponent
    ) {
      setDisplayedActives(nextDisplayed);
    }
    fxTokenRef.current += steps.length;
    pendingFxRef.current.push(...steps);
    if (!activeFxRef.current) showNextFx();
  }, [battle?.battle.events, battle?.battle.status, battle?.battle.id, animationsEnabled]);

  if (loading) {
    return <LoadingState label="Loading battle…" />;
  }
  if (error) {
    return <ErrorState title="Battle unavailable" message={error} onRetry={onRetry} />;
  }
  if (!battle) {
    return (
      <EmptyState
        title="No battle in progress"
        description="Join a queue from the Lobby when you are ready to play."
      />
    );
  }

  const { battle: fight, request, teamPreview } = battle;
  const selfToxicStage = toxicStageForSide(fight.events, 'self');
  const opponentToxicStage = toxicStageForSide(fight.events, 'opponent');
  const teraAllowed = isTeraAllowedInFormat(fight.format);
  const blockedByModeration = blocked || Boolean(moderationNotice);
  const status = fight.status;
  const doublesFormat =
    getGameFormat(fight.format)?.gameType === 'doubles' ||
    /doubles|vgc|2v2/i.test(fight.format) ||
    /doubles|vgc|2v2/i.test(formatLabel(fight.format));
  const leadSlots = doublesFormat ? teamPreview.order.slice(0, 2) : [teamPreview.order[0] ?? 1];
  const resolveDisplayedActive = (
    shown: ActivePokemon | null,
    current: ActivePokemon | null | undefined,
  ): ActivePokemon | null => {
    if (!shown) return current ?? null;
    if (!current) return shown;
    // Same species: keep the newest snapshot fields (nickname, boosts, etc.) while staged HP
    // still controls the displayed health. Different species means an older Pok�mon is staged
    // through its hit/faint steps until the replacement's own switch-in step.
    return speciesKey(shown.species) === speciesKey(current.species) ? current : shown;
  };
  const activeSelf = resolveDisplayedActive(displayedActives.self, fight.state.actives.self);
  const activeOpponent = resolveDisplayedActive(
    displayedActives.opponent,
    fight.state.actives.opponent,
  );
  const opponentDefenderTypes = activeOpponent
    ? activeOpponent.terastallized && activeOpponent.teraType
      ? [activeOpponent.teraType]
      : safeTypes(activeOpponent.species)
    : [];
  const opponentDefenderName =
    activeOpponent?.nickname?.trim() || activeOpponent?.species || 'the opponent';
  const selfSet = findOwnTeamSet(ownTeamSets, activeSelf);
  const activeSelfDisplay = activeSelf
    ? {
        ...activeSelf,
        nickname: battleDisplayName(activeSelf.species, activeSelf.nickname, selfSet?.nickname),
      }
    : null;
  const activeSelfPanel = activeWithDisplayedHp(activeSelfDisplay, displayedHp.self);
  const activeOpponentPanel = activeWithDisplayedHp(activeOpponent, displayedHp.opponent);
  const rawSelfSlots: Array<ActivePokemon | null> = fight.state.activeSlots?.self?.length
    ? fight.state.activeSlots.self
    : [fight.state.actives.self];
  const rawOpponentSlots: Array<ActivePokemon | null> = fight.state.activeSlots?.opponent?.length
    ? fight.state.activeSlots.opponent
    : [fight.state.actives.opponent];
  const multiSlotDisplay = rawSelfSlots.length > 1 || rawOpponentSlots.length > 1;
  const selfPanelFor = (pokemon: ActivePokemon | null): ActivePokemon | null => {
    if (!pokemon) return null;
    const set = findOwnTeamSet(ownTeamSets, pokemon);
    return {
      ...pokemon,
      nickname: battleDisplayName(pokemon.species, pokemon.nickname, set?.nickname),
    };
  };
  const selfPanels: Array<ActivePokemon | null> = multiSlotDisplay
    ? rawSelfSlots.map((pokemon) => selfPanelFor(pokemon))
    : [activeSelfPanel];
  const opponentPanels: Array<ActivePokemon | null> = multiSlotDisplay
    ? rawOpponentSlots
    : [activeOpponentPanel];
  const slotChoiceBySlot = new Map<number, BattleSlotChoice>(
    (battle.slotChoices ?? []).map((choice) => [choice.slot, choice]),
  );
  const moveRequestSlots: BattleRequestActiveSlot[] = request?.activeSlots?.length
    ? request.activeSlots
    : request && request.moves.length > 0 && !request.forceSwitch
      ? [{ index: 0, moves: request.moves }]
      : [];
  const forceSwitchSlots = request?.forceSwitch
    ? request.forceSwitchSlots?.length
      ? request.forceSwitchSlots
          .map((needsSwitch, index) => (needsSwitch ? index : -1))
          .filter((index) => index >= 0)
      : [0]
    : [];
  const isDoublesTurn =
    multiSlotDisplay ||
    moveRequestSlots.length > 1 ||
    (request?.activeSlotCount ?? 0) > 1 ||
    (request?.forceSwitchSlots?.length ?? 0) > 1 ||
    doublesFormat;
  const activeSlotLabel = (slotIndex: number): string => {
    const pokemon = rawSelfSlots[slotIndex] ?? null;
    return pokemon?.nickname?.trim() || pokemon?.species || `Active slot ${slotIndex + 1}`;
  };
  const targetCandidatesFor = (
    slotIndex: number,
    move: BattleRequestMove,
  ): Array<{ loc: number; label: string }> => {
    const target = (move.target ?? '').toLowerCase();
    const candidates: Array<{ loc: number; label: string; slotIndex: number }> = [];
    const addSlot = (slots: Array<ActivePokemon | null>, side: 'ally' | 'foe'): void => {
      slots.forEach((pokemon, index) => {
        if (!pokemon) return;
        candidates.push({
          loc: side === 'foe' ? index + 1 : -(index + 1),
          label: pokemon.nickname?.trim() || pokemon.species,
          slotIndex: index,
        });
      });
    };
    if (target === 'normal') {
      addSlot(rawOpponentSlots, 'foe');
      addSlot(rawSelfSlots, 'ally');
      return candidates.filter((candidate) => candidate.slotIndex !== slotIndex);
    } else if (target === 'adjacentfoe') {
      addSlot(rawOpponentSlots, 'foe');
    } else if (target === 'adjacentally') {
      addSlot(rawSelfSlots, 'ally');
      return candidates.filter((candidate) => candidate.slotIndex !== slotIndex);
    } else if (target === 'adjacentallyorself') {
      addSlot(rawSelfSlots, 'ally');
    } else if (target === 'any') {
      addSlot(rawOpponentSlots, 'foe');
      addSlot(rawSelfSlots, 'ally');
      return candidates.filter((candidate) => candidate.slotIndex !== slotIndex);
    }
    return candidates;
  };
  const chooseMoveForSlot = (
    slotIndex: number,
    moveIndex: number,
    move: BattleRequestMove,
  ): void => {
    if (
      isDoublesTurn &&
      new Set(['normal', 'any', 'adjacentally', 'adjacentallyorself', 'adjacentfoe']).has(
        (move.target ?? '').toLowerCase(),
      )
    ) {
      setTargetPrompt({ slot: slotIndex, moveIndex, move });
      return;
    }
    setTargetPrompt(null);
    invoke(() => onChooseMove?.(moveIndex, slotIndex));
  };
  const firstSwitchTargetSlot = (): number => {
    if (request?.forceSwitch && forceSwitchSlots.length > 0) {
      return (
        forceSwitchSlots.find((slot) => !slotChoiceBySlot.has(slot)) ?? forceSwitchSlots[0] ?? 0
      );
    }
    const slots = moveRequestSlots.length > 0 ? moveRequestSlots.map((slot) => slot.index) : [0];
    return slots.find((slot) => !slotChoiceBySlot.has(slot)) ?? slots[0] ?? 0;
  };
  const previewNickname = (
    side: 'self' | 'opponent',
    species: string,
    index: number,
  ): string | null => {
    if (side === 'self') {
      const fromStream = distinctNickname(teamPreview.selfNicknames?.[index], species);
      if (fromStream) return fromStream;
      const indexedSet = ownTeamSets?.[index];
      if (indexedSet && speciesKey(indexedSet.species) === speciesKey(species)) {
        const indexedNickname = distinctNickname(indexedSet.nickname, species);
        if (indexedNickname) return indexedNickname;
      }
      const matchedSet = ownTeamSets?.find(
        (set) => speciesKey(set.species) === speciesKey(species),
      );
      return distinctNickname(matchedSet?.nickname, species);
    }
    return distinctNickname(teamPreview.opponentNicknames?.[index], species);
  };
  const ownPartyBase =
    fight.state.party.self.length > 0
      ? fight.state.party.self
      : teamPreview.self.map((species, index) => ({
          species,
          nickname: previewNickname('self', species, index),
          shiny: teamPreview.selfShiny[index] === true,
          hp: null,
          hpMax: null,
          hpMaxKnown: false,
          hpPercent: null,
          status: null,
          fainted: false,
          active: Boolean(activeSelf && speciesKey(activeSelf.species) === speciesKey(species)),
          healthKnown: false,
        }));
  const ownParty = ownPartyBase.map((member) => ({
    ...member,
    nickname:
      distinctNickname(member.nickname, member.species) ??
      distinctNickname(
        ownTeamSets?.find((set) => speciesKey(set.species) === speciesKey(member.species))
          ?.nickname,
        member.species,
      ),
  }));
  const opponentPartyBase =
    fight.state.party.opponent.length > 0
      ? fight.state.party.opponent
      : teamPreview.opponent.map((species, index) => ({
          species,
          nickname: previewNickname('opponent', species, index),
          shiny: teamPreview.opponentShiny[index] === true,
          hp: null,
          hpMax: null,
          hpMaxKnown: false,
          hpPercent: null,
          status: null,
          fainted: false,
          active: Boolean(
            activeOpponent && speciesKey(activeOpponent.species) === speciesKey(species),
          ),
          healthKnown: false,
        }));
  const opponentParty = opponentPartyBase.map((member) => ({
    ...member,
    nickname: distinctNickname(member.nickname, member.species),
  }));
  const partyHpLabel = (member: (typeof ownParty)[number]): string | null =>
    member.healthKnown && member.hpPercent !== null
      ? member.hpMaxKnown && member.hp !== null && member.hpMax !== null
        ? `HP ${member.hpPercent}% (${member.hp}/${member.hpMax})`
        : `HP ${member.hpPercent}%`
      : null;
  const ownMembers = ownParty.map((member) => {
    const key = speciesKey(member.species);
    const option = request?.switches.find((entry) => speciesKey(entry.species) === key);
    return {
      species: member.species,
      nickname: member.nickname,
      shiny: member.shiny || option?.shiny === true,
      active: member.active,
      fainted: member.fainted,
      hpLabel: partyHpLabel(member),
      hpPercent: member.healthKnown ? member.hpPercent : null,
      status: member.healthKnown ? member.status : null,
      healthKnown: member.healthKnown,
      switchSlot: !member.active && !member.fainted && option ? option.slot : null,
    };
  });
  const opponentMembers = opponentParty.map((member) => ({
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

  return (
    <section class="battle-screen" aria-labelledby="battle-heading">
      <header class="battle-header state-panel">
        <div class="battle-header-main">
          <h3 id="battle-heading" class="section-heading" data-format={fight.format}>
            Battle — {formatLabel(fight.format)}
          </h3>
          <p class="battle-players">
            <span class="player-chip player-self">
              <Icon name="user" class="player-chip-icon" />
              You: {fight.players.self.name || 'Unknown'}
            </span>
            <span class="versus" aria-hidden="true">
              vs
            </span>
            <span class="player-chip player-opponent">
              Opponent: {fight.players.opponent.name || 'Unknown'}
            </span>
          </p>
        </div>
        <div class="battle-header-side">
          <BattleSpectators names={battle.spectators} />
          {status !== 'ended' && (
            <span class="battle-turn-chip">
              {status === 'preview' ? 'Team preview' : `Turn ${fight.turn}`}
            </span>
          )}
        </div>
      </header>

      {moderationNotice && (
        <section
          class="state-panel state-error notice-panel"
          role="alert"
          aria-label="Moderation notice"
        >
          <p>{moderationNotice}</p>
        </section>
      )}

      {status === 'preview' && (
        <section class="team-preview state-panel" aria-label="Team preview">
          <header class="section-intro">
            <div>
              <h4>Team preview</h4>
              <p>
                Choose which Pokémon {doublesFormat ? 'lead (first two slots)' : 'leads'}, then
                confirm before the battle begins.
              </p>
            </div>
          </header>
          <div class="team-preview-columns">
            <div class="preview-team-card preview-team-self">
              <h5>Your team</h5>
              <ol class="team-preview-list">
                {teamPreview.self.map((species, index) => {
                  const leadPosition = leadSlots.indexOf(index + 1);
                  const isLead = leadPosition >= 0;
                  const nickname = previewNickname('self', species, index);
                  const displayName = nickname ?? species;
                  const types = safeTypes(species);
                  return (
                    <li
                      key={`${species}-${index}`}
                      class={`team-preview-item${isLead ? ' is-lead' : ''}`}
                      data-type={types[0] ?? 'Normal'}
                      data-type2={types[1] ?? undefined}
                    >
                      <span class="preview-slot">{index + 1}</span>
                      <SpeciesSprite
                        species={species}
                        shiny={teamPreview.selfShiny?.[index] === true}
                        class="preview-sprite"
                      />
                      <span class="preview-name">
                        <span class="preview-species">{displayName}</span>
                        {nickname && <span class="preview-species-sub">{species}</span>}
                      </span>
                      <TypeMatchupBadges
                        types={types}
                        class="preview-types"
                        badgeClass="mon-type-chip"
                        id={`battle-preview-type-tip-self-${index}`}
                      />
                      <span class="team-preview-controls">
                        {isLead ? (
                          <span class="preview-lead-badge">
                            <Icon name="check" class="preview-lead-icon" />
                            {doublesFormat ? `Lead ${leadPosition + 1}` : 'Lead'}
                          </span>
                        ) : doublesFormat ? (
                          <span class="preview-lead-actions">
                            <button
                              type="button"
                              class="button button-small preview-lead-button"
                              aria-label={`Set ${displayName} as lead 1`}
                              disabled={blockedByModeration}
                              onClick={() => invoke(() => onSetPreviewLead?.(index, 0))}
                            >
                              Lead 1
                            </button>
                            <button
                              type="button"
                              class="button button-small preview-lead-button"
                              aria-label={`Set ${displayName} as lead 2`}
                              disabled={blockedByModeration}
                              onClick={() => invoke(() => onSetPreviewLead?.(index, 1))}
                            >
                              Lead 2
                            </button>
                          </span>
                        ) : (
                          <button
                            type="button"
                            class="button button-small preview-lead-button"
                            aria-label={`Set ${displayName} as lead`}
                            disabled={blockedByModeration}
                            onClick={() => invoke(() => onSetPreviewLead?.(index))}
                          >
                            Set as lead
                          </button>
                        )}
                      </span>
                    </li>
                  );
                })}
              </ol>
            </div>
            <div class="preview-team-card preview-team-opponent">
              <h5>Opponent team</h5>
              <ul class="team-preview-list opponent-preview-list">
                {teamPreview.opponent.map((species, index) => {
                  const nickname = previewNickname('opponent', species, index);
                  const displayName = nickname ?? species;
                  const types = safeTypes(species);
                  return (
                    <li
                      key={`${species}-${index}`}
                      class="team-preview-item"
                      data-type={types[0] ?? 'Normal'}
                      data-type2={types[1] ?? undefined}
                    >
                      <span class="preview-slot">{index + 1}</span>
                      <SpeciesSprite
                        species={species}
                        shiny={teamPreview.opponentShiny?.[index] === true}
                        class="preview-sprite"
                      />
                      <span class="preview-name">
                        <span class="preview-species">{displayName}</span>
                        {nickname && <span class="preview-species-sub">{species}</span>}
                      </span>
                      <TypeMatchupBadges
                        types={types}
                        class="preview-types"
                        badgeClass="mon-type-chip"
                        id={`battle-preview-type-tip-opponent-${index}`}
                      />
                    </li>
                  );
                })}
              </ul>
            </div>
          </div>
          {battle.pendingChoice?.kind === 'team' ? (
            <div class="battle-waiting preview-waiting" role="status" aria-live="polite">
              <span class="waiting-dots" aria-hidden="true">
                <span />
                <span />
                <span />
              </span>
              <p>Waiting for the opponent...</p>
              <button
                type="button"
                class="button battle-cancel-choice-button"
                disabled={blockedByModeration}
                onClick={() => invoke(onCancelChoice)}
              >
                Cancel team preview
              </button>
            </div>
          ) : (
            <button
              type="button"
              class="button button-primary button-large confirm-preview-button"
              disabled={blockedByModeration}
              onClick={() => invoke(onConfirmPreview)}
            >
              {doublesFormat ? 'Confirm leads' : 'Confirm lead'}
            </button>
          )}
        </section>
      )}

      {status !== 'preview' && (
        <div class="battle-layout">
          <div class="battle-main-column">
            <div
              class="battle-actives"
              data-weather={fight.state.field.weather ?? 'None'}
              data-terrain={fight.state.field.terrain ?? 'None'}
            >
              <div class="battle-arena-row battle-arena-row-opponent">
                <div class="battle-arena-combatant battle-arena-combatant-opponent">
                  <div class="battle-bench-row battle-bench-row-opponent">
                    <div class="battle-arena-aside battle-arena-aside-timer">
                      <BattleTimer timer={fight.timer} />
                    </div>
                    {opponentMembers.length > 0 && (
                      <BattleTeamStrip side="opponent" members={opponentMembers} />
                    )}
                    <span class="battle-bench-spacer" aria-hidden="true" />
                  </div>
                  {opponentPanels.length > 1 ? (
                    <div class="battle-active-panels is-doubles">
                      {opponentPanels.map((panel, panelIndex) => (
                        <MonPanel
                          key={`opponent-${panel?.species ?? 'empty'}-${panelIndex}`}
                          side="opponent"
                          pokemon={panel}
                          teraAllowed={teraAllowed}
                          fxClass={panelFxClass(fx, 'opponent')}
                          fxToken={fx?.token ?? 0}
                          fxStatus={panelIndex === 0 ? (fx?.opponent.status ?? null) : null}
                          fxBoost={panelIndex === 0 ? (fx?.opponent.boost ?? null) : null}
                          fxProtect={panelIndex === 0 ? (fx?.opponent.protect ?? null) : null}
                          fxItem={panelIndex === 0 ? (fx?.opponent.item ?? null) : null}
                          fxSwitchLabel={
                            panelIndex === 0 ? (fx?.opponent.switchLabel ?? null) : null
                          }
                          fxSwitchOut={panelIndex === 0 ? (fx?.opponent.switchOut ?? null) : null}
                          fxSwitchOutLabel={
                            panelIndex === 0 ? (fx?.opponent.switchOutLabel ?? null) : null
                          }
                          fxSwitchOutShiny={
                            panelIndex === 0 ? (fx?.opponent.switchOutShiny ?? false) : false
                          }
                          fxIncap={panelIndex === 0 ? (fx?.opponent.incap ?? null) : null}
                          fxSubstituteNotice={
                            panelIndex === 0 ? (fx?.opponent.substituteNotice ?? null) : null
                          }
                          toxicStage={opponentToxicStage}
                        />
                      ))}
                    </div>
                  ) : (
                    <MonPanel
                      key={`opponent-${opponentPanels[0]?.species ?? 'empty'}-0`}
                      side="opponent"
                      pokemon={opponentPanels[0] ?? null}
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
                  )}
                </div>
              </div>
              <div class="battle-arena-row battle-arena-row-self">
                <div class="battle-arena-combatant battle-arena-combatant-self">
                  {selfPanels.length > 1 ? (
                    <div class="battle-active-panels is-doubles">
                      {selfPanels.map((panel, panelIndex) => (
                        <MonPanel
                          key={`self-${panel?.species ?? 'empty'}-${panelIndex}`}
                          side="self"
                          pokemon={panel}
                          pokemonSet={findOwnTeamSet(ownTeamSets, panel)}
                          teraAllowed={teraAllowed}
                          fxClass={panelFxClass(fx, 'self')}
                          fxToken={fx?.token ?? 0}
                          fxStatus={panelIndex === 0 ? (fx?.self.status ?? null) : null}
                          fxBoost={panelIndex === 0 ? (fx?.self.boost ?? null) : null}
                          fxProtect={panelIndex === 0 ? (fx?.self.protect ?? null) : null}
                          fxItem={panelIndex === 0 ? (fx?.self.item ?? null) : null}
                          fxSwitchLabel={panelIndex === 0 ? (fx?.self.switchLabel ?? null) : null}
                          fxSwitchOut={panelIndex === 0 ? (fx?.self.switchOut ?? null) : null}
                          fxSwitchOutLabel={
                            panelIndex === 0 ? (fx?.self.switchOutLabel ?? null) : null
                          }
                          fxSwitchOutShiny={
                            panelIndex === 0 ? (fx?.self.switchOutShiny ?? false) : false
                          }
                          fxIncap={panelIndex === 0 ? (fx?.self.incap ?? null) : null}
                          fxSubstituteNotice={
                            panelIndex === 0 ? (fx?.self.substituteNotice ?? null) : null
                          }
                          toxicStage={selfToxicStage}
                        />
                      ))}
                    </div>
                  ) : (
                    <MonPanel
                      key={`self-${selfPanels[0]?.species ?? 'empty'}-0`}
                      side="self"
                      pokemon={selfPanels[0] ?? null}
                      pokemonSet={findOwnTeamSet(ownTeamSets, selfPanels[0] ?? null)}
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
                  )}
                  <div class="battle-bench-row battle-bench-row-self">
                    <span class="battle-bench-spacer" aria-hidden="true" />
                    {ownMembers.length > 0 && (
                      <BattleTeamStrip
                        side="self"
                        members={ownMembers}
                        disabled={blockedByModeration}
                        onChooseSwitch={(slot) =>
                          invoke(() =>
                            isDoublesTurn
                              ? onChooseSwitch?.(slot, firstSwitchTargetSlot())
                              : onChooseSwitch?.(slot),
                          )
                        }
                      />
                    )}
                    <div class="battle-arena-aside battle-arena-aside-forfeit">
                      {status !== 'ended' && (
                        <section class="forfeit-section" aria-label="Forfeit">
                          {!battle.pendingForfeit ? (
                            <button
                              type="button"
                              class="battle-forfeit-button"
                              disabled={blockedByModeration}
                              onClick={() => onRequestForfeit?.()}
                            >
                              <Icon name="flag" class="battle-forfeit-icon" />
                              Forfeit
                            </button>
                          ) : (
                            <div
                              class="forfeit-confirm"
                              role="alertdialog"
                              aria-label="Confirm forfeit"
                            >
                              <p>Forfeit this battle? Your opponent will be awarded the win.</p>
                              <div class="inline-actions">
                                <button
                                  type="button"
                                  class="button button-danger"
                                  disabled={blockedByModeration}
                                  onClick={() => invoke(onConfirmForfeit)}
                                >
                                  Confirm forfeit
                                </button>
                                <button
                                  type="button"
                                  class="button"
                                  onClick={() => onCancelForfeit?.()}
                                >
                                  Cancel
                                </button>
                              </div>
                            </div>
                          )}
                        </section>
                      )}
                    </div>
                  </div>
                </div>
              </div>
              {status === 'active' && !request?.teamPreview && (
                <section class="battle-controls" aria-label="Battle controls">
                  {request?.wait ? (
                    <div class="battle-waiting">
                      <span class="waiting-dots" aria-hidden="true">
                        <span />
                        <span />
                        <span />
                      </span>
                      <p>Waiting for the server…</p>
                    </div>
                  ) : request && moveRequestSlots.length > 0 && !request.forceSwitch ? (
                    isDoublesTurn ? (
                      <div class="move-controls move-controls-doubles">
                        {(battle.slotChoices ?? []).length > 0 && (
                          <div class="battle-double-choice-summary" role="status">
                            <span>
                              Chosen:{' '}
                              {(battle.slotChoices ?? [])
                                .map((choice) =>
                                  choice.kind === 'move'
                                    ? choice.label
                                    : `Switch to ${choice.label}`,
                                )
                                .join(' + ')}
                            </span>
                            <button
                              type="button"
                              class="button button-small"
                              disabled={blockedByModeration}
                              onClick={() => invoke(() => onClearSlotChoice?.())}
                            >
                              Clear choices
                            </button>
                          </div>
                        )}
                        {moveRequestSlots.map((slot) => {
                          const chosen = slotChoiceBySlot.get(slot.index);
                          const candidates = targetPrompt
                            ? targetCandidatesFor(slot.index, targetPrompt.move)
                            : [];
                          return (
                            <section
                              class="battle-double-slot"
                              data-active-slot={slot.index}
                              key={`active-slot-${slot.index}`}
                            >
                              <header class="battle-double-slot-head">
                                <h5>{activeSlotLabel(slot.index)}</h5>
                                {chosen && (
                                  <span class="battle-double-slot-choice">
                                    Chosen:{' '}
                                    {chosen.kind === 'move'
                                      ? chosen.label
                                      : `Switch to ${chosen.label}`}
                                  </span>
                                )}
                              </header>
                              <div class="button-row move-grid">
                                {slot.moves.map((move, index) => (
                                  <BattleMoveSelectionCard
                                    key={`${move.id}-${slot.index}-${index}`}
                                    move={move}
                                    index={index}
                                    slotIndex={slot.index}
                                    selected={
                                      chosen?.kind === 'move' && chosen.moveIndex === index + 1
                                    }
                                    blocked={blockedByModeration}
                                    defenderTypes={opponentDefenderTypes}
                                    defenderName={opponentDefenderName}
                                    onChooseMove={(moveIndex) =>
                                      chooseMoveForSlot(slot.index, moveIndex, move)
                                    }
                                  />
                                ))}
                              </div>
                              {targetPrompt && targetPrompt.slot === slot.index && (
                                <div
                                  class="battle-target-prompt"
                                  role="group"
                                  aria-label={`Choose target for ${targetPrompt.move.name}`}
                                >
                                  <p>Choose a target for {targetPrompt.move.name}:</p>
                                  <div class="button-row">
                                    {candidates.map((candidate) => (
                                      <button
                                        type="button"
                                        key={`${candidate.loc}-${candidate.label}`}
                                        class="button button-small"
                                        aria-label={`Target ${candidate.label}`}
                                        disabled={blockedByModeration}
                                        onClick={() => {
                                          const prompt = targetPrompt;
                                          setTargetPrompt(null);
                                          invoke(() =>
                                            onChooseMove?.(
                                              prompt.moveIndex,
                                              prompt.slot,
                                              candidate.loc,
                                            ),
                                          );
                                        }}
                                      >
                                        {candidate.label}
                                      </button>
                                    ))}
                                    <button
                                      type="button"
                                      class="button button-small"
                                      onClick={() => setTargetPrompt(null)}
                                    >
                                      Cancel target
                                    </button>
                                  </div>
                                  {candidates.length === 0 && (
                                    <p class="battle-target-empty">
                                      No valid targets are available.
                                    </p>
                                  )}
                                </div>
                              )}
                              {request.switches.length > 0 && (
                                <div class="battle-double-switch-row">
                                  <span class="battle-double-switch-label">Switch:</span>
                                  <div class="button-row">
                                    {request.switches.map((option) => (
                                      <button
                                        key={`${slot.index}-${option.slot}`}
                                        type="button"
                                        class={`button button-small${
                                          chosen?.kind === 'switch' &&
                                          chosen.switchSlot === option.slot
                                            ? ' is-selected-choice'
                                            : ''
                                        }`}
                                        aria-label={`Switch ${activeSlotLabel(
                                          slot.index,
                                        )} to ${option.species}`}
                                        disabled={blockedByModeration}
                                        onClick={() =>
                                          invoke(() => onChooseSwitch?.(option.slot, slot.index))
                                        }
                                      >
                                        Switch to {option.species}
                                      </button>
                                    ))}
                                  </div>
                                </div>
                              )}
                            </section>
                          );
                        })}
                      </div>
                    ) : (
                      <div class="move-controls">
                        <div class="button-row move-grid">
                          {request.moves.map((move, index) => (
                            <BattleMoveSelectionCard
                              key={`${move.id}-${index}`}
                              move={move}
                              index={index}
                              blocked={blockedByModeration}
                              defenderTypes={opponentDefenderTypes}
                              defenderName={opponentDefenderName}
                              onChooseMove={onChooseMove}
                            />
                          ))}
                        </div>
                      </div>
                    )
                  ) : null}

                  {request?.forceSwitch && !request.wait && (
                    <>
                      <div class="battle-force-switch" role="status">
                        <h4>Choose a replacement Pokémon</h4>
                        <p>
                          {isDoublesTurn
                            ? 'Choose a replacement for each fainted active slot.'
                            : 'Select a benched Pokémon from your team strip to send out.'}
                        </p>
                      </div>
                      {isDoublesTurn && (
                        <div class="move-controls move-controls-doubles">
                          {forceSwitchSlots.map((slotIndex) => {
                            const chosen = slotChoiceBySlot.get(slotIndex);
                            return (
                              <section
                                class="battle-double-slot"
                                data-active-slot={slotIndex}
                                key={`replacement-slot-${slotIndex}`}
                              >
                                <header class="battle-double-slot-head">
                                  <h5>Replacement for active slot {slotIndex + 1}</h5>
                                  {chosen && (
                                    <span class="battle-double-slot-choice">
                                      Chosen: Switch to {chosen.label}
                                    </span>
                                  )}
                                </header>
                                <div class="button-row">
                                  {request.switches.map((option) => (
                                    <button
                                      key={`${slotIndex}-${option.slot}`}
                                      type="button"
                                      class={`button button-small${
                                        chosen?.kind === 'switch' &&
                                        chosen.switchSlot === option.slot
                                          ? ' is-selected-choice'
                                          : ''
                                      }`}
                                      aria-label={`Switch active slot ${
                                        slotIndex + 1
                                      } to ${option.species}`}
                                      disabled={blockedByModeration}
                                      onClick={() =>
                                        invoke(() => onChooseSwitch?.(option.slot, slotIndex))
                                      }
                                    >
                                      Switch to {option.species}
                                    </button>
                                  ))}
                                </div>
                              </section>
                            );
                          })}
                        </div>
                      )}
                    </>
                  )}

                  {!request && (
                    <div class="battle-waiting">
                      <span class="waiting-dots" aria-hidden="true">
                        <span />
                        <span />
                        <span />
                      </span>
                      <p>Waiting for the server…</p>
                      {battle.pendingChoice && (
                        <>
                          <span class="battle-pending-choice-label">
                            {battle.pendingChoice.kind === 'move'
                              ? `Selected move: ${battle.pendingChoice.label}`
                              : battle.pendingChoice.kind === 'switch'
                                ? `Selected switch: ${battle.pendingChoice.label}`
                                : `Selected actions: ${battle.pendingChoice.label}`}
                          </span>
                          <button
                            type="button"
                            class="button button-small battle-cancel-choice-button"
                            disabled={blockedByModeration}
                            onClick={() => invoke(onCancelChoice)}
                          >
                            {battle.pendingChoice.kind === 'move'
                              ? 'Cancel move'
                              : battle.pendingChoice.kind === 'switch'
                                ? 'Cancel switch'
                                : 'Cancel choice'}
                          </button>
                        </>
                      )}
                    </div>
                  )}
                </section>
              )}
              <BattleFxLayers
                fx={fx}
                onLifecycleEnd={() => {
                  if (!fx || activeFxRef.current?.token !== fx.token) return;
                  completeActiveFx();
                }}
              />
            </div>

            {status === 'ended' && (
              <section
                class="battle-result state-panel"
                role="status"
                aria-label="Battle result"
                data-result={fight.result ?? 'none'}
              >
                <span class="battle-result-icon" aria-hidden="true">
                  <Icon name={fight.result === 'win' ? 'shield' : 'info'} />
                </span>
                <div class="battle-result-body">
                  <h4>{resultHeading(fight.result)}</h4>
                  {fight.resultReason && (
                    <p class="battle-result-reason">Reason: {fight.resultReason}</p>
                  )}
                </div>
                <button
                  type="button"
                  class="button button-primary queue-again-button"
                  onClick={() => invoke(onQueueAgain)}
                >
                  Queue again
                </button>
              </section>
            )}

            <BattleChat
              serverMessages={battle.serverMessages}
              selfName={fight.players.self.name}
              opponentName={fight.players.opponent.name}
              disabled={
                status === 'ended' ||
                blockedByModeration ||
                (connectionState !== undefined && connectionState !== 'connected')
              }
              onSendChat={onSendChat}
            />

            {battle.rejectionMessages.length > 0 && (
              <section
                class="state-panel state-error battle-rejections"
                role="alert"
                aria-label="Server rejections"
              >
                <h4>Server response</h4>
                <ul>
                  {battle.rejectionMessages.map((message, index) => (
                    <li key={`${message}-${index}`}>{message}</li>
                  ))}
                </ul>
              </section>
            )}
          </div>

          <aside class="battle-side-column" aria-label="Battle field and battle log">
            <FieldBar field={fight.state.field} />
            <CoachFeed
              cards={battle.cards}
              referenceEntries={battle.referenceEntries}
              onRetry={onRetryCoach}
              settings={settings}
            />
          </aside>
        </div>
      )}
    </section>
  );
}
