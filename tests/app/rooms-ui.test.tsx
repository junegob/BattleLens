// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createElement as h, render } from '../../app/node_modules/preact/dist/preact.mjs';
import { act } from '../../app/node_modules/preact/test-utils/dist/testUtils.mjs';

import { LobbyRooms, type LobbyRoomsProps } from '../../app/src/components/LobbyRooms';
import { Lobby } from '../../app/src/screens/Lobby';
import { Room, type RoomProps } from '../../app/src/screens/Room';
import { copyTextToClipboard } from '../../app/src/state/clipboard';
import type { JoinedRoomState, RoomInvite } from '../../app/src/state/rooms';
import type { AccountSession } from '../../app/src/state/session';

const SERVER_TEAM = {
  verdict: 'accepted' as const,
  messages: [],
  checkedAt: '2026-12-18T00:00:00.000Z',
  source: 'server' as const,
};

function makeSession(overrides: Partial<AccountSession> = {}): AccountSession {
  return {
    username: 'Bob',
    credentialKey: '',
    serverUrl: 'wss://sim3.psim.us/showdown/websocket',
    connectionState: 'connected',
    sessionId: 'session',
    conflictNotice: null,
    serverMode: 'official',
    credentialStored: true,
    lastError: null,
    moderationNotice: null,
    moderationBlocked: false,
    advertisedFormatIds: ['gen9monotype'],
    serverMessages: [],
    ...overrides,
  };
}

function makeRoom(overrides: Partial<JoinedRoomState> = {}): JoinedRoomState {
  return {
    roomId: 'lobby',
    title: 'Lobby',
    status: 'joined',
    error: null,
    messages: [],
    users: [],
    ...overrides,
  };
}

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

let container: HTMLElement;

beforeEach(() => {
  container = document.createElement('div');
  document.body.appendChild(container);
});

afterEach(() => {
  render(null, container);
  container.remove();
  document.body.innerHTML = '';
});

async function mount(node: ReturnType<typeof h>): Promise<void> {
  await act(async () => {
    render(node, container);
  });
  await flush();
}

function setInputValue(input: HTMLInputElement, value: string): void {
  input.value = value;
  input.dispatchEvent(new Event('input', { bubbles: true }));
}

function buttonsByText(text: string): HTMLButtonElement[] {
  return [...container.querySelectorAll('button')].filter(
    (button) => button.textContent?.trim() === text,
  ) as HTMLButtonElement[];
}

function buttonByText(text: string): HTMLButtonElement {
  const button = buttonsByText(text)[0];
  if (!button) throw new Error(`button ${text} not found`);
  return button;
}

async function click(element: HTMLElement): Promise<void> {
  await act(async () => {
    element.click();
  });
  await flush();
}

function stubClipboard(writeText = vi.fn(async () => {})): void {
  Object.defineProperty(navigator, 'clipboard', {
    value: { writeText },
    configurable: true,
  });
}

function lobbyRoomsProps(overrides: Partial<LobbyRoomsProps> = {}): LobbyRoomsProps {
  return {
    invites: [],
    rooms: [],
    pendingRoomId: null,
    connected: true,
    blocked: false,
    onJoinRoom: vi.fn(async () => ({ ok: true })),
    onInvite: vi.fn(async () => ({ ok: true })),
    onCreateRoom: vi.fn(async () => ({ ok: true })),
    onDismissInvite: vi.fn(),
    onOpenRoom: vi.fn(),
    ...overrides,
  };
}

