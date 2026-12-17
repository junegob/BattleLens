import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { createSetForSpecies } from '../../teambuilder/src/set-editor';
import { isSpeciesEligibleForType } from '../../teambuilder/src/monotype';
import { parseShowdownTeam, serializeShowdownTeam } from '../../teambuilder/src/teams';
import {
  createTeamStore,
  type TeamStorage,
  type ValidationResult,
} from '../../teambuilder/src/store';
import { loadLobbyTeams } from '../../app/src/state/teams';

function makeStorage(): TeamStorage & { files: Map<string, string> } {
  const files = new Map<string, string>();
  return {
    files,
    async read(path: string) {
      return files.get(path) ?? null;
    },
    async write(path: string, contents: string) {
      files.set(path, contents);
    },
    async delete(path: string) {
      files.delete(path);
    },
    async list(dir: string) {
      const prefix = dir.endsWith('/') ? dir : `${dir}/`;
      return [...files.keys()]
        .filter((path) => path.startsWith(prefix))
        .map((path) => path.slice(prefix.length));
    },
  };
}

function makeClock(start = Date.parse('2026-12-17T00:00:00.000Z')) {
  let tick = 0;
  return () => new Date(start + tick++ * 60_000).toISOString();
}

function makeIds() {
  let n = 0;
  return () => `team-${++n}`;
}

function pikachuSet() {
  return {
    ...createSetForSpecies('Pikachu', 'Electric'),
    moves: ['Thunderbolt', 'Quick Attack', 'Protect', 'Thunder Wave'],
  };
}

function squirtleSet() {
  return {
    ...createSetForSpecies('Squirtle', 'Water'),
    item: 'Leftovers',
    moves: ['Surf', 'Protect', 'Tackle', 'Water Gun'],
  };
}

const SERVER_ACCEPTED: ValidationResult = {
  verdict: 'accepted',
  messages: [],
  checkedAt: '2026-12-17T12:00:00.000Z',
  source: 'server',
};

