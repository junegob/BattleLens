import { describe, expect, it } from 'vitest';

import {
  extractAdvertisedFormatIds,
  extractAdvertisedFormats,
  isFormatAdvertised,
  parseAdvertisedFormats,
  splitServerStream,
} from '../../coach/src/protocol/stream';
import { BattleTracker } from '../../coach/src/protocol/battle-tracker';

const BATTLE_LINES = [
  '>battle-gen9monotype-1234',
  '|player|p1|Alice|1|',
  '|player|p2|Bob|2|',
  '|teamsize|p1|6',
  '|teamsize|p2|6',
  '|gametype|singles',
  '|gen|9',
  '|tier|[Gen 9] Monotype',
  '|clearpoke',
  '|poke|p1|Pikachu, M|',
  '|poke|p2|Gyarados, M|',
  '|teampreview',
  '|start',
  '|switch|p1a: Pikachu|Pikachu, L50, M|100/100',
  '|switch|p2a: Gyarados|Gyarados, L50, M|100/100',
  '|turn|1',
  '|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados',
  '|-damage|p2a: Gyarados|50/100 brn',
  '|totallyunknown|opaque payload',
];

const STREAM = [
  ...BATTLE_LINES,
  '',
  '>lobby',
  '|formats|[Gen 9] OU|,1|Ladders|[Gen 9] Monotype|Random Battle,,|Anything Goes,#|,LL',
  '',
  '>battle-gen9monotype-1234',
  '|-item|p2a: Gyarados|Leftovers',
].join('\n');

const PRE_REVEAL_STREAM = BATTLE_LINES.join('\n');

describe('protocol stream splitter', () => {
  it('splits multi-room > streams into room/battle message arrays', () => {
    const rooms = splitServerStream(STREAM);
    expect(rooms.map((room) => room.roomid)).toEqual(['battle-gen9monotype-1234', 'lobby']);
    const battle = rooms.find((room) => room.roomid === 'battle-gen9monotype-1234')!;
    expect(battle).toBeDefined();
    expect(battle.messages.length).toBe(19);
    expect(battle.messages[0]!.raw).toBe('|player|p1|Alice|1|');
    expect(battle.messages.filter((m) => m.raw.startsWith('|move|'))[0]!.args?.[0]).toBe('move');
    expect(battle.messages.filter((m) => m.raw.startsWith('|-damage|'))[0]!.args?.[1]).toBe(
      'p2a: Gyarados',
    );
  });

  it('preserves raw lines and unknown messages without dropping them', () => {
    const rooms = splitServerStream(STREAM);
    const battle = rooms.find((room) => room.roomid === 'battle-gen9monotype-1234')!;
    const unknown = battle.messages.find((m) => m.raw === '|totallyunknown|opaque payload');
    expect(unknown).toBeDefined();
    expect(unknown!.raw).toBe('|totallyunknown|opaque payload');
    expect(unknown!.args).toEqual(['totallyunknown', 'opaque payload']);
    expect(unknown!.known).toBe(false);

    const rawChat = splitServerStream('Some raw room text\n|html|<b>x</b>');
    expect(rawChat[0]!.messages.map((m) => m.raw)).toEqual([
      'Some raw room text',
      '|html|<b>x</b>',
    ]);
  });

  it('preserves the raw format-list message while extracting normalized advertised format ids', () => {
    const rooms = splitServerStream(STREAM);
    const lobby = rooms.find((room) => room.roomid === 'lobby')!;
    const formats = lobby.messages.find((m) => m.raw.startsWith('|formats|'));
    expect(formats).toBeDefined();
    expect(formats!.raw).toContain('|formats|');
    expect(extractAdvertisedFormatIds(STREAM)).toEqual([
      'gen9ou',
      'gen9monotype',
      'randombattle',
      'anythinggoes',
    ]);
    expect(isFormatAdvertised(STREAM, 'gen9monotype')).toBe(true);
  });

  it('parses server sections, columns, and flags into structured advertised formats', () => {
    const payload = [
      ',1',
      'Featured Tiers',
      '[Gen 9] OU',
      '[Gen 9] Random Battle,#',
      ',2',
      'Other Formats',
      '[Gen 8] OU,e',
      '[Champions] Custom Team,,',
      '[Gen 9] Hidden,0',
      ',LL',
    ].join('|');
    const formats = parseAdvertisedFormats(payload);
    expect(formats.map((format) => format.id)).toEqual([
      'gen9ou',
      'gen9randombattle',
      'gen8ou',
      'championscustomteam',
      'gen9hidden',
    ]);
    expect(formats[0]).toMatchObject({
      name: '[Gen 9] OU',
      section: 'Featured Tiers',
      column: 1,
      flags: { preset: false, searchShow: true, challengeShow: true, tournamentShow: true },
    });
    expect(formats[1]).toMatchObject({
      name: '[Gen 9] Random Battle',
      section: 'Featured Tiers',
      column: 1,
      flags: { preset: true, searchShow: true, challengeShow: true },
    });
    expect(formats[2]).toMatchObject({
      section: 'Other Formats',
      column: 2,
      flags: { preset: false, searchShow: true, challengeShow: true, tournamentShow: true },
    });
    expect(formats[3]).toMatchObject({
      section: 'Other Formats',
      column: 2,
      flags: { preset: false, searchShow: true, challengeShow: false, tournamentShow: true },
    });
    expect(formats[4].flags).toMatchObject({
      preset: false,
      searchShow: false,
      challengeShow: false,
      tournamentShow: false,
    });
    const extracted = extractAdvertisedFormats(['>lobby', `|formats|${payload}`].join('\n'));
    expect(extracted.map((format) => format.id)).toEqual(formats.map((format) => format.id));
  });

  it('reports gen9monotype as unavailable when absent from the server-advertised format list', () => {
    const unavailable = [
      '>lobby',
      '|formats|[Gen 9] OU|,1|Other Formats|[Gen 9] Anything Goes|Random Battle,,',
    ].join('\n');
    const ids = extractAdvertisedFormatIds(unavailable);
    expect(ids).not.toContain('gen9monotype');
    expect(isFormatAdvertised(unavailable, 'gen9monotype')).toBe(false);
    expect(isFormatAdvertised(unavailable, 'gen9ou')).toBe(true);
  });
});

