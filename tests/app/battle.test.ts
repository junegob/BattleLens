import { describe, expect, it } from 'vitest';

import { BattleStore, type BattleHistoryStorage } from '../../app/src/state/battle';
import { LobbyController, isFormatAvailable, isTeamQueueable } from '../../app/src/state/lobby';
import { parseAdvertisedFormats } from '../../coach/src/protocol/stream';
import { loadLobbyTeams } from '../../app/src/state/teams';
import {
  activeShinyBefore,
  activeSpeciesBefore,
  deriveBattleFx,
  deriveBattleFxSequence,
  formatBoostLabel,
  panelFxClass,
  panelFxClassForSlot,
  panelFxForSlot,
} from '../../app/src/state/battle-animations';

const SHOWDOWN_TEAM_TEXT = [
  'Pikachu @ Light Ball',
  'Ability: Static',
  'Level: 100',
  'EVs: 252 SpA / 4 SpD / 252 Spe',
  'Timid Nature',
  'IVs: 0 Atk',
  '- Thunderbolt',
  '- Surf',
  '',
].join('\n');

function memoryHistoryStorage(initial: Record<string, string> = {}): BattleHistoryStorage & {
  files: Map<string, string>;
  writes: string[];
} {
  const files = new Map(Object.entries(initial));
  const writes: string[] = [];
  return {
    files,
    writes,
    async read(path: string) {
      return files.get(path) ?? null;
    },
    async write(path: string, contents: string) {
      writes.push(path);
      files.set(path, contents);
    },
  };
}

const SERVER_TEAM = {
  verdict: 'accepted' as const,
  messages: [],
  checkedAt: '2026-12-17T00:00:00.000Z',
  source: 'server' as const,
};

const PREVIEW_TEAM = {
  verdict: 'accepted' as const,
  messages: [],
  checkedAt: '2026-12-17T00:00:00.000Z',
  source: 'local-preview' as const,
};

const LOCAL_PREVIEW_COPY = 'Preview (not final)';

const FULL_TEAM_REQUEST =
  '|request|{"teamPreview":true,"side":{"id":"p1","name":"Alice","pokemon":[' +
  '{"ident":"p1: Pikachu","details":"Pikachu, M","condition":"100/100","moves":[],"active":true},' +
  '{"ident":"p1: Charizard","details":"Charizard, M","condition":"100/100","moves":[],"active":false},' +
  '{"ident":"p1: Blastoise","details":"Blastoise, M","condition":"100/100","moves":[],"active":false},' +
  '{"ident":"p1: Venusaur","details":"Venusaur, M","condition":"100/100","moves":[],"active":false},' +
  '{"ident":"p1: Snorlax","details":"Snorlax, M","condition":"100/100","moves":[],"active":false},' +
  '{"ident":"p1: Dragonite","details":"Dragonite, M","condition":"100/100","moves":[],"active":false}' +
  ']}}';

const OWN_TEAM_SNAPSHOT = [
  'Pikachu',
  'Charizard',
  'Blastoise',
  'Venusaur',
  'Snorlax',
  'Dragonite',
].map((species) => ({ species, shiny: false }));

const OWN_REQUEST_POKEMON =
  '"side":{"id":"p1","name":"Alice","pokemon":[' +
  '{"ident":"p1: Pikachu","details":"Pikachu, M","condition":"100/100","moves":[],"active":true},' +
  '{"ident":"p1: Charizard","details":"Charizard, M","condition":"100/100","moves":[],"active":false},' +
  '{"ident":"p1: Blastoise","details":"Blastoise, M","condition":"100/100","moves":[],"active":false},' +
  '{"ident":"p1: Venusaur","details":"Venusaur, M","condition":"100/100","moves":[],"active":false},' +
  '{"ident":"p1: Snorlax","details":"Snorlax, M","condition":"100/100","moves":[],"active":false},' +
  '{"ident":"p1: Dragonite","details":"Dragonite, M","condition":"100/100","moves":[],"active":false}' +
  ']}';

const ACTIVE_REQUEST =
  `|request|{${OWN_REQUEST_POKEMON},"active":[{"moves":[` +
  '{"move":"Thunderbolt","id":"thunderbolt","pp":24,"maxpp":24,"disabled":false},' +
  '{"move":"Surf","id":"surf","pp":15,"maxpp":15,"disabled":true}' +
  ']}]}';

const FORCED_SWITCH_REQUEST = `|request|{${OWN_REQUEST_POKEMON},"forceSwitch":[true]}`;

function previewStream(battleId = 'battle-gen9monotype-1234'): string {
  return [
    `>${battleId}`,
    '|player|p1|Alice|1|',
    '|player|p2|Bob|2|',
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
    FULL_TEAM_REQUEST,
  ].join('\n');
}

function activeBattleStream(body: string, battleId = 'battle-gen9monotype-1234'): string {
  return [
    `>${battleId}`,
    ...previewStream(battleId).split('\n').slice(1, -1),
    '|start',
    '|switch|p1a: Pikachu|Pikachu, M|100/100',
    '|switch|p2a: Gyarados|Gyarados, M|100/100',
    '|turn|1',
    body,
  ]
    .filter((line) => line !== '')
    .join('\n');
}

function createBattleStore(
  overrides: {
    send?: (message: string) => Promise<void>;
    storage?: BattleHistoryStorage;
    teamUsed?: {
      id: string;
      name: string;
      pokemon?: readonly { species: string; nickname?: string; shiny: boolean }[];
    };
    now?: () => string;
    battleId?: string;
    playerName?: string;
  } = {},
) {
  const sent: string[] = [];
  const storage = overrides.storage ?? memoryHistoryStorage();
  const store = new BattleStore({
    send: async (message) => {
      sent.push(message);
      if (overrides.send) await overrides.send(message);
    },
    storage,
    teamUsed: overrides.teamUsed ?? { id: 'team-1', name: 'Water Squad' },
    now: overrides.now ?? (() => '2026-12-17T12:00:00.000Z'),
    battleId: overrides.battleId,
    playerName: overrides.playerName,
  });
  return { store, sent, storage };
}

describe('queueing and format availability (FR-007, FR-014, FR-034)', () => {
  it('requires server-sourced accepted validation to queue and never queues local-preview acceptance', async () => {
    const sent: string[] = [];
    const lobby = new LobbyController({
      send: async (message) => {
        sent.push(message);
      },
      advertisedFormatIds: ['gen9monotype', 'gen9ou'],
    });

    expect(isTeamQueueable(SERVER_TEAM)).toBe(true);
    expect(isTeamQueueable(PREVIEW_TEAM)).toBe(false);
    expect(isTeamQueueable({ ...SERVER_TEAM, verdict: 'rejected' })).toBe(false);
    expect(isTeamQueueable({ ...SERVER_TEAM, source: 'local-preview' })).toBe(false);

    const previewTeam = { id: 't1', name: 'Water', validation: PREVIEW_TEAM, packedTeam: 'PACKED' };
    const blocked = await lobby.joinQueue(previewTeam);
    expect(blocked.ok).toBe(false);
    expect(blocked.reason).toBe('team-not-server-accepted');
    expect(lobby.isQueued()).toBe(false);
    expect(sent).toEqual([]);
    expect(LOCAL_PREVIEW_COPY).toBe('Preview (not final)');

    const serverTeam = { id: 't1', name: 'Water', validation: SERVER_TEAM, packedTeam: 'PACKED' };
    const joined = await lobby.joinQueue(serverTeam);
    expect(joined.ok).toBe(true);
    expect(lobby.isQueued()).toBe(true);
    expect(sent).toEqual(['|/utm PACKED', '|/search gen9monotype']);

    const cancelled = await lobby.cancelQueue();
    expect(cancelled.ok).toBe(true);
    expect(lobby.isQueued()).toBe(false);
    expect(sent).toEqual(['|/utm PACKED', '|/search gen9monotype', '|/cancelsearch']);
  });

  it('shows format unavailable from the server-advertised id list and never queues another format', async () => {
    const sent: string[] = [];
    expect(isFormatAvailable(['gen9ou', 'randombattle'], 'gen9monotype')).toBe(false);
    expect(isFormatAvailable([], 'gen9monotype')).toBe(false);
    expect(isFormatAvailable(['gen9monotype'], 'gen9monotype')).toBe(true);

    const lobby = new LobbyController({
      send: async (message) => {
        sent.push(message);
      },
      advertisedFormatIds: ['gen9ou', 'randombattle'],
    });
    const team = { id: 't1', name: 'Water', validation: SERVER_TEAM, packedTeam: 'PACKED' };
    const result = await lobby.joinQueue(team);
    expect(result.ok).toBe(false);
    expect(result.reason).toBe('format-unavailable');
    expect(lobby.isFormatAvailable()).toBe(false);
    expect(sent).toEqual([]);

    // Even when a format list later arrives without Monotype, no other format is queued.
    lobby.setAdvertisedFormatIds(['gen9ou']);
    expect((await lobby.joinQueue(team)).reason).toBe('format-unavailable');
    expect(sent).toEqual([]);

    lobby.setAdvertisedFormatIds(['gen9ou', 'gen9monotype']);
    expect((await lobby.joinQueue(team)).ok).toBe(true);
    expect(sent).toEqual(['|/utm PACKED', '|/search gen9monotype']);
  });

  it('queues other advertised team formats with their own team and format id', async () => {
    const sent: string[] = [];
    const lobby = new LobbyController({
      send: async (message) => {
        sent.push(message);
      },
      advertisedFormatIds: ['gen9ou', 'gen9monotype', 'gen9randombattle'],
    });
    lobby.setFormat('gen9ou');
    expect(lobby.getFormatId()).toBe('gen9ou');
    expect(lobby.isFormatAvailable()).toBe(true);

    const ouTeam = {
      id: 't-ou',
      name: 'OU Team',
      format: 'gen9ou',
      validation: SERVER_TEAM,
      packedTeam: 'OUPACKED',
    };
    const mismatch = await lobby.joinQueue({
      id: 't-mono',
      name: 'Mono Team',
      format: 'gen9monotype',
      validation: SERVER_TEAM,
      packedTeam: 'MONOPACKED',
    });
    expect(mismatch.ok).toBe(false);
    expect(mismatch.reason).toBe('team-format-mismatch');
    expect(sent).toEqual([]);

    const joined = await lobby.joinQueue(ouTeam);
    expect(joined.ok).toBe(true);
    expect(sent).toEqual(['|/utm OUPACKED', '|/search gen9ou']);
    await lobby.cancelQueue();

    // Random formats clear any team set earlier in the session, then search with no team.
    lobby.setFormat('gen9randombattle');
    const randomJoined = await lobby.joinQueue(null);
    expect(randomJoined.ok).toBe(true);
    expect(sent.slice(-2)).toEqual(['|/utm null', '|/search gen9randombattle']);
    lobby.handleServerMessage('|updatesearch|{"searching":["gen9randombattle"],"games":null}');
    expect(lobby.isQueued()).toBe(true);

    // A format that is not advertised stays unavailable.
    lobby.setFormat('gen9uu');
    expect(lobby.isFormatAvailable()).toBe(false);
    const unavailable = await lobby.joinQueue(ouTeam);
    expect(unavailable.reason).toBe('format-unavailable');
    expect(unavailable.error).toMatch(/UU is not available/i);
  });

  it('queues server-advertised modes that are not in the local @pkmn/sim catalog', async () => {
    const sent: string[] = [];
    const advertisedFormats = parseAdvertisedFormats(
      ',1|Champions|[Champions] Random Battle,#|[Champions] OU,,',
    );
    const lobby = new LobbyController({
      send: async (message) => {
        sent.push(message);
      },
      advertisedFormats,
    });
    expect(lobby.getAdvertisedFormatIds()).toEqual(['championsrandombattle', 'championsou']);
    lobby.setFormat('championsrandombattle');
    expect((await lobby.joinQueue(null)).ok).toBe(true);
    expect(sent).toEqual(['|/utm null', '|/search championsrandombattle']);
    await lobby.cancelQueue();

    lobby.setFormat('championsou');
    expect(lobby.isFormatAvailable()).toBe(true);
    const noTeam = await lobby.joinQueue(null);
    expect(noTeam.reason).toBe('team-required');
    expect(noTeam.error).toContain('[Champions] OU team');
    const joined = await lobby.joinQueue({
      id: 't-champions',
      name: 'Champions Team',
      format: 'championsou',
      validation: SERVER_TEAM,
      packedTeam: 'CHAMPIONSPACKED',
    });
    expect(joined.ok).toBe(true);
    expect(sent.slice(-2)).toEqual(['|/utm CHAMPIONSPACKED', '|/search championsou']);
  });

  it('replaces format availability on server updates and clears it on an empty format list', async () => {
    const sent: string[] = [];
    const lobby = new LobbyController({
      send: async (message) => {
        sent.push(message);
      },
      advertisedFormatIds: ['gen9monotype'],
    });
    const team = { id: 't1', name: 'Water', validation: SERVER_TEAM, packedTeam: 'PACKED' };

    lobby.handleServerMessage('|formats|[Gen 9] OU|,1|Ladders|');
    expect(lobby.getAdvertisedFormatIds()).toEqual(['gen9ou']);
    expect(lobby.isFormatAvailable()).toBe(false);
    expect((await lobby.joinQueue(team)).reason).toBe('format-unavailable');
    expect(sent).toEqual([]);

    lobby.handleServerMessage('|formats|');
    expect(lobby.getAdvertisedFormatIds()).toEqual([]);
    expect(lobby.isFormatAvailable()).toBe(false);

    lobby.handleServerMessage('|formats|[Gen 9] OU|,1|Ladders|[Gen 9] Monotype,0|');
    expect(lobby.isFormatAvailable()).toBe(true);
  });

  it('packs Showdown export-text saved teams before sending /utm (and loads text-only saved teams)', async () => {
    const sent: string[] = [];
    const lobby = new LobbyController({
      send: async (message) => {
        sent.push(message);
      },
      advertisedFormatIds: ['gen9monotype'],
    });
    const result = await lobby.joinQueue({
      id: 't-text',
      name: 'Text-only Team',
      validation: SERVER_TEAM,
      showdownText: SHOWDOWN_TEAM_TEXT,
    });
    expect(result.ok).toBe(true);
    expect(sent).toHaveLength(2);
    expect(sent[0]).toMatch(/^\|\/utm Pikachu\|/);
    expect(sent[0]).toContain('Thunderbolt');
    expect(sent[0]).not.toContain('\n');
    expect(sent[1]).toBe('|/search gen9monotype');

    const files = new Map<string, string>([
      [
        'teams/index.json',
        JSON.stringify([
          {
            id: 't-text',
            name: 'Text-only Team',
            format: 'gen9monotype',
            validation: SERVER_TEAM,
          },
        ]),
      ],
      ['teams/t-text.txt', SHOWDOWN_TEAM_TEXT],
    ]);
    const teams = await loadLobbyTeams({
      read: async (path) => files.get(path) ?? null,
    });
    expect(teams).toHaveLength(1);
    expect(teams[0]!.packedTeam).toBeUndefined();
    expect(teams[0]!.showdownText).toBe(SHOWDOWN_TEAM_TEXT);

    const secondSent: string[] = [];
    const secondLobby = new LobbyController({
      send: async (message) => {
        secondSent.push(message);
      },
      advertisedFormatIds: ['gen9monotype'],
    });
    const loadedResult = await secondLobby.joinQueue(teams[0]!);
    expect(loadedResult.ok).toBe(true);
    expect(secondSent[0]).toMatch(/^\|\/utm Pikachu\|/);
    expect(secondSent[1]).toBe('|/search gen9monotype');
  });

  it('blocks queue actions when moderation/session guard disallows gameplay actions', async () => {
    const sent: string[] = [];
    let allowed = false;
    const lobby = new LobbyController({
      send: async (message) => {
        sent.push(message);
      },
      canAct: () => allowed,
      advertisedFormatIds: ['gen9monotype'],
    });
    const team = { id: 't1', name: 'Water', validation: SERVER_TEAM, packedTeam: 'PACKED' };
    const denied = await lobby.joinQueue(team);
    expect(denied.ok).toBe(false);
    expect(denied.reason).toMatch(/blocked|not connected/i);
    expect(sent).toEqual([]);

    allowed = true;
    expect((await lobby.joinQueue(team)).ok).toBe(true);
    expect(sent).toHaveLength(2);
  });
});

