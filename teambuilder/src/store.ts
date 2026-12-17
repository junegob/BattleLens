// Team store (T065, FR-029, FR-033, FR-037, contracts/team-format.md, data-model.md Team).
// Persists Team metadata to teams/index.json and canonical Showdown text to teams/<id>.txt.
// Drafts autosave in teams/drafts/<id>.json and restore on load; edits are locked while
// queued or in battle.

import {
  computeTeamStudy,
  getGameFormat,
  isMonotypeFormat,
  packTeamText,
} from '@showdown-enhanced/coach/dex';
import { searchSpecies } from './pickers';
import { createSetForSpecies } from './set-editor';
import { parseShowdownTeam, serializeShowdownTeam } from './teams';
import type { PokemonSet, Team, ValidationResult } from './types';

export type { PokemonSet, Team, ValidationResult } from './types';

export const TEAMS_INDEX_PATH = 'teams/index.json';
export const DRAFTS_DIR = 'teams/drafts';

export function teamTextPath(id: string): string {
  return `teams/${id}.txt`;
}

export function teamDraftPath(id: string): string {
  return `${DRAFTS_DIR}/${id}.json`;
}

export interface TeamStorage {
  read(path: string): Promise<string | null>;
  write(path: string, contents: string): Promise<void>;
  delete?(path: string): Promise<void>;
  list?(dir: string): Promise<string[]>;
}

export interface TeamStoreOptions {
  storage: TeamStorage;
  now?: () => string;
  generateId?: () => string;
}

export interface EditLockState {
  queued: boolean;
  inBattle: boolean;
}

export interface CreateTeamInput {
  name: string;
  sharedType?: string;
  format?: string;
  sets?: PokemonSet[];
  showdownText?: string;
}

export type TeamUpdate = Partial<
  Pick<Team, 'name' | 'format' | 'sharedType' | 'sets' | 'showdownText' | 'validation'>
>;

interface RawTeamRecord {
  id: string;
  name: string;
  format: string;
  sharedType: string;
  validation: ValidationResult;
  draft: boolean;
  updatedAt: string;
  showdownText: string;
  packedTeam?: string;
}

let fallbackIdCounter = 0;

function defaultGenerateId(): string {
  const cryptoApi = globalThis.crypto as { randomUUID?: () => string } | undefined;
  if (cryptoApi?.randomUUID) return cryptoApi.randomUUID();
  fallbackIdCounter += 1;
  return `team-${Date.now().toString(36)}-${fallbackIdCounter}`;
}

function cloneTeam(team: Team): Team {
  const clone = JSON.parse(JSON.stringify(team)) as Team;
  delete clone.studySummary;
  return { ...clone, studySummary: computeTeamStudy(clone) };
}

function sanitizeValidation(value: unknown, checkedAt: string): ValidationResult {
  const raw = value && typeof value === 'object' ? (value as Record<string, unknown>) : {};
  const verdict =
    raw.verdict === 'accepted' ||
    raw.verdict === 'rejected' ||
    raw.verdict === 'unvalidated' ||
    raw.verdict === 'error'
      ? raw.verdict
      : 'unvalidated';
  const source =
    raw.source === 'server' || raw.source === 'local-preview' ? raw.source : 'local-preview';
  const messages = Array.isArray(raw.messages) ? raw.messages.map(String) : [];
  const checked = typeof raw.checkedAt === 'string' ? raw.checkedAt : checkedAt;
  return { verdict, messages, checkedAt: checked, source };
}

function unvalidatedResult(checkedAt: string): ValidationResult {
  return { verdict: 'unvalidated', messages: [], checkedAt, source: 'local-preview' };
}

function tryPack(showdownText: string): string | undefined {
  try {
    return packTeamText(showdownText);
  } catch {
    return undefined;
  }
}

function defaultSetForType(sharedType: string): PokemonSet {
  const match = searchSpecies('', { type: sharedType, limit: 1 })[0];
  const species = match?.name ?? 'Pikachu';
  return createSetForSpecies(species, sharedType);
}

function normalizeFormatId(format: unknown, fallback = 'gen9monotype'): string {
  const id = typeof format === 'string' ? format.trim().toLowerCase() : '';
  return getGameFormat(id) ? id : fallback;
}

function defaultSetForFormat(format: string, sharedType: string): PokemonSet {
  if (isMonotypeFormat(format)) return defaultSetForType(sharedType || 'Normal');
  const match = searchSpecies('', { limit: 1 })[0];
  return createSetForSpecies(match?.name ?? 'Pikachu');
}

