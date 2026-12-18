import { describe, expect, it } from 'vitest';

import { countRuleFirings, replayFixture } from '../../../coach/src/replay';
import { basicBattle, withLeads } from '../fixtures/logs';

describe('field rule family', () => {
  it('explains weather start, ongoing upkeep marker, and clearing (FR-021)', () => {
    const start = replayFixture(
      basicBattle(
        [
          '|move|p2a: Gyarados|Sunny Day|p2a: Gyarados',
          '|-weather|SunnyDay',
          '|-weather|SunnyDay|[upkeep]',
          '|upkeep',
        ].join('\n'),
      ),
    );
    const weatherCards = start.cards.filter(
      (c) => c.category === 'field' && c.title === 'Harsh Sunlight',
    );
    expect(weatherCards).toHaveLength(0);
    expect(countRuleFirings(start.firings)['field.weather']).toBe(1);
    const moveCard = start.cards.find((c) => c.category === 'move' && c.title === 'Sunny Day')!;
    expect(moveCard.summary).toContain('the weather became harsh sunlight');
    expect(moveCard.detail).toEqual(
      expect.arrayContaining([
        { label: 'Weather', value: 'Harsh Sunlight', kind: 'text' },
        { label: 'Duration', value: '5 turns', kind: 'number' },
      ]),
    );
    expect(moveCard.detail.some((d) => d.label === 'Effect' && /Fire-type/.test(d.value))).toBe(
      true,
    );
    expect(moveCard.references).toContainEqual({
      kind: 'weather',
      entryId: 'weather:sunnyday',
      label: 'Harsh Sunlight',
    });

    const cleared = replayFixture(basicBattle('|-weather|none'));
    const clearedCard = cleared.cards.find((c) => c.category === 'field')!;
    expect(clearedCard.summary).toBe('The weather cleared.');
    expect(clearedCard.detail.some((d) => d.label === 'Weather' && d.value === 'None')).toBe(true);
    expect(clearedCard.references).toEqual([]);
  });

  it('explains terrain and other field conditions start/end', () => {
    const log = basicBattle(
      [
        '|-fieldstart|move: Electric Terrain|[from] ability: Electric Surge|[of] p2a: Gyarados',
        '|-fieldend|move: Electric Terrain',
      ].join('\n'),
    );
    const result = replayFixture(log);
    const terrainCards = result.cards.filter(
      (c) => c.category === 'field' && c.title === 'Electric Terrain',
    );
    expect(terrainCards).toHaveLength(2);
    expect(terrainCards[0]!.summary).toBe('Electric Terrain covered the field.');
    expect(terrainCards[1]!.summary).toBe('Electric Terrain ended.');
    expect(terrainCards[0]!.references).toEqual([
      { kind: 'terrain', entryId: 'terrain:electricterrain', label: 'Electric Terrain' },
    ]);
    expect(terrainCards[0]!.detail.some((d) => d.kind === 'number' && d.label === 'Duration')).toBe(
      true,
    );
    expect(countRuleFirings(result.firings)['field.terrain']).toBe(2);

    const trickRoom = replayFixture(
      basicBattle(
        '|move|p2a: Gyarados|Trick Room|p2a: Gyarados\n|-fieldstart|move: Trick Room|[of] p2a: Gyarados',
      ),
    );
    const trFieldCards = trickRoom.cards.filter(
      (c) => c.category === 'field' && c.title === 'Trick Room',
    );
    expect(trFieldCards).toHaveLength(0);
    const trMoveCard = trickRoom.cards.find(
      (c) => c.category === 'move' && c.title === 'Trick Room',
    )!;
    expect(trMoveCard.summary).toContain('Trick Room started');
    expect(
      trMoveCard.detail.some((d) => d.label === 'Field condition' && d.value === 'Trick Room'),
    ).toBe(true);
    expect(trMoveCard.references.some((r) => r.entryId === 'term:trickroom')).toBe(true);
  });

  it('explains hazards set and removed, screens, and Tailwind with side wording', () => {
    const hazards = replayFixture(
      basicBattle(
        [
          '|move|p2a: Gyarados|Stealth Rock|p1a: Pikachu',
          '|-sidestart|p1: PlayerA|move: Stealth Rock',
          '|move|p1a: Pikachu|Rapid Spin|p2a: Gyarados',
          '|-sideend|p1: PlayerA|move: Stealth Rock|[from] move: Rapid Spin|[of] p1a: Pikachu',
        ].join('\n'),
      ),
    );
    expect(
      hazards.cards.filter((c) => c.category === 'field' && c.title === 'Stealth Rock'),
    ).toHaveLength(0);
    const setCard = hazards.cards.find((c) => c.category === 'move' && c.title === 'Stealth Rock')!;
    expect(setCard.summary).toContain('Stealth Rock was set on your side');
    expect(setCard.detail.some((d) => d.label === 'Hazard' && d.value === 'Stealth Rock')).toBe(
      true,
    );
    expect(setCard.references).toContainEqual({
      kind: 'hazard',
      entryId: 'hazard:stealthrock',
      label: 'Stealth Rock',
    });
    const removeCard = hazards.cards.find(
      (c) => c.category === 'move' && c.title === 'Rapid Spin',
    )!;
    expect(removeCard.summary).toContain('Stealth Rock was removed on your side');
    expect(
      removeCard.detail.some((d) => d.label === 'Removed by' && d.value === 'Rapid Spin'),
    ).toBe(true);
    expect(removeCard.references).toContainEqual({
      kind: 'hazard',
      entryId: 'hazard:stealthrock',
      label: 'Stealth Rock',
    });

    const screens = replayFixture(
      basicBattle(
        [
          '|-sidestart|p1: PlayerA|move: Reflect',
          '|-sidestart|p2: PlayerB|move: Light Screen',
          '|-sideend|p1: PlayerA|move: Reflect',
          '|-sidestart|p2: PlayerB|move: Aurora Veil',
        ].join('\n'),
      ),
    );
    const screenTitles = screens.cards.filter((c) => c.category === 'field').map((c) => c.title);
    expect(screenTitles).toEqual(['Reflect', 'Light Screen', 'Reflect', 'Aurora Veil']);
    expect(screens.cards.find((c) => c.title === 'Reflect')!.summary).toBe(
      'Reflect was set on your side of the field.',
    );
    expect(countRuleFirings(screens.firings)['field.screen']).toBe(4);

    const tailwind = replayFixture(
      basicBattle(
        ['|-sidestart|p2: PlayerB|move: Tailwind', '|-sideend|p2: PlayerB|move: Tailwind'].join(
          '\n',
        ),
      ),
    );
    const twCards = tailwind.cards.filter((c) => c.category === 'field' && c.title === 'Tailwind');
    expect(twCards).toHaveLength(2);
    expect(twCards[0]!.summary).toBe("Tailwind started on the opponent's side of the field.");
    expect(twCards[1]!.summary).toBe("Tailwind ended on the opponent's side of the field.");
    expect(twCards[0]!.detail.some((d) => d.label === 'Duration' && d.value === '4 turns')).toBe(
      true,
    );
    expect(twCards[0]!.references).toEqual([
      { kind: 'term', entryId: 'term:tailwind', label: 'Tailwind' },
    ]);
    expect(countRuleFirings(tailwind.firings)['field.tailwind']).toBe(2);
  });

  it('reports switch-in consequence: Tailwind/screen duration ends at end of turn', () => {
    const log = withLeads(
      ['|switch|p1a: Pikachu|Pikachu, M|100/100', '|switch|p2a: Gyarados|Gyarados, M|100/100'],
      [
        '|-sidestart|p1: PlayerA|move: Reflect',
        '|move|p2a: Gyarados|Splash|p2a: Gyarados',
        '|-sideend|p1: PlayerA|move: Reflect',
        '|upkeep',
      ].join('\n'),
    );
    const result = replayFixture(log);
    const ended = result.cards.find(
      (c) => c.category === 'field' && c.title === 'Reflect' && /ended/.test(c.summary),
    )!;
    expect(ended).toBeDefined();
    const moveCard = result.cards.find((c) => c.category === 'move' && c.title === 'Splash')!;
    // Residual field end must not be folded into the previous move card.
    expect(moveCard.summary).toBe('The opposing Gyarados used Splash.');
  });
});
