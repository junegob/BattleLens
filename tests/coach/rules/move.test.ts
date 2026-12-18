import { describe, expect, it } from 'vitest';

import { replayFixture, countRuleFirings } from '../../../coach/src/replay';
import { basicBattle, withLeads } from '../fixtures/logs';

function cardsByTitle(log: string, title: string) {
  return replayFixture(log).cards.filter((card) => card.title === title);
}

describe('move rule family', () => {
  it('presents move metadata, effectiveness, and observable damage outcome (FR-017)', () => {
    const log = basicBattle(
      '|move|p2a: Gyarados|Waterfall|p1a: Pikachu\n|-damage|p1a: Pikachu|50/100',
    );
    const result = replayFixture(log);
    const card = result.cards.find((c) => c.category === 'move')!;
    expect(card).toBeDefined();
    expect(card.title).toBe('Waterfall');
    expect(card.summary).toBe(
      'The opposing Gyarados used Waterfall on your Pikachu; it dealt damage.',
    );
    expect(card.summary).not.toMatch(/\d/);

    const playerCard = replayFixture(
      basicBattle('|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados\n|-damage|p2a: Gyarados|60/100'),
    ).cards.find((entry) => entry.category === 'move')!;
    expect(playerCard.summary).toBe(
      'Your Pikachu used Thunderbolt on the opposing Gyarados; it dealt damage.',
    );
    expect(playerCard.summary).not.toMatch(/\d/);
    expect(card.side).toBe('opponent');
    const detailByLabel = Object.fromEntries(card.detail.map((d) => [d.label, d.value]));
    expect(detailByLabel.Type).toBe('Water');
    expect(detailByLabel.Category).toBe('Physical');
    expect(detailByLabel.Power).toBe('80');
    expect(detailByLabel.Accuracy).toBe('100%');
    expect(detailByLabel.Priority).toBe('0');
    expect(detailByLabel.Target).toBe('One target');
    expect(detailByLabel['Type effectiveness']).toBe('Neutral (1×)');
    expect(detailByLabel.Damage).toBe('50% of max HP (50/100 HP)');
    expect(detailByLabel['HP after']).toBe('50/100 (50%)');
    expect(
      card.claims.some((c) => c.groundedIn === 'server' && /used Waterfall/.test(c.text)),
    ).toBe(true);
    expect(
      card.claims.some(
        (c) =>
          c.groundedIn === 'server' && /dealt damage/.test(c.text) && /50%/.test(c.detail ?? ''),
      ),
    ).toBe(true);
    expect(
      card.claims.some((c) => c.groundedIn === 'dex' && /Water-type Physical/.test(c.text)),
    ).toBe(true);
    expect(card.references.map((r) => r.entryId)).toEqual(
      expect.arrayContaining(['move:waterfall', 'type:water']),
    );
    expect(card.inferred).toBe(false);
    expect(card.rawMessage).toBeNull();
    void countRuleFirings(result.firings);
  });

  it('reports super-effective, resisted, and critical-hit outcomes', () => {
    const log = basicBattle(
      [
        '|move|p2a: Gyarados|Earthquake|p1a: Pikachu',
        '|-supereffective|p1a: Pikachu',
        '|-crit|p1a: Pikachu',
        '|-damage|p1a: Pikachu|30/100',
      ].join('\n'),
    );
    const card = cardsByTitle(log, 'Earthquake')[0]!;
    expect(card.summary).toContain('it was super effective');
    expect(card.summary).toContain('it was a critical hit');
    expect(card.detail.some((d) => d.label === 'Critical hit' && d.value === 'Yes')).toBe(true);
    expect(
      card.detail.some(
        (d) => d.label.startsWith('Effectiveness vs') && /Super effective/.test(d.value),
      ),
    ).toBe(true);
    expect(
      card.claims.some((c) => c.groundedIn === 'server' && /super effective/.test(c.text)),
    ).toBe(true);
    expect(card.references.some((r) => r.entryId === 'term:criticalhit')).toBe(true);
  });

  it('reports move-inflicted status, boosts, and healing on the move card', () => {
    const statusLog = basicBattle(
      '|move|p2a: Gyarados|Thunder Wave|p1a: Pikachu\n|-status|p1a: Pikachu|par|[from] move: Thunder Wave',
    );
    const statusResult = replayFixture(statusLog);
    const statusCard = statusResult.cards.find((c) => c.category === 'move')!;
    expect(statusCard.summary).toContain('it paralyzed your Pikachu');
    expect(statusCard.detail.some((d) => d.label === 'Status' && d.value === 'Paralysis')).toBe(
      true,
    );
    expect(statusCard.references.some((r) => r.entryId === 'status:par')).toBe(true);
    expect(statusResult.cards.some((c) => c.category === 'status' && c.title === 'Paralysis')).toBe(
      false,
    );

    const boostLog = basicBattle(
      '|move|p2a: Gyarados|Dragon Dance|p2a: Gyarados\n|-boost|p2a: Gyarados|atk|1\n|-boost|p2a: Gyarados|spe|1',
    );
    const boostCard = cardsByTitle(boostLog, 'Dragon Dance')[0]!;
    expect(boostCard.summary).toContain('it raised its Attack by one stage');
    expect(boostCard.summary).toContain('it raised its Speed by one stage');
    expect(boostCard.detail.some((d) => d.label === 'New stage' && d.value === '+1')).toBe(true);
    expect(boostCard.detail.some((d) => d.kind === 'formula' && /Attack/.test(d.label))).toBe(true);
    expect(boostCard.references.some((r) => r.entryId === 'boost:atk')).toBe(true);

    const drainLog = withLeads(
      ['|switch|p1a: Pikachu|Pikachu, M|100/100', '|switch|p2a: Gyarados|Gyarados, M|76/100'],
      '|move|p2a: Gyarados|Bitter Blade|p1a: Pikachu\n|-damage|p1a: Pikachu|50/100\n|-heal|p2a: Gyarados|100/100|[from] drain|[of] p1a: Pikachu',
    );
    const drainCard = cardsByTitle(drainLog, 'Bitter Blade')[0]!;
    expect(drainCard.summary).toContain('it dealt damage');
    expect(drainCard.summary).toContain(
      'the opposing Gyarados restored HP by draining your Pikachu',
    );
    expect(drainCard.detail.some((d) => d.label === 'Healing' && /24%/.test(d.value))).toBe(true);
  });

  it('marks summed multi-hit totals as inferred with numeric detail only in detail/claims (FR-024)', () => {
    const log = basicBattle(
      [
        '|move|p2a: Gyarados|Dual Wingbeat|p1a: Pikachu',
        '|-damage|p1a: Pikachu|75/100',
        '|-damage|p1a: Pikachu|50/100',
        '|-hitcount|p1a: Pikachu|2',
      ].join('\n'),
    );
    const card = cardsByTitle(log, 'Dual Wingbeat')[0]!;
    expect(card.summary).toContain('it hit two times');
    expect(card.summary).not.toMatch(/\d/);
    expect(card.inferred).toBe(true);
    const inferred = card.claims.filter((c) => c.groundedIn === 'inferred');
    expect(inferred.length).toBeGreaterThan(0);
    expect(inferred[0]!.detail).toContain('summed from server-reported');
    expect(card.detail.some((d) => d.label === 'Hit count' && d.value === '2')).toBe(true);
    expect(card.detail.some((d) => d.label === 'Total damage' && d.value === '50%')).toBe(true);
    expect(card.claims.some((c) => c.groundedIn === 'server' && /hit count/i.test(c.text))).toBe(
      true,
    );
    for (const claim of card.claims) expect(claim.text).not.toMatch(/\d/);
  });

  it('names the specific server-reported failure causes (FR-018)', () => {
    const immuneLog = withLeads(
      [
        '|switch|p1a: Gholdengo|Gholdengo|100/100',
        '|switch|p2a: Scream Tail|Scream Tail, M|100/100',
      ],
      '|move|p2a: Scream Tail|Encore|p1a: Gholdengo\n|-immune|p1a: Gholdengo|[from] ability: Good as Gold',
    );
    const immuneResult = replayFixture(immuneLog);
    const immuneCard = immuneResult.cards.find((c) => c.category === 'move')!;
    expect(immuneCard.title).toBe('Encore');
    expect(immuneCard.summary).toContain('it had no effect because of Good as Gold');
    expect(immuneCard.detail.some((d) => d.label === 'Cause' && d.value === 'Good as Gold')).toBe(
      true,
    );
    expect(immuneCard.references.some((r) => r.entryId === 'ability:goodasgold')).toBe(true);
    expect(
      immuneResult.cards.some((c) => c.category === 'ability' && c.title === 'Good as Gold'),
    ).toBe(true);
    expect(countRuleFirings(immuneResult.firings)['move.immune']).toBe(1);

    const missLog = basicBattle(
      '|move|p2a: Gyarados|Aqua Tail|p1a: Pikachu|[miss]\n|-miss|p2a: Gyarados|p1a: Pikachu',
    );
    const missCard = cardsByTitle(missLog, 'Aqua Tail')[0]!;
    expect(missCard.summary).toContain('it missed');
    expect(missCard.detail.some((d) => d.label === 'Result' && d.value === 'Missed')).toBe(true);

    const protectLog = basicBattle(
      '|move|p2a: Gyarados|Waterfall|p1a: Pikachu\n|-activate|p1a: Pikachu|move: Protect',
    );
    const protectCard = cardsByTitle(protectLog, 'Waterfall')[0]!;
    expect(protectCard.summary).toContain('your Pikachu was protected by Protect');
    expect(
      protectCard.detail.some((d) => d.label === 'Result' && d.value === 'Blocked by Protect'),
    ).toBe(true);

    const failLog = basicBattle('|move|p2a: Gyarados|Protect|p2a: Gyarados\n|-fail|p2a: Gyarados');
    const failCard = cardsByTitle(failLog, 'Protect')[0]!;
    expect(failCard.summary).toContain('the move failed');
    expect(failCard.detail.some((d) => d.label === 'Result' && d.value === 'Failed')).toBe(true);

    const cantLog = basicBattle('|cant|p1a: Pikachu|par');
    const cantResult = replayFixture(cantLog);
    const cantCard = cantResult.cards.find((c) => c.title === 'Paralysis')!;
    expect(cantCard.summary).toBe('Your Pikachu is fully paralyzed and could not move.');
    expect(cantCard.detail.some((d) => d.label === 'Reason' && d.value === 'Paralysis')).toBe(true);
    expect(cantCard.references.some((r) => r.entryId === 'status:par')).toBe(true);
    expect(countRuleFirings(cantResult.firings)['move.fail']).toBe(1);
  });

  it('explains an accidental no-choice flinch and a timed-out action (FR-012)', () => {
    const flinch = replayFixture(basicBattle('|cant|p2a: Gyarados|flinch'));
    const flinchCard = flinch.cards.find((c) => c.summary.includes('flinched'))!;
    expect(flinchCard).toBeDefined();
    expect(flinchCard.summary).toContain('The opposing Gyarados flinched and could not move.');
    expect(flinchCard.detail.some((d) => d.label === 'Reason' && d.value === 'Flinch')).toBe(true);

    const timeout = replayFixture(basicBattle('|cant|p1a: Pikachu|Time out?'));
    const timeoutCard = timeout.cards.find((c) => c.title === 'Time out')!;
    expect(timeoutCard).toBeDefined();
    expect(timeoutCard.category).toBe('turn');
    expect(timeoutCard.summary).toContain('action timed out');
    expect(timeoutCard.detail.some((d) => d.label === 'Reason' && /time/i.test(d.value))).toBe(
      true,
    );
  });

  it('uses the move current type and target typing for accuracy (Weather Ball, Ivy Cudgel, Protean)', () => {
    const weatherBall = replayFixture(
      basicBattle(
        [
          '|-weather|SunnyDay',
          '|move|p1a: Pikachu|Weather Ball|p2a: Gyarados',
          '|-resisted|p2a: Gyarados',
          '|-damage|p2a: Gyarados|70/100',
        ].join('\n'),
      ),
    );
    const weatherCard = weatherBall.cards.find((c) => c.category === 'move')!;
    const weatherDetail = Object.fromEntries(weatherCard.detail.map((d) => [d.label, d.value]));
    expect(weatherDetail.Type).toBe('Fire');
    expect(weatherDetail['Type effectiveness']).toBe('Not very effective (0.5×)');
    expect(weatherCard.summary).toContain('it was not very effective');
    expect(
      weatherCard.claims.some(
        (c) => c.groundedIn === 'dex' && /Fire-type Special move/.test(c.text),
      ),
    ).toBe(true);
    expect(
      weatherCard.claims.some(
        (c) =>
          c.groundedIn === 'dex' &&
          /not very effective against the opposing Gyarados's Water\/Flying typing/.test(c.text),
      ),
    ).toBe(true);

    const ivy = replayFixture(
      withLeads(
        [
          '|switch|p1a: Ogerpon|Ogerpon-Hearthflame, F|100/100',
          '|switch|p2a: Gyarados|Gyarados, M|100/100',
        ],
        [
          '|move|p1a: Ogerpon|Ivy Cudgel|p2a: Gyarados|[anim] Ivy Cudgel Fire',
          '|-resisted|p2a: Gyarados',
          '|-damage|p2a: Gyarados|80/100',
        ].join('\n'),
      ),
    );
    const ivyCard = ivy.cards.find((c) => c.category === 'move')!;
    expect(Object.fromEntries(ivyCard.detail.map((d) => [d.label, d.value])).Type).toBe('Fire');
    expect(ivyCard.claims.some((c) => /Fire-type Physical move/.test(c.text))).toBe(true);

    const protean = replayFixture(
      withLeads(
        ['|switch|p1a: Pikachu|Pikachu, M|100/100', '|switch|p2a: Sly|Greninja, M|100/100'],
        [
          '|-start|p2a: Sly|typechange|Poison|[from] ability: Protean',
          '|move|p1a: Pikachu|Play Rough|p2a: Sly',
          '|-resisted|p2a: Sly',
          '|-damage|p2a: Sly|70/100',
        ].join('\n'),
      ),
    );
    const proteanCard = protean.cards.find((c) => c.category === 'move')!;
    expect(
      Object.fromEntries(proteanCard.detail.map((d) => [d.label, d.value]))['Type effectiveness'],
    ).toBe('Not very effective (0.5×)');
    expect(
      proteanCard.claims.some(
        (c) =>
          c.groundedIn === 'dex' &&
          /not very effective against the opposing Greninja's Poison typing/.test(c.text),
      ),
    ).toBe(true);
  });

  it('does not mislabel delayed Future Sight damage as an end-of-turn effect', () => {
    const log = withLeads(
      ['|switch|p1a: Pikachu|Pikachu, M|100/100', '|switch|p2a: Gyarados|Gyarados, M|100/100'],
      [
        '|move|p2a: Gyarados|Future Sight|p1a: Pikachu',
        '|-start|p2a: Gyarados|move: Future Sight',
        '|upkeep',
        '|turn|2',
        '|move|p1a: Pikachu|Splash|p1a: Pikachu',
        '|upkeep',
        '|turn|3',
        '|move|p2a: Gyarados|Splash|p2a: Gyarados',
        '|-end|p1a: Pikachu|move: Future Sight',
        '|-resisted|p1a: Pikachu',
        '|-damage|p1a: Pikachu|35/100',
        '|upkeep',
      ].join('\n'),
    );
    const result = replayFixture(log);
    const delayed = result.cards.find(
      (c) => c.category === 'move' && c.title === 'Future Sight' && c.turn === 3,
    )!;
    expect(delayed).toBeDefined();
    expect(delayed.summary).toContain('Future Sight struck your Pikachu');
    expect(delayed.summary).toContain('it was not very effective');
    expect(delayed.summary).toContain('it dealt damage');
    expect(delayed.summary).not.toContain('it dealt damage to');
    expect(delayed.claims.every((c) => !/end of the turn/i.test(c.text))).toBe(true);
    expect(
      result.cards.some(
        (c) =>
          /end-of-turn effect/i.test(c.summary) ||
          /end of the turn/i.test(c.claims.map((x) => x.text).join(' ')),
      ),
    ).toBe(false);
    expect(result.cards.some((c) => c.category === 'generic')).toBe(false);
  });

  it('describes Disguise form changes and self-inflicted form-change damage accurately', () => {
    const log = withLeads(
      ['|switch|p1a: Pikachu|Pikachu, M|100/100', '|switch|p2a: Mimikyu|Mimikyu, M|100/100'],
      [
        '|move|p1a: Pikachu|Triple Axel|p2a: Mimikyu',
        '|-activate|p2a: Mimikyu|ability: Disguise',
        '|-damage|p2a: Mimikyu|100/100',
        '|detailschange|p2a: Mimikyu|Mimikyu-Busted, M',
        '|-damage|p2a: Mimikyu|88/100|[from] pokemon: Mimikyu-Busted',
        '|-damage|p2a: Mimikyu|70/100',
        '|-hitcount|p2a: Mimikyu|3',
      ].join('\n'),
    );
    const card = replayFixture(log).cards.find((c) => c.category === 'move')!;
    expect(card.summary).toContain('the opposing Mimikyu changed form to Mimikyu-Busted');
    expect(card.summary).not.toContain('Mimikyu-Busted changed form');
    expect(card.summary).toContain("the opposing Mimikyu-Busted's form change cost it HP");
    expect(card.summary).not.toContain('pokemon:');
    expect(card.claims.some((c) => /form change into Mimikyu-Busted/.test(c.text))).toBe(true);
  });

  it('uses server-reported effectiveness when the type chart alone differs and ignores fixed damage', () => {
    const teraShell = replayFixture(
      basicBattle(
        [
          '|move|p1a: Pikachu|Volt Switch|p2a: Gyarados',
          '|-activate|p2a: Gyarados|ability: Tera Shell',
          '|-resisted|p2a: Gyarados',
          '|-damage|p2a: Gyarados|80/100',
        ].join('\n'),
      ),
    );
    const resisted = teraShell.cards.find((c) => c.category === 'move')!;
    expect(resisted.summary).toContain('it was not very effective');
    expect(
      resisted.detail.some(
        (d) => d.label.startsWith('Effectiveness vs') && /server-reported/i.test(d.value),
      ),
    ).toBe(true);
    expect(resisted.claims.some((c) => /Multiplier: 1×/.test(c.detail ?? ''))).toBe(false);

    const seismic = replayFixture(
      basicBattle(
        ['|move|p2a: Gyarados|Seismic Toss|p1a: Pikachu', '|-damage|p1a: Pikachu|50/100'].join(
          '\n',
        ),
      ),
    );
    const fixed = seismic.cards.find((c) => c.category === 'move')!;
    const fixedDetail = Object.fromEntries(fixed.detail.map((d) => [d.label, d.value]));
    expect(fixedDetail['Type effectiveness']).toBe('Ignored (fixed-damage move)');
    expect(fixed.claims.some((c) => /ignores type effectiveness/.test(c.text))).toBe(true);
    expect(fixed.claims.some((c) => /On the type chart/.test(c.text))).toBe(false);
  });

  it('does not invent a type-immunity cause when the server reports immunity without one', () => {
    const log = basicBattle('|move|p1a: Pikachu|Drain Punch|p2a: Gyarados\n|-immune|p2a: Gyarados');
    const card = replayFixture(log).cards.find((c) => c.category === 'move')!;
    expect(
      card.detail.some((d) => d.label === 'Cause' && d.value === 'Not stated by the server'),
    ).toBe(true);
  });

  it('handles a synthetic Terastallization fixture without breaking (Gen 9 Monotype bans Tera)', () => {
    const log = basicBattle(
      [
        '|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados',
        '|-terastallize|p1a: Pikachu|Electric',
        '|-supereffective|p2a: Gyarados',
        '|-damage|p2a: Gyarados|40/100',
      ].join('\n'),
    );
    const result = replayFixture(log);
    const teraCard = result.cards.find((c) => c.title === 'Terastallized')!;
    expect(teraCard).toBeDefined();
    expect(teraCard.summary).toBe('Your Pikachu Terastallized into the Electric type.');
    expect(teraCard.references.map((r) => r.entryId)).toEqual(
      expect.arrayContaining(['term:tera', 'type:electric']),
    );
    const moveCard = result.cards.find((c) => c.category === 'move' && c.title === 'Thunderbolt')!;
    expect(moveCard.summary).toContain('Terastallized into the Electric type');
    expect(result.battle.actives.self?.terastallized).toBe(true);
    expect(result.battle.actives.self?.teraType).toBe('Electric');
  });
});
