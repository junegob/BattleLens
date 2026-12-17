// @vitest-environment node
// T053 local-server integration scenario (quickstart Scenario 4).
//
// Spins up an in-process, loopback-only mock Showdown server (HTTP login endpoint + minimal
// WebSocket protocol server) with a fixed test account so the complete US2 flow runs without
// contacting the official server or using real credentials.

import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { createHash } from 'node:crypto';
import {
  createServer,
  request as httpRequest,
  type IncomingMessage,
  type ServerResponse,
} from 'node:http';
import type { Duplex } from 'node:stream';

import { BattleStore, type BattleHistoryStorage } from '../../app/src/state/battle';
import { LobbyController } from '../../app/src/state/lobby';
import {
  createSessionStore,
  type CredentialStore,
  type SessionMetaStorage,
  type SessionTransport,
} from '../../app/src/state/session';
import type { LoginInput, LoginResult } from '../../app/src/net/ipc';

const TEST_USER = 'TestUser';
const TEST_PASSWORD = 'local-test-pass';
const WS_GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';

const OWN_POKEMON = [
  { ident: 'p1: Pikachu', details: 'Pikachu, M', condition: '100/100', moves: [], active: true },
  {
    ident: 'p1: Charizard',
    details: 'Charizard, M',
    condition: '100/100',
    moves: [],
    active: false,
  },
  {
    ident: 'p1: Blastoise',
    details: 'Blastoise, M',
    condition: '100/100',
    moves: [],
    active: false,
  },
  { ident: 'p1: Venusaur', details: 'Venusaur, M', condition: '100/100', moves: [], active: false },
  { ident: 'p1: Snorlax', details: 'Snorlax, M', condition: '100/100', moves: [], active: false },
  {
    ident: 'p1: Dragonite',
    details: 'Dragonite, M',
    condition: '100/100',
    moves: [],
    active: false,
  },
];

const ACTIVE_REQUEST = {
  side: { id: 'p1', name: TEST_USER, pokemon: OWN_POKEMON },
  active: [
    {
      moves: [
        { move: 'Thunderbolt', id: 'thunderbolt', pp: 24, maxpp: 24, disabled: false },
        { move: 'Surf', id: 'surf', pp: 15, maxpp: 15, disabled: false },
      ],
    },
  ],
};

const PREVIEW_REQUEST = {
  teamPreview: true,
  side: { id: 'p1', name: TEST_USER, pokemon: OWN_POKEMON },
};

function encodeFrame(opcode: number, payload: Buffer): Buffer {
  const header: number[] = [0x80 | opcode];
  if (payload.length < 126) {
    header.push(payload.length);
  } else if (payload.length <= 0xffff) {
    header.push(126, (payload.length >> 8) & 0xff, payload.length & 0xff);
  } else {
    header.push(127, 0, 0, 0, 0, 0, 0, 0, 0);
    header[2] = (payload.length >>> 24) & 0xff;
    header[3] = (payload.length >>> 16) & 0xff;
    header[4] = (payload.length >>> 8) & 0xff;
    header[5] = payload.length & 0xff;
  }
  return Buffer.concat([Buffer.from(header), payload]);
}

