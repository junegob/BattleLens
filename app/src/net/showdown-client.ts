// Outgoing Showdown protocol message builders and sender.
//
// Every message here maps to the compliance-audited inventory in
// specs/001-monotype-learning-client/contracts/desktop-ipc.md. No automated gameplay actions
// exist: each method is only called from an explicit user action (or the login upkeep /trn).
// No timers or background loops trigger any message.

export const CLIENT_NAME = 'Battle Lens';
export const CLIENT_VERSION = '0.1.7';
export const SUPPORTED_FORMAT = 'gen9monotype' as const;

/** Human-readable mirror of the audited outgoing inventory (tested by compliance/test suites). */
export const OUTGOING_MESSAGE_INVENTORY: readonly string[] = Object.freeze([
  '|/trn <name>,0,<assertion> - explicit sign-in/reconnect or single launch-restore login upkeep',
  '|/utm <packedTeam> then |/search <format> - explicit Join queue action for a team format',
  '|/utm null then |/search <format> - explicit Join queue action for a random format (clears any previously uploaded team)',
  '|/cancelsearch - explicit Cancel queue action',
  '|/utm <packedTeam> then |/vtm <format> - explicit Validate team action',
  '<battleId>|/undo |<rqid> — explicit cancel submitted choice while waiting for the opponent',
  '<battleId>|/choose team <order> — explicit team preview order confirm',
  '<battleId>|/choose move <1-4>[, move <1-4> [+N/-N target] [mega|megax|megay] [terastallize]] — explicit move selection (comma-separated actions for all active slots in doubles, with target location where required, mega/megax/megay suffix when Mega Evolution is toggled on, and terastallize suffix when Tera is toggled on)',
  '<battleId>|/choose switch <1-6>[, switch <1-6> / pass] — explicit switch or forced replacement (comma-separated actions for doubles, mixed with moves when needed; pass fills unfillable forced slots)',
  '<battleId>|/forfeit — confirmed explicit forfeit',
  '<battleId>|/timer start or <battleId>|/timer stop — explicit battle timer toggle from the battle timer control',
  '<battleId>|/leave - connection upkeep after battle end (visual only)',
  '<battleId>|<message text> - explicit battle-room chat message from the Battle chat box',
  'Battle room join as instructed by server/lobby protocol - queue command only',
  '|/join <roomId> - explicit Join room action from a room ID, Showdown room link, or battlelens:// room link',
  '|/pm <username>, /invite <roomId> - explicit Send invite action from the Lobby rooms panel',
  '<roomId>|<message text> - explicit chat message from a joined room chat box',
  '|/utm <packedTeam or null> then |/challenge <username>, <format> - explicit Challenge player action from the Lobby friend challenge panel, ended-battle Rematch button, or opened battlelens://challenge/<username> link',
  '|/utm <packedTeam or null> then |/accept <username> - explicit Accept challenge action',
  '|/reject <username> - explicit Reject challenge action',
  '|/cancelchallenge <username> - explicit Cancel challenge action',
  '|/cmd roomlist <format>,<minElo>,<usernamePrefix> - explicit Load/Refresh action or Spectate screen open for the public battle list',
]);

function ensureSingleLine(value: string, label: string): string {
  if (typeof value !== 'string' || value.length === 0) {
    throw new Error(`${label}_required`);
  }
  if (/[\r\n]/.test(value) || value.includes('\u0000')) {
    throw new Error(`${label}_invalid`);
  }
  return value;
}

function ensureRoomId(roomId: string): string {
  const value = ensureSingleLine(roomId, 'battle_id');
  if (value.includes('|')) throw new Error('battle_id_invalid');
  return value;
}

function ensurePackedTeam(packedTeam: string): string {
  return ensureSingleLine(packedTeam, 'packed_team');
}

function ensureFormat(formatId: string): string {
  const value = typeof formatId === 'string' ? formatId.trim().toLowerCase() : '';
  if (!/^[a-z0-9][a-z0-9-]{0,63}$/.test(value)) {
    throw new Error('format_not_supported');
  }
  return value;
}

function ensureUsername(username: string): string {
  const value = ensureSingleLine(username, 'username').trim();
  if (!value || /[|,<>]/.test(value)) throw new Error('username_invalid');
  return value;
}

function ensureStandardRoomId(roomId: string): string {
  const value = typeof roomId === 'string' ? roomId.trim().toLowerCase() : '';
  if (!/^[a-z0-9][a-z0-9-]{0,79}$/.test(value)) throw new Error('room_id_invalid');
  return value;
}

function ensureInviteUsername(username: string): string {
  const value = ensureUsername(username);
  if (!/^[A-Za-z0-9][A-Za-z0-9_-]{0,19}$/.test(value)) throw new Error('username_invalid');
  return value;
}

