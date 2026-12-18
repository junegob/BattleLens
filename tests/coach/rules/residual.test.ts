import { describe, expect, it } from 'vitest';

import { replayFixture } from '../../../coach/src/replay';
import { basicBattle } from '../fixtures/logs';

describe('residual end-of-turn rule family', () => {
  it('attributes silent Leech Seed healing to Leech Seed instead of an unnamed effect', () => {
    const result = replayFixture(
      basicBattle(
        [
          '|-start|p1a: Pikachu|move: Leech Seed',
          '|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados',
          '|-damage|p2a: Gyarados|80/100',
          '|move|p2a: Gyarados|Waterfall|p1a: Pikachu',
          '|-damage|p1a: Pikachu|75/100',
          '|-damage|p1a: Pikachu|63/100|[from] Leech Seed|[of] p2a: Gyarados',
          '|-heal|p2a: Gyarados|92/100|[silent]',
          '|upkeep',
        ].join('\n'),
      ),
    );
    expect(result.cards.some((card) => /end-of-turn effect/i.test(card.summary))).toBe(false);
    const healCard = result.cards.find(
      (card) =>
        card.category === 'field' &&
        card.title === 'Leech Seed' &&
        /restored HP/.test(card.summary),
    )!;
    expect(healCard).toBeDefined();
    expect(healCard.summary).toBe('The opposing Gyarados restored HP from Leech Seed.');
    expect(healCard.detail.some((d) => d.label === 'Cause' && d.value === 'Leech Seed')).toBe(true);
    expect(
      healCard.claims.some(
        (claim) =>
          claim.groundedIn === 'server' &&
          claim.text === 'The opposing Gyarados restored HP from Leech Seed at the end of the turn',
      ),
    ).toBe(true);
    expect(
      healCard.references.some((ref) => ref.kind === 'move' && /leechseed/i.test(ref.entryId)),
    ).toBe(true);
  });

  it('does not mistake a silent Rest heal for Leech Seed when the opponent is seeded', () => {
    const result = replayFixture(
      basicBattle(
        [
          '|-start|p2a: Gyarados|move: Leech Seed',
          '|move|p1a: Pikachu|Rest|p1a: Pikachu',
          '|-status|p1a: Pikachu|slp',
          '|-heal|p1a: Pikachu|100/100|[silent]',
        ].join('\n'),
      ),
    );
    expect(
      result.cards.some((card) => card.category === 'field' && card.title === 'Leech Seed'),
    ).toBe(false);
  });
});