describe('team store CRUD and persistence (T056, FR-029, contracts/team-format.md)', () => {
  it('loads empty storage and creates a persisted Team with all data-model fields', async () => {
    const storage = makeStorage();
    const store = createTeamStore({ storage, now: makeClock(), generateId: makeIds() });
    expect(await store.load()).toEqual([]);

    const set = squirtleSet();
    const team = await store.createTeam({
      name: 'Water Squad',
      sharedType: 'Water',
      sets: [set],
    });
    expect(team).toMatchObject({
      id: 'team-1',
      name: 'Water Squad',
      format: 'gen9monotype',
      sharedType: 'Water',
      draft: false,
      updatedAt: '2026-12-17T00:00:00.000Z',
    });
    expect(team.validation.verdict).toBe('unvalidated');
    expect(team.validation.source).toBe('local-preview');
    expect(team.showdownText).toBe(serializeShowdownTeam([set]));
    expect(team.sets).toHaveLength(1);
    expect(team.sets[0]!.derivedStats.hp).toBeGreaterThan(0);

    const index = JSON.parse(storage.files.get('teams/index.json')!) as Array<
      Record<string, unknown>
    >;
    expect(index).toHaveLength(1);
    expect(index[0]).toMatchObject({
      id: 'team-1',
      name: 'Water Squad',
      format: 'gen9monotype',
      sharedType: 'Water',
      draft: false,
      updatedAt: '2026-12-17T00:00:00.000Z',
      showdownText: team.showdownText,
    });
    expect(index[0]!.validation).toEqual(team.validation);
    expect(storage.files.get('teams/team-1.txt')).toBe(team.showdownText);
    expect(storage.files.has('teams/drafts/team-1.json')).toBe(false);
  });

  it('autosaves drafts on edit, keeps saved text until Save, and clears drafts on Save', async () => {
    const storage = makeStorage();
    const store = createTeamStore({ storage, now: makeClock(), generateId: makeIds() });
    const original = squirtleSet();
    const team = await store.createTeam({
      name: 'Water Squad',
      sharedType: 'Water',
      sets: [original],
    });
    const savedText = team.showdownText;

    await store.setValidation(team.id, SERVER_ACCEPTED);
    expect(store.getTeam(team.id)?.validation).toEqual(SERVER_ACCEPTED);

    const updatedSet = { ...original, nickname: 'Bubbles', shiny: true };
    const edited = await store.updateTeam(team.id, { sets: [updatedSet] });
    expect(edited.draft).toBe(true);
    expect(edited.validation.verdict).toBe('unvalidated');
    expect(edited.validation.source).toBe('local-preview');
    expect(edited.showdownText).toBe(serializeShowdownTeam([updatedSet]));
    expect(edited.updatedAt).not.toBe(team.updatedAt);

    const draftRaw = storage.files.get(`teams/drafts/${team.id}.json`);
    expect(draftRaw).toBeTruthy();
    const draft = JSON.parse(draftRaw!) as Record<string, unknown>;
    expect(draft).toMatchObject({
      id: team.id,
      name: 'Water Squad',
      draft: true,
      showdownText: edited.showdownText,
    });
    expect((draft.sets as Array<{ nickname: string }>)[0]!.nickname).toBe('Bubbles');
    expect(storage.files.get(`teams/${team.id}.txt`)).toBe(savedText);

    const index = JSON.parse(storage.files.get('teams/index.json')!) as Array<
      Record<string, unknown>
    >;
    expect(index[0]!.draft).toBe(true);

    const saved = await store.saveTeam(team.id);
    expect(saved.draft).toBe(false);
    expect(storage.files.get(`teams/${team.id}.txt`)).toBe(edited.showdownText);
    expect(storage.files.has(`teams/drafts/${team.id}.json`)).toBe(false);
    const savedIndex = JSON.parse(storage.files.get('teams/index.json')!) as Array<
      Record<string, unknown>
    >;
    expect(savedIndex[0]!.draft).toBe(false);
  });

  it('restores drafts on restart and can discard a draft back to saved text', async () => {
    const storage = makeStorage();
    const store1 = createTeamStore({ storage, now: makeClock(), generateId: makeIds() });
    const original = squirtleSet();
    const team = await store1.createTeam({
      name: 'Water Squad',
      sharedType: 'Water',
      sets: [original],
    });
    const editedSet = { ...original, nickname: 'Drafty', level: 50 };
    await store1.updateTeam(team.id, { sets: [editedSet] });

    const store2 = createTeamStore({
      storage,
      now: makeClock(Date.parse('2026-12-18T00:00:00.000Z')),
      generateId: makeIds(),
    });
    const loaded = await store2.load();
    expect(loaded).toHaveLength(1);
    const restored = store2.getTeam(team.id)!;
    expect(restored.draft).toBe(true);
    expect(restored.sets[0]!.nickname).toBe('Drafty');
    expect(restored.sets[0]!.level).toBe(50);
    expect(restored.showdownText).toBe(serializeShowdownTeam([editedSet]));

    const discarded = await store2.discardDraft(team.id);
    expect(discarded.draft).toBe(false);
    expect(discarded.sets[0]!.nickname).toBe('');
    expect(discarded.sets[0]!.level).toBe(100);
    expect(discarded.showdownText).toBe(serializeShowdownTeam([original]));
    expect(storage.files.has(`teams/drafts/${team.id}.json`)).toBe(false);
  });

  it('supports update from Showdown text, duplicate, rename, and delete across reloads', async () => {
    const storage = makeStorage();
    const store = createTeamStore({ storage, now: makeClock(), generateId: makeIds() });
    const team = await store.createTeam({
      name: 'Water Squad',
      sharedType: 'Water',
      sets: [squirtleSet()],
    });

    const waterText = readFileSync(resolve('tests/fixtures/teams/water-01.txt'), 'utf8');
    const fromText = await store.updateTeam(team.id, { showdownText: waterText });
    expect(fromText.sets).toHaveLength(parseShowdownTeam(waterText).length);
    expect(fromText.showdownText).toBe(serializeShowdownTeam(parseShowdownTeam(waterText)));
    expect(fromText.draft).toBe(true);
    await store.saveTeam(team.id);

    const copy = await store.duplicateTeam(team.id);
    expect(copy.id).toBe('team-2');
    expect(copy.name).toBe('Water Squad (copy)');
    expect(copy.format).toBe('gen9monotype');
    expect(copy.sharedType).toBe('Water');
    expect(copy.draft).toBe(false);
    expect(copy.validation.verdict).toBe('unvalidated');
    expect(copy.showdownText).toBe(fromText.showdownText);
    expect(storage.files.get('teams/team-2.txt')).toBe(copy.showdownText);

    const renamed = await store.renameTeam(copy.id, 'Renamed Team');
    expect(renamed.name).toBe('Renamed Team');
    expect(renamed.updatedAt).not.toBe(copy.updatedAt);

    const store2 = createTeamStore({
      storage,
      now: makeClock(Date.parse('2026-12-18T00:00:00.000Z')),
      generateId: makeIds(),
    });
    const reloaded = await store2.load();
    expect(reloaded.map((entry) => entry.name)).toEqual(['Water Squad', 'Renamed Team']);
    expect(store2.getTeam('team-2')?.showdownText).toBe(copy.showdownText);

    await store2.deleteTeam('team-2');
    expect(store2.getTeam('team-2')).toBeNull();
    expect(storage.files.has('teams/team-2.txt')).toBe(false);
    const remaining = await store2.load();
    expect(remaining.map((entry) => entry.id)).toEqual(['team-1']);
  });
});