function decodeFrames(buffer: Buffer): {
  frames: Array<{ opcode: number; payload: Buffer }>;
  rest: Buffer;
} {
  const frames: Array<{ opcode: number; payload: Buffer }> = [];
  let offset = 0;
  while (offset + 2 <= buffer.length) {
    const b0 = buffer[offset]!;
    const b1 = buffer[offset + 1]!;
    const opcode = b0 & 0x0f;
    const masked = (b1 & 0x80) !== 0;
    let length = b1 & 0x7f;
    let cursor = offset + 2;
    if (length === 126) {
      if (cursor + 2 > buffer.length) break;
      length = buffer.readUInt16BE(cursor);
      cursor += 2;
    } else if (length === 127) {
      if (cursor + 8 > buffer.length) break;
      length = Number(buffer.readBigUInt64BE(cursor));
      cursor += 8;
    }
    let mask: Buffer | null = null;
    if (masked) {
      if (cursor + 4 > buffer.length) break;
      mask = buffer.subarray(cursor, cursor + 4);
      cursor += 4;
    }
    if (cursor + length > buffer.length) break;
    const payload = Buffer.from(buffer.subarray(cursor, cursor + length));
    if (mask) {
      for (let index = 0; index < payload.length; index += 1) {
        payload[index] = payload[index]! ^ mask[index % 4]!;
      }
    }
    frames.push({ opcode, payload });
    offset = cursor + length;
  }
  return { frames, rest: buffer.subarray(offset) };
}

interface Conn {
  socket: Duplex;
  id: number;
  challstr: string;
  user: string | null;
  team: string | null;
  searchCount: number;
  searching: boolean;
  battleId: string | null;
  closed: boolean;
}

class LocalShowdownServer {
  readonly loginRequests: Array<{
    name: string;
    pass: string;
    challstr: string;
    userAgent: string;
  }> = [];
  readonly connections = new Set<Conn>();
  readonly receivedMessages: string[] = [];
  port = 0;
  private server = createServer((request, response) => this.handleHttp(request, response));
  private nextConnId = 1;
  private nextBattleId = 1001;

  async start(): Promise<void> {
    this.server.on('upgrade', (request, socket) => this.handleUpgrade(request, socket));
    await new Promise<void>((resolve) => {
      this.server.listen(0, '127.0.0.1', () => resolve());
    });
    const address = this.server.address();
    if (!address || typeof address === 'string') throw new Error('no port');
    this.port = address.port;
  }

  get wsUrl(): string {
    return `ws://127.0.0.1:${this.port}/showdown/websocket`;
  }

  get loginUrl(): string {
    return `http://127.0.0.1:${this.port}/api/login`;
  }

  async close(): Promise<void> {
    for (const conn of this.connections) {
      try {
        conn.socket.destroy();
      } catch {
        // already closed
      }
    }
    this.connections.clear();
    await new Promise<void>((resolve) => this.server.close(() => resolve()));
  }

  private handleHttp(request: IncomingMessage, response: ServerResponse): void {
    if (request.method !== 'POST' || request.url !== '/api/login') {
      response.writeHead(404);
      response.end('not found');
      return;
    }
    const chunks: Buffer[] = [];
    request.on('data', (chunk) => chunks.push(chunk as Buffer));
    request.on('end', () => {
      const params = new URLSearchParams(Buffer.concat(chunks).toString('utf8'));
      const name = params.get('name') ?? '';
      const pass = params.get('pass') ?? '';
      const challstr = params.get('challstr') ?? '';
      this.loginRequests.push({
        name,
        pass,
        challstr,
        userAgent: String(request.headers['user-agent'] ?? ''),
      });
      response.setHeader('content-type', 'application/json');
      if (name === TEST_USER && pass === TEST_PASSWORD && challstr.length > 0) {
        response.writeHead(200);
        response.end(
          ']' +
            JSON.stringify({
              status: 'signed-in',
              assertion: `assert-${challstr}`,
              curuser: { username: name, loggedin: true },
            }),
        );
        return;
      }
      if (name === 'UnregisteredUser') {
        response.writeHead(200);
        response.end(']' + JSON.stringify({ actionerror: 'That username is not registered.' }));
        return;
      }
      response.writeHead(200);
      response.end(']' + JSON.stringify({ actionerror: `Invalid password for ${name}.` }));
    });
  }

