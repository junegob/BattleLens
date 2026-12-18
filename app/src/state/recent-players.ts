// Locally stored recent friend-challenge players (display name + Showdown user id only).
// Populated only from explicit challenge state updates; never includes battle history, notes,
// opponent profiles, or scouting data. No timers and no network requests.

import { assertConfinedStoragePath, storageRead, storageWrite } from '../net/ipc';
import { showdownId } from './rooms';

export const RECENT_PLAYERS_PATH = 'recent-players.json';
export const MAX_RECENT_PLAYERS = 20;

export interface RecentPlayer {
  userId: string;
  name: string;
}

export interface RecentPlayersStorage {
  read(path: string): Promise<string | null>;
  write(path: string, contents: string): Promise<void>;
}

const defaultStorage: RecentPlayersStorage = {
  read: (path) => storageRead(path),
  write: (path, contents) => storageWrite(path, contents),
};

function cleanName(value: unknown): string {
  if (typeof value !== 'string') return '';
  return value
    .replace(/[\r\n]+/g, ' ')
    .replaceAll('\u0000', ' ')
    .trim()
    .slice(0, 32);
}

/** Accept either the persisted `{ players: [...] }` shape or a bare array. */
export function sanitizeRecentPlayers(value: unknown): RecentPlayer[] {
  const rawList = Array.isArray(value)
    ? value
    : value && typeof value === 'object' && Array.isArray((value as { players?: unknown }).players)
      ? ((value as { players?: unknown[] }).players ?? [])
      : [];
  const players: RecentPlayer[] = [];
  const seen = new Set<string>();
  for (const entry of rawList) {
    if (!entry || typeof entry !== 'object') continue;
    const record = entry as { userId?: unknown; name?: unknown };
    const userId = showdownId(record.userId);
    if (!userId || seen.has(userId)) continue;
    const name = cleanName(record.name) || userId;
    seen.add(userId);
    players.push({ userId, name });
    if (players.length >= MAX_RECENT_PLAYERS) break;
  }
  return players;
}

type RecentPlayersListener = (players: RecentPlayer[]) => void;

export class RecentPlayersStore {
  private players: RecentPlayer[] = [];
  private readonly listeners = new Set<RecentPlayersListener>();
  private readonly storage: RecentPlayersStorage;
  private readonly path: string;
  private writeChain: Promise<void> = Promise.resolve();

  constructor(storage: RecentPlayersStorage = defaultStorage, path: string = RECENT_PLAYERS_PATH) {
    this.storage = storage;
    this.path = assertConfinedStoragePath(path);
  }

  get(): RecentPlayer[] {
    return this.players.map((player) => ({ ...player }));
  }

  subscribe(listener: RecentPlayersListener): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  async load(): Promise<RecentPlayer[]> {
    let parsed: unknown = null;
    try {
      const text = await this.storage.read(this.path);
      if (text) parsed = JSON.parse(text);
    } catch {
      parsed = null;
    }
    this.players = sanitizeRecentPlayers(parsed);
    this.notify();
    return this.get();
  }

  /** Record a recent challenge partner, moving an existing entry to the front. */
  async record(userIdOrName: string, displayName?: string): Promise<RecentPlayer[]> {
    const userId = showdownId(userIdOrName);
    if (!userId) return this.get();
    const fallback = typeof userIdOrName === 'string' ? userIdOrName : '';
    const name = cleanName(displayName) || cleanName(fallback) || userId;
    const first = this.players[0];
    if (first && first.userId === userId && first.name === name) {
      return this.get();
    }
    this.players = [
      { userId, name },
      ...this.players.filter((player) => player.userId !== userId),
    ].slice(0, MAX_RECENT_PLAYERS);
    this.notify();
    await this.persist();
    return this.get();
  }

  async remove(userIdOrName: string): Promise<RecentPlayer[]> {
    const userId = showdownId(userIdOrName);
    if (!userId) return this.get();
    const next = this.players.filter((player) => player.userId !== userId);
    if (next.length === this.players.length) return this.get();
    this.players = next;
    this.notify();
    await this.persist();
    return this.get();
  }

  async clear(): Promise<void> {
    if (this.players.length === 0) return;
    this.players = [];
    this.notify();
    await this.persist();
  }

  private persist(): Promise<void> {
    const payload = JSON.stringify({ players: this.players }, null, 2);
    const write = this.writeChain
      .catch(() => {})
      .then(() => this.storage.write(this.path, payload));
    this.writeChain = write.catch(() => {});
    return this.writeChain;
  }

  private notify(): void {
    const snapshot = this.get();
    for (const listener of this.listeners) listener(snapshot);
  }
}

export function createRecentPlayersStore(
  storage: RecentPlayersStorage = defaultStorage,
  path: string = RECENT_PLAYERS_PATH,
): RecentPlayersStore {
  return new RecentPlayersStore(storage, path);
}
