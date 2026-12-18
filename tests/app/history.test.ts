import { beforeEach, describe, expect, it, vi } from 'vitest';

const invokeMock = vi.fn();
const listenMock = vi.fn();

vi.mock('../../app/node_modules/@tauri-apps/api/core.js', () => ({
  invoke: (...args: unknown[]) => invokeMock(...args),
}));
vi.mock('../../app/node_modules/@tauri-apps/api/event.js', () => ({
  listen: (...args: unknown[]) => listenMock(...args),
}));

import { BattleStore } from '../../app/src/state/battle';
import {
  HISTORY_INDEX_PATH,
  HISTORY_LOGS_DIR,
  MAX_IMPORT_REPLAY_LENGTH,
  createHistoryStore,
  historyLogPath,
  parseImportedReplayLog,
  type BattleHistoryEntry,
  type HistoryStorage,
} from '../../app/src/state/history';
import { explainBattle } from '../../coach/src/index';
import { basicBattle } from '../coach/fixtures/logs';

const SAMPLE_LOG = basicBattle(
  [
    '|move|p2a: Gyarados|Waterfall|p1a: Pikachu',
    '|-damage|p1a: Pikachu|50/100',
    '|-ability|p2a: Gyarados|Intimidate|boost',
    '|-unboost|p1a: Pikachu|atk|1',
    '|upkeep',
    '|turn|2',
    '|move|p2a: Gyarados|Dual Wingbeat|p1a: Pikachu',
    '|-damage|p1a: Pikachu|35/100',
    '|-damage|p1a: Pikachu|20/100',
    '|-hitcount|p1a: Pikachu|2',
    '|totallyunknown|raw-unknown-line',
  ].join('\n'),
);

function memoryStorage(initial: Record<string, string> = {}): HistoryStorage & {
  files: Map<string, string>;
  writes: string[];
  deletes: string[];
} {
  const files = new Map(Object.entries(initial));
  const writes: string[] = [];
  const deletes: string[] = [];
  return {
    files,
    writes,
    deletes,
    async read(path: string) {
      return files.get(path) ?? null;
    },
    async write(path: string, contents: string) {
      writes.push(path);
      files.set(path, contents);
    },
    async delete(path: string) {
      deletes.push(path);
      files.delete(path);
    },
    async list(dir: string) {
      const prefix = dir.endsWith('/') ? dir : `${dir}/`;
      return [...files.keys()]
        .filter((path) => path.startsWith(prefix))
        .map((path) => path.slice(prefix.length))
        .filter((name) => name.length > 0 && !name.includes('/'));
    },
  };
}

function makeEntry(id: string, overrides: Partial<BattleHistoryEntry> = {}): BattleHistoryEntry {
  return {
    id,
    date: '2026-12-17T12:00:00.000Z',
    format: 'gen9monotype',
    opponent: 'Bob',
    result: 'win',
    reason: null,
    teamUsed: { id: 'team-1', name: 'Water Squad', pokemon: [] },
    logPath: historyLogPath(id),
    ...overrides,
  };
}

beforeEach(() => {
  invokeMock.mockReset();
  listenMock.mockReset();
});

