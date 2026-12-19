import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

import { settingsStore, type SettingsStore } from '../state/settings';
import { toxicStageForSide } from '../state/status-info';
import {
  activeSlotShinyBefore,
  activeSlotSpeciesBefore,
  activeWithDisplayedHp,
  alignDisplayedHpWithActives,
  deriveBattleFxSequence,
  displayedHpAfterFx,
  displayedHpAfterPanelFx,
  displayedHpFromActive,
  panelFxClass,
  panelFxClassForSlot,
  panelFxForSlot,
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
import {
  formatLabel,
  getGameFormat,
  getMove,
  isMegaStoneItem,
  isTeraAllowedInFormat,
} from '../../../coach/src/dex';
import { buildReferenceEntry } from '../../../coach/src/reference/entries';
import {
  effectivenessDisplay,
  moveTypeMultiplier,
  statusMoveImmunity,
} from '../../../coach/src/rules/effectiveness';
import { getSpeciesTypes } from '../../../teambuilder/src/monotype';
import type { PokemonSet } from '../../../teambuilder/src/set-editor';
import { BattleChat } from '../components/BattleChat';
import { BattleFxLayers } from '../components/BattleFxLayers';
import { BattleSpectators } from '../components/BattleSpectators';
import { BattleTimer } from '../components/BattleTimer';
import { BattleTeamStrip, type TeamStripMember } from '../components/BattleTeamStrip';
import { FieldBar } from '../components/FieldBar';
import { MonPanel } from '../components/MonPanel';
import { OwnPokemonContextMenu, OwnPokemonDetailsDialog } from '../components/OwnPokemonDetails';
import { Icon } from '../components/Icon';
import { MoveCategoryIcon } from '../components/MoveCategoryIcon';
import { ReferenceCard } from '../components/ReferenceCard';
import { SpeciesSprite } from '../components/SpeciesSprite';
import { TypeBadge } from '../components/TypeIcon';
import { TypeMatchupBadges } from '../components/TypeMatchupBadges';
import { EmptyState, ErrorState, LoadingState } from '../components/States';
import {
  TooltipPortal,
  useDismissStaleHover,
  useReferenceTooltipPosition,
} from '../components/Tooltip';
import { CoachFeed } from './CoachFeed';
import type { ConnectionState } from '../state/session';
import {
  buildOwnPokemonView,
  findOwnPokemonDetails,
  resolveMoveTypeForPokemon,
  type MoveTypeContext,
  type OwnPokemonView,
} from '../state/own-pokemon';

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

function battleMoveDetails(
  moveName: string,
  moveId: string,
  userContext?: MoveTypeContext | null,
): BattleMoveDetails {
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
  const baseType = move?.type ?? safeMoveType(moveName);
  return {
    type: resolveMoveTypeForPokemon(moveId || moveName, baseType, userContext),
    category: move?.category ?? '',
    power: move && move.basePower > 0 ? String(move.basePower) : '-',
    accuracy: move ? (typeof move.accuracy === 'number' ? `${move.accuracy}%` : 'Always') : '-',
    priority: move ? (move.priority > 0 ? `+${move.priority}` : String(move.priority)) : '-',
    description: move?.shortDesc || move?.desc || 'No description available.',
  };
}

function moveTargetType(move: BattleRequestMove): string {
  const explicit = (move.target ?? '').trim().toLowerCase();
  if (explicit) return explicit;
  try {
    return (getMove(move.id || move.name).target ?? '').trim().toLowerCase();
  } catch {
    return '';
  }
}

export interface BattleMoveDefender {
  key: string;
  name: string;
  types: readonly string[];
  /** Revealed ability when known (never hidden opponent information). */
  ability?: string | null;
  /** Revealed held item when still held, or null. */
  item?: string | null;
}

interface BattleMoveSelectionCardProps {
  move: BattleRequestMove;
  index: number;
  slotIndex?: number;
  selected?: boolean;
  blocked: boolean;
  defenders: readonly BattleMoveDefender[];
  moveUser?: MoveTypeContext | null;
  onChooseMove?: (moveIndex: number) => Promise<void> | void;
  onTargetPreviewHover?: (active: boolean) => void;
}

function BattleMoveSelectionCard({
  move,
  index,
  slotIndex = 0,
  selected = false,
  blocked,
  defenders,
  moveUser = null,
  onChooseMove,
  onTargetPreviewHover,
}: BattleMoveSelectionCardProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const position = useReferenceTooltipPosition(open, triggerRef, cardRef);
  useDismissStaleHover(open, triggerRef, () => {
    setOpen(false);
    onTargetPreviewHover?.(false);
  });
  const details = battleMoveDetails(move.name, move.id, moveUser);
  const baseEntry = buildReferenceEntry('move', move.id || move.name);
  const entry = baseEntry
    ? {
        ...baseEntry,
        properties: { ...baseEntry.properties, type: details.type },
      }
    : null;
  const showTooltip = open && entry !== null && position !== null;
  const tipId = `battle-move-tip-${(move.id || move.name).replace(/[^a-zA-Z0-9_-]/g, '-')}-${slotIndex}-${index}`;
  const isStatusMove = details.category === 'Status';
  const effectivenessEntries = isStatusMove
    ? defenders.flatMap((defender) => {
        const immune = statusMoveImmunity(
          move.id || move.name,
          {
            types: defender.types,
            ability: defender.ability,
            item: defender.item,
          },
          { ability: moveUser?.ability },
        );
        if (!immune) return [];
        return [
          {
            key: defender.key,
            multiplier: 0,
            glyph: 'Immune',
            name: defender.name,
            tone: 'immune' as const,
            title: `${effectivenessDisplay(0)} against ${defender.name} (${defender.types.join('/') || 'unknown typing'}).`,
          },
        ];
      })
    : defenders.flatMap((defender) => {
        const multiplier =
          defender.types.length > 0 ? moveTypeMultiplier(details.type, defender.types) : null;
        if (multiplier === null || multiplier === 1) return [];
        const glyph = `${Number.isInteger(multiplier) ? multiplier : Number(multiplier.toFixed(2))}×`;
        return [
          {
            key: defender.key,
            multiplier,
            glyph,
            name: defender.name,
            tone: multiplier === 0 ? 'immune' : multiplier > 1 ? 'super' : 'resisted',
            title: `${effectivenessDisplay(multiplier)} against ${defender.name} (${defender.types.join('/') || 'unknown typing'}).`,
          },
        ];
      });
  const setOpenWithPreview = (next: boolean): void => {
    setOpen(next);
    onTargetPreviewHover?.(next);
  };

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
        onTargetPreviewHover?.(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open, onTargetPreviewHover]);

  useEffect(() => {
    if (!blocked && !move.disabled) return;
    setOpen(false);
    onTargetPreviewHover?.(false);
    // Closing a hovered/disabled move card prevents stale move tooltips during animations.
  }, [blocked, move.disabled]);

  return (
    <div
      class="battle-move-slot"
      onMouseEnter={() => setOpenWithPreview(true)}
      onMouseOver={() => setOpenWithPreview(true)}
      onMouseLeave={() => setOpenWithPreview(false)}
      onMouseOut={(event) => {
        const next = (event as MouseEvent).relatedTarget as Node | null;
        const current = event.currentTarget as HTMLElement | null;
        if (!next || !current || !current.contains(next)) setOpenWithPreview(false);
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
        onFocus={() => setOpenWithPreview(true)}
        onBlur={() => setOpenWithPreview(false)}
        onClick={() => {
          setOpenWithPreview(false);
          invoke(() => onChooseMove?.(index + 1));
        }}
      >
        <span class="selected-move-head battle-move-head">
          <span class="move-card-name">{move.name}</span>
          <TypeBadge type={details.type} class="move-type-chip" />
          {details.category && <MoveCategoryIcon category={details.category} />}
          {effectivenessEntries.length > 0 && (
            <span class="battle-move-effectiveness-list">
              {effectivenessEntries.map((entryFx) => (
                <span
                  class="battle-move-effectiveness"
                  role="img"
                  key={entryFx.key}
                  data-multiplier={entryFx.multiplier}
                  data-tone={entryFx.tone}
                  title={entryFx.title}
                  aria-label={entryFx.title}
                >
                  {entryFx.glyph} vs {entryFx.name}
                </span>
              ))}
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
        <TooltipPortal>
          <ReferenceCard
            entry={entry}
            id={tipId}
            style={position}
            elementRef={(node) => {
              cardRef.current = node;
            }}
          />
        </TooltipPortal>
      )}
    </div>
  );
}

export interface BattleHeaderInfoProps {
  battle: BattleSnapshot;
  /** Compact single-line presentation used in the application top bar. */
  compact?: boolean;
}

/** Battle format, players, turn, and spectator metadata shared by the battle screen and top bar. */
export function BattleHeaderInfo({ battle, compact = false }: BattleHeaderInfoProps) {
  const { battle: fight } = battle;
  const status = fight.status;
  return (
    <div class={compact ? 'battle-header-info topbar-battle-info' : 'battle-header-info'}>
      <div class="battle-header-main">
        <h3
          id="battle-heading"
          class={compact ? 'topbar-battle-title' : 'section-heading'}
          data-format={fight.format}
        >
          {formatLabel(fight.format)}
        </h3>
        <p class="battle-players">
          {fight.spectating ? (
            <>
              <span class="player-chip player-self">
                <Icon name="eye" class="player-chip-icon" />
                Spectating: {fight.players.self.name || 'Player 1'}
              </span>
              <span class="versus" aria-hidden="true">
                vs
              </span>
              <span class="player-chip player-opponent">
                {fight.players.opponent.name || 'Player 2'}
              </span>
            </>
          ) : (
            <>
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
            </>
          )}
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
  onToggleTera?: (activeSlot?: number) => void;
  onToggleMega?: (activeSlot?: number) => void;
  /** Explicit battle timer start/stop toggle from the timer control. */
  onToggleTimer?: () => Promise<void> | void;
  onConfirmPreview?: () => Promise<void> | void;
  onRequestForfeit?: () => void;
  onConfirmForfeit?: () => Promise<void> | void;
  onCancelForfeit?: () => void;
  onCancelChoice?: () => Promise<void> | void;
  onQueueAgain?: () => Promise<void> | void;
  /** Explicit ended-battle rematch: challenge the opponent to the same format again. */
  onRematch?: () => Promise<void> | void;
  /** When true the battle title/players/turn live in the app top bar instead of a battle-screen header. */
  headerInTopbar?: boolean;
  /** True while this ended battle's matchmaking queue request is being sent. */
  queueAgainBusy?: boolean | undefined;
  /** True once the player is queued again after this ended battle. */
  queued?: boolean | undefined;
  /** Error from the most recent Queue again attempt. */
  queueAgainError?: string | null | undefined;
  /** True while this ended battle's rematch challenge is being sent. */
  rematchBusy?: boolean | undefined;
  /** True once a rematch challenge to the opponent has been sent. */
  rematchSent?: boolean | undefined;
  /** Error from the most recent Rematch attempt. */
  rematchError?: string | null | undefined;
  onSendChat?: (text: string) => Promise<void> | void;
  settings?: SettingsStore;
  onRetryCoach?: () => void;
  /** Saved sets for the team you brought into battle, used for your own active stat totals. */
  ownTeamSets?: readonly PokemonSet[];
  /** Signed-in username used to highlight the viewer's own messages while spectating. */
  viewerName?: string;
  /** Return to the Spectate list from a finished spectated battle. */
  onBackToSpectate?: () => void;
}

function resultHeading(
  result: 'win' | 'loss' | 'tie' | null,
  spectating = false,
  selfName = '',
  opponentName = '',
): string {
  if (spectating) {
    if (result === 'win') return `${selfName || 'Player 1'} won the battle`;
    if (result === 'loss') return `${opponentName || 'Player 2'} won the battle`;
    if (result === 'tie') return 'Tie — the battle ended even';
    return 'Battle ended';
  }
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

interface ActiveSlotArrays {
  self: Array<ActivePokemon | null>;
  opponent: Array<ActivePokemon | null>;
}

interface DisplayedSlotHpState {
  self: Array<DisplayedHp | null>;
  opponent: Array<DisplayedHp | null>;
}

function activeSlotsFromState(state: {
  activeSlots?: Partial<ActiveSlotArrays>;
  actives: { self: ActivePokemon | null; opponent: ActivePokemon | null };
}): ActiveSlotArrays {
  const sideSlots = (side: 'self' | 'opponent'): Array<ActivePokemon | null> => {
    const slots = state.activeSlots?.[side];
    if (slots && slots.length > 0) return [...slots];
    return [state.actives[side] ?? null];
  };
  return { self: sideSlots('self'), opponent: sideSlots('opponent') };
}

function syncSlotDisplayedHp(slots: ActiveSlotArrays): DisplayedSlotHpState {
  return {
    self: slots.self.map((pokemon) => displayedHpFromActive(pokemon)),
    opponent: slots.opponent.map((pokemon) => displayedHpFromActive(pokemon)),
  };
}

function alignSlotDisplayedHpWithActives(
  current: DisplayedSlotHpState,
  slots: ActiveSlotArrays,
): DisplayedSlotHpState {
  const alignSide = (side: 'self' | 'opponent'): Array<DisplayedHp | null> =>
    slots[side].map((active, slotIndex) => {
      const fresh = displayedHpFromActive(active);
      if (!fresh) return null;
      const existing = current[side][slotIndex] ?? null;
      return existing && existing.speciesKey === fresh.speciesKey ? existing : fresh;
    });
  return { self: alignSide('self'), opponent: alignSide('opponent') };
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
  onToggleTera,
  onToggleMega,
  onToggleTimer,
  onConfirmPreview,
  onRequestForfeit,
  onConfirmForfeit,
  onCancelForfeit,
  onCancelChoice,
  onQueueAgain,
  onRematch,
  headerInTopbar = false,
  queueAgainBusy = false,
  queued = false,
  queueAgainError = null,
  rematchBusy = false,
  rematchSent = false,
  rematchError = null,
  onSendChat,
  settings,
  onRetryCoach,
  ownTeamSets,
  viewerName,
  onBackToSpectate,
}: BattleProps) {
  const fxSettings = settings ?? settingsStore;
  const snapshotActives = battle?.battle.state.actives ?? { self: null, opponent: null };
  const snapshotSlots = activeSlotsFromState(
    battle?.battle.state ?? { actives: { self: null, opponent: null } },
  );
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
  const [targetPrompt, setTargetPrompt] = useState<{
    slot: number;
    moveIndex: number;
    move: BattleRequestMove;
  } | null>(null);
  const [selectedControlSlot, setSelectedControlSlot] = useState<number | null>(null);
  const [hoveredMovePreview, setHoveredMovePreview] = useState<{
    slot: number;
    move: BattleRequestMove;
  } | null>(null);
  const [displayedHp, setDisplayedHp] = useState<DisplayedHpState>({
    self: null,
    opponent: null,
  });
  const [displayedSlots, setDisplayedSlots] = useState<ActiveSlotArrays>(() => snapshotSlots);
  const [displayedSlotHp, setDisplayedSlotHp] = useState<DisplayedSlotHpState>(() =>
    syncSlotDisplayedHp(snapshotSlots),
  );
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
  const snapshotSlotsRef = useRef(snapshotSlots);
  snapshotSlotsRef.current = snapshotSlots;
  const displayedSlotsRef = useRef(displayedSlots);
  displayedSlotsRef.current = displayedSlots;
  const displayedSlotSpeciesKey = [
    ...displayedSlots.self.map((pokemon) => pokemon?.species ?? ''),
    '|',
    ...displayedSlots.opponent.map((pokemon) => pokemon?.species ?? ''),
  ].join(',');
  const snapshotSlotSpeciesKey = [
    ...snapshotSlots.self.map(
      (pokemon) => `${pokemon?.species ?? ''}:${pokemon?.fainted ? 'f' : 'a'}`,
    ),
    '|',
    ...snapshotSlots.opponent.map(
      (pokemon) => `${pokemon?.species ?? ''}:${pokemon?.fainted ? 'f' : 'a'}`,
    ),
  ].join(',');
  const fxTokenRef = useRef(0);
  const activeFxRef = useRef<BattleFxState | null>(null);
  const pendingFxRef = useRef<BattleFxState[]>([]);
  const displayedActivesRef = useRef(displayedActives);
  displayedActivesRef.current = displayedActives;
  const knownActivesRef = useRef<Record<string, ActivePokemon>>({});
  for (const active of [
    ...snapshotSlots.self,
    ...snapshotSlots.opponent,
    snapshotActives.self,
    snapshotActives.opponent,
  ]) {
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
    if (switchSelf || switchOpponent) {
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
    }

    const currentSlots = displayedSlotsRef.current;
    const snapshotSlotsNow = snapshotSlotsRef.current;
    const nextSlots: ActiveSlotArrays = {
      self: [...currentSlots.self],
      opponent: [...currentSlots.opponent],
    };
    const slotHpUpdates: Array<{
      side: 'self' | 'opponent';
      slot: number;
      hp: DisplayedHp;
    }> = [];
    for (const side of ['self', 'opponent'] as const) {
      const slotCount = Math.max(snapshotSlotsNow[side].length, currentSlots[side].length, 1);
      while (nextSlots[side].length < slotCount) nextSlots[side].push(null);
      for (let slotIndex = 0; slotIndex < slotCount; slotIndex += 1) {
        const panel = step.slots[side][slotIndex === 1 ? 1 : 0];
        if (!panel || panel.animation !== 'switch-in') continue;
        const incoming = snapshotSlotsNow[side][slotIndex] ?? null;
        const wanted = panel.switchSpecies;
        let incomingPokemon = incoming;
        if (wanted) {
          if (incoming && speciesKey(incoming.species) === speciesKey(wanted)) {
            incomingPokemon = incoming;
          } else {
            const known = knownActivesRef.current[speciesKey(wanted)];
            if (known) incomingPokemon = known;
          }
        }
        if (!incomingPokemon) continue;
        nextSlots[side][slotIndex] = incomingPokemon;
        slotHpUpdates.push({
          side,
          slot: slotIndex,
          hp: switchInDisplayedHp(incomingPokemon, panel.switchHp),
        });
      }
    }
    if (slotHpUpdates.length > 0) {
      setDisplayedSlots(nextSlots);
      setDisplayedSlotHp((previous) => {
        const next: DisplayedSlotHpState = {
          self: [...previous.self],
          opponent: [...previous.opponent],
        };
        for (const update of slotHpUpdates) next[update.side][update.slot] = update.hp;
        return next;
      });
    }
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
    setDisplayedSlotHp((previous) =>
      displayedSlotHpAfterFx(previous, completed, displayedSlotsRef.current),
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
      const snapshotSlotsNow = snapshotSlotsRef.current;
      setDisplayedSlots(snapshotSlotsNow);
      setDisplayedSlotHp(syncSlotDisplayedHp(snapshotSlotsNow));
    }
  };

  useEffect(() => {
    setOwnContextMenu(null);
    setOwnDetailsView(null);
  }, [battle?.battle.id]);

  useEffect(() => {
    setTargetPrompt(null);
    setSelectedControlSlot(null);
    setHoveredMovePreview(null);
  }, [
    battle?.request?.rqid,
    battle?.request?.forceSwitch,
    battle?.request?.teamPreview,
    battle?.battle.id,
  ]);

  useEffect(() => {
    if (!targetPrompt) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setTargetPrompt(null);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [targetPrompt]);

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
      const snapshotSlotsNow = snapshotSlotsRef.current;
      setDisplayedSlots(snapshotSlotsNow);
      setDisplayedSlotHp(syncSlotDisplayedHp(snapshotSlotsNow));
      return;
    }
    setDisplayedHp((previous) =>
      alignDisplayedHpWithActives(previous, displayedActivesRef.current),
    );
    setDisplayedSlotHp((previous) =>
      alignSlotDisplayedHpWithActives(previous, displayedSlotsRef.current),
    );
  }, [
    battle?.battle.id,
    displayedActives.self?.species ?? null,
    displayedActives.opponent?.species ?? null,
    displayedSlotSpeciesKey,
  ]);

  useLayoutEffect(() => {
    if (!animationsEnabled) {
      clearFxQueue();
      const snapshot = snapshotActivesRef.current;
      setDisplayedActives({
        self: snapshot.self ?? null,
        opponent: snapshot.opponent ?? null,
      });
      setDisplayedHp(syncDisplayedHp(snapshot));
      const snapshotSlotsNow = snapshotSlotsRef.current;
      setDisplayedSlots(snapshotSlotsNow);
      setDisplayedSlotHp(syncSlotDisplayedHp(snapshotSlotsNow));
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
      const snapshotSlotsNow = snapshotSlotsRef.current;
      setDisplayedSlots(snapshotSlotsNow);
      setDisplayedSlotHp(syncSlotDisplayedHp(snapshotSlotsNow));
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
      const snapshotSlotsNow = snapshotSlotsRef.current;
      setDisplayedSlots(snapshotSlotsNow);
      setDisplayedSlotHp(syncSlotDisplayedHp(snapshotSlotsNow));
      return;
    }
    const initialSlotActives = activeSlotSpeciesBefore(events, fresh[0]!.seq);
    const initialSlotShiny = activeSlotShinyBefore(events, fresh[0]!.seq);
    const steps = deriveBattleFxSequence(fresh, fxTokenRef.current + 1, {
      initialSlotActives,
      initialSlotShiny,
    });
    if (steps.length === 0) {
      if (!activeFxRef.current) {
        const snapshot = snapshotActivesRef.current;
        setDisplayedActives({
          self: snapshot.self ?? null,
          opponent: snapshot.opponent ?? null,
        });
        setDisplayedHp(syncDisplayedHp(snapshot));
        const snapshotSlotsNow = snapshotSlotsRef.current;
        setDisplayedSlots(snapshotSlotsNow);
        setDisplayedSlotHp(syncSlotDisplayedHp(snapshotSlotsNow));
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
    const snapshotSlotsNow = snapshotSlotsRef.current;
    const currentSlots = displayedSlotsRef.current;
    const nextSlots: ActiveSlotArrays = {
      self: [...currentSlots.self],
      opponent: [...currentSlots.opponent],
    };
    let slotsChanged = false;
    for (const side of twoSides) {
      const slotCount = Math.max(snapshotSlotsNow[side].length, currentSlots[side].length, 1);
      while (nextSlots[side].length < slotCount) nextSlots[side].push(null);
      for (let slotIndex = 0; slotIndex < slotCount; slotIndex += 1) {
        const incoming = snapshotSlotsNow[side][slotIndex] ?? null;
        const shown = currentSlots[side][slotIndex] ?? null;
        const hasSwitchStep = steps.some(
          (step) => step.slots[side][slotIndex === 1 ? 1 : 0]?.animation === 'switch-in',
        );
        const speciesChanged =
          (shown?.species ?? '').toLowerCase() !== (incoming?.species ?? '').toLowerCase();
        let nextSlot: ActivePokemon | null;
        if (!incoming) {
          nextSlot = shown;
        } else if (shown && speciesChanged && (hadPendingFx || hasSwitchStep)) {
          nextSlot = shown;
        } else if (hasSwitchStep && !shown) {
          nextSlot = shown;
        } else {
          nextSlot = incoming;
        }
        nextSlots[side][slotIndex] = nextSlot;
        if (nextSlot !== shown) slotsChanged = true;
      }
    }
    if (slotsChanged) setDisplayedSlots(nextSlots);
    fxTokenRef.current += steps.length;
    pendingFxRef.current.push(...steps);
    if (!activeFxRef.current) showNextFx();
  }, [battle?.battle.events, battle?.battle.status, battle?.battle.id, animationsEnabled]);

  useEffect(() => {
    if (battle?.battle.status === 'preview') return;
    if (activeFxRef.current || pendingFxRef.current.length > 0) return;
    const snapshot = snapshotActivesRef.current;
    setDisplayedActives((previous) => {
      const sameSelf =
        speciesKey(previous.self?.species ?? '') === speciesKey(snapshot.self?.species ?? '');
      const sameOpponent =
        speciesKey(previous.opponent?.species ?? '') ===
        speciesKey(snapshot.opponent?.species ?? '');
      if (sameSelf && sameOpponent) return previous;
      return {
        self: snapshot.self ?? previous.self,
        opponent: snapshot.opponent ?? previous.opponent,
      };
    });
    const snapshotSlotsNow = snapshotSlotsRef.current;
    setDisplayedSlots((previous) => {
      const sameSide = (side: 'self' | 'opponent'): boolean => {
        const count = Math.max(previous[side].length, snapshotSlotsNow[side].length);
        for (let slotIndex = 0; slotIndex < count; slotIndex += 1) {
          if (
            speciesKey(previous[side][slotIndex]?.species ?? '') !==
            speciesKey(snapshotSlotsNow[side][slotIndex]?.species ?? '')
          ) {
            return false;
          }
        }
        return true;
      };
      if (sameSide('self') && sameSide('opponent')) return previous;
      return snapshotSlotsNow;
    });
    setDisplayedSlotHp((previous) => alignSlotDisplayedHpWithActives(previous, snapshotSlotsNow));
  }, [
    battle?.battle.state.actives.self?.species ?? null,
    battle?.battle.state.actives.opponent?.species ?? null,
    battle?.battle.status,
    snapshotSlotSpeciesKey,
  ]);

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
  const movesLocked = fx !== null;
  const selectionBlocked = blockedByModeration || movesLocked;
  const status = fight.status;
  const timerTicking =
    !fight.spectating &&
    status === 'active' &&
    Boolean(request && !request.wait && !request.teamPreview && !battle.pendingChoice);
  const canToggleTimer =
    !fight.spectating && status === 'active' && !blockedByModeration && Boolean(onToggleTimer);
  // Keep the battle visually active until every queued final animation (for example the last
  // hit, faint, and replacement/reveal step) has completed before revealing the result panel.
  const endedVisible = status === 'ended' && fx === null;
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
  const activeSelfRequestSlot = request?.activeSlots?.find((slot) => slot.index === 0);
  const activeSelfDisplay = activeSelf
    ? {
        ...activeSelf,
        teraType: activeSelf.teraType ?? activeSelfRequestSlot?.canTerastallize ?? null,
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
  const selfPanelFor = (pokemon: ActivePokemon | null, slotIndex: number): ActivePokemon | null => {
    if (!pokemon) return null;
    const set = findOwnTeamSet(ownTeamSets, pokemon);
    const requestSlot = request?.activeSlots?.find((slot) => slot.index === slotIndex);
    const panel: ActivePokemon = {
      ...pokemon,
      teraType: pokemon.teraType ?? requestSlot?.canTerastallize ?? null,
      nickname: battleDisplayName(pokemon.species, pokemon.nickname, set?.nickname),
    };
    return activeWithDisplayedHp(panel, displayedSlotHp.self[slotIndex] ?? null);
  };
  const displayedSelfSlots = rawSelfSlots.map((raw, index) =>
    index < displayedSlots.self.length ? (displayedSlots.self[index] ?? null) : raw,
  );
  const displayedOpponentSlots = rawOpponentSlots.map((raw, index) =>
    index < displayedSlots.opponent.length ? (displayedSlots.opponent[index] ?? null) : raw,
  );
  const selfPanels: Array<ActivePokemon | null> = multiSlotDisplay
    ? displayedSelfSlots.map((pokemon, index) => selfPanelFor(pokemon, index))
    : [activeSelfPanel];
  const opponentPanels: Array<ActivePokemon | null> = multiSlotDisplay
    ? displayedOpponentSlots.map((pokemon, index) =>
        pokemon ? activeWithDisplayedHp(pokemon, displayedSlotHp.opponent[index] ?? null) : null,
      )
    : [activeOpponentPanel];
  const ownDetailsTeam = fight.state.ownTeam ?? [];
  const ownViewForActive = (pokemon: ActivePokemon | null): OwnPokemonView | null => {
    if (!pokemon) return null;
    const hp = pokemon.hpMaxKnown
      ? `HP ${pokemon.hpPercent}% (${pokemon.hp}/${pokemon.hpMax})`
      : `HP ${pokemon.hpPercent}%`;
    return buildOwnPokemonView({
      species: pokemon.species,
      nickname: pokemon.nickname,
      details: findOwnPokemonDetails(ownDetailsTeam, pokemon),
      set: findOwnTeamSet(ownTeamSets, pokemon),
      hpLabel: hp,
      status: pokemon.status,
      active: true,
      fainted: pokemon.fainted,
    });
  };
  const ownViewForMember = (member: TeamStripMember): OwnPokemonView =>
    buildOwnPokemonView({
      species: member.species,
      nickname: member.nickname,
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
  const openOwnActiveDetailsMenu = (event: MouseEvent, pokemon: ActivePokemon | null): void => {
    const view = ownViewForActive(pokemon);
    if (view) openOwnContextMenu(event, view);
  };
  const moveTypeContextFor = (pokemon: ActivePokemon | null | undefined): MoveTypeContext => {
    if (!pokemon) return {};
    const details = findOwnPokemonDetails(ownDetailsTeam, pokemon);
    const set = findOwnTeamSet(ownTeamSets, pokemon);
    const species = details?.species ?? pokemon.species;
    const item = details?.item ?? pokemon.item ?? set?.item ?? null;
    const ability = details?.ability ?? pokemon.ability ?? set?.ability ?? null;
    const types =
      pokemon.terastallized && pokemon.teraType
        ? [pokemon.teraType]
        : safeTypes(details?.species ?? pokemon.species);
    return {
      species,
      item,
      ability,
      types,
      terastallized: pokemon.terastallized,
      teraType: pokemon.teraType ?? details?.teraType ?? null,
    };
  };
  const moveUserForSlot = (slotIndex: number): MoveTypeContext =>
    moveTypeContextFor(rawSelfSlots[slotIndex] ?? (slotIndex === 0 ? activeSelf : null));
  const slotChoiceBySlot = new Map<number, BattleSlotChoice>(
    (battle.slotChoices ?? []).map((choice) => [choice.slot, choice]),
  );
  const moveRequestSlots: BattleRequestActiveSlot[] = request?.activeSlots?.length
    ? request.activeSlots
    : request && request.moves.length > 0 && !request.forceSwitch
      ? [{ index: 0, moves: request.moves }]
      : [];
  const rawForceSwitchSlots = request?.forceSwitch
    ? request.forceSwitchSlots?.length
      ? request.forceSwitchSlots
          .map((needsSwitch, index) => (needsSwitch ? index : -1))
          .filter((index) => index >= 0)
      : [0]
    : [];
  const availableReplacements = request?.switches.filter((option) => !option.fainted).length ?? 0;
  // When both doubles actives fainted with only one bench replacement, only the first forced
  // slot can receive that replacement; the other forced slot is sent as pass by the store.
  const forceSwitchSlots =
    availableReplacements > 0
      ? rawForceSwitchSlots.slice(0, availableReplacements)
      : rawForceSwitchSlots;
  const isDoublesTurn =
    multiSlotDisplay ||
    moveRequestSlots.length > 1 ||
    (request?.activeSlotCount ?? 0) > 1 ||
    (request?.forceSwitchSlots?.length ?? 0) > 1 ||
    doublesFormat;
  const livingActive = (pokemon: ActivePokemon | null): pokemon is ActivePokemon =>
    Boolean(pokemon && !pokemon.fainted && pokemon.hp > 0);
  const activeSlotLabel = (slotIndex: number): string => {
    const pokemon = rawSelfSlots[slotIndex] ?? null;
    return pokemon?.nickname?.trim() || pokemon?.species || `Active slot ${slotIndex + 1}`;
  };
  const chosenSlotSet = new Set(slotChoiceBySlot.keys());
  const controlSlotIndices = isDoublesTurn
    ? request?.forceSwitch
      ? forceSwitchSlots
      : moveRequestSlots.map((slot) => slot.index)
    : [];
  const currentControlSlot =
    controlSlotIndices.length > 0
      ? selectedControlSlot !== null && controlSlotIndices.includes(selectedControlSlot)
        ? selectedControlSlot
        : (controlSlotIndices.find((index) => !chosenSlotSet.has(index)) ??
          controlSlotIndices[0] ??
          null)
      : null;
  const activeMoveSlot =
    moveRequestSlots.find((slot) => slot.index === currentControlSlot) ??
    moveRequestSlots[0] ??
    null;
  const activeReplacementSlot =
    currentControlSlot !== null && forceSwitchSlots.includes(currentControlSlot)
      ? currentControlSlot
      : (forceSwitchSlots[0] ?? null);
  const targetCandidatesFor = (
    slotIndex: number,
    move: BattleRequestMove,
  ): Array<{ loc: number; label: string; side: 'ally' | 'foe'; slotIndex: number }> => {
    const target = moveTargetType(move);
    const candidates: Array<{
      loc: number;
      label: string;
      side: 'ally' | 'foe';
      slotIndex: number;
    }> = [];
    const addSlot = (slots: Array<ActivePokemon | null>, side: 'ally' | 'foe'): void => {
      slots.forEach((pokemon, index) => {
        if (!livingActive(pokemon)) return;
        candidates.push({
          loc: side === 'foe' ? index + 1 : -(index + 1),
          label: pokemon.nickname?.trim() || pokemon.species,
          side,
          slotIndex: index,
        });
      });
    };
    const withoutSelf = () =>
      candidates.filter(
        (candidate) => !(candidate.side === 'ally' && candidate.slotIndex === slotIndex),
      );
    if (target === 'normal' || target === 'any') {
      addSlot(rawOpponentSlots, 'foe');
      addSlot(rawSelfSlots, 'ally');
      return withoutSelf();
    } else if (target === 'adjacentfoe') {
      addSlot(rawOpponentSlots, 'foe');
    } else if (target === 'adjacentally') {
      addSlot(rawSelfSlots, 'ally');
      return withoutSelf();
    } else if (target === 'adjacentallyorself') {
      addSlot(rawSelfSlots, 'ally');
    }
    return candidates;
  };
  const targetPromptCandidates = targetPrompt
    ? targetCandidatesFor(targetPrompt.slot, targetPrompt.move)
    : [];
  const targetPickFor = (side: 'self' | 'opponent', slotIndex: number): (() => void) | null => {
    if (!targetPrompt || selectionBlocked) return null;
    const sideKey = side === 'opponent' ? 'foe' : 'ally';
    const candidate = targetPromptCandidates.find(
      (entry) => entry.side === sideKey && entry.slotIndex === slotIndex,
    );
    if (!candidate) return null;
    return () => {
      if (selectionBlocked) return;
      const prompt = targetPrompt;
      setTargetPrompt(null);
      setSelectedControlSlot(null);
      invoke(() => onChooseMove?.(prompt.moveIndex, prompt.slot, candidate.loc));
    };
  };
  const defenders: BattleMoveDefender[] = rawOpponentSlots.flatMap((pokemon, index) => {
    if (!livingActive(pokemon)) return [];
    const types =
      pokemon.terastallized && pokemon.teraType ? [pokemon.teraType] : safeTypes(pokemon.species);
    return [
      {
        key: `opponent-${index}-${pokemon.species}`,
        name: pokemon.nickname?.trim() || pokemon.species,
        types,
        ability: pokemon.ability,
        item: pokemon.itemRemoved ? null : pokemon.item,
      },
    ];
  });
  if (defenders.length === 0 && activeOpponentPanel) {
    defenders.push({
      key: 'opponent-primary',
      name: opponentDefenderName,
      types: opponentDefenderTypes,
      ability: activeOpponentPanel.ability,
      item: activeOpponentPanel.itemRemoved ? null : activeOpponentPanel.item,
    });
  }
  const previewTargetKeys = new Set<string>();
  if (hoveredMovePreview) {
    const target = moveTargetType(hoveredMovePreview.move);
    if (target === 'alladjacentfoes' || target === 'alladjacent' || target === 'all') {
      rawOpponentSlots.forEach((pokemon, index) => {
        if (livingActive(pokemon)) previewTargetKeys.add(`opponent:${index}`);
      });
      if (target === 'alladjacent' || target === 'all') {
        rawSelfSlots.forEach((pokemon, index) => {
          if (!livingActive(pokemon)) return;
          if (target === 'all' || index !== hoveredMovePreview.slot) {
            previewTargetKeys.add(`self:${index}`);
          }
        });
      }
    }
  }
  const chooseMoveForSlot = (
    slotIndex: number,
    moveIndex: number,
    move: BattleRequestMove,
  ): void => {
    if (selectionBlocked) return;
    if (
      isDoublesTurn &&
      new Set(['normal', 'any', 'adjacentally', 'adjacentallyorself', 'adjacentfoe']).has(
        moveTargetType(move),
      )
    ) {
      setTargetPrompt({ slot: slotIndex, moveIndex, move });
      return;
    }
    setTargetPrompt(null);
    setSelectedControlSlot(null);
    invoke(() => onChooseMove?.(moveIndex, slotIndex));
  };
  const firstSwitchTargetSlot = (): number => {
    if (request?.forceSwitch && forceSwitchSlots.length > 0) {
      if (
        currentControlSlot !== null &&
        forceSwitchSlots.includes(currentControlSlot) &&
        !chosenSlotSet.has(currentControlSlot)
      ) {
        return currentControlSlot;
      }
      return forceSwitchSlots.find((slot) => !chosenSlotSet.has(slot)) ?? forceSwitchSlots[0] ?? 0;
    }
    if (
      currentControlSlot !== null &&
      moveRequestSlots.some((slot) => slot.index === currentControlSlot) &&
      !chosenSlotSet.has(currentControlSlot)
    ) {
      return currentControlSlot;
    }
    const slots = moveRequestSlots.length > 0 ? moveRequestSlots.map((slot) => slot.index) : [0];
    return slots.find((slot) => !chosenSlotSet.has(slot)) ?? slots[0] ?? 0;
  };
  const choiceLabel = (choice: BattleSlotChoice | undefined): string | null => {
    if (!choice) return null;
    if (choice.kind === 'switch') return `Switch to ${choice.label}`;
    return choice.terastallize ? `${choice.label} (Tera)` : choice.label;
  };
  const actorPickFor = (
    slotIndex: number,
  ): { selectable: boolean; selected: boolean; actionLabel?: string; onSelect?: () => void } => {
    if (!isDoublesTurn || !request || request.teamPreview || selectionBlocked) {
      return { selectable: false, selected: false };
    }
    if (!controlSlotIndices.includes(slotIndex)) return { selectable: false, selected: false };
    const selected = currentControlSlot === slotIndex;
    if (targetPrompt) {
      if (selected && !targetPickFor('self', slotIndex)) {
        return {
          selectable: true,
          selected,
          actionLabel: `Cancel target for ${activeSlotLabel(slotIndex)}`,
          onSelect: () => setTargetPrompt(null),
        };
      }
      return { selectable: false, selected };
    }
    if (selected) return { selectable: false, selected };
    return {
      selectable: true,
      selected,
      actionLabel: `${request.forceSwitch ? 'Choose replacement for' : 'Choose moves for'} ${activeSlotLabel(slotIndex)}`,
      onSelect: () => {
        if (selectionBlocked) return;
        setSelectedControlSlot(slotIndex);
        setTargetPrompt(null);
      },
    };
  };
  const selfActorSingle = actorPickFor(0);
  const teraInfoFor = (
    slotIndex: number,
  ): { actionable: boolean; planned: boolean; onToggle?: () => void } => {
    if (
      !request ||
      status !== 'active' ||
      request.wait ||
      request.forceSwitch ||
      request.teamPreview ||
      selectionBlocked
    ) {
      return { actionable: false, planned: false };
    }
    const requestSlot = request.activeSlots?.find((slot) => slot.index === slotIndex);
    if (!requestSlot?.canTerastallize) return { actionable: false, planned: false };
    if (rawSelfSlots[slotIndex]?.terastallized) return { actionable: false, planned: false };
    const planned = (battle.teraSlots ?? []).includes(slotIndex);
    return {
      actionable: true,
      planned,
      onToggle: () => {
        if (selectionBlocked) return;
        setSelectedControlSlot(slotIndex);
        setTargetPrompt(null);
        invoke(() => onToggleTera?.(slotIndex));
      },
    };
  };
  const selfTeraSingle = teraInfoFor(0);
  const megaInfoFor = (
    slotIndex: number,
    pokemon: ActivePokemon | null,
  ): { visible: boolean; actionable: boolean; planned: boolean; onToggle?: () => void } => {
    if (
      !request ||
      status !== 'active' ||
      request.wait ||
      request.forceSwitch ||
      request.teamPreview
    ) {
      return { visible: false, actionable: false, planned: false };
    }
    const requestSlot = request.activeSlots?.find((slot) => slot.index === slotIndex);
    const canMega = Boolean(
      requestSlot?.canMegaEvo || requestSlot?.canMegaEvoX || requestSlot?.canMegaEvoY,
    );
    if (!canMega) return { visible: false, actionable: false, planned: false };
    const rawPokemon = rawSelfSlots[slotIndex] ?? pokemon;
    const details = findOwnPokemonDetails(ownDetailsTeam, rawPokemon);
    const set = findOwnTeamSet(ownTeamSets, rawPokemon);
    const heldItem = details?.item ?? rawPokemon?.item ?? set?.item ?? null;
    if (!isMegaStoneItem(heldItem)) {
      return { visible: false, actionable: false, planned: false };
    }
    const planned = (battle.megaSlots ?? []).includes(slotIndex);
    return {
      visible: true,
      actionable: !selectionBlocked && Boolean(onToggleMega),
      planned,
      onToggle: () => {
        if (selectionBlocked) return;
        setSelectedControlSlot(slotIndex);
        setTargetPrompt(null);
        invoke(() => onToggleMega?.(slotIndex));
      },
    };
  };
  const selfMegaSingle = megaInfoFor(0, selfPanels[0] ?? null);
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
      moves: ownViewForMember({
        species: member.species,
        nickname: member.nickname,
        hpLabel: partyHpLabel(member),
        status: member.status,
        active: member.active,
        fainted: member.fainted,
      }).moves,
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
  const opponentSlotCount = Math.max(
    ownMembers.length,
    opponentMembers.length,
    teamPreview.opponent.length,
  );
  const choiceSummary =
    (battle.slotChoices ?? []).length > 0 ? (
      <div class="battle-double-choice-summary" role="status">
        <span>
          Chosen:{' '}
          {(battle.slotChoices ?? [])
            .map((choice) => choiceLabel(choice) ?? choice.label)
            .join(' + ')}
        </span>
        <button
          type="button"
          class="button button-small"
          disabled={selectionBlocked}
          onClick={() => {
            if (selectionBlocked) return;
            invoke(() => onClearSlotChoice?.());
          }}
        >
          Clear choices
        </button>
      </div>
    ) : null;
  return (
    <section class="battle-screen" aria-labelledby="battle-heading">
      {!headerInTopbar && (
        <header class="battle-header state-panel">
          <BattleHeaderInfo battle={battle} />
        </header>
      )}

      {moderationNotice && (
        <section
          class="state-panel state-error notice-panel"
          role="alert"
          aria-label="Moderation notice"
        >
          <p>{moderationNotice}</p>
        </section>
      )}

      {status === 'preview' && fight.spectating && (
        <section class="state-panel battle-spectate-preview" role="status">
          <p>Team preview — waiting for players to choose their leads.</p>
        </section>
      )}

      {status === 'preview' && !fight.spectating && (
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
              <div class="battle-arena-stage">
                <div class="battle-arena-row battle-arena-row-opponent">
                  <div class="battle-arena-combatant battle-arena-combatant-opponent">
                    <div class="battle-bench-row battle-bench-row-opponent">
                      <div class="battle-arena-aside battle-arena-aside-timer">
                        <BattleTimer
                          timer={fight.timer}
                          ticking={timerTicking}
                          canToggle={canToggleTimer}
                          onToggle={() => invoke(onToggleTimer)}
                        />
                      </div>
                      {opponentSlotCount > 0 && (
                        <BattleTeamStrip
                          side="opponent"
                          members={opponentMembers}
                          totalSlots={opponentSlotCount}
                        />
                      )}
                      <span class="battle-bench-spacer" aria-hidden="true" />
                    </div>
                    {opponentPanels.length > 1 ? (
                      <div class="battle-active-panels is-doubles">
                        {opponentPanels.map((panel, panelIndex) => {
                          const panelFx = panelFxForSlot(fx, 'opponent', panelIndex);
                          return (
                            <MonPanel
                              key={`opponent-${panel?.species ?? 'empty'}-${panelIndex}`}
                              side="opponent"
                              doublesLayout
                              pokemon={panel}
                              teraAllowed={teraAllowed}
                              fxClass={panelFxClassForSlot(fx, 'opponent', panelIndex)}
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
                              toxicStage={opponentToxicStage}
                              targetPreview={previewTargetKeys.has(`opponent:${panelIndex}`)}
                              targetable={
                                !selectionBlocked && Boolean(targetPickFor('opponent', panelIndex))
                              }
                              onTargetSelect={targetPickFor('opponent', panelIndex) ?? undefined}
                            />
                          );
                        })}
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
                        targetPreview={previewTargetKeys.has('opponent:0')}
                        targetable={!selectionBlocked && Boolean(targetPickFor('opponent', 0))}
                        onTargetSelect={targetPickFor('opponent', 0) ?? undefined}
                      />
                    )}
                  </div>
                </div>
                <div class="battle-arena-row battle-arena-row-self">
                  <div class="battle-arena-combatant battle-arena-combatant-self">
                    {selfPanels.length > 1 ? (
                      <div class="battle-active-panels is-doubles">
                        {selfPanels.map((panel, panelIndex) => {
                          const actor = actorPickFor(panelIndex);
                          const tera = teraInfoFor(panelIndex);
                          const mega = megaInfoFor(panelIndex, panel);
                          const panelFx = panelFxForSlot(fx, 'self', panelIndex);
                          return (
                            <MonPanel
                              key={`self-${panel?.species ?? 'empty'}-${panelIndex}`}
                              side="self"
                              doublesLayout
                              pokemon={panel}
                              pokemonSet={findOwnTeamSet(ownTeamSets, panel)}
                              battleDetails={findOwnPokemonDetails(ownDetailsTeam, panel)}
                              onContextMenu={
                                panel
                                  ? (event) => openOwnActiveDetailsMenu(event, panel)
                                  : undefined
                              }
                              teraAllowed={teraAllowed}
                              fxClass={panelFxClassForSlot(fx, 'self', panelIndex)}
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
                              toxicStage={selfToxicStage}
                              targetPreview={previewTargetKeys.has(`self:${panelIndex}`)}
                              targetable={
                                !selectionBlocked && Boolean(targetPickFor('self', panelIndex))
                              }
                              onTargetSelect={targetPickFor('self', panelIndex) ?? undefined}
                              actorSelectable={actor.selectable}
                              actorSelected={actor.selected}
                              actorActionLabel={actor.actionLabel}
                              onActorSelect={actor.onSelect}
                              teraActionable={tera.actionable}
                              teraPlanned={tera.planned}
                              onToggleTera={tera.onToggle}
                              megaEligible={mega.visible}
                              megaActionable={mega.actionable}
                              megaPlanned={mega.planned}
                              onToggleMega={mega.onToggle}
                            />
                          );
                        })}
                      </div>
                    ) : (
                      <MonPanel
                        key={`self-${selfPanels[0]?.species ?? 'empty'}-0`}
                        side="self"
                        pokemon={selfPanels[0] ?? null}
                        pokemonSet={findOwnTeamSet(ownTeamSets, selfPanels[0] ?? null)}
                        battleDetails={findOwnPokemonDetails(ownDetailsTeam, selfPanels[0] ?? null)}
                        onContextMenu={
                          selfPanels[0]
                            ? (event) => openOwnActiveDetailsMenu(event, selfPanels[0] ?? null)
                            : undefined
                        }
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
                        targetPreview={previewTargetKeys.has('self:0')}
                        targetable={!selectionBlocked && Boolean(targetPickFor('self', 0))}
                        onTargetSelect={targetPickFor('self', 0) ?? undefined}
                        actorSelectable={selfActorSingle.selectable}
                        actorSelected={selfActorSingle.selected}
                        actorActionLabel={selfActorSingle.actionLabel}
                        onActorSelect={selfActorSingle.onSelect}
                        teraActionable={selfTeraSingle.actionable}
                        teraPlanned={selfTeraSingle.planned}
                        onToggleTera={selfTeraSingle.onToggle}
                        megaEligible={selfMegaSingle.visible}
                        megaActionable={selfMegaSingle.actionable}
                        megaPlanned={selfMegaSingle.planned}
                        onToggleMega={selfMegaSingle.onToggle}
                      />
                    )}
                    <div class="battle-bench-row battle-bench-row-self">
                      <span class="battle-bench-spacer" aria-hidden="true" />
                      {ownMembers.length > 0 && (
                        <BattleTeamStrip
                          side="self"
                          members={ownMembers}
                          disabled={blockedByModeration || fight.spectating}
                          onMemberContextMenu={(event, member) =>
                            openOwnContextMenu(event, ownViewForMember(member))
                          }
                          onChooseSwitch={(slot) => {
                            if (fight.spectating) return;
                            const targetSlot = isDoublesTurn ? firstSwitchTargetSlot() : undefined;
                            setTargetPrompt(null);
                            setSelectedControlSlot(null);
                            invoke(() =>
                              isDoublesTurn
                                ? onChooseSwitch?.(slot, targetSlot)
                                : onChooseSwitch?.(slot),
                            );
                          }}
                        />
                      )}
                      <div class="battle-arena-aside battle-arena-aside-forfeit">
                        {!fight.spectating && status !== 'ended' && (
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
                <BattleFxLayers
                  fx={fx}
                  doubles={multiSlotDisplay}
                  onLifecycleEnd={() => {
                    if (!fx || activeFxRef.current?.token !== fx.token) return;
                    completeActiveFx();
                  }}
                />
              </div>
              {status === 'active' && !request?.teamPreview && !fight.spectating && (
                <section
                  class={`battle-controls${movesLocked ? ' is-locked' : ''}`}
                  aria-label="Battle controls"
                  aria-busy={movesLocked ? 'true' : undefined}
                >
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
                        {activeMoveSlot
                          ? (() => {
                              const slotIndex = activeMoveSlot.index;
                              const chosen = slotChoiceBySlot.get(slotIndex);
                              return (
                                <section
                                  class="battle-double-slot"
                                  data-active-slot={slotIndex}
                                  id={`battle-control-panel-${slotIndex}`}
                                  role="tabpanel"
                                  aria-labelledby={`battle-control-tab-${slotIndex}`}
                                >
                                  <div class="button-row move-grid">
                                    {activeMoveSlot.moves.map((move, index) => (
                                      <BattleMoveSelectionCard
                                        key={`${move.id}-${slotIndex}-${index}`}
                                        move={move}
                                        index={index}
                                        slotIndex={slotIndex}
                                        selected={
                                          chosen?.kind === 'move' && chosen.moveIndex === index + 1
                                        }
                                        blocked={selectionBlocked}
                                        defenders={defenders}
                                        moveUser={moveUserForSlot(slotIndex)}
                                        onChooseMove={(moveIndex) => {
                                          if (selectionBlocked) return;
                                          chooseMoveForSlot(slotIndex, moveIndex, move);
                                        }}
                                        onTargetPreviewHover={(active) =>
                                          setHoveredMovePreview((previous) => {
                                            if (active) {
                                              if (
                                                previous &&
                                                previous.slot === slotIndex &&
                                                previous.move.id === move.id
                                              ) {
                                                return previous;
                                              }
                                              return { slot: slotIndex, move };
                                            }
                                            return previous &&
                                              previous.slot === slotIndex &&
                                              previous.move.id === move.id
                                              ? null
                                              : previous;
                                          })
                                        }
                                      />
                                    ))}
                                  </div>
                                </section>
                              );
                            })()
                          : null}
                        {choiceSummary}
                      </div>
                    ) : (
                      <div class="move-controls">
                        <div class="button-row move-grid">
                          {request.moves.map((move, index) => (
                            <BattleMoveSelectionCard
                              key={`${move.id}-${index}`}
                              move={move}
                              index={index}
                              blocked={selectionBlocked}
                              defenders={defenders}
                              moveUser={moveUserForSlot(0)}
                              onChooseMove={selectionBlocked ? undefined : onChooseMove}
                            />
                          ))}
                        </div>
                        {choiceSummary}
                      </div>
                    )
                  ) : null}

                  {request?.forceSwitch && !request.wait && (
                    <>
                      <div class="battle-force-switch" role="status">
                        <h4>Choose a replacement Pokémon</h4>
                        {!isDoublesTurn && (
                          <p>Select a benched Pokémon from your team strip to send out.</p>
                        )}
                      </div>
                      {isDoublesTurn && (
                        <div class="move-controls move-controls-doubles">
                          {activeReplacementSlot !== null
                            ? (() => {
                                const slotIndex = activeReplacementSlot;
                                const chosen = slotChoiceBySlot.get(slotIndex);
                                return (
                                  <section
                                    class="battle-double-slot"
                                    data-active-slot={slotIndex}
                                    id={`battle-control-panel-${slotIndex}`}
                                    role="tabpanel"
                                    aria-labelledby={`battle-control-tab-${slotIndex}`}
                                  >
                                    <header class="battle-double-slot-head">
                                      <h5>Replacement for {activeSlotLabel(slotIndex)}</h5>
                                      {chosen && (
                                        <span class="battle-double-slot-choice">
                                          Chosen: Switch to {chosen.label}
                                        </span>
                                      )}
                                    </header>
                                  </section>
                                );
                              })()
                            : null}
                        </div>
                      )}
                    </>
                  )}

                  {!request && (
                    <div
                      class={`battle-waiting${battle.pendingChoice ? ' has-pending-choice' : ''}`}
                    >
                      <span class="battle-waiting-line">
                        <span class="waiting-dots" aria-hidden="true">
                          <span />
                          <span />
                          <span />
                        </span>
                        <p>Waiting for the server…</p>
                      </span>
                      {battle.pendingChoice && (
                        <div class="battle-pending-choice">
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
                        </div>
                      )}
                    </div>
                  )}
                </section>
              )}
            </div>

            {endedVisible && (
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
                  <h4>
                    {resultHeading(
                      fight.result,
                      fight.spectating,
                      fight.players.self.name,
                      fight.players.opponent.name,
                    )}
                  </h4>
                  {fight.resultReason && (
                    <p class="battle-result-reason">Reason: {fight.resultReason}</p>
                  )}
                  {queueAgainError && (
                    <p class="battle-result-reason battle-queue-error" role="alert">
                      {queueAgainError}
                    </p>
                  )}
                  {rematchError && (
                    <p class="battle-result-reason battle-rematch-error" role="alert">
                      {rematchError}
                    </p>
                  )}
                  {rematchSent && !rematchError && (
                    <p class="battle-result-reason battle-rematch-status" role="status">
                      Rematch challenge sent to {fight.players.opponent.name}. Waiting for their
                      response.
                    </p>
                  )}
                </div>
                {fight.spectating ? (
                  <button
                    type="button"
                    class="button button-primary"
                    onClick={() => invoke(onBackToSpectate)}
                  >
                    Back to Spectate
                  </button>
                ) : (
                  <div class="battle-result-actions">
                    {onRematch && fight.players.opponent.name.trim() !== '' && (
                      <button
                        type="button"
                        class="button rematch-button"
                        disabled={blockedByModeration || rematchBusy || rematchSent}
                        onClick={() => invoke(onRematch)}
                      >
                        {rematchBusy
                          ? 'Sending challenge...'
                          : rematchSent
                            ? 'Rematch sent'
                            : 'Rematch'}
                      </button>
                    )}
                    <button
                      type="button"
                      class="button button-primary queue-again-button"
                      disabled={queued || queueAgainBusy || blockedByModeration}
                      onClick={() => invoke(onQueueAgain)}
                    >
                      {queueAgainBusy
                        ? 'Queueing...'
                        : queued
                          ? 'Queued - waiting for match...'
                          : 'Queue again'}
                    </button>
                  </div>
                )}
              </section>
            )}

            <BattleChat
              serverMessages={battle.serverMessages}
              selfName={fight.spectating ? (viewerName ?? '') : fight.players.self.name}
              opponentName={fight.players.opponent.name}
              spectating={fight.spectating}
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
