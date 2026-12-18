// Account Session state machine and auth service (FR-001-FR-005, FR-044, FR-048, FR-049).
//
// Password handling: the password exists only transiently inside a login attempt (and is passed
// straight to the credential store/login IPC); it is never placed in AccountSession state, meta
// storage, error text, or logs. Credentials live only in the OS credential store via the Rust
// credentials commands.

import {
  extractAdvertisedFormats,
  type AdvertisedFormat,
} from '../../../coach/src/protocol/stream';
import {
  credentialsDelete,
  credentialsLoad,
  credentialsStore,
  login as ipcLogin,
  storageDelete,
  storageRead,
  storageWrite,
  wsConnect,
  wsDisconnect,
  wsSend,
  type LoginInput,
  type LoginResult,
  type ServerMode,
} from '../net/ipc';
import { CLIENT_NAME, CLIENT_VERSION, buildTrnMessage } from '../net/showdown-client';

export const OFFICIAL_WS_URL = 'wss://sim3.psim.us/showdown/websocket';
export const OFFICIAL_LOGIN_URL = 'https://play.pokemonshowdown.com/api/login';
export const SESSION_META_PATH = 'session.json';

export type ConnectionState = 'connected' | 'reconnecting' | 'disconnected';

export type LoginFailureReason = Extract<LoginResult, { ok: false }>['reason'];

export interface AccountSession {
  username: string;
  credentialKey: string;
  serverUrl: string;
  connectionState: ConnectionState;
  sessionId: string | null;
  conflictNotice: string | null;
  serverMode: ServerMode;
  credentialStored: boolean;
  lastError: string | null;
  moderationNotice: string | null;
  moderationBlocked: boolean;
  advertisedFormatIds: string[];
  /** Structured server format list with section, column, and display flags when received. */
  advertisedFormats?: AdvertisedFormat[];
  serverMessages: string[];
}

export interface ServerConfig {
  mode: ServerMode;
  localServerUrl?: string | null;
  localLoginUrl?: string | null;
}

export interface ResolvedServer {
  mode: ServerMode;
  wsUrl: string;
  loginUrl: string;
  serverKey: string;
}

export interface CredentialStore {
  store(server: string, username: string, password: string): Promise<void>;
  load(server: string, username: string): Promise<string | null>;
  delete(server: string, username: string): Promise<void>;
}

export interface SessionMetaStorage {
  read(path: string): Promise<string | null>;
  write(path: string, contents: string): Promise<void>;
  remove(path: string): Promise<void>;
}

export interface SessionTransport {
  connect(opts: { url: string; clientName: string; clientVersion: string }): Promise<void>;
  send(message: string): Promise<void>;
  disconnect(): Promise<void>;
}

export interface SessionMeta {
  username: string;
  serverKey: string;
  serverMode: ServerMode;
  serverUrl: string;
}

export interface SessionOptions {
  server?: ServerConfig;
  credentials?: CredentialStore;
  meta?: SessionMetaStorage;
  transport?: SessionTransport;
  login?: (input: LoginInput) => Promise<LoginResult>;
}

export function credentialKey(server: string, username: string): string {
  return `Battle Lens:${server}:${username}`;
}

function deriveLocalLoginUrl(wsUrl: string): string {
  if (!wsUrl) return '';
  try {
    const parsed = new URL(wsUrl);
    parsed.protocol = parsed.protocol === 'wss:' ? 'https:' : 'http:';
    parsed.pathname = parsed.pathname.replace(/\/showdown\/websocket\/?$/, '');
    parsed.search = '';
    parsed.hash = '';
    return new URL('/api/login', parsed).toString();
  } catch {
    return '';
  }
}

function deriveServerKey(wsUrl: string): string {
  if (!wsUrl) return 'local';
  try {
    return new URL(wsUrl).host || wsUrl;
  } catch {
    return wsUrl;
  }
}