function ensureAssertion(assertion: string): string {
  const value = ensureSingleLine(assertion, 'assertion');
  if (value.includes('<') || value.startsWith(';')) {
    throw new Error('assertion_invalid');
  }
  return value;
}

export function buildTrnMessage(username: string, assertion: string): string {
  return `|/trn ${ensureUsername(username)},0,${ensureAssertion(assertion)}`;
}

export function buildQueueMessages(
  packedTeam: string,
  formatId: string = SUPPORTED_FORMAT,
): string[] {
  const format = ensureFormat(formatId);
  const rawTeam = typeof packedTeam === 'string' ? packedTeam.trim() : '';
  // Random formats take no user team. Always clear any team previously uploaded with /utm during
  // this session, otherwise the server rejects the search ("doesn't let you use your own team")
  // without sending |updatesearch|, leaving the queue UI stuck.
  if (!rawTeam) return ['|/utm null', `|/search ${format}`];
  const team = ensurePackedTeam(rawTeam);
  return [`|/utm ${team}`, `|/search ${format}`];
}

export function buildCancelSearchMessage(): string {
  return '|/cancelsearch';
}

export function buildValidateMessages(
  packedTeam: string,
  formatId: string = SUPPORTED_FORMAT,
): string[] {
  const format = ensureFormat(formatId);
  const team = ensurePackedTeam(packedTeam);
  return [`|/utm ${team}`, `|/vtm ${format}`];
}

export function buildUndoMessage(battleId: string, rqid: number): string {
  const room = ensureRoomId(battleId);
  if (!Number.isInteger(rqid) || rqid < 0) {
    throw new Error('rqid_invalid');
  }
  return `${room}|/undo |${rqid}`;
}

export function buildTeamChoiceMessage(battleId: string, order: readonly number[]): string {
  const room = ensureRoomId(battleId);
  if (!Array.isArray(order) || order.length !== 6) {
    throw new Error('team_order_invalid');
  }
  const seen = new Set<number>();
  for (const slot of order) {
    if (!Number.isInteger(slot) || slot < 1 || slot > 6 || seen.has(slot)) {
      throw new Error('team_order_invalid');
    }
    seen.add(slot);
  }
  return `${room}|/choose team ${order.join('')}`;
}

export type MegaEvolutionSuffix = 'mega' | 'megax' | 'megay';

export type BattleChoiceAction =
  | {
      kind: 'move';
      moveIndex: number;
      targetLoc?: number;
      mega?: MegaEvolutionSuffix;
      terastallize?: boolean;
    }
  | { kind: 'switch'; slot: number }
  | { kind: 'pass' };

export function buildChoiceActionsMessage(
  battleId: string,
  actions: readonly BattleChoiceAction[],
): string {
  const room = ensureRoomId(battleId);
  if (!Array.isArray(actions) || actions.length === 0 || actions.length > 6) {
    throw new Error('choice_actions_invalid');
  }
  const parts = actions.map((action) => {
    if (action.kind === 'pass') {
      return { kind: 'pass' as const, text: '' };
    }
    if (action.kind === 'move') {
      if (!Number.isInteger(action.moveIndex) || action.moveIndex < 1 || action.moveIndex > 4) {
        throw new Error('move_index_invalid');
      }
      if (action.targetLoc !== undefined) {
        if (
          !Number.isInteger(action.targetLoc) ||
          action.targetLoc === 0 ||
          Math.abs(action.targetLoc) > 3
        ) {
          throw new Error('target_loc_invalid');
        }
      }
      const target =
        action.targetLoc === undefined
          ? ''
          : ` ${action.targetLoc > 0 ? '+' : ''}${action.targetLoc}`;
      if (
        action.mega !== undefined &&
        action.mega !== 'mega' &&
        action.mega !== 'megax' &&
        action.mega !== 'megay'
      ) {
        throw new Error('mega_choice_invalid');
      }
      const mega = action.mega === undefined ? '' : ` ${action.mega}`;
      const tera = action.terastallize === true ? ' terastallize' : '';
      return { kind: 'move' as const, text: `${action.moveIndex}${target}${mega}${tera}` };
    }
    if (!Number.isInteger(action.slot) || action.slot < 1 || action.slot > 6) {
      throw new Error('switch_slot_invalid');
    }
    return { kind: 'switch' as const, text: String(action.slot) };
  });
  const [first, ...rest] = parts;
  const formatPart = (part: (typeof parts)[number]): string =>
    part.kind === 'pass' ? 'pass' : `${part.kind} ${part.text}`;
  const tail = rest.map(formatPart).join(', ');
  const suffix = tail ? `, ${tail}` : '';
  if (first!.kind === 'pass') throw new Error('choice_actions_invalid');
  if (first!.kind === 'move') return `${room}|/choose move ${first!.text}${suffix}`;
  return `${room}|/choose switch ${first!.text}${suffix}`;
}