  private handleUpgrade(request: IncomingMessage, socket: Duplex): void {
    const key = request.headers['sec-websocket-key'];
    if (!key || request.url !== '/showdown/websocket') {
      socket.destroy();
      return;
    }
    const accept = createHash('sha1')
      .update(String(key) + WS_GUID)
      .digest('base64');
    socket.write(
      'HTTP/1.1 101 Switching Protocols\r\n' +
        'Upgrade: websocket\r\n' +
        'Connection: Upgrade\r\n' +
        `Sec-WebSocket-Accept: ${accept}\r\n\r\n`,
    );
    const conn: Conn = {
      socket,
      id: this.nextConnId++,
      challstr: `local-chall-${this.nextConnId}`,
      user: null,
      team: null,
      searchCount: 0,
      searching: false,
      battleId: null,
      closed: false,
    };
    this.connections.add(conn);
    let buffer = Buffer.alloc(0);
    socket.on('data', (chunk: Buffer) => {
      buffer = Buffer.concat([buffer, chunk]);
      const { frames, rest } = decodeFrames(buffer);
      buffer = rest;
      for (const frame of frames) {
        if (frame.opcode === 1) {
          this.handleClientText(conn, frame.payload.toString('utf8'));
        } else if (frame.opcode === 8) {
          this.closeConn(conn);
        } else if (frame.opcode === 9) {
          this.sendFrame(conn, 0x0a, frame.payload);
        }
      }
    });
    socket.on('close', () => {
      conn.closed = true;
      this.connections.delete(conn);
    });
    socket.on('error', () => {
      conn.closed = true;
      this.connections.delete(conn);
    });
    this.sendText(conn, `|updateuser| Guest ${conn.id}|0|||\n|challstr|${conn.challstr}`);
  }

  private sendFrame(conn: Conn, opcode: number, payload: Buffer): void {
    if (conn.closed || conn.socket.destroyed) return;
    try {
      conn.socket.write(encodeFrame(opcode, payload));
    } catch {
      // socket gone
    }
  }

  private sendText(conn: Conn, text: string): void {
    this.sendFrame(conn, 0x01, Buffer.from(text, 'utf8'));
  }

  private closeConn(conn: Conn): void {
    this.sendFrame(conn, 0x08, Buffer.alloc(0));
    conn.closed = true;
    conn.socket.end();
  }

  private handleClientText(conn: Conn, text: string): void {
    for (const rawLine of text.replace(/\r\n/g, '\n').split('\n')) {
      const line = rawLine.trimEnd();
      if (!line) continue;
      this.receivedMessages.push(line);
      if (line.startsWith('|/trn ')) {
        const body = line.slice('|/trn '.length);
        const [name, , assertion] = body.split(',');
        if (name === TEST_USER && assertion === `assert-${conn.challstr}`) {
          for (const other of this.connections) {
            if (other !== conn && other.user === name && !other.closed) {
              other.user = null;
              this.sendText(
                other,
                `|nametaken|${name}|Your account is already registered to another session.`,
              );
            }
          }
          conn.user = name;
          this.sendText(conn, `|updateuser|${name}|1|||`);
          this.sendText(conn, '|formats|[Gen 9] OU|,1|Ladders|[Gen 9] Monotype,0|');
          this.sendText(conn, '|updatesearch|{"searching":[],"games":null}');
        }
        continue;
      }
      if (line.startsWith('|/utm ')) {
        conn.team = line.slice('|/utm '.length);
        continue;
      }
      if (line === '|/cancelsearch') {
        conn.searching = false;
        this.sendText(conn, '|updatesearch|{"searching":[],"games":null}');
        continue;
      }
      if (line.startsWith('|/search ')) {
        const format = line.slice('|/search '.length).trim();
        if (format !== 'gen9monotype' || !conn.team) {
          this.sendText(conn, '|popup|Invalid team or unsupported format.');
          continue;
        }
        conn.searchCount += 1;
        conn.searching = true;
        this.sendText(
          conn,
          `|updatesearch|${JSON.stringify({ searching: ['gen9monotype'], games: null })}`,
        );
        // First search stays queued so the scenario can explicitly cancel it.
        if (conn.searchCount > 1) {
          this.startBattle(conn);
        }
        continue;
      }
      const separator = line.indexOf('|');
      if (separator > 0 && line.startsWith('battle-')) {
        const roomId = line.slice(0, separator);
        const command = line.slice(separator + 1);
        this.handleBattleCommand(conn, roomId, command);
      }
    }
  }

