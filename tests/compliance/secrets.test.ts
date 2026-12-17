import { describe, expect, it, vi } from 'vitest';

import { BattleStore } from '../../app/src/state/battle';
import { createHistoryStore } from '../../app/src/state/history';
import {
  createSessionStore,
  type CredentialStore,
  type SessionMetaStorage,
  type SessionTransport,
} from '../../app/src/state/session';
import { createSettingsStore } from '../../app/src/state/settings';
import { createTeamStore } from '../../teambuilder/src/store';
import { explainBattle } from '../../coach/src/index';
import { localBattleFixtures, readText, walkFiles } from './helpers';
import { resolve } from 'node:path';

const SENTINEL_PASSWORD = 'Corr3ct-H0rse-S3ntinel-9844';
const SENTINEL_ASSERTION = 'assert-S3ntinel-assertion-7712';

class MemoryStorage {
  files = new Map<string, string>();
  async read(path: string): Promise<string | null> {
    return this.files.get(path) ?? null;
  }
  async write(path: string, contents: string): Promise<void> {
    this.files.set(path, contents);
  }
  async delete(path: string): Promise<void> {
    this.files.delete(path);
  }
  async list(dir: string): Promise<string[]> {
    return [...this.files.keys()]
      .filter((key) => key.startsWith(`${dir}/`))
      .map((key) => key.slice(dir.length + 1));
  }
}

function createCredentialStore() {
  const entries = new Map<string, string>();
  const store: CredentialStore = {
    async store(server, username, password) {
      entries.set(`${server}\0${username}`, password);
    },
    async load(server, username) {
      return entries.get(`${server}\0${username}`) ?? null;
    },
    async delete(server, username) {
      entries.delete(`${server}\0${username}`);
    },
  };
  return { entries, store };
}

function createHarness(storage: MemoryStorage, login?: () => Promise<never>) {
  const credentials = createCredentialStore();
  const meta: SessionMetaStorage = {
    read: (path) => storage.read(path),
    write: (path, contents) => storage.write(path, contents),
    remove: (path) => storage.delete(path),
  };
  const transport: SessionTransport = {
    connect: vi.fn(async () => {}),
    send: vi.fn(async () => {}),
    disconnect: vi.fn(async () => {}),
  };
  const session = createSessionStore({
    server: { mode: 'official' },
    credentials: credentials.store,
    meta,
    transport,
    login: login ?? (async () => ({ ok: true as const, assertion: SENTINEL_ASSERTION })),
  });
  return { credentials, meta, transport, session };
}

