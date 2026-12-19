import { beforeEach, describe, expect, it, vi } from 'vitest';

import {
  OFFICIAL_LOGIN_URL,
  OFFICIAL_WS_URL,
  credentialKey,
  createSessionStore,
  plainLanguageLoginError,
  type CredentialStore,
  type LoginFailureReason,
  type SessionMetaStorage,
  type SessionTransport,
} from '../../app/src/state/session';
import {
  ShowdownProtocolClient,
  OUTGOING_MESSAGE_INVENTORY,
  buildCancelSearchMessage,
  buildForfeitMessage,
  buildMoveMessage,
  buildQueueMessages,
  buildSwitchMessage,
  buildTeamChoiceMessage,
  buildTimerMessage,
  buildTrnMessage,
  buildUndoMessage,
  buildValidateMessages,
} from '../../app/src/net/showdown-client';

interface FakeCredentialStore extends CredentialStore {
  entries: Map<string, string>;
  store: ReturnType<typeof vi.fn>;
  load: ReturnType<typeof vi.fn>;
  delete: ReturnType<typeof vi.fn>;
}

function makeCredentialStore(): FakeCredentialStore {
  const entries = new Map<string, string>();
  const store = vi.fn(async (server: string, username: string, password: string) => {
    entries.set(`${server}\u0000${username}`, password);
  });
  const load = vi.fn(async (server: string, username: string) => {
    return entries.get(`${server}\u0000${username}`) ?? null;
  });
  const del = vi.fn(async (server: string, username: string) => {
    entries.delete(`${server}\u0000${username}`);
  });
  return { entries, store, load, delete: del };
}

interface FakeMetaStorage extends SessionMetaStorage {
  files: Map<string, string>;
  read: ReturnType<typeof vi.fn>;
  write: ReturnType<typeof vi.fn>;
  remove: ReturnType<typeof vi.fn>;
}

function makeMetaStorage(): FakeMetaStorage {
  const files = new Map<string, string>();
  const read = vi.fn(async (path: string) => files.get(path) ?? null);
  const write = vi.fn(async (path: string, contents: string) => {
    files.set(path, contents);
  });
  const remove = vi.fn(async (path: string) => {
    files.delete(path);
  });
  return { files, read, write, remove };
}

interface FakeTransport extends SessionTransport {
  connect: ReturnType<typeof vi.fn>;
  send: ReturnType<typeof vi.fn>;
  disconnect: ReturnType<typeof vi.fn>;
}

function makeTransport(): FakeTransport {
  return {
    connect: vi.fn(async () => {}),
    send: vi.fn(async () => {}),
    disconnect: vi.fn(async () => {}),
  };
}

function makeLogin(impl?: (input: never) => unknown) {
  return vi.fn(
    impl ??
      (async () => ({
        ok: true as const,
        assertion: 'assert-1',
      })),
  );
}

function createHarness(overrides: Record<string, unknown> = {}) {
  const credentials = makeCredentialStore();
  const meta = makeMetaStorage();
  const transport = makeTransport();
  const login = makeLogin();
  const session = createSessionStore({
    server: { mode: 'official' },
    credentials,
    meta,
    transport,
    login: login as never,
    ...overrides,
  });
  return { credentials, meta, transport, login, session };
}

const SERVER_KEY = 'sim3.psim.us';
const CHALLSTR = '|challstr|1234|abcdef';

