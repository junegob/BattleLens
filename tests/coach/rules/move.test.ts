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
      'The opposing Gyarados used Waterfall on your Pikachu; it dealt damage to your Pikachu.',
    );
    expect(card.summary).not.toMatch(/\d/);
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
