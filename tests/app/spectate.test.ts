import { describe, expect, it } from 'vitest';

import {
  SPECTATE_ROOMLIST_PREFIX,
  SpectateStore,
  parseSpectateRoomListLine,
} from '../../app/src/state/spectate';

describe('spectate roomlist query parsing', () => {
  it('parses battle rooms with players, format, and rating/tournament metadata', () => {
    const line =
      SPECTATE_ROOMLIST_PREFIX +
      JSON.stringify({
        rooms: {
          'battle-gen9monotype-12345': { p1: 'Alice', p2: 'Bob', minElo: 1500 },
          'battle-gen9ou-67890': { p1: 'Carol', p2: 'Dave', minElo: 'tour' },
          'battle-gen9randombattle-1': { p1: 'Eve', p2: 'Frank' },
          'not-a-battle': { p1: 'Ignored', p2: 'Room' },
          'battle-gen9uu-2': { p1: 'OnlyOne', p2: '' },
          'battle-gen9ru-3': { p1: 7, p2: 'BadType' },
        },
      });
    expect(parseSpectateRoomListLine(line)).toEqual([
      {
        id: 'battle-gen9monotype-12345',
        format: 'gen9monotype',
        p1: 'Alice',
        p2: 'Bob',
        minElo: 1500,
      },
      { id: 'battle-gen9ou-67890', format: 'gen9ou', p1: 'Carol', p2: 'Dave', minElo: 'tour' },
      {
        id: 'battle-gen9randombattle-1',
        format: 'gen9randombattle',
        p1: 'Eve',
        p2: 'Frank',
        minElo: null,
      },
    ]);
    expect(parseSpectateRoomListLine(`${SPECTATE_ROOMLIST_PREFIX}{"rooms":{}}`)).toEqual([]);
  });

  it('ignores non-roomlist lines and rejects malformed or null payloads', () => {
    expect(parseSpectateRoomListLine('|formats|x')).toBeNull();
    expect(parseSpectateRoomListLine(`${SPECTATE_ROOMLIST_PREFIX}not-json`)).toBeNull();
    expect(parseSpectateRoomListLine(`${SPECTATE_ROOMLIST_PREFIX}null`)).toBeNull();
    expect(parseSpectateRoomListLine(`${SPECTATE_ROOMLIST_PREFIX}{"rooms":[]}`)).toBeNull();
    expect(parseSpectateRoomListLine(`${SPECTATE_ROOMLIST_PREFIX}{"rooms":null}`)).toBeNull();
    expect(parseSpectateRoomListLine(SPECTATE_ROOMLIST_PREFIX)).toBeNull();
  });
});

describe('SpectateStore', () => {
  it('tracks loading, battle list responses, malformed responses, joining state, and reset', () => {
    const store = new SpectateStore();
    const snapshots: Array<{ loading: boolean; count: number | null }> = [];
    store.subscribe((snapshot) =>
      snapshots.push({ loading: snapshot.loading, count: snapshot.battles?.length ?? null }),
    );
    expect(store.getState()).toEqual({
      battles: null,
      loading: false,
      error: null,
      joiningRoomId: null,
    });

    store.beginLoad();
    expect(store.getState()).toMatchObject({ loading: true, error: null });

    store.ingestServerText(
      `>lobby\n|queryresponse|roomlist|${JSON.stringify({
        rooms: { 'battle-gen9monotype-1': { p1: 'Alice', p2: 'Bob', minElo: 1200 } },
      })}`,
    );
    expect(store.getState()).toEqual({
      battles: [
        {
          id: 'battle-gen9monotype-1',
          format: 'gen9monotype',
          p1: 'Alice',
          p2: 'Bob',
          minElo: 1200,
        },
      ],
      loading: false,
      error: null,
      joiningRoomId: null,
    });
    expect(snapshots).toEqual([
      { loading: true, count: null },
      { loading: false, count: 1 },
    ]);

    store.setJoining('battle-gen9monotype-1');
    expect(store.getState().joiningRoomId).toBe('battle-gen9monotype-1');
    store.cancelPending();
    expect(store.getState().joiningRoomId).toBeNull();

    store.beginLoad();
    store.ingestServerText(`${SPECTATE_ROOMLIST_PREFIX}null`);
    expect(store.getState()).toMatchObject({
      loading: false,
      error: 'Could not load the active battle list.',
    });
    store.setError('Blocked');
    expect(store.getState().error).toBe('Blocked');
    store.setError(null);
    expect(store.getState().error).toBeNull();

    store.reset();
    expect(store.getState()).toEqual({
      battles: null,
      loading: false,
      error: null,
      joiningRoomId: null,
    });
  });

  it('returns independent snapshots so callers cannot mutate stored battle rows', () => {
    const store = new SpectateStore();
    store.ingestServerText(
      `${SPECTATE_ROOMLIST_PREFIX}${JSON.stringify({
        rooms: { 'battle-gen9ou-1': { p1: 'Alice', p2: 'Bob' } },
      })}`,
    );
    const snapshot = store.getState();
    snapshot.battles![0]!.p1 = 'Mutated';
    snapshot.battles!.push({
      id: 'battle-gen9ou-2',
      format: 'gen9ou',
      p1: 'X',
      p2: 'Y',
      minElo: null,
    });
    expect(store.getState().battles).toEqual([
      { id: 'battle-gen9ou-1', format: 'gen9ou', p1: 'Alice', p2: 'Bob', minElo: null },
    ]);
  });
});
