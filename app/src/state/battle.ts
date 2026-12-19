// Battle store: consumes the server stream splitter, coach battle tracker/session, and request
// messages to expose the data-model Battle plus live UI state (FR-008-FR-013, FR-015, FR-028,
// FR-039, FR-051). Includes idempotent history writes keyed by battle id.

import { createCoachSession, type CoachSession } from '../../../coach/src/index';
import { canonicalSpeciesName } from '../../../coach/src/dex';
import type { CoachCard, ReferenceEntry } from '../../../coach/src/cards/types';
import { splitServerStream } from '../../../coach/src/protocol/stream';
import type {
  BattleEvent,
  BattleProjection,
  BattleResult,
  PlayerInfo,
  TimerState,
} from '../../../coach/src/protocol/types';
import { storageRead, storageWrite } from '../net/ipc';
import {
  buildChatMessage,
  buildChoiceActionsMessage,
  buildForfeitMessage,
  buildTeamChoiceMessage,
  buildTimerMessage,
  buildUndoMessage,
  SUPPORTED_FORMAT,
  type BattleChoiceAction,
  type MegaEvolutionSuffix,
} from '../net/showdown-client';
import {
  createHistoryStore,
  normalizeHistoryTeamMembers,
  type BattleHistoryEntry,
  type BattleHistoryTeamMember,
  type BattleHistoryTeamUsed,
  type HistoryStorage,
} from './history';

export { HISTORY_INDEX_PATH } from './history';
export type { BattleHistoryEntry } from './history';

export type BattleHistoryStorage = HistoryStorage;

export interface BattleRequestMove {
  name: string;
  id: string;
  pp: number;
  maxpp: number;
  disabled: boolean;
  /** Showdown move target type (normal, self, adjacentFoe, allAdjacentFoes, ...). */
  target?: string;
}

export interface BattleRequestActiveSlot {
  /** Zero-based active slot index (0 = first active, 1 = second active in doubles). */
  index: number;
  moves: BattleRequestMove[];
  trapped?: boolean;
  maybeTrapped?: boolean;
  /** Tera type this active Pokemon can Terastallize into this turn, when allowed. */
  canTerastallize?: string;
  /** Server request flags for Mega Evolution (base, or X/Y when a format exposes distinct formes). */
  canMegaEvo?: boolean;
  canMegaEvoX?: boolean;
  canMegaEvoY?: boolean;
}

export interface BattleSwitchOption {
  slot: number;
  species: string;
  hp: string;
  active: boolean;
  fainted: boolean;
  shiny: boolean;
}

export interface BattleRequest {
  teamPreview: boolean;
  forceSwitch: boolean;
  /** Per-active-slot force-switch flags for doubles (singles uses [true]). */
  forceSwitchSlots?: boolean[];
  wait: boolean;
  /** First active slot's moves, kept for singles/backward compatibility. */
  moves: BattleRequestMove[];
  /** Per-active move requests (two entries in doubles when both slots can act). */
  activeSlots?: BattleRequestActiveSlot[];
  /** Number of active slots in the request (2 in doubles even if a slot is empty). */
  activeSlotCount?: number;
  switches: BattleSwitchOption[];
  maxChosenTeamSize?: number;
  rqid?: number;
  noCancel?: boolean;
}

export interface BattleSlotChoice {
  slot: number;
  kind: 'move' | 'switch';
  moveIndex?: number;
  targetLoc?: number;
  switchSlot?: number;
  mega?: MegaEvolutionSuffix;
  terastallize?: boolean;
  label: string;
}

export type BattleChoiceKind = 'move' | 'switch' | 'team' | 'actions';

export interface BattlePendingChoice {
  kind: BattleChoiceKind;
  label: string;
  rqid: number;
}

export interface TeamPreviewState {
  self: string[];
  opponent: string[];
  selfNicknames: (string | null)[];
  opponentNicknames: (string | null)[];
  order: number[];
  selfShiny: boolean[];
  opponentShiny: boolean[];
}

export type BattleStatus = 'preview' | 'active' | 'ended';

export interface Battle {
  id: string;
  format: string;
  players: { self: PlayerInfo; opponent: PlayerInfo };
  teamIds: { self: string };
  state: BattleProjection;
  events: BattleEvent[];
  turn: number;
  timer: TimerState | null;
  result: BattleResult;
  resultReason: string | null;
  log: string;
  status: BattleStatus;
  /** True when this battle room is being watched as a spectator. */
  spectating: boolean;
}

export interface BattleSnapshot {
  battle: Battle;
  cards: CoachCard[];
  referenceEntries: ReferenceEntry[];
  request: BattleRequest | null;
  teamPreview: TeamPreviewState;
  rejectionMessages: string[];
  notices: string[];
  pendingChoice: BattlePendingChoice | null;
  /** Partial per-slot choices for doubles turns before the combined choice is sent. */
  slotChoices: BattleSlotChoice[];
  /** Active slots marked to Terastallize when their move is submitted. */
  teraSlots: number[];
  /** Active slots marked to Mega Evolve when their move is submitted. */
  megaSlots: number[];
  pendingForfeit: boolean;
  canQueueAgain: boolean;
  teamUsed: BattleHistoryTeamUsed;
  /** Faithful raw battle-room broadcast/chat/moderation lines (never filtered or altered). */
  serverMessages: string[];
  /** Room users who are neither player, sorted by display name. */
  spectators: string[];
}

export interface BattleStoreOptions {
  send: (message: string) => Promise<void>;
  storage?: BattleHistoryStorage;
  teamUsed?: { id: string; name: string; pokemon?: readonly BattleHistoryTeamMember[] };
  now?: () => string;
  battleId?: string;
  /** Signed-in display name so the player's side is known before the first request line. */
  playerName?: string;
  /** Watch the battle as a spectator: never save it to local history or expose play controls. */
  spectate?: boolean;
}

type SideId = 'p1' | 'p2';

const defaultHistoryStorage: BattleHistoryStorage = {
  read: (path) => storageRead(path),
  write: (path, contents) => storageWrite(path, contents),
};

function emptyProjection(): BattleProjection {
  return {
    actives: { self: null, opponent: null },
    activeSlots: { self: [], opponent: [] },
    party: { self: [], opponent: [] },
    field: {
      weather: null,
      terrain: null,
      pseudoWeather: [],
      hazards: { self: [], opponent: [] },
      screens: { self: [], opponent: [] },
      tailwind: { self: false, opponent: false },
    },
    remaining: { self: [], opponent: [] },
    remainingShiny: { self: [], opponent: [] },
    turn: 0,
    timer: null,
    result: null,
  };
}

