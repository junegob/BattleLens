import { describe, expect, it } from 'vitest';

import {
  RoomsStore,
  buildRoomShareLink,
  groupchatRoomIdFor,
  normalizeRoomId,
  parseRoomDeepLink,
  parseRoomInput,
  parseRoomInviteLine,
  showdownId,
  splitRoomBlocks,
} from '../../app/src/state/rooms';

describe('room IDs, links, and invite parsing', () => {
  it('accepts room IDs, Showdown room URLs, and battlelens:// room links', () => {
    expect(normalizeRoomId(' Lobby ')).toBe('lobby');
    expect(normalizeRoomId('battle-gen9monotype-2728971546')).toBe(
      'battle-gen9monotype-2728971546',
    );
    expect(normalizeRoomId('groupchat-friends-1')).toBe('groupchat-friends-1');
    expect(normalizeRoomId('bad room')).toBeNull();
    expect(normalizeRoomId('bad/room')).toBeNull();
    expect(normalizeRoomId('')).toBeNull();
    expect(normalizeRoomId('-leading')).toBeNull();

    expect(parseRoomInput('lobby')).toEqual({ ok: true, roomId: 'lobby' });
    expect(parseRoomInput('  Monotype  ')).toEqual({ ok: true, roomId: 'monotype' });
    expect(parseRoomInput('battlelens://room/Lobby')).toEqual({ ok: true, roomId: 'lobby' });
    expect(parseRoomInput('battlelens://room/lobby/')).toEqual({ ok: true, roomId: 'lobby' });
    expect(parseRoomInput('battlelens://join/monotype')).toEqual({
      ok: true,
      roomId: 'monotype',
    });
    expect(parseRoomInput('https://play.pokemonshowdown.com/lobby')).toEqual({
      ok: true,
      roomId: 'lobby',
    });
    expect(parseRoomInput('https://pokemonshowdown.com/room-1/')).toEqual({
      ok: true,
      roomId: 'room-1',
    });
    expect(parseRoomInput('')).toMatchObject({ ok: false });
    expect(parseRoomInput('https://evil.example/lobby')).toMatchObject({ ok: false });
    expect(parseRoomInput('https://play.pokemonshowdown.com/lobby/extra')).toMatchObject({
      ok: false,
    });
    expect(parseRoomInput('https://user@play.pokemonshowdown.com/lobby')).toMatchObject({
      ok: false,
    });
    expect(parseRoomInput('battlelens://other/lobby')).toMatchObject({ ok: false });
    expect(parseRoomInput('battlelens://room/lobby?x=1')).toMatchObject({ ok: false });

    expect(buildRoomShareLink('Lobby')).toBe('battlelens://room/lobby');
    expect(() => buildRoomShareLink('bad room')).toThrow(/room_id_invalid/);
    expect(groupchatRoomIdFor('Alice', 'Monotype Night')).toBe('groupchat-alice-monotypenight');
    expect(groupchatRoomIdFor('', 'Room')).toBeNull();
    expect(groupchatRoomIdFor('Alice', '---')).toBeNull();

    expect(parseRoomDeepLink('battlelens://room/monotype')).toEqual({
      ok: true,
      roomId: 'monotype',
    });
    expect(parseRoomDeepLink('https://play.pokemonshowdown.com/lobby')).toMatchObject({
      ok: false,
    });
    expect(parseRoomDeepLink('lobby')).toMatchObject({ ok: false });
  });

  it('parses only incoming room invite PMs addressed to the signed-in user', () => {
    expect(parseRoomInviteLine('|pm|+Alice|+Bob|/invite lobby', 'Bob')).toEqual({
      id: 'alice:lobby',
      from: 'Alice',
      roomId: 'lobby',
    });
    expect(parseRoomInviteLine('|pm| Alice| Bob|/invite Monotype', 'bob')).toEqual({
      id: 'alice:monotype',
      from: 'Alice',
      roomId: 'monotype',
    });
    // Sender copy of the same PM is not an incoming invite for Alice.
    expect(parseRoomInviteLine('|pm|+Alice|+Bob|/invite lobby', 'Alice')).toBeNull();
    expect(parseRoomInviteLine('|pm|+Alice|+Bob|/invite bad room', 'Bob')).toBeNull();
    expect(parseRoomInviteLine('|pm|+Alice|+Bob|/text hello', 'Bob')).toBeNull();
    expect(parseRoomInviteLine('|pm|+Bob|+Bob|/invite lobby', 'Bob')).toBeNull();
    expect(parseRoomInviteLine('|c|+Alice|/invite lobby', 'Bob')).toBeNull();
    expect(showdownId('@!Alice')).toBe('alice');
  });

  it('splits room-scoped server blocks and keeps global lines separate', () => {
    const blocks = splitRoomBlocks(
      [
        '|pm|+Alice|+Bob|/invite lobby',
        '>monotype',
        '|init|chat',
        '|title|Monotype',
        '>lobby',
        '|c:|1700000001|Alice|hi',
      ].join('\n'),
    );
    expect(blocks).toEqual([
      { roomId: null, lines: ['|pm|+Alice|+Bob|/invite lobby'] },
      { roomId: 'monotype', lines: ['|init|chat', '|title|Monotype'] },
      { roomId: 'lobby', lines: ['|c:|1700000001|Alice|hi'] },
    ]);
  });
});

