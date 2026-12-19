import { describe, expect, it } from 'vitest';

import {
  MAX_RECENT_PLAYERS,
  RECENT_PLAYERS_PATH,
  RecentPlayersStore,
  createRecentPlayersStore,
  sanitizeRecentPlayers,
  type RecentPlayersStorage,
} from '../../app/src/state/recent-players';

function memoryStorage(initial: string | null = null): RecentPlayersStorage & {
  files: Map<string, string>;
  writes: string[];
} {
  const files = new Map<string, string>();
  if (initial !== null) files.set(RECENT_PLAYERS_PATH, initial);
  const writes: string[] = [];
  return {
    files,
    writes,
    async read(path) {
      return files.get(path) ?? null;
    },
    async write(path, contents) {
      writes.push(path);
      files.set(path, contents);
    },
  };
}

describe('recent opponents persistence', () => {
  it('sanitizes stored lists: validates ids, drops duplicates/extras, trims names, and caps size', () => {
    expect(
      sanitizeRecentPlayers({
        players: [
          { userId: 'Alice', name: ' Alice ', profile: { team: ['Gyarados'] } },
          { userId: 'alice', name: 'Duplicate' },
          { userId: '', name: 'Nobody' },
          { userId: 'carol', name: 'C\narol', favorite: true },
          { userId: 'dave', name: '', favorite: 'yes' },
        ],
      }),
    ).toEqual([
      { userId: 'carol', name: 'C arol', favorite: true },
      { userId: 'alice', name: 'Alice', favorite: false },
      { userId: 'dave', name: 'dave', favorite: false },
    ]);
    expect(sanitizeRecentPlayers([{ userId: 'bob', name: 'Bob', favorite: true }])).toEqual([
      { userId: 'bob', name: 'Bob', favorite: true },
    ]);
    expect(sanitizeRecentPlayers(null)).toEqual([]);
    expect(sanitizeRecentPlayers('bad')).toEqual([]);

    const many = Array.from({ length: 30 }, (_, index) => ({
      userId: `user${index}`,
      name: `User ${index}`,
    }));
    expect(sanitizeRecentPlayers(many)).toHaveLength(MAX_RECENT_PLAYERS);
  });

  it('loads persisted players and survives corrupt storage', async () => {
    const storage = memoryStorage(
      JSON.stringify({ players: [{ userId: 'Alice', name: 'Alice' }] }),
    );
    const store = createRecentPlayersStore(storage);
    await expect(store.load()).resolves.toEqual([
      { userId: 'alice', name: 'Alice', favorite: false },
    ]);

    const corrupt = createRecentPlayersStore(memoryStorage('{not json'));
    await expect(corrupt.load()).resolves.toEqual([]);

    const failing: RecentPlayersStorage = {
      async read() {
        throw new Error('disk unavailable');
      },
      async write() {},
    };
    const fallback = new RecentPlayersStore(failing);
    await expect(fallback.load()).resolves.toEqual([]);
  });

  it('records players newest-first, updates display names, removes, clears, and persists', async () => {
    const storage = memoryStorage();
    const store = createRecentPlayersStore(storage);
    const snapshots: number[] = [];
    store.subscribe((players) => snapshots.push(players.length));

    await store.record('Alice', 'Alice');
    await store.record('Bob', 'Bob');
    await store.record('Carol', 'Carol');
    expect(store.get().map((player) => player.userId)).toEqual(['carol', 'bob', 'alice']);
    // Re-interacting with Alice moves her to the front without duplicating her.
    await store.record('alice', 'Alice');
    expect(store.get().map((player) => player.userId)).toEqual(['alice', 'carol', 'bob']);
    // Recording the same top entry is a no-op.
    await store.record('alice', 'Alice');
    expect(snapshots).toEqual([1, 2, 3, 3]);

    await store.record('alice', 'AliceRenamed');
    expect(store.get()[0]).toEqual({ userId: 'alice', name: 'AliceRenamed', favorite: false });
    await store.record('', 'nobody');
    expect(store.get()).toHaveLength(3);

    const persisted = JSON.parse(storage.files.get(RECENT_PLAYERS_PATH)!) as {
      players: Array<{ userId: string; name: string; favorite: boolean }>;
    };
    expect(persisted.players).toEqual([
      { userId: 'alice', name: 'AliceRenamed', favorite: false },
      { userId: 'carol', name: 'Carol', favorite: false },
      { userId: 'bob', name: 'Bob', favorite: false },
    ]);
    expect(JSON.stringify(persisted)).not.toMatch(/profile|scouting|notes|history/i);

    await store.remove('Carol');
    expect(store.get().map((player) => player.userId)).toEqual(['alice', 'bob']);
    await store.remove('missing');
    expect(store.get()).toHaveLength(2);
    await store.clear();
    expect(store.get()).toEqual([]);

    // Persisted data reloads in another store instance.
    const reloaded = createRecentPlayersStore(storage);
    await store.record('Dave', 'Dave');
    await reloaded.load();
    expect(reloaded.get()).toEqual([{ userId: 'dave', name: 'Dave', favorite: false }]);
  });

  it('stores favorites, pins them first, preserves them across updates, and evicts non-favorites first', async () => {
    const storage = memoryStorage();
    const store = createRecentPlayersStore(storage);
    await store.record('Alice', 'Alice');
    await store.record('Bob', 'Bob');
    await store.record('Carol', 'Carol');

    await store.setFavorite('bob', true);
    expect(store.get()).toEqual([
      { userId: 'bob', name: 'Bob', favorite: true },
      { userId: 'carol', name: 'Carol', favorite: false },
      { userId: 'alice', name: 'Alice', favorite: false },
    ]);
    const persisted = JSON.parse(storage.files.get(RECENT_PLAYERS_PATH)!) as {
      players: Array<{ userId: string; name: string; favorite: boolean }>;
    };
    expect(persisted.players).toEqual([
      { userId: 'bob', name: 'Bob', favorite: true },
      { userId: 'carol', name: 'Carol', favorite: false },
      { userId: 'alice', name: 'Alice', favorite: false },
    ]);
    expect(JSON.stringify(persisted)).not.toMatch(/profile|scouting|notes|history/i);

    // Recording a favorite renames/moves it while keeping it pinned in the favorites group.
    await store.record('alice', 'Alice');
    expect(store.get().map((player) => player.userId)).toEqual(['bob', 'alice', 'carol']);
    await store.record('bob', 'Bobby');
    expect(store.get()[0]).toEqual({ userId: 'bob', name: 'Bobby', favorite: true });

    // Unfavoriting returns the entry to the recency group.
    await store.setFavorite('bob', false);
    expect(store.get().map((player) => [player.userId, player.favorite])).toEqual([
      ['bob', false],
      ['alice', false],
      ['carol', false],
    ]);

    const writesBeforeUnknown = storage.writes.length;
    await store.setFavorite('missing', true);
    expect(storage.writes.length).toBe(writesBeforeUnknown);

    // Fill to the cap, favorite the oldest entry, then add a new one: the favorite survives.
    for (let index = 0; index < 20; index += 1) {
      await store.record(`user${index}`, `User ${index}`);
    }
    expect(store.get()).toHaveLength(MAX_RECENT_PLAYERS);
    await store.setFavorite('user0', true);
    await store.record('user20', 'User 20');
    expect(store.get()).toHaveLength(MAX_RECENT_PLAYERS);
    expect(store.get()[0]).toEqual({ userId: 'user0', name: 'User 0', favorite: true });
    expect(store.get().some((player) => player.userId === 'user20')).toBe(true);
    expect(store.get().some((player) => player.userId === 'user1')).toBe(false);
  });

  it('keeps only the newest 20 players and rejects storage paths outside app data', async () => {
    const storage = memoryStorage();
    const store = createRecentPlayersStore(storage);
    for (let index = 0; index < 25; index += 1) {
      await store.record(`user${index}`, `User ${index}`);
    }
    expect(store.get()).toHaveLength(MAX_RECENT_PLAYERS);
    expect(store.get()[0]?.userId).toBe('user24');
    expect(store.get().some((player) => player.userId === 'user0')).toBe(false);

    expect(() => createRecentPlayersStore(storage, '../recent.json')).toThrow();
  });
});
