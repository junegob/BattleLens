import { describe, expect, it } from 'vitest';

import { groupCardsByTurn } from '../../../coach/src/cards/compose';
import { countRuleFirings, replayFixture } from '../../../coach/src/replay';
import { basicBattle, makeLog } from '../fixtures/logs';

describe('turn rule family', () => {
  it('adds a turn-start card for every server turn marker (FR-016)', () => {
    const log = basicBattle(
      [
        '|move|p2a: Gyarados|Splash|p2a: Gyarados',
        '|upkeep',
        '|turn|2',
        '|move|p1a: Pikachu|Splash|p1a: Pikachu',
        '|upkeep',
        '|turn|3',
      ].join('\n'),
    );
    const result = replayFixture(log);
    const turnCards = result.cards.filter((c) => c.category === 'turn');
    expect(turnCards.map((c) => c.title)).toEqual(['Turn 1', 'Turn 2', 'Turn 3']);
    expect(turnCards[0]!.summary).toBe('A new turn begins.');
    expect(turnCards[0]!.detail).toEqual([{ label: 'Turn', value: '1', kind: 'number' }]);
    expect(turnCards[0]!.claims[0]!.groundedIn).toBe('server');
    expect(turnCards[0]!.claims[0]!.detail).toContain('1');
    expect(turnCards[0]!.side).toBe('field');
    expect(countRuleFirings(result.firings)['turn.start']).toBe(3);
  });

  it('groups cards by turn in order while keeping lead cards in turn zero', () => {
    const log = basicBattle(
      [
        '|move|p2a: Gyarados|Waterfall|p1a: Pikachu',
        '|-damage|p1a: Pikachu|60/100',
        '|upkeep',
        '|turn|2',
        '|move|p2a: Gyarados|Splash|p2a: Gyarados',
        '|upkeep',
      ].join('\n'),
    );
    const result = replayFixture(log);
    expect(result.turns.map((g) => g.turn)).toEqual([0, 1, 2]);
    const flattened = result.turns.flatMap((g) => g.cards);
    expect(flattened.map((c) => c.id)).toEqual(result.cards.map((c) => c.id));
    expect(groupCardsByTurn(result.cards)).toEqual(result.turns);
    for (const group of result.turns) {
      for (const card of group.cards) expect(card.turn).toBe(group.turn);
    }
  });

  it('ignores team preview metadata and does not emit cards before the leads', () => {
    const log = makeLog('|turn|1');
    const result = replayFixture(log);
    expect(result.cards.map((c) => c.title)).toEqual(['Turn 1']);
  });
});