describe('RoomsStore', () => {
  it('collects incoming invites, deduplicates them, and dismisses them', () => {
    const store = new RoomsStore();
    const snapshots: number[] = [];
    store.subscribe(() => snapshots.push(store.getState().invites.length));
    store.ingestServerText(
      [
        '|pm|+Alice|+Bob|/invite lobby',
        '|pm|+Alice|+Bob|/invite lobby',
        '|pm|+Carol|+Bob|/invite monotype',
      ].join('\n'),
      'Bob',
    );
    expect(store.getState().invites).toEqual([
      { id: 'alice:lobby', from: 'Alice', roomId: 'lobby' },
      { id: 'carol:monotype', from: 'Carol', roomId: 'monotype' },
    ]);
    expect(snapshots.at(-1)).toBe(2);
    store.dismissInvite('alice:lobby');
    expect(store.getState().invites).toEqual([
      { id: 'carol:monotype', from: 'Carol', roomId: 'monotype' },
    ]);
    store.reset();
    expect(store.getState()).toEqual({ invites: [], rooms: {} });
  });

  it('stages listed rooms through init, chat, errors, renames, and deinit', () => {
    const store = new RoomsStore();
    store.markRoomJoining('Monotype');
    expect(store.getState().rooms.monotype?.status).toBe('joining');

    store.ingestServerText(
      [
        '>monotype',
        '|init|chat',
        '|title|Monotype',
        '|users|2,+Alice,+Bob',
        '|:|1700000000',
        '|c:|1700000001|+Alice|Hello everyone',
        '|c| Bob |Welcome & good luck',
        '|raw|<div class="broadcast-blue"><b>Server notice</b></div>',
        '|raw|<div class="infobox"> You joined Monotype</div>',
      ].join('\n'),
      'Bob',
    );
    const room = store.getState().rooms.monotype;
    expect(room).toMatchObject({
      roomId: 'monotype',
      title: 'Monotype',
      status: 'joined',
      error: null,
      users: ['+Alice', '+Bob'],
    });
    expect(room?.messages.map(({ kind, sender, text }) => ({ kind, sender, text }))).toEqual([
      { kind: 'chat', sender: '+Alice', text: 'Hello everyone' },
      { kind: 'chat', sender: 'Bob', text: 'Welcome & good luck' },
      { kind: 'system', sender: null, text: 'Server notice' },
    ]);

    store.ingestServerText(['>monotype', '|c:|1700000002|+Alice|Second message'].join('\n'), 'Bob');
    expect(store.getState().rooms.monotype?.messages).toHaveLength(4);

    store.ingestServerText(
      ['>monotype', '|noinit|rename|mono-room|Monotype Room'].join('\n'),
      'Bob',
    );
    expect(store.getState().rooms.monotype).toBeUndefined();
    expect(store.getState().rooms['mono-room']).toMatchObject({
      roomId: 'mono-room',
      title: 'Monotype Room',
      status: 'joined',
    });

    store.ingestServerText('>monotype\n|init|chat\n|title|Monotype', 'Bob');
    store.markRoomJoining('monotype');
    store.ingestServerText(
      [
        '>monotype',
        '|noinit|joinfailed|The room "monotype" is invite-only, and you haven\'t been invited.',
      ].join('\n'),
      'Bob',
    );
    expect(store.getState().rooms.monotype).toMatchObject({
      status: 'error',
      error: 'The room "monotype" is invite-only, and you haven\'t been invited.',
    });

    store.ingestServerText('>monotype\n|deinit', 'Bob');
    expect(store.getState().rooms.monotype?.status).toBe('left');
    store.removeRoom('monotype');
    expect(store.getState().rooms.monotype).toBeUndefined();
  });

  it('ignores unjoined room chatter and battle-room chat while recording battle join errors', () => {
    const store = new RoomsStore();
    store.ingestServerText(
      '>lobby\n|init|chat\n|title|Lobby\n|c|Alice|Not joined by Battle Lens',
      'Bob',
    );
    expect(store.getState().rooms.lobby).toBeDefined();

    const fresh = new RoomsStore();
    fresh.ingestServerText('>monotype\n|c|Alice|not joined', 'Bob');
    expect(fresh.getState().rooms.monotype).toBeUndefined();

    const battle = new RoomsStore();
    battle.markRoomJoining('battle-gen9monotype-1234');
    battle.ingestServerText(
      '>battle-gen9monotype-1234\n|init|battle\n|title|[Gen 9] Monotype\n|c|Alice|battle chat',
      'Bob',
    );
    expect(battle.getState().rooms['battle-gen9monotype-1234']).toMatchObject({
      status: 'joined',
      title: '[Gen 9] Monotype',
      messages: [],
    });
    battle.markRoomJoining('battle-gen9monotype-5678');
    battle.ingestServerText(
      '>battle-gen9monotype-5678\n|noinit|joinfailed|The room "battle-gen9monotype-5678" is invite-only, and you haven\'t been invited.',
      'Bob',
    );
    expect(battle.getState().rooms['battle-gen9monotype-5678']?.status).toBe('error');
    battle.markRoomError('bad room', 'ignored');
    expect(battle.getState().rooms['bad room']).toBeUndefined();
  });

  it('returns independent snapshots so UI state cannot mutate the store', () => {
    const store = new RoomsStore();
    store.ingestServerText(
      '>lobby\n|init|chat\n|title|Lobby\n|c|Alice|hi\n|pm|+Alice|+Bob|/invite lobby',
      'Bob',
    );
    const snapshot = store.getState();
    snapshot.rooms.lobby!.messages.push({
      id: 'mutated',
      kind: 'chat',
      sender: 'x',
      text: 'x',
      timestamp: null,
    });
    snapshot.invites.push({ id: 'mutated', from: 'x', roomId: 'lobby' });
    expect(store.getState().rooms.lobby?.messages).toHaveLength(1);
    expect(store.getState().invites).toHaveLength(1);
  });
});
