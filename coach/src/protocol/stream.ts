// Server stream splitting and format-list extraction via @pkmn/protocol.

import { Protocol } from '@pkmn/protocol';

export interface ServerMessage {
  roomid: string;
  /** Exact raw message line as received from the server. */
  raw: string;
  /** Arguments parsed by @pkmn/protocol. */
  args: readonly string[] | null;
  /** True when @pkmn/protocol recognizes the message type. */
  known: boolean;
}

export interface RoomStream {
  roomid: string;
  messages: ServerMessage[];
}

/**
 * Split a multi-room Showdown `>` stream into room/battle message arrays.
 * Raw lines (including unknown messages) are preserved untouched.
 */
export function splitServerStream(stream: string): RoomStream[] {
  const lines = stream.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n');
  const blocks: Array<{ roomid: string; lines: string[] }> = [];
  let current: { roomid: string; lines: string[] } | null = null;

  for (const line of lines) {
    if (line === '') continue;
    if (line.startsWith('>')) {
      current = { roomid: line.slice(1).trim(), lines: [] };
      blocks.push(current);
      continue;
    }
    if (!current) {
      current = { roomid: '', lines: [] };
      blocks.push(current);
    }
    current.lines.push(line);
  }

  const byRoom = new Map<string, RoomStream>();
  for (const block of blocks) {
    let room = byRoom.get(block.roomid);
    if (!room) {
      room = { roomid: block.roomid, messages: [] };
      byRoom.set(block.roomid, room);
    }
    const chunk = `${block.roomid ? `>${block.roomid}\n` : ''}${block.lines.join('\n')}`;
    const parsed = [...Protocol.parse(chunk)];
    block.lines.forEach((rawLine, index) => {
      const entry = parsed[index];
      const args = (entry?.args ?? Protocol.parseLine(rawLine)) as readonly string[] | null;
      const normArgs = Array.isArray(args) ? (args as string[]) : null;
      const known =
        !!normArgs && (normArgs[0] === '' || Protocol.key(normArgs as never) !== undefined);
      room!.messages.push({ roomid: block.roomid, raw: rawLine, args: normArgs, known });
    });
  }

  return [...byRoom.values()];
}

/** Normalize a format display name to the protocol format id (for example `[Gen 9] Monotype` -> `gen9monotype`). */
export function normalizeFormatId(formatName: string): string {
  return formatName.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Extract advertised format ids from the payload of a server `|formats|` message.
 * The payload is a `|`-separated list of format names, optional comma suffixes handling
 * legacy flags, and section markers (`,\d+` followed by a section title).
 */
export function parseFormatsList(formatsList: string): string[] {
  const tokens = formatsList.split('|');
  const ids: string[] = [];
  const seen = new Set<string>();
  let expectSectionTitle = false;

  for (const rawToken of tokens) {
    const entry = rawToken.trim();
    if (expectSectionTitle) {
      expectSectionTitle = false;
      continue;
    }
    if (entry === '') {
      expectSectionTitle = true;
      continue;
    }
    if (entry === ',LL' || entry === ',ll') {
      continue;
    }
    if (entry.startsWith(',') && !Number.isNaN(Number(entry.slice(1))) && entry.slice(1) !== '') {
      expectSectionTitle = true;
      continue;
    }

    let name = entry;
    const lastComma = name.lastIndexOf(',');
    if (lastComma >= 0) {
      const code = Number.parseInt(name.slice(lastComma + 1), 16);
      if (!Number.isNaN(code)) {
        name = name.slice(0, lastComma);
      } else if (name.endsWith(',#')) {
        name = name.slice(0, -2);
      } else if (name.endsWith(',,')) {
        name = name.slice(0, -2);
      } else if (name.endsWith(',')) {
        name = name.slice(0, -1);
      }
    }
    const id = normalizeFormatId(name);
    if (id && !seen.has(id)) {
      seen.add(id);
      ids.push(id);
    }
  }
  return ids;
}

export type FormatExtractionSource = string | RoomStream[] | ServerMessage[];

function collectFormatMessages(source: FormatExtractionSource): ServerMessage[] {
  if (typeof source === 'string') {
    return splitServerStream(source).flatMap((room) => room.messages);
  }
  const flat = Array.isArray(source) ? source : [];
  if (flat.length === 0) return [];
  if ('messages' in flat[0]!) {
    return (flat as RoomStream[]).flatMap((room) => room.messages);
  }
  return flat as ServerMessage[];
}

/** Extract normalized format ids advertised by the server via its raw `|formats|` message. */
export function extractAdvertisedFormatIds(source: FormatExtractionSource): string[] {
  const ids: string[] = [];
  const seen = new Set<string>();
  for (const message of collectFormatMessages(source)) {
    if (!message.raw.startsWith('|formats|')) continue;
    const payload = message.args?.[1] ?? message.raw.slice('|formats|'.length);
    for (const id of parseFormatsList(String(payload))) {
      if (!seen.has(id)) {
        seen.add(id);
        ids.push(id);
      }
    }
  }
  return ids;
}

export function isFormatAdvertised(source: FormatExtractionSource, formatId: string): boolean {
  const wanted = normalizeFormatId(formatId);
  return extractAdvertisedFormatIds(source).includes(wanted);
}