describe('LobbyRooms room sharing and invites', () => {
  it('joins a room from a room ID or link and copies both the room ID and Battle Lens link', async () => {
    const writeText = vi.fn(async () => {});
    stubClipboard(writeText);
    const props = lobbyRoomsProps();
    await mount(h(LobbyRooms, props));

    expect(container.textContent).toContain('Rooms');
    const input = container.querySelector('#lobby-room-id-input') as HTMLInputElement;
    await act(async () => setInputValue(input, 'Lobby'));
    await flush();

    const roomIdField = container.querySelector('#lobby-room-share-id') as HTMLInputElement;
    const linkField = container.querySelector('#lobby-room-share-link') as HTMLInputElement;
    expect(roomIdField.value).toBe('lobby');
    expect(linkField.value).toBe('battlelens://room/lobby');
    expect(roomIdField.readOnly).toBe(true);
    expect(linkField.readOnly).toBe(true);

    await click(buttonByText('Copy room ID'));
    expect(writeText).toHaveBeenLastCalledWith('lobby');
    expect(container.querySelector('.lobby-room-feedback')?.textContent).toBe('Copied room ID.');

    await click(buttonByText('Copy room link'));
    expect(writeText).toHaveBeenLastCalledWith('battlelens://room/lobby');
    expect(container.querySelector('.lobby-room-feedback')?.textContent).toBe(
      'Copied Battle Lens room link.',
    );

    await click(buttonByText('Join room'));
    expect(props.onJoinRoom).toHaveBeenCalledWith('lobby');
  });

  it('accepts pasted Battle Lens and Showdown links and rejects invalid room input', async () => {
    const props = lobbyRoomsProps();
    await mount(h(LobbyRooms, props));
    const input = container.querySelector('#lobby-room-id-input') as HTMLInputElement;

    await act(async () => setInputValue(input, 'battlelens://room/Monotype'));
    await flush();
    expect((container.querySelector('#lobby-room-share-id') as HTMLInputElement).value).toBe(
      'monotype',
    );

    await act(async () => setInputValue(input, 'https://play.pokemonshowdown.com/lobby'));
    await flush();
    expect((container.querySelector('#lobby-room-share-id') as HTMLInputElement).value).toBe(
      'lobby',
    );

    await act(async () => setInputValue(input, 'bad room id'));
    await flush();
    expect(container.querySelector('#lobby-room-id-hint')?.textContent).toMatch(
      /letters, numbers/i,
    );
    expect(container.querySelector('#lobby-room-share-id')).toBeNull();
    await click(buttonByText('Join room'));
    expect(props.onJoinRoom).not.toHaveBeenCalled();
    expect(container.querySelector('.lobby-room-feedback')?.textContent).toMatch(
      /letters, numbers/i,
    );
  });

  it('sends a Showdown room invite for the entered room and reports failures', async () => {
    const onInvite = vi
      .fn()
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: false, error: 'Bob is blocking room invites.' });
    const props = lobbyRoomsProps({ onInvite });
    await mount(h(LobbyRooms, props));

    const roomInput = container.querySelector('#lobby-room-id-input') as HTMLInputElement;
    const userInput = container.querySelector('#lobby-room-invite-user') as HTMLInputElement;
    await act(async () => {
      setInputValue(roomInput, 'monotype');
      setInputValue(userInput, 'Alice');
    });
    await flush();
    await click(buttonByText('Send invite'));
    expect(onInvite).toHaveBeenCalledWith('monotype', 'Alice');
    expect(container.querySelector('.lobby-room-feedback')?.textContent).toBe(
      'Invite request sent to Alice for room monotype.',
    );
    expect(userInput.value).toBe('');

    await act(async () => {
      setInputValue(userInput, 'Bob');
    });
    await flush();
    await click(buttonByText('Send invite'));
    expect(onInvite).toHaveBeenLastCalledWith('monotype', 'Bob');
    expect(container.querySelector('.lobby-room-feedback')?.textContent).toBe(
      'Bob is blocking room invites.',
    );
  });

  it('shows incoming Showdown invites with copyable room IDs, links, join, and dismiss actions', async () => {
    const writeText = vi.fn(async () => {});
    stubClipboard(writeText);
    const invite: RoomInvite = { id: 'alice:lobby', from: 'Alice', roomId: 'lobby' };
    const props = lobbyRoomsProps({ invites: [invite] });
    await mount(h(LobbyRooms, props));

    const item = container.querySelector('.room-invite-item') as HTMLElement;
    expect(item.textContent).toContain('Alice');
    expect(item.textContent).toContain('lobby');
    const inviteIdField = item.querySelector('input') as HTMLInputElement;
    expect(inviteIdField.value).toBe('lobby');
    expect(inviteIdField.readOnly).toBe(true);

    const copyId = item.querySelector(
      'button[aria-label="Copy room ID lobby"]',
    ) as HTMLButtonElement;
    const copyLink = item.querySelector(
      'button[aria-label="Copy room link lobby"]',
    ) as HTMLButtonElement;
    await click(copyId);
    expect(writeText).toHaveBeenLastCalledWith('lobby');
    await click(copyLink);
    expect(writeText).toHaveBeenLastCalledWith('battlelens://room/lobby');

    await click(buttonByText('Join room'));
    expect(props.onJoinRoom).toHaveBeenCalledWith('lobby');
    await click(buttonByText('Dismiss'));
    expect(props.onDismissInvite).toHaveBeenCalledWith('alice:lobby');
  });

  it('validates and submits a new room name, showing creation state and server errors', async () => {
    const onCreateRoom = vi.fn(async () => ({ ok: true }));
    const props = lobbyRoomsProps({ onCreateRoom });
    await mount(h(LobbyRooms, props));
    const nameInput = container.querySelector('#lobby-room-create-name') as HTMLInputElement;
    expect(nameInput).not.toBeNull();

    await click(buttonByText('Create room'));
    expect(onCreateRoom).not.toHaveBeenCalled();
    expect(container.querySelector('.lobby-room-feedback')?.textContent).toMatch(
      /enter a room name/i,
    );

    await act(async () => setInputValue(nameInput, 'Bad-Name'));
    await flush();
    await click(buttonByText('Create room'));
    expect(onCreateRoom).not.toHaveBeenCalled();
    expect(container.querySelector('.lobby-room-feedback')?.textContent).toMatch(/hyphens/i);

    await act(async () => setInputValue(nameInput, 'x'.repeat(32)));
    await flush();
    await click(buttonByText('Create room'));
    expect(onCreateRoom).not.toHaveBeenCalled();
    expect(container.querySelector('.lobby-room-feedback')?.textContent).toMatch(/under 32/i);

    await act(async () => setInputValue(nameInput, 'Monotype Night'));
    await flush();
    await click(buttonByText('Create room'));
    expect(onCreateRoom).toHaveBeenCalledWith('Monotype Night');
    expect(nameInput.value).toBe('');

    await mount(h(LobbyRooms, lobbyRoomsProps({ creatingRoom: true })));
    expect(container.querySelector('.lobby-room-feedback')?.textContent).toBe('Creating room...');
    expect(buttonByText('Create room').disabled).toBe(true);

    await mount(
      h(
        LobbyRooms,
        lobbyRoomsProps({ createRoomError: 'You must be trusted to make a groupchat.' }),
      ),
    );
    expect(container.querySelector('.lobby-room-feedback')?.getAttribute('role')).toBe('alert');
    expect(container.querySelector('.lobby-room-feedback')?.textContent).toBe(
      'You must be trusted to make a groupchat.',
    );
  });

  it('shows pending deep-link rooms, joined rooms, and blocks actions while disconnected', async () => {
    const props = lobbyRoomsProps({
      pendingRoomId: 'groupchat-friends',
      rooms: [makeRoom({ roomId: 'monotype', title: 'Monotype' })],
      connected: false,
    });
    await mount(h(LobbyRooms, props));
    expect(container.querySelector('.lobby-room-pending')?.textContent).toContain(
      'groupchat-friends',
    );
    expect(buttonByText('Copy room link')).toBeDefined();
    expect(buttonByText('Join room').disabled).toBe(true);
    expect(buttonByText('Send invite').disabled).toBe(true);

    const open = buttonByText('Open room');
    await click(open);
    expect(props.onOpenRoom).toHaveBeenCalledWith('monotype');
  });

  it('is rendered inside the Lobby when room props are provided', async () => {
    await mount(
      h(Lobby, {
        session: makeSession(),
        advertisedFormatIds: ['gen9monotype'],
        teams: [
          {
            id: 't-server',
            name: 'Server Team',
            format: 'gen9monotype',
            validation: SERVER_TEAM,
            packedTeam: 'P2',
          },
        ],
        selectedTeamId: 't-server',
        queued: false,
        onSelectTeam: vi.fn(),
        onJoinQueue: vi.fn(async () => {}),
        onCancelQueue: vi.fn(async () => {}),
        rooms: lobbyRoomsProps({
          invites: [{ id: 'alice:lobby', from: 'Alice', roomId: 'lobby' }],
        }),
      }),
    );
    expect(container.querySelector('.lobby-rooms')).not.toBeNull();
    expect(container.querySelector('.lobby-rooms')?.textContent).toContain('Alice');
    expect(container.querySelector('.lobby-rooms')?.textContent).toContain('lobby');
  });
});