describe('compliance: secret material scan across app data, logs, and exports (FR-044, SC-008)', () => {
  it('never writes passwords or login assertions into settings, teams, session meta, history, logs, exports, or errors', async () => {
    const storage = new MemoryStorage();

    // Sign in with a sentinel password through the session store.
    const { credentials, session } = createHarness(storage);
    const pending = session.signIn('Alice', SENTINEL_PASSWORD);
    await session.handleServerMessage('|challstr|1001|fixturechall');
    await pending;
    expect(session.get().connectionState).toBe('connected');
    expect(session.get().credentialKey).toBe('ShowdownEnhanced:sim3.psim.us:Alice');

    // Persist settings and a user team into the same app-data storage root.
    const settings = createSettingsStore(storage);
    await settings.load();
    await settings.update({ coachFeedVisible: false, lastTeamId: 'team-secret-scan' });
    const teams = createTeamStore({
      storage,
      now: () => '2026-12-17T12:00:00.000Z',
      generateId: () => 'team-secret-scan',
    });
    await teams.load();
    await teams.createTeam({ name: 'Water Squad', sharedType: 'Water' });
    await teams.saveTeam('team-secret-scan');

    // Complete a battle and write history + raw log into app data.
    const battle = new BattleStore({
      send: async () => {},
      storage,
      teamUsed: { id: 'team-secret-scan', name: 'Water Squad' },
      now: () => '2026-12-17T12:05:00.000Z',
      battleId: 'battle-gen9monotype-9001',
    });
    await battle.ingestServerStream(
      [
        '>battle-gen9monotype-9001',
        '|player|p1|Alice|1|',
        '|player|p2|Bob|2|',
        '|start|',
        '|switch|p1a: Pikachu|Pikachu, M|100/100',
        '|switch|p2a: Gyarados|Gyarados, M|100/100',
        '|turn|1',
        '|move|p2a: Gyarados|Waterfall|p1a: Pikachu',
        '|-damage|p1a: Pikachu|50/100',
        '|win|Alice',
      ].join('\n'),
    );
    expect(battle.getSnapshot().battle.status).toBe('ended');

    const history = createHistoryStore({ storage });
    const exportedLog = await history.exportLog('battle-gen9monotype-9001');
    const replay = explainBattle({ log: exportedLog, format: 'gen9monotype' });
    expect(replay.cards.length).toBeGreaterThan(0);

    // Credential material exists only in the Credential Manager abstraction.
    expect([...credentials.entries.values()]).toEqual([SENTINEL_PASSWORD]);
    expect([...storage.files.keys()].length).toBeGreaterThanOrEqual(5);
    for (const [path, contents] of storage.files) {
      expect(contents, `${path} must not contain the password`).not.toContain(SENTINEL_PASSWORD);
      expect(contents, `${path} must not contain the login assertion`).not.toContain(
        SENTINEL_ASSERTION,
      );
      expect(contents, `${path} must not contain the password word echo`).not.toMatch(
        /Corr3ct-H0rse-S3ntinel/i,
      );
    }
    expect(JSON.stringify(session.get())).not.toContain(SENTINEL_PASSWORD);
    expect(JSON.stringify(session.get())).not.toContain(SENTINEL_ASSERTION);
    expect(exportedLog).not.toContain(SENTINEL_PASSWORD);
    expect(exportedLog).not.toContain(SENTINEL_ASSERTION);
    expect(JSON.stringify(replay)).not.toContain(SENTINEL_PASSWORD);
    expect(JSON.stringify(replay)).not.toContain(SENTINEL_ASSERTION);
  });

  it('redacts server-echoed passwords from login failures and session state', async () => {
    const storage = new MemoryStorage();
    const { session } = createHarness(storage, async () => ({
      ok: false as const,
      reason: 'invalid_credentials' as const,
      serverMessage: `Invalid password ${SENTINEL_PASSWORD} for account`,
    }));
    const pending = session.signIn('Alice', SENTINEL_PASSWORD);
    await session.handleServerMessage('|challstr|2002|fixturechall');
    await pending;
    expect(session.get().lastError).toBeTruthy();
    expect(session.get().lastError).not.toContain(SENTINEL_PASSWORD);
    expect(JSON.stringify(session.get())).not.toContain(SENTINEL_PASSWORD);
    for (const contents of storage.files.values()) {
      expect(contents).not.toContain(SENTINEL_PASSWORD);
    }
  });

  it('contains no credential-like material in the committed source or local fixture logs', () => {
    const files = [
      ...walkFiles(resolve('app/src'), ['.ts', '.tsx', '.js']),
      ...walkFiles(resolve('coach/src'), ['.ts', '.tsx', '.js']),
      ...walkFiles(resolve('teambuilder/src'), ['.ts', '.tsx', '.js']),
      ...walkFiles(resolve('desktop/src'), ['.rs']),
    ];
    const secretPatterns: RegExp[] = [
      /-----BEGIN [A-Z ]*PRIVATE KEY-----/,
      /\bghp_[A-Za-z0-9]{20,}\b/,
      /\bgithub_pat_[A-Za-z0-9_]{20,}\b/,
      /\bAKIA[0-9A-Z]{16}\b/,
      /\bxox[baprs]-[A-Za-z0-9-]{10,}\b/,
      /\bsk-[A-Za-z0-9]{20,}\b/,
    ];
    for (const file of files) {
      const text = readText(file);
      for (const pattern of secretPatterns) {
        expect(pattern.test(text), `${file} matched ${pattern}`).toBe(false);
      }
    }

    for (const fixture of localBattleFixtures()) {
      expect(fixture.log, `${fixture.id} challstr`).not.toMatch(/^\|challstr\|/m);
      expect(fixture.log, `${fixture.id} trn`).not.toMatch(/^\|?\/trn\b/m);
      expect(fixture.log, `${fixture.id} password`).not.toMatch(/\b(password|passwd)\s*[:=]/i);
      expect(fixture.log, `${fixture.id} bearer`).not.toMatch(/bearer\s+[A-Za-z0-9._-]{10,}/i);
    }
  });
});