  private startBattle(conn: Conn): void {
    const roomId = `battle-gen9monotype-${this.nextBattleId++}`;
    conn.battleId = roomId;
    conn.searching = false;
    this.sendText(conn, '|updatesearch|{"searching":[],"games":null}');
    this.sendText(
      conn,
      [
        `>${roomId}`,
        `|player|p1|${TEST_USER}|1|`,
        '|player|p2|TestOpponent|2|',
        '|teamsize|p1|6',
        '|teamsize|p2|6',
        '|gametype|singles',
        '|gen|9',
        '|tier|[Gen 9] Monotype',
        '|clearpoke',
        '|poke|p1|Pikachu, M|',
        '|poke|p1|Charizard, M|',
        '|poke|p1|Blastoise, M|',
        '|poke|p1|Venusaur, M|',
        '|poke|p1|Snorlax, M|',
        '|poke|p1|Dragonite, M|',
        '|poke|p2|Gyarados, M|',
        '|poke|p2|Vaporeon, M|',
        '|poke|p2|Toxapex, M|',
        '|poke|p2|Ferrothorn, M|',
        '|poke|p2|Slowbro, M|',
        '|poke|p2|Keldeo, M|',
        '|teampreview',
        `|request|${JSON.stringify(PREVIEW_REQUEST)}`,
      ].join('\n'),
    );
  }

  private handleBattleCommand(conn: Conn, roomId: string, command: string): void {
    if (command.startsWith('/choose team ')) {
      this.sendText(
        conn,
        [
          `>${roomId}`,
          '|start',
          '|switch|p1a: Pikachu|Pikachu, M|100/100',
          '|switch|p2a: Gyarados|Gyarados, M|100/100',
          '|turn|1',
          `|request|${JSON.stringify(ACTIVE_REQUEST)}`,
        ].join('\n'),
      );
      return;
    }
    if (command.startsWith('/choose move ')) {
      if (roomId === 'battle-gen9monotype-1001') {
        this.sendText(
          conn,
          [
            `>${roomId}`,
            '|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados',
            '|-damage|p2a: Gyarados|0/100 fnt',
            '|faint|p2a: Gyarados',
            `|win|${TEST_USER}`,
          ].join('\n'),
        );
      } else if (roomId === 'battle-gen9monotype-1002') {
        this.sendText(
          conn,
          [
            `>${roomId}`,
            '|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados',
            '|-damage|p2a: Gyarados|40/100',
            '|turn|2',
            `|request|${JSON.stringify(ACTIVE_REQUEST)}`,
          ].join('\n'),
        );
      } else if (roomId === 'battle-gen9monotype-1003') {
        // Simulated mid-battle transport loss.
        conn.closed = true;
        conn.socket.destroy();
      }
      return;
    }
    if (command === '/forfeit') {
      this.sendText(
        conn,
        [`>${roomId}`, `|-message|${TEST_USER} forfeited.`, '|win|TestOpponent'].join('\n'),
      );
    }
  }
}

function memoryStorage(initial: Record<string, string> = {}): BattleHistoryStorage & {
  files: Map<string, string>;
} {
  const files = new Map(Object.entries(initial));
  return {
    files,
    async read(path: string) {
      return files.get(path) ?? null;
    },
    async write(path: string, contents: string) {
      files.set(path, contents);
    },
  };
}

class LocalWsTransport implements SessionTransport {
  socket: WebSocket | null = null;
  connectCount = 0;
  onMessage: ((text: string) => void) | null = null;
  onClose: ((event: { code: number; reason: string }) => void) | null = null;
  disconnectCount = 0;