export function buildMoveMessage(battleId: string, moveIndex: number): string {
  return buildChoiceActionsMessage(battleId, [{ kind: 'move', moveIndex }]);
}

export function buildSwitchMessage(battleId: string, slot: number): string {
  return buildChoiceActionsMessage(battleId, [{ kind: 'switch', slot }]);
}

export function buildForfeitMessage(battleId: string): string {
  return `${ensureRoomId(battleId)}|/forfeit`;
}

export type BattleTimerAction = 'start' | 'stop';

export function buildTimerMessage(battleId: string, action: BattleTimerAction): string {
  if (action !== 'start' && action !== 'stop') throw new Error('timer_action_invalid');
  return `${ensureRoomId(battleId)}|/timer ${action}`;
}

export function buildRoomLeaveMessage(battleId: string): string {
  return `${ensureRoomId(battleId)}|/leave`;
}

export const MAX_CHAT_MESSAGE_LENGTH = 300;

/** Plain-language validation error for a battle-room chat message, or null when usable. */
export function chatMessageError(text: string): string | null {
  const trimmed = typeof text === 'string' ? text.trim() : '';
  if (!trimmed) return 'Enter a chat message first.';
  if (/[\r\n]/.test(trimmed) || trimmed.includes('\u0000')) {
    return 'Chat messages must be a single line.';
  }
  if (trimmed.startsWith('/')) return 'Chat messages cannot start with a slash.';
  if (trimmed.length > MAX_CHAT_MESSAGE_LENGTH) {
    return `Chat messages are limited to ${MAX_CHAT_MESSAGE_LENGTH} characters.`;
  }
  return null;
}

export interface SpectateListFilters {
  format?: string;
  minElo?: string | number;
  usernamePrefix?: string;
}

/** Explicit Spectate battle-list query: roomless `/cmd roomlist format,minElo,prefix`. */
export function buildSpectateListMessage(filters: SpectateListFilters = {}): string {
  const format =
    typeof filters.format === 'string'
      ? filters.format
          .trim()
          .toLowerCase()
          .replace(/[^a-z0-9]/g, '')
      : '';
  const elo = String(filters.minElo ?? '').trim();
  if (!/^[0-9]{0,5}$/.test(elo)) throw new Error('elo_filter_invalid');
  const prefix =
    typeof filters.usernamePrefix === 'string'
      ? filters.usernamePrefix
          .toLowerCase()
          .replace(/[^a-z0-9]/g, '')
          .slice(0, 20)
      : '';
  return `|/cmd roomlist ${format},${elo},${prefix}`;
}

/** Explicit room join: roomless `/join <roomId>` (official Showdown client room join form). */
export function buildJoinRoomMessage(roomId: string): string {
  return `|/join ${ensureStandardRoomId(roomId)}`;
}

/** Explicit room invite PM: `/pm <username>, /invite <roomId>` (official Showdown DM form). */
export function buildRoomInviteMessage(roomId: string, username: string): string {
  const room = ensureStandardRoomId(roomId);
  const target = ensureInviteUsername(username);
  return `|/pm ${target}, /invite ${room}`;
}

function challengeTeamLine(packedTeam: string): string {
  const rawTeam = typeof packedTeam === 'string' ? packedTeam.trim() : '';
  return rawTeam ? `|/utm ${ensurePackedTeam(rawTeam)}` : '|/utm null';
}

/** Explicit friend challenge: upload the team, then send `/challenge USERNAME, FORMAT`. */
export function buildChallengeMessages(
  packedTeam: string,
  formatId: string,
  username: string,
): string[] {
  const format = ensureFormat(formatId);
  const target = ensureInviteUsername(username);
  return [challengeTeamLine(packedTeam), `|/challenge ${target}, ${format}`];
}

/** Explicit accept challenge: upload the accepting team, then send `/accept USERNAME`. */
export function buildAcceptChallengeMessages(packedTeam: string, username: string): string[] {
  const target = ensureInviteUsername(username);
  return [challengeTeamLine(packedTeam), `|/accept ${target}`];
}

/** Explicit reject incoming challenge. */
export function buildRejectChallengeMessage(username: string): string {
  return `|/reject ${ensureInviteUsername(username)}`;
}

/** Explicit cancel outgoing challenge. */
export function buildCancelChallengeMessage(username: string): string {
  return `|/cancelchallenge ${ensureInviteUsername(username)}`;
}