describe('Room screen', () => {
  function roomProps(overrides: Partial<RoomProps> = {}): RoomProps {
    return {
      roomId: 'lobby',
      room: makeRoom(),
      connectionState: 'connected',
      blocked: false,
      selfName: 'Bob',
      onBack: vi.fn(),
      onJoinRoom: vi.fn(async () => ({ ok: true })),
      onInvite: vi.fn(async () => ({ ok: true })),
      onSendChat: vi.fn(async () => {}),
      onLeaveRoom: vi.fn(async () => {}),
      ...overrides,
    };
  }

  it('shows copyable room ID and link, renders chat, and sends a room message', async () => {
    const writeText = vi.fn(async () => {});
    stubClipboard(writeText);
    const props = roomProps({
      room: makeRoom({
        messages: [
          {
            id: 'm1',
            kind: 'chat',
            sender: '+Alice',
            text: 'Hello room',
            timestamp: '1700000001',
          },
          {
            id: 'm2',
            kind: 'system',
            sender: null,
            text: 'Server notice',
            timestamp: null,
          },
          { id: 'm3', kind: 'chat', sender: 'Bob', text: 'Hi Alice', timestamp: '1700000002' },
        ],
      }),
    });
    await mount(h(Room, props));

    expect(container.querySelector('#room-heading')?.textContent).toBe('Lobby');
    const idField = container.querySelector('#room-share-id') as HTMLInputElement;
    const linkField = container.querySelector('#room-share-link') as HTMLInputElement;
    expect(idField.value).toBe('lobby');
    expect(linkField.value).toBe('battlelens://room/lobby');
    expect(idField.readOnly).toBe(true);
    expect(linkField.readOnly).toBe(true);

    await click(buttonByText('Copy room ID'));
    expect(writeText).toHaveBeenLastCalledWith('lobby');
    await click(buttonByText('Copy room link'));
    expect(writeText).toHaveBeenLastCalledWith('battlelens://room/lobby');

    const messages = [...container.querySelectorAll('.room-chat-message')];
    expect(messages).toHaveLength(3);
    expect(messages[0]?.querySelector('.room-chat-sender')?.textContent).toBe('+Alice:');
    expect(messages[0]?.querySelector('.room-chat-text')?.textContent).toBe('Hello room');
    expect(messages[1]?.className).toContain('is-system');
    expect(messages[1]?.textContent).toBe('Server notice');
    expect(messages[2]?.className).toContain('is-self');

    const chatInput = container.querySelector('#room-chat-input') as HTMLInputElement;
    const send = buttonByText('Send');
    expect(send.disabled).toBe(true);
    await act(async () => setInputValue(chatInput, 'New message'));
    await flush();
    expect(send.disabled).toBe(false);
    await click(send);
    expect(props.onSendChat).toHaveBeenCalledWith('lobby', 'New message');
    expect(chatInput.value).toBe('');
  });

  it('sends a room invite from the Room screen and reports invite failures', async () => {
    const onInvite = vi
      .fn()
      .mockResolvedValueOnce({ ok: true })
      .mockResolvedValueOnce({ ok: false, error: 'This user is currently blocking room invites.' });
    await mount(h(Room, roomProps({ onInvite })));
    const inviteInput = container.querySelector('#room-invite-user') as HTMLInputElement;
    expect(inviteInput).not.toBeNull();
    expect(container.querySelector('.room-share-panel')?.textContent).toContain('invite-only');
    await act(async () => setInputValue(inviteInput, 'Alice'));
    await flush();
    await click(buttonByText('Send invite'));
    expect(onInvite).toHaveBeenCalledWith('lobby', 'Alice');
    expect(container.querySelector('.lobby-room-feedback')?.textContent).toBe(
      'Invite request sent to Alice for room lobby.',
    );
    expect(inviteInput.value).toBe('');

    await act(async () => setInputValue(inviteInput, 'Bob'));
    await flush();
    await click(buttonByText('Send invite'));
    expect(onInvite).toHaveBeenLastCalledWith('lobby', 'Bob');
    expect(container.querySelector('.lobby-room-feedback')?.textContent).toBe(
      'This user is currently blocking room invites.',
    );
  });

  it('validates chat text and surfaces send failures', async () => {
    const onSendChat = vi.fn(async () => {
      throw new Error('send failed');
    });
    const props = roomProps({ onSendChat });
    await mount(h(Room, props));
    const chatInput = container.querySelector('#room-chat-input') as HTMLInputElement;

    await act(async () => setInputValue(chatInput, '/forfeit'));
    await flush();
    await click(buttonByText('Send'));
    expect(onSendChat).not.toHaveBeenCalled();
    expect(container.querySelector('.field-error')?.textContent).toMatch(/slash/i);

    await act(async () => setInputValue(chatInput, 'Hello'));
    await flush();
    await click(buttonByText('Send'));
    expect(onSendChat).toHaveBeenCalledWith('lobby', 'Hello');
    expect(container.querySelector('.field-error')?.textContent).toMatch(/could not send/i);
  });

  it('shows joining, error, and left states with retry and leave actions', async () => {
    const props = roomProps({ room: makeRoom({ status: 'joining', title: null }) });
    await mount(h(Room, props));
    expect(container.querySelector('.room-status-panel')?.textContent).toContain(
      'Joining room lobby...',
    );
    await click(buttonByText('Leave room'));
    expect(props.onLeaveRoom).toHaveBeenCalledWith('lobby');

    const onJoinRoom = vi.fn(async () => ({ ok: true }));
    await mount(
      h(
        Room,
        roomProps({
          room: makeRoom({
            status: 'error',
            error: 'The room "lobby" is invite-only, and you haven\'t been invited.',
          }),
          onJoinRoom,
        }),
      ),
    );
    expect(container.querySelector('.room-error-panel')?.textContent).toContain('invite-only');
    await click(buttonByText('Try joining again'));
    expect(onJoinRoom).toHaveBeenCalledWith('lobby');

    const onBack = vi.fn();
    await mount(
      h(
        Room,
        roomProps({
          room: makeRoom({ status: 'left' }),
          onJoinRoom,
          onBack,
        }),
      ),
    );
    expect(container.querySelector('.room-status-panel')?.textContent).toContain('You left');
    await click(buttonByText('Rejoin room'));
    expect(onJoinRoom).toHaveBeenCalledTimes(2);

    await click(buttonByText('Back to Lobby'));
    expect(onBack).toHaveBeenCalled();
  });

  it('disables room chat while disconnected and explains battle rooms', async () => {
    await mount(
      h(
        Room,
        roomProps({
          connectionState: 'disconnected',
        }),
      ),
    );
    expect((container.querySelector('#room-chat-input') as HTMLInputElement).disabled).toBe(true);
    expect(buttonByText('Send').disabled).toBe(true);

    await mount(
      h(
        Room,
        roomProps({
          roomId: 'battle-gen9monotype-1234',
          room: makeRoom({
            roomId: 'battle-gen9monotype-1234',
            title: '[Gen 9] Monotype',
          }),
        }),
      ),
    );
    expect(container.querySelector('.room-status-panel')?.textContent).toContain('Battle screen');
  });
});

describe('clipboard helper', () => {
  it('copies with navigator.clipboard and reports failure when no copy path works', async () => {
    const writeText = vi.fn(async () => {});
    stubClipboard(writeText);
    await expect(copyTextToClipboard('battlelens://room/lobby')).resolves.toBe(true);
    expect(writeText).toHaveBeenCalledWith('battlelens://room/lobby');

    Object.defineProperty(navigator, 'clipboard', {
      value: { writeText: vi.fn(async () => Promise.reject(new Error('denied'))) },
      configurable: true,
    });
    await expect(copyTextToClipboard('lobby')).resolves.toBe(false);
  });
});