  async connect(opts: { url: string; clientName: string; clientVersion: string }): Promise<void> {
    this.connectCount += 1;
    await new Promise<void>((resolve, reject) => {
      const ws = new WebSocket(opts.url);
      let opened = false;
      this.socket = ws;
      ws.onopen = () => {
        opened = true;
        resolve();
      };
      ws.onerror = () => {
        if (!opened) reject(new Error('connection_failed'));
      };
      ws.onmessage = (event) => {
        this.onMessage?.(typeof event.data === 'string' ? event.data : String(event.data));
      };
      ws.onclose = (event) => {
        if (!opened) reject(new Error('connection_closed'));
        if (this.socket !== ws) return;
        this.onClose?.({ code: event.code, reason: event.reason || 'connection closed' });
      };
    });
  }

  async send(message: string): Promise<void> {
    if (!this.socket || this.socket.readyState !== WebSocket.OPEN) {
      throw new Error('not_connected');
    }
    this.socket.send(message);
  }

  async disconnect(): Promise<void> {
    this.disconnectCount += 1;
    const ws = this.socket;
    this.socket = null;
    ws?.close();
  }
}

function makeCredentialStore(): CredentialStore & {
  entries: Map<string, string>;
  load: ReturnType<typeof vi.fn>;
  delete: ReturnType<typeof vi.fn>;
} {
  const entries = new Map<string, string>();
  const load = vi.fn(async (server: string, username: string) => {
    return entries.get(`${server}\u0000${username}`) ?? null;
  });
  const del = vi.fn(async (server: string, username: string) => {
    entries.delete(`${server}\u0000${username}`);
  });
  return {
    entries,
    load,
    delete: del,
    async store(server, username, password) {
      entries.set(`${server}\u0000${username}`, password);
    },
  };
}

function makeMetaStorage(): SessionMetaStorage {
  const files = new Map<string, string>();
  return {
    async read(path) {
      return files.get(path) ?? null;
    },
    async write(path, contents) {
      files.set(path, contents);
    },
    async remove(path) {
      files.delete(path);
    },
  };
}

/** Mirrors the Rust login command contract against the local HTTP endpoint. */
function localLogin(input: LoginInput): Promise<LoginResult> {
  return new Promise((resolve) => {
    const body = new URLSearchParams({
      name: input.username,
      pass: input.password,
      challstr: input.challstr,
    }).toString();
    const url = new URL(input.localLoginUrl ?? '');
    const request = httpRequest(
      {
        hostname: url.hostname,
        port: Number(url.port),
        path: url.pathname,
        method: 'POST',
        headers: {
          'Content-Type': 'application/x-www-form-urlencoded',
          'Content-Length': Buffer.byteLength(body),
          'User-Agent': 'ShowdownEnhanced/0.1.0',
        },
      },
      (response: IncomingMessage) => {
        const chunks: Buffer[] = [];
        response.on('data', (chunk: Buffer) => chunks.push(chunk));
        response.on('end', () => {
          const text = Buffer.concat(chunks).toString('utf8').trim();
          const jsonText = text.startsWith(']') ? text.slice(1) : text;
          try {
            const parsed = JSON.parse(jsonText) as Record<string, unknown>;
            const actionError = parsed.actionerror;
            if (typeof actionError === 'string') {
              const lower = actionError.toLowerCase();
              const reason = lower.includes('not registered')
                ? 'unregistered'
                : lower.includes('locked') || lower.includes('banned')
                  ? 'moderated'
                  : lower.includes('too many') || lower.includes('rate')
                    ? 'rate_limited'
                    : 'invalid_credentials';
              resolve({ ok: false, reason });
              return;
            }
            const assertion = typeof parsed.assertion === 'string' ? parsed.assertion : '';
            if (parsed.status === 'signed-in' && assertion) {
              resolve({ ok: true, assertion });
            } else {
              resolve({ ok: false, reason: 'server_error' });
            }
          } catch {
            resolve({ ok: false, reason: 'server_error' });
          }
        });
      },
    );
    request.on('error', () => resolve({ ok: false, reason: 'network_unreachable' }));
    request.write(body);
    request.end();
  });
}

