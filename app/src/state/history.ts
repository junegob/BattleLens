// Battle history store (T076, FR-039-FR-041, FR-050).
// Reads/writes `history/index.json` metadata and `history/logs/<id>.log` raw Showdown logs via the
// confined storage IPC wrappers. Works offline/signed-out and keeps no opponent profile entity.

import type { CoachCard, ReferenceEntry } from '../../../coach/src/cards/types';
import {
  assertConfinedStoragePath,
  storageDelete,
  storageList,
  storageRead,
  storageWrite,
} from '../net/ipc';

export const HISTORY_INDEX_PATH = 'history/index.json';
export const HISTORY_LOGS_DIR = 'history/logs';

export interface HistoryAnnotationsCache {
  cards: CoachCard[];
  referenceEntries: ReferenceEntry[];
}

export interface BattleHistoryTeamMember {
  species: string;
  nickname?: string;
  shiny: boolean;
}

export interface BattleHistoryTeamUsed {
  id: string;
  name: string;
  /** Own-team roster snapshot, captured at battle start and filled in as the battle reveals it. */
  pokemon: BattleHistoryTeamMember[];
}

export interface BattleHistoryEntry {
  id: string;
  date: string;
  format: string;
  opponent: string;
  result: 'win' | 'loss' | 'tie';
  reason: string | null;
  teamUsed: BattleHistoryTeamUsed;
  logPath: string;
  annotationsCache?: HistoryAnnotationsCache;
}

export interface HistoryStorage {
  read(path: string): Promise<string | null>;
  write(path: string, contents: string): Promise<void>;
  delete?(path: string): Promise<void>;
  list?(dir: string): Promise<string[]>;
}

export interface HistoryStoreOptions {
  storage?: HistoryStorage;
}

export interface ConfirmHistoryActionOptions {
  confirmed?: boolean;
}

export interface ImportReplayOptions {
  /** Timestamp for the imported entry (defaults to the current time). */
  now?: string;
  /** Signed-in username used to pick which side of the replay belongs to the player. */
  selfName?: string;
  /** Explicitly choose which side is treated as the player; overrides selfName detection. */
  player?: 'p1' | 'p2';
}

export interface ImportReplayResult {
  entry: BattleHistoryEntry;
  duplicate: boolean;
}

export type ImportedReplayParseResult =
  { ok: true; entry: BattleHistoryEntry; log: string } | { ok: false; error: string };

export const MAX_IMPORT_REPLAY_LENGTH = 2_000_000;

const defaultHistoryStorage: HistoryStorage = {
  read: (path) => storageRead(path),
  write: (path, contents) => storageWrite(path, contents),
  delete: (path) => storageDelete(path),
  list: (dir) => storageList(dir),
};

function historyNameId(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]+/g, '');
}