describe('battle store: team preview, requests, timer, and coach feed (FR-008-FR-012, FR-015, FR-028)', () => {
  it('tracks the battle room format for non-Monotype modes', async () => {
    const { store } = createBattleStore();
    await store.ingestServerStream(activeBattleStream(ACTIVE_REQUEST, 'battle-gen9ou-7777'));
    const snapshot = store.getSnapshot();
    expect(snapshot.battle.id).toBe('battle-gen9ou-7777');
    expect(snapshot.battle.format).toBe('gen9ou');
    expect(snapshot.battle.status).toBe('active');
  });

  it('notifies once per multiline server message so paired berry lines animate as one item step', async () => {
    const { store } = createBattleStore();
    const seen: ReturnType<typeof store.getSnapshot>[] = [];
    store.subscribe((snapshot) => seen.push(snapshot));
    await store.ingestServerStream(
      activeBattleStream(
        [
          ACTIVE_REQUEST,
          '|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados',
          '|-damage|p2a: Gyarados|50/100',
          '|-enditem|p2a: Gyarados|Sitrus Berry|[eat]',
          '|-heal|p2a: Gyarados|75/100|[from] item: Sitrus Berry',
        ].join('\n'),
      ),
    );
    expect(seen).toHaveLength(1);
    const events = seen[0]!.battle.events;
    const moveIndex = events.findIndex((event) => event.rawMessage.startsWith('|move|'));
    const steps = deriveBattleFxSequence(events.slice(moveIndex), 1);
    const berrySteps = steps.filter((step) => step.opponent.item?.name === 'Sitrus Berry');
    expect(berrySteps).toHaveLength(1);
    expect(berrySteps[0]!.opponent.item?.tone).toBe('heal');
  });

  it('recovers active battle status from a reconnect stream even without a start line', async () => {
    const waiting = createBattleStore();
    await waiting.store.ingestServerStream(
      [
        '>battle-gen9monotype-1234',
        '|player|p1|Alice|1|',
        '|player|p2|Bob|2|',
        '|teampreview',
        '|request|{"wait":true,"side":{"id":"p1","name":"Alice","pokemon":[]}}',
      ].join('\n'),
    );
    expect(waiting.store.getSnapshot().battle.status).toBe('active');
    expect(waiting.store.getSnapshot().request?.teamPreview).toBe(false);
    expect(waiting.store.getSnapshot().request?.wait).toBe(true);

    const progressed = createBattleStore();
    await progressed.store.ingestServerStream(
      [
        '>battle-gen9monotype-1234',
        '|player|p1|Alice|1|',
        '|player|p2|Bob|2|',
        '|teampreview',
        '|switch|p1a: Pikachu|Pikachu, M|100/100',
        '|switch|p2a: Gyarados|Gyarados, M|100/100',
        '|turn|3',
      ].join('\n'),
    );
    const snapshot = progressed.store.getSnapshot();
    expect(snapshot.battle.status).toBe('active');
    expect(snapshot.battle.state.actives.self?.species).toBe('Pikachu');
    expect(snapshot.battle.state.actives.opponent?.species).toBe('Gyarados');
  });

  it('parses team preview for both players, orders it, and confirms only on explicit action', async () => {
    const { store, sent } = createBattleStore();
    await store.ingestServerStream(previewStream());

    const snapshot = store.getSnapshot();
    expect(snapshot.battle.id).toBe('battle-gen9monotype-1234');
    expect(snapshot.battle.format).toBe('gen9monotype');
    expect(snapshot.battle.status).toBe('preview');
    expect(snapshot.battle.players.self.name).toBe('Alice');
    expect(snapshot.battle.players.opponent.name).toBe('Bob');
    expect(snapshot.teamPreview.self).toEqual([
      'Pikachu',
      'Charizard',
      'Blastoise',
      'Venusaur',
      'Snorlax',
      'Dragonite',
    ]);
    expect(snapshot.teamPreview.opponent).toEqual([
      'Gyarados',
      'Vaporeon',
      'Toxapex',
      'Ferrothorn',
      'Slowbro',
      'Keldeo',
    ]);
    expect(snapshot.request?.teamPreview).toBe(true);
    expect(snapshot.teamPreview.selfNicknames).toEqual(Array(6).fill(null));
    expect(snapshot.teamPreview.opponentNicknames).toEqual(Array(6).fill(null));
    expect(sent).toEqual([]);

    // Choosing a lead puts that Pokémon first and keeps the rest in their relative order.
    store.setPreviewLead(5);
    expect(store.getSnapshot().teamPreview.order).toEqual([6, 1, 2, 3, 4, 5]);
    store.setPreviewLead(0);
    expect(store.getSnapshot().teamPreview.order).toEqual([1, 2, 3, 4, 5, 6]);
    expect(sent).toEqual([]);

    // Explicit ordering moves Charizard to the lead.
    store.movePreview(1, -1);
    expect(store.getSnapshot().teamPreview.order).toEqual([2, 1, 3, 4, 5, 6]);
    expect(sent).toEqual([]);

    await store.confirmTeamPreview();
    expect(sent).toEqual(['battle-gen9monotype-1234|/choose team 213456']);
  });

  it('tracks own team preview nicknames from request idents', async () => {
    const { store } = createBattleStore();
    await store.ingestServerStream(
      previewStream()
        .replace('"ident":"p1: Pikachu"', '"ident":"p1: Sparky"')
        .replace('"ident":"p1: Charizard"', '"ident":"p1: Blaze"'),
    );
    const preview = store.getSnapshot().teamPreview;
    expect(preview.selfNicknames).toEqual(['Sparky', 'Blaze', null, null, null, null]);
    expect(preview.opponentNicknames).toEqual(Array(6).fill(null));
  });

  it('tracks shiny flags from team preview and switch request details', async () => {
    const { store } = createBattleStore();
    await store.ingestServerStream(
      previewStream()
        .replace('|poke|p1|Pikachu, M|', '|poke|p1|Pikachu, M, shiny|')
        .replace('|poke|p2|Gyarados, M|', '|poke|p2|Gyarados, M, shiny|'),
    );
    const preview = store.getSnapshot().teamPreview;
    expect(preview.selfShiny[0]).toBe(true);
    expect(preview.selfShiny.slice(1).every((value) => value === false)).toBe(true);
    expect(preview.opponentShiny[0]).toBe(true);
    expect(preview.opponentShiny.slice(1).every((value) => value === false)).toBe(true);

    const shinyRequest = ACTIVE_REQUEST.replace(
      '"details":"Charizard, M"',
      '"details":"Charizard, M, shiny"',
    );
    const active = createBattleStore();
    await active.store.ingestServerStream(activeBattleStream(shinyRequest));
    const switches = active.store.getSnapshot().request?.switches ?? [];
    expect(switches.find((option) => option.species === 'Charizard')?.shiny).toBe(true);
    expect(switches.find((option) => option.species === 'Blastoise')?.shiny).toBe(false);
  });

  it('handles move, switch, disabled choices, forced replacement, and never acts on timers', async () => {
    const { store, sent } = createBattleStore();
    await store.ingestServerStream(activeBattleStream(ACTIVE_REQUEST));

    let snapshot = store.getSnapshot();
    expect(snapshot.battle.status).toBe('active');
    expect(snapshot.battle.turn).toBe(1);
    expect(snapshot.request?.moves?.map((move) => move.name)).toEqual(['Thunderbolt', 'Surf']);
    expect(snapshot.request?.moves?.[1]?.disabled).toBe(true);
    expect(snapshot.request?.switches?.length).toBeGreaterThan(0);

    await expect(store.chooseMove(2)).rejects.toThrow(/disabled|unavailable/i);
    expect(sent).toEqual([]);

    await store.chooseMove(1);
    expect(sent).toEqual(['battle-gen9monotype-1234|/choose move 1']);

    // A new request arrives for the next turn; a switch choice is then explicit.
    await store.ingestServerStream(activeBattleStream(ACTIVE_REQUEST));
    await store.chooseSwitch(3);
    expect(sent).toEqual([
      'battle-gen9monotype-1234|/choose move 1',
      'battle-gen9monotype-1234|/choose switch 3',
    ]);

    // Forced replacement after a faint uses the same explicit switch control.
    await store.ingestServerStream(
      ['>battle-gen9monotype-1234', '|faint|p1a: Pikachu', FORCED_SWITCH_REQUEST].join('\n'),
    );
    snapshot = store.getSnapshot();
    expect(snapshot.request?.forceSwitch).toBe(true);
    await store.chooseSwitch(2);
    expect(sent[sent.length - 1]).toBe('battle-gen9monotype-1234|/choose switch 2');

    // Server timer updates only populate display state; no message is sent by the store.
    const beforeTimer = sent.length;
    await store.ingestServerStream(
      [
        '>battle-gen9monotype-1234',
        '|inactive|Time left: 120 | 300 | 0',
        '|inactive|PlayerA has 90 seconds left.',
        '|inactive|Time left: 90 | 300 | 1',
      ].join('\n'),
    );
    const timer = store.getSnapshot().battle.timer;
    expect(timer).toEqual({ turnSecondsLeft: 90, totalSecondsLeft: 300, inGrace: true });
    expect(store.getSnapshot().battle.state.timer).toEqual(timer);
    expect(sent.length).toBe(beforeTimer);
  });

  it('parses current Showdown timer formats and never fabricates missing values from opponent timer lines', async () => {
    const { store, sent } = createBattleStore();
    await store.ingestServerStream(activeBattleStream(ACTIVE_REQUEST));
    const streamLine = (line: string) => ['>battle-gen9monotype-1234', line].join('\n');

    // Opponent public timer notice arrives before this player's private countdown.
    await store.ingestServerStream(streamLine('|inactive|Bob has 120 seconds left.'));
    expect(store.getSnapshot().battle.timer).toEqual({
      turnSecondsLeft: null,
      totalSecondsLeft: null,
      inGrace: false,
    });

    // Current Showdown server format ("sec this turn", "sec total", "sec grace").
    await store.ingestServerStream(
      streamLine('|inactive|Time left: 120 sec this turn | 300 sec total | 60 sec grace'),
    );
    expect(store.getSnapshot().battle.timer).toEqual({
      turnSecondsLeft: 120,
      totalSecondsLeft: 300,
      inGrace: true,
    });

    // The player's own public countdown updates the turn timer without losing total/grace.
    await store.ingestServerStream(streamLine('|inactive|Alice has 90 seconds left.'));
    expect(store.getSnapshot().battle.timer).toEqual({
      turnSecondsLeft: 90,
      totalSecondsLeft: 300,
      inGrace: true,
    });
    await store.ingestServerStream(streamLine('|inactive|Bob has 60 seconds left.'));
    expect(store.getSnapshot().battle.timer).toEqual({
      turnSecondsLeft: 90,
      totalSecondsLeft: 300,
      inGrace: true,
    });

    // Private countdown without grace resets grace and parses the total.
    await store.ingestServerStream(
      streamLine('|inactive|Time left: 85 sec this turn | 220 sec total'),
    );
    expect(store.getSnapshot().battle.timer).toEqual({
      turnSecondsLeft: 85,
      totalSecondsLeft: 220,
      inGrace: false,
    });

    await store.ingestServerStream(streamLine('|inactiveoff|Battle timer is now OFF.'));
    expect(store.getSnapshot().battle.timer).toBeNull();
    expect(sent).toEqual([]);
  });

  it('explicitly starts and stops the battle timer with /timer start and /timer stop', async () => {
    const { store, sent } = createBattleStore();
    await store.ingestServerStream(activeBattleStream(ACTIVE_REQUEST));
    const streamLine = (line: string) => ['>battle-gen9monotype-1234', line].join('\n');

    await store.toggleTimer();
    expect(sent).toEqual(['battle-gen9monotype-1234|/timer start']);

    await store.ingestServerStream(
      streamLine('|inactive|Time left: 120 sec this turn | 300 sec total | 60 sec grace'),
    );
    expect(store.getSnapshot().battle.timer).not.toBeNull();
    await store.toggleTimer();
    expect(sent[sent.length - 1]).toBe('battle-gen9monotype-1234|/timer stop');

    await store.ingestServerStream(streamLine('|inactiveoff|Battle timer is now OFF.'));
    expect(store.getSnapshot().battle.timer).toBeNull();

    const spectatorSent: string[] = [];
    const spectator = new BattleStore({
      send: async (message) => {
        spectatorSent.push(message);
      },
      storage: memoryHistoryStorage(),
      spectate: true,
    });
    await spectator.ingestServerStream(activeBattleStream(ACTIVE_REQUEST));
    await expect(spectator.toggleTimer()).rejects.toThrow(/timer_unavailable/i);
    expect(spectatorSent).toEqual([]);
  });

  it('cancels a submitted move, switch, or team preview with /undo while waiting for the opponent', async () => {
    const { store, sent } = createBattleStore();
    const withRqid = (request: string, rqid: number, extra = '') =>
      request.replace('|request|{', `|request|{"rqid":${rqid}${extra ? `,${extra}` : ''},`);
    const request7 = withRqid(ACTIVE_REQUEST, 7);
    await store.ingestServerStream(activeBattleStream(request7));
    expect(store.getSnapshot().request?.rqid).toBe(7);
    expect(store.getSnapshot().pendingChoice).toBeNull();
    await expect(store.cancelChoice()).rejects.toThrow(/cancel/i);

    await store.chooseMove(1);
    expect(sent).toEqual(['battle-gen9monotype-1234|/choose move 1']);
    expect(store.getSnapshot().request).toBeNull();
    expect(store.getSnapshot().pendingChoice).toEqual({
      kind: 'move',
      label: 'Thunderbolt',
      rqid: 7,
    });
    await store.cancelChoice();
    expect(sent).toEqual([
      'battle-gen9monotype-1234|/choose move 1',
      'battle-gen9monotype-1234|/undo |7',
    ]);
    expect(store.getSnapshot().pendingChoice).toBeNull();
    expect(store.getSnapshot().request?.rqid).toBe(7);
    expect(store.getSnapshot().request?.moves[0]?.name).toBe('Thunderbolt');

    await store.chooseSwitch(3);
    expect(sent[sent.length - 1]).toBe('battle-gen9monotype-1234|/choose switch 3');
    expect(store.getSnapshot().pendingChoice).toEqual({
      kind: 'switch',
      label: 'Blastoise',
      rqid: 7,
    });
    await store.cancelChoice();
    expect(sent[sent.length - 1]).toBe('battle-gen9monotype-1234|/undo |7');
    expect(store.getSnapshot().request?.moves[0]?.name).toBe('Thunderbolt');

    // A new turn request replaces any pending choice without an undo.
    await store.chooseMove(1);
    await store.ingestServerStream(
      ['>battle-gen9monotype-1234', withRqid(ACTIVE_REQUEST, 8)].join('\n'),
    );
    expect(store.getSnapshot().pendingChoice).toBeNull();
    expect(store.getSnapshot().request?.rqid).toBe(8);

    // Requests with noCancel never expose a cancelable pending choice.
    await store.ingestServerStream(
      ['>battle-gen9monotype-1234', withRqid(ACTIVE_REQUEST, 9, '"noCancel":true')].join('\n'),
    );
    await store.chooseMove(1);
    expect(store.getSnapshot().pendingChoice).toBeNull();
    await expect(store.cancelChoice()).rejects.toThrow(/cancel/i);

    const preview = createBattleStore();
    await preview.store.ingestServerStream(
      previewStream().replace('|request|{', '|request|{"rqid":21,'),
    );
    await preview.store.confirmTeamPreview();
    expect(preview.store.getSnapshot().pendingChoice).toEqual({
      kind: 'team',
      label: 'team preview',
      rqid: 21,
    });
    await preview.store.cancelChoice();
    expect(preview.sent[preview.sent.length - 1]).toBe('battle-gen9monotype-1234|/undo |21');
    expect(preview.store.getSnapshot().request?.teamPreview).toBe(true);
  });

  it('keeps a fast server reply when it arrives before the choice send promise resolves', async () => {
    let releaseSend: (() => void) | null = null;
    const gate = new Promise<void>((resolve) => {
      releaseSend = resolve;
    });
    const store = new BattleStore({
      send: async () => {
        await gate;
      },
      storage: memoryHistoryStorage(),
      battleId: 'battle-gen9monotype-1234',
    });
    await store.ingestServerStream(activeBattleStream(ACTIVE_REQUEST));

    const choice = store.chooseMove(1);
    expect(store.getSnapshot().request).toBeNull();
    await store.ingestServerStream(
      ['>battle-gen9monotype-1234', '|turn|2', ACTIVE_REQUEST].join('\n'),
    );
    expect(store.getSnapshot().request?.moves[0]?.name).toBe('Thunderbolt');
    releaseSend!();
    await choice;
    expect(store.getSnapshot().request?.moves[0]?.name).toBe('Thunderbolt');
  });

  it('restores the pending request when sending a choice fails', async () => {
    const store = new BattleStore({
      send: async () => {
        throw new Error('send_failed');
      },
      storage: memoryHistoryStorage(),
      battleId: 'battle-gen9monotype-1234',
    });
    await store.ingestServerStream(activeBattleStream(ACTIVE_REQUEST));

    await expect(store.chooseMove(1)).rejects.toThrow('send_failed');
    expect(store.getSnapshot().request?.moves[0]?.name).toBe('Thunderbolt');
    expect(store.getSnapshot().request?.wait).toBe(false);
  });

  it('displays server rejection/timeout messages in plain language and adds coach cards for timed-out actions', async () => {
    const { store } = createBattleStore();
    await store.ingestServerStream(
      activeBattleStream(
        [
          ACTIVE_REQUEST,
          '|cant|p1a: Pikachu|Time out?',
          '|popup|Your move could not be accepted: you already moved.',
          '|-message|PlayerB lost due to inactivity.',
          '|win|Alice',
        ].join('\n'),
      ),
    );

    const snapshot = store.getSnapshot();
    expect(snapshot.rejectionMessages).toContain(
      'Your move could not be accepted: you already moved.',
    );
    expect(snapshot.notices.join('\n')).toContain('PlayerB lost due to inactivity.');
    expect(snapshot.battle.timer).not.toBeUndefined();
    expect(snapshot.cards.some((card) => /timed out/i.test(card.summary))).toBe(true);
    expect(
      snapshot.cards.some((card) => card.category === 'turn' && card.title === 'Time out'),
    ).toBe(true);
    expect(snapshot.cards.some((card) => card.category === 'end')).toBe(true);
    expect(snapshot.battle.status).toBe('ended');
    expect(snapshot.battle.result).toBe('win');
    expect(snapshot.battle.resultReason).toBe('PlayerB lost due to inactivity.');
  });

  it('preserves event order and unknown messages without desyncing state', async () => {
    const { store } = createBattleStore();
    await store.ingestServerStream(
      activeBattleStream(
        [
          '|move|p2a: Gyarados|Waterfall|p1a: Pikachu',
          '|-damage|p1a: Pikachu|50/100',
          '|totallyunknown|raw-unknown-line',
          '|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados',
          '|-damage|p2a: Gyarados|40/100',
        ].join('\n'),
      ),
    );

    const snapshot = store.getSnapshot();
    const raws = snapshot.battle.events.map((event) => event.rawMessage);
    const unknownIndex = raws.indexOf('|totallyunknown|raw-unknown-line');
    expect(unknownIndex).toBeGreaterThanOrEqual(0);
    expect(raws.indexOf('|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados')).toBeGreaterThan(
      unknownIndex,
    );
    expect(snapshot.battle.log).toContain('|totallyunknown|raw-unknown-line');
    expect(snapshot.battle.log).toContain('|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados');
    expect(
      snapshot.cards.some(
        (card) =>
          card.category === 'generic' && card.rawMessage === '|totallyunknown|raw-unknown-line',
      ),
    ).toBe(true);
    expect(snapshot.battle.state.actives.opponent?.hpPercent).toBe(40);
    expect(snapshot.battle.events.length).toBeGreaterThanOrEqual(5);
    // Events remain monotonic in seq and preserve server order.
    for (let index = 1; index < snapshot.battle.events.length; index += 1) {
      expect(snapshot.battle.events[index]!.seq).toBeGreaterThanOrEqual(
        snapshot.battle.events[index - 1]!.seq,
      );
    }
  });

  it('ignores roomless global messages once a battle is active (log and coach stay battle-only)', async () => {
    const { store } = createBattleStore();
    await store.ingestServerStream(activeBattleStream(ACTIVE_REQUEST));
    const before = store.getSnapshot();

    await store.ingestServerStream(
      [
        '|formats|[Gen 9] OU|,1|Ladders|',
        '|updatesearch|{"searching":[],"games":null}',
        '|raw|<b>Global broadcast: server maintenance soon.</b>',
        '|c|Lobby|global chat line',
      ].join('\n'),
    );
    const after = store.getSnapshot();
    expect(after.battle.log).toBe(before.battle.log);
    expect(after.battle.log).not.toContain('|formats|');
    expect(after.battle.log).not.toContain('|updatesearch|');
    expect(after.battle.log).not.toContain('Global broadcast');
    expect(after.battle.events).toEqual(before.battle.events);
    expect(after.cards).toEqual(before.cards);
    expect(after.serverMessages).toEqual(before.serverMessages);
  });

  it('sends explicit battle-room chat messages only when valid and during a live battle', async () => {
    const { store, sent } = createBattleStore();
    await store.ingestServerStream(activeBattleStream(ACTIVE_REQUEST));
    await store.sendChat('  Good luck!  ');
    expect(sent).toEqual(['battle-gen9monotype-1234|Good luck!']);
    await expect(store.sendChat('   ')).rejects.toThrow(/chat_message_required/);
    await expect(store.sendChat('/forfeit')).rejects.toThrow(/chat_command_not_allowed/);
    await expect(store.sendChat('line1\nline2')).rejects.toThrow(/chat_message_invalid/);
    expect(sent).toEqual(['battle-gen9monotype-1234|Good luck!']);
    await store.ingestServerStream('>battle-gen9monotype-1234\n|win|Alice');
    await expect(store.sendChat('gg')).rejects.toThrow(/chat_unavailable/);
    expect(sent).toEqual(['battle-gen9monotype-1234|Good luck!']);
  });

  it('tracks battle-room spectators from users/join/leave/name lines and hides the players', async () => {
    const { store } = createBattleStore();
    await store.ingestServerStream(
      activeBattleStream(
        [
          ACTIVE_REQUEST,
          '|users|5,Alice,Bob,@Mod, +Fan, AwayUser@!',
          '|j|NewFan',
          '|l|AwayUser',
          '|name|RenamedMod|Mod',
        ].join('\n'),
      ),
    );
    expect(store.getSnapshot().spectators).toEqual(['Fan', 'NewFan', 'RenamedMod']);
  });

  it('requires explicit forfeit confirmation before sending /forfeit', async () => {
    const { store, sent } = createBattleStore();
    await store.ingestServerStream(activeBattleStream(ACTIVE_REQUEST));

    store.requestForfeit();
    expect(store.getSnapshot().pendingForfeit).toBe(true);
    expect(sent).toEqual([]);

    store.cancelForfeit();
    expect(store.getSnapshot().pendingForfeit).toBe(false);
    expect(sent).toEqual([]);

    store.requestForfeit();
    await store.confirmForfeit();
    expect(store.getSnapshot().pendingForfeit).toBe(false);
    expect(sent).toEqual(['battle-gen9monotype-1234|/forfeit']);
  });
});

