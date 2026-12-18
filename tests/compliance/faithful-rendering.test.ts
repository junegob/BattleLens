// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { createElement as h, render } from '../../app/node_modules/preact/dist/preact.mjs';
import { act } from '../../app/node_modules/preact/test-utils/dist/testUtils.mjs';

import { Battle } from '../../app/src/screens/Battle';
import { SignIn } from '../../app/src/screens/SignIn';
import { BattleStore, type BattleHistoryStorage } from '../../app/src/state/battle';
import {
  createSessionStore,
  type AccountSession,
  type CredentialStore,
  type SessionMetaStorage,
  type SessionTransport,
} from '../../app/src/state/session';

function memoryStorage(): BattleHistoryStorage & { files: Map<string, string> } {
  const files = new Map<string, string>();
  return {
    files,
    async read(path) {
      return files.get(path) ?? null;
    },
    async write(path, contents) {
      files.set(path, contents);
    },
  };
}

function makeSessionStore() {
  const credentials: CredentialStore = {
    async store() {},
    async load() {
      return null;
    },
    async delete() {},
  };
  const metaFiles = new Map<string, string>();
  const meta: SessionMetaStorage = {
    async read(path) {
      return metaFiles.get(path) ?? null;
    },
    async write(path, contents) {
      metaFiles.set(path, contents);
    },
    async remove(path) {
      metaFiles.delete(path);
    },
  };
  const transport: SessionTransport = {
    connect: async () => {},
    send: async () => {},
    disconnect: async () => {},
  };
  return createSessionStore({
    credentials,
    meta,
    transport,
    login: async () => ({ ok: true, assertion: 'a' }),
  });
}

