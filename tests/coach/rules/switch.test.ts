import { describe, expect, it } from 'vitest';

import { countRuleFirings, replayFixture } from '../../../coach/src/replay';
import { basicBattle, withLeads } from '../fixtures/logs';

describe('switch rule family', () => {
  it('explains a switch-in and its visible consequences in server order (FR-022)', () => {
    const log = withLeads(
      ['|switch|p1a: Pikachu|Pikachu, M|100/100', '|switch|p2a: Pikachu|Pikachu, M|100/100'],
      [
        '|switch|p2a: Gyarados|Gyarados, M|100/100',
        '|-damage|p2a: Gyarados|88/100|[from] Stealth Rock',
        '|-ability|p2a: Gyarados|Intimidate|boost',
        '|-unboost|p1a: Pikachu|atk|1',
      ].join('\n'),
    );
    const result = replayFixture(log);
    const switchCard = result.cards.find(
      (c) =>
        c.category === 'switch' && c.title.includes('Gyarados') && c.title.includes('switched in'),
    )!;
    expect(switchCard).toBeDefined();
    expect(switchCard.side).toBe('opponent');
    expect(switchCard.summary).toBe(
      'The opposing Gyarados switched in; the opposing Gyarados took damage from Stealth Rock on entry; ' +
        "the opposing Gyarados's Intimidate activated; your Pikachu's Attack fell by one stage.",
    );
    expect(
      switchCard.detail.some((d) => d.label === 'Entry damage' && d.value === '-12% (88/100 HP)'),
    ).toBe(true);
    expect(switchCard.detail.some((d) => d.label === 'Cause' && d.value === 'Stealth Rock')).toBe(
      true,
    );
    expect(switchCard.references.map((r) => r.entryId)).toEqual(
      expect.arrayContaining(['species:gyarados', 'hazard:stealthrock', 'ability:intimidate']),
    );
    expect(countRuleFirings(result.firings)['switch.in']).toBeGreaterThanOrEqual(2);
  });

  it('explains drag-in and Illusion replacement', () => {
    const drag = replayFixture(
      basicBattle(
        [
          '|move|p1a: Pikachu|Dragon Tail|p2a: Gyarados',
          '|-damage|p2a: Gyarados|70/100',
          '|drag|p2a: Pikachu|Pikachu, M|100/100',
        ].join('\n'),
      ),
    );
    const dragCard = drag.cards.find(
      (c) => c.category === 'switch' && /dragged in/.test(c.summary),
    )!;
    expect(dragCard).toBeDefined();
    expect(dragCard.summary).toBe('The opposing Pikachu was dragged in.');

    const replace = replayFixture(
      basicBattle(
        [
          '|move|p1a: Pikachu|Tackle|p2a: Gyarados',
          '|-damage|p2a: Gyarados|80/100',
          '|replace|p2a: Zoroark|Zoroark-Hisui, F',
          '|-end|p2a: Zoroark|Illusion',
        ].join('\n'),
      ),
    );
    const replaceCard = replace.cards.find(
      (c) => c.category === 'switch' && /revealed to be/.test(c.summary),
    )!;
    expect(replaceCard).toBeDefined();
    expect(replaceCard.summary).toContain('The opposing Zoroark was revealed to be Zoroark-Hisui');
    expect(replaceCard.summary).toContain('Illusion ended');
  });

  it('explains Sticky Web activation and Speed drop on switch-in', () => {
    const log = basicBattle(
      [
        '|switch|p2a: Pikachu|Pikachu, M|100/100',
        '|-activate|p2a: Pikachu|move: Sticky Web',
        '|-unboost|p2a: Pikachu|spe|1',
      ].join('\n'),
    );
    const result = replayFixture(log);
    const card = result.cards.find((c) => c.category === 'switch' && /Sticky Web/.test(c.summary))!;
    expect(card).toBeDefined();
    expect(card.summary).toContain('was caught in Sticky Web');
    expect(card.summary).toContain('Speed fell by one stage');
  });

  it('reports a switch-in item reveal as a switch consequence and an item card', () => {
    const result = replayFixture(
      basicBattle('|switch|p2a: Gyarados|Gyarados, M|100/100\n|-item|p2a: Gyarados|Air Balloon'),
    );
    const card = result.cards
      .filter((c) => c.category === 'switch' && /Gyarados/.test(c.title))
      .at(-1)!;
    expect(card.summary).toContain('the opposing Gyarados revealed Air Balloon');
    expect(result.cards.some((c) => c.category === 'item' && c.title === 'Air Balloon')).toBe(true);
  });
});