export function resolveServerConfig(config: ServerConfig = { mode: 'official' }): ResolvedServer {
  if (config.mode === 'local') {
    const wsUrl = (config.localServerUrl ?? '').trim();
    const loginUrl = (config.localLoginUrl ?? '').trim() || deriveLocalLoginUrl(wsUrl);
    return {
      mode: 'local',
      wsUrl,
      loginUrl,
      serverKey: deriveServerKey(wsUrl),
    };
  }
  return {
    mode: 'official',
    wsUrl: OFFICIAL_WS_URL,
    loginUrl: OFFICIAL_LOGIN_URL,
    serverKey: deriveServerKey(OFFICIAL_WS_URL),
  };
}

export function plainLanguageLoginError(reason: LoginFailureReason): string {
  switch (reason) {
    case 'invalid_credentials':
      return 'The username or password is incorrect. Check your details and try again.';
    case 'unregistered':
      return 'That username is not registered on Pokémon Showdown. Create the account on the official site first.';
    case 'rate_limited':
      return 'Too many sign-in attempts. Wait a moment before trying again.';
    case 'moderated':
      return 'This account is currently restricted by Pokémon Showdown moderation.';
    case 'network_unreachable':
      return 'Could not reach the Pokémon Showdown server. Check your connection and try again.';
    case 'server_error':
      return 'The Pokémon Showdown server returned an error. Try again later.';
    default:
      return 'Sign-in failed. Try again.';
  }
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/** Remove secret material and line breaks from any server-provided error text. */
export function sanitizeLoginMessage(message: unknown, password: string): string {
  if (typeof message !== 'string') return '';
  const secret = password || '';
  let text = message.replace(/[\r\n]+/g, ' ').trim();
  if (secret.length > 0) {
    text = text.replace(new RegExp(escapeRegExp(secret), 'gi'), '[redacted]');
  }
  return text.slice(0, 240);
}

const defaultCredentials: CredentialStore = {
  store: (server, username, password) => credentialsStore(server, username, password),
  load: (server, username) => credentialsLoad(server, username),
  delete: (server, username) => credentialsDelete(server, username),
};

const defaultMeta: SessionMetaStorage = {
  read: (path) => storageRead(path),
  write: (path, contents) => storageWrite(path, contents),
  remove: (path) => storageDelete(path),
};

const defaultTransport: SessionTransport = {
  connect: (opts) => wsConnect(opts),
  send: (message) => wsSend(message),
  disconnect: () => wsDisconnect(),
};

type PendingKind = 'signin' | 'restore' | 'reconnect';

interface PendingAuth {
  kind: PendingKind;
  username: string;
  password?: string;
  persistCredential: boolean;
  stage: 'connecting' | 'login';
  connected: boolean;
  challstr: string | null;
  resolve: (ok: boolean) => void;
  reject: (error: Error) => void;
}

type SessionListener = (state: AccountSession) => void;

function initialSessionState(server: ResolvedServer): AccountSession {
  return {
    username: '',
    credentialKey: '',
    serverUrl: server.wsUrl,
    connectionState: 'disconnected',
    sessionId: null,
    conflictNotice: null,
    serverMode: server.mode,
    credentialStored: false,
    lastError: null,
    moderationNotice: null,
    moderationBlocked: false,
    advertisedFormatIds: [],
    advertisedFormats: [],
    serverMessages: [],
  };
}

export class SessionStore {
  private readonly credentials: CredentialStore;
  private readonly meta: SessionMetaStorage;
  private readonly transport: SessionTransport;
  private readonly login: (input: LoginInput) => Promise<LoginResult>;
  private server: ResolvedServer;
  private state: AccountSession;
  private pending: PendingAuth | null = null;
  private launchRestoreAttempted = false;
  private sessionCounter = 0;
  private readonly listeners = new Set<SessionListener>();

  constructor(options: SessionOptions = {}) {
    this.credentials = options.credentials ?? defaultCredentials;
    this.meta = options.meta ?? defaultMeta;
    this.transport = options.transport ?? defaultTransport;
    this.login = options.login ?? ipcLogin;
    this.server = resolveServerConfig(options.server ?? { mode: 'official' });
    this.state = initialSessionState(this.server);
  }

  get(): AccountSession {
    return {
      ...this.state,
      advertisedFormatIds: [...this.state.advertisedFormatIds],
      advertisedFormats: (this.state.advertisedFormats ?? []).map((format) => ({
        ...format,
        flags: { ...format.flags },
      })),
      serverMessages: [...this.state.serverMessages],
    };
  }

  getServer(): ResolvedServer {
    return { ...this.server };
  }

  setServer(config: ServerConfig): void {
    this.server = resolveServerConfig(config);
    this.state = { ...this.state, serverUrl: this.server.wsUrl, serverMode: this.server.mode };
    this.notify();
  }

  subscribe(listener: SessionListener): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  /** True only when a moderation control blocks gameplay/auth actions (not merely disconnected). */
  isActionBlocked(): boolean {
    return this.state.moderationBlocked;
  }

  async signIn(username: string, password: string): Promise<boolean> {
    if (this.state.moderationBlocked) {
      throw new Error('action_blocked: a moderation restriction is active on this account');
    }
    const cleanUsername = username.trim();
    if (!cleanUsername || typeof password !== 'string' || password.length === 0) {
      this.state = {
        ...this.state,
        connectionState: 'disconnected',
        lastError: 'Enter your username and password to sign in.',
      };
      this.notify();
      return false;
    }
    return this.startAuth('signin', cleanUsername, password, true);
  }

  async restoreOnLaunch(): Promise<boolean> {
    if (this.launchRestoreAttempted) return false;
    this.launchRestoreAttempted = true;
    if (this.state.moderationBlocked) return false;
    const meta = await this.readMeta();
    if (!meta || !meta.username) return false;
    if (meta.serverKey !== this.server.serverKey) return false;
    return this.startAuth('restore', meta.username, undefined, false);
  }

  async reconnect(): Promise<boolean> {
    if (this.state.moderationBlocked) {
      this.state = {
        ...this.state,
        connectionState: 'disconnected',
        lastError:
          'Reconnect is blocked while a moderation restriction is active. Sign out to clear the saved session.',
      };
      this.notify();
      return false;
    }
    const meta = await this.readMeta();
    const username = this.state.username || meta?.username || '';
    if (!username) {
      this.state = {
        ...this.state,
        connectionState: 'disconnected',
        lastError: 'No saved account is available. Sign in with your username and password.',
      };
      this.notify();
      return false;
    }
    return this.startAuth('reconnect', username, undefined, false);
  }

  async signOut(): Promise<void> {
    const username = this.state.username;
    const stored = this.state.credentialStored;
    if (username && stored) {
      try {
        await this.credentials.delete(this.server.serverKey, username);
      } catch {
        // Sign-out still clears in-memory state if the credential entry is already absent.
      }
    }
    try {
      await this.meta.remove(SESSION_META_PATH);
    } catch {
      // Meta storage cleanup is best-effort; no secret is stored there.
    }
    try {
      await this.transport.disconnect();
    } catch {
      // Ignore transport close errors during sign-out.
    }
    if (this.pending) {
      const pending = this.pending;
      this.pending = null;
      pending.resolve(false);
    }
    this.state = initialSessionState(this.server);
    this.notify();
  }

  handleWsClose(_event?: { code?: number; reason?: string }): void {
    if (this.pending) {
      this.failPending(
        'network_unreachable',
        undefined,
        'The connection closed before sign-in completed. Use Reconnect to try again.',
      );
      return;
    }
    if (this.state.connectionState !== 'disconnected') {
      this.state = {
        ...this.state,
        connectionState: 'disconnected',
        sessionId: null,
        lastError:
          'The connection to the Pokémon Showdown server was lost. Use Reconnect to sign in again.',
      };
      this.notify();
    }
  }

  handleTransportError(message: string): void {
    const clean = sanitizeLoginMessage(message, '');
    this.state = {
      ...this.state,
      lastError: clean
        ? `Connection error: ${clean}`
        : 'The connection to the Pokémon Showdown server reported an error.',
    };
    this.notify();
  }

  async handleServerMessage(text: string): Promise<void> {
    if (typeof text !== 'string') return;
    const normalized = text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
    for (const rawLine of normalized.split('\n')) {
      const line = rawLine.trimEnd();
      if (!line) continue;
      if (line.startsWith('>')) continue;
      if (!line.startsWith('|')) {
        // Plain room text is retained for faithful rendering, never interpreted as auth.
        this.pushServerMessage(line);
        continue;
      }
      const parts = line.split('|');
      const cmd = parts[1] ?? '';
      if (cmd === 'challstr') {
        const challstr = line.slice('|challstr|'.length);
        if (this.pending) {
          this.pending.challstr = challstr;
          if (this.pending.connected && this.pending.stage === 'connecting') {
            await this.runLogin();
          }
        }
        continue;
      }
      if (cmd === 'nametaken') {
        const serverMessage = parts.slice(3).join('|') || 'Your account was signed in elsewhere.';
        const conflictNotice =
          'Your account was signed in somewhere else, so this session ended. ' +
          `Server message: ${serverMessage} Choose Reconnect to sign in again.`;
        this.state = {
          ...this.state,
          connectionState: 'disconnected',
          sessionId: null,
          conflictNotice,
        };
        this.notify();
        await this.safeDisconnect();
        if (this.pending) {
          const pending = this.pending;
          this.pending = null;
          pending.resolve(false);
        }
        continue;
      }
      if (cmd === 'kick') {
        const reason = line.slice('|kick|'.length) || 'The server ended your session.';
        this.state = {
          ...this.state,
          connectionState: 'disconnected',
          sessionId: null,
          moderationNotice: reason,
          moderationBlocked: true,
        };
        this.notify();
        await this.safeDisconnect();
        if (this.pending) {
          const pending = this.pending;
          this.pending = null;
          pending.resolve(false);
        }
        continue;
      }
      if (cmd === 'raw') {
        const payload = line.slice('|raw|'.length);
        this.pushServerMessage(line);
        this.pushServerMessage(payload);
        if (isModerationText(payload, this.state.username)) {
          this.state = { ...this.state, moderationNotice: payload, moderationBlocked: true };
          this.notify();
        }
        continue;
      }
      if (
        cmd === 'popup' ||
        cmd === 'message' ||
        cmd === 'error' ||
        cmd === 'c' ||
        cmd === 'c:' ||
        cmd === 'chat' ||
        cmd === 'html' ||
        cmd === 'uhtml' ||
        cmd === 'uhtmlchange'
      ) {
        this.pushServerMessage(line);
        const payload = parts.slice(2).join('|');
        if (cmd === 'popup' && isModerationText(payload, this.state.username)) {
          this.state = { ...this.state, moderationNotice: payload, moderationBlocked: true };
          this.notify();
        }
        continue;
      }
      if (cmd === 'formats') {
        // A `|formats|` line carries the server's current complete format list; replace it so
        // removed formats (including gen9monotype) stop being advertised.
        const formats = extractAdvertisedFormats(line);
        this.state = {
          ...this.state,
          advertisedFormatIds: formats.map((format) => format.id),
          advertisedFormats: formats,
        };
        this.notify();
        continue;
      }
      if (cmd === 'updateuser') {
        // The session was confirmed by the server; keep the already-computed connected state.
        continue;
      }
    }
  }

  // ---- internals ----

  private startAuth(
    kind: PendingKind,
    username: string,
    password: string | undefined,
    persistCredential: boolean,
  ): Promise<boolean> {
    if (this.pending) {
      return Promise.reject(new Error('sign_in_in_progress'));
    }
    const previous = {
      username: this.state.username,
      credentialStored: this.state.credentialStored,
      connectionState: this.state.connectionState,
    };
    this.state = {
      ...this.state,
      username,
      credentialKey: credentialKey(this.server.serverKey, username),
      connectionState: 'reconnecting',
      sessionId: null,
      conflictNotice: null,
      lastError: null,
      moderationNotice: null,
      credentialStored: persistCredential ? false : previous.credentialStored,
      serverUrl: this.server.wsUrl,
      serverMode: this.server.mode,
      advertisedFormatIds: [],
      advertisedFormats: [],
    };
    this.notify();

    return new Promise<boolean>((resolve, reject) => {
      this.pending = {
        kind,
        username,
        password,
        persistCredential,
        stage: 'connecting',
        connected: false,
        challstr: null,
        resolve,
        reject,
      };
      void this.connectAndContinue(previous);
    });
  }

  private async connectAndContinue(previous: {
    username: string;
    credentialStored: boolean;
    connectionState: ConnectionState;
  }): Promise<void> {
    const pending = this.pending;
    if (!pending) return;

    if (previous.connectionState !== 'disconnected') {
      await this.safeDisconnect();
    }
    if (pending.kind === 'signin' && previous.username && previous.username !== pending.username) {
      // Account switch: remove the previous account's stored credential and saved meta first.
      if (previous.credentialStored) {
        try {
          await this.credentials.delete(this.server.serverKey, previous.username);
        } catch {
          // Previous credential could not be removed; in-memory isolation still holds.
        }
      }
      try {
        await this.meta.remove(SESSION_META_PATH);
      } catch {
        // Best effort.
      }
    }

    if (!this.server.wsUrl || (this.server.mode === 'local' && !this.server.loginUrl)) {
      await this.failPending(
        'network_unreachable',
        undefined,
        'No local server URL is configured. Set the local server address in Settings.',
      );
      return;
    }

    try {
      await this.transport.connect({
        url: this.server.wsUrl,
        clientName: CLIENT_NAME,
        clientVersion: CLIENT_VERSION,
      });
    } catch {
      await this.failPending('network_unreachable');
      return;
    }

    if (!this.pending) return;
    this.pending.connected = true;
    if (this.pending.challstr !== null) {
      await this.runLogin();
    }
  }

  private async runLogin(): Promise<void> {
    const pending = this.pending;
    if (!pending || pending.stage !== 'connecting' || !pending.connected) return;
    if (pending.challstr === null) return;
    pending.stage = 'login';

    let password = pending.password;
    const loadedFromStore = pending.kind !== 'signin';
    if (loadedFromStore) {
      try {
        password =
          (await this.credentials.load(this.server.serverKey, pending.username)) ?? undefined;
      } catch {
        await this.failPending(
          'network_unreachable',
          undefined,
          'Could not read the saved credential from your system credential store.',
        );
        return;
      }
      if (!password) {
        await this.failPending(
          'invalid_credentials',
          undefined,
          'No saved credential was found for this account. Sign in again with your username and password.',
        );
        return;
      }
    }
    if (!password) {
      await this.failPending('invalid_credentials');
      return;
    }

    const input: LoginInput = {
      serverMode: this.server.mode,
      username: pending.username,
      password,
      challstr: pending.challstr,
    };
    if (this.server.mode === 'local' && this.server.loginUrl) {
      input.localLoginUrl = this.server.loginUrl;
    }

    let result: LoginResult;
    try {
      result = await this.login(input);
    } catch {
      await this.failPending('network_unreachable', password);
      return;
    }
    password = undefined;
    pending.password = undefined;

    if (!this.pending) return;

    if (!result.ok) {
      await this.failPending(result.reason, input.password, undefined, result.serverMessage);
      return;
    }

    let trnMessage: string;
    try {
      trnMessage = buildTrnMessage(pending.username, result.assertion);
    } catch {
      await this.failPending(
        'server_error',
        input.password,
        'The server returned an invalid login response. Try again.',
      );
      return;
    }

    try {
      await this.transport.send(trnMessage);
    } catch {
      await this.failPending('network_unreachable', input.password);
      return;
    }

    const currentPending = this.pending;
    if (!currentPending) return;

    if (currentPending.persistCredential) {
      try {
        await this.credentials.store(
          this.server.serverKey,
          currentPending.username,
          input.password,
        );
        this.state = { ...this.state, credentialStored: true };
      } catch {
        this.state = { ...this.state, credentialStored: false };
      }
    } else {
      this.state = { ...this.state, credentialStored: true };
    }

    const meta: SessionMeta = {
      username: currentPending.username,
      serverKey: this.server.serverKey,
      serverMode: this.server.mode,
      serverUrl: this.server.wsUrl,
    };
    try {
      await this.meta.write(SESSION_META_PATH, JSON.stringify(meta, null, 2));
    } catch {
      // Meta persistence failure is non-fatal; the credential remains in Credential Manager.
    }

    this.sessionCounter += 1;
    this.state = {
      ...this.state,
      username: currentPending.username,
      credentialKey: credentialKey(this.server.serverKey, currentPending.username),
      connectionState: 'connected',
      sessionId: `session-${this.sessionCounter}`,
      conflictNotice: null,
      lastError: null,
      moderationNotice: null,
      moderationBlocked: false,
    };
    this.pending = null;
    currentPending.resolve(true);
    this.notify();
  }

  private async failPending(
    reason: LoginFailureReason,
    password?: string,
    overrideMessage?: string,
    serverMessage?: string,
  ): Promise<void> {
    const pending = this.pending;
    if (!pending) return;

    const baseMessage = overrideMessage ?? plainLanguageLoginError(reason);
    let text = baseMessage;
    if (!overrideMessage && serverMessage) {
      const sanitized = sanitizeLoginMessage(serverMessage, password ?? '');
      if (sanitized && !text.includes(sanitized)) {
        text = `${text} (${sanitized})`;
      }
    }

    const keepSaved = pending.kind !== 'signin';
    this.pending = null;
    this.state = {
      ...this.state,
      username: keepSaved ? pending.username : '',
      credentialKey: keepSaved ? credentialKey(this.server.serverKey, pending.username) : '',
      connectionState: 'disconnected',
      sessionId: null,
      lastError: text,
      credentialStored: keepSaved,
    };
    this.pending = null;
    await this.safeDisconnect();
    pending.resolve(false);
    this.notify();
  }

  private async readMeta(): Promise<SessionMeta | null> {
    try {
      const text = await this.meta.read(SESSION_META_PATH);
      if (!text) return null;
      const parsed = JSON.parse(text) as Partial<SessionMeta>;
      if (!parsed || typeof parsed.username !== 'string' || parsed.username.length === 0) {
        return null;
      }
      return {
        username: parsed.username,
        serverKey: typeof parsed.serverKey === 'string' ? parsed.serverKey : this.server.serverKey,
        serverMode: parsed.serverMode === 'local' ? 'local' : 'official',
        serverUrl: typeof parsed.serverUrl === 'string' ? parsed.serverUrl : this.server.wsUrl,
      };
    } catch {
      return null;
    }
  }

  private pushServerMessage(line: string): void {
    const next = [...this.state.serverMessages, line];
    this.state = {
      ...this.state,
      serverMessages: next.length > 500 ? next.slice(next.length - 500) : next,
    };
    this.notify();
  }

  private async safeDisconnect(): Promise<void> {
    try {
      await this.transport.disconnect();
    } catch {
      // Transport may already be closed.
    }
  }

  private notify(): void {
    const snapshot = this.get();
    for (const listener of this.listeners) listener(snapshot);
  }
}

/**
 * True only for account-directed moderation language. Ordinary popups/chat/broadcasts that merely
 * mention words like "banned" (for example a team-validation rejection) must not block gameplay.
 */
export function isModerationText(text: string, username = ''): boolean {
  const action =
    '(?:muted?|locked?|banned?|kicked?|rate[- ]?limited?|restricted|suspended|punished?)';
  const subjects = ['you', 'your account', 'this account', 'account'];
  if (username) subjects.push(escapeRegExp(username));
  const subject = `(?:${subjects.join('|')})`;
  const direct = new RegExp(`\\b${subject}\\b[^.!?\\n]{0,100}\\b${action}\\b`, 'i');
  const passive = new RegExp(`\\b${action}\\b[^.!?\\n]{0,100}\\b${subject}\\b`, 'i');
  return direct.test(text) || passive.test(text);
}

export function createSessionStore(options: SessionOptions = {}): SessionStore {
  return new SessionStore(options);
}

/** Default shared session store used by the app. */
export const sessionStore = createSessionStore();
