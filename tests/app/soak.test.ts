// SC-007 50-battle soak run against an in-process local/mock Showdown protocol server.
// Verifies zero crashes, zero lost teams/history, and no duplicate or missing history on disconnect.

import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

import { BattleStore, type BattleHistoryStorage } from '../../app/src/state/battle';
import { createHistoryStore } from '../../app/src/state/history';
import { LobbyController } from '../../app/src/state/lobby';
import { createSettingsStore } from '../../app/src/state/settings';
import { parseShowdownTeam } from '../../teambuilder/src/teams';
import { createTeamStore } from '../../teambuilder/src/store';

const SOAK_BATTLES = 50;
const BASE_ID = 10_000;

interface MemoryStorage extends BattleHistoryStorage {
  files: Map<string, string>;
  delete(path: string): Promise<void>;
  list(dir: string): Promise<string[]>;
}

function memoryStorage(): MemoryStorage {
  const files = new Map<string, string>();
  return {
    files,
    async read(path) {
      return files.get(path) ?? null;
    },
    async write(path, contents) {
      files.set(path, contents);
    },
    async delete(path) {
      files.delete(path);
    },
    async list(dir) {
      return [...files.keys()]
        .filter((key) => key.startsWith(`${dir}/`))
        .map((key) => key.slice(dir.length + 1));
    },
  };
}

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

const PREVIEW_REQUEST = JSON.stringify({
  teamPreview: true,
  side: { id: 'p1', name: 'SoakUser', pokemon: OWN_POKEMON },
});

const ACTIVE_REQUEST = JSON.stringify({
  side: { id: 'p1', name: 'SoakUser', pokemon: OWN_POKEMON },
  active: [
    {
      moves: [
        { move: 'Thunderbolt', id: 'thunderbolt', pp: 24, maxpp: 24, disabled: false },
        { move: 'Surf', id: 'surf', pp: 15, maxpp: 15, disabled: false },
      ],
    },
  ],
});

function previewStream(id: string): string {
  return [
    `>${id}`,
    '|player|p1|SoakUser|1|',
    '|player|p2|SoakOpponent|2|',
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
    `|request|${PREVIEW_REQUEST}`,
  ].join('\n');
}

function activeStream(id: string): string {
  return [
    `>${id}`,
    '|start|',
    '|switch|p1a: Pikachu|Pikachu, M|100/100',
    '|switch|p2a: Gyarados|Gyarados, M|100/100',
    '|turn|1',
    `|request|${ACTIVE_REQUEST}`,
  ].join('\n');
}

function winStream(id: string, winner: string): string {
  return [
    `>${id}`,
    '|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados',
    '|-damage|p2a: Gyarados|0/100 fnt',
    '|faint|p2a: Gyarados',
    `|win|${winner}`,
  ].join('\n');
}

interface SoakTeam {
  id: string;
  name: string;
  validation: {
    verdict: 'accepted';
    messages: string[];
    checkedAt: string;
    source: 'server';
  };
  showdownText: string;
}

