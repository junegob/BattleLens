// Room sharing, incoming Showdown room invites (`|pm|...|/invite <roomid>`), and joined chat-room
// state. Battle Lens never auto-joins chat rooms: every outgoing join/invite/chat/leave message is
// triggered by an explicit user gesture (including opening a `battlelens://room/<roomid>` link).

export const ROOM_LINK_SCHEME = 'battlelens';
export const ROOM_LINK_PREFIX = 'battlelens://room/';
export const MAX_ROOM_ID_LENGTH = 80;
export const MAX_ROOM_MESSAGES = 500;
export const MAX_ROOM_INVITES = 50;

export type RoomInputResult = { ok: true; roomId: string } | { ok: false; error: string };

export interface RoomInvite {
  id: string;
  from: string;
  roomId: string;
}

export interface RoomChatMessage {
  id: string;
  kind: 'chat' | 'system';
  sender: string | null;
  text: string;
  timestamp: string | null;
}

export interface JoinedRoomState {
  roomId: string;
  title: string | null;
  status: 'joining' | 'joined' | 'error' | 'left';
  error: string | null;
  messages: RoomChatMessage[];
  users: string[];
}

export interface RoomsSnapshot {
  invites: RoomInvite[];
  rooms: Record<string, JoinedRoomState>;
}

export interface RoomBlock {
  roomId: string | null;
  lines: string[];
}

/** Showdown account identifier comparison (letters and digits only, lowercase). */
export function showdownId(value: unknown): string {
  return typeof value === 'string' || typeof value === 'number'
    ? `${value}`.toLowerCase().replace(/[^a-z0-9]+/g, '')
    : '';
}

/** Validate and lowercase a Showdown room id (letters, digits, hyphens). */
export function normalizeRoomId(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  const trimmed = value.trim();
  if (!trimmed || trimmed.length > MAX_ROOM_ID_LENGTH) return null;
  if (!/^[a-z0-9][a-z0-9-]*$/i.test(trimmed)) return null;
  return trimmed.toLowerCase();
}

/** Expected Showdown groupchat room id for a creator and title (`groupchat-<userid>-<titleid>`). */
export function groupchatRoomIdFor(username: string, title: string): string | null {
  const userId = showdownId(username);
  const titleId = showdownId(title);
  if (!userId || !titleId) return null;
  return normalizeRoomId(`groupchat-${userId}-${titleId}`);
}

export function buildRoomShareLink(roomId: string): string {
  const id = normalizeRoomId(roomId);
  if (!id) throw new Error('room_id_invalid');
  return `${ROOM_LINK_PREFIX}${id}`;
}

/** Extract only a Battle Lens room deep link (`battlelens://room/<roomid>`). */
export function parseRoomDeepLink(value: unknown): RoomInputResult {
  const parsed = parseRoomInput(value);
  if (!parsed.ok) return parsed;
  if (typeof value !== 'string' || !/^battlelens:/i.test(value.trim())) {
    return { ok: false, error: 'Room links must look like battlelens://room/<room-id>.' };
  }
  return parsed;
}

/**
 * Accept a plain room id (`lobby`, `monotype`, `battle-gen9monotype-123`), a Showdown room URL
 * (`https://play.pokemonshowdown.com/<roomid>`), or a Battle Lens room link
 * (`battlelens://room/<roomid>` / `battlelens://join/<roomid>`).
 */