function historyHash(text: string): string {
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

/** Parse pasted or file-loaded Showdown replay log text into a history entry + raw log. */
export function parseImportedReplayLog(
  rawText: string,
  options: ImportReplayOptions = {},
): ImportedReplayParseResult {
  if (typeof rawText !== 'string' || !rawText.trim()) {
    return { ok: false, error: 'Paste a Showdown replay log or choose a replay file.' };
  }
  if (rawText.length > MAX_IMPORT_REPLAY_LENGTH) {
    return { ok: false, error: 'This replay log is too large to import.' };
  }
  const trimmedInput = rawText.trim();
  if (/^https?:\/\//i.test(trimmedInput)) {
    return {
      ok: false,
      error:
        'Replay URLs cannot be fetched while offline. Download the replay log or paste its raw log text instead.',
    };
  }
  const normalized = rawText
    .replace(/^\uFEFF/, '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n');
  const rawLines = normalized.split('\n').map((line) => line.replace(/[ \t]+$/, ''));
  let start = 0;
  let end = rawLines.length;
  while (start < end && rawLines[start]!.trim() === '') start += 1;
  while (end > start && rawLines[end - 1]!.trim() === '') end -= 1;
  const lines = rawLines.slice(start, end);
  const log = lines.join('\n');
  if (!log) return { ok: false, error: 'Paste a Showdown replay log or choose a replay file.' };

  const players: { p1: string; p2: string } = { p1: '', p2: '' };
  const teamSpecies: { p1: string[]; p2: string[] } = { p1: [], p2: [] };
  let tier = '';
  let winner: string | null = null;
  let tie = false;
  let headerRoomId: string | null = null;
  let headerFormat = '';
  let hasBattleContent = false;

  for (const line of lines) {
    if (line.startsWith('>')) {
      const marker = line.slice(1).trim().toLowerCase();
      if (!headerRoomId && /^battle-[a-z0-9-]+$/.test(marker)) {
        headerRoomId = marker;
        headerFormat = marker.split('-')[1] ?? '';
      }
      continue;
    }
    if (!line.startsWith('|')) continue;
    const parts = line.split('|');
    const cmd = parts[1] ?? '';
    if (cmd === 'player') {
      const side = parts[2];
      const name = (parts[3] ?? '').trim();
      if (side === 'p1' || side === 'p2') players[side] = name;
    } else if (cmd === 'tier') {
      tier = (parts[2] ?? '').trim();
    } else if (cmd === 'win') {
      winner = (parts[2] ?? '').trim();
    } else if (cmd === 'tie') {
      tie = true;
    } else if (cmd === 'poke') {
      const side = parts[2];
      const species = (parts[3] ?? '').split(',')[0]?.trim() ?? '';
      if ((side === 'p1' || side === 'p2') && species) teamSpecies[side].push(species);
    }
    if (
      cmd === 'start' ||
      cmd === 'turn' ||
      cmd === 'move' ||
      cmd === 'switch' ||
      cmd === 'faint' ||
      cmd === 'damage'
    ) {
      hasBattleContent = true;
    }
  }

  if (!players.p1 || !players.p2) {
    return {
      ok: false,
      error:
        'This does not look like a Showdown replay log: missing |player|p1 and |player|p2 lines.',
    };
  }
  if (!hasBattleContent) {
    return { ok: false, error: 'This replay log contains no battle turns or actions.' };
  }
  if (!winner && !tie) {
    return { ok: false, error: 'Replay log is incomplete: missing |win| or |tie| result.' };
  }
  const formatId = (tier || headerFormat).toLowerCase().replace(/[^a-z0-9]/g, '');
  if (!formatId) {
    return { ok: false, error: 'Could not find a format tier in the replay log.' };
  }

  let selfSide: 'p1' | 'p2' = options.player ?? 'p1';
  if (!options.player && options.selfName) {
    const selfId = historyNameId(options.selfName);
    if (selfId && selfId === historyNameId(players.p1)) selfSide = 'p1';
    else if (selfId && selfId === historyNameId(players.p2)) selfSide = 'p2';
  }
  const opponent = selfSide === 'p1' ? players.p2 : players.p1;
  let result: BattleHistoryEntry['result'];
  if (tie) {
    result = 'tie';
  } else {
    const winnerId = historyNameId(winner ?? '');
    const selfId = historyNameId(selfSide === 'p1' ? players.p1 : players.p2);
    const opponentId = historyNameId(opponent);
    if (!winnerId || (winnerId !== selfId && winnerId !== opponentId)) {
      return {
        ok: false,
        error: `Replay winner "${winner ?? ''}" does not match either player name.`,
      };
    }
    result = winnerId === selfId ? 'win' : 'loss';
  }

  const id =
    headerRoomId && isSafeHistoryId(headerRoomId)
      ? headerRoomId
      : `imported-${log.length.toString(36)}-${historyHash(log)}`;
  const entry: BattleHistoryEntry = {
    id,
    date: options.now ?? new Date().toISOString(),
    format: formatId,
    opponent,
    result,
    reason: null,
    teamUsed: {
      id: '',
      name: '',
      pokemon: normalizeHistoryTeamMembers(
        teamSpecies[selfSide].map((species) => ({ species, shiny: false })),
      ),
    },
    logPath: historyLogPath(id),
  };
  return { ok: true, entry, log };
}

function isSafeHistoryId(id: unknown): id is string {
  return (
    typeof id === 'string' &&
    id.length > 0 &&
    id !== '.' &&
    id !== '..' &&
    !id.includes('..') &&
    /^[A-Za-z0-9._-]+$/.test(id)
  );
}

/** Relative confined path of the raw log for one battle history entry. */
export function historyLogPath(id: string): string {
  if (!isSafeHistoryId(id)) throw new Error('history_path_rejected');
  return assertConfinedStoragePath(`${HISTORY_LOGS_DIR}/${id}.log`);
}

function cloneEntry(entry: BattleHistoryEntry): BattleHistoryEntry {
  return JSON.parse(JSON.stringify(entry)) as BattleHistoryEntry;
}

function sanitizeAnnotationsCache(value: unknown): HistoryAnnotationsCache | undefined {
  if (!value || typeof value !== 'object') return undefined;
  const raw = value as Record<string, unknown>;
  if (!Array.isArray(raw.cards) || !Array.isArray(raw.referenceEntries)) return undefined;
  return {
    cards: raw.cards as CoachCard[],
    referenceEntries: raw.referenceEntries as ReferenceEntry[],
  };
}

function normalizeTeamText(text: string): string {
  return text.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/** Normalize and cap an own-team roster snapshot (max six members, own side only). */
export function normalizeHistoryTeamMembers(value: unknown): BattleHistoryTeamMember[] {
  if (!Array.isArray(value)) return [];
  const members: BattleHistoryTeamMember[] = [];
  for (const raw of value) {
    if (!raw || typeof raw !== 'object') continue;
    const record = raw as Record<string, unknown>;
    const species = typeof record.species === 'string' ? record.species.trim() : '';
    if (!species) continue;
    const rawNickname = typeof record.nickname === 'string' ? record.nickname.trim() : '';
    const nickname =
      rawNickname && normalizeTeamText(rawNickname) !== normalizeTeamText(species)
        ? rawNickname
        : undefined;
    const member: BattleHistoryTeamMember = { species, shiny: record.shiny === true };
    if (nickname) member.nickname = nickname;
    members.push(member);
    if (members.length >= 6) break;
  }
  return members;
}

function sanitizeEntry(value: unknown): BattleHistoryEntry | null {
  if (!value || typeof value !== 'object') return null;
  const raw = value as Record<string, unknown>;
  if (!isSafeHistoryId(raw.id)) return null;
  if (raw.result !== 'win' && raw.result !== 'loss' && raw.result !== 'tie') return null;
  const teamRaw =
    raw.teamUsed && typeof raw.teamUsed === 'object'
      ? (raw.teamUsed as Record<string, unknown>)
      : {};
  const entry: BattleHistoryEntry = {
    id: raw.id,
    date: typeof raw.date === 'string' ? raw.date : '',
    format: typeof raw.format === 'string' ? raw.format : 'gen9monotype',
    opponent: typeof raw.opponent === 'string' ? raw.opponent : '',
    result: raw.result,
    reason: typeof raw.reason === 'string' ? raw.reason : null,
    teamUsed: {
      id: typeof teamRaw.id === 'string' ? teamRaw.id : '',
      name: typeof teamRaw.name === 'string' ? teamRaw.name : '',
      pokemon: normalizeHistoryTeamMembers(teamRaw.pokemon),
    },
    // Always derive the confined log path from the safe entry id; never trust/read arbitrary
    // paths from index.json.
    logPath: historyLogPath(raw.id),
  };
  const annotationsCache = sanitizeAnnotationsCache(raw.annotationsCache);
  if (annotationsCache) entry.annotationsCache = annotationsCache;
  return entry;
}

function sortChronological(entries: BattleHistoryEntry[]): BattleHistoryEntry[] {
  return [...entries].sort((left, right) => {
    const leftTime = Date.parse(left.date);
    const rightTime = Date.parse(right.date);
    if (Number.isFinite(leftTime) && Number.isFinite(rightTime) && leftTime !== rightTime) {
      return rightTime - leftTime;
    }
    if (left.date !== right.date) return left.date < right.date ? 1 : -1;
    return left.id.localeCompare(right.id);
  });
}

export class HistoryStore {
  private readonly storage: HistoryStorage;

  constructor(options: HistoryStoreOptions = {}) {
    this.storage = options.storage ?? defaultHistoryStorage;
  }

  /** Chronological list (newest first) of saved battle metadata; raw logs are never embedded. */
  async list(): Promise<BattleHistoryEntry[]> {
    const entries = await this.readIndex();
    return sortChronological(entries).map(cloneEntry);
  }

  async get(id: string): Promise<BattleHistoryEntry | null> {
    if (!isSafeHistoryId(id)) return null;
    const entries = await this.readIndex();
    const found = entries.find((entry) => entry.id === id);
    return found ? cloneEntry(found) : null;
  }

  async loadLog(id: string): Promise<string | null> {
    const entry = await this.get(id);
    if (!entry) return null;
    return this.storage.read(entry.logPath);
  }

  /** Export the stored raw log as standard Showdown log text. */
  async exportLog(id: string): Promise<string> {
    const log = await this.loadLog(id);
    if (log === null) throw new Error(`history log not found: ${id}`);
    return log;
  }

  /** Validate and save a pasted or file-loaded Showdown replay log into local history. */
  async importReplayLog(
    rawText: string,
    options: ImportReplayOptions = {},
  ): Promise<ImportReplayResult> {
    const parsed = parseImportedReplayLog(rawText, options);
    if (!parsed.ok) throw new Error(parsed.error);
    const entries = await this.readIndex();
    const existing = entries.find((entry) => entry.id === parsed.entry.id);
    if (existing) return { entry: cloneEntry(existing), duplicate: true };
    await this.saveEntry(parsed.entry, parsed.log);
    return { entry: cloneEntry(parsed.entry), duplicate: false };
  }

  /**
   * Persist one entry and (when provided) its raw log. Idempotent by Battle History Entry.id:
   * re-sending the same battle id keeps one index entry and never duplicates or embeds the log.
   */
  async saveEntry(entry: BattleHistoryEntry, log?: string): Promise<BattleHistoryEntry> {
    const clean = sanitizeEntry(entry);
    if (!clean) throw new Error('history_entry_invalid');
    if (typeof log === 'string') {
      const existingLog = await this.storage.read(clean.logPath);
      if (existingLog === null) await this.storage.write(clean.logPath, log);
    }
    const entries = await this.readIndex();
    const existing = entries.find((candidate) => candidate.id === clean.id);
    if (existing) return cloneEntry(existing);
    entries.push(clean);
    await this.writeIndex(entries);
    return cloneEntry(clean);
  }

  /** Delete one entry and its log only after explicit confirmation; teams/settings are untouched. */
  async deleteEntry(id: string, options: ConfirmHistoryActionOptions = {}): Promise<void> {
    if (options.confirmed !== true) {
      throw new Error('confirmation_required: deleting a history entry requires confirmation');
    }
    if (!isSafeHistoryId(id)) return;
    const entries = await this.readIndex();
    const target = entries.find((entry) => entry.id === id);
    if (!target) return;
    const remaining = entries.filter((entry) => entry.id !== id);
    await this.writeIndex(remaining);
    await this.removeHistoryFile(target.logPath);
  }

  /** Clear all history entries and logs only after explicit confirmation; teams/settings stay. */
  async clearAll(options: ConfirmHistoryActionOptions = {}): Promise<void> {
    if (options.confirmed !== true) {
      throw new Error('confirmation_required: clearing history requires confirmation');
    }
    const entries = await this.readIndex();
    const logPaths = new Set(entries.map((entry) => entry.logPath));
    if (this.storage.list) {
      try {
        const names = await this.storage.list(HISTORY_LOGS_DIR);
        for (const name of names) {
          if (
            typeof name !== 'string' ||
            name.length === 0 ||
            name === '.' ||
            name === '..' ||
            /[\\/]/.test(name)
          ) {
            continue;
          }
          logPaths.add(assertConfinedStoragePath(`${HISTORY_LOGS_DIR}/${name}`));
        }
      } catch {
        // Even if listing the logs directory fails, known entry logs and index are still cleared.
      }
    }
    for (const logPath of logPaths) {
      await this.removeHistoryFile(logPath);
    }
    await this.writeIndex([]);
  }

  private async readIndex(): Promise<BattleHistoryEntry[]> {
    const raw = await this.storage.read(HISTORY_INDEX_PATH);
    if (!raw) return [];
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return [];
    }
    const list: unknown[] = Array.isArray(parsed) ? parsed : [];
    const entries: BattleHistoryEntry[] = [];
    const seen = new Set<string>();
    for (const candidate of list) {
      const entry = sanitizeEntry(candidate);
      if (!entry || seen.has(entry.id)) continue;
      seen.add(entry.id);
      entries.push(entry);
    }
    return entries;
  }

  private async writeIndex(entries: BattleHistoryEntry[]): Promise<void> {
    await this.storage.write(HISTORY_INDEX_PATH, JSON.stringify(entries.map(cloneEntry), null, 2));
  }

  private async removeHistoryFile(logPath: string): Promise<void> {
    const confined = assertConfinedStoragePath(logPath);
    if (!confined.startsWith(`${HISTORY_LOGS_DIR}/`)) {
      throw new Error('history_path_rejected');
    }
    if (this.storage.delete) await this.storage.delete(confined);
  }
}

export function createHistoryStore(options: HistoryStoreOptions = {}): HistoryStore {
  return new HistoryStore(options);
}

/** Default shared history store used by the app. */
export const historyStore = createHistoryStore();
