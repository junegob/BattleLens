import { describe, expect, it } from 'vitest';

import { countRuleFirings, replayFixture } from '../../../coach/src/replay';
import { basicBattle } from '../fixtures/logs';

describe('faint rule family', () => {
  it('explains a faint from a move with cause and side (FR-022)', () => {
    const log = basicBattle(
      [
        '|move|p2a: Gyarados|Waterfall|p1a: Pikachu',
        '|-damage|p1a: Pikachu|0 fnt',
        '|faint|p1a: Pikachu',
      ].join('\n'),
    );
    const result = replayFixture(log);
    const faintCard = result.cards.find((c) => c.category === 'faint')!;
    expect(faintCard).toBeDefined();
    expect(faintCard.title).toBe('Pikachu fainted');
    expect(faintCard.side).toBe('self');
    expect(faintCard.summary).toBe('Your Pikachu fainted from Waterfall.');
    expect(faintCard.detail.some((d) => d.label === 'Cause' && d.value === 'Waterfall')).toBe(true);
    expect(faintCard.detail.some((d) => d.label === 'Side' && d.value === 'Your side')).toBe(true);
    expect(faintCard.references.some((r) => r.entryId === 'species:pikachu')).toBe(true);

    const moveCard = result.cards.find((c) => c.category === 'move' && c.title === 'Waterfall')!;
    expect(moveCard.summary).toContain('it knocked out your Pikachu');
    const faintEventId = faintCard.eventIds[0]!;
    expect(moveCard.eventIds).toContain(faintEventId);
    expect(moveCard.claims.some((c) => /fainted/.test(c.text))).toBe(true);
    expect(countRuleFirings(result.firings)['faint']).toBe(1);
  });

  it('names residual and hazard causes when the server reports them', () => {
    const burn = replayFixture(
      basicBattle(
        [
          '|move|p2a: Gyarados|Splash|p2a: Gyarados',
          '|-damage|p1a: Pikachu|0 fnt|[from] brn',
          '|faint|p1a: Pikachu',
        ].join('\n'),
      ),
    );
    const burnCard = burn.cards.find((c) => c.category === 'faint')!;
    expect(burnCard.summary).toBe('Your Pikachu fainted from burn.');

    const rocks = replayFixture(
      basicBattle(
        [
          '|switch|p2a: Pikachu|Pikachu, M|10/100',
          '|-damage|p2a: Pikachu|0 fnt|[from] Stealth Rock',
          '|faint|p2a: Pikachu',
        ].join('\n'),
      ),
    );
    const rocksCard = rocks.cards.find((c) => c.category === 'faint')!;
    expect(rocksCard.summary).toBe('The opposing Pikachu fainted from Stealth Rock.');
    const switchCard = rocks.cards.find(
      (c) => c.category === 'switch' && c.title.includes('Pikachu') && c.side === 'opponent',
    )!;
    expect(switchCard.summary).toContain('took damage from Stealth Rock on entry');
  });

  it('reports a faint with no server-reported cause without inventing one', () => {
    const result = replayFixture(basicBattle('|faint|p2a: Gyarados'));
    const card = result.cards.find((c) => c.category === 'faint')!;
    expect(card.summary).toBe('The opposing Gyarados fainted.');
    expect(
      card.detail.some((d) => d.label === 'Cause' && d.value === 'Not stated by the server'),
    ).toBe(true);
  });
});