describe('T053 local-server integration scenario (quickstart Scenario 4)', () => {
  let server: LocalShowdownServer;

  beforeAll(async () => {
    server = new LocalShowdownServer();
    await server.start();
  });

  afterAll(async () => {
    await server.close();
  });

  it('signs in, queues/cancels, plays full and forfeited battles, recovers a disconnect, and handles a concurrent-session conflict', async () => {
    const credentials = makeCredentialStore();
    const meta = makeMetaStorage();
    const transport = new LocalWsTransport();
    const historyStorage = memoryStorage();
    const battleStores = new Map<string, BattleStore>();

    const session = createSessionStore({
      server: {
        mode: 'local',
        localServerUrl: server.wsUrl,
        localLoginUrl: server.loginUrl,
      },
      credentials,
      meta,
      transport,
      login: localLogin,
    });

    const lobby = new LobbyController({
      send: (message) => transport.send(message),
      canAct: () => session.get().connectionState === 'connected' && !session.isActionBlocked(),
      advertisedFormatIds: [],
    });
    let currentBattleId: string | null = null;

    transport.onMessage = (text) => {
      void (async () => {
        const battleMatch = />battle-[^\n]+/.exec(text);
        if (battleMatch) {
          const roomId = battleMatch[0].slice(1);
          if (!battleStores.has(roomId)) {
            const store = new BattleStore({
              send: (message) => transport.send(message),
              storage: historyStorage,
              teamUsed: { id: 'team-local', name: 'Local Monotype Team' },
              battleId: roomId,
              now: () => '2026-12-17T14:00:00.000Z',
            });
            battleStores.set(roomId, store);
            currentBattleId = roomId;
          }
        }
        if (currentBattleId) {
          await battleStores.get(currentBattleId)!.ingestServerStream(text);
        }
        await session.handleServerMessage(text);
        lobby.setAdvertisedFormatIds(session.get().advertisedFormatIds);
        lobby.handleServerMessage(text);
      })();
    };
    transport.onClose = (event) => {
      session.handleWsClose(event);
      if (currentBattleId) {
        const store = battleStores.get(currentBattleId);
        if (store) void store.handleDisconnect(event.reason || 'connection closed');
      }
    };

    // Wrong password: plain-language error, no password echo, no session.
    const failed = session.signIn(TEST_USER, 'wrong-local-password');
    await vi.waitFor(() => expect(transport.connectCount).toBe(1));
    await failed;
    expect(session.get().connectionState).toBe('disconnected');
    expect(session.get().lastError).toMatch(/username or password/i);
    expect(JSON.stringify(session.get())).not.toContain('wrong-local-password');
    await transport.disconnect();
    transport.socket = null;

    // Valid sign-in with local test account.
    const signedIn = session.signIn(TEST_USER, TEST_PASSWORD);
    await vi.waitFor(() => expect(transport.connectCount).toBe(2));
    await signedIn;
    expect(session.get().connectionState).toBe('connected');
    expect(session.get().username).toBe(TEST_USER);
    await vi.waitFor(() => expect(session.get().advertisedFormatIds).toContain('gen9monotype'));
    const login = server.loginRequests.find((entry) => entry.pass === TEST_PASSWORD);
    expect(login).toMatchObject({
      name: TEST_USER,
      pass: TEST_PASSWORD,
      userAgent: 'ShowdownEnhanced/0.1.0',
    });
    expect(login!.challstr.length).toBeGreaterThan(0);
    expect(credentials.entries.size).toBe(1);

    lobby.setAdvertisedFormatIds(session.get().advertisedFormatIds);
    const team = {
      id: 'team-local',
      name: 'Local Monotype Team',
      validation: {
        verdict: 'accepted' as const,
        messages: [],
        checkedAt: '2026-12-17T00:00:00.000Z',
        source: 'server' as const,
      },
      packedTeam: 'PACKED-LOCAL-TEAM',
    };

    // Queue join and cancel before match.
    const joined = await lobby.joinQueue(team);
    expect(joined.ok).toBe(true);
    await vi.waitFor(() => expect(server.receivedMessages).toContain('|/search gen9monotype'));
    expect(server.receivedMessages).toContain('|/utm PACKED-LOCAL-TEAM');
    const cancelled = await lobby.cancelQueue();
    expect(cancelled.ok).toBe(true);
    await vi.waitFor(() => expect(server.receivedMessages).toContain('|/cancelsearch'));

    // Join again -> matched -> team preview order/confirm.
    expect((await lobby.joinQueue(team)).ok).toBe(true);
    await vi.waitFor(() => expect(battleStores.has('battle-gen9monotype-1001')).toBe(true));
    const full = battleStores.get('battle-gen9monotype-1001')!;
    await vi.waitFor(() => expect(full.getSnapshot().battle.status).toBe('preview'));
    expect(full.getSnapshot().teamPreview.self).toContain('Pikachu');
    expect(full.getSnapshot().teamPreview.opponent).toContain('Gyarados');
    full.movePreview(1, -1);
    expect(full.getSnapshot().teamPreview.order).toEqual([2, 1, 3, 4, 5, 6]);
    await full.confirmTeamPreview();
    await vi.waitFor(() => expect(full.getSnapshot().battle.status).toBe('active'));
    expect(full.getSnapshot().request?.moves.map((move) => move.name)).toEqual([
      'Thunderbolt',
      'Surf',
    ]);

    // Full battle ends with win and one history entry.
    await full.chooseMove(1);
    await vi.waitFor(() => expect(full.getSnapshot().battle.status).toBe('ended'));
    expect(full.getSnapshot().battle.result).toBe('win');
    await vi.waitFor(() =>
      expect(JSON.parse(historyStorage.files.get('history/index.json') ?? '[]')).toHaveLength(1),
    );
    const afterFull = JSON.parse(historyStorage.files.get('history/index.json')!);
    expect(afterFull[0].id).toBe('battle-gen9monotype-1001');
    expect(afterFull[0].logPath).toBe('history/logs/battle-gen9monotype-1001.log');
    expect(historyStorage.files.get('history/logs/battle-gen9monotype-1001.log')).toContain(
      '|win|TestUser',
    );
    expect(JSON.stringify(afterFull)).not.toContain('|move|p1a: Pikachu|Thunderbolt');

    // Queue again -> forfeited battle after first turn.
    expect((await lobby.joinQueue(team)).ok).toBe(true);
    await vi.waitFor(() => expect(battleStores.has('battle-gen9monotype-1002')).toBe(true));
    const forfeited = battleStores.get('battle-gen9monotype-1002')!;
    await vi.waitFor(() => expect(forfeited.getSnapshot().battle.status).toBe('preview'));
    await forfeited.confirmTeamPreview();
    await vi.waitFor(() => expect(forfeited.getSnapshot().battle.status).toBe('active'));
    await forfeited.chooseMove(1);
    await vi.waitFor(() => expect(forfeited.getSnapshot().battle.turn).toBe(2));
    forfeited.requestForfeit();
    expect(server.receivedMessages.some((line) => line.includes('/forfeit'))).toBe(false);
    await forfeited.confirmForfeit();
    await vi.waitFor(() => expect(forfeited.getSnapshot().battle.status).toBe('ended'));
    expect(forfeited.getSnapshot().battle.result).toBe('loss');
    expect(forfeited.getSnapshot().battle.resultReason).toBe(`${TEST_USER} forfeited.`);
    await vi.waitFor(() =>
      expect(JSON.parse(historyStorage.files.get('history/index.json')!)).toHaveLength(2),
    );

    // Disconnect mid-battle -> loss recorded once, no automatic retry, explicit reconnect works.
    expect((await lobby.joinQueue(team)).ok).toBe(true);
    await vi.waitFor(() => expect(battleStores.has('battle-gen9monotype-1003')).toBe(true));
    const disconnectedBattle = battleStores.get('battle-gen9monotype-1003')!;
    await vi.waitFor(() => expect(disconnectedBattle.getSnapshot().battle.status).toBe('preview'));
    await disconnectedBattle.confirmTeamPreview();
    await vi.waitFor(() => expect(disconnectedBattle.getSnapshot().battle.status).toBe('active'));
    const connectCountBeforeDrop = transport.connectCount;
    await disconnectedBattle.chooseMove(1);
    await vi.waitFor(() => expect(session.get().connectionState).toBe('disconnected'));
    await vi.waitFor(() => expect(disconnectedBattle.getSnapshot().battle.status).toBe('ended'));
    expect(disconnectedBattle.getSnapshot().battle.result).toBe('loss');
    expect(disconnectedBattle.getSnapshot().battle.resultReason).toMatch(/disconnect|connection/i);
    await vi.waitFor(() =>
      expect(JSON.parse(historyStorage.files.get('history/index.json')!)).toHaveLength(3),
    );
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(transport.connectCount).toBe(connectCountBeforeDrop); // no automatic retry loop

    const reconnected = session.reconnect();
    await vi.waitFor(() => expect(transport.connectCount).toBe(connectCountBeforeDrop + 1));
    await reconnected;
    expect(session.get().connectionState).toBe('connected');
    expect(credentials.load).toHaveBeenCalled();

    // Concurrent-session conflict: a second session for the same account ends this one.
    const second = new WebSocket(server.wsUrl);
    let secondChallstr = '';
    const secondOpen = new Promise<void>((resolve, reject) => {
      second.onopen = () => resolve();
      second.onerror = () => reject(new Error('second ws failed'));
    });
    second.onmessage = (event) => {
      const text = String(event.data);
      const match = /\|challstr\|([^\n]+)/.exec(text);
      if (match) secondChallstr = match[1]!;
    };
    await secondOpen;
    await vi.waitFor(() => expect(secondChallstr.length).toBeGreaterThan(0));
    const secondLogin = await localLogin({
      serverMode: 'local',
      localLoginUrl: server.loginUrl,
      username: TEST_USER,
      password: TEST_PASSWORD,
      challstr: secondChallstr,
    });
    expect(secondLogin.ok).toBe(true);
    if (!secondLogin.ok) throw new Error('second login failed');
    second.send(`|/trn ${TEST_USER},0,${secondLogin.assertion}`);
    await vi.waitFor(() => expect(session.get().conflictNotice).toBeTruthy());
    const conflictState = session.get();
    expect(conflictState.connectionState).toBe('disconnected');
    expect(conflictState.conflictNotice).toContain('another session');
    const connectCountAtConflict = transport.connectCount;
    await new Promise((resolve) => setTimeout(resolve, 120));
    expect(transport.connectCount).toBe(connectCountAtConflict); // no automatic re-login
    second.close();

    const afterConflict = session.reconnect();
    await vi.waitFor(() => expect(transport.connectCount).toBe(connectCountAtConflict + 1));
    await afterConflict;
    expect(session.get().connectionState).toBe('connected');
    expect(session.get().conflictNotice).toBeNull();

    // Sign out deletes the stored credential and clears the session.
    await session.signOut();
    expect(credentials.delete).toHaveBeenCalled();
    expect(credentials.entries.size).toBe(0);
    expect(session.get().username).toBe('');
    expect(session.get().connectionState).toBe('disconnected');
  }, 30000);
});