function makeSession(overrides: Partial<AccountSession> = {}): AccountSession {
  return {
    username: '',
    credentialKey: '',
    serverUrl: 'wss://sim3.psim.us/showdown/websocket',
    connectionState: 'disconnected',
    sessionId: null,
    conflictNotice: null,
    serverMode: 'official',
    credentialStored: false,
    lastError: null,
    moderationNotice: null,
    moderationBlocked: false,
    advertisedFormatIds: [],
    serverMessages: [],
    ...overrides,
  };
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

async function flush(): Promise<void> {
  await act(async () => {
    await Promise.resolve();
    await Promise.resolve();
  });
}

async function mount(node: ReturnType<typeof h>): Promise<void> {
  await act(async () => {
    render(node, container);
  });
  await flush();
}

describe('compliance: faithful rendering of room, battle, and moderation messages (FR-049, FR-051)', () => {
  it('retains session broadcasts, chat, popups, and moderation notices verbatim without filtering', async () => {
    const session = makeSessionStore();

    const rawBroadcast = '|raw|<b>Server broadcast:</b> Maintenance & "quotes" stay verbatim.';
    const rawModeration = '|raw|You have been muted by a moderator for 5 minutes.';
    const popupModeration = '|popup|Your account is locked. You cannot chat right now.';
    const chatLine = '|c:|1700000000|mod|Please keep chat civil & follow the rules.';
    const plainRoomText = 'Plain room text that does not start with a pipe.';

    await session.handleServerMessage(
      [rawBroadcast, rawModeration, chatLine, plainRoomText].join('\n'),
    );
    await session.handleServerMessage(popupModeration);

    const state = session.get();
    expect(state.serverMessages).toContain(rawBroadcast);
    expect(state.serverMessages).toContain(rawModeration);
    expect(state.serverMessages).toContain('You have been muted by a moderator for 5 minutes.');
    expect(state.serverMessages).toContain(chatLine);
    expect(state.serverMessages).toContain(plainRoomText);
    expect(state.serverMessages).toContain(popupModeration);
    expect(state.moderationNotice).toBe('Your account is locked. You cannot chat right now.');
    expect(state.moderationBlocked).toBe(true);
  });

  it('surfaces kick and concurrent-session notices using the server wording', async () => {
    const kicked = makeSessionStore();
    const kickReason = 'You were kicked by a moderator: automated play suspected.';
    await kicked.handleServerMessage(`|kick|${kickReason}`);
    expect(kicked.get().moderationNotice).toBe(kickReason);
    expect(kicked.get().moderationBlocked).toBe(true);
    expect(kicked.get().connectionState).toBe('disconnected');

    const conflicted = makeSessionStore();
    const conflictMessage = 'Your account is already registered to another session.';
    await conflicted.handleServerMessage(`|nametaken|Alice|${conflictMessage}`);
    expect(conflicted.get().conflictNotice).toContain(conflictMessage);
    expect(conflicted.get().connectionState).toBe('disconnected');
    expect(conflicted.get().sessionId).toBeNull();
  });

  it('keeps battle-room chat, broadcasts, notices, and rejections verbatim in store state and log', async () => {
    const storage = memoryStorage();
    const store = new BattleStore({
      send: async () => {},
      storage,
      teamUsed: { id: 'team-1', name: 'Water Squad' },
      now: () => '2026-12-17T12:00:00.000Z',
      battleId: 'battle-gen9monotype-7001',
    });
    const rawBroadcast = '|raw|<b>Tournament rules apply.</b> No automation.';
    const rawChat = '|c:|1700000001|mod|Keep it civil!';
    const chatMessage = '|message|A moderator says: follow the rules.';
    const battleMessage = '|-message|PlayerB forfeited.';
    const rejection = '|popup|Your team was rejected for the following reasons:||- Invalid item';
    const errorLine = '|error|Cannot switch to a fainted Pokémon.';
    await store.ingestServerStream(
      [
        '>battle-gen9monotype-7001',
        '|player|p1|Alice|1|',
        '|player|p2|Bob|2|',
        '|start|',
        '|switch|p1a: Pikachu|Pikachu, M|100/100',
        '|switch|p2a: Gyarados|Gyarados, M|100/100',
        '|turn|1',
        rawBroadcast,
        rawChat,
        chatMessage,
        battleMessage,
        rejection,
        errorLine,
      ].join('\n'),
    );
    const snapshot = store.getSnapshot();
    expect(snapshot.serverMessages).toContain(rawBroadcast);
    expect(snapshot.serverMessages).toContain(rawChat);
    expect(snapshot.notices).toContain('A moderator says: follow the rules.');
    expect(snapshot.notices).toContain('PlayerB forfeited.');
    expect(snapshot.rejectionMessages).toContain(
      'Your team was rejected for the following reasons:',
    );
    expect(snapshot.rejectionMessages).toContain('- Invalid item');
    expect(snapshot.rejectionMessages).toContain('Cannot switch to a fainted Pokémon.');
    expect(snapshot.battle.log).toContain(rawBroadcast);
    expect(snapshot.battle.log).toContain(rawChat);
    expect(snapshot.battle.log).toContain(chatMessage);
    expect(snapshot.battle.log).toContain(rejection);
    expect(snapshot.battle.log).toContain(errorLine);
  });

  it('renders moderation notices and room chat faithfully while omitting raw logs from the battle screen', async () => {
    const storage = memoryStorage();
    const store = new BattleStore({
      send: async () => {},
      storage,
      teamUsed: { id: 'team-1', name: 'Water Squad' },
      now: () => '2026-12-17T12:00:00.000Z',
      battleId: 'battle-gen9monotype-7002',
    });
    const rawBroadcast = '|raw|<b>Server broadcast:</b> Maintenance & "quotes" stay verbatim.';
    const rawChat = '|c:|1700000002|mod|Please follow the rules & keep chat civil.';
    await store.ingestServerStream(
      [
        '>battle-gen9monotype-7002',
        '|player|p1|Alice|1|',
        '|player|p2|Bob|2|',
        '|start|',
        '|switch|p1a: Pikachu|Pikachu, M|100/100',
        '|switch|p2a: Gyarados|Gyarados, M|100/100',
        '|turn|1',
        rawBroadcast,
        rawChat,
      ].join('\n'),
    );
    const snapshot = store.getSnapshot();
    const moderationNotice = 'You have been muted for 10 minutes by a moderator.';
    await mount(
      h(Battle, {
        battle: snapshot,
        connectionState: 'connected',
        moderationNotice,
        blocked: true,
      }),
    );
    const text = container.textContent ?? '';
    expect(text).toContain(moderationNotice);
    expect(container.querySelector('[aria-label="Moderation notice"]')?.textContent).toBe(
      moderationNotice,
    );
    // The battle screen omits raw logs and broadcasts; room chat appears faithfully in the
    // collapsible Battle chat widget, while the store keeps all raw lines for saved history.
    expect(container.querySelector('.battle-raw-details')).toBeNull();
    expect(container.querySelector('.battle-log')).toBeNull();
    expect(container.querySelector('.server-message-raw')).toBeNull();
    const chat = container.querySelector('.battle-chat') as HTMLElement;
    expect(chat).not.toBeNull();
    await act(async () => {
      (chat.querySelector('.battle-chat-toggle') as HTMLButtonElement).click();
    });
    await flush();
    expect(chat.querySelector('.battle-chat-sender')?.textContent).toBe('mod:');
    expect(chat.querySelector('.battle-chat-text')?.textContent).toBe(
      'Please follow the rules & keep chat civil.',
    );
    expect(chat.textContent).not.toContain('Server broadcast');
    expect(snapshot.serverMessages).toContain(rawBroadcast);
    expect(snapshot.serverMessages).toContain(rawChat);
    expect(snapshot.battle.log).toContain(rawBroadcast);
    expect(snapshot.battle.log).toContain(rawChat);
  });

  it('renders session conflict and moderation notices faithfully on the SignIn screen', async () => {
    const conflictNotice = 'Your account was signed in somewhere else. Server message: conflict.';
    const moderationNotice = 'Your account is locked by moderation.';
    await mount(
      h(SignIn, {
        session: makeSession({ conflictNotice, moderationNotice, moderationBlocked: true }),
        onSignIn: vi.fn(),
        onSignOut: vi.fn(),
      }),
    );
    const alerts = [...container.querySelectorAll('[role="alert"]')].map(
      (el) => el.textContent ?? '',
    );
    expect(alerts.some((value) => value.includes(conflictNotice))).toBe(true);
    expect(alerts.some((value) => value.includes(moderationNotice))).toBe(true);
  });
});