export class TeamStore {
  private readonly storage: TeamStorage;
  private readonly now: () => string;
  private readonly generateId: () => string;
  private readonly teams = new Map<string, Team>();
  private readonly listeners = new Set<(teams: Team[]) => void>();
  private lock: EditLockState = { queued: false, inBattle: false };

  constructor(options: TeamStoreOptions) {
    this.storage = options.storage;
    this.now = options.now ?? (() => new Date().toISOString());
    this.generateId = options.generateId ?? defaultGenerateId;
  }

  async load(): Promise<Team[]> {
    this.teams.clear();
    const records = await this.readIndex();
    for (const record of records) {
      const savedFile = await this.storage.read(teamTextPath(record.id));
      const savedText = savedFile ?? record.showdownText;
      const savedSets = parseShowdownTeam(savedText);
      let team: Team = {
        id: record.id,
        name: record.name,
        format: record.format,
        sharedType: record.sharedType,
        sets: savedSets,
        validation: sanitizeValidation(record.validation, record.updatedAt),
        draft: false,
        updatedAt: record.updatedAt,
        showdownText: serializeShowdownTeam(savedSets),
      };

      const draftRaw = await this.storage.read(teamDraftPath(record.id));
      if (draftRaw) {
        try {
          const parsed = JSON.parse(draftRaw) as Partial<Team>;
          const draftSets = Array.isArray(parsed.sets)
            ? parsed.sets
            : parseShowdownTeam(
                typeof parsed.showdownText === 'string' ? parsed.showdownText : savedText,
              );
          const canonicalText =
            typeof parsed.showdownText === 'string'
              ? parsed.showdownText
              : serializeShowdownTeam(draftSets);
          const draftFormat =
            typeof parsed.format === 'string' && getGameFormat(parsed.format)
              ? parsed.format.toLowerCase()
              : record.format;
          team = {
            id: record.id,
            name: typeof parsed.name === 'string' ? parsed.name : record.name,
            format: draftFormat,
            sharedType:
              typeof parsed.sharedType === 'string' ? parsed.sharedType : record.sharedType,
            sets: draftSets,
            validation: sanitizeValidation(
              parsed.validation ?? record.validation,
              record.updatedAt,
            ),
            draft: true,
            updatedAt: typeof parsed.updatedAt === 'string' ? parsed.updatedAt : record.updatedAt,
            showdownText: canonicalText,
          };
        } catch {
          // Corrupt draft is ignored; saved team remains available.
        }
      }
      this.teams.set(team.id, team);
    }
    this.notify();
    return this.listTeams();
  }

  listTeams(): Team[] {
    return [...this.teams.values()].map(cloneTeam);
  }

  getTeam(id: string): Team | null {
    const team = this.teams.get(id);
    return team ? cloneTeam(team) : null;
  }