describe('lightweight retrospective battle animation cues', () => {
  it('derives lunge, projectile, hit, status, boost, and faint cues from logged events only', async () => {
    const { store } = createBattleStore();
    await store.ingestServerStream(
      activeBattleStream(
        [
          ACTIVE_REQUEST,
          '|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados',
          '|-damage|p2a: Gyarados|40/100',
          '|-status|p2a: Gyarados|par',
          '|-boost|p1a: Pikachu|spa|1',
        ].join('\n'),
      ),
    );
    const events = store.getSnapshot().battle.events;
    const moveIndex = events.findIndex((event) => event.rawMessage.startsWith('|move|'));
    const fresh = events.slice(moveIndex);
    const fx = deriveBattleFx(fresh, 7);
    expect(fx).not.toBeNull();
    expect(fx!.token).toBe(7);
    expect(fx!.self.animation).toBe('lunge-up');
    expect(fx!.self.moveName).toBe('Thunderbolt');
    expect(fx!.self.moveType).toBe('Electric');
    expect(fx!.self.boost).toEqual({ direction: 'up', stat: 'spa', stages: 1 });
    expect(fx!.opponent.animation).toBe('hit');
    expect(fx!.opponent.status).toBe('par');
    expect(fx!.projectile).toEqual({
      actorSide: 'self',
      actorSlot: 0,
      targetSide: 'opponent',
      targetSlot: 0,
      cleave: false,
      moveType: 'Electric',
      category: 'Special',
      sameSide: false,
      missed: false,
      outcome: null,
    });
    expect(panelFxClass(fx, 'self')).toContain('fx-lunge-up');
    expect(panelFxClass(fx, 'opponent')).toContain('fx-hit');
    expect(formatBoostLabel(fx!.self.boost!)).toBe('Sp. Atk +1');

    const faintFx = deriveBattleFx(
      [
        {
          id: 'e-faint',
          turn: 1,
          kind: 'faint',
          actor: { side: 'opponent' },
          target: null,
          rawMessage: '|faint|p2a: Gyarados',
          parsed: { type: 'faint', pokemon: 'p2a: Gyarados' },
          reportedEffects: [{ type: 'faint', target: { side: 'opponent' } }],
          seq: 99,
        },
      ],
      8,
    );
    expect(faintFx!.opponent.animation).toBe('faint');
    expect(faintFx!.opponent.status).toBeNull();
    expect(faintFx!.opponent.boost).toBeNull();
    expect(panelFxClass(faintFx, 'opponent')).toContain('fx-faint');
  });

  it('derives Substitute create, block, and break cues and tracks Substitute on the active', async () => {
    const { store } = createBattleStore();
    await store.ingestServerStream(
      activeBattleStream(
        [
          ACTIVE_REQUEST,
          '|move|p1a: Pikachu|Substitute|p1a: Pikachu',
          '|-start|p1a: Pikachu|Substitute',
          '|-damage|p1a: Pikachu|75/100',
          '|turn|2',
          '|move|p2a: Gyarados|Waterfall|p1a: Pikachu',
          '|-activate|p1a: Pikachu|move: Substitute|[damage]',
          '|turn|3',
        ].join('\n'),
      ),
    );
    let snapshot = store.getSnapshot();
    expect(snapshot.battle.state.actives.self?.substitute).toBe(true);
    expect(
      snapshot.cards.some(
        (card) =>
          card.category === 'move' &&
          /substitute/i.test(card.title) &&
          /created a substitute/i.test(card.summary),
      ),
    ).toBe(true);
    expect(
      snapshot.cards.some(
        (card) => card.category === 'move' && /substitute took the hit/i.test(card.summary),
      ),
    ).toBe(true);
    let events = snapshot.battle.events;
    const startIndex = events.findIndex((event) =>
      event.rawMessage.startsWith('|move|p1a: Pikachu|Substitute'),
    );
    let steps = deriveBattleFxSequence(events.slice(startIndex), 120);
    expect(steps[0]!.self.animation).toBe('substitute');
    expect(steps[0]!.self.substitute).toBe(true);
    expect(steps[0]!.self.substituteNotice).toBe('Substitute in place');
    let blockIndex = events.findIndex((event) =>
      event.rawMessage.startsWith('|-activate|p1a: Pikachu|move: Substitute'),
    );
    // The preceding move belongs to the same step as the block.
    blockIndex = events.findLastIndex(
      (event, index) => index <= blockIndex && event.rawMessage.startsWith('|move|'),
    );
    steps = deriveBattleFxSequence(events.slice(blockIndex), 130);
    expect(steps[0]!.self.animation).toBe('substitute-block');
    expect(steps[0]!.self.substitute).toBe(true);
    expect(steps[0]!.self.substituteNotice).toBe('Substitute took the hit');

    await store.ingestServerStream(
      [
        '>battle-gen9monotype-1234',
        '|move|p2a: Gyarados|Waterfall|p1a: Pikachu',
        '|-end|p1a: Pikachu|Substitute',
      ].join('\n'),
    );
    snapshot = store.getSnapshot();
    expect(snapshot.battle.state.actives.self?.substitute).toBe(false);
    expect(
      snapshot.cards.some(
        (card) => card.category === 'move' && /substitute broke/i.test(card.summary),
      ),
    ).toBe(true);
    events = snapshot.battle.events;
    const breakIndex = events.findLastIndex((event) =>
      event.rawMessage.startsWith('|move|p2a: Gyarados|Waterfall'),
    );
    steps = deriveBattleFxSequence(events.slice(breakIndex), 140);
    expect(steps[0]!.self.animation).toBe('substitute-break');
    expect(steps[0]!.self.substitute).toBe(false);
    expect(steps[0]!.self.substituteNotice).toBe('Substitute broke');
  });

  it('splits a damaging knockout into a hit/damage step followed by a separate faint step', async () => {
    const { store } = createBattleStore();
    await store.ingestServerStream(
      activeBattleStream(
        [
          ACTIVE_REQUEST,
          '|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados',
          '|-damage|p2a: Gyarados|0 fnt',
          '|faint|p2a: Gyarados',
        ].join('\n'),
      ),
    );
    const events = store.getSnapshot().battle.events;
    const moveIndex = events.findIndex((event) => event.rawMessage.startsWith('|move|'));
    const steps = deriveBattleFxSequence(events.slice(moveIndex), 100);
    expect(steps).toHaveLength(2);
    // Damage/hit resolves first; the faint animation is its own later step.
    expect(steps[0]!.projectile?.moveType).toBe('Electric');
    expect(steps[0]!.opponent.animation).toBe('hit');
    expect(steps[0]!.opponent.hp).toMatchObject({ hp: 0, fainted: true });
    expect(steps[1]!.projectile).toBeNull();
    expect(steps[1]!.opponent.animation).toBe('faint');
    expect(steps[1]!.opponent.hp).toMatchObject({ hp: 0, fainted: true });
  });

  it('stages a same-batch replacement switch after the faint instead of reviving or fainting it', async () => {
    const { store } = createBattleStore();
    await store.ingestServerStream(
      activeBattleStream(
        [
          ACTIVE_REQUEST,
          '|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados',
          '|-damage|p2a: Gyarados|0 fnt',
          '|faint|p2a: Gyarados',
          '|upkeep',
          '|switch|p2a: Vaporeon|Vaporeon, M|100/100',
          '|turn|2',
        ].join('\n'),
      ),
    );
    const events = store.getSnapshot().battle.events;
    const moveIndex = events.findIndex((event) => event.rawMessage.startsWith('|move|'));
    const steps = deriveBattleFxSequence(events.slice(moveIndex), 110, {
      initialActives: { self: 'Pikachu', opponent: 'Gyarados' },
    });
    expect(steps.map((step) => step.opponent.animation)).toEqual(['hit', 'faint', 'switch-in']);
    expect(steps[2]!.opponent.switchOut).toBe('Gyarados');
    expect(steps[2]!.opponent.switchSpecies).toBe('Vaporeon');
    expect(steps[2]!.opponent.switchHp).toEqual({ hp: 100, hpMax: 100 });
    expect(steps[0]!.opponent.hp?.fainted).toBe(true);
  });

  it('targets double battle animations to the acting and hit slots only', async () => {
    const { store } = createBattleStore();
    await store.ingestServerStream(
      doublesStream(
        [
          DOUBLES_ACTIVE_REQUEST,
          '|move|p1a: Pikachu|Thunderbolt|p2b: Vaporeon',
          '|-damage|p2b: Vaporeon|40/100',
        ].join('\n'),
      ),
    );
    let events = store.getSnapshot().battle.events;
    let moveIndex = events.findIndex((event) => event.rawMessage.startsWith('|move|'));
    let steps = deriveBattleFxSequence(events.slice(moveIndex), 200);
    expect(steps).toHaveLength(1);
    expect(panelFxClassForSlot(steps[0]!, 'self', 0)).toContain('fx-lunge-up');
    expect(panelFxClassForSlot(steps[0]!, 'self', 1)).toBe('');
    expect(panelFxClassForSlot(steps[0]!, 'opponent', 0)).toBe('');
    expect(panelFxClassForSlot(steps[0]!, 'opponent', 1)).toContain('fx-hit');
    expect(panelFxForSlot(steps[0]!, 'opponent', 1)?.hp?.hp).toBe(40);
    expect(panelFxForSlot(steps[0]!, 'opponent', 0)?.hp).toBeNull();
    expect(steps[0]!.projectile).toMatchObject({
      actorSide: 'self',
      actorSlot: 0,
      targetSide: 'opponent',
      targetSlot: 1,
      cleave: false,
    });
    expect(steps[0]!.projectileTargets).toEqual([{ side: 'opponent', slot: 1 }]);

    const spreadStore = createBattleStore();
    await spreadStore.store.ingestServerStream(
      doublesStream(
        [
          DOUBLES_ACTIVE_REQUEST,
          '|move|p1b: Charizard|Heat Wave|p2a: Gyarados',
          '|-damage|p2a: Gyarados|55/100',
          '|-damage|p2b: Vaporeon|45/100',
          '|faint|p2b: Vaporeon',
        ].join('\n'),
      ),
    );
    events = spreadStore.store.getSnapshot().battle.events;
    moveIndex = events.findIndex((event) => event.rawMessage.startsWith('|move|'));
    steps = deriveBattleFxSequence(events.slice(moveIndex), 210);
    expect(panelFxClassForSlot(steps[0]!, 'self', 0)).toBe('');
    expect(panelFxClassForSlot(steps[0]!, 'self', 1)).toContain('fx-lunge-up');
    expect(panelFxClassForSlot(steps[0]!, 'opponent', 0)).toContain('fx-hit');
    expect(panelFxClassForSlot(steps[0]!, 'opponent', 1)).toContain('fx-hit');
    expect(steps.some((step) => panelFxForSlot(step, 'opponent', 0)?.hp?.hp === 55)).toBe(true);
    expect(steps.some((step) => panelFxForSlot(step, 'opponent', 1)?.hp?.hp === 45)).toBe(true);
    const faintStep = steps.find(
      (step) => panelFxForSlot(step, 'opponent', 1)?.animation === 'faint',
    );
    expect(faintStep).toBeDefined();
    expect(panelFxClassForSlot(faintStep!, 'opponent', 1)).toContain('fx-faint');
    expect(panelFxClassForSlot(faintStep!, 'opponent', 0)).toBe('');
    expect(steps[0]!.projectile).toMatchObject({
      actorSide: 'self',
      actorSlot: 1,
      targetSide: 'opponent',
      targetSlot: null,
      cleave: true,
    });
    expect(steps[0]!.projectileTargets).toEqual([
      { side: 'opponent', slot: 0 },
      { side: 'opponent', slot: 1 },
    ]);
  });

  it('skips opening doubles lead switches when deriving animations', async () => {
    const { store } = createBattleStore();
    await store.ingestServerStream(doublesStream(DOUBLES_ACTIVE_REQUEST));
    const leadEvents = store
      .getSnapshot()
      .battle.events.filter((event) => event.parsed.type === 'switch' && event.turn === 0);
    expect(leadEvents.length).toBeGreaterThan(2);
    const steps = deriveBattleFxSequence(leadEvents, 1, {
      initialActives: { self: null, opponent: null },
      initialShiny: { self: null, opponent: null },
    });
    expect(steps).toEqual([]);
  });

  it('marks missed attacks with a miss cue and target dodge instead of a hit', async () => {
    const { store } = createBattleStore();
    await store.ingestServerStream(
      activeBattleStream(
        [
          ACTIVE_REQUEST,
          '|move|p1a: Pikachu|Waterfall|p2a: Gyarados|[miss]',
          '|-miss|p1a: Pikachu|p2a: Gyarados',
        ].join('\n'),
      ),
    );
    const events = store.getSnapshot().battle.events;
    const moveIndex = events.findIndex((event) => event.rawMessage.startsWith('|move|'));
    const fx = deriveBattleFx(events.slice(moveIndex), 9);
    expect(fx).not.toBeNull();
    expect(fx!.projectile).toMatchObject({
      actorSide: 'self',
      targetSide: 'opponent',
      moveType: 'Water',
      category: 'Physical',
      missed: true,
      outcome: 'miss',
    });
    expect(fx!.self.animation).toBe('lunge-up');
    expect(fx!.opponent.animation).toBe('dodge');
    expect(panelFxClass(fx, 'opponent')).toContain('fx-dodge');
    expect(panelFxClass(fx, 'opponent')).not.toContain('fx-hit');
  });

  it('uses the miss animation for 0x immune moves', async () => {
    const { store } = createBattleStore();
    await store.ingestServerStream(
      activeBattleStream(
        [
          ACTIVE_REQUEST,
          '|move|p1a: Pikachu|Earthquake|p2a: Gyarados',
          '|-immune|p2a: Gyarados',
        ].join('\n'),
      ),
    );
    const events = store.getSnapshot().battle.events;
    const moveIndex = events.findIndex((event) => event.rawMessage.startsWith('|move|'));
    const fx = deriveBattleFx(events.slice(moveIndex), 12);
    expect(fx).not.toBeNull();
    expect(fx!.projectile).toMatchObject({
      actorSide: 'self',
      targetSide: 'opponent',
      moveType: 'Ground',
      category: 'Physical',
      missed: true,
      outcome: 'no-effect',
    });
    expect(fx!.self.animation).toBe('lunge-up');
    expect(fx!.opponent.animation).toBe('dodge');
    expect(panelFxClass(fx, 'opponent')).toContain('fx-dodge');
    expect(panelFxClass(fx, 'opponent')).not.toContain('fx-hit');
  });

  it('records critical hits on the move animation step', async () => {
    const { store } = createBattleStore();
    await store.ingestServerStream(
      activeBattleStream(
        [
          ACTIVE_REQUEST,
          '|move|p1a: Pikachu|Waterfall|p2a: Gyarados',
          '|-crit|p2a: Gyarados',
          '|-damage|p2a: Gyarados|20/100',
        ].join('\n'),
      ),
    );
    const events = store.getSnapshot().battle.events;
    const moveIndex = events.findIndex((event) => event.rawMessage.startsWith('|move|'));
    const fx = deriveBattleFx(events.slice(moveIndex), 13);
    expect(fx!.projectile).toMatchObject({
      missed: false,
      outcome: 'critical',
    });
    expect(fx!.opponent.animation).toBe('hit');
  });

  it('infers opponent-side targets for field moves with an omitted target', async () => {
    const { store } = createBattleStore();
    await store.ingestServerStream(
      activeBattleStream(
        [ACTIVE_REQUEST, '|move|p1a: Pikachu|Stealth Rock||[still]', '|-fail|p1a: Pikachu'].join(
          '\n',
        ),
      ),
    );
    const events = store.getSnapshot().battle.events;
    const moveIndex = events.findIndex((event) => event.rawMessage.startsWith('|move|'));
    const fx = deriveBattleFx(events.slice(moveIndex), 14);
    expect(fx!.projectile).toMatchObject({
      actorSide: 'self',
      targetSide: 'opponent',
      moveType: 'Rock',
      category: 'Status',
      sameSide: false,
    });
  });

  it('stages status cues on the same step as the move and clears them on cure steps', async () => {
    const { store } = createBattleStore();
    await store.ingestServerStream(
      activeBattleStream(
        [
          ACTIVE_REQUEST,
          '|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados',
          '|-damage|p2a: Gyarados|40/100',
          '|-status|p2a: Gyarados|par',
          '|move|p1a: Pikachu|Refresh|p2a: Gyarados',
          '|-curestatus|p2a: Gyarados|par',
        ].join('\n'),
      ),
    );
    const events = store.getSnapshot().battle.events;
    const moveIndex = events.findIndex((event) => event.rawMessage.startsWith('|move|'));
    const steps = deriveBattleFxSequence(events.slice(moveIndex), 40);
    expect(steps).toHaveLength(2);
    expect(steps[0]!.opponent.status).toBe('par');
    expect(steps[0]!.opponent.statusCleared).toBe(false);
    expect(steps[1]!.opponent.status).toBeNull();
    expect(steps[1]!.opponent.statusCleared).toBe(true);
  });

  it('treats self-target status moves as same-side pulses and ignores non-visual events', async () => {
    const { store } = createBattleStore();
    await store.ingestServerStream(
      activeBattleStream(
        [
          ACTIVE_REQUEST,
          '|move|p1a: Pikachu|Swords Dance|p1a: Pikachu',
          '|-boost|p1a: Pikachu|atk|2',
        ].join('\n'),
      ),
    );
    const events = store.getSnapshot().battle.events;
    const moveIndex = events.findIndex((event) => event.rawMessage.startsWith('|move|'));
    const fx = deriveBattleFx(events.slice(moveIndex), 1);
    expect(fx!.projectile).toMatchObject({
      actorSide: 'self',
      targetSide: 'self',
      category: 'Status',
      sameSide: true,
    });
    expect(fx!.self.animation).toBe('lunge-up');
    expect(fx!.opponent.animation).toBeNull();
    expect(fx!.self.boost).toEqual({ direction: 'up', stat: 'atk', stages: 2 });

    const turnEvent = events.find((event) => event.rawMessage === '|turn|1');
    expect(deriveBattleFx(turnEvent ? [turnEvent] : [], 2)).toBeNull();
  });

  it('derives distinct protect, weather, field, and move-category animation cues', async () => {
    const { store } = createBattleStore();
    await store.ingestServerStream(
      activeBattleStream(
        [
          ACTIVE_REQUEST,
          '|move|p1a: Pikachu|Protect|p1a: Pikachu',
          '|-singleturn|p1a: Pikachu|Protect',
          '|turn|2',
          '|move|p2a: Gyarados|Rain Dance|p2a: Gyarados',
          '|-weather|RainDance',
          '|turn|3',
          '|move|p1a: Pikachu|Stealth Rock|p2a: Gyarados',
          '|-sidestart|p2: Bob|move: Stealth Rock',
          '|turn|4',
          '|move|p1a: Pikachu|Electric Terrain|p1a: Pikachu',
          '|-fieldstart|move: Electric Terrain|[of] p1a: Pikachu',
          '|turn|5',
          '|move|p2a: Gyarados|Waterfall|p1a: Pikachu',
          '|-damage|p1a: Pikachu|50/100',
          '|turn|6',
          '|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados',
          '|-damage|p2a: Gyarados|40/100',
        ].join('\n'),
      ),
    );
    const events = store.getSnapshot().battle.events;
    const moveIndex = events.findIndex((event) => event.rawMessage.includes('|Protect'));
    const steps = deriveBattleFxSequence(events.slice(moveIndex), 20);
    expect(steps.length).toBeGreaterThanOrEqual(6);

    // Protect is a status-class action plus a shield cue on the user.
    expect(steps[0]!.self.protect).toBe('Protect');
    expect(steps[0]!.projectile?.category).toBe('Status');

    // Weather and field events carry distinct cue kinds and sides.
    const weatherStep = steps.find((step) => step.weather !== null);
    expect(weatherStep?.weather).toEqual({ name: 'RainDance', state: 'start' });
    const hazardStep = steps.find((step) => step.field?.kind === 'hazard');
    expect(hazardStep?.field).toMatchObject({
      kind: 'hazard',
      name: 'Stealth Rock',
      side: 'opponent',
    });
    const terrainStep = steps.find((step) => step.field?.kind === 'terrain');
    expect(terrainStep?.field).toMatchObject({
      kind: 'terrain',
      name: 'Electric Terrain',
    });

    // Physical and special damaging moves are distinct categories.
    const physicalStep = steps.find(
      (step) => step.projectile?.category === 'Physical' && step.projectile.moveType === 'Water',
    );
    const specialStep = steps.find(
      (step) => step.projectile?.category === 'Special' && step.projectile.moveType === 'Electric',
    );
    expect(physicalStep?.projectile?.category).toBe('Physical');
    expect(specialStep?.projectile?.category).toBe('Special');
  });

  it('defers item triggers, weather upkeep, and residual HP changes until after both moves', async () => {
    const { store } = createBattleStore();
    await store.ingestServerStream(
      activeBattleStream(
        [
          ACTIVE_REQUEST,
          '|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados',
          '|-damage|p2a: Gyarados|50/100',
          '|-enditem|p2a: Gyarados|Sitrus Berry|[eat]',
          '|-heal|p2a: Gyarados|75/100|[from] item: Sitrus Berry',
          '|move|p2a: Gyarados|Waterfall|p1a: Pikachu',
          '|-damage|p1a: Pikachu|50/100',
          '|',
          '|-weather|Sandstorm|[upkeep]',
          '|-damage|p1a: Pikachu|44/100|[from] Sandstorm',
          '|-heal|p2a: Gyarados|81/100|[from] item: Leftovers',
          '|upkeep',
        ].join('\n'),
      ),
    );
    const events = store.getSnapshot().battle.events;
    const moveIndex = events.findIndex((event) => event.rawMessage.startsWith('|move|'));
    const steps = deriveBattleFxSequence(events.slice(moveIndex), 30);

    expect(steps.length).toBe(5);
    // Both moves resolve first with only their own damage.
    expect(steps[0]!.projectile?.moveType).toBe('Electric');
    expect(steps[0]!.opponent.hp?.hp).toBe(50);
    expect(steps[1]!.projectile?.moveType).toBe('Water');
    expect(steps[1]!.self.hp?.hp).toBe(50);
    expect(steps.every((step, index) => index > 1 || step.opponent.item === null)).toBe(true);

    // Berry trigger/heal and later residual item/weather effects happen after both moves.
    const berryStep = steps.find((step) => step.opponent.item?.name === 'Sitrus Berry');
    expect(berryStep).toBeDefined();
    expect(steps.indexOf(berryStep!)).toBeGreaterThan(1);
    expect(berryStep!.projectile).toBeNull();
    expect(berryStep!.opponent.item?.tone).toBe('heal');
    expect(berryStep!.opponent.hp?.hp).toBe(75);

    const weatherStep = steps.find((step) => step.weather !== null);
    expect(weatherStep).toBeDefined();
    expect(steps.indexOf(weatherStep!)).toBeGreaterThan(1);
    expect(weatherStep!.weather).toEqual({ name: 'Sandstorm', state: 'upkeep' });
    expect(weatherStep!.self.hp?.hp).toBe(44);
    expect(weatherStep!.self.animation).toBe('hit');

    const leftoversStep = steps.find((step) => step.opponent.item?.name === 'Leftovers');
    expect(leftoversStep).toBeDefined();
    expect(steps.indexOf(leftoversStep!)).toBeGreaterThan(steps.indexOf(weatherStep!));
    expect(leftoversStep!.opponent.item?.tone).toBe('heal');
    expect(leftoversStep!.opponent.hp?.hp).toBe(81);
  });

  it('plays multihit moves once per hit with per-hit HP changes', async () => {
    const { store } = createBattleStore();
    await store.ingestServerStream(
      activeBattleStream(
        [
          ACTIVE_REQUEST,
          '|move|p1a: Pikachu|Dual Wingbeat|p2a: Gyarados',
          '|-supereffective|p2a: Gyarados',
          '|-damage|p2a: Gyarados|75/100',
          '|-supereffective|p2a: Gyarados',
          '|-damage|p2a: Gyarados|50/100',
          '|-hitcount|p2a: Gyarados|2',
        ].join('\n'),
      ),
    );
    const events = store.getSnapshot().battle.events;
    const moveIndex = events.findIndex((event) => event.rawMessage.startsWith('|move|'));
    const steps = deriveBattleFxSequence(events.slice(moveIndex), 60);
    expect(steps).toHaveLength(2);
    expect(steps.map((step) => step.token)).toEqual([60, 61]);
    expect(steps[0]!.projectile).toMatchObject({
      actorSide: 'self',
      targetSide: 'opponent',
      moveType: 'Flying',
      category: 'Physical',
    });
    expect(steps[0]!.opponent.hp?.hp).toBe(75);
    expect(steps[0]!.self.animation).toBe('lunge-up');
    expect(steps[0]!.opponent.animation).toBe('hit');
    expect(steps[1]!.projectile).toMatchObject({
      actorSide: 'self',
      targetSide: 'opponent',
      moveType: 'Flying',
      category: 'Physical',
    });
    expect(steps[1]!.opponent.hp?.hp).toBe(50);
    expect(steps[1]!.self.animation).toBe('lunge-up');
    expect(steps[1]!.opponent.animation).toBe('hit');
  });

  it('derives switch-out and switch-in cues for switches and forced drags', async () => {
    const { store } = createBattleStore();
    await store.ingestServerStream(
      activeBattleStream(
        [
          ACTIVE_REQUEST,
          '|switch|p1a: Charizard|Charizard, M|100/100',
          '|turn|2',
          '|drag|p1a: Blastoise|Blastoise, M|100/100',
        ].join('\n'),
      ),
    );
    const events = store.getSnapshot().battle.events;
    const switchIndex = events.findIndex((event) =>
      event.rawMessage.startsWith('|switch|p1a: Charizard'),
    );
    const switchEvent = events[switchIndex]!;
    const initialActives = activeSpeciesBefore(events, switchEvent.seq);
    expect(initialActives).toEqual({ self: 'Pikachu', opponent: 'Gyarados' });

    const steps = deriveBattleFxSequence(events.slice(switchIndex), 70, { initialActives });
    expect(steps).toHaveLength(2);
    expect(steps[0]!.self.animation).toBe('switch-in');
    expect(steps[0]!.self.switchLabel).toBe('Charizard switched in');
    expect(steps[0]!.self.switchOut).toBe('Pikachu');
    expect(steps[0]!.self.switchOutLabel).toBe('Pikachu switched out');
    expect(panelFxClass(steps[0], 'self')).toContain('fx-switch-in');
    expect(steps[0]!.projectile).toBeNull();

    expect(steps[1]!.self.animation).toBe('switch-in');
    expect(steps[1]!.self.switchLabel).toBe('Blastoise was dragged in');
    expect(steps[1]!.self.switchOut).toBe('Charizard');
    expect(steps[1]!.self.switchOutLabel).toBe('Charizard was dragged out');
  });

  it('derives distinct missed-turn animations for sleep, paralysis, and confusion', async () => {
    const { store } = createBattleStore();
    await store.ingestServerStream(
      activeBattleStream(
        [
          ACTIVE_REQUEST,
          '|cant|p1a: Pikachu|slp',
          '|move|p2a: Gyarados|Waterfall|p1a: Pikachu',
          '|-damage|p1a: Pikachu|80/100',
          '|turn|2',
          '|cant|p2a: Gyarados|par',
          '|turn|3',
          '|-activate|p1a: Pikachu|confusion',
          '|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados',
          '|-damage|p2a: Gyarados|40/100',
          '|turn|4',
          '|move|p2a: Gyarados|Waterfall|p1a: Pikachu',
          '|-damage|p1a: Pikachu|70/100',
          '|-activate|p1a: Pikachu|confusion',
          '|-damage|p1a: Pikachu|60/100|[from] confusion',
        ].join('\n'),
      ),
    );
    const events = store.getSnapshot().battle.events;
    const sleepIndex = events.findIndex((event) => event.rawMessage === '|cant|p1a: Pikachu|slp');
    const steps = deriveBattleFxSequence(events.slice(sleepIndex), 80);
    expect(steps[0]!.self.animation).toBe('asleep');
    expect(steps[0]!.self.incap).toEqual({
      kind: 'slp',
      label: 'Asleep',
      detail: "Can't move",
    });
    expect(steps[0]!.projectile).toBeNull();
    expect(panelFxClass(steps[0], 'self')).toContain('fx-asleep');
    expect(steps[1]!.projectile?.actorSide).toBe('opponent');
    expect(steps[2]!.opponent.animation).toBe('paralyzed');
    expect(steps[2]!.opponent.incap).toEqual({
      kind: 'par',
      label: 'Paralyzed',
      detail: "Can't move",
    });
    expect(panelFxClass(steps[2], 'opponent')).toContain('fx-paralyzed');

    const turn4Index = events.findLastIndex((event) => event.rawMessage === '|turn|4');
    const confusionPassIndex = events.findIndex(
      (event) => event.rawMessage === '|-activate|p1a: Pikachu|confusion',
    );
    const passSteps = deriveBattleFxSequence(events.slice(confusionPassIndex, turn4Index), 90);
    expect(passSteps).toHaveLength(1);
    expect(passSteps[0]!.self.incap).toBeNull();
    expect(passSteps[0]!.self.animation).toBe('lunge-up');
    expect(passSteps[0]!.opponent.animation).toBe('hit');

    const hitSteps = deriveBattleFxSequence(events.slice(turn4Index + 1), 95);
    expect(hitSteps).toHaveLength(2);
    expect(hitSteps[0]!.projectile?.actorSide).toBe('opponent');
    expect(hitSteps[1]!.self.animation).toBe('confused');
    expect(hitSteps[1]!.self.incap).toEqual({
      kind: 'confusion',
      label: 'Confused',
      detail: 'Hurt itself in confusion',
    });
    expect(hitSteps[1]!.self.hp?.hp).toBe(60);
    expect(panelFxClass(hitSteps[1], 'self')).toContain('fx-confused');
  });

  it('keeps the outgoing shiny state when deriving switch-out cues', async () => {
    const { store } = createBattleStore();
    const stream = activeBattleStream(
      [ACTIVE_REQUEST, '|switch|p1a: Charizard|Charizard, M|100/100'].join('\n'),
    ).replace('|switch|p1a: Pikachu|Pikachu, M|', '|switch|p1a: Pikachu|Pikachu, M, shiny|');
    await store.ingestServerStream(stream);
    const events = store.getSnapshot().battle.events;
    const switchIndex = events.findIndex((event) =>
      event.rawMessage.startsWith('|switch|p1a: Charizard'),
    );
    const switchEvent = events[switchIndex]!;
    const initialActives = activeSpeciesBefore(events, switchEvent.seq);
    const initialShiny = activeShinyBefore(events, switchEvent.seq);
    expect(initialShiny).toEqual({ self: true, opponent: false });
    const steps = deriveBattleFxSequence(events.slice(switchIndex), 75, {
      initialActives,
      initialShiny,
    });
    expect(steps[0]!.self.switchOut).toBe('Pikachu');
    expect(steps[0]!.self.switchOutShiny).toBe(true);
  });

  it('splits multiple moves in one turn into sequential animation steps', async () => {
    const { store } = createBattleStore();
    await store.ingestServerStream(
      activeBattleStream(
        [
          ACTIVE_REQUEST,
          '|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados',
          '|-damage|p2a: Gyarados|40/100',
          '|-status|p2a: Gyarados|par',
          '|-boost|p1a: Pikachu|spa|1',
          '|move|p2a: Gyarados|Waterfall|p1a: Pikachu',
          '|-damage|p1a: Pikachu|50/100',
        ].join('\n'),
      ),
    );
    const events = store.getSnapshot().battle.events;
    const moveIndex = events.findIndex((event) => event.rawMessage.startsWith('|move|'));
    const steps = deriveBattleFxSequence(events.slice(moveIndex), 10);
    expect(steps).toHaveLength(2);
    expect(steps.map((step) => step.token)).toEqual([10, 11]);

    expect(steps[0]!.projectile).toMatchObject({
      actorSide: 'self',
      targetSide: 'opponent',
      moveType: 'Electric',
    });
    expect(steps[0]!.self.animation).toBe('lunge-up');
    expect(steps[0]!.opponent.animation).toBe('hit');
    expect(steps[0]!.opponent.status).toBe('par');
    expect(steps[0]!.self.boost).toEqual({ direction: 'up', stat: 'spa', stages: 1 });

    expect(steps[1]!.projectile).toMatchObject({
      actorSide: 'opponent',
      targetSide: 'self',
      moveType: 'Water',
    });
    expect(steps[1]!.opponent.animation).toBe('lunge-down');
    expect(steps[1]!.opponent.moveName).toBe('Waterfall');
    expect(steps[1]!.opponent.moveType).toBe('Water');
    expect(steps[1]!.projectile?.missed).toBe(false);
    expect(steps[1]!.self.animation).toBe('hit');
    expect(panelFxClass(steps[1]!, 'self')).toContain('fx-hit-delayed');
    expect(steps[1]!.self.status).toBeNull();
    expect(steps[1]!.self.boost).toBeNull();
  });
});

