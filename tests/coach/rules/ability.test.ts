import { describe, expect, it } from 'vitest';

import { countRuleFirings, replayFixture } from '../../../coach/src/replay';
import { basicBattle } from '../fixtures/logs';

describe('ability rule family', () => {
  it('shows name, owner, plain-language effect, and what changed for Intimidate (FR-019)', () => {
    const log = basicBattle(
      '|-ability|p2a: Gyarados|Intimidate|boost\n|-unboost|p1a: Pikachu|atk|1',
    );
    const result = replayFixture(log);
    const abilityCard = result.cards.find((c) => c.category === 'ability')!;
    expect(abilityCard).toBeDefined();
    expect(abilityCard.title).toBe('Intimidate');
    expect(abilityCard.side).toBe('opponent');
    expect(abilityCard.summary).toBe(
      "The opposing Gyarados's Intimidate activated; your Pikachu's Attack fell by one stage.",
    );
    const detail = Object.fromEntries(abilityCard.detail.map((d) => [d.label, d.value]));
    expect(detail.Owner).toBe('Gyarados');
    expect(detail.Effect).toMatch(/lowers the Attack of opponents by 1 stage/i);
    expect(detail.Stat).toBe('Attack');
    expect(detail.Change).toBe('-1 stage');
    expect(detail['New stage']).toBe('-1');
    expect(abilityCard.claims.some((c) => c.groundedIn === 'dex' && /ability/.test(c.text))).toBe(
      true,
    );
    expect(
      abilityCard.claims.some((c) => c.groundedIn === 'server' && /activated/.test(c.text)),
    ).toBe(true);
    expect(abilityCard.references).toContainEqual({
      kind: 'ability',
      entryId: 'ability:intimidate',
      label: 'Intimidate',
    });
    expect(abilityCard.references).toContainEqual({
      kind: 'boost',
      entryId: 'boost:atk',
      label: 'Attack',
    });

    // The stat drop also gets its own boost card (FR-020).
    const boostCard = result.cards.find((c) => c.category === 'boost')!;
    expect(boostCard).toBeDefined();
    expect(boostCard.summary).toBe("Your Pikachu's Attack fell by one stage.");
    expect(countRuleFirings(result.firings)['boost.change']).toBe(1);
  });

  it('records ability-triggered changes inside a move without leaking unrevealed info (FR-017/FR-019)', () => {
    const log = basicBattle(
      [
        '|move|p1a: Pikachu|Tackle|p2a: Gyarados',
        '|-damage|p2a: Gyarados|90/100',
        '|-ability|p2a: Gyarados|Weak Armor|boost',
        '|-unboost|p2a: Gyarados|def|1',
        '|-boost|p2a: Gyarados|spe|2',
      ].join('\n'),
    );
    const result = replayFixture(log);
    const abilityCard = result.cards.find((c) => c.category === 'ability')!;
    expect(abilityCard.title).toBe('Weak Armor');
    expect(abilityCard.summary).toContain('Weak Armor activated');
    expect(abilityCard.summary).toMatch(/Defense.*one stage/);
    expect(abilityCard.summary).toMatch(/Speed.*two stages/);
    expect(abilityCard.detail.some((d) => d.label === 'New stage' && d.value === '-1')).toBe(true);
    expect(abilityCard.detail.some((d) => d.label === 'New stage' && d.value === '+2')).toBe(true);

    const moveCard = result.cards.find((c) => c.category === 'move' && c.title === 'Tackle')!;
    expect(moveCard.summary).toContain('Weak Armor activated');
    expect(moveCard.summary).toContain('it lowered');
    expect(moveCard.summary).toContain('it raised');
    expect(
      moveCard.claims.some((c) => c.groundedIn === 'server' && /Weak Armor activated/.test(c.text)),
    ).toBe(true);
  });

  it('explains switch-in weather abilities and attaches the field change (FR-019/FR-021)', () => {
    const log = basicBattle(
      '|switch|p2a: Gyarados|Gyarados, M|100/100\n|-weather|RainDance|[from] ability: Drizzle|[of] p2a: Gyarados',
    );
    const result = replayFixture(log);
    const abilityCard = result.cards.find(
      (c) => c.category === 'ability' && c.title === 'Drizzle',
    )!;
    expect(abilityCard).toBeDefined();
    expect(abilityCard.summary).toBe(
      "The opposing Gyarados's Drizzle activated; the weather became rain.",
    );
    const weatherCard = result.cards.find((c) => c.category === 'field' && c.title === 'Rain')!;
    expect(weatherCard).toBeDefined();
    expect(weatherCard.summary).toBe('The weather became rain.');
    expect(
      weatherCard.detail.some((d) => d.label === 'Source' && d.value === 'ability: Drizzle'),
    ).toBe(true);
    const switchCard = result.cards
      .filter(
        (c) => c.category === 'switch' && c.title.includes('switched in') && c.side === 'opponent',
      )
      .at(-1)!;
    expect(switchCard.summary).toMatch(
      /switched in; the opposing Gyarados's Drizzle activated; the weather became rain/,
    );
  });

  it('explains ability-based immunity and blocks (Good as Gold, Disguise)', () => {
    const goodAsGold = replayFixture(
      basicBattle(
        '|move|p2a: Gyarados|Thunder Wave|p1a: Pikachu\n|-immune|p1a: Pikachu|[from] ability: Good as Gold',
      ),
    );
    const abilityCard = goodAsGold.cards.find((c) => c.category === 'ability')!;
    expect(abilityCard.title).toBe('Good as Gold');
    expect(abilityCard.summary).toContain('made your Pikachu immune to the move');
    expect(
      goodAsGold.cards.some((c) => c.category === 'move' && /Good as Gold/.test(c.summary)),
    ).toBe(true);

    const disguise = replayFixture(basicBattle('|-activate|p2a: Gyarados|ability: Disguise'));
    const disguiseCard = disguise.cards.find((c) => c.category === 'ability')!;
    expect(disguiseCard.title).toBe('Disguise');
    expect(disguiseCard.summary).toContain('blocked the incoming move');
  });
});
