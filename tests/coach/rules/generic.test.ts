import { describe, expect, it } from 'vitest';

import { countRuleFirings, replayFixture } from '../../../coach/src/replay';
import { basicBattle } from '../fixtures/logs';

describe('generic fallback rule family (FR-028)', () => {
  it('turns an unknown message into a generic card containing the raw server message', () => {
    const result = replayFixture(basicBattle('|totallyunknown|opaque payload'));
    const card = result.cards.find((c) => c.category === 'generic')!;
    expect(card).toBeDefined();
    expect(card.title).toBe('Unrecognised event');
    expect(card.summary).toBe('The server reported an event the coach does not classify yet.');
    expect(card.rawMessage).toBe('|totallyunknown|opaque payload');
    expect(card.detail).toEqual([
      { label: 'Server message', value: '|totallyunknown|opaque payload', kind: 'text' },
    ]);
    expect(card.claims).toEqual([
      {
        text: 'The server sent an unrecognised message',
        groundedIn: 'server',
        sourceEventIds: card.eventIds,
        detail: '|totallyunknown|opaque payload',
      },
    ]);
    expect(card.side).toBe('field');
    expect(card.references).toEqual([]);
    expect(card.inferred).toBe(false);
    expect(countRuleFirings(result.firings)['generic.fallback']).toBe(1);
  });

  it('never throws, never drops the raw text, and keeps battle state in sync afterwards', () => {
    const log = basicBattle(
      [
        '|move|p2a: Gyarados|Waterfall|p1a: Pikachu',
        '|-damage|p1a: Pikachu|55/100',
        '|totallyunknown|opaque payload',
        '|raw line without protocol prefix',
        '|-weather|RainDance',
        '|-damage|p1a: Pikachu|40/100',
        '|turn|2',
      ].join('\n'),
    );
    let result!: ReturnType<typeof replayFixture>;
    expect(() => {
      result = replayFixture(log);
    }).not.toThrow();
    const genericCards = result.cards.filter((c) => c.category === 'generic');
    expect(genericCards.map((c) => c.rawMessage)).toEqual([
      '|totallyunknown|opaque payload',
      '|raw line without protocol prefix',
    ]);
    // The rest of the feed still works and the projection reflects later server state.
    expect(
      result.cards.some(
        (c) =>
          c.category === 'move' && c.title === 'Waterfall' && /weather became rain/.test(c.summary),
      ),
    ).toBe(true);
    expect(result.cards.some((c) => c.category === 'turn' && c.title === 'Turn 2')).toBe(true);
    expect(result.battle.actives.self!.hp).toBe(40);
    expect(result.battle.turn).toBe(2);
  });

  it('ignores battle-start metadata lines instead of creating unrecognised cards', () => {
    const log = [
      '|init|battle',
      '|title|SUSSY_YEET vs. junegob',
      '|j|?SUSSY_YEET',
      '|j|?junegob',
      basicBattle(
        ['|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados', '|-damage|p2a: Gyarados|55/100'].join(
          '\n',
        ),
      ),
    ].join('\n');
    const result = replayFixture(log);
    expect(result.cards.filter((c) => c.category === 'generic')).toHaveLength(0);
    expect(result.firings.some((firing) => firing.ruleId === 'generic.fallback')).toBe(false);
    expect(result.events.some((event) => event.rawMessage.startsWith('|init|'))).toBe(false);
    expect(result.events.some((event) => event.rawMessage.startsWith('|title|'))).toBe(false);
  });

  it('keeps known informational hints faithful via the generic card', () => {
    const result = replayFixture(
      basicBattle('|-hint|Since gen 7, Dark is immune to Prankster moves.'),
    );
    const card = result.cards.find((c) => c.category === 'generic')!;
    expect(card.rawMessage).toBe('|-hint|Since gen 7, Dark is immune to Prankster moves.');
  });
});