describe('battle result and idempotent history writes (FR-013, FR-039, SC-007)', () => {
  it('shows the result and writes metadata + logPath to history/index.json and raw log to history/logs/<id>.log', async () => {
    const storage = memoryHistoryStorage();
    const { store, sent } = createBattleStore({
      storage,
      teamUsed: { id: 'team-1', name: 'Water Squad' },
      now: () => '2026-12-17T12:00:00.000Z',
    });

    await store.ingestServerStream(
      activeBattleStream(
        [
          ACTIVE_REQUEST,
          '|move|p2a: Gyarados|Waterfall|p1a: Pikachu',
          '|-damage|p1a: Pikachu|0/100 fnt',
          '|faint|p1a: Pikachu',
          '|-message|Bob forfeited.',
          '|win|Alice',
        ].join('\n'),
      ),
    );

    const snapshot = store.getSnapshot();
    expect(snapshot.battle.status).toBe('ended');
    expect(snapshot.battle.result).toBe('win');
    expect(snapshot.battle.resultReason).toBe('Bob forfeited.');
    expect(snapshot.canQueueAgain).toBe(true);
    expect(sent).toEqual([]);

    const indexRaw = storage.files.get('history/index.json');
    expect(indexRaw).toBeTruthy();
    const entries = JSON.parse(indexRaw!);
    expect(Array.isArray(entries)).toBe(true);
    expect(entries).toHaveLength(1);
    const entry = entries[0];
    expect(entry).toEqual({
      id: 'battle-gen9monotype-1234',
      date: '2026-12-17T12:00:00.000Z',
      format: 'gen9monotype',
      opponent: 'Bob',
      result: 'win',
      reason: 'Bob forfeited.',
      teamUsed: { id: 'team-1', name: 'Water Squad', pokemon: OWN_TEAM_SNAPSHOT },
      logPath: 'history/logs/battle-gen9monotype-1234.log',
    });
    expect('log' in entry).toBe(false);
    expect(indexRaw).not.toContain('|player|');
    expect(indexRaw).not.toContain('|move|');

    const logPath = entry.logPath as string;
    const rawLog = storage.files.get(logPath);
    expect(rawLog).toBeTruthy();
    expect(rawLog).toContain('|player|p1|Alice|1|');
    expect(rawLog).toContain('|move|p2a: Gyarados|Waterfall|p1a: Pikachu');
    expect(rawLog).toContain('|win|Alice');
    expect(rawLog).toBe(snapshot.battle.log);

    // Re-ingesting the end message or disconnecting later must not duplicate history.
    await store.ingestServerStream('>battle-gen9monotype-1234\n|win|Alice');
    await store.handleDisconnect('connection_lost');
    expect(JSON.parse(storage.files.get('history/index.json')!)).toHaveLength(1);

    // A fresh store finalizing the same battle id against the same storage also stays idempotent.
    const second = createBattleStore({
      storage,
      teamUsed: { id: 'team-1', name: 'Water Squad' },
      now: () => '2026-12-17T12:05:00.000Z',
    });
    await second.store.ingestServerStream(
      activeBattleStream(['|-message|Bob forfeited.', '|win|Alice'].join('\n')),
    );
    const finalEntries = JSON.parse(storage.files.get('history/index.json')!);
    expect(finalEntries).toHaveLength(1);
    expect(finalEntries[0].id).toBe('battle-gen9monotype-1234');
    expect(finalEntries[0].logPath).toBe('history/logs/battle-gen9monotype-1234.log');
  });

  it('records an accurate disconnect result and reason once when a battle ends by disconnect', async () => {
    const storage = memoryHistoryStorage();
    const { store } = createBattleStore({
      storage,
      teamUsed: { id: 'team-2', name: 'Dragon Squad' },
      now: () => '2026-12-17T13:00:00.000Z',
    });

    await store.ingestServerStream(activeBattleStream(ACTIVE_REQUEST, 'battle-gen9monotype-5555'));
    await store.handleDisconnect('connection lost');

    const snapshot = store.getSnapshot();
    expect(snapshot.battle.status).toBe('ended');
    expect(snapshot.battle.result).toBe('loss');
    expect(snapshot.battle.resultReason).toMatch(/disconnect|connection/i);

    await store.handleDisconnect('connection lost again');
    const entries = JSON.parse(storage.files.get('history/index.json')!);
    expect(entries).toHaveLength(1);
    expect(entries[0]).toMatchObject({
      id: 'battle-gen9monotype-5555',
      format: 'gen9monotype',
      opponent: 'Bob',
      result: 'loss',
      teamUsed: { id: 'team-2', name: 'Dragon Squad', pokemon: OWN_TEAM_SNAPSHOT },
      logPath: 'history/logs/battle-gen9monotype-5555.log',
    });
    expect(entries[0].reason).toMatch(/disconnect|connection/i);
    expect(storage.files.get('history/logs/battle-gen9monotype-5555.log')).toBeTruthy();
  });

  it('snapshots the own team at battle start and fills unknown members from own-side reveals only', async () => {
    const storage = memoryHistoryStorage();
    const { store } = createBattleStore({
      storage,
      teamUsed: {
        id: 'team-1',
        name: 'Water Squad',
        pokemon: [{ species: 'Charizard', nickname: 'Blaze', shiny: true }],
      },
      now: () => '2026-12-17T14:00:00.000Z',
      battleId: 'battle-gen9monotype-7777',
    });

    await store.ingestServerStream(
      [
        '>battle-gen9monotype-7777',
        '|player|p1|Alice|1|',
        '|player|p2|Bob|2|',
        '|clearpoke',
        '|poke|p1|Pikachu, M|',
        '|poke|p1|Charizard, M, shiny|',
        '|poke|p2|Gyarados, M|',
        '|teampreview',
        '|request|{"teamPreview":true,"side":{"id":"p1","name":"Alice","pokemon":[' +
          '{"ident":"p1: Pikachu","details":"Pikachu, M","condition":"100/100","moves":[],"active":false},' +
          '{"ident":"p1: Blaze","details":"Charizard, M, shiny","condition":"100/100","moves":[],"active":false}' +
          ']}}',
        '|start',
        '|switch|p1a: Pikachu|Pikachu, M|100/100',
        '|switch|p2a: Gyarados|Gyarados, M|100/100',
        '|switch|p1a: Venusaur|Venusaur, F, shiny|100/100',
      ].join('\n'),
    );
    expect(store.getSnapshot().teamUsed.pokemon).toEqual([
      { species: 'Charizard', nickname: 'Blaze', shiny: true },
      { species: 'Pikachu', shiny: false },
      { species: 'Venusaur', shiny: true },
    ]);
    expect(JSON.stringify(store.getSnapshot().teamUsed)).not.toContain('Gyarados');

    // A full active request fills the rest of the own roster and preserves the earlier order.
    await store.ingestServerStream(
      '>battle-gen9monotype-7777\n' +
        '|request|{"side":{"id":"p1","name":"Alice","pokemon":[' +
        '{"ident":"p1: Pikachu","details":"Pikachu, M","condition":"100/100","moves":[],"active":true},' +
        '{"ident":"p1: Blaze","details":"Charizard, M, shiny","condition":"100/100","moves":[],"active":false},' +
        '{"ident":"p1: Venusaur","details":"Venusaur, F, shiny","condition":"100/100","moves":[],"active":false},' +
        '{"ident":"p1: Blastoise","details":"Blastoise, M","condition":"100/100","moves":[],"active":false},' +
        '{"ident":"p1: Snorlax","details":"Snorlax, M","condition":"100/100","moves":[],"active":false},' +
        '{"ident":"p1: Dragonite","details":"Dragonite, M","condition":"100/100","moves":[],"active":false}' +
        ']},"active":[{"moves":[{"move":"Thunderbolt","id":"thunderbolt","pp":24,"maxpp":24,"disabled":false}]}]}',
    );
    expect(store.getSnapshot().teamUsed.pokemon.map((member) => member.species)).toEqual([
      'Charizard',
      'Pikachu',
      'Venusaur',
      'Blastoise',
      'Snorlax',
      'Dragonite',
    ]);
    expect(store.getSnapshot().teamUsed.pokemon[0]).toEqual({
      species: 'Charizard',
      nickname: 'Blaze',
      shiny: true,
    });
  });
});

