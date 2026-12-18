import { describe, expect, it } from 'vitest';

import { countRuleFirings, replayFixture } from '../../../coach/src/replay';
import { basicBattle } from '../fixtures/logs';

describe('item rule family', () => {
  it('shows name, owner, description, and what changed for a revealed item (FR-019)', () => {
    const result = replayFixture(basicBattle('|-item|p2a: Gyarados|Air Balloon'));
    const card = result.cards.find((c) => c.category === 'item')!;
    expect(card).toBeDefined();
    expect(card.title).toBe('Air Balloon');
    expect(card.side).toBe('opponent');
    expect(card.summary).toBe('The opposing Gyarados revealed Air Balloon.');
    const detail = Object.fromEntries(card.detail.map((d) => [d.label, d.value]));
    expect(detail.Owner).toBe('Gyarados');
    expect(detail.Effect).toMatch(/immune to Ground-type attacks/i);
    expect(card.claims.some((c) => c.groundedIn === 'dex' && /held item/.test(c.text))).toBe(true);
    expect(card.references).toEqual([
      { kind: 'item', entryId: 'item:airballoon', label: 'Air Balloon' },
    ]);
    expect(countRuleFirings(result.firings)['item.trigger']).toBe(1);
  });

  it('shows Leftovers residual healing as one item card instead of a duplicate field card', () => {
    const result = replayFixture(
      basicBattle(['|-heal|p2a: Gyarados|60/100|[from] item: Leftovers', '|upkeep'].join('\n')),
    );
    const leftoversCards = result.cards.filter(
      (card) => card.title === 'Leftovers' || /leftovers/i.test(card.summary),
    );
    expect(leftoversCards).toHaveLength(1);
    expect(leftoversCards[0]!.category).toBe('item');
    expect(leftoversCards[0]!.summary).toBe(
      "The opposing Gyarados's Leftovers triggered; it restored HP to the opposing Gyarados.",
    );
    expect(
      leftoversCards[0]!.detail.some((d) => d.label === 'Timing' && d.value === 'End of turn'),
    ).toBe(true);
    expect(result.cards.filter((card) => card.category === 'field')).toHaveLength(0);
    expect(countRuleFirings(result.firings)['item.trigger']).toBe(1);
    expect(countRuleFirings(result.firings)['residual.endturn']).toBe(1);
  });

  it('merges an enditem and its follow-up heal into one item card (Sitrus Berry)', () => {
    const log = basicBattle(
      [
        '|switch|p2a: Gyarados|Gyarados, M|40/100',
        '|-enditem|p2a: Gyarados|Sitrus Berry|[eat]',
        '|-heal|p2a: Gyarados|65/100|[from] item: Sitrus Berry',
      ].join('\n'),
    );
    const result = replayFixture(log);
    const cards = result.cards.filter((c) => c.title === 'Sitrus Berry');
    expect(cards).toHaveLength(1);
    const card = cards[0]!;
    expect(card.category).toBe('item');
    expect(card.summary).toBe(
      "The opposing Gyarados's Sitrus Berry was eaten; it restored HP to the opposing Gyarados.",
    );
    expect(card.detail.some((d) => d.label === 'HP change' && d.value === '+25% (65/100 HP)')).toBe(
      true,
    );
    expect(card.detail.some((d) => d.label === 'Cause' && d.value === 'Eaten')).toBe(true);
  });

  it('explains Knock Off and item-triggered stat boosts in a move cluster', () => {
    const knockOff = replayFixture(
      basicBattle(
        [
          '|move|p1a: Pikachu|Knock Off|p2a: Gyarados',
          '|-damage|p2a: Gyarados|70/100',
          '|-enditem|p2a: Gyarados|Leftovers|[from] move: Knock Off|[of] p1a: Pikachu',
        ].join('\n'),
      ),
    );
    const itemCard = knockOff.cards.find((c) => c.category === 'item' && c.title === 'Leftovers')!;
    expect(itemCard).toBeDefined();
    expect(itemCard.summary).toBe("The opposing Gyarados's Leftovers was knocked off.");
    expect(itemCard.detail.some((d) => d.label === 'Cause' && d.value === 'Knock Off')).toBe(true);
    const moveCard = knockOff.cards.find((c) => c.category === 'move' && c.title === 'Knock Off')!;
    expect(moveCard.summary).toContain("the opposing Gyarados's Leftovers was knocked off");

    const policy = replayFixture(
      basicBattle(
        [
          '|move|p1a: Pikachu|Tackle|p2a: Gyarados',
          '|-damage|p2a: Gyarados|75/100',
          '|-enditem|p2a: Gyarados|Weakness Policy',
          '|-boost|p2a: Gyarados|atk|2|[from] item: Weakness Policy',
          '|-boost|p2a: Gyarados|spa|2|[from] item: Weakness Policy',
        ].join('\n'),
      ),
    );
    const policyCard = policy.cards.filter(
      (c) => c.category === 'item' && c.title === 'Weakness Policy',
    );
    expect(policyCard).toHaveLength(1);
    expect(policyCard[0]!.summary).toContain('Weakness Policy was used up');
    expect(policyCard[0]!.summary).toContain(
      "it raised the opposing Gyarados's Attack by two stages",
    );
    expect(policyCard[0]!.summary).toContain(
      "it raised the opposing Gyarados's Special Attack by two stages",
    );
    const boostCards = policy.cards.filter((c) => c.category === 'boost');
    expect(boostCards.map((c) => c.title)).toEqual(['Attack rose', 'Special Attack rose']);
    const policyMoveCard = policy.cards.find((c) => c.category === 'move' && c.title === 'Tackle')!;
    expect(policyMoveCard.summary).toContain("the opposing Gyarados's Attack rose by two stages");
    expect(policyMoveCard.summary).toContain(
      "the opposing Gyarados's Special Attack rose by two stages",
    );
  });

  it('explains Life Orb recoil and Rocky Helmet contact damage as item triggers', () => {
    const lifeOrb = replayFixture(
      basicBattle(
        [
          '|move|p1a: Pikachu|Thunderbolt|p2a: Gyarados',
          '|-damage|p2a: Gyarados|55/100',
          '|-damage|p1a: Pikachu|90/100|[from] item: Life Orb',
        ].join('\n'),
      ),
    );
    const itemCard = lifeOrb.cards.find((c) => c.category === 'item' && c.title === 'Life Orb')!;
    expect(itemCard).toBeDefined();
    expect(itemCard.summary).toBe("Your Pikachu's Life Orb triggered; it damaged your Pikachu.");
    expect(
      itemCard.detail.some((d) => d.label === 'HP change' && d.value === '-10% (90/100 HP)'),
    ).toBe(true);
    const moveCard = lifeOrb.cards.find((c) => c.category === 'move' && c.title === 'Thunderbolt')!;
    expect(moveCard.summary).toContain('your Pikachu took damage from Life Orb');

    const helmet = replayFixture(
      basicBattle(
        [
          '|move|p1a: Pikachu|Tackle|p2a: Gyarados',
          '|-damage|p2a: Gyarados|94/100',
          '|-damage|p1a: Pikachu|84/100|[from] item: Rocky Helmet|[of] p2a: Gyarados',
        ].join('\n'),
      ),
    );
    const helmetCard = helmet.cards.find(
      (c) => c.category === 'item' && c.title === 'Rocky Helmet',
    )!;
    expect(helmetCard).toBeDefined();
    expect(helmetCard.summary).toBe(
      "The opposing Gyarados's Rocky Helmet triggered; it damaged your Pikachu.",
    );
    const moveCard2 = helmet.cards.find((c) => c.category === 'move' && c.title === 'Tackle')!;
    expect(moveCard2.summary).toContain(
      "the opposing Gyarados's Rocky Helmet damaged your Pikachu",
    );
  });
});
