import { describe, expect, it } from 'vitest';

import {
  extractAdvertisedFormatIds,
  isFormatAdvertised,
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
        '|switch|p1a: Pikachu|Pikachu, L50, M|100/100',
        '|switch|p2a: Gyarados|Gyarados, L50, M|100/100',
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

  it('records the battle result from win and tie messages', () => {
    const tracker = new BattleTracker({ player: 'p1' });
    tracker.add('|player|p1|Alice|1|\n|player|p2|Bob|2|\n|win|Bob');
    expect(tracker.getProjection().result).toBe('loss');

    const tie = new BattleTracker({ player: 'p1' });
    tie.add('|player|p1|Alice|1|\n|player|p2|Bob|2|\n|tie');
    expect(tie.getProjection().result).toBe('tie');
  });
});