const DOUBLES_BATTLE_ID = 'battle-gen9doublesou-4321';
const DOUBLES_OWN_SIDE =
  '"side":{"id":"p1","name":"Alice","pokemon":[' +
  '{"ident":"p1: Pikachu","details":"Pikachu, M","condition":"100/100","moves":[],"active":true},' +
  '{"ident":"p1: Charizard","details":"Charizard, M","condition":"100/100","moves":[],"active":true},' +
  '{"ident":"p1: Blastoise","details":"Blastoise, M","condition":"100/100","moves":[],"active":false},' +
  '{"ident":"p1: Venusaur","details":"Venusaur, M","condition":"100/100","moves":[],"active":false},' +
  '{"ident":"p1: Snorlax","details":"Snorlax, M","condition":"100/100","moves":[],"active":false},' +
  '{"ident":"p1: Dragonite","details":"Dragonite, M","condition":"100/100","moves":[],"active":false}]}';
const DOUBLES_ACTIVE_REQUEST =
  `|request|{"rqid":31,${DOUBLES_OWN_SIDE},"active":[{"moves":[` +
  '{"move":"Thunderbolt","id":"thunderbolt","pp":24,"maxpp":24,"disabled":false,"target":"normal"},' +
  '{"move":"Protect","id":"protect","pp":10,"maxpp":10,"disabled":false,"target":"self"}]},' +
  '{"moves":[' +
  '{"move":"Flamethrower","id":"flamethrower","pp":24,"maxpp":24,"disabled":false,"target":"normal"},' +
  '{"move":"Heat Wave","id":"heatwave","pp":10,"maxpp":10,"disabled":false,"target":"allAdjacentFoes"}]}]}';