describe('team store edit lock and validation metadata (T056, FR-007, FR-034)', () => {
  it('blocks editing while queued or in battle and unlocks afterwards', async () => {
    const storage = makeStorage();
    const store = createTeamStore({ storage, now: makeClock(), generateId: makeIds() });
    const team = await store.createTeam({
      name: 'Water Squad',
      sharedType: 'Water',
      sets: [squirtleSet()],
    });

    store.setEditLock({ queued: true });
    expect(store.isEditLocked()).toBe(true);
    await expect(store.updateTeam(team.id, { sets: [squirtleSet()] })).rejects.toThrow(
      /lock|queue|battle/i,
    );
    await expect(store.renameTeam(team.id, 'Nope')).rejects.toThrow(/lock|queue|battle/i);
    await expect(store.duplicateTeam(team.id)).rejects.toThrow(/lock|queue|battle/i);
    await expect(store.deleteTeam(team.id)).rejects.toThrow(/lock|queue|battle/i);
    await expect(store.saveTeam(team.id)).rejects.toThrow(/lock|queue|battle/i);

    store.setEditLock({ queued: false, inBattle: true });
    expect(store.isEditLocked()).toBe(true);
    await expect(store.renameTeam(team.id, 'Nope')).rejects.toThrow(/lock|queue|battle/i);

    store.setEditLock({ inBattle: false });
    expect(store.isEditLocked()).toBe(false);
    const edited = await store.updateTeam(team.id, { sets: [pikachuSet()] });
    expect(edited.sets[0]!.species).toBe('Pikachu');
  });

  it('enforces 1-6 sets for updates from sets arrays and Showdown text', async () => {
    const storage = makeStorage();
    const store = createTeamStore({ storage, now: makeClock(), generateId: makeIds() });
    const team = await store.createTeam({
      name: 'Water Squad',
      sharedType: 'Water',
      sets: [squirtleSet()],
    });

    await expect(store.updateTeam(team.id, { sets: [] })).rejects.toThrow(/at least 1/i);
    await expect(store.updateTeam(team.id, { showdownText: '' })).rejects.toThrow(/at least 1/i);

    const tooManyText = Array.from({ length: 7 }, () =>
      serializeShowdownTeam([squirtleSet()]),
    ).join('\n');
    await expect(store.updateTeam(team.id, { showdownText: tooManyText })).rejects.toThrow(
      /at most 6/i,
    );
    expect(store.getTeam(team.id)?.sets).toHaveLength(1);
  });

  it('persists validation metadata and remains compatible with the lobby loader', async () => {
    const storage = makeStorage();
    const store = createTeamStore({ storage, now: makeClock(), generateId: makeIds() });
    const team = await store.createTeam({
      name: 'Water Squad',
      sharedType: 'Water',
      sets: [squirtleSet()],
    });
    await store.setValidation(team.id, SERVER_ACCEPTED);
    expect(store.getTeam(team.id)?.validation).toEqual(SERVER_ACCEPTED);

    const lobbyTeams = await loadLobbyTeams({
      read: (path) => storage.read(path),
    });
    expect(lobbyTeams).toHaveLength(1);
    expect(lobbyTeams[0]!.id).toBe(team.id);
    expect(lobbyTeams[0]!.name).toBe('Water Squad');
    expect(lobbyTeams[0]!.validation).toEqual(SERVER_ACCEPTED);
    expect(lobbyTeams[0]!.showdownText).toBe(team.showdownText);

    // Reload restores validation metadata from index.json.
    const store2 = createTeamStore({ storage, now: makeClock(), generateId: makeIds() });
    await store2.load();
    expect(store2.getTeam(team.id)?.validation).toEqual(SERVER_ACCEPTED);
  });

  it('defaults new teams to one eligible species set for the shared type', async () => {
    const storage = makeStorage();
    const store = createTeamStore({ storage, now: makeClock(), generateId: makeIds() });
    const team = await store.createTeam({ name: 'New Water', sharedType: 'Water' });
    expect(team.sets).toHaveLength(1);
    expect(isSpeciesEligibleForType(team.sets[0]!.species, 'Water')).toBe(true);
    expect(team.sharedType).toBe('Water');
    expect(team.showdownText).toBe(serializeShowdownTeam(team.sets));
  });

  it('persists non-Monotype formats, reloads them, and switches formats with the shared type', async () => {
    const storage = makeStorage();
    const store = createTeamStore({ storage, now: makeClock(), generateId: makeIds() });
    const ouTeam = await store.createTeam({ name: 'OU Squad', format: 'gen9ou' });
    expect(ouTeam.format).toBe('gen9ou');
    expect(ouTeam.sharedType).toBe('');
    expect(ouTeam.sets).toHaveLength(1);

    const updated = await store.updateTeam(ouTeam.id, {
      format: 'gen9monotype',
      sharedType: 'Water',
      sets: [squirtleSet()],
    });
    expect(updated.format).toBe('gen9monotype');
    expect(updated.sharedType).toBe('Water');
    const backToOu = await store.updateTeam(ouTeam.id, { format: 'gen9ou' });
    expect(backToOu.format).toBe('gen9ou');
    expect(backToOu.sharedType).toBe('');

    await store.saveTeam(ouTeam.id);
    const reloaded = createTeamStore({ storage, now: makeClock(), generateId: makeIds() });
    const teams = await reloaded.load();
    expect(teams[0]).toMatchObject({ id: ouTeam.id, format: 'gen9ou', sharedType: '' });

    const lobbyTeams = await loadLobbyTeams({ read: (path) => storage.read(path) });
    expect(lobbyTeams[0]).toMatchObject({ id: ouTeam.id, format: 'gen9ou', sharedType: '' });
    const copy = await reloaded.duplicateTeam(ouTeam.id);
    expect(copy.format).toBe('gen9ou');
  });
});