async function signInViaChallstr(
  session: ReturnType<typeof createSessionStore>,
  username: string,
  password: string,
) {
  const pending = session.signIn(username, password);
  await session.handleServerMessage(CHALLSTR);
  await pending;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('Account Session sign-in and error mapping (FR-001, FR-002, FR-044)', () => {
  it('connects, logs in with form fields, stores the credential, sends /trn, and never exposes the password', async () => {
    const { credentials, meta, transport, login, session } = createHarness();

    expect(session.get().connectionState).toBe('disconnected');
    await signInViaChallstr(session, 'Alice', 'super-secret-pw');

    expect(transport.connect).toHaveBeenCalledWith({
      url: OFFICIAL_WS_URL,
      clientName: 'Battle Lens',
      clientVersion: '0.1.7',
    });
    expect(login).toHaveBeenCalledWith({
      serverMode: 'official',
      username: 'Alice',
      password: 'super-secret-pw',
      challstr: '1234|abcdef',
    });
    expect(login.mock.calls[0]?.[0]).not.toHaveProperty('localLoginUrl');
    expect(credentials.store).toHaveBeenCalledWith(SERVER_KEY, 'Alice', 'super-secret-pw');
    expect(transport.send).toHaveBeenCalledWith('|/trn Alice,0,assert-1');
    expect(OFFICIAL_LOGIN_URL).toBe('https://play.pokemonshowdown.com/api/login');

    const state = session.get();
    expect(state.username).toBe('Alice');
    expect(state.connectionState).toBe('connected');
    expect(state.sessionId).toBeTruthy();
    expect(state.credentialKey).toBe('Battle Lens:sim3.psim.us:Alice');
    expect(state.credentialKey).toBe(credentialKey(SERVER_KEY, 'Alice'));
    expect(state.sessionId).not.toContain('super-secret-pw');
    expect(JSON.stringify(state)).not.toContain('super-secret-pw');
    expect(JSON.stringify([...meta.files.values()])).not.toContain('super-secret-pw');
    expect(JSON.stringify([...credentials.entries.values()])).toContain('super-secret-pw');

    const savedMeta = JSON.parse(meta.files.values().next().value as string);
    expect(savedMeta.username).toBe('Alice');
    expect(JSON.stringify(savedMeta)).not.toContain('super-secret-pw');
  });

  it('maps every login failure to a plain-language message without echoing the password', async () => {
    const reasons: LoginFailureReason[] = [
      'invalid_credentials',
      'unregistered',
      'rate_limited',
      'moderated',
      'network_unreachable',
      'server_error',
    ];
    const messages: string[] = [];

    for (const reason of reasons) {
      const password = `pw-${reason}-9834`;
      const login = makeLogin(async () => ({
        ok: false,
        reason,
        serverMessage: `Server said: ${password} is wrong`,
      }));
      const { credentials, transport, session } = createHarness({ login });

      const pending = session.signIn('Alice', password);
      await session.handleServerMessage(CHALLSTR);
      await pending;

      const state = session.get();
      expect(state.connectionState).toBe('disconnected');
      expect(state.lastError).toBeTruthy();
      expect(state.lastError!.toLowerCase()).not.toContain('undefined');
      expect(state.lastError!).not.toContain(password);
      expect(JSON.stringify(state)).not.toContain(password);
      expect(credentials.store).not.toHaveBeenCalled();
      expect(transport.send).not.toHaveBeenCalled();
      messages.push(state.lastError!);

      // No automatic retry on a subsequent challstr broadcast.
      await session.handleServerMessage('|challstr|999|other');
      expect(login).toHaveBeenCalledTimes(1);
    }

    expect(new Set(messages).size).toBe(reasons.length);
    expect(plainLanguageLoginError('invalid_credentials')).toMatch(/username or password/i);
    expect(plainLanguageLoginError('unregistered')).toMatch(/not registered/i);
    expect(plainLanguageLoginError('network_unreachable')).toMatch(/reach|connection/i);
  });

  it('rejects assertions containing protocol-breaking characters and keeps the session disconnected', async () => {
    const login = makeLogin(async () => ({ ok: true as const, assertion: 'bad\n|/trn Evil' }));
    const { transport, credentials, session } = createHarness({ login });

    const pending = session.signIn('Alice', 'pw');
    await session.handleServerMessage(CHALLSTR);
    await pending;

    expect(transport.send).not.toHaveBeenCalled();
    expect(credentials.store).not.toHaveBeenCalled();
    expect(session.get().connectionState).toBe('disconnected');
    expect(session.get().lastError).toBeTruthy();
  });
});

describe('credential storage, sign-out cleanup, and account-switch isolation (FR-003, FR-044)', () => {
  it('stores on sign-in, deletes on sign-out, and clears all in-memory session state', async () => {
    const { credentials, meta, transport, session } = createHarness();
    await signInViaChallstr(session, 'Alice', 'pw');

    expect(credentials.entries.get(`${SERVER_KEY}\u0000Alice`)).toBe('pw');
    const signedInSessionId = session.get().sessionId;
    expect(signedInSessionId).toBeTruthy();

    await session.signOut();

    expect(credentials.delete).toHaveBeenCalledWith(SERVER_KEY, 'Alice');
    expect(credentials.entries.size).toBe(0);
    expect(meta.remove).toHaveBeenCalled();
    expect(meta.files.size).toBe(0);
    expect(transport.disconnect).toHaveBeenCalled();
    const state = session.get();
    expect(state.username).toBe('');
    expect(state.credentialKey).toBe('');
    expect(state.sessionId).toBeNull();
    expect(state.connectionState).toBe('disconnected');
    expect(state.conflictNotice).toBeNull();
    expect(state.moderationNotice).toBeNull();
    expect(state.lastError).toBeNull();
  });

  it('isolates accounts across an account switch without exposing the previous session', async () => {
    const { credentials, transport, login, session } = createHarness();
    await signInViaChallstr(session, 'Alice', 'alice-pw');
    await session.handleServerMessage(
      '|nametaken|Alice|Your account is already registered to another session.',
    );
    const aliceSession = session.get();
    expect(aliceSession.sessionId).toBeNull();
    transport.send.mockClear();
    login.mockClear();

    await session.signOut();
    await signInViaChallstr(session, 'Bob', 'bob-pw');

    expect(credentials.entries.get(`${SERVER_KEY}\u0000Bob`)).toBe('bob-pw');
    expect(credentials.entries.has(`${SERVER_KEY}\u0000Alice`)).toBe(false);
    expect(login).toHaveBeenCalledTimes(1);
    expect(login.mock.calls[0]?.[0].username).toBe('Bob');
    expect(login.mock.calls[0]?.[0].password).toBe('bob-pw');
    expect(transport.send).toHaveBeenLastCalledWith('|/trn Bob,0,assert-1');
    const state = session.get();
    expect(state.username).toBe('Bob');
    expect(state.credentialKey).toBe('Battle Lens:sim3.psim.us:Bob');
    expect(state.conflictNotice).toBeNull();
    expect(state.moderationNotice).toBeNull();
    expect(state.lastError).toBeNull();
  });
});

describe('launch restore, reconnects, disconnects, and conflicts (FR-003-FR-005, FR-048)', () => {
  it('restores a saved session with exactly one sign-in attempt per launch', async () => {
    const { credentials, meta, transport, login, session } = createHarness();
    await signInViaChallstr(session, 'Alice', 'stored-pw');
    const firstSessionId = session.get().sessionId;

    // Simulate an app restart with fresh in-memory state but the same credential/meta stores.
    const restarted = createSessionStore({
      server: { mode: 'official' },
      credentials,
      meta,
      transport,
      login: login as never,
    });
    transport.connect.mockClear();
    transport.send.mockClear();
    login.mockClear();

    const restoring = restarted.restoreOnLaunch();
    await vi.waitFor(() => expect(transport.connect).toHaveBeenCalledTimes(1));
    expect(restarted.get().connectionState).toBe('reconnecting');
    expect(restarted.get().username).toBe('Alice');

    await restarted.handleServerMessage('|challstr|777|restore');
    await expect(restoring).resolves.toBe(true);

    expect(credentials.load).toHaveBeenCalledWith(SERVER_KEY, 'Alice');
    expect(login).toHaveBeenCalledTimes(1);
    expect(login.mock.calls[0]?.[0]).toMatchObject({
      username: 'Alice',
      password: 'stored-pw',
      challstr: '777|restore',
    });
    expect(transport.send).toHaveBeenCalledWith('|/trn Alice,0,assert-1');
    expect(restarted.get().connectionState).toBe('connected');
    expect(restarted.get().username).toBe('Alice');
    expect(firstSessionId).toBeTruthy();

    // A second restore call in the same launch never starts another attempt.
    await expect(restarted.restoreOnLaunch()).resolves.toBe(false);
    await restarted.handleServerMessage('|challstr|888|second');
    expect(transport.connect).toHaveBeenCalledTimes(1);
    expect(login).toHaveBeenCalledTimes(1);
  });

  it('leaves the saved username disconnected after a failed restore and requires an explicit reconnect', async () => {
    const { credentials, meta, transport, login } = createHarness();
    const seeded = createSessionStore({
      server: { mode: 'official' },
      credentials,
      meta,
      transport,
      login: login as never,
    });
    await signInViaChallstr(seeded, 'Alice', 'stored-pw');
    login.mockReset();
    login.mockResolvedValueOnce({
      ok: false,
      reason: 'network_unreachable',
      serverMessage: 'offline',
    });
    transport.connect.mockClear();
    transport.send.mockClear();

    const restarted = createSessionStore({
      server: { mode: 'official' },
      credentials,
      meta,
      transport,
      login: login as never,
    });
    const restoring = restarted.restoreOnLaunch();
    await vi.waitFor(() => expect(transport.connect).toHaveBeenCalledTimes(1));
    await restarted.handleServerMessage('|challstr|55|restore');
    await expect(restoring).resolves.toBe(false);

    const failedState = restarted.get();
    expect(failedState.connectionState).toBe('disconnected');
    expect(failedState.username).toBe('Alice');
    expect(failedState.lastError).toMatch(/reach|connection/i);
    expect(credentials.delete).not.toHaveBeenCalled();
    expect(credentials.entries.has(`${SERVER_KEY}\u0000Alice`)).toBe(true);
    expect(transport.send).not.toHaveBeenCalled();

    // No retry on second restore call or on any server traffic.
    await restarted.restoreOnLaunch();
    await restarted.handleServerMessage('|challstr|66|again');
    expect(login).toHaveBeenCalledTimes(1);
    expect(transport.connect).toHaveBeenCalledTimes(1);

    // Explicit reconnect succeeds using the stored credential.
    const reconnecting = restarted.reconnect();
    await vi.waitFor(() => expect(transport.connect).toHaveBeenCalledTimes(2));
    expect(restarted.get().connectionState).toBe('reconnecting');
    await restarted.handleServerMessage('|challstr|77|reconnect');
    await expect(reconnecting).resolves.toBe(true);
    expect(login).toHaveBeenCalledTimes(2);
    expect(restarted.get().connectionState).toBe('connected');
  });

  it('never automatically signs in after disconnect, kick, conflict, or sign-out', async () => {
    const { credentials, transport, login, session } = createHarness();
    await signInViaChallstr(session, 'Alice', 'pw');
    expect(session.get().connectionState).toBe('connected');

    session.handleWsClose({ code: 1006, reason: 'connection_error' });
    expect(session.get().connectionState).toBe('disconnected');
    const connectCalls = transport.connect.mock.calls.length;
    const loginCalls = login.mock.calls.length;

    await session.handleServerMessage('|challstr|after-close|1');
    expect(transport.connect).toHaveBeenCalledTimes(connectCalls);
    expect(login).toHaveBeenCalledTimes(loginCalls);

    // Kick: faithful moderation notice, disconnected, no reconnect/login attempt.
    await session.handleServerMessage('|kick|You were kicked by a moderator for rule violations.');
    expect(session.get().connectionState).toBe('disconnected');
    expect(session.get().moderationNotice).toBe(
      'You were kicked by a moderator for rule violations.',
    );
    expect(transport.connect).toHaveBeenCalledTimes(connectCalls);
    expect(login).toHaveBeenCalledTimes(loginCalls);

    // Conflict (nametaken): explain and wait for explicit reconnect.
    const next = createHarness();
    await signInViaChallstr(next.session, 'Alice', 'pw');
    await next.session.handleServerMessage(
      '|nametaken|Alice|Your account is already registered to another session.',
    );
    const conflict = next.session.get();
    expect(conflict.connectionState).toBe('disconnected');
    expect(conflict.conflictNotice).toBeTruthy();
    expect(conflict.conflictNotice).toContain('Your account is already registered');
    expect(conflict.conflictNotice).toMatch(/another|elsewhere|conflict/i);
    expect(conflict.sessionId).toBeNull();
    expect(next.transport.connect).toHaveBeenCalledTimes(1);
    expect(next.login).toHaveBeenCalledTimes(1);
    await next.session.handleServerMessage('|challstr|should-not-retry');
    expect(next.login).toHaveBeenCalledTimes(1);
    expect(credentials.entries.has(`${SERVER_KEY}\u0000Alice`)).toBe(true);

    // Explicit reconnect is the only path after conflict.
    const retrying = next.session.reconnect();
    await vi.waitFor(() => expect(next.transport.connect).toHaveBeenCalledTimes(2));
    await next.session.handleServerMessage('|challstr|99|explicit');
    await expect(retrying).resolves.toBe(true);
    expect(next.session.get().conflictNotice).toBeNull();
    expect(next.session.get().connectionState).toBe('connected');

    // Sign-out clears credentials and never auto-signs in afterwards.
    await next.session.signOut();
    await next.session.handleServerMessage('|challstr|100|after-signout');
    expect(next.login).toHaveBeenCalledTimes(2);
    expect(next.session.get().username).toBe('');
  });
});

describe('moderation notices and blocked actions (FR-049, FR-051)', () => {
  it('renders moderation notices verbatim and blocks affected gameplay actions without retry', async () => {
    const { transport, session } = createHarness();
    await signInViaChallstr(session, 'Alice', 'pw');

    const notice = 'You are locked from the Monotype ladder for 30 minutes.';
    await session.handleServerMessage(`|popup|${notice}`);

    const state = session.get();
    expect(state.moderationNotice).toBe(notice);
    expect(session.isActionBlocked()).toBe(true);
    expect(state.moderationBlocked).toBe(true);
    expect(state.connectionState).toBe('connected'); // still connected, unable to perform blocked actions

    const sendCalls = transport.send.mock.calls.length;
    const client = new ShowdownProtocolClient(
      (message) => transport.send(message),
      () => !session.isActionBlocked(),
    );
    await expect(client.joinQueue('packed-team')).rejects.toThrow(/blocked/i);
    expect(transport.send).toHaveBeenCalledTimes(sendCalls);
    await expect(session.signIn('Alice', 'pw')).rejects.toThrow(/blocked/i);
    expect(transport.send).toHaveBeenCalledTimes(sendCalls);

    // Sign-out clears the account-scoped moderation block.
    await session.signOut();
    expect(session.get().moderationNotice).toBeNull();
    expect(session.isActionBlocked()).toBe(false);
  });

  it('surfaces server broadcasts and announcements without filtering or alteration', async () => {
    const { session } = createHarness();
    await signInViaChallstr(session, 'Alice', 'pw');

    const broadcast = '|raw|<b>Server maintenance starts in 10 minutes.</b>';
    await session.handleServerMessage(broadcast);
    expect(session.get().serverMessages).toContain(broadcast);
    expect(session.get().serverMessages).toContain(
      '<b>Server maintenance starts in 10 minutes.</b>',
    );
  });
});

describe('server format updates and moderation filtering', () => {
  it('replaces advertised format ids from every |formats| message, including removed formats and empty lists', async () => {
    const { session } = createHarness();
    await signInViaChallstr(session, 'Alice', 'pw');

    await session.handleServerMessage(
      '|formats|,1|Ladders|[Gen 9] OU|[Gen 9] Monotype,0|,2|Other Formats|[Gen 8] OU,f|',
    );
    expect(session.get().advertisedFormatIds).toEqual(
      expect.arrayContaining(['gen9ou', 'gen9monotype', 'gen8ou']),
    );
    expect(session.get().advertisedFormats).toEqual([
      expect.objectContaining({
        id: 'gen9ou',
        name: '[Gen 9] OU',
        section: 'Ladders',
        column: 1,
        flags: expect.objectContaining({ searchShow: true, challengeShow: true }),
      }),
      expect.objectContaining({
        id: 'gen9monotype',
        section: 'Ladders',
        column: 1,
        flags: expect.objectContaining({ searchShow: false, challengeShow: false }),
      }),
      expect.objectContaining({
        id: 'gen8ou',
        name: '[Gen 8] OU',
        section: 'Other Formats',
        column: 2,
        flags: expect.objectContaining({ searchShow: true, challengeShow: true }),
      }),
    ]);

    // A later server list without Monotype replaces the previous list instead of merging into it.
    await session.handleServerMessage('|formats|[Gen 9] OU|,1|Ladders|');
    expect(session.get().advertisedFormatIds).toEqual(['gen9ou']);
    expect(session.get().advertisedFormatIds).not.toContain('gen9monotype');
    expect(session.get().advertisedFormats?.map((format) => format.id)).toEqual(['gen9ou']);

    // A valid empty format list clears availability entirely.
    await session.handleServerMessage('|formats|');
    expect(session.get().advertisedFormatIds).toEqual([]);
    expect(session.get().advertisedFormats).toEqual([]);
  });

  it('does not treat ordinary rejections, chat, or broadcasts as account moderation', async () => {
    const { session, transport } = createHarness();
    await signInViaChallstr(session, 'Alice', 'pw');

    await session.handleServerMessage('|popup|Your team contains a banned Pokémon.');
    expect(session.isActionBlocked()).toBe(false);
    expect(session.get().moderationBlocked).toBe(false);

    await session.handleServerMessage('|popup|You cannot use a disabled move.');
    expect(session.isActionBlocked()).toBe(false);

    await session.handleServerMessage('|raw|Player Bob was banned from the lobby.');
    expect(session.isActionBlocked()).toBe(false);

    const sentBefore = transport.send.mock.calls.length;
    await session.handleServerMessage('|popup|You are muted for 5 minutes.');
    expect(session.isActionBlocked()).toBe(true);
    expect(session.get().moderationNotice).toBe('You are muted for 5 minutes.');
    expect(transport.send.mock.calls.length).toBe(sentBefore);
  });

  it('refuses explicit reconnect while moderation-blocked and explains how to clear it', async () => {
    const { session, login, transport } = createHarness();
    await signInViaChallstr(session, 'Alice', 'pw');
    await session.handleServerMessage(
      '|popup|You are locked from the Monotype ladder for 30 minutes.',
    );
    const connectCalls = transport.connect.mock.calls.length;
    const loginCalls = login.mock.calls.length;

    await expect(session.reconnect()).resolves.toBe(false);
    expect(transport.connect).toHaveBeenCalledTimes(connectCalls);
    expect(login).toHaveBeenCalledTimes(loginCalls);
    expect(session.get().lastError).toMatch(/moderation|sign out/i);
    expect(session.get().connectionState).toBe('disconnected');
  });
});

describe('outgoing protocol message inventory (FR-015, FR-048, contracts/desktop-ipc.md)', () => {
  it('builds only documented message forms and never queues another format', () => {
    expect(buildTrnMessage('Alice', 'assert')).toBe('|/trn Alice,0,assert');
    expect(buildQueueMessages('PACKED')).toEqual(['|/utm PACKED', '|/search gen9monotype']);
    expect(buildCancelSearchMessage()).toBe('|/cancelsearch');
    expect(buildValidateMessages('PACKED')).toEqual(['|/utm PACKED', '|/vtm gen9monotype']);
    expect(buildUndoMessage('battle-gen9monotype-1', 12)).toBe('battle-gen9monotype-1|/undo |12');
    expect(buildTeamChoiceMessage('battle-gen9monotype-1', [2, 1, 3, 4, 5, 6])).toBe(
      'battle-gen9monotype-1|/choose team 213456',
    );
    expect(buildMoveMessage('battle-gen9monotype-1', 2)).toBe(
      'battle-gen9monotype-1|/choose move 2',
    );
    expect(buildSwitchMessage('battle-gen9monotype-1', 4)).toBe(
      'battle-gen9monotype-1|/choose switch 4',
    );
    expect(buildForfeitMessage('battle-gen9monotype-1')).toBe('battle-gen9monotype-1|/forfeit');
    expect(buildTimerMessage('battle-gen9monotype-1', 'start')).toBe(
      'battle-gen9monotype-1|/timer start',
    );
    expect(buildTimerMessage('battle-gen9monotype-1', 'stop')).toBe(
      'battle-gen9monotype-1|/timer stop',
    );
    expect(() => buildTimerMessage('battle-gen9monotype-1', 'pause' as never)).toThrow(
      /timer_action_invalid/i,
    );

    expect(buildQueueMessages('PACKED', 'gen9ou')).toEqual(['|/utm PACKED', '|/search gen9ou']);
    expect(buildValidateMessages('PACKED', 'gen9ou')).toEqual(['|/utm PACKED', '|/vtm gen9ou']);
    expect(buildQueueMessages('', 'gen9randombattle')).toEqual([
      '|/utm null',
      '|/search gen9randombattle',
    ]);
    expect(() => buildQueueMessages('PACKED', 'bad format!')).toThrow(/format/i);
    expect(() => buildValidateMessages('PACKED', 'bad format!')).toThrow(/format/i);
    expect(() => buildTrnMessage('Alice', 'bad\n|/search gen9ou')).toThrow();
    expect(() => buildQueueMessages('line1\nline2')).toThrow();
    expect(() => buildMoveMessage('battle-1', 0)).toThrow();
    expect(() => buildMoveMessage('battle-1', 5)).toThrow();
    expect(() => buildSwitchMessage('battle-1', 7)).toThrow();
    expect(() => buildTeamChoiceMessage('battle-1', [1, 2, 3, 3, 4, 5])).toThrow();
    expect(() => buildTeamChoiceMessage('battle-1', [1, 2, 3])).toThrow();

    expect(OUTGOING_MESSAGE_INVENTORY.length).toBeGreaterThanOrEqual(9);
    expect(OUTGOING_MESSAGE_INVENTORY.join('\n')).toContain('/utm');
    expect(OUTGOING_MESSAGE_INVENTORY.join('\n')).toContain('/search');
    expect(OUTGOING_MESSAGE_INVENTORY.join('\n')).toContain('/cancelsearch');
    expect(OUTGOING_MESSAGE_INVENTORY.join('\n')).toContain('/choose');
    expect(OUTGOING_MESSAGE_INVENTORY.join('\n')).toContain('/forfeit');
    expect(OUTGOING_MESSAGE_INVENTORY.join('\n')).toContain('/timer start');
  });

  it('sends queue, cancel, validation, team preview, move, switch, and forfeit only when explicitly invoked', async () => {
    const sent: string[] = [];
    const client = new ShowdownProtocolClient(async (message) => {
      sent.push(message);
    });

    expect(sent).toEqual([]); // constructing the client never sends anything
    await client.joinQueue('PACKED');
    await client.cancelQueue();
    await client.validateTeam('PACKED');
    await client.chooseTeam('battle-gen9monotype-2', [1, 2, 3, 4, 5, 6]);
    await client.chooseMove('battle-gen9monotype-2', 1);
    await client.chooseSwitch('battle-gen9monotype-2', 3);
    await client.cancelChoice('battle-gen9monotype-2', 9);
    await client.forfeit('battle-gen9monotype-2');
    await client.leaveRoom('battle-gen9monotype-2');

    expect(sent).toEqual([
      '|/utm PACKED',
      '|/search gen9monotype',
      '|/cancelsearch',
      '|/utm PACKED',
      '|/vtm gen9monotype',
      'battle-gen9monotype-2|/choose team 123456',
      'battle-gen9monotype-2|/choose move 1',
      'battle-gen9monotype-2|/choose switch 3',
      'battle-gen9monotype-2|/undo |9',
      'battle-gen9monotype-2|/forfeit',
      'battle-gen9monotype-2|/leave',
    ]);
  });

  it('refuses gameplay sends when the guard says the session is not connected', async () => {
    const sent: string[] = [];
    const client = new ShowdownProtocolClient(
      async (message) => {
        sent.push(message);
      },
      () => false,
    );
    await expect(client.joinQueue('PACKED')).rejects.toThrow(/not connected|blocked/i);
    await expect(client.chooseMove('battle-1', 1)).rejects.toThrow(/not connected|blocked/i);
    expect(sent).toEqual([]);
  });
});
