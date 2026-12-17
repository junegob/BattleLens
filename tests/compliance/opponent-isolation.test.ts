import { describe, expect, it } from 'vitest';

import { BattleStore, type BattleHistoryStorage } from '../../app/src/state/battle';
import { createHistoryStore } from '../../app/src/state/history';
import { explainBattle } from '../../coach/src/index';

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

function battleStream(
  id: string,
  opponent: string,
  opponentTeam: string[],
  activeOpponent: string,
  winner: string,
): string {
  return [
    `>${id}`,
    '|player|p1|Alice|1|',
    `|player|p2|${opponent}|2|`,
    '|teamsize|p1|6',
    '|teamsize|p2|6',
    '|gametype|singles',
    '|gen|9',
    '|tier|[Gen 9] Monotype',
    '|clearpoke',
    '|poke|p1|Pikachu, M|',
    '|poke|p1|Charizard, M|',
    ...opponentTeam.map((mon) => `|poke|p2|${mon}, M|`),
    '|teampreview',
    '|start|',
    '|switch|p1a: Pikachu|Pikachu, M|100/100',
    `|switch|p2a: ${activeOpponent}|${activeOpponent}, M|100/100`,
    '|turn|1',
    `|move|p2a: ${activeOpponent}|Waterfall|p1a: Pikachu`,
    '|-damage|p1a: Pikachu|50/100',
    `|win|${winner}`,
  ].join('\n');
}

async function runBattle(
  storage: BattleHistoryStorage,
  id: string,
  opponent: string,
  opponentTeam: string[],
  activeOpponent: string,
  winner: string,
): Promise<BattleStore> {
  const store = new BattleStore({
    send: async () => {},
    storage,
    teamUsed: { id: 'team-1', name: 'Water Squad' },
    now: () => '2026-12-17T12:00:00.000Z',
    battleId: id,
  });
  await store.ingestServerStream(battleStream(id, opponent, opponentTeam, activeOpponent, winner));
  return store;
}

describe('compliance: no cross-battle opponent persistence (FR-050, SC-012)', () => {
  it('isolates opponent state and coach explanations between consecutive battles', async () => {
    const storage = memoryStorage();
    const first = await runBattle(
      storage,
      'battle-gen9monotype-8001',
      'OpponentAlpha',
      ['Gyarados', 'Dragonite', 'Garchomp'],
      'Gyarados',
      'Alice',
    );
    const firstSnapshot = first.getSnapshot();
    expect(firstSnapshot.battle.players.opponent.name).toBe('OpponentAlpha');
    expect(firstSnapshot.battle.log).toContain('OpponentAlpha');

    const second = await runBattle(
      storage,
      'battle-gen9monotype-8002',
      'OpponentBeta',
      ['Vaporeon', 'Toxapex', 'Slowbro'],
      'Vaporeon',
      'OpponentBeta',
    );
    const secondSnapshot = second.getSnapshot();
    expect(secondSnapshot.battle.players.opponent.name).toBe('OpponentBeta');
    expect(secondSnapshot.battle.state.remaining.opponent).not.toContain('Gyarados');
    expect(secondSnapshot.battle.state.remaining.opponent).not.toContain('Dragonite');
    expect(secondSnapshot.battle.state.remaining.opponent).not.toContain('Garchomp');

    const secondText = JSON.stringify({
      players: secondSnapshot.battle.players,
      state: secondSnapshot.battle.state,
      cards: secondSnapshot.cards,
      log: secondSnapshot.battle.log,
    });
    for (const leaked of ['OpponentAlpha', 'Gyarados', 'Dragonite', 'Garchomp']) {
      expect(secondText, `second battle leaked ${leaked}`).not.toContain(leaked);
    }

    // Replaying the second log from scratch also never sees first-battle data.
    const replayText = JSON.stringify(
      explainBattle({ log: secondSnapshot.battle.log, format: 'gen9monotype' }),
    );
    for (const leaked of ['OpponentAlpha', 'Gyarados', 'Dragonite', 'Garchomp']) {
      expect(replayText, `offline replay leaked ${leaked}`).not.toContain(leaked);
    }
  });

  it('stores only per-entry opponent display names, never profiles, scouting notes, or lookup data', async () => {
    const storage = memoryStorage();
    await runBattle(
      storage,
      'battle-gen9monotype-8101',
      'OpponentAlpha',
      ['Gyarados', 'Dragonite'],
      'Gyarados',
      'Alice',
    );
    await runBattle(
      storage,
      'battle-gen9monotype-8102',
      'OpponentBeta',
      ['Vaporeon', 'Toxapex'],
      'Vaporeon',
      'Alice',
    );
    const history = createHistoryStore({ storage });
    const entries = await history.list();
    expect(entries).toHaveLength(2);
    expect(entries.map((entry) => entry.opponent).sort()).toEqual([
      'OpponentAlpha',
      'OpponentBeta',
    ]);
    const index = JSON.parse(storage.files.get('history/index.json')!) as Array<
      Record<string, unknown>
    >;
    expect(index).toHaveLength(2);
    for (const entry of index) {
      expect(Object.keys(entry).sort()).toEqual([
        'date',
        'format',
        'id',
        'logPath',
        'opponent',
        'reason',
        'result',
        'teamUsed',
      ]);
      expect(typeof entry.opponent).toBe('string');
    }
    for (const key of Object.keys(storage.files)) {
      if (!key.startsWith('history/')) continue;
      expect(storage.files.get(key)).not.toMatch(
        /opponentProfile|opponent_profile|scouting|lookup|notes|history_vs|encounter/i,
      );
    }
  });

  it('strips any extra opponent profile fields from persisted history entries', async () => {
    const storage = memoryStorage();
    const history = createHistoryStore({ storage });
    const polluted = {
      id: 'battle-gen9monotype-8201',
      date: '2026-12-17T12:00:00.000Z',
      format: 'gen9monotype',
      opponent: 'OpponentGamma',
      result: 'win' as const,
      reason: null,
      teamUsed: { id: 'team-1', name: 'Water Squad' },
      logPath: 'history/logs/battle-gen9monotype-8201.log',
      opponentProfile: { team: ['Gyarados', 'Dragonite'], notes: 'scouting notes' },
      scoutingNotes: ['always leads Gyarados'],
    };
    await history.saveEntry(polluted as never, '|win|Alice');
    const raw = storage.files.get('history/index.json')!;
    expect(raw).not.toContain('opponentProfile');
    expect(raw).not.toContain('scoutingNotes');
    expect(raw).not.toContain('Dragonite');
    expect(raw).not.toContain('always leads');
  });
});