function speciesFromDetails(details: string): string {
  return canonicalSpeciesName(details.split(',')[0]?.trim() ?? '');
}

function isShinyDetails(details: string): boolean {
  return details.split(',').some((part) => part.trim().toLowerCase() === 'shiny');
}

function nicknameFromIdent(ident: string): string {
  const colon = ident.indexOf(':');
  return colon >= 0 ? ident.slice(colon + 1).trim() : '';
}

function sideIdFromIdent(ident: string): SideId | null {
  const match = /^(p[12])(?:[a-z])?:/.exec(ident.trim());
  if (match?.[1] === 'p1') return 'p1';
  if (match?.[1] === 'p2') return 'p2';
  return null;
}

function cloneTeamMembers(members: readonly BattleHistoryTeamMember[]): BattleHistoryTeamMember[] {
  return members.map((member) => ({
    species: member.species,
    shiny: member.shiny,
    ...(member.nickname ? { nickname: member.nickname } : {}),
  }));
}

function teamMembersOverlap(a: BattleHistoryTeamMember, b: BattleHistoryTeamMember): boolean {
  return (
    Boolean(a.nickname && b.nickname && normalizeName(a.nickname) === normalizeName(b.nickname)) ||
    normalizeName(a.species) === normalizeName(b.species)
  );
}

function enrichedTeamMember(
  base: BattleHistoryTeamMember,
  incoming: BattleHistoryTeamMember,
): BattleHistoryTeamMember {
  const species = incoming.species || base.species;
  const rawNickname = incoming.nickname || base.nickname || '';
  const nickname =
    rawNickname && normalizeName(rawNickname) !== normalizeName(species) ? rawNickname : undefined;
  const member: BattleHistoryTeamMember = {
    species,
    shiny: incoming.shiny || base.shiny,
  };
  if (nickname) member.nickname = nickname;
  return member;
}

/**
 * Merge a known roster with a newly revealed roster. Existing order is preserved when it already
 * covers every revealed member; otherwise the revealed roster order wins and old known members
 * are appended to fill gaps up to six slots.
 */
function mergeTeamRoster(
  existingMembers: readonly BattleHistoryTeamMember[],
  incomingMembers: readonly BattleHistoryTeamMember[],
): BattleHistoryTeamMember[] {
  const existing = cloneTeamMembers(normalizeHistoryTeamMembers(existingMembers));
  const incoming = normalizeHistoryTeamMembers(incomingMembers);
  if (incoming.length === 0) return existing;
  const covered = incoming.every((entry) =>
    existing.some((current) => teamMembersOverlap(current, entry)),
  );
  if (covered || existing.length < 6) {
    const matchedIncoming = new Set<number>();
    const merged = existing.map((current) => {
      const incomingIndex = incoming.findIndex(
        (entry, index) => !matchedIncoming.has(index) && teamMembersOverlap(current, entry),
      );
      if (incomingIndex < 0) return current;
      matchedIncoming.add(incomingIndex);
      return enrichedTeamMember(current, incoming[incomingIndex]!);
    });
    incoming.forEach((entry, index) => {
      if (!matchedIncoming.has(index) && merged.length < 6) merged.push(entry);
    });
    return merged.slice(0, 6);
  }
  const matchedExisting = new Set<number>();
  const merged: BattleHistoryTeamMember[] = [];
  for (const entry of incoming) {
    const existingIndex = existing.findIndex(
      (candidate, index) => !matchedExisting.has(index) && teamMembersOverlap(candidate, entry),
    );
    if (existingIndex >= 0) {
      matchedExisting.add(existingIndex);
      merged.push(enrichedTeamMember(existing[existingIndex]!, entry));
    } else {
      merged.push(entry);
    }
  }
  existing.forEach((current, index) => {
    if (!matchedExisting.has(index) && merged.length < 6) merged.push(current);
  });
  return merged.slice(0, 6);
}

function distinctPreviewNickname(
  species: string,
  nickname: string | null | undefined,
): string | null {
  const value = (nickname ?? '').trim();
  if (!value) return null;
  const normalize = (text: string) => text.toLowerCase().replace(/[^a-z0-9]/g, '');
  return normalize(value) === normalize(species) ? null : value;
}

function normalizeName(name: string): string {
  return name.toLowerCase().replace(/[^a-z0-9]/g, '');
}

