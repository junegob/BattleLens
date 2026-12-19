// Friend challenge state from Showdown's `|updatechallenges|` JSON (PROTOCOL.md / older servers)
// and PM `/challenge ...` messages (current server `Ladders.challenges.update`). No automated
// actions are emitted; every outgoing challenge message is triggered by an explicit user gesture.

import { showdownId } from './rooms';

export const CHALLENGE_LINK_PREFIX = 'battlelens://challenge/';
const CHALLENGE_USERNAME_PATTERN = /^[A-Za-z0-9][A-Za-z0-9_-]{0,19}$/;

export type ChallengeLinkResult = { ok: true; username: string } | { ok: false; error: string };

/** Build the one-click Battle Lens challenge link for a Showdown username. */
export function buildChallengeShareLink(username: string): string {
  const target = typeof username === 'string' ? username.trim() : '';
  if (!CHALLENGE_USERNAME_PATTERN.test(target)) throw new Error('username_invalid');
  return `${CHALLENGE_LINK_PREFIX}${target}`;
}

/** Parse a Battle Lens challenge deep link (`battlelens://challenge/<username>`) locally. */
export function parseChallengeDeepLink(value: unknown): ChallengeLinkResult {
  if (typeof value !== 'string') {
    return { ok: false, error: 'Enter a Battle Lens challenge link.' };
  }
  const match = /^battlelens:\/\/challenge\/([^/?#]+)\/?$/i.exec(value.trim());
  if (!match) {
    return {
      ok: false,
      error: 'Challenge links must look like battlelens://challenge/<username>.',
    };
  }
  const username = match[1] ?? '';
  if (!CHALLENGE_USERNAME_PATTERN.test(username)) {
    return { ok: false, error: 'That challenge link has an invalid Showdown username.' };
  }
  return { ok: true, username };
}

export interface IncomingChallenge {
  from: string;
  fromName: string;
  format: string;
}

export interface OutgoingChallenge {
  to: string;
  toName: string;
  format: string;
}

export interface ChallengesSnapshot {
  incoming: IncomingChallenge[];
  outgoing: OutgoingChallenge | null;
}

export interface ParsedUpdateChallenges {
  incoming: IncomingChallenge[];
  outgoing: OutgoingChallenge | null;
}

export interface ParsedChallengePm {
  direction: 'incoming' | 'outgoing';
  userId: string;
  displayName: string;
  format: string | null;
  cleared: boolean;
}

function identityName(identity: string): string {
  return identity
    .replace(/^[^A-Za-z0-9]+/, '')
    .replace(/@!$/, '')
    .trim();
}

function normalizeChallengeFormat(value: unknown): string {
  return typeof value === 'string' ? value.trim().toLowerCase() : '';
}

/** Parse a legacy/documented global `|updatechallenges|JSON` line. */
export function parseUpdateChallengesLine(line: string): ParsedUpdateChallenges | null {
  if (typeof line !== 'string' || !line.startsWith('|updatechallenges|')) return null;
  const payload = line.slice('|updatechallenges|'.length).trim();
  if (!payload) return null;
  let data: unknown;
  try {
    data = JSON.parse(payload);
  } catch {
    return null;
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) return null;
  const record = data as Record<string, unknown>;
  const incoming: IncomingChallenge[] = [];
  const from = record.challengesFrom;
  if (from && typeof from === 'object' && !Array.isArray(from)) {
    for (const [rawId, rawFormat] of Object.entries(from as Record<string, unknown>)) {
      const format = normalizeChallengeFormat(rawFormat);
      const id = showdownId(rawId);
      if (!id || !format) continue;
      incoming.push({ from: id, fromName: rawId, format });
    }
  }
  let outgoing: OutgoingChallenge | null = null;
  const to = record.challengeTo;
  if (to && typeof to === 'object' && !Array.isArray(to)) {
    const target = to as Record<string, unknown>;
    const id = showdownId(target.to);
    const format = normalizeChallengeFormat(target.format);
    if (id && format) {
      outgoing = {
        to: id,
        toName: typeof target.to === 'string' ? target.to : id,
        format,
      };
    }
  }
  return { incoming, outgoing };
}

/**
 * Parse a PM-based challenge update from current Showdown:
 * `|pm|SENDER|RECEIVER|/challenge FORMAT|TEAMFORMAT|MESSAGE|ACCEPT|REJECT`
 * or `/challenge` (no format) when a challenge is cancelled, rejected, or resolved.
 */
export function parseChallengePmLine(line: string, selfUsername: string): ParsedChallengePm | null {
  if (typeof line !== 'string' || !line.startsWith('|pm|')) return null;
  const parts = line.split('|');
  if (parts.length < 5) return null;
  const selfId = showdownId(selfUsername);
  if (!selfId) return null;
  const senderIdentity = parts[2] ?? '';
  const receiverIdentity = parts[3] ?? '';
  const message = parts.slice(4).join('|');
  if (message !== '/challenge' && !message.startsWith('/challenge ')) return null;
  const senderId = showdownId(senderIdentity);
  const receiverId = showdownId(receiverIdentity);
  let direction: 'incoming' | 'outgoing';
  let userId: string;
  let displayName: string;
  if (senderId === selfId && receiverId && receiverId !== selfId) {
    direction = 'outgoing';
    userId = receiverId;
    displayName = identityName(receiverIdentity) || receiverId;
  } else if (receiverId === selfId && senderId && senderId !== selfId) {
    direction = 'incoming';
    userId = senderId;
    displayName = identityName(senderIdentity) || senderId;
  } else {
    return null;
  }
  const payload = message === '/challenge' ? '' : message.slice('/challenge '.length).trim();
  if (!payload) {
    return { direction, userId, displayName, format: null, cleared: true };
  }
  const formatPart = payload.split('|')[0]?.trim().toLowerCase() ?? '';
  if (!formatPart) {
    return { direction, userId, displayName, format: null, cleared: true };
  }
  return { direction, userId, displayName, format: formatPart, cleared: false };
}

function sameSnapshot(a: ChallengesSnapshot, b: ChallengesSnapshot): boolean {
  if (a.outgoing?.to !== b.outgoing?.to) return false;
  if (a.outgoing?.format !== b.outgoing?.format) return false;
  if (a.outgoing?.toName !== b.outgoing?.toName) return false;
  if (a.incoming.length !== b.incoming.length) return false;
  for (let index = 0; index < a.incoming.length; index += 1) {
    const left = a.incoming[index]!;
    const right = b.incoming[index]!;
    if (
      left.from !== right.from ||
      left.fromName !== right.fromName ||
      left.format !== right.format
    ) {
      return false;
    }
  }
  return true;
}

type ChallengesListener = (snapshot: ChallengesSnapshot) => void;

export class ChallengesStore {
  private state: ChallengesSnapshot = { incoming: [], outgoing: null };
  private readonly names = new Map<string, string>();
  private readonly listeners = new Set<ChallengesListener>();

  getState(): ChallengesSnapshot {
    return {
      incoming: this.state.incoming.map((challenge) => ({ ...challenge })),
      outgoing: this.state.outgoing ? { ...this.state.outgoing } : null,
    };
  }

  subscribe(listener: ChallengesListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  reset(): void {
    this.names.clear();
    if (this.state.incoming.length === 0 && this.state.outgoing === null) return;
    this.state = { incoming: [], outgoing: null };
    this.notify();
  }

  /** Consume raw server text: updates challenge direction/format from JSON or PM messages. */
  ingestServerText(text: string, selfUsername: string): void {
    if (typeof text !== 'string' || !text) return;
    let next: ChallengesSnapshot = {
      incoming: this.state.incoming.map((challenge) => ({ ...challenge })),
      outgoing: this.state.outgoing ? { ...this.state.outgoing } : null,
    };
    let sawUpdate = false;
    for (const rawLine of text.replace(/\r\n/g, '\n').replace(/\r/g, '\n').split('\n')) {
      const line = rawLine.trimEnd();
      if (!line) continue;
      if (line.startsWith('|updatechallenges|')) {
        const parsed = parseUpdateChallengesLine(line);
        if (!parsed) continue;
        sawUpdate = true;
        next = {
          incoming: parsed.incoming.map((challenge) => ({
            ...challenge,
            fromName: this.names.get(challenge.from) ?? challenge.fromName,
          })),
          outgoing: parsed.outgoing
            ? {
                ...parsed.outgoing,
                toName: this.names.get(parsed.outgoing.to) ?? parsed.outgoing.toName,
              }
            : null,
        };
        continue;
      }
      const pm = parseChallengePmLine(line, selfUsername);
      if (!pm) continue;
      this.names.set(pm.userId, pm.displayName);
      sawUpdate = true;
      if (pm.cleared) {
        next.incoming = next.incoming.filter((challenge) => challenge.from !== pm.userId);
        if (next.outgoing?.to === pm.userId) next.outgoing = null;
        continue;
      }
      const format = pm.format!;
      if (pm.direction === 'outgoing') {
        next.outgoing = { to: pm.userId, toName: pm.displayName, format };
      } else {
        next.incoming = [
          ...next.incoming.filter((challenge) => challenge.from !== pm.userId),
          { from: pm.userId, fromName: pm.displayName, format },
        ];
      }
    }
    if (!sawUpdate || sameSnapshot(this.state, next)) return;
    this.state = next;
    this.notify();
  }

  private notify(): void {
    for (const listener of this.listeners) listener(this.getState());
  }
}
