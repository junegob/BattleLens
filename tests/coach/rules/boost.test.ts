import { describe, expect, it } from 'vitest';

import { countRuleFirings, replayFixture } from '../../../coach/src/replay';
import { basicBattle } from '../fixtures/logs';

describe('boost rule family', () => {
  it('shows stat, direction, stage count, new stage, and multiplier (FR-020)', () => {
    const result = replayFixture(
      basicBattle('|-ability|p2a: Gyarados|Intimidate|boost\n|-unboost|p1a: Pikachu|atk|1'),
    );
    const card = result.cards.find((c) => c.category === 'boost')!;
    expect(card).toBeDefined();
    expect(card.title).toBe('Attack fell');
    expect(card.side).toBe('self');
    expect(card.summary).toBe("Your Pikachu's Attack fell by one stage.");
    const detail = Object.fromEntries(card.detail.map((d) => [d.label, d.value]));
    expect(detail.Stat).toBe('Attack');
    expect(detail.Direction).toBe('Lowered');
    expect(detail.Change).toBe('-1 stage');
    expect(detail['New stage']).toBe('-1');
    expect(detail['Attack multiplier']).toBe('2 / (2 - (-1)) = 0.67×');
    expect(
      card.claims.some((c) => c.groundedIn === 'server' && /fell by one stage/.test(c.text)),
    ).toBe(true);
    expect(card.claims.some((c) => c.groundedIn === 'dex')).toBe(true);
    expect(card.references).toEqual([{ kind: 'boost', entryId: 'boost:atk', label: 'Attack' }]);
  });

  it('accumulates stages across boosts up to the +6 cap and computes the multiplier', () => {
    const log = basicBattle(
      [
        '|-boost|p1a: Pikachu|atk|2',
        '|-boost|p1a: Pikachu|atk|2',
        '|-boost|p1a: Pikachu|atk|2',
        '|-boost|p1a: Pikachu|atk|2',
        '|-unboost|p1a: Pikachu|atk|1',
      ].join('\n'),
    );
    const result = replayFixture(log);
    const boostCards = result.cards.filter((c) => c.category === 'boost');
    expect(boostCards).toHaveLength(5);
    const stages = boostCards.map((c) => c.detail.find((d) => d.label === 'New stage')?.value);
    expect(stages).toEqual(['+2', '+4', '+6', '+6', '+5']);
    expect(boostCards[1]!.detail.find((d) => d.label === 'Attack multiplier')?.value).toBe(
      '(2 + 4) / 2 = 3×',
    );
    expect(boostCards[2]!.detail.find((d) => d.label === 'Attack multiplier')?.value).toBe(
      '(2 + 6) / 2 = 4×',
    );
    expect(boostCards[4]!.detail.find((d) => d.label === 'Attack multiplier')?.value).toBe(
      '(2 + 5) / 2 = 3.5×',
    );
    expect(boostCards[4]!.summary).toBe("Your Pikachu's Attack fell by one stage.");
    expect(boostCards[4]!.detail.find((d) => d.label === 'New stage')?.value).toBe('+5');
    expect(countRuleFirings(result.firings)['boost.change']).toBe(5);
  });

  it('does not create boost cards for move-caused stage changes (those live on the move card)', () => {
    const result = replayFixture(
      basicBattle(
        '|move|p2a: Gyarados|Dragon Dance|p2a: Gyarados\n|-boost|p2a: Gyarados|atk|1\n|-boost|p2a: Gyarados|spe|1',
      ),
    );
    expect(result.cards.some((c) => c.category === 'boost')).toBe(false);
    expect(countRuleFirings(result.firings)['boost.change'] ?? 0).toBe(0);
    expect(countRuleFirings(result.firings)['move.boost']).toBe(2);
  });
});