  subscribe(listener: (teams: Team[]) => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  setEditLock(lock: Partial<EditLockState>): void {
    this.lock = {
      queued: lock.queued ?? this.lock.queued,
      inBattle: lock.inBattle ?? this.lock.inBattle,
    };
  }

  getEditLock(): EditLockState {
    return { ...this.lock };
  }

  isEditLocked(): boolean {
    return this.lock.queued || this.lock.inBattle;
  }

  private assertEditable(): void {
    if (this.isEditLocked()) {
      throw new Error('Team editing is locked while queued or in a battle.');
    }
  }

  private requireTeam(id: string): Team {
    const team = this.teams.get(id);
    if (!team) throw new Error(`team_not_found: ${id}`);
    return team;
  }

  async createTeam(input: CreateTeamInput): Promise<Team> {
    this.assertEditable();
    const timestamp = this.now();
    const id = this.generateId();
    const name = String(input.name ?? '').trim() || 'Untitled Team';
    const format = normalizeFormatId(input.format);
    const monotype = isMonotypeFormat(format);
    const sharedType = monotype ? String(input.sharedType ?? '').trim() || 'Normal' : '';

    let sets: PokemonSet[];
    if (typeof input.showdownText === 'string' && input.showdownText.trim() !== '') {
      sets = parseShowdownTeam(input.showdownText);
    } else if (Array.isArray(input.sets) && input.sets.length > 0) {
      sets = input.sets.map((set) => ({ ...set }));
    } else {
      sets = [defaultSetForFormat(format, sharedType)];
    }
    if (sets.length < 1) throw new Error('A team must have at least 1 Pokémon set.');
    if (sets.length > 6) throw new Error('A team can have at most 6 Pokémon sets.');
    const showdownText = serializeShowdownTeam(sets);
    const canonicalSets = parseShowdownTeam(showdownText);

    const team: Team = {
      id,
      name,
      format,
      sharedType,
      sets: canonicalSets,
      validation: unvalidatedResult(timestamp),
      draft: false,
      updatedAt: timestamp,
      showdownText,
    };
    this.teams.set(id, team);
    await this.writeTeamFile(id, showdownText);
    await this.writeIndex();
    this.notify();
    return cloneTeam(team);
  }

  async updateTeam(id: string, changes: TeamUpdate): Promise<Team> {
    this.assertEditable();
    const current = this.requireTeam(id);
    const timestamp = this.now();

    let sets = current.sets;
    let showdownText = current.showdownText;
    if (Array.isArray(changes.sets)) {
      showdownText = serializeShowdownTeam(changes.sets);
      sets = parseShowdownTeam(showdownText);
    } else if (typeof changes.showdownText === 'string') {
      sets = parseShowdownTeam(changes.showdownText);
      showdownText = serializeShowdownTeam(sets);
    }
    if (sets.length < 1) throw new Error('A team must have at least 1 Pokémon set.');
    if (sets.length > 6) throw new Error('A team can have at most 6 Pokémon sets.');

    const nextFormat =
      typeof changes.format === 'string' && getGameFormat(changes.format)
        ? changes.format.toLowerCase()
        : current.format;
    let nextSharedType =
      typeof changes.sharedType === 'string' ? changes.sharedType.trim() : current.sharedType;
    if (isMonotypeFormat(nextFormat)) {
      if (!nextSharedType) nextSharedType = 'Normal';
    } else {
      nextSharedType = '';
    }
    const next: Team = {
      ...current,
      name:
        typeof changes.name === 'string' && changes.name.trim()
          ? changes.name.trim()
          : current.name,
      format: nextFormat,
      sharedType: nextSharedType,
      sets,
      showdownText,
      validation: changes.validation
        ? sanitizeValidation(changes.validation, timestamp)
        : unvalidatedResult(timestamp),
      draft: true,
      updatedAt: timestamp,
    };
    this.teams.set(id, next);
    await this.storage.write(teamDraftPath(id), JSON.stringify(next, null, 2));
    await this.writeIndex();
    this.notify();
    return cloneTeam(next);
  }

  async saveTeam(id: string): Promise<Team> {
    this.assertEditable();
    const current = this.requireTeam(id);
    const timestamp = this.now();
    const next: Team = { ...current, draft: false, updatedAt: timestamp };
    this.teams.set(id, next);
    await this.writeTeamFile(id, next.showdownText);
    await this.removeFile(teamDraftPath(id));
    await this.writeIndex();
    this.notify();
    return cloneTeam(next);
  }

  async discardDraft(id: string): Promise<Team> {
    this.assertEditable();
    const current = this.requireTeam(id);
    const timestamp = this.now();
    const savedFile = await this.storage.read(teamTextPath(id));
    const sets = savedFile ? parseShowdownTeam(savedFile) : current.sets;
    const showdownText = savedFile ? serializeShowdownTeam(sets) : current.showdownText;
    const next: Team = {
      ...current,
      sets,
      showdownText,
      validation: unvalidatedResult(timestamp),
      draft: false,
      updatedAt: timestamp,
    };
    this.teams.set(id, next);
    await this.removeFile(teamDraftPath(id));
    await this.writeIndex();
    this.notify();
    return cloneTeam(next);
  }

  async duplicateTeam(id: string, newName?: string): Promise<Team> {
    this.assertEditable();
    const source = this.requireTeam(id);
    const timestamp = this.now();
    const copyId = this.generateId();
    const sets = source.sets.map((set) => ({ ...set }));
    const showdownText = serializeShowdownTeam(sets);
    const copy: Team = {
      id: copyId,
      name: (newName ?? '').trim() || `${source.name} (copy)`,
      format: source.format,
      sharedType: source.sharedType,
      sets: parseShowdownTeam(showdownText),
      validation: unvalidatedResult(timestamp),
      draft: false,
      updatedAt: timestamp,
      showdownText,
    };
    this.teams.set(copyId, copy);
    await this.writeTeamFile(copyId, showdownText);
    await this.writeIndex();
    this.notify();
    return cloneTeam(copy);
  }

  async renameTeam(id: string, name: string): Promise<Team> {
    this.assertEditable();
    const current = this.requireTeam(id);
    const trimmed = String(name ?? '').trim();
    if (!trimmed) throw new Error('Team name is required.');
    const timestamp = this.now();
    const next: Team = { ...current, name: trimmed, updatedAt: timestamp };
    this.teams.set(id, next);
    if (next.draft) {
      await this.storage.write(teamDraftPath(id), JSON.stringify(next, null, 2));
    }
    await this.writeIndex();
    this.notify();
    return cloneTeam(next);
  }

  async deleteTeam(id: string): Promise<void> {
    this.assertEditable();
    this.requireTeam(id);
    this.teams.delete(id);
    await this.removeFile(teamTextPath(id));
    await this.removeFile(teamDraftPath(id));
    await this.writeIndex();
    this.notify();
  }

  async setValidation(id: string, validation: ValidationResult): Promise<Team> {
    const current = this.requireTeam(id);
    const timestamp = this.now();
    const next: Team = {
      ...current,
      validation: sanitizeValidation(validation, timestamp),
      updatedAt: timestamp,
    };
    this.teams.set(id, next);
    if (next.draft) {
      await this.storage.write(teamDraftPath(id), JSON.stringify(next, null, 2));
    }
    await this.writeIndex();
    this.notify();
    return cloneTeam(next);
  }

  // ---- persistence internals ----

  private async writeTeamFile(id: string, contents: string): Promise<void> {
    await this.storage.write(teamTextPath(id), contents);
  }

  private async removeFile(path: string): Promise<void> {
    if (this.storage.delete) {
      await this.storage.delete(path);
    }
  }

  private buildRecords(): RawTeamRecord[] {
    const records: RawTeamRecord[] = [];
    for (const team of this.teams.values()) {
      const record: RawTeamRecord = {
        id: team.id,
        name: team.name,
        format: team.format,
        sharedType: team.sharedType,
        validation: team.validation,
        draft: team.draft,
        updatedAt: team.updatedAt,
        showdownText: team.showdownText,
      };
      const packed = tryPack(team.showdownText);
      if (packed) record.packedTeam = packed;
      records.push(record);
    }
    return records;
  }

  private async writeIndex(): Promise<void> {
    await this.storage.write(TEAMS_INDEX_PATH, JSON.stringify(this.buildRecords(), null, 2));
  }

  private async readIndex(): Promise<RawTeamRecord[]> {
    const raw = await this.storage.read(TEAMS_INDEX_PATH);
    if (!raw) return [];
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return [];
    }
    let list: unknown[] = [];
    if (Array.isArray(parsed)) {
      list = parsed;
    } else if (
      parsed &&
      typeof parsed === 'object' &&
      Array.isArray((parsed as { teams?: unknown[] }).teams)
    ) {
      list = (parsed as { teams: unknown[] }).teams;
    }
    const records: RawTeamRecord[] = [];
    for (const candidate of list) {
      if (!candidate || typeof candidate !== 'object') continue;
      const rawRecord = candidate as Record<string, unknown>;
      if (typeof rawRecord.id !== 'string' || typeof rawRecord.name !== 'string') continue;
      const rawFormat = rawRecord.format;
      if (rawFormat !== undefined && (typeof rawFormat !== 'string' || !getGameFormat(rawFormat))) {
        continue;
      }
      const format = normalizeFormatId(rawFormat);
      const updatedAt = typeof rawRecord.updatedAt === 'string' ? rawRecord.updatedAt : '';
      records.push({
        id: rawRecord.id,
        name: rawRecord.name,
        format,
        sharedType:
          typeof rawRecord.sharedType === 'string'
            ? rawRecord.sharedType
            : isMonotypeFormat(format)
              ? 'Normal'
              : '',
        validation: sanitizeValidation(rawRecord.validation, updatedAt),
        draft: rawRecord.draft === true,
        updatedAt,
        showdownText: typeof rawRecord.showdownText === 'string' ? rawRecord.showdownText : '',
        packedTeam: typeof rawRecord.packedTeam === 'string' ? rawRecord.packedTeam : undefined,
      });
    }
    return records;
  }

  private notify(): void {
    const snapshot = this.listTeams();
    for (const listener of this.listeners) listener(snapshot);
  }
}

export function createTeamStore(options: TeamStoreOptions): TeamStore {
  return new TeamStore(options);
}