/** Explicit room chat line: `<roomId>|<message text>` (single line, never a slash command). */
export function buildChatMessage(roomId: string, text: string): string {
  const room = ensureRoomId(roomId);
  const trimmed = typeof text === 'string' ? text.trim() : '';
  if (!trimmed) throw new Error('chat_message_required');
  if (/[\r\n]/.test(trimmed) || trimmed.includes('\u0000')) {
    throw new Error('chat_message_invalid');
  }
  if (trimmed.startsWith('/')) throw new Error('chat_command_not_allowed');
  if (trimmed.length > MAX_CHAT_MESSAGE_LENGTH) throw new Error('chat_message_too_long');
  return `${room}|${trimmed}`;
}

export type ProtocolSend = (message: string) => Promise<void>;

/**
 * Explicit-action protocol client. All gameplay messages are emitted only when one of these
 * methods is explicitly invoked; there is no automatic retry/timer path.
 */
export class ShowdownProtocolClient {
  private readonly send: ProtocolSend;
  private readonly canAct: () => boolean;

  constructor(send: ProtocolSend, canAct: () => boolean = () => true) {
    this.send = send;
    this.canAct = canAct;
  }

  private async sendAll(messages: string[]): Promise<void> {
    if (!this.canAct()) {
      throw new Error('action_blocked: not connected or blocked by moderation');
    }
    for (const message of messages) {
      await this.send(message);
    }
  }

  /** Login upkeep only: called after a successful login/restore/reconnect. */
  async sendTrn(username: string, assertion: string): Promise<void> {
    if (!this.canAct()) {
      throw new Error('action_blocked: not connected or blocked by moderation');
    }
    await this.send(buildTrnMessage(username, assertion));
  }

  async joinQueue(packedTeam: string, formatId: string = SUPPORTED_FORMAT): Promise<void> {
    await this.sendAll(buildQueueMessages(packedTeam, formatId));
  }

  async cancelQueue(): Promise<void> {
    await this.sendAll([buildCancelSearchMessage()]);
  }

  async validateTeam(packedTeam: string, formatId: string = SUPPORTED_FORMAT): Promise<void> {
    await this.sendAll(buildValidateMessages(packedTeam, formatId));
  }

  async cancelChoice(battleId: string, rqid: number): Promise<void> {
    await this.sendAll([buildUndoMessage(battleId, rqid)]);
  }

  async chooseTeam(battleId: string, order: readonly number[]): Promise<void> {
    await this.sendAll([buildTeamChoiceMessage(battleId, order)]);
  }

  async chooseMove(battleId: string, moveIndex: number): Promise<void> {
    await this.sendAll([buildMoveMessage(battleId, moveIndex)]);
  }

  async chooseSwitch(battleId: string, slot: number): Promise<void> {
    await this.sendAll([buildSwitchMessage(battleId, slot)]);
  }

  async chooseActions(battleId: string, actions: readonly BattleChoiceAction[]): Promise<void> {
    await this.sendAll([buildChoiceActionsMessage(battleId, actions)]);
  }

  async forfeit(battleId: string): Promise<void> {
    await this.sendAll([buildForfeitMessage(battleId)]);
  }

  async setBattleTimer(battleId: string, action: BattleTimerAction = 'start'): Promise<void> {
    await this.sendAll([buildTimerMessage(battleId, action)]);
  }

  async joinRoom(roomId: string): Promise<void> {
    await this.sendAll([buildJoinRoomMessage(roomId)]);
  }

  async inviteToRoom(roomId: string, username: string): Promise<void> {
    await this.sendAll([buildRoomInviteMessage(roomId, username)]);
  }

  async challenge(packedTeam: string, formatId: string, username: string): Promise<void> {
    await this.sendAll(buildChallengeMessages(packedTeam, formatId, username));
  }

  async acceptChallenge(packedTeam: string, username: string): Promise<void> {
    await this.sendAll(buildAcceptChallengeMessages(packedTeam, username));
  }

  async rejectChallenge(username: string): Promise<void> {
    await this.sendAll([buildRejectChallengeMessage(username)]);
  }

  async cancelChallenge(username: string): Promise<void> {
    await this.sendAll([buildCancelChallengeMessage(username)]);
  }

  async spectateList(filters: SpectateListFilters = {}): Promise<void> {
    await this.sendAll([buildSpectateListMessage(filters)]);
  }

  async leaveRoom(roomId: string): Promise<void> {
    await this.sendAll([buildRoomLeaveMessage(roomId)]);
  }

  async sendChat(roomId: string, text: string): Promise<void> {
    await this.sendAll([buildChatMessage(roomId, text)]);
  }
}