describe('history store (T074, T076, FR-039-FR-041, FR-050)', () => {
  it('lists Phase 4 history metadata chronologically and loads logs only from logPath', async () => {
    const older = makeEntry('battle-gen9monotype-1001', {
      date: '2026-12-16T08:30:00.000Z',
      opponent: 'Alice',
      result: 'loss',
      reason: 'Alice won',
    });
    const newer = makeEntry('battle-gen9monotype-1002', {
      date: '2026-12-17T12:00:00.000Z',
      opponent: 'Bob',
      result: 'win',
    });
    const storage = memoryStorage({
      [HISTORY_INDEX_PATH]: JSON.stringify([older, newer], null, 2),
      [older.logPath]: '|player|p1|PlayerA|1|\n|player|p2|PlayerB|2|',
      [newer.logPath]: SAMPLE_LOG,
    });
    const store = createHistoryStore({ storage });

    const entries = await store.list();
    expect(entries.map((entry) => entry.id)).toEqual([newer.id, older.id]);
    expect(entries[0]).toMatchObject({
      id: newer.id,
      date: newer.date,
      format: 'gen9monotype',
      opponent: 'Bob',
      result: 'win',
      reason: null,
      teamUsed: { id: 'team-1', name: 'Water Squad', pokemon: [] },
      logPath: `history/logs/${newer.id}.log`,
    });
    expect('log' in entries[0]!).toBe(false);
    expect(JSON.parse(storage.files.get(HISTORY_INDEX_PATH)!)).toHaveLength(2);
    expect(storage.files.get(HISTORY_INDEX_PATH)).not.toContain('|move|');

    await expect(store.get(newer.id)).resolves.toMatchObject({ id: newer.id });
    await expect(store.get('missing')).resolves.toBeNull();
    await expect(store.loadLog(newer.id)).resolves.toBe(SAMPLE_LOG);
    await expect(store.loadLog(older.id)).resolves.toContain('|player|p1|PlayerA|1|');
    await expect(store.loadLog('missing')).resolves.toBeNull();
  });

  it('writes metadata and raw logs idempotently by battle id', async () => {
    const storage = memoryStorage();
    const store = createHistoryStore({ storage });
    const entry = makeEntry('battle-gen9monotype-2001');

    const saved = await store.saveEntry(entry, SAMPLE_LOG);
    expect(saved.id).toBe(entry.id);
    expect(storage.files.get(entry.logPath)).toBe(SAMPLE_LOG);

    const rawIndex = storage.files.get(HISTORY_INDEX_PATH)!;
    const entries = JSON.parse(rawIndex) as Array<Record<string, unknown>>;
    expect(entries).toHaveLength(1);
    expect(entries[0]).toEqual(entry);
    expect('log' in entries[0]!).toBe(false);
    expect(rawIndex).not.toContain('|move|');
    expect(rawIndex).not.toContain('|player|');

    // Re-writing the same battle id is idempotent and never duplicates metadata.
    await store.saveEntry(
      { ...entry, date: '2026-12-18T00:00:00.000Z', opponent: 'Changed' },
      'different log body',
    );
    const afterRepeat = JSON.parse(storage.files.get(HISTORY_INDEX_PATH)!) as BattleHistoryEntry[];
    expect(afterRepeat).toHaveLength(1);
    expect(afterRepeat[0]).toEqual(entry);
    expect(storage.files.get(entry.logPath)).toBe(SAMPLE_LOG);
  });

  it('consumes the history format written by BattleStore.finalizeHistory', async () => {
    const storage = memoryStorage();
    const store = createHistoryStore({ storage });
    const battle = new BattleStore({
      send: async () => {},
      storage,
      teamUsed: { id: 'team-1', name: 'Water Squad' },
      now: () => '2026-12-17T12:00:00.000Z',
    });

    const stream = [
      '>battle-gen9monotype-4321',
      '|player|p1|Alice|1|',
      '|player|p2|Bob|2|',
      '|gametype|singles',
      '|gen|9',
      '|tier|[Gen 9] Monotype',
      '|clearpoke',
      '|poke|p1|Pikachu, M|',
      '|poke|p2|Gyarados, M|',
      '|teampreview',
      '|start',
      '|switch|p1a: Pikachu|Pikachu, M|100/100',
      '|switch|p2a: Gyarados|Gyarados, M|100/100',
      '|turn|1',
      '|move|p2a: Gyarados|Waterfall|p1a: Pikachu',
      '|-damage|p1a: Pikachu|50/100',
      '|win|Bob',
    ].join('\n');
    await battle.ingestServerStream(stream);

    const entries = await store.list();
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      id: 'battle-gen9monotype-4321',
      format: 'gen9monotype',
      opponent: 'Bob',
      result: 'loss',
      teamUsed: {
        id: 'team-1',
        name: 'Water Squad',
        pokemon: [{ species: 'Pikachu', shiny: false }],
      },
      logPath: 'history/logs/battle-gen9monotype-4321.log',
    });
    const log = await store.loadLog(entries[0]!.id);
    expect(log).toContain('|move|p2a: Gyarados|Waterfall|p1a: Pikachu');
    expect(log).toContain('|win|Bob');
  });

  it('replays a stored log offline into the identical deterministic cards grouped by turn', async () => {
    const storage = memoryStorage();
    const store = createHistoryStore({ storage });
    const entry = makeEntry('battle-gen9monotype-3001');
    await store.saveEntry(entry, SAMPLE_LOG);

    const live = explainBattle({ log: SAMPLE_LOG, format: 'gen9monotype' });
    const storedLog = await store.loadLog(entry.id);
    expect(storedLog).toBeTruthy();
    const replayed = explainBattle({ log: storedLog!, format: entry.format as 'gen9monotype' });
    const replayedAgain = explainBattle({
      log: (await store.loadLog(entry.id))!,
      format: entry.format as 'gen9monotype',
    });

    expect(replayed).toEqual(live);
    expect(replayedAgain).toEqual(live);
    expect(replayed.cards).toEqual(live.cards);
    expect(replayed.turns).toEqual(live.turns);
    expect(replayed.referenceEntries).toEqual(live.referenceEntries);
    const turns = replayed.cards.map((card) => card.turn);
    expect(turns).toEqual([...turns].sort((a, b) => a - b));
    expect(new Set(turns).size).toBeGreaterThan(1);
  });

  it('exports standard Showdown log text and confines history paths', async () => {
    const entry = makeEntry('battle-gen9monotype-4001');
    const storage = memoryStorage({
      [HISTORY_INDEX_PATH]: JSON.stringify([
        entry,
        makeEntry('battle-malicious', { logPath: '../settings.json' }),
      ]),
      [entry.logPath]: SAMPLE_LOG,
      'settings.json': '{"keep":true}',
    });
    const store = createHistoryStore({ storage });

    await expect(store.exportLog(entry.id)).resolves.toBe(SAMPLE_LOG);
    await expect(store.exportLog('missing')).rejects.toThrow(/not found/i);

    // A tampered logPath in index.json is confined back under history/logs and never read/written.
    const entries = await store.list();
    const malicious = entries.find((candidate) => candidate.id === 'battle-malicious');
    expect(malicious?.logPath).toBe('history/logs/battle-malicious.log');
    await expect(store.loadLog('battle-malicious')).resolves.toBeNull();
    expect(storage.files.get('settings.json')).toBe('{"keep":true}');

    expect(() => historyLogPath('../settings')).toThrow();
    expect(() => historyLogPath('teams/../secret')).toThrow();
    const badEntry = {
      ...makeEntry('safe-temp'),
      id: '../teams/index',
      logPath: 'teams/index.json',
    };
    await expect(store.saveEntry(badEntry, 'bad')).rejects.toThrow();
    expect(storage.files.get('teams/index.json')).toBeUndefined();
  });

  it('requires confirmation for per-entry delete and clear-all without touching teams or settings', async () => {
    const first = makeEntry('battle-gen9monotype-5001', {
      date: '2026-12-16T08:30:00.000Z',
    });
    const second = makeEntry('battle-gen9monotype-5002', {
      date: '2026-12-17T12:00:00.000Z',
    });
    const teamsIndex = JSON.stringify([{ id: 'team-1', name: 'Water Squad' }], null, 2);
    const teamText = 'Pikachu @ Light Ball\nAbility: Static\n- Thunderbolt\n';
    const settings = JSON.stringify({ coachFeedVisible: true, serverMode: 'official' }, null, 2);
    const storage = memoryStorage({
      [HISTORY_INDEX_PATH]: JSON.stringify([first, second], null, 2),
      [first.logPath]: 'first log',
      [second.logPath]: 'second log',
      [`${HISTORY_LOGS_DIR}/orphan.log`]: 'orphan log',
      'teams/index.json': teamsIndex,
      'teams/team-1.txt': teamText,
      'settings.json': settings,
    });
    const store = createHistoryStore({ storage });

    await expect(store.deleteEntry(first.id)).rejects.toThrow(/confirm/i);
    expect(storage.files.has(first.logPath)).toBe(true);
    expect(JSON.parse(storage.files.get(HISTORY_INDEX_PATH)!)).toHaveLength(2);

    await store.deleteEntry(first.id, { confirmed: true });
    expect(storage.files.has(first.logPath)).toBe(false);
    expect(storage.files.has(second.logPath)).toBe(true);
    expect((await store.list()).map((entry) => entry.id)).toEqual([second.id]);

    await expect(store.clearAll()).rejects.toThrow(/confirm/i);
    expect(storage.files.has(second.logPath)).toBe(true);

    storage.writes.length = 0;
    storage.deletes.length = 0;
    await store.clearAll({ confirmed: true });
    expect(JSON.parse(storage.files.get(HISTORY_INDEX_PATH)!)).toEqual([]);
    expect(storage.files.has(second.logPath)).toBe(false);
    expect(storage.files.has(`${HISTORY_LOGS_DIR}/orphan.log`)).toBe(false);
    await expect(store.list()).resolves.toEqual([]);

    // Teams and settings are byte-for-byte untouched and never written/deleted by history actions.
    expect(storage.files.get('teams/index.json')).toBe(teamsIndex);
    expect(storage.files.get('teams/team-1.txt')).toBe(teamText);
    expect(storage.files.get('settings.json')).toBe(settings);
    expect(storage.writes.every((path) => path.startsWith('history/'))).toBe(true);
    expect(storage.deletes.every((path) => path.startsWith('history/logs/'))).toBe(true);
  });

  it('keeps each battle entry self-contained with no cross-battle opponent profile data', async () => {
    const storage = memoryStorage();
    const store = createHistoryStore({ storage });
    const first = makeEntry('battle-gen9monotype-6001', {
      date: '2026-12-16T08:30:00.000Z',
      opponent: 'Rival',
      result: 'loss',
    });
    const second = makeEntry('battle-gen9monotype-6002', {
      date: '2026-12-17T12:00:00.000Z',
      opponent: 'Rival',
      result: 'win',
    });
    await store.saveEntry(first, 'first battle log');
    await store.saveEntry(second, 'second battle log');

    const persisted = JSON.parse(storage.files.get(HISTORY_INDEX_PATH)!);
    expect(Array.isArray(persisted)).toBe(true);
    expect(persisted).toHaveLength(2);
    const allowedEntryKeys = [
      'id',
      'date',
      'format',
      'opponent',
      'result',
      'reason',
      'teamUsed',
      'logPath',
      'annotationsCache',
    ];
    for (const entry of persisted as Array<Record<string, unknown>>) {
      expect(Object.keys(entry).every((key) => allowedEntryKeys.includes(key))).toBe(true);
      expect(Object.keys(entry.teamUsed as object).sort()).toEqual(['id', 'name', 'pokemon']);
      expect(typeof entry.opponent).toBe('string');
      expect(entry).not.toHaveProperty('opponentProfile');
      expect(entry).not.toHaveProperty('scoutingNotes');
      expect(entry).not.toHaveProperty('opponentTeam');
      expect(entry).not.toHaveProperty('history');
    }
    const text = storage.files.get(HISTORY_INDEX_PATH)!;
    expect(text).not.toMatch(/opponentProfile|scouting|profileData|opponentLookup/i);
    const listed = await store.list();
    expect(listed).toHaveLength(2);
    expect(listed.map((entry) => entry.opponent)).toEqual(['Rival', 'Rival']);
    expect(listed[0]!.teamUsed).toEqual({
      id: 'team-1',
      name: 'Water Squad',
      pokemon: [],
    });
  });

  it('routes default history persistence through confined storage IPC', async () => {
    const files = new Map<string, string>();
    invokeMock.mockImplementation(async (command: string, args: Record<string, unknown>) => {
      if (command === 'storage_read') return files.get(String(args.relPath)) ?? null;
      if (command === 'storage_write') {
        files.set(String(args.relPath), String(args.contents));
        return undefined;
      }
      if (command === 'storage_delete') {
        files.delete(String(args.relPath));
        return undefined;
      }
      if (command === 'storage_list') {
        const dir = String(args.relDir);
        const prefix = dir.endsWith('/') ? dir : `${dir}/`;
        return [...files.keys()]
          .filter((path) => path.startsWith(prefix))
          .map((path) => path.slice(prefix.length))
          .filter((name) => !name.includes('/'));
      }
      throw new Error(`unexpected command: ${command}`);
    });

    const store = createHistoryStore();
    const entry = makeEntry('battle-gen9monotype-7001');
    await store.saveEntry(entry, SAMPLE_LOG);
    await expect(store.list()).resolves.toHaveLength(1);
    expect(invokeMock).toHaveBeenCalledWith('storage_read', { relPath: HISTORY_INDEX_PATH });
    expect(invokeMock).toHaveBeenCalledWith('storage_write', {
      relPath: entry.logPath,
      contents: SAMPLE_LOG,
    });
    expect(invokeMock).toHaveBeenCalledWith('storage_write', {
      relPath: HISTORY_INDEX_PATH,
      contents: JSON.stringify([entry], null, 2),
    });
  });

  it('parses imported Showdown replay logs, detects the signed-in side, and rejects invalid replays', () => {
    const replay = basicBattle(
      [
        '|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados',
        '|-damage|p2a: Gyarados|0 fnt',
        '|win|Alice',
      ].join('\n'),
      {
        p1: 'Alice',
        p2: 'Bob',
        p1Team: ['Pikachu, M', 'Charizard, M'],
        p2Team: ['Gyarados, M', 'Vaporeon, M'],
      },
    );
    const options = { now: '2026-12-19T12:00:00.000Z' };
    const parsed = parseImportedReplayLog(replay, { ...options, selfName: 'Alice' });
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    expect(parsed.log).toBe(replay.trimEnd());
    expect(parsed.entry).toMatchObject({
      date: '2026-12-19T12:00:00.000Z',
      format: 'gen9monotype',
      opponent: 'Bob',
      result: 'win',
      reason: null,
      teamUsed: {
        id: '',
        name: '',
        pokemon: [
          { species: 'Pikachu', shiny: false },
          { species: 'Charizard', shiny: false },
        ],
      },
    });
    expect(parsed.entry.id).toMatch(/^imported-[a-z0-9]+-[0-9a-f]{8}$/);
    expect(parsed.entry.logPath).toBe(historyLogPath(parsed.entry.id));

    // Signed-in username on p2 flips self/opponent and the win/loss result.
    const asBob = parseImportedReplayLog(replay, { ...options, selfName: 'Bob' });
    expect(asBob.ok).toBe(true);
    if (asBob.ok) {
      expect(asBob.entry.opponent).toBe('Alice');
      expect(asBob.entry.result).toBe('loss');
      expect(asBob.entry.teamUsed.pokemon.map((member) => member.species)).toEqual([
        'Gyarados',
        'Vaporeon',
      ]);
    }
    // Explicit player selection overrides selfName detection.
    const explicitP2 = parseImportedReplayLog(replay, {
      ...options,
      selfName: 'Alice',
      player: 'p2',
    });
    expect(explicitP2.ok && explicitP2.entry.result).toBe('loss');

    // Tie result and battle-room header fallback for id/format.
    const tieReplay = [
      '>battle-gen9ou-12345',
      '|player|p1|Alice|1|',
      '|player|p2|Bob|2|',
      '|start',
      '|turn|1',
      '|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados',
      '|tie',
    ].join('\n');
    const tied = parseImportedReplayLog(tieReplay, options);
    expect(tied.ok).toBe(true);
    if (tied.ok) {
      expect(tied.entry).toMatchObject({
        id: 'battle-gen9ou-12345',
        format: 'gen9ou',
        opponent: 'Bob',
        result: 'tie',
      });
    }

    // Deterministic id makes repeated imports of the same log idempotent.
    expect(
      parseImportedReplayLog(replay, options).ok &&
        parseImportedReplayLog(replay, options).ok &&
        parseImportedReplayLog(replay, options),
    ).toMatchObject({ ok: true });

    expect(parseImportedReplayLog('')).toMatchObject({ ok: false });
    expect(
      parseImportedReplayLog('https://replay.pokemonshowdown.com/gen9monotype-1'),
    ).toMatchObject({
      ok: false,
    });
    expect(parseImportedReplayLog('not a replay')).toMatchObject({ ok: false });
    expect(
      parseImportedReplayLog(
        ['|player|p1|Alice|1|', '|player|p2|Bob|2|', '|start', '|win|Alice'].join('\n'),
      ),
    ).toMatchObject({ ok: false });
    expect(
      parseImportedReplayLog(
        [
          '|player|p1|Alice|1|',
          '|player|p2|Bob|2|',
          '|tier|[Gen 9] Monotype',
          '|start',
          '|turn|1',
          '|win|Carol',
        ].join('\n'),
      ),
    ).toMatchObject({ ok: false });
    expect(
      parseImportedReplayLog(
        ['|player|p1|Alice|1|', '|player|p2|Bob|2|', '|start', '|turn|1', '|win|Alice'].join('\n'),
      ),
    ).toMatchObject({ ok: false });
    expect(parseImportedReplayLog('x'.repeat(MAX_IMPORT_REPLAY_LENGTH + 1))).toMatchObject({
      ok: false,
    });
  });

  it('imports a replay into local history, saves its raw log, and reports duplicates', async () => {
    const storage = memoryStorage();
    const store = createHistoryStore({ storage });
    const replay = basicBattle(
      [
        '|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados',
        '|-damage|p2a: Gyarados|0 fnt',
        '|win|Alice',
      ].join('\n'),
      { p1: 'Alice', p2: 'Bob' },
    );
    const first = await store.importReplayLog(replay, {
      now: '2026-12-19T12:00:00.000Z',
      selfName: 'Alice',
    });
    expect(first.duplicate).toBe(false);
    expect(first.entry).toMatchObject({
      format: 'gen9monotype',
      opponent: 'Bob',
      result: 'win',
      date: '2026-12-19T12:00:00.000Z',
    });
    expect(storage.files.get(first.entry.logPath)).toBe(replay.trimEnd());
    expect(await store.list()).toHaveLength(1);
    expect(await store.loadLog(first.entry.id)).toBe(replay.trimEnd());

    const second = await store.importReplayLog(replay, {
      now: '2026-12-20T12:00:00.000Z',
      selfName: 'Alice',
    });
    expect(second.duplicate).toBe(true);
    expect(second.entry).toEqual(first.entry);
    expect(await store.list()).toHaveLength(1);

    await expect(store.importReplayLog('not a replay')).rejects.toThrow(/replay/i);
    expect(storage.writes.every((path) => path.startsWith('history/'))).toBe(true);
  });
});