function cleanRoomUserName(raw: string): string {
  let name = String(raw ?? '').trim();
  while (name.endsWith('@!')) name = name.slice(0, -2).trim();
  name = name.replace(/^[+%@&~#*!\s\u2605\u2606\u2716\u203d]+/, '').trim();
  while (name.endsWith('@!')) name = name.slice(0, -2).trim();
  return name;
}

function otherSide(side: SideId): SideId {
  return side === 'p1' ? 'p2' : 'p1';
}

type BattleListener = (snapshot: BattleSnapshot) => void;

export class BattleStore {
  private readonly send: (message: string) => Promise<void>;
  private readonly storage: BattleHistoryStorage;
  private readonly now: () => string;
  private readonly coach: CoachSession;
  private battleId: string | null;
  private format: string = SUPPORTED_FORMAT;
  private status: BattleStatus = 'preview';
  private selfSide: SideId = 'p1';
  private sideNames: Record<SideId, string> = { p1: '', p2: '' };
  private previewBySide: Record<SideId, string[]> = { p1: [], p2: [] };
  private previewNicknameBySide: Record<SideId, Map<string, string>> = {
    p1: new Map(),
    p2: new Map(),
  };
  private previewShinyBySide: Record<SideId, Map<string, boolean>> = {
    p1: new Map(),
    p2: new Map(),
  };
  private teamPreviewOrder: number[] = [];
  private request: BattleRequest | null = null;
  private cards: CoachCard[] = [];
  private rejectionMessages: string[] = [];
  private notices: string[] = [];
  private serverMessages: string[] = [];
  private roomUsers = new Map<string, string>();
  private pendingChoice: (BattlePendingChoice & { request: BattleRequest }) | null = null;
  private slotChoices = new Map<number, BattleSlotChoice>();
  private teraSlots = new Set<number>();
  private megaSlots = new Set<number>();
  private pendingForfeit = false;
  private pendingReason: string | null = null;
  private derivedResult: BattleResult = null;
  private resultReason: string | null = null;
  private historyFinalized = false;
  private historyStorage: BattleHistoryStorage;
  private teamUsed: BattleHistoryTeamUsed;
  private initialTeamSnapshot: BattleHistoryTeamMember[];
  private snapshotSelfSide: SideId = 'p1';
  private readonly spectating: boolean;
  private readonly listeners = new Set<BattleListener>();

  constructor(options: BattleStoreOptions) {
    this.send = options.send;
    this.spectating = options.spectate === true;
    this.storage = options.storage ?? defaultHistoryStorage;
    this.historyStorage = this.storage;
    this.now = options.now ?? (() => new Date().toISOString());
    this.coach = createCoachSession('gen9monotype', 'p1', options.playerName);
    const initialMembers = normalizeHistoryTeamMembers(options.teamUsed?.pokemon ?? []);
    this.teamUsed = {
      id: options.teamUsed?.id ?? '',
      name: options.teamUsed?.name ?? '',
      pokemon: cloneTeamMembers(initialMembers),
    };
    this.initialTeamSnapshot = cloneTeamMembers(initialMembers);
    this.battleId = options.battleId ?? null;
    if (this.battleId) {
      this.format = this.formatFromRoomId(this.battleId);
    }
  }

  subscribe(listener: BattleListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  setTeamUsed(teamUsed: {
    id: string;
    name: string;
    pokemon?: readonly BattleHistoryTeamMember[];
  }): void {
    const members = teamUsed.pokemon
      ? cloneTeamMembers(normalizeHistoryTeamMembers(teamUsed.pokemon))
      : this.teamUsed.pokemon;
    this.teamUsed = { id: teamUsed.id, name: teamUsed.name, pokemon: members };
    if (teamUsed.pokemon) {
      this.initialTeamSnapshot = cloneTeamMembers(members);
      this.snapshotSelfSide = this.selfSide;
    }
    this.notify();
  }

  getSnapshot(): BattleSnapshot {
    const projection = this.coach.getProjection();
    const selfPreview = [...this.previewBySide[this.selfSide]];
    const opponentPreview = [...this.previewBySide[otherSide(this.selfSide)]];
    const selfShiny = selfPreview.map(
      (species) => this.previewShinyBySide[this.selfSide].get(species) === true,
    );
    const opponentShiny = opponentPreview.map(
      (species) => this.previewShinyBySide[otherSide(this.selfSide)].get(species) === true,
    );
    const selfNicknames = selfPreview.map((species) =>
      distinctPreviewNickname(species, this.previewNicknameBySide[this.selfSide].get(species)),
    );
    const opponentNicknames = opponentPreview.map((species) =>
      distinctPreviewNickname(
        species,
        this.previewNicknameBySide[otherSide(this.selfSide)].get(species),
      ),
    );
    const order = this.resolvedOrder(selfPreview.length);
    const result = projection.result ?? this.derivedResult;
    const players = {
      self: { name: this.sideNames[this.selfSide] },
      opponent: { name: this.sideNames[otherSide(this.selfSide)] },
    };
    const battle: Battle = {
      id: this.battleId ?? '',
      format: this.format,
      players,
      teamIds: { self: this.teamUsed.id },
      state: projection ?? emptyProjection(),
      events: this.coach.getEvents(),
      turn: projection?.turn ?? 0,
      timer: projection?.timer ?? null,
      result,
      resultReason: this.resultReason,
      log: this.coach.getLog(),
      status: this.status,
      spectating: this.spectating,
    };
    return {
      battle,
      cards: this.cards.map((card) => ({
        ...card,
        eventIds: [...card.eventIds],
        detail: card.detail.map((item) => ({ ...item })),
        claims: card.claims.map((claim) => ({
          ...claim,
          sourceEventIds: [...claim.sourceEventIds],
        })),
        references: card.references.map((ref) => ({ ...ref })),
      })),
      referenceEntries: this.coach.getReferenceEntries(),
      request: this.request
        ? {
            ...this.request,
            forceSwitchSlots: this.request.forceSwitchSlots
              ? [...this.request.forceSwitchSlots]
              : undefined,
            moves: this.request.moves.map((move) => ({ ...move })),
            activeSlots: this.request.activeSlots?.map((slot) => ({
              ...slot,
              moves: slot.moves.map((move) => ({ ...move })),
            })),
            switches: this.request.switches.map((option) => ({ ...option })),
          }
        : null,
      teamPreview: {
        self: selfPreview,
        opponent: opponentPreview,
        selfNicknames,
        opponentNicknames,
        order,
        selfShiny,
        opponentShiny,
      },
      rejectionMessages: [...this.rejectionMessages],
      notices: [...this.notices],
      pendingChoice: this.pendingChoice
        ? {
            kind: this.pendingChoice.kind,
            label: this.pendingChoice.label,
            rqid: this.pendingChoice.rqid,
          }
        : null,
      slotChoices: [...this.slotChoices.values()]
        .sort((left, right) => left.slot - right.slot)
        .map((choice) => ({ ...choice })),
      teraSlots: [...this.teraSlots].sort((left, right) => left - right),
      megaSlots: [...this.megaSlots].sort((left, right) => left - right),
      pendingForfeit: this.pendingForfeit,
      canQueueAgain: this.status === 'ended' && result !== null && !this.spectating,
      teamUsed: {
        id: this.teamUsed.id,
        name: this.teamUsed.name,
        pokemon: cloneTeamMembers(this.teamUsed.pokemon),
      },
      serverMessages: [...this.serverMessages],
      spectators: this.spectatorNames(),
    };
  }

  private spectatorNames(): string[] {
    const playerIds = new Set(
      Object.values(this.sideNames)
        .map((name) => normalizeName(name))
        .filter(Boolean),
    );
    return [...this.roomUsers.entries()]
      .filter(([id]) => !playerIds.has(id))
      .map(([, name]) => name)
      .sort((a, b) => a.localeCompare(b));
  }

  private addRoomUser(rawName: string): void {
    const name = cleanRoomUserName(rawName);
    const id = normalizeName(name);
    if (id && name) this.roomUsers.set(id, name);
  }

  private removeRoomUser(rawName: string): void {
    const id = normalizeName(cleanRoomUserName(rawName));
    if (id) this.roomUsers.delete(id);
  }

  /** Feed a raw WebSocket message batch (multi-room `>` stream). */
  async ingestServerStream(text: string): Promise<void> {
    const rooms = splitServerStream(text);
    for (const room of rooms) {
      // Only room-scoped `>battle-*` streams belong to this battle. Roomless (global) server
      // messages such as |formats|, |updatesearch|, |challstr| and global broadcasts must never be
      // appended to a battle log or turned into coach cards.
      const roomId = room.roomid;
      if (!roomId.startsWith('battle-')) continue;
      if (!this.battleId) this.battleId = roomId;
      if (roomId !== this.battleId) continue;
      this.format = this.formatFromRoomId(roomId);
      for (const message of room.messages) {
        await this.processBattleLine(message.raw);
      }
    }
    this.notify();
  }

  movePreview(index: number, direction: -1 | 1): void {
    const length = this.resolvedOrder(this.previewBySide[this.selfSide].length).length;
    const order = [...this.resolvedOrder(length)];
    const target = index + direction;
    if (index < 0 || index >= order.length || target < 0 || target >= order.length) return;
    const tmp = order[index]!;
    order[index] = order[target]!;
    order[target] = tmp;
    this.teamPreviewOrder = order;
    this.notify();
  }

  /**
   * Choose one lead from the previewed team (0-based position in original team preview).
   * Singles uses leadIndex 0; doubles uses 0 and 1 for its two leads.
   */
  setPreviewLead(index: number, leadIndex = 0): void {
    const count = this.previewBySide[this.selfSide].length;
    if (!Number.isInteger(index) || index < 0 || index >= count) return;
    if (!Number.isInteger(leadIndex) || leadIndex < 0) return;
    const chosen = index + 1;
    const slots = Array.from({ length: count }, (_, slot) => slot + 1);
    if (leadIndex === 0) {
      this.teamPreviewOrder = [chosen, ...slots.filter((slot) => slot !== chosen)];
      this.notify();
      return;
    }
    const order = this.resolvedOrder(count).filter((slot) => slot !== chosen);
    order.splice(Math.min(leadIndex, order.length), 0, chosen);
    for (const slot of slots) {
      if (!order.includes(slot)) order.push(slot);
    }
    this.teamPreviewOrder = order;
    this.notify();
  }

  private battleEnded(): boolean {
    return this.status === 'ended';
  }

  private requiredActiveSlots(request: BattleRequest): number[] {
    if (request.forceSwitch) {
      const forced = (request.forceSwitchSlots ?? [])
        .map((needsSwitch, index) => (needsSwitch ? index : -1))
        .filter((index) => index >= 0);
      // Doubles can force both active slots while fewer than two bench replacements remain.
      // Only ask for as many replacements as there are available non-fainted bench options;
      // any remaining forced slot is sent as pass.
      const available = request.switches.filter((option) => !option.fainted).length;
      const limited = available > 0 ? forced.slice(0, available) : forced;
      return limited.length > 0 ? limited : [0];
    }
    const active = request.activeSlots?.map((slot) => slot.index) ?? [];
    return active.length > 0 ? active : [0];
  }

  private setPendingChoice(
    kind: BattleChoiceKind,
    label: string,
    previousRequest: BattleRequest,
  ): void {
    if (
      previousRequest.noCancel === true ||
      previousRequest.rqid === undefined ||
      !Number.isInteger(previousRequest.rqid)
    ) {
      this.pendingChoice = null;
      return;
    }
    this.pendingChoice = {
      kind,
      label,
      rqid: previousRequest.rqid,
      request: previousRequest,
    };
  }

  async confirmTeamPreview(): Promise<void> {
    if (!this.battleId || this.status !== 'preview' || !this.request?.teamPreview) {
      throw new Error('team_preview_unavailable');
    }
    const previousRequest = this.request;
    const message = buildTeamChoiceMessage(this.battleId, this.resolvedOrder(6));
    // Clear the request before sending: a fast local server can answer before the send promise
    // resolves, and clearing afterward would discard the newly arrived next-turn request.
    this.request = null;
    this.pendingChoice = null;
    this.slotChoices.clear();
    this.teraSlots.clear();
    this.megaSlots.clear();
    this.notify();
    try {
      await this.send(message);
      if (!this.request && !this.battleEnded()) {
        this.setPendingChoice('team', 'team preview', previousRequest);
        this.notify();
      }
    } catch (error) {
      if (!this.request) {
        this.request = previousRequest;
        this.pendingChoice = null;
        this.notify();
      }
      throw error;
    }
  }

  private async submitSlotChoices(requiredSlots: readonly number[]): Promise<void> {
    const request = this.request;
    const battleId = this.battleId;
    if (!request || !battleId) return;
    const choices: BattleSlotChoice[] = [];
    const choicesBySlot = new Map<number, BattleSlotChoice>();
    const actionForChoice = (choice: BattleSlotChoice): BattleChoiceAction =>
      choice.kind === 'move'
        ? {
            kind: 'move',
            moveIndex: choice.moveIndex ?? 1,
            ...(choice.targetLoc !== undefined ? { targetLoc: choice.targetLoc } : {}),
            ...(choice.mega ? { mega: choice.mega } : {}),
            ...(choice.terastallize ? { terastallize: true } : {}),
          }
        : { kind: 'switch', slot: choice.switchSlot ?? 1 };
    for (const slot of requiredSlots) {
      const choice = this.slotChoices.get(slot);
      if (!choice) return;
      choices.push(choice);
      choicesBySlot.set(slot, choice);
    }
    let actions: BattleChoiceAction[] = choices.map(actionForChoice);
    if (request.forceSwitch) {
      // Forced switches are positional in Showdown's choice string. When both active slots are
      // forced but only one bench replacement exists, choose the first forced slot and send pass
      // for the remaining forced slot so the server does not reject an incomplete choice.
      const forcedFlags = request.forceSwitchSlots ?? [];
      const lastChoiceSlot = Math.max(-1, ...choicesBySlot.keys());
      const lastForcedSlot = forcedFlags.reduce(
        (last, forced, index) => (forced ? index : last),
        -1,
      );
      const endSlot = Math.max(lastChoiceSlot, lastForcedSlot);
      const positional: BattleChoiceAction[] = [];
      for (let slot = 0; slot <= endSlot; slot += 1) {
        const choice = choicesBySlot.get(slot);
        positional.push(choice ? actionForChoice(choice) : { kind: 'pass' });
      }
      let start = 0;
      while (
        start < positional.length &&
        positional[start]!.kind === 'pass' &&
        forcedFlags[start] !== true
      ) {
        start += 1;
      }
      actions = positional.slice(start);
    }
    const message = buildChoiceActionsMessage(battleId, actions);
    const kind: BattleChoiceKind = choices.every((choice) => choice.kind === 'move')
      ? 'move'
      : choices.every((choice) => choice.kind === 'switch')
        ? 'switch'
        : 'actions';
    const label = choices
      .map((choice) => {
        const text =
          kind === 'actions' && choice.kind === 'switch'
            ? `Switch to ${choice.label}`
            : choice.label;
        let labeled = text;
        if (choice.mega) labeled = `${labeled} (Mega)`;
        if (choice.terastallize) labeled = `${labeled} (Tera)`;
        return labeled;
      })
      .join(' + ');
    const previousChoices = new Map(this.slotChoices);
    const previousTeraSlots = new Set(this.teraSlots);
    const previousMegaSlots = new Set(this.megaSlots);
    this.request = null;
    this.pendingChoice = null;
    this.slotChoices.clear();
    this.teraSlots.clear();
    this.megaSlots.clear();
    this.notify();
    try {
      await this.send(message);
      if (!this.request && !this.battleEnded()) {
        this.setPendingChoice(kind, label, request);
        this.notify();
      }
    } catch (error) {
      if (!this.request) {
        this.request = request;
        this.slotChoices = previousChoices;
        this.teraSlots = previousTeraSlots;
        this.megaSlots = previousMegaSlots;
        this.pendingChoice = null;
        this.notify();
      }
      throw error;
    }
  }

  async chooseMove(moveIndex: number, activeSlot = 0, targetLoc = 0): Promise<void> {
    if (!this.battleId || this.status !== 'active' || !this.request || this.request.wait) {
      throw new Error('move_unavailable: no active move request');
    }
    const required = this.requiredActiveSlots(this.request);
    let slot = activeSlot;
    if (!required.includes(slot)) {
      slot = required.find((candidate) => !this.slotChoices.has(candidate)) ?? required[0] ?? 0;
    }
    const slotData = this.request.activeSlots?.find((candidate) => candidate.index === slot);
    const moves = slotData?.moves ?? (slot === 0 ? this.request.moves : []);
    const move = moves[moveIndex - 1];
    if (!move || move.disabled) {
      throw new Error('move_disabled_or_unavailable');
    }
    const targetType = (move.target ?? '').toLowerCase();
    const multiActive = required.length > 1 || (this.request.activeSlotCount ?? 0) > 1;
    const needsTarget =
      multiActive &&
      new Set(['normal', 'any', 'adjacentally', 'adjacentallyorself', 'adjacentfoe']).has(
        targetType,
      );
    if (
      needsTarget &&
      (!Number.isInteger(targetLoc) || targetLoc === 0 || Math.abs(targetLoc) > 3)
    ) {
      throw new Error('target_required');
    }
    const megaSuffix = this.megaSlots.has(slot) ? this.megaSuffixForSlot(this.request, slot) : null;
    const choice: BattleSlotChoice = {
      slot,
      kind: 'move',
      moveIndex,
      ...(needsTarget ? { targetLoc } : {}),
      ...(megaSuffix ? { mega: megaSuffix } : {}),
      ...(megaSuffix ? {} : this.teraSlots.has(slot) ? { terastallize: true } : {}),
      label: move.name,
    };
    this.slotChoices.set(slot, choice);
    if (!required.every((candidate) => this.slotChoices.has(candidate))) {
      this.notify();
      return;
    }
    await this.submitSlotChoices(required);
  }

  async chooseSwitch(slot: number, activeSlot = 0): Promise<void> {
    if (!this.battleId || this.status !== 'active' || !this.request || this.request.wait) {
      throw new Error('switch_unavailable: no active request');
    }
    const option = this.request.switches.find((candidate) => candidate.slot === slot);
    if (!option || option.fainted) {
      throw new Error('switch_unavailable');
    }
    const required = this.requiredActiveSlots(this.request);
    let targetSlot = activeSlot;
    if (!required.includes(targetSlot)) {
      targetSlot =
        required.find((candidate) => !this.slotChoices.has(candidate)) ?? required[0] ?? 0;
    }
    this.teraSlots.delete(targetSlot);
    this.megaSlots.delete(targetSlot);
    this.slotChoices.set(targetSlot, {
      slot: targetSlot,
      kind: 'switch',
      switchSlot: slot,
      label: option.species,
    });
    if (!required.every((candidate) => this.slotChoices.has(candidate))) {
      this.notify();
      return;
    }
    await this.submitSlotChoices(required);
  }

  /** Clear a partial doubles slot choice (or all partial choices) without sending a command. */
  clearSlotChoice(activeSlot?: number): void {
    if (activeSlot === undefined) {
      this.slotChoices.clear();
      this.teraSlots.clear();
      this.megaSlots.clear();
    } else {
      this.slotChoices.delete(activeSlot);
      this.teraSlots.delete(activeSlot);
      this.megaSlots.delete(activeSlot);
    }
    this.notify();
  }

  private megaSuffixForSlot(request: BattleRequest, slot: number): MegaEvolutionSuffix | null {
    const slotData = request.activeSlots?.find((candidate) => candidate.index === slot);
    if (!slotData) return null;
    if (slotData.canMegaEvo) return 'mega';
    if (slotData.canMegaEvoX) return 'megax';
    if (slotData.canMegaEvoY) return 'megay';
    return null;
  }

  /** Toggle Mega Evolution for an active slot (only one slot can be marked at a time). */
  toggleMega(activeSlot = 0): void {
    const request = this.request;
    if (
      !request ||
      this.status !== 'active' ||
      request.wait ||
      request.forceSwitch ||
      request.teamPreview
    ) {
      return;
    }
    const required = this.requiredActiveSlots(request);
    let slot = activeSlot;
    if (!required.includes(slot)) slot = required[0] ?? 0;
    const suffix = this.megaSuffixForSlot(request, slot);
    if (!suffix) return;
    const next = !this.megaSlots.has(slot);
    this.megaSlots.clear();
    if (next) {
      this.megaSlots.add(slot);
      this.teraSlots.delete(slot);
    }
    for (const [choiceSlot, choice] of this.slotChoices) {
      if (choice.kind !== 'move') continue;
      if (next && choiceSlot === slot) {
        choice.mega = suffix;
        delete choice.terastallize;
      } else {
        delete choice.mega;
      }
    }
    this.notify();
  }

  /** Toggle Terastallization for an active slot (only one slot can be marked at a time). */
  toggleTera(activeSlot = 0): void {
    const request = this.request;
    if (
      !request ||
      this.status !== 'active' ||
      request.wait ||
      request.forceSwitch ||
      request.teamPreview
    ) {
      return;
    }
    const required = this.requiredActiveSlots(request);
    let slot = activeSlot;
    if (!required.includes(slot)) slot = required[0] ?? 0;
    const slotData = request.activeSlots?.find((candidate) => candidate.index === slot);
    if (!slotData?.canTerastallize) return;
    const next = !this.teraSlots.has(slot);
    this.teraSlots.clear();
    if (next) {
      this.teraSlots.add(slot);
      this.megaSlots.delete(slot);
    }
    for (const [choiceSlot, choice] of this.slotChoices) {
      if (choice.kind !== 'move') continue;
      if (next && choiceSlot === slot) {
        choice.terastallize = true;
        delete choice.mega;
      } else {
        delete choice.terastallize;
      }
    }
    this.notify();
  }

  /** Cancel a submitted move/switch/team choice while the server is still waiting for the opponent. */
  async cancelChoice(): Promise<void> {
    if (this.request && this.slotChoices.size > 0) {
      this.slotChoices.clear();
      this.teraSlots.clear();
      this.megaSlots.clear();
      this.notify();
      return;
    }
    const pending = this.pendingChoice;
    if (!this.battleId || !pending) {
      throw new Error('choice_cancel_unavailable');
    }
    const message = buildUndoMessage(this.battleId, pending.rqid);
    await this.send(message);
    if (this.pendingChoice === pending && !this.battleEnded()) {
      this.pendingChoice = null;
      if (!this.request) this.request = pending.request;
      this.notify();
    }
  }

  requestForfeit(): void {
    if (!this.battleId || this.status === 'ended' || this.status === 'preview') return;
    this.pendingForfeit = true;
    this.notify();
  }

  cancelForfeit(): void {
    this.pendingForfeit = false;
    this.notify();
  }

  async confirmForfeit(): Promise<void> {
    if (!this.battleId) throw new Error('battle_unavailable');
    if (!this.pendingForfeit) throw new Error('forfeit_not_confirmed');
    const message = buildForfeitMessage(this.battleId);
    this.pendingForfeit = false;
    this.notify();
    try {
      await this.send(message);
    } catch (error) {
      if (!this.pendingForfeit && this.status !== 'ended') {
        this.pendingForfeit = true;
        this.notify();
      }
      throw error;
    }
  }

  /** Explicit battle timer toggle from the timer control: /timer start or /timer stop. */
  async toggleTimer(): Promise<void> {
    if (!this.battleId) throw new Error('battle_unavailable');
    if (this.status !== 'active' || this.spectating) throw new Error('timer_unavailable');
    const running = this.coach.getProjection().timer !== null;
    await this.send(buildTimerMessage(this.battleId, running ? 'stop' : 'start'));
  }

  /** Explicit battle-room chat message; only sends the user-submitted single-line text. */
  async sendChat(text: string): Promise<void> {
    if (!this.battleId) throw new Error('battle_unavailable');
    if (this.status === 'ended') throw new Error('chat_unavailable');
    await this.send(buildChatMessage(this.battleId, text));
  }

  /** Called by the session/connection layer when the transport closes mid-battle. */
  async handleDisconnect(reason: string): Promise<void> {
    if (!this.battleId) return;
    if (this.status !== 'ended') {
      this.status = 'ended';
      this.pendingChoice = null;
      this.slotChoices.clear();
      this.teraSlots.clear();
      this.megaSlots.clear();
      if (!this.derivedResult && !this.spectating) this.derivedResult = 'loss';
      if (!this.resultReason) {
        this.resultReason = `Disconnected before the battle ended: ${reason}`;
      }
      this.notify();
      await this.finalizeHistory();
    }
    this.notify();
  }

  private async processBattleLine(raw: string): Promise<void> {
    if (raw.startsWith('|users|')) {
      this.roomUsers.clear();
      const parts = raw.slice('|users|'.length).split(',');
      if (parts.length > 0 && /^\d+$/.test(parts[0]!.trim())) parts.shift();
      for (const entry of parts) this.addRoomUser(entry);
    } else if (raw.startsWith('|join|') || raw.startsWith('|j|') || raw.startsWith('|J|')) {
      this.addRoomUser(raw.split('|')[2] ?? '');
    } else if (raw.startsWith('|leave|') || raw.startsWith('|l|') || raw.startsWith('|L|')) {
      this.removeRoomUser(raw.split('|')[2] ?? '');
    } else if (raw.startsWith('|name|') || raw.startsWith('|n|') || raw.startsWith('|N|')) {
      const parts = raw.split('|');
      this.removeRoomUser(parts[3] ?? '');
      this.addRoomUser(parts[2] ?? '');
    }

    const returned = this.coach.pushServerMessage(raw);
    for (const card of returned) {
      const existing = this.cards.findIndex((candidate) => candidate.id === card.id);
      if (existing >= 0) this.cards[existing] = card;
      else this.cards.push(card);
    }
    // Reconnect/room replays can resume mid-battle without replaying |start; any turn, move,
    // switch, or effect line proves the opening team preview is already over.
    if (
      this.status === 'preview' &&
      /^\|(?:turn|move|switch|drag|replace|faint|cant|-)/.test(raw)
    ) {
      this.status = 'active';
    }

    if (raw.startsWith('|player|')) {
      const parts = raw.split('|');
      const side = parts[2];
      const name = parts[3] ?? '';
      if (side === 'p1' || side === 'p2') this.sideNames[side] = name;
    } else if (raw.startsWith('|poke|')) {
      const parts = raw.split('|');
      const side = parts[2];
      const details = parts[3] ?? '';
      const species = speciesFromDetails(details);
      if ((side === 'p1' || side === 'p2') && species) {
        if (!this.previewBySide[side].includes(species)) this.previewBySide[side].push(species);
        this.previewShinyBySide[side].set(species, isShinyDetails(details));
      }
    } else if (raw === '|teampreview|' || raw.startsWith('|teampreview|')) {
      this.status = 'preview';
      this.slotChoices.clear();
      this.teraSlots.clear();
      this.megaSlots.clear();
      this.applyOwnTeamRosterFromPreview();
      this.teamPreviewOrder = this.resolvedOrder(this.previewBySide[this.selfSide].length);
    } else if (
      raw.startsWith('|switch|') ||
      raw.startsWith('|drag|') ||
      raw.startsWith('|replace|')
    ) {
      const parts = raw.split('|');
      const ident = parts[2] ?? '';
      const details = parts[3] ?? '';
      if (sideIdFromIdent(ident) === this.selfSide) {
        const species = speciesFromDetails(details);
        if (species) {
          this.recordOwnTeamMember({
            species,
            nickname: nicknameFromIdent(ident),
            shiny: isShinyDetails(details),
          });
        }
      }
    } else if (raw.startsWith('|request|')) {
      this.handleRequest(raw.slice('|request|'.length));
    } else if (raw === '|start|' || raw.startsWith('|start|')) {
      this.status = 'active';
      this.applyOwnTeamRosterFromPreview();
      this.request = null;
      this.pendingChoice = null;
      this.slotChoices.clear();
      this.teraSlots.clear();
      this.megaSlots.clear();
    } else if (raw === '|tie|' || raw.startsWith('|tie|')) {
      this.derivedResult = 'tie';
      this.status = 'ended';
      this.pendingChoice = null;
      this.slotChoices.clear();
      this.teraSlots.clear();
      this.megaSlots.clear();
      this.resultReason = this.pendingReason ?? this.resultReason;
      await this.finalizeHistory();
    } else if (raw.startsWith('|win|') || raw.startsWith('|forcewin|')) {
      const winner = raw.slice(raw.indexOf('|', 1) + 1);
      const selfName = normalizeName(this.sideNames[this.selfSide]);
      const winnerName = normalizeName(winner);
      this.derivedResult = selfName && winnerName === selfName ? 'win' : 'loss';
      this.status = 'ended';
      this.pendingChoice = null;
      this.slotChoices.clear();
      this.teraSlots.clear();
      this.megaSlots.clear();
      this.resultReason = this.pendingReason ?? this.resultReason;
      await this.finalizeHistory();
    } else if (raw.startsWith('|-message|')) {
      const text = raw.slice('|-message|'.length);
      if (text) {
        this.notices.push(text);
        this.pendingReason = text;
      }
    } else if (raw.startsWith('|message|')) {
      const text = raw.slice('|message|'.length);
      if (text) this.notices.push(text);
    } else if (raw.startsWith('|popup|')) {
      const payload = raw.slice('|popup|'.length);
      for (const line of payload.split('||')) {
        const trimmed = line.trim();
        if (trimmed) this.rejectionMessages.push(trimmed);
      }
    } else if (raw.startsWith('|error|')) {
      const text = raw.slice('|error|'.length);
      if (text) this.rejectionMessages.push(text);
    } else if (
      raw.startsWith('|raw|') ||
      raw.startsWith('|c|') ||
      raw.startsWith('|c:|') ||
      raw.startsWith('|chat|') ||
      raw.startsWith('|html|') ||
      raw.startsWith('|uhtml|') ||
      raw.startsWith('|uhtmlchange|')
    ) {
      // Faithful verbatim room message storage; never filtered or rewritten.
      this.serverMessages.push(raw);
    }
  }

  private handleRequest(payload: string): void {
    let parsed: Record<string, unknown>;
    try {
      parsed = JSON.parse(payload) as Record<string, unknown>;
    } catch {
      return;
    }
    const side = parsed.side as Record<string, unknown> | undefined;
    if (side && (side.id === 'p1' || side.id === 'p2')) {
      this.selfSide = side.id;
      if (side.name && typeof side.name === 'string' && !this.sideNames[this.selfSide]) {
        this.sideNames[this.selfSide] = side.name;
      }
      if (side.name && typeof side.name === 'string') {
        this.sideNames[this.selfSide] = side.name;
      }
    }
    if (this.snapshotSelfSide !== this.selfSide) {
      this.snapshotSelfSide = this.selfSide;
      this.teamUsed.pokemon = cloneTeamMembers(this.initialTeamSnapshot);
    }
    this.applyOwnTeamRosterFromPreview();
    this.applyOwnTeamRosterFromRequestSide(side);
    const wait = parsed.wait === true;
    const noCancel = parsed.noCancel === true;
    if (parsed.teamPreview === true) {
      this.pendingChoice = null;
      this.slotChoices.clear();
      this.teraSlots.clear();
      this.megaSlots.clear();
      if (side && Array.isArray(side.pokemon)) {
        for (const rawPokemon of side.pokemon) {
          const pokemon = rawPokemon as Record<string, unknown>;
          const details = String(pokemon.details ?? '');
          const species = speciesFromDetails(details);
          if (species) {
            const nickname = nicknameFromIdent(String(pokemon.ident ?? ''));
            if (nickname) this.previewNicknameBySide[this.selfSide].set(species, nickname);
            const shiny = isShinyDetails(details);
            if (shiny || !this.previewShinyBySide[this.selfSide].has(species)) {
              this.previewShinyBySide[this.selfSide].set(species, shiny);
            }
          }
        }
      }
      this.status = 'preview';
      this.request = {
        teamPreview: true,
        forceSwitch: false,
        forceSwitchSlots: [],
        wait,
        moves: [],
        activeSlots: [],
        switches: this.parseSwitchOptions(side),
        ...(typeof parsed.maxChosenTeamSize === 'number'
          ? { maxChosenTeamSize: parsed.maxChosenTeamSize }
          : {}),
        rqid: typeof parsed.rqid === 'number' ? parsed.rqid : undefined,
        noCancel,
      };
      this.teamPreviewOrder = this.resolvedOrder(this.previewBySide[this.selfSide].length);
      return;
    }
    const activeSlots: BattleRequestActiveSlot[] = [];
    const activeRaw = parsed.active;
    const sidePokemon = side && Array.isArray(side.pokemon) ? side.pokemon : [];
    if (Array.isArray(activeRaw)) {
      activeRaw.forEach((rawSlot, index) => {
        if (!rawSlot || typeof rawSlot !== 'object') return;
        // Showdown's raw move request can include an entry for a fainted active Pokémon
        // (notably in doubles when no bench replacement remains). Never offer moves for it.
        const rawSidePokemon = sidePokemon[index];
        let sideTeraType = '';
        if (rawSidePokemon && typeof rawSidePokemon === 'object') {
          const sideEntry = rawSidePokemon as Record<string, unknown>;
          const condition = String(sideEntry.condition ?? '');
          if (
            sideEntry.fainted === true ||
            /(?:^|\s)fnt(?:\s|$)/i.test(condition) ||
            /^0(?:\/|\s|$)/.test(condition)
          ) {
            return;
          }
          if (typeof sideEntry.teraType === 'string') sideTeraType = sideEntry.teraType;
        }
        const slot = rawSlot as Record<string, unknown>;
        const canTerastallize =
          typeof slot.canTerastallize === 'string' && slot.canTerastallize
            ? slot.canTerastallize
            : slot.canTerastallize === true && sideTeraType
              ? sideTeraType
              : undefined;
        const slotMoves: BattleRequestMove[] = [];
        if (Array.isArray(slot.moves)) {
          for (const moveRaw of slot.moves) {
            const move = moveRaw as Record<string, unknown>;
            slotMoves.push({
              name: String(move.move ?? move.id ?? ''),
              id: String(move.id ?? ''),
              pp: typeof move.pp === 'number' ? move.pp : 0,
              maxpp: typeof move.maxpp === 'number' ? move.maxpp : 0,
              disabled: move.disabled === true,
              ...(typeof move.target === 'string' && move.target ? { target: move.target } : {}),
            });
          }
        }
        activeSlots.push({
          index,
          moves: slotMoves,
          ...(slot.trapped === true ? { trapped: true } : {}),
          ...(slot.maybeTrapped === true ? { maybeTrapped: true } : {}),
          ...(canTerastallize ? { canTerastallize } : {}),
          ...(slot.canMegaEvo === true ? { canMegaEvo: true } : {}),
          ...(slot.canMegaEvoX === true ? { canMegaEvoX: true } : {}),
          ...(slot.canMegaEvoY === true ? { canMegaEvoY: true } : {}),
        });
      });
    }
    const moves = activeSlots[0]?.moves ?? [];
    const activeSlotCount = Array.isArray(activeRaw) ? activeRaw.length : 1;
    const rawForceSwitch = parsed.forceSwitch;
    const forceSwitchSlots = Array.isArray(rawForceSwitch)
      ? rawForceSwitch.map((value) => value === true)
      : rawForceSwitch === true
        ? [true]
        : [];
    const forceSwitch = forceSwitchSlots.some(Boolean) || rawForceSwitch === true;
    this.slotChoices.clear();
    this.teraSlots.clear();
    this.megaSlots.clear();
    if (this.status !== 'ended') this.status = 'active';
    if (wait && moves.length === 0 && !forceSwitch) {
      this.request = {
        teamPreview: false,
        forceSwitch: false,
        forceSwitchSlots: [],
        wait: true,
        moves: [],
        activeSlots: [],
        switches: [],
        noCancel,
      };
      return;
    }
    this.pendingChoice = null;
    this.request = {
      teamPreview: false,
      forceSwitch,
      forceSwitchSlots,
      wait,
      moves,
      activeSlots,
      activeSlotCount,
      switches: this.parseSwitchOptions(side),
      ...(typeof parsed.maxChosenTeamSize === 'number'
        ? { maxChosenTeamSize: parsed.maxChosenTeamSize }
        : {}),
      rqid: typeof parsed.rqid === 'number' ? parsed.rqid : undefined,
      noCancel,
    };
  }

  private parseSwitchOptions(side: Record<string, unknown> | undefined): BattleSwitchOption[] {
    if (!side || !Array.isArray(side.pokemon)) return [];
    const options: BattleSwitchOption[] = [];
    side.pokemon.forEach((rawPokemon, index) => {
      const pokemon = rawPokemon as Record<string, unknown>;
      const species =
        speciesFromDetails(String(pokemon.details ?? '')) ||
        canonicalSpeciesName(
          String(pokemon.ident ?? '')
            .split(':')[1]
            ?.trim() ?? '',
        ) ||
        '';
      const hp = String(pokemon.condition ?? '');
      const active = pokemon.active === true;
      const fainted = /(?:^|\s)fnt/i.test(hp) || hp.startsWith('0/');
      if (!active && !fainted && species) {
        options.push({
          slot: index + 1,
          species,
          hp,
          active,
          fainted,
          shiny: isShinyDetails(String(pokemon.details ?? '')),
        });
      }
    });
    return options;
  }

  private applyOwnTeamRosterFromPreview(): void {
    const speciesList = this.previewBySide[this.selfSide];
    if (speciesList.length === 0) return;
    const entries: BattleHistoryTeamMember[] = speciesList.map((species) => {
      const nickname =
        distinctPreviewNickname(species, this.previewNicknameBySide[this.selfSide].get(species)) ??
        '';
      return {
        species,
        nickname,
        shiny: this.previewShinyBySide[this.selfSide].get(species) === true,
      };
    });
    this.teamUsed.pokemon = mergeTeamRoster(this.teamUsed.pokemon, entries);
  }

  private applyOwnTeamRosterFromRequestSide(side: Record<string, unknown> | undefined): void {
    if (!side || !Array.isArray(side.pokemon)) return;
    const entries: BattleHistoryTeamMember[] = [];
    for (const rawPokemon of side.pokemon) {
      const pokemon = rawPokemon as Record<string, unknown>;
      const details = String(pokemon.details ?? '');
      const species = speciesFromDetails(details);
      if (!species) continue;
      entries.push({
        species,
        nickname: nicknameFromIdent(String(pokemon.ident ?? '')),
        shiny: isShinyDetails(details),
      });
    }
    if (entries.length > 0) {
      this.teamUsed.pokemon = mergeTeamRoster(this.teamUsed.pokemon, entries);
    }
  }

  private recordOwnTeamMember(member: BattleHistoryTeamMember): void {
    const normalized = normalizeHistoryTeamMembers([member])[0];
    if (!normalized) return;
    const existing = this.teamUsed.pokemon;
    const index = existing.findIndex((candidate) => teamMembersOverlap(candidate, normalized));
    if (index >= 0) {
      this.teamUsed.pokemon = existing.map((candidate, candidateIndex) =>
        candidateIndex === index ? enrichedTeamMember(candidate, normalized) : candidate,
      );
      return;
    }
    if (existing.length < 6) {
      this.teamUsed.pokemon = [...existing, normalized];
    }
  }

  private resolvedOrder(length: number): number[] {
    const expected = Math.min(6, Math.max(0, length));
    const current = this.teamPreviewOrder;
    if (current.length === expected && new Set(current).size === expected) {
      let valid = true;
      for (const slot of current) {
        if (!Number.isInteger(slot) || slot < 1 || slot > expected) {
          valid = false;
          break;
        }
      }
      if (valid) return [...current];
    }
    return Array.from({ length: expected }, (_, index) => index + 1);
  }

  private formatFromRoomId(roomId: string): string {
    const parts = roomId.split('-');
    return parts[0] === 'battle' && parts[1] ? parts[1] : SUPPORTED_FORMAT;
  }

  private async finalizeHistory(): Promise<void> {
    if (this.spectating || this.historyFinalized || !this.battleId) return;
    this.historyFinalized = true;
    const snapshot = this.getSnapshot();
    const result = snapshot.battle.result ?? 'loss';
    const logPath = `history/logs/${this.battleId}.log`;
    const entry: BattleHistoryEntry = {
      id: this.battleId,
      date: this.now(),
      format: this.format,
      opponent: snapshot.battle.players.opponent.name,
      result,
      reason: this.resultReason,
      teamUsed: {
        id: this.teamUsed.id,
        name: this.teamUsed.name,
        pokemon: cloneTeamMembers(this.teamUsed.pokemon),
      },
      logPath,
    };
    try {
      const history = createHistoryStore({ storage: this.storage });
      await history.saveEntry(entry, snapshot.battle.log);
    } catch {
      // Storage failures leave local gameplay intact; history can be retried on later end events.
      this.historyFinalized = false;
    }
  }

  private notify(): void {
    if (this.listeners.size === 0) return;
    const snapshot = this.getSnapshot();
    for (const listener of this.listeners) listener(snapshot);
  }
}