describe('SC-007 50-battle soak run on the local/mock server', () => {
  it('completes 50 battles with zero crashes, zero lost teams/history, and idempotent history on disconnect', async () => {
    const storage = memoryStorage();

    // Persist a legal six-Pokémon team and settings before the soak.
    const teamStore = createTeamStore({ storage, now: () => '2026-12-17T12:00:00.000Z' });
    await teamStore.load();
    const fixtureText = readFileSync(resolve('tests/fixtures/teams/normal-01.txt'), 'utf8');
    const sets = parseShowdownTeam(fixtureText);
    const created = await teamStore.createTeam({
      name: 'Soak Team',
      sharedType: 'Normal',
      sets,
    });
    await teamStore.setValidation(created.id, {
      verdict: 'accepted',
      messages: ['Your team is valid for [Gen 9] Monotype.'],
      checkedAt: '2026-12-17T12:00:00.000Z',
      source: 'server',
    });
    await teamStore.saveTeam(created.id);
    const savedTeamBefore = teamStore.getTeam(created.id)!;

    const settings = createSettingsStore(storage);
    await settings.load();
    await settings.update({ lastTeamId: created.id, coachFeedVisible: true });

    const sent: string[] = [];
    const serverErrors: unknown[] = [];
    let currentBattle: BattleStore | null = null;
    let currentBattleNumber = 0;
    let disconnectCount = 0;

    const history = createHistoryStore({ storage });

    const scheduleServerResponse = (task: () => Promise<void> | void): void => {
      setTimeout(() => {
        void Promise.resolve()
          .then(task)
          .catch((error) => {
            serverErrors.push(error);
          });
      }, 0);
    };

    const waitUntil = async (condition: () => boolean | Promise<boolean>): Promise<void> => {
      for (let attempt = 0; attempt < 500; attempt += 1) {
        if (await condition()) return;
        await new Promise((resolve) => setTimeout(resolve, 2));
      }
      throw new Error('soak wait timed out');
    };

    const lobby = new LobbyController({
      send: async (message) => {
        await handleClientMessage(message);
      },
      canAct: () => true,
      advertisedFormatIds: ['gen9monotype'],
    });

    const handleBattleCommand = (roomId: string, command: string): void => {
      const store = currentBattle;
      if (!store) throw new Error('no active mock battle');
      if (command.startsWith('/choose team ')) {
        scheduleServerResponse(async () => {
          await store.ingestServerStream(activeStream(roomId));
        });
        return;
      }
      if (command.startsWith('/choose move ')) {
        const shouldDisconnect = currentBattleNumber % 10 === 0;
        if (shouldDisconnect) {
          disconnectCount += 1;
          scheduleServerResponse(async () => {
            await store.handleDisconnect('connection closed');
            // Duplicate end/disconnect signals must not duplicate history.
            await store.handleDisconnect('connection closed');
            await store.ingestServerStream(winStream(roomId, 'SoakOpponent'));
          });
        } else {
          scheduleServerResponse(async () => {
            await store.ingestServerStream(winStream(roomId, 'SoakUser'));
          });
        }
        return;
      }
      if (command === '/forfeit') {
        scheduleServerResponse(async () => {
          await store.ingestServerStream(winStream(roomId, 'SoakOpponent'));
        });
      }
    };

    async function handleClientMessage(message: string): Promise<void> {
      sent.push(message);
      if (message.startsWith('|/utm ')) return;
      if (message === '|/cancelsearch') return;
      if (message === '|/search gen9monotype') {
        currentBattleNumber += 1;
        const id = `battle-gen9monotype-${BASE_ID + currentBattleNumber}`;
        currentBattle = new BattleStore({
          send: async (nextMessage) => {
            await handleClientMessage(nextMessage);
          },
          storage,
          teamUsed: { id: created.id, name: created.name },
          now: () => '2026-12-17T12:05:00.000Z',
          battleId: id,
        });
        await currentBattle.ingestServerStream(previewStream(id));
        return;
      }
      const separator = message.indexOf('|');
      if (separator > 0 && message.startsWith('battle-')) {
        handleBattleCommand(message.slice(0, separator), message.slice(separator + 1));
      }
    }

    const team: SoakTeam = {
      id: created.id,
      name: created.name,
      validation: {
        verdict: 'accepted',
        messages: [],
        checkedAt: '2026-12-17T12:00:00.000Z',
        source: 'server',
      },
      showdownText: savedTeamBefore.showdownText,
    };

    for (let battle = 1; battle <= SOAK_BATTLES; battle += 1) {
      const joined = await lobby.joinQueue(team);
      expect(joined.ok, `battle ${battle} queue join`).toBe(true);
      expect(currentBattle, `battle ${battle} created`).not.toBeNull();
      const store = currentBattle!;
      expect(store.getSnapshot().battle.status, `battle ${battle} preview`).toBe('preview');
      if (battle % 2 === 0) store.movePreview(1, -1);
      await store.confirmTeamPreview();
      await waitUntil(
        () =>
          store.getSnapshot().battle.status === 'active' &&
          (store.getSnapshot().request?.moves.length ?? 0) > 0,
      );
      await store.chooseMove(1);
      const id = `battle-gen9monotype-${BASE_ID + battle}`;
      await waitUntil(async () => {
        if (store.getSnapshot().battle.status !== 'ended') return false;
        const entries = await history.list();
        return entries.some((entry) => entry.id === id);
      });
      const snapshot = store.getSnapshot();
      expect(snapshot.battle.status, `battle ${battle} ended`).toBe('ended');
      expect(snapshot.battle.result, `battle ${battle} result`).not.toBeNull();
      expect(snapshot.battle.id).toBe(id);
      expect(
        (await history.list()).filter((entry) => entry.id === id),
        `battle ${battle} history exactly once`,
      ).toHaveLength(1);
    }
    expect(serverErrors).toEqual([]);

    // Every sent message is on the audited documented inventory.
    expect(sent.length).toBeGreaterThanOrEqual(SOAK_BATTLES * 4);
    for (const message of sent) {
      expect(message).toMatch(
        /^(?:\|\/(?:utm \S+|search gen9monotype)|\|\/cancelsearch|battle-gen9monotype-\d+\|\/choose (?:team [1-6]{6}|move [1-4]|switch [1-6])|battle-gen9monotype-\d+\|\/forfeit)$/,
      );
    }

    // All 50 battles have exactly one history entry and one raw log file.
    const entries = await history.list();
    expect(entries).toHaveLength(SOAK_BATTLES);
    expect(new Set(entries.map((entry) => entry.id)).size).toBe(SOAK_BATTLES);
    expect(disconnectCount).toBe(5);
    for (let battle = 1; battle <= SOAK_BATTLES; battle += 1) {
      const id = `battle-gen9monotype-${BASE_ID + battle}`;
      const entry = entries.find((candidate) => candidate.id === id);
      expect(entry, `history entry for ${id}`).toBeDefined();
      expect(entry!.opponent).toBe('SoakOpponent');
      expect(entry!.teamUsed.id).toBe(created.id);
      expect(entry!.teamUsed.pokemon.map((member) => member.species)).toEqual([
        'Pikachu',
        'Charizard',
        'Blastoise',
        'Venusaur',
        'Snorlax',
        'Dragonite',
      ]);
      const log = await history.exportLog(id);
      expect(log).toContain('|player|p1|SoakUser|1|');
      expect(log.length).toBeGreaterThan(0);
      if (battle % 10 !== 0) {
        expect(entry!.result).toBe('win');
        expect(log).toContain('|win|SoakUser');
      } else {
        expect(entry!.result).toBe('loss');
        expect(log).toContain('|turn|1');
      }
    }
    const index = JSON.parse(storage.files.get('history/index.json')!) as Array<{ id: string }>;
    expect(index).toHaveLength(SOAK_BATTLES);
    expect(new Set(index.map((entry) => entry.id)).size).toBe(SOAK_BATTLES);
    for (const [path, contents] of storage.files) {
      if (path.startsWith('history/logs/')) {
        expect(contents.length, `${path} log not empty`).toBeGreaterThan(0);
      }
    }

    // Reload teams/settings from disk: no lost or corrupted local data.
    const reloadedTeams = createTeamStore({ storage });
    const teamsAfter = await reloadedTeams.load();
    expect(teamsAfter).toHaveLength(1);
    expect(teamsAfter[0]!.id).toBe(created.id);
    expect(teamsAfter[0]!.name).toBe('Soak Team');
    expect(teamsAfter[0]!.sets).toHaveLength(6);
    expect(teamsAfter[0]!.showdownText).toBe(savedTeamBefore.showdownText);

    const reloadedSettings = createSettingsStore(storage);
    const settingsAfter = await reloadedSettings.load();
    expect(settingsAfter.lastTeamId).toBe(created.id);
    expect(settingsAfter.coachFeedVisible).toBe(true);
  }, 60000);
});