function doublesStream(body: string, battleId = DOUBLES_BATTLE_ID): string {
  return [
    `>${battleId}`,
    '|player|p1|Alice|1|',
    '|player|p2|Bob|2|',
    '|teamsize|p1|6',
    '|teamsize|p2|6',
    '|gametype|doubles',
    '|gen|9',
    '|tier|[Gen 9] Doubles OU',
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
    '|start',
    '|switch|p1a: Pikachu|Pikachu, M|100/100',
    '|switch|p1b: Charizard|Charizard, M|100/100',
    '|switch|p2a: Gyarados|Gyarados, M|100/100',
    '|switch|p2b: Vaporeon|Vaporeon, M|100/100',
    '|turn|1',
    body,
  ].join('\n');
}

function doublesPreviewStream(battleId = DOUBLES_BATTLE_ID, maxChosenTeamSize = 4): string {
  const request = `|request|{"teamPreview":true,"maxChosenTeamSize":${maxChosenTeamSize},${DOUBLES_OWN_SIDE.replace(
    /"active":true/g,
    '"active":false',
  )}}`;
  return [
    `>${battleId}`,
    '|player|p1|Alice|1|',
    '|player|p2|Bob|2|',
    '|teamsize|p1|6',
    '|teamsize|p2|6',
    '|gametype|doubles',
    '|gen|9',
    '|tier|[Gen 9] Doubles OU',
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
    request,
  ].join('\n');
}

