// Protocol line normalization over @pkmn/protocol.
// Converts one raw battle line into a command + args + keyword arguments shape that the
// rule registry dispatches on, preserving the raw line untouched for generic fallback.

import { Protocol } from '@pkmn/protocol';

import type { LineData, SideId } from './types';

export interface ParsedIdent {
  sideId: SideId;
  slot: 'a' | 'b' | null;
  nickname: string;
  sideOnly: boolean;
}

/** Parse a battle ident such as `p2a: Gyarados` or `p1: Latias`. */
export function parseIdent(ident: string): ParsedIdent | null {
  const text = String(ident ?? '').trim();
  const match = /^(p[12])([a-z])?:\s*(.*)$/.exec(text);
  if (!match) return null;
  const sideId = match[1] as SideId;
  const slotRaw = match[2] ?? null;
  const slot = slotRaw === 'a' || slotRaw === 'b' ? slotRaw : null;
  return {
    sideId,
    slot,
    nickname: (match[3] ?? '').trim(),
    sideOnly: slotRaw === null,
  };
}

/** Parse a raw server line via @pkmn/protocol; never throws. */
export function parseLine(raw: string): LineData {
  const text = raw.replace(/\r$/, '');
  if (!text.startsWith('|')) {
    return { raw: text, cmd: '', args: [text], kw: {}, from: null, of: null };
  }
  try {
    const parsed = Protocol.parseBattleLine(text) as unknown as {
      args?: unknown[];
      kwArgs?: Record<string, unknown>;
    };
    const rawArgs = Array.isArray(parsed.args) ? parsed.args.map((a) => String(a ?? '')) : [];
    const cmd = rawArgs[0] ?? '';
    const kw = (parsed.kwArgs ?? {}) as Record<string, unknown>;
    const fromRaw = kw.from;
    const ofRaw = kw.of;
    const from = typeof fromRaw === 'string' && fromRaw.length > 0 ? fromRaw : null;
    const of = typeof ofRaw === 'string' && ofRaw.length > 0 ? ofRaw : null;
    return { raw: text, cmd, args: rawArgs.slice(1), kw, from, of };
  } catch {
    const parts = text.split('|');
    return {
      raw: text,
      cmd: parts[1] ?? '',
      args: parts.slice(2),
      kw: {},
      from: null,
      of: null,
    };
  }
}

/** Parse an HP condition like `50/100 brn` or `0 fnt`. */
export function parseHpCondition(condition: string): {
  hp: number;
  hpMax: number | null;
  status: string | null;
  fainted: boolean;
} {
  const text = String(condition ?? '').trim();
  const tokens = text.split(/\s+/);
  const first = tokens[0] ?? '';
  const statusToken = tokens[1] ?? null;
  const fainted = statusToken === 'fnt' || first === '0';
  const slash = first.indexOf('/');
  let hp = 0;
  let hpMax: number | null = null;
  if (slash >= 0) {
    const left = Number.parseInt(first.slice(0, slash), 10);
    const right = Number.parseInt(first.slice(slash + 1), 10);
    hp = Number.isFinite(left) ? left : 0;
    hpMax = Number.isFinite(right) && right > 0 ? right : null;
  } else if (first === '0') {
    hp = 0;
  }
  const status =
    statusToken && statusToken !== 'fnt' && /^[a-z]{3}$/.test(statusToken) ? statusToken : null;
  return { hp: fainted ? 0 : hp, hpMax, status, fainted };
}

export function statusFromCondition(condition: string): string | null {
  const tokens = String(condition ?? '')
    .trim()
    .split(/\s+/);
  const token = tokens[1] ?? null;
  return token && /^[a-z]{3}$/.test(token) && token !== 'fnt' ? token : null;
}

export function parseEffectPrefix(effect: string | null): {
  kind: 'move' | 'item' | 'ability' | 'none';
  name: string;
} {
  if (!effect) return { kind: 'none', name: '' };
  const text = effect.trim();
  if (/^move:\s*/i.test(text)) return { kind: 'move', name: text.replace(/^move:\s*/i, '').trim() };
  if (/^item:\s*/i.test(text)) return { kind: 'item', name: text.replace(/^item:\s*/i, '').trim() };
  if (/^ability:\s*/i.test(text)) {
    return { kind: 'ability', name: text.replace(/^ability:\s*/i, '').trim() };
  }
  return { kind: 'none', name: text };
}

/** Extract the effect name from an `-activate`/`-block` argument like `move: Protect`. */
export function effectArgName(arg: string | undefined): { kind: string; name: string } {
  const text = String(arg ?? '').trim();
  const match = /^(move|item|ability):\s*(.*)$/i.exec(text);
  if (!match) return { kind: '', name: text };
  return { kind: match[1]!.toLowerCase(), name: (match[2] ?? '').trim() };
}