describe('revealed-only battle projection boundary', () => {
  it('keeps unrevealed opponent ability, item, tera type and team preview level hidden', () => {
    const tracker = new BattleTracker({ player: 'p1' });
    tracker.add(PRE_REVEAL_STREAM);

    const projection = tracker.getProjection();
    expect(projection.actives.self).not.toBeNull();
    expect(projection.actives.self!.species).toBe('Pikachu');
    expect(projection.actives.opponent).not.toBeNull();
    const opponent = projection.actives.opponent!;
    expect(opponent.species).toBe('Gyarados');
    expect(opponent.hp).toBe(50);
    expect(opponent.hpMax).toBe(100);
    expect(opponent.hpMaxKnown).toBe(false);
    expect(projection.actives.self!.hpMaxKnown).toBe(false);
    expect(opponent.hpPercent).toBe(50);
    expect(opponent.status).toBe('brn');
    expect(opponent.ability).toBeNull();
    expect(opponent.item).toBeNull();
    expect(opponent.teraType).toBeNull();
    expect(opponent.terastallized).toBe(false);
    expect(opponent.level).toBe(50);

    // Remaining team members: own full, opponent only disclosed members.
    expect(projection.remaining.self).toContain('Pikachu');
    expect(projection.remaining.opponent).toEqual(['Gyarados']);
    expect(projection.turn).toBe(1);

    tracker.add('|-ability|p2a: Gyarados|Intimidate');
    expect(tracker.getProjection().actives.opponent!.ability).toBe('Intimidate');

    tracker.add('|-item|p2a: Gyarados|Leftovers');
    expect(tracker.getProjection().actives.opponent!.item).toBe('Leftovers');

    tracker.add('|-terastallize|p2a: Gyarados|Water');
    const teraProjection = tracker.getProjection().actives.opponent!;
    expect(teraProjection.teraType).toBe('Water');
    expect(teraProjection.terastallized).toBe(true);
  });

  it('records abilities revealed by immunity and other ability-sourced effects', () => {
    const tracker = new BattleTracker({ player: 'p1' });
    tracker.add(PRE_REVEAL_STREAM);
    const opponentAbility = () => tracker.getProjection().actives.opponent!.ability;
    expect(opponentAbility()).toBeNull();

    tracker.add('|-immune|p2a: Gyarados|[from] ability: Immunity');
    expect(opponentAbility()).toBe('Immunity');

    tracker.add('|-damage|p1a: Pikachu|90/100|[from] ability: Rough Skin|[of] p2a: Gyarados');
    expect(opponentAbility()).toBe('Rough Skin');

    tracker.add('|-activate|p2a: Gyarados|ability: Disguise');
    expect(opponentAbility()).toBe('Disguise');

    tracker.add('|-start|p2a: Gyarados|ability: Flash Fire');
    expect(opponentAbility()).toBe('Flash Fire');
  });

  it('keeps the item name and marks it removed when consumed, used up, or knocked off', () => {
    const tracker = new BattleTracker({ player: 'p1' });
    tracker.add(PRE_REVEAL_STREAM);
    const opponent = () => tracker.getProjection().actives.opponent!;
    const self = () => tracker.getProjection().actives.self!;

    expect(opponent().item).toBeNull();
    expect(opponent().itemRemoved).toBe(false);
    expect(self().item).toBeNull();

    // Using an item reveals it in the status panel (Leftovers heal, Rocky Helmet recoil owner).
    tracker.add('|-heal|p2a: Gyarados|70/100|[from] item: Leftovers');
    expect(opponent().item).toBe('Leftovers');
    expect(opponent().itemRemoved).toBe(false);
    tracker.add('|-damage|p1a: Pikachu|90/100|[from] item: Rocky Helmet|[of] p2a: Gyarados');
    expect(opponent().item).toBe('Rocky Helmet');
    expect(opponent().itemRemoved).toBe(false);

    // Consumed/removed items stay visible for the greyed-out item box and are not resurrected
    // as held items by their follow-up heal.
    tracker.add('|-enditem|p2a: Gyarados|Sitrus Berry|[eat]');
    expect(opponent().item).toBe('Sitrus Berry');
    expect(opponent().itemRemoved).toBe(true);
    tracker.add('|-heal|p2a: Gyarados|75/100|[from] item: Sitrus Berry');
    expect(opponent().item).toBe('Sitrus Berry');
    expect(opponent().itemRemoved).toBe(true);

    // Knocking off an item also keeps its name greyed out.
    tracker.add('|-enditem|p2a: Gyarados|Focus Sash|[from] move: Knock Off|[of] p1a: Pikachu');
    expect(opponent().item).toBe('Focus Sash');
    expect(opponent().itemRemoved).toBe(true);

    // Acquiring another item clears the removed state, and using it up marks it again.
    tracker.add('|-item|p2a: Gyarados|Leftovers');
    expect(opponent().item).toBe('Leftovers');
    expect(opponent().itemRemoved).toBe(false);
    tracker.add('|-enditem|p2a: Gyarados|Leftovers');
    expect(opponent().item).toBe('Leftovers');
    expect(opponent().itemRemoved).toBe(true);

    tracker.add('|-item|p1a: Pikachu|Light Ball|[from] move: Trick');
    expect(self().item).toBe('Light Ball');
    expect(self().itemRemoved).toBe(false);
    tracker.add('|-enditem|p1a: Pikachu|Light Ball');
    expect(self().item).toBe('Light Ball');
    expect(self().itemRemoved).toBe(true);
  });

  it('does not leak unrevealed opponent fields for team-preview-only members', () => {
    const tracker = new BattleTracker({ player: 'p1' });
    tracker.add(
      [
        '|player|p1|Alice|1|',
        '|player|p2|Bob|2|',
        '|teamsize|p1|6',
        '|teamsize|p2|6',
        '|gametype|singles',
        '|gen|9',
        '|clearpoke',
        '|poke|p1|Pikachu, M|',
        '|poke|p2|Gyarados, M|',
        '|poke|p2|Dragonite, M|',
        '|teampreview',
      ].join('\n'),
    );
    const projection = tracker.getProjection();
    expect(projection.actives.opponent).toBeNull();
    expect(projection.remaining.opponent).toEqual(['Gyarados', 'Dragonite']);
    expect(projection.remaining.self).toEqual(['Pikachu']);
    expect(projection.timer).toBeNull();
    expect(projection.result).toBeNull();
  });

  it('canonicalizes regional form names such as Wooper Paldea to Wooper-Paldea', () => {
    const tracker = new BattleTracker({ player: 'p1' });
    tracker.add(
      [
        '|player|p1|Alice|1|',
        '|player|p2|Bob|2|',
        '|teamsize|p1|1|',
        '|teamsize|p2|1|',
        '|gametype|singles',
        '|gen|9',
        '|clearpoke',
        '|poke|p1|Wooper-Paldea, M|',
        '|poke|p2|Gyarados, M|',
        '|teampreview',
        '|start',
        '|switch|p1a: Wooper|Wooper Paldea, M|100/100',
        '|switch|p2a: Gyarados|Gyarados, M|100/100',
        '|turn|1',
        '|request|{"side":{"id":"p1","name":"Alice","pokemon":[{"ident":"p1: Wooper","details":"Wooper Paldea, M","condition":"100/100","moves":[],"active":true}]},"active":[{"moves":[]}]}',
      ].join('\n'),
    );
    const projection = tracker.getProjection();
    expect(projection.actives.self?.species).toBe('Wooper-Paldea');
    expect(projection.party.self.find((member) => member.active)?.species).toBe('Wooper-Paldea');
    expect(projection.remaining.self).toEqual(['Wooper-Paldea']);
  });

  it('projects nicknames from request idents and switch lines for active and party Pokemon', () => {
    const tracker = new BattleTracker({ player: 'p1' });
    tracker.add(
      [
        '|player|p1|Alice|1|',
        '|player|p2|Bob|2|',
        '|teamsize|p1|2|',
        '|teamsize|p2|2|',
        '|gametype|singles',
        '|gen|9',
        '|clearpoke',
        '|poke|p1|Pikachu, M|',
        '|poke|p1|Charizard, M|',
        '|poke|p2|Gyarados, M|',
        '|poke|p2|Dragonite, M|',
        '|teampreview',
        '|start|',
        '|switch|p1a: Sparky|Pikachu, M|100/100',
        '|switch|p2a: Gary|Gyarados, M|100/100',
        '|turn|1|',
        '|request|{"side":{"id":"p1","name":"Alice","pokemon":[{"ident":"p1: Sparky","details":"Pikachu, M","condition":"100/100","moves":[],"active":true},{"ident":"p1: Blaze","details":"Charizard, M","condition":"100/100","moves":[],"active":false}]},"active":[{"moves":[]}]}',
      ].join('\n'),
    );
    const projection = tracker.getProjection();
    expect(projection.actives.self?.nickname).toBe('Sparky');
    expect(projection.actives.opponent?.nickname).toBe('Gary');
    expect(projection.party.self.find((member) => member.species === 'Charizard')?.nickname).toBe(
      'Blaze',
    );
    expect(
      projection.party.opponent.find((member) => member.species === 'Gyarados')?.nickname,
    ).toBe('Gary');
  });

  it('projects the active Pokemon after switching when the request lists actives at party index', () => {
    const tracker = new BattleTracker({ player: 'p1' });
    tracker.add(
      [
        '|player|p1|Alice|1|',
        '|player|p2|Bob|2|',
        '|teamsize|p1|2|',
        '|teamsize|p2|1|',
        '|gametype|singles',
        '|gen|9',
        '|clearpoke',
        '|poke|p1|Pikachu, M|',
        '|poke|p1|Charizard, M|',
        '|poke|p2|Gyarados, M|',
        '|teampreview',
        '|start',
        '|switch|p1a: Pikachu|Pikachu, M|100/100',
        '|switch|p2a: Gyarados|Gyarados, M|100/100',
        '|turn|1',
        '|switch|p1a: Charizard|Charizard, M|100/100',
        '|request|{"side":{"id":"p1","name":"Alice","pokemon":[' +
          '{"ident":"p1: Pikachu","details":"Pikachu, M","condition":"100/100","moves":[],"active":false},' +
          '{"ident":"p1: Charizard","details":"Charizard, M","condition":"100/100","moves":[],"active":true}' +
          ']},"active":[{"moves":[{"move":"Flamethrower","id":"flamethrower","pp":20,"maxpp":20}]}]}',
      ].join('\n'),
    );
    const projection = tracker.getProjection();
    expect(projection.actives.self?.species).toBe('Charizard');
    const party = projection.party.self;
    expect(party.find((member) => member.species === 'Charizard')?.active).toBe(true);
    expect(party.find((member) => member.species === 'Pikachu')?.active).toBe(false);
  });

  it('keeps a Terastallized active Pokemon intact across a wait request after an opponent faints', () => {
    const tracker = new BattleTracker({ player: 'p2' });
    tracker.add(
      [
        '|player|p1|Arichiw|1|',
        '|player|p2|junegob|2|',
        '|teamsize|p1|2|',
        '|teamsize|p2|1|',
        '|gametype|singles',
        '|gen|9',
        '|clearpoke',
        '|poke|p1|Eiscue, M|',
        '|poke|p1|Vespiquen, F|',
        '|poke|p2|Flapple, F|',
        '|teampreview',
        '|start',
        '|switch|p1a: Eiscue|Eiscue, L90, M|100/100',
        '|switch|p2a: Flapple|Flapple, L88, F|266/266',
        '|turn|1',
        '|request|{"side":{"id":"p2","name":"junegob","pokemon":[{"ident":"p2: Flapple","details":"Flapple, L88, F","condition":"266/266","moves":["terablast"],"active":true,"teraType":"Fire","terastallized":""}],"active":[{"moves":[{"move":"Tera Blast","id":"terablast","pp":16,"maxpp":16}]}]}}',
        '|-terastallize|p2a: Flapple|Fire',
        '|move|p1a: Eiscue|Ice Spinner|p2a: Flapple',
        '|-resisted|p2a: Flapple',
        '|-damage|p2a: Flapple|228/266',
        '|move|p2a: Flapple|Tera Blast|p1a: Eiscue|[anim] Tera Blast Fire',
        '|-supereffective|p1a: Eiscue',
        '|-damage|p1a: Eiscue|0 fnt',
        '|faint|p1a: Eiscue',
        '|upkeep',
        // Current Showdown puts the Tera type in `terastallized` but not in `details`.
        '|request|{"wait":true,"side":{"name":"junegob","id":"p2","pokemon":[{"ident":"p2: Flapple","details":"Flapple, L88, F","condition":"228/266","moves":["terablast"],"active":true,"teraType":"Fire","terastallized":"Fire"}]}}',
      ].join('\n'),
    );
    const projection = tracker.getProjection();
    expect(projection.actives.self).toMatchObject({
      species: 'Flapple',
      hp: 228,
      hpMax: 266,
      hpMaxKnown: true,
      fainted: false,
      terastallized: true,
      teraType: 'Fire',
    });
    expect(projection.activeSlots.self[0]).toMatchObject({
      species: 'Flapple',
      hp: 228,
      fainted: false,
    });
    expect(projection.party.self.find((member) => member.species === 'Flapple')).toMatchObject({
      hp: 228,
      hpMax: 266,
      fainted: false,
    });
  });

  it('keeps a Terastallized active Pokemon intact across a Flip Turn forceSwitch request', () => {
    const tracker = new BattleTracker({ player: 'p1' });
    tracker.add(
      [
        '|player|p1|junegob|1|',
        '|player|p2|Frogcinder|2|',
        '|teamsize|p1|2|',
        '|teamsize|p2|1|',
        '|gametype|singles',
        '|gen|9|',
        '|clearpoke|',
        '|poke|p1|Qwilfish, F|',
        '|poke|p1|Primarina, F|',
        '|poke|p2|Whiscash, M|',
        '|teampreview|',
        '|start|',
        '|switch|p1a: Qwilfish|Qwilfish, L86, F|252/252',
        '|switch|p2a: Whiscash|Whiscash, L88, M|100/100',
        '|turn|7',
        '|request|{"side":{"id":"p1","name":"junegob","pokemon":[{"ident":"p1: Qwilfish","details":"Qwilfish, L86, F","condition":"252/252","moves":["flipturn"],"active":true,"teraType":"Grass","terastallized":""}],"active":[{"moves":[{"move":"Flip Turn","id":"flipturn","pp":32,"maxpp":32}]}]}}',
        '|-terastallize|p1a: Qwilfish|Grass',
        '|move|p1a: Qwilfish|Toxic|p2a: Whiscash',
        '|-status|p2a: Whiscash|tox',
        '|turn|8',
        '|request|{"side":{"id":"p1","name":"junegob","pokemon":[{"ident":"p1: Qwilfish","details":"Qwilfish, L86, F","condition":"252/252","moves":["flipturn"],"active":true,"teraType":"Grass","terastallized":"Grass"}],"active":[{"moves":[{"move":"Flip Turn","id":"flipturn","pp":32,"maxpp":32}]}]}}',
        '|move|p1a: Qwilfish|Flip Turn|p2a: Whiscash',
        '|-damage|p2a: Whiscash|71/100 tox',
        '|request|{"forceSwitch":[true],"side":{"name":"junegob","id":"p1","pokemon":[{"ident":"p1: Qwilfish","details":"Qwilfish, L86, F","condition":"252/252","moves":["flipturn"],"active":true,"teraType":"Grass","terastallized":"Grass"}]}}',
      ].join('\n'),
    );
    const projection = tracker.getProjection();
    expect(projection.actives.self).toMatchObject({
      species: 'Qwilfish',
      hp: 252,
      hpMax: 252,
      fainted: false,
      terastallized: true,
      teraType: 'Grass',
    });
    expect(projection.activeSlots.self[0]).toMatchObject({
      species: 'Qwilfish',
      hp: 252,
      fainted: false,
    });
    expect(projection.party.self.find((member) => member.species === 'Qwilfish')).toMatchObject({
      hp: 252,
      hpMax: 252,
      fainted: false,
    });
  });

  it('projects own request moves, stats, ability, item, and Tera details for own-Pokemon views', () => {
    const tracker = new BattleTracker({ player: 'p1' });
    tracker.add(
      [
        '|player|p1|Alice|1|',
        '|player|p2|Bob|2|',
        '|teamsize|p1|1|',
        '|teamsize|p2|1|',
        '|gametype|singles|',
        '|gen|9|',
        '|clearpoke|',
        '|poke|p1|Pikachu, M|',
        '|poke|p2|Gyarados, M|',
        '|teampreview|',
        '|start|',
        '|switch|p1a: Sparky|Pikachu, L80, M|135/160',
        '|switch|p2a: Gyarados|Gyarados, M|100/100',
        '|turn|1',
        '|request|{"rqid":1,"side":{"id":"p1","name":"Alice","pokemon":[{"ident":"p1: Sparky","details":"Pikachu, L80, M","condition":"135/160","stats":{"atk":103,"def":116,"spa":199,"spd":137,"spe":306},"moves":["thunderbolt","surf","quickattack","protect"],"ability":"static","baseAbility":"static","item":"lightball","teraType":"Electric","terastallized":"","active":true}]},"active":[{"moves":[{"move":"Thunderbolt","id":"thunderbolt","pp":15,"maxpp":15}]}]}',
      ].join('\n'),
    );
    expect(tracker.getProjection().ownTeam).toEqual([
      {
        species: 'Pikachu',
        nickname: 'Sparky',
        level: 80,
        ability: 'Static',
        item: 'Light Ball',
        teraType: 'Electric',
        stats: { hp: 160, atk: 103, def: 116, spa: 199, spd: 137, spe: 306 },
        moves: ['thunderbolt', 'surf', 'quickattack', 'protect'],
      },
    ]);
  });

  it('excludes fainted own members from the remaining list when ownTeam is supplied', () => {
    const ownTeam = [
      { name: 'Pikachu', species: 'Pikachu' },
      { name: 'Charizard', species: 'Charizard' },
    ];
    const tracker = new BattleTracker({ player: 'p1', ownTeam: ownTeam as never });
    tracker.add(
      [
        '|player|p1|Alice|1|',
        '|player|p2|Bob|2|',
        '|teamsize|p1|2',
        '|teamsize|p2|1',
        '|gametype|singles',
        '|gen|9',
        '|start',
        '|switch|p1a: Pikachu|Pikachu, M|100/100',
        '|switch|p2a: Gyarados|Gyarados, M|100/100',
        '|turn|1',
        '|-damage|p1a: Pikachu|0 fnt',
        '|faint|p1a: Pikachu',
      ].join('\n'),
    );
    const remaining = tracker.getProjection().remaining.self;
    expect(remaining).toContain('Charizard');
    expect(remaining).not.toContain('Pikachu');
  });

  it('projects shiny flags for active and remaining Pok\u00e9mon from revealed details', () => {
    const tracker = new BattleTracker({ player: 'p1' });
    tracker.add(
      [
        '|player|p1|Alice|1|',
        '|player|p2|Bob|2|',
        '|teamsize|p1|2',
        '|teamsize|p2|2',
        '|gametype|singles',
        '|gen|9',
        '|clearpoke',
        '|poke|p1|Pikachu, M, shiny|',
        '|poke|p1|Charizard, M|',
        '|poke|p2|Gyarados, M, shiny|',
        '|poke|p2|Dragonite, M|',
        '|teampreview',
        '|start',
        '|switch|p1a: Pikachu|Pikachu, L50, M, shiny|100/100',
        '|switch|p2a: Gyarados|Gyarados, L50, M, shiny|100/100',
        '|turn|1',
      ].join('\n'),
    );
    const projection = tracker.getProjection();
    expect(projection.actives.self?.shiny).toBe(true);
    expect(projection.actives.opponent?.shiny).toBe(true);
    expect(projection.remaining.self).toEqual(['Pikachu', 'Charizard']);
    expect(projection.remainingShiny.self).toEqual([true, false]);
    expect(projection.remaining.opponent).toEqual(['Gyarados', 'Dragonite']);
    expect(projection.remainingShiny.opponent).toEqual([true, false]);
  });

  it('projects bench party HP and status from own requests and revealed opponent events only', () => {
    const tracker = new BattleTracker({ player: 'p1' });
    tracker.add(
      [
        '|player|p1|Alice|1|',
        '|player|p2|Bob|2|',
        '|teamsize|p1|2',
        '|teamsize|p2|2',
        '|gametype|singles',
        '|gen|9',
        '|clearpoke',
        '|poke|p1|Pikachu, M|',
        '|poke|p1|Charizard, M|',
        '|poke|p2|Gyarados, M|',
        '|poke|p2|Dragonite, M|',
        '|teampreview',
        '|start',
        '|switch|p1a: Pikachu|Pikachu, M|100/100',
        '|switch|p2a: Gyarados|Gyarados, M|100/100',
        '|turn|1',
        '|request|{"side":{"id":"p1","name":"Alice","pokemon":[{"ident":"p1: Pikachu","details":"Pikachu, M","condition":"100/100","moves":[],"active":true},{"ident":"p1: Charizard","details":"Charizard, M","condition":"75/100 par","moves":[],"active":false}]},"active":[{"moves":[{"move":"Thunderbolt","id":"thunderbolt","pp":15,"maxpp":15}]}]}',
        '|-damage|p2a: Gyarados|60/100',
        '|-status|p2a: Gyarados|brn',
        '|switch|p2a: Dragonite|Dragonite, M|100/100',
      ].join('\n'),
    );
    const party = tracker.getProjection().party;
    const ownCharizard = party.self.find((member) => member.species === 'Charizard')!;
    expect(ownCharizard.active).toBe(false);
    expect(ownCharizard.healthKnown).toBe(true);
    expect(ownCharizard.hp).toBe(75);
    expect(ownCharizard.hpMax).toBe(100);
    expect(ownCharizard.hpMaxKnown).toBe(true);
    expect(ownCharizard.hpPercent).toBe(75);
    expect(ownCharizard.status).toBe('par');
    expect(ownCharizard.fainted).toBe(false);

    const opponentGyarados = party.opponent.find((member) => member.species === 'Gyarados')!;
    expect(opponentGyarados.active).toBe(false);
    expect(opponentGyarados.healthKnown).toBe(true);
    expect(opponentGyarados.hp).toBe(60);
    expect(opponentGyarados.hpMax).toBe(100);
    expect(opponentGyarados.hpMaxKnown).toBe(false);
    expect(opponentGyarados.hpPercent).toBe(60);
    expect(opponentGyarados.status).toBe('brn');

    const opponentDragonite = party.opponent.find((member) => member.species === 'Dragonite')!;
    expect(opponentDragonite.active).toBe(true);
    expect(opponentDragonite.healthKnown).toBe(true);
    expect(opponentDragonite.hp).toBe(100);

    const previewOnly = tracker
      .getProjection()
      .party.opponent.filter(
        (member) => member.species !== 'Gyarados' && member.species !== 'Dragonite',
      );
    expect(previewOnly).toEqual([]);
  });

  it('keeps an opponent active Pokémon visible after a volatile form change', () => {
    const tracker = new BattleTracker({ player: 'p1' });
    tracker.add(
      [
        '|player|p1|Alice|1|',
        '|player|p2|Bob|2|',
        '|teamsize|p1|2',
        '|teamsize|p2|2',
        '|gametype|doubles',
        '|gen|9',
        '|clearpoke',
        '|poke|p1|Pikachu, L80, M|',
        '|poke|p1|Charizard, L80, M|',
        '|poke|p2|Minior, L80|',
        '|poke|p2|Floatzel, L86, M|',
        '|start',
        '|switch|p1a: Pikachu|Pikachu, L80, M|100/100',
        '|switch|p1b: Charizard|Charizard, L80, M|100/100',
        '|switch|p2a: Minior|Minior, L80|100/100',
        '|switch|p2b: Floatzel|Floatzel, L86, M|100/100',
        '|turn|1',
        '|-formechange|p2a: Minior|Minior-Meteor||[from] ability: Shields Down',
      ].join('\n'),
    );
    const projection = tracker.getProjection();
    expect(projection.activeSlots.opponent.map((pokemon) => pokemon?.species)).toEqual([
      'Minior-Meteor',
      'Floatzel',
    ]);
    expect(projection.actives.opponent?.species).toBe('Minior-Meteor');
    const minior = projection.party.opponent.find((member) => member.species === 'Minior-Meteor');
    expect(minior).toMatchObject({ active: true });
    expect(projection.party.opponent.some((member) => member.species === 'Minior')).toBe(false);
  });

  it('keeps unrevealed opponent bench health and status hidden', () => {
    const tracker = new BattleTracker({ player: 'p1' });
    tracker.add(
      [
        '|player|p1|Alice|1|',
        '|player|p2|Bob|2|',
        '|teamsize|p1|2',
        '|teamsize|p2|2',
        '|gametype|singles',
        '|gen|9',
        '|clearpoke',
        '|poke|p1|Pikachu, M|',
        '|poke|p2|Gyarados, M|',
        '|poke|p2|Dragonite, M|',
        '|teampreview',
        '|start',
        '|switch|p1a: Pikachu|Pikachu, M|100/100',
        '|switch|p2a: Gyarados|Gyarados, M|100/100',
        '|turn|1',
      ].join('\n'),
    );
    const dragonite = tracker
      .getProjection()
      .party.opponent.find((member) => member.species === 'Dragonite')!;
    expect(dragonite.healthKnown).toBe(false);
    expect(dragonite.hp).toBeNull();
    expect(dragonite.hpMax).toBeNull();
    expect(dragonite.hpPercent).toBeNull();
    expect(dragonite.status).toBeNull();
  });

  it('distinguishes exact own request max HP from percentage-placeholder public HP', () => {
    const tracker = new BattleTracker({ player: 'p1' });
    tracker.add(
      [
        '|player|p1|Alice|1|',
        '|player|p2|Bob|2|',
        '|teamsize|p1|2',
        '|teamsize|p2|2',
        '|gametype|singles',
        '|gen|9',
        '|clearpoke',
        '|poke|p1|Pikachu, M|',
        '|poke|p2|Gyarados, M|',
        '|teampreview',
        '|start',
        '|switch|p1a: Pikachu|Pikachu, M|100/100',
        '|switch|p2a: Gyarados|Gyarados, M|100/100',
        '|turn|1',
        '|request|{"side":{"id":"p1","name":"Alice","pokemon":[{"ident":"p1: Pikachu","details":"Pikachu, M","condition":"135/160","moves":[],"active":true}]},"active":[{"moves":[]}]}',
        '|-damage|p2a: Gyarados|60/100',
      ].join('\n'),
    );
    const projection = tracker.getProjection();
    expect(projection.actives.self).toMatchObject({
      hp: 135,
      hpMax: 160,
      hpMaxKnown: true,
      hpPercent: 84,
    });
    expect(projection.party.self[0]).toMatchObject({
      hp: 135,
      hpMax: 160,
      hpMaxKnown: true,
    });
    expect(projection.actives.opponent).toMatchObject({
      hp: 60,
      hpMax: 100,
      hpMaxKnown: false,
      hpPercent: 60,
    });
    expect(projection.party.opponent[0]).toMatchObject({
      hp: 60,
      hpMax: 100,
      hpMaxKnown: false,
    });

    // A non-/100 denominator is an actual total (for example exact HP reporting).
    tracker.add('|-damage|p2a: Gyarados|200/432');
    expect(tracker.getProjection().actives.opponent).toMatchObject({
      hp: 200,
      hpMax: 432,
      hpMaxKnown: true,
      hpPercent: 46,
    });
  });

  it('records the battle result from win and tie messages', () => {
    const tracker = new BattleTracker({ player: 'p1' });
    tracker.add('|player|p1|Alice|1|\n|player|p2|Bob|2|\n|win|Bob');
    expect(tracker.getProjection().result).toBe('loss');

    const tie = new BattleTracker({ player: 'p1' });
    tie.add('|player|p1|Alice|1|\n|player|p2|Bob|2|\n|tie');
    expect(tie.getProjection().result).toBe('tie');
  });
});