describe('doubles format queueing, requests, and choices', () => {
  it('queues doubles formats with the server-advertised format and accepts two-lead team preview', async () => {
    const sent: string[] = [];
    const lobby = new LobbyController({
      send: async (message) => {
        sent.push(message);
      },
      advertisedFormatIds: ['gen9doublesou'],
    });
    const team = {
      id: 'doubles-1',
      name: 'Doubles Squad',
      format: 'gen9doublesou',
      validation: SERVER_TEAM,
      packedTeam: 'DOUBLESPACKED',
    };
    lobby.setFormat('gen9doublesou');
    expect((await lobby.joinQueue(team)).ok).toBe(true);
    expect(sent).toEqual(['|/utm DOUBLESPACKED', '|/search gen9doublesou']);

    const { store, sent: battleSent } = createBattleStore();
    await store.ingestServerStream(doublesPreviewStream());
    const preview = store.getSnapshot();
    expect(preview.request?.maxChosenTeamSize).toBe(4);
    store.setPreviewLead(2, 0);
    store.setPreviewLead(4, 1);
    expect(store.getSnapshot().teamPreview.order.slice(0, 4)).toEqual([3, 5, 1, 2]);
    await store.confirmTeamPreview();
    expect(battleSent).toContain(`${DOUBLES_BATTLE_ID}|/choose team 351246`);
  });

  it('parses both active slots and sends comma-separated moves with target locations', async () => {
    const { store, sent } = createBattleStore();
    await store.ingestServerStream(doublesStream(DOUBLES_ACTIVE_REQUEST));
    const snapshot = store.getSnapshot();
    expect(snapshot.battle.format).toBe('gen9doublesou');
    expect(snapshot.request?.activeSlotCount).toBe(2);
    expect(snapshot.request?.activeSlots?.map((slot) => slot.index)).toEqual([0, 1]);
    expect(snapshot.request?.activeSlots?.[0]?.moves[0]).toMatchObject({
      name: 'Thunderbolt',
      target: 'normal',
    });
    expect(snapshot.request?.activeSlots?.[1]?.moves[1]).toMatchObject({
      name: 'Heat Wave',
      target: 'allAdjacentFoes',
    });
    expect(snapshot.battle.state.activeSlots.self.map((pokemon) => pokemon?.species)).toEqual([
      'Pikachu',
      'Charizard',
    ]);
    expect(snapshot.battle.state.activeSlots.opponent.map((pokemon) => pokemon?.species)).toEqual([
      'Gyarados',
      'Vaporeon',
    ]);

    await expect(store.chooseMove(1, 0)).rejects.toThrow(/target_required/i);
    expect(sent).toEqual([]);
    await store.chooseMove(1, 0, 2);
    expect(sent).toEqual([]);
    expect(store.getSnapshot().slotChoices).toEqual([
      {
        slot: 0,
        kind: 'move',
        moveIndex: 1,
        targetLoc: 2,
        label: 'Thunderbolt',
      },
    ]);

    await store.chooseMove(2, 1);
    expect(sent).toEqual([`${DOUBLES_BATTLE_ID}|/choose move 1 +2, move 2`]);
    expect(store.getSnapshot().request).toBeNull();
    expect(store.getSnapshot().slotChoices).toEqual([]);
    expect(store.getSnapshot().pendingChoice).toEqual({
      kind: 'move',
      label: 'Thunderbolt + Heat Wave',
      rqid: 31,
    });

    await store.cancelChoice();
    expect(sent[sent.length - 1]).toBe(`${DOUBLES_BATTLE_ID}|/undo |31`);
    expect(store.getSnapshot().request?.activeSlots).toHaveLength(2);
  });

  it('combines mixed switches and moves and partial choices can be cleared', async () => {
    const { store, sent } = createBattleStore();
    await store.ingestServerStream(doublesStream(DOUBLES_ACTIVE_REQUEST));
    await store.chooseSwitch(3, 0);
    expect(store.getSnapshot().slotChoices.map((choice) => choice.slot)).toEqual([0]);
    await store.clearSlotChoice(0);
    expect(store.getSnapshot().slotChoices).toEqual([]);

    await store.chooseSwitch(3, 0);
    await store.chooseMove(1, 1, 1);
    expect(sent).toEqual([`${DOUBLES_BATTLE_ID}|/choose switch 3, move 1 +1`]);
    expect(store.getSnapshot().pendingChoice).toEqual({
      kind: 'actions',
      label: 'Switch to Blastoise + Flamethrower',
      rqid: 31,
    });
  });

  it('toggles Terastallize on the active slot and sends the terastallize suffix', async () => {
    const { store, sent } = createBattleStore();
    const teraRequest = ACTIVE_REQUEST.replace('|request|{', '|request|{"rqid":51,').replace(
      '"active":[{"moves":[',
      '"active":[{"canTerastallize":"Electric","moves":[',
    );
    await store.ingestServerStream(activeBattleStream(teraRequest));
    expect(store.getSnapshot().request?.activeSlots?.[0]?.canTerastallize).toBe('Electric');
    expect(store.getSnapshot().teraSlots).toEqual([]);

    store.toggleTera(0);
    expect(store.getSnapshot().teraSlots).toEqual([0]);
    await store.chooseMove(1);
    expect(sent[sent.length - 1]).toBe('battle-gen9monotype-1234|/choose move 1 terastallize');
    expect(store.getSnapshot().pendingChoice).toEqual({
      kind: 'move',
      label: 'Thunderbolt (Tera)',
      rqid: 51,
    });
  });

  it('toggles Tera off and only allows one active slot to be marked in doubles', async () => {
    const { store, sent } = createBattleStore();
    const teraRequest = DOUBLES_ACTIVE_REQUEST.replace(
      '"active":[{',
      '"active":[{"canTerastallize":"Electric",',
    ).replace(
      '"active":[{"canTerastallize":"Electric","moves":[{',
      '"active":[{"canTerastallize":"Electric","moves":[{',
    );
    // Add canTerastallize to slot 1 as well.
    const bothTera = teraRequest.replace(
      '"moves":[{"move":"Flamethrower"',
      '"canTerastallize":"Fire","moves":[{"move":"Flamethrower"',
    );
    await store.ingestServerStream(doublesStream(bothTera));
    expect(store.getSnapshot().request?.activeSlots?.map((slot) => slot.canTerastallize)).toEqual([
      'Electric',
      'Fire',
    ]);
    store.toggleTera(0);
    expect(store.getSnapshot().teraSlots).toEqual([0]);
    store.toggleTera(0);
    expect(store.getSnapshot().teraSlots).toEqual([]);

    store.toggleTera(0);
    await store.chooseMove(1, 0, 2);
    expect(store.getSnapshot().slotChoices[0]).toMatchObject({
      slot: 0,
      terastallize: true,
    });
    store.toggleTera(1);
    expect(store.getSnapshot().teraSlots).toEqual([1]);
    expect(store.getSnapshot().slotChoices[0]?.terastallize).toBeUndefined();
    await store.chooseMove(2, 1);
    expect(sent[sent.length - 1]).toBe(
      `${DOUBLES_BATTLE_ID}|/choose move 1 +2, move 2 terastallize`,
    );
    expect(store.getSnapshot().pendingChoice?.label).toBe('Thunderbolt + Heat Wave (Tera)');
  });

  it('toggles Mega Evolution on the active slot, toggles it off, and sends the mega suffix', async () => {
    const battleId = 'battle-gen9nationaldex-1234';
    const request = (activeFlags: string) =>
      '|request|{"rqid":61,"side":{"id":"p1","name":"Alice","pokemon":[' +
      '{"ident":"p1: Charizard","details":"Charizard, M","condition":"100/100","moves":["flamethrower"],"item":"charizarditex","ability":"blaze","baseAbility":"blaze","active":true}' +
      ']},"active":[{' +
      activeFlags +
      '"moves":[{"move":"Flamethrower","id":"flamethrower","pp":24,"maxpp":24,"disabled":false}]}]}';
    const stream = (activeFlags: string) =>
      [
        `>${battleId}`,
        '|player|p1|Alice|1|',
        '|player|p2|Bob|2|',
        '|teamsize|p1|1|',
        '|teamsize|p2|1|',
        '|gametype|singles|',
        '|gen|9|',
        '|tier|[Gen 9] National Dex|',
        '|clearpoke|',
        '|poke|p1|Charizard, M|',
        '|poke|p2|Gyarados, M|',
        '|start|',
        '|switch|p1a: Charizard|Charizard, M|100/100',
        '|switch|p2a: Gyarados|Gyarados, M|100/100',
        '|turn|1',
        request(activeFlags),
      ].join('\n');

    const { store, sent } = createBattleStore({ battleId });
    await store.ingestServerStream(stream('"canMegaEvo":true,'));
    expect(store.getSnapshot().request?.activeSlots?.[0]).toMatchObject({ canMegaEvo: true });
    expect(store.getSnapshot().megaSlots).toEqual([]);

    store.toggleMega(0);
    expect(store.getSnapshot().megaSlots).toEqual([0]);
    store.toggleMega(0);
    expect(store.getSnapshot().megaSlots).toEqual([]);
    store.toggleMega(0);
    await store.chooseMove(1);
    expect(sent[sent.length - 1]).toBe(`${battleId}|/choose move 1 mega`);
    expect(store.getSnapshot().pendingChoice).toEqual({
      kind: 'move',
      label: 'Flamethrower (Mega)',
      rqid: 61,
    });

    const xCase = createBattleStore({ battleId });
    await xCase.store.ingestServerStream(stream('"canMegaEvoX":true,'));
    expect(xCase.store.getSnapshot().request?.activeSlots?.[0]).toMatchObject({
      canMegaEvoX: true,
    });
    xCase.store.toggleMega(0);
    await xCase.store.chooseMove(1);
    expect(xCase.sent[xCase.sent.length - 1]).toBe(`${battleId}|/choose move 1 megax`);

    const yCase = createBattleStore({ battleId });
    await yCase.store.ingestServerStream(stream('"canMegaEvoY":true,'));
    yCase.store.toggleMega(0);
    await yCase.store.chooseMove(1);
    expect(yCase.sent[yCase.sent.length - 1]).toBe(`${battleId}|/choose move 1 megay`);
  });

  it('combines a doubles Mega Evolution slot choice and sends it with the other slot', async () => {
    const withMega = DOUBLES_ACTIVE_REQUEST.replace(
      '{"ident":"p1: Charizard","details":"Charizard, M","condition":"100/100","moves":[],"active":true}',
      '{"ident":"p1: Charizard","details":"Charizard, M","condition":"100/100","moves":[],"item":"charizarditex","active":true}',
    ).replace(
      '},{"moves":[{"move":"Flamethrower"',
      '},{"canMegaEvo":true,"moves":[{"move":"Flamethrower"',
    );
    const { store, sent } = createBattleStore();
    await store.ingestServerStream(doublesStream(withMega));
    expect(store.getSnapshot().request?.activeSlots?.map((slot) => slot.canMegaEvo)).toEqual([
      undefined,
      true,
    ]);
    store.toggleMega(1);
    expect(store.getSnapshot().megaSlots).toEqual([1]);
    await store.chooseMove(2, 1);
    expect(store.getSnapshot().slotChoices.find((choice) => choice.slot === 1)).toMatchObject({
      slot: 1,
      mega: 'mega',
      label: 'Heat Wave',
    });
    await store.chooseMove(1, 0, 2);
    expect(sent[sent.length - 1]).toBe(`${DOUBLES_BATTLE_ID}|/choose move 1 +2, move 2 mega`);
    expect(store.getSnapshot().pendingChoice?.label).toBe('Thunderbolt + Heat Wave (Mega)');
  });

  it('ignores fainted active slot entries in raw doubles move requests', async () => {
    const { store, sent } = createBattleStore();
    const sideWithFaintedSecond =
      '"side":{"id":"p1","name":"Alice","pokemon":[' +
      '{"ident":"p1: Pikachu","details":"Pikachu, M","condition":"100/100","moves":[],"active":true},' +
      '{"ident":"p1: Charizard","details":"Charizard, M","condition":"0 fnt","moves":[],"active":true,"fainted":true}]}';
    const secondDeadRequest =
      `|request|{"rqid":34,${sideWithFaintedSecond},"active":[{"moves":[` +
      '{"move":"Thunderbolt","id":"thunderbolt","pp":24,"maxpp":24,"disabled":false,"target":"normal"}' +
      ']},{"moves":[' +
      '{"move":"Flamethrower","id":"flamethrower","pp":24,"maxpp":24,"disabled":false,"target":"normal"}' +
      ']}]}';
    await store.ingestServerStream(doublesStream(secondDeadRequest));
    let snapshot = store.getSnapshot();
    expect(snapshot.request?.activeSlotCount).toBe(2);
    expect(snapshot.request?.activeSlots?.map((slot) => slot.index)).toEqual([0]);
    expect(snapshot.request?.activeSlots?.[0]?.moves.map((move) => move.name)).toEqual([
      'Thunderbolt',
    ]);
    await expect(store.chooseMove(1, 0)).rejects.toThrow(/target_required/i);
    await store.chooseMove(1, 0, 1);
    expect(sent[sent.length - 1]).toBe(`${DOUBLES_BATTLE_ID}|/choose move 1 +1`);

    const firstDeadStore = createBattleStore();
    const sideWithFaintedFirst =
      '"side":{"id":"p1","name":"Alice","pokemon":[' +
      '{"ident":"p1: Pikachu","details":"Pikachu, M","condition":"0 fnt","moves":[],"active":true,"fainted":true},' +
      '{"ident":"p1: Charizard","details":"Charizard, M","condition":"100/100","moves":[],"active":true}]}';
    const firstDeadRequest =
      `|request|{"rqid":35,${sideWithFaintedFirst},"active":[{"moves":[` +
      '{"move":"Thunderbolt","id":"thunderbolt","pp":24,"maxpp":24,"disabled":false,"target":"normal"}' +
      ']},{"moves":[' +
      '{"move":"Flamethrower","id":"flamethrower","pp":24,"maxpp":24,"disabled":false,"target":"normal"}' +
      ']}]}';
    await firstDeadStore.store.ingestServerStream(doublesStream(firstDeadRequest));
    snapshot = firstDeadStore.store.getSnapshot();
    expect(snapshot.request?.activeSlots?.map((slot) => slot.index)).toEqual([1]);
    expect(snapshot.request?.activeSlots?.[0]?.moves.map((move) => move.name)).toEqual([
      'Flamethrower',
    ]);
    // Calling with the default slot still resolves to the only living active slot.
    await firstDeadStore.store.chooseMove(1, 0, 2);
    expect(firstDeadStore.sent[firstDeadStore.sent.length - 1]).toBe(
      `${DOUBLES_BATTLE_ID}|/choose move 1 +2`,
    );
  });

  it('handles doubles force-switch arrays for one or both active slots', async () => {
    const { store, sent } = createBattleStore();
    await store.ingestServerStream(doublesStream(DOUBLES_ACTIVE_REQUEST));
    const oneForced = `|request|{"rqid":32,${DOUBLES_OWN_SIDE},"forceSwitch":[false,true]}`;
    await store.ingestServerStream(
      ['>battle-gen9doublesou-4321', '|faint|p1b: Charizard', oneForced].join('\n'),
    );
    expect(store.getSnapshot().request?.forceSwitch).toBe(true);
    expect(store.getSnapshot().request?.forceSwitchSlots).toEqual([false, true]);
    await store.chooseSwitch(3, 1);
    expect(sent[sent.length - 1]).toBe(`${DOUBLES_BATTLE_ID}|/choose switch 3`);

    const bothForced = `|request|{"rqid":33,${DOUBLES_OWN_SIDE},"forceSwitch":[true,true]}`;
    await store.ingestServerStream(
      ['>battle-gen9doublesou-4321', '|faint|p1a: Pikachu', bothForced].join('\n'),
    );
    await store.chooseSwitch(4, 0);
    expect(store.getSnapshot().slotChoices.map((choice) => choice.slot)).toEqual([0]);
    await store.chooseSwitch(5, 1);
    expect(sent[sent.length - 1]).toBe(`${DOUBLES_BATTLE_ID}|/choose switch 4, switch 5`);

    const oneReplacementSide =
      '"side":{"id":"p1","name":"Alice","pokemon":[' +
      '{"ident":"p1: Pikachu","details":"Pikachu, M","condition":"0 fnt","moves":[],"active":true,"fainted":true},' +
      '{"ident":"p1: Charizard","details":"Charizard, M","condition":"0 fnt","moves":[],"active":true,"fainted":true},' +
      '{"ident":"p1: Blastoise","details":"Blastoise, M","condition":"100/100","moves":[],"active":false},' +
      '{"ident":"p1: Venusaur","details":"Venusaur, M","condition":"0 fnt","moves":[],"active":false,"fainted":true},' +
      '{"ident":"p1: Snorlax","details":"Snorlax, M","condition":"0 fnt","moves":[],"active":false,"fainted":true},' +
      '{"ident":"p1: Dragonite","details":"Dragonite, M","condition":"0 fnt","moves":[],"active":false,"fainted":true}]}';
    const oneReplacementRequest = `|request|{"rqid":34,${oneReplacementSide},"forceSwitch":[true,true]}`;
    const lastChance = createBattleStore();
    await lastChance.store.ingestServerStream(doublesStream(DOUBLES_ACTIVE_REQUEST));
    await lastChance.store.ingestServerStream(
      doublesStream(
        ['|faint|p1a: Pikachu', '|faint|p1b: Charizard', oneReplacementRequest].join('\n'),
      ),
    );
    expect(
      lastChance.store.getSnapshot().request?.switches.map((option) => option.species),
    ).toEqual(['Blastoise']);
    expect(lastChance.store.getSnapshot().request?.forceSwitchSlots).toEqual([true, true]);
    // Passing the second active slot still resolves to the only slot that can receive Blastoise.
    await lastChance.store.chooseSwitch(3, 1);
    expect(lastChance.sent[lastChance.sent.length - 1]).toBe(
      `${DOUBLES_BATTLE_ID}|/choose switch 3, pass`,
    );
  });

  it('identifies the p2 player early from the player name and remaps late side discovery after lead switches', async () => {
    const battleId = 'battle-gen9randombattle-9100';
    const leadSwitches = [
      `>${battleId}`,
      '|player|p1|Bob|1|',
      '|player|p2|Alice|2|',
      '|teamsize|p1|2',
      '|teamsize|p2|2',
      '|gametype|singles',
      '|gen|9',
      '|tier|[Gen 9] Random Battle',
      '|clearpoke',
      '|poke|p1|Gyarados, M|',
      '|poke|p1|Vaporeon, M|',
      '|poke|p2|Pikachu, M|',
      '|poke|p2|Charizard, M|',
      '|start',
      '|switch|p1a: Gyarados|Gyarados, M|100/100',
      '|switch|p2a: Pikachu|Pikachu, M|100/100',
      '|turn|1',
    ].join('\n');
    const request = [
      `>${battleId}`,
      '|request|{"rqid":1,"side":{"id":"p2","name":"Alice","pokemon":[' +
        '{"ident":"p2: Pikachu","details":"Pikachu, M","condition":"100/100","moves":[],"active":true},' +
        '{"ident":"p2: Charizard","details":"Charizard, M","condition":"100/100","moves":[],"active":false}' +
        ']},"active":[{"moves":[{"move":"Thunderbolt","id":"thunderbolt","pp":15,"maxpp":15}]}]}',
    ].join('\n');

    const early = createBattleStore({ playerName: 'Alice' });
    await early.store.ingestServerStream(leadSwitches);
    expect(early.store.getSnapshot().battle.state.actives.self?.species).toBe('Pikachu');
    expect(early.store.getSnapshot().battle.state.actives.opponent?.species).toBe('Gyarados');
    expect(
      early.store
        .getSnapshot()
        .battle.events.find((event) => event.rawMessage.startsWith('|switch|p2a:'))?.actor?.side,
    ).toBe('self');

    const late = createBattleStore();
    await late.store.ingestServerStream(leadSwitches);
    await late.store.ingestServerStream(request);
    expect(late.store.getSnapshot().battle.state.actives.self?.species).toBe('Pikachu');
    expect(late.store.getSnapshot().battle.state.actives.opponent?.species).toBe('Gyarados');
    const switchEvents = late.store
      .getSnapshot()
      .battle.events.filter((event) => event.parsed.type === 'switch');
    expect(
      switchEvents.find((event) => event.rawMessage.startsWith('|switch|p2a:'))?.actor?.side,
    ).toBe('self');
    expect(
      switchEvents.find((event) => event.rawMessage.startsWith('|switch|p1a:'))?.actor?.side,
    ).toBe('opponent');
  });
});