export function parseRoomInput(value: unknown): RoomInputResult {
  if (typeof value !== 'string') return { ok: false, error: 'Enter a room ID or link.' };
  const trimmed = value.trim();
  if (!trimmed) return { ok: false, error: 'Enter a room ID or link.' };

  if (/^battlelens:/i.test(trimmed)) {
    const match = /^battlelens:\/\/(?:room|join)\/([^/?#]+)\/?$/i.exec(trimmed);
    if (!match) {
      return { ok: false, error: 'Room links must look like battlelens://room/<room-id>.' };
    }
    const roomId = normalizeRoomId(match[1]);
    if (!roomId) return { ok: false, error: 'That room link has an invalid room ID.' };
    return { ok: true, roomId };
  }

  if (/^[a-z][a-z0-9+.-]*:/i.test(trimmed)) {
    let url: URL;
    try {
      url = new URL(trimmed);
    } catch {
      return { ok: false, error: 'That room link could not be read.' };
    }
    const host = url.hostname.toLowerCase();
    if (
      url.protocol !== 'https:' ||
      (host !== 'play.pokemonshowdown.com' && host !== 'pokemonshowdown.com') ||
      url.username ||
      url.password ||
      url.search ||
      url.hash
    ) {
      return {
        ok: false,
        error: 'Use a Pokémon Showdown room link or battlelens://room/<room-id>.',
      };
    }
    const parts = url.pathname.split('/').filter(Boolean);
    if (parts.length !== 1) {
      return { ok: false, error: 'That link does not point to a single Showdown room.' };
    }
    const roomId = normalizeRoomId(parts[0]);
    if (!roomId) return { ok: false, error: 'That room link has an invalid room ID.' };
    return { ok: true, roomId };
  }

  const roomId = normalizeRoomId(trimmed);
  if (!roomId) {
    return {
      ok: false,
      error: 'Room IDs use letters, numbers, and hyphens (for example lobby).',
    };
  }
  return { ok: true, roomId };
}

function identityName(identity: string): string {
  return identity
    .replace(/^[^A-Za-z0-9]+/, '')
    .replace(/@!$/, '')
    .trim();
}

/** Parse an incoming Showdown room invite PM line (`|pm|SENDER|RECEIVER|/invite <roomid>`). */
export function parseRoomInviteLine(line: string, selfUsername: string): RoomInvite | null {
  if (typeof line !== 'string' || !line.startsWith('|pm|')) return null;
  const parts = line.split('|');
  if (parts.length < 5) return null;
  const selfId = showdownId(selfUsername);
  if (!selfId) return null;
  const fromIdentity = parts[2] ?? '';
  const toIdentity = parts[3] ?? '';
  if (showdownId(toIdentity) !== selfId) return null;
  const message = parts.slice(4).join('|').trim();
  const match = /^\/invite\s+(\S+)\s*$/i.exec(message);
  if (!match) return null;
  const roomId = normalizeRoomId(match[1]);
  if (!roomId) return null;
  const from = identityName(fromIdentity);
  if (!from || showdownId(from) === selfId) return null;
  return { id: `${showdownId(from)}:${roomId}`, from, roomId };
}

/** Split raw WebSocket text into room-scoped blocks (`>roomid` headers) and global lines. */
export function splitRoomBlocks(text: string): RoomBlock[] {
  if (typeof text !== 'string' || !text) return [];
  const blocks: RoomBlock[] = [];
  let current: RoomBlock = { roomId: null, lines: [] };
  for (const rawLine of text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')) {
    const line = rawLine.trimEnd();
    if (!line) continue;
    if (line.startsWith('>')) {
      if (current.roomId !== null || current.lines.length > 0) blocks.push(current);
      const marker = line.slice(1).trim().toLowerCase();
      current = { roomId: marker || null, lines: [] };
    } else {
      current.lines.push(line);
    }
  }
  if (current.roomId !== null || current.lines.length > 0) blocks.push(current);
  return blocks;
}

function htmlToPlainText(html: string): string {
  return html
    .replace(/<br\s*\/?>/gi, ' ')
    .replace(/<\/(?:p|div|li|h[1-6])>/gi, ' ')
    .replace(/<[^>]*>/g, '')
    .replace(/&nbsp;/gi, ' ')
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&#x27;/gi, "'")
    .replace(/\s+/g, ' ')
    .trim();
}

function createRoomState(roomId: string, status: JoinedRoomState['status']): JoinedRoomState {
  return {
    roomId,
    title: null,
    status,
    error: null,
    messages: [],
    users: [],
  };
}

function cloneSnapshot(snapshot: RoomsSnapshot): RoomsSnapshot {
  const rooms: Record<string, JoinedRoomState> = {};
  for (const [roomId, room] of Object.entries(snapshot.rooms)) {
    rooms[roomId] = {
      ...room,
      messages: room.messages.map((entry) => ({ ...entry })),
      users: [...room.users],
    };
  }
  return { invites: snapshot.invites.map((invite) => ({ ...invite })), rooms };
}

type RoomsListener = (snapshot: RoomsSnapshot) => void;

export class RoomsStore {
  private state: RoomsSnapshot = { invites: [], rooms: {} };
  private readonly listeners = new Set<RoomsListener>();
  private nextMessageId = 0;

  getState(): RoomsSnapshot {
    return cloneSnapshot(this.state);
  }

  subscribe(listener: RoomsListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  reset(): void {
    this.state = { invites: [], rooms: {} };
    this.nextMessageId = 0;
    this.notify();
  }

  dismissInvite(id: string): void {
    const next = this.state.invites.filter((invite) => invite.id !== id);
    if (next.length === this.state.invites.length) return;
    this.state = { ...this.state, invites: next };
    this.notify();
  }

  markRoomJoining(rawRoomId: string): void {
    const roomId = normalizeRoomId(rawRoomId);
    if (!roomId) return;
    const existing = this.state.rooms[roomId];
    const room: JoinedRoomState = {
      ...(existing ?? createRoomState(roomId, 'joining')),
      status: 'joining',
      error: null,
    };
    this.state = { ...this.state, rooms: { ...this.state.rooms, [roomId]: room } };
    this.notify();
  }

  markRoomError(rawRoomId: string, message: string): void {
    const roomId = normalizeRoomId(rawRoomId);
    if (!roomId) return;
    const existing = this.state.rooms[roomId] ?? createRoomState(roomId, 'error');
    const room: JoinedRoomState = {
      ...existing,
      status: 'error',
      error: message || 'Could not join the room.',
    };
    this.state = { ...this.state, rooms: { ...this.state.rooms, [roomId]: room } };
    this.notify();
  }

  removeRoom(rawRoomId: string): void {
    const roomId = normalizeRoomId(rawRoomId);
    if (!roomId || !(roomId in this.state.rooms)) return;
    const rooms = { ...this.state.rooms };
    delete rooms[roomId];
    this.state = { ...this.state, rooms };
    this.notify();
  }

  /**
   * Consume raw server text: parse incoming room invite PMs globally and update explicitly joined
   * chat rooms from their `>roomid` blocks. Never emits outgoing messages.
   */
  ingestServerText(text: string, selfUsername: string): void {
    if (typeof text !== 'string' || !text) return;
    const invites = [...this.state.invites];
    let invitesChanged = false;
    for (const rawLine of text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')) {
      const line = rawLine.trimEnd();
      if (!line.startsWith('|pm|')) continue;
      const invite = parseRoomInviteLine(line, selfUsername);
      if (!invite) continue;
      if (!invites.some((existing) => existing.id === invite.id)) {
        invites.push(invite);
        if (invites.length > MAX_ROOM_INVITES) invites.splice(0, invites.length - MAX_ROOM_INVITES);
        invitesChanged = true;
      }
    }

    const rooms = { ...this.state.rooms };
    let roomsChanged = false;
    for (const block of splitRoomBlocks(text)) {
      const roomId = block.roomId;
      if (!roomId) continue;
      const normalized = normalizeRoomId(roomId);
      if (!normalized) continue;
      const existing = rooms[normalized];
      const hasInit = block.lines.some((line) => line.startsWith('|init|'));
      const hasNoinit = block.lines.some((line) => line.startsWith('|noinit|'));
      if (!existing && !hasInit && !hasNoinit) continue;
      const isBattleRoom = normalized.startsWith('battle-');
      const room: JoinedRoomState = existing
        ? { ...existing, messages: [...existing.messages], users: [...existing.users] }
        : createRoomState(normalized, 'joining');
      let changed = false;
      for (const line of block.lines) {
        const parts = line.split('|');
        const cmd = parts[1] ?? '';
        if (cmd === 'init') {
          const type = parts[2] ?? '';
          if (type === 'chat' || type === 'battle') {
            if (room.status !== 'joined') changed = true;
            room.status = 'joined';
            room.error = null;
          }
          continue;
        }
        if (cmd === 'title') {
          const title = parts.slice(2).join('|').trim();
          if (title && title !== room.title) {
            room.title = title;
            changed = true;
          }
          continue;
        }
        if (cmd === 'users') {
          const raw = parts[2] ?? '';
          const comma = raw.indexOf(',');
          const list =
            comma >= 0
              ? raw
                  .slice(comma + 1)
                  .split(',')
                  .filter(Boolean)
              : [];
          if (list.join(',') !== room.users.join(',')) {
            room.users = list;
            changed = true;
          }
          continue;
        }
        if (cmd === 'noinit') {
          const kind = parts[2] ?? '';
          const message = parts.slice(3).join('|').trim();
          if (kind === 'rename') {
            const nextId = normalizeRoomId(parts[3]);
            const nextTitle = parts.slice(4).join('|').trim();
            if (nextId && nextId !== normalized) {
              delete rooms[normalized];
              const targetExisting = rooms[nextId];
              const target: JoinedRoomState = targetExisting
                ? {
                    ...targetExisting,
                    messages: [...targetExisting.messages],
                    users: [...targetExisting.users],
                  }
                : createRoomState(nextId, room.status);
              target.title = nextTitle || target.title;
              rooms[nextId] = target;
              roomsChanged = true;
              changed = false;
              break;
            }
          } else if (kind === 'joinfailed' || kind === 'nonexistent' || kind === 'namerequired') {
            room.status = 'error';
            room.error = message || 'Could not join the room.';
            changed = true;
          }
          continue;
        }
        if (cmd === 'deinit' || cmd === 'expire') {
          if (room.status !== 'left') changed = true;
          room.status = 'left';
          continue;
        }
        if (isBattleRoom) continue;
        if (cmd === 'c' || cmd === 'c:') {
          const timestamp = cmd === 'c:' ? (parts[2] ?? null) : null;
          const sender = (cmd === 'c:' ? (parts[3] ?? '') : (parts[2] ?? '')).trim();
          const message = cmd === 'c:' ? parts.slice(4).join('|') : parts.slice(3).join('|');
          if (!sender && !message) continue;
          room.messages.push({
            id: `room-msg-${this.nextMessageId++}`,
            kind: 'chat',
            sender,
            text: message,
            timestamp,
          });
          if (room.messages.length > MAX_ROOM_MESSAGES) {
            room.messages.splice(0, room.messages.length - MAX_ROOM_MESSAGES);
          }
          changed = true;
          continue;
        }
        if (cmd === 'raw' || cmd === 'html') {
          const textValue = htmlToPlainText(parts.slice(2).join('|'));
          if (!textValue || /^You joined\b/i.test(textValue)) continue;
          room.messages.push({
            id: `room-msg-${this.nextMessageId++}`,
            kind: 'system',
            sender: null,
            text: textValue,
            timestamp: null,
          });
          if (room.messages.length > MAX_ROOM_MESSAGES) {
            room.messages.splice(0, room.messages.length - MAX_ROOM_MESSAGES);
          }
          changed = true;
          continue;
        }
        if (cmd === 'message' || cmd === 'error' || cmd === 'bigerror') {
          const textValue = parts.slice(2).join('|').trim();
          if (!textValue) continue;
          room.messages.push({
            id: `room-msg-${this.nextMessageId++}`,
            kind: 'system',
            sender: null,
            text: textValue,
            timestamp: null,
          });
          if (room.messages.length > MAX_ROOM_MESSAGES) {
            room.messages.splice(0, room.messages.length - MAX_ROOM_MESSAGES);
          }
          changed = true;
        }
      }
      if (changed) {
        rooms[normalized] = room;
        roomsChanged = true;
      }
    }

    if (!invitesChanged && !roomsChanged) return;
    this.state = { invites, rooms };
    this.notify();
  }

  private notify(): void {
    const snapshot = this.getState();
    for (const listener of this.listeners) listener(snapshot);
  }
}
