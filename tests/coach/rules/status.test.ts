import { describe, expect, it } from 'vitest';

import { countRuleFirings, replayFixture } from '../../../coach/src/replay';
import { basicBattle, withLeads } from '../fixtures/logs';

describe('status rule family', () => {
  it('explains status conditions outside a move card with source and description (FR-021)', () => {
    const result = replayFixture(basicBattle('|-status|p1a: Pikachu|brn|[from] item: Flame Orb'));
    const card = result.cards.find((c) => c.category === 'status' && c.title === 'Burn')!;
    expect(card).toBeDefined();
    expect(card.summary).toBe('Your Pikachu was burned.');
    expect(card.side).toBe('self');
    expect(card.detail.some((d) => d.label === 'Source' && d.value === 'Flame Orb')).toBe(true);
    expect(card.detail.some((d) => d.label === 'Effect' && /physical moves/.test(d.value))).toBe(
      true,
    );
    expect(card.references.map((r) => r.entryId)).toEqual(
      expect.arrayContaining(['status:brn', 'item:flameorb']),
    );
    expect(card.claims.some((c) => c.groundedIn === 'server')).toBe(true);
    expect(card.claims.some((c) => c.groundedIn === 'dex')).toBe(true);
    expect(countRuleFirings(result.firings)['status.change']).toBe(1);
    // Flame Orb also produces its own item-trigger card.
    expect(result.cards.some((c) => c.category === 'item' && c.title === 'Flame Orb')).toBe(true);
  });

  it('explains cured status (sleep wake-up and Rest)', () => {
    const wake = replayFixture(basicBattle('|-curestatus|p2a: Gyarados|slp|[msg]'));
    const wakeCard = wake.cards.find((c) => c.category === 'status')!;
    expect(wakeCard.summary).toBe('The opposing Gyarados was cured of sleep.');
    expect(wakeCard.detail.some((d) => d.label === 'Status' && d.value === 'Sleep')).toBe(true);

    const rest = replayFixture(
      basicBattle(
        '|move|p2a: Gyarados|Rest|p2a: Gyarados\n|-status|p2a: Gyarados|slp|[from] move: Rest\n|-heal|p2a: Gyarados|100/100 slp|[silent]',
      ),
    );
    const moveCard = rest.cards.find((c) => c.category === 'move' && c.title === 'Rest')!;
    expect(moveCard.summary).toContain('it fell asleep');
    expect(rest.cards.some((c) => c.category === 'status' && c.title === 'Sleep')).toBe(false);
    expect(countRuleFirings(rest.firings)['status.change'] ?? 0).toBe(0);
    expect(countRuleFirings(rest.firings)['move.status']).toBe(1);
  });

  it('explains Toxic Spikes poisoning on switch-in and keeps its card on the status side', () => {
    const log = withLeads(
      ['|switch|p1a: Pikachu|Pikachu, M|100/100', '|switch|p2a: Gyarados|Gyarados, M|100/100'],
      [
        '|-sidestart|p1: PlayerA|move: Toxic Spikes',
        '|switch|p1a: Snorlax|Snorlax, M|100/100',
        '|-status|p1a: Snorlax|psn|[from] move: Toxic Spikes',
        '|-status|p2a: Gyarados|par',
      ].join('\n'),
    );
    const result = replayFixture(log);
    const poison = result.cards.find((c) => c.category === 'status' && c.title === 'Poison')!;
    expect(poison).toBeDefined();
    expect(poison.summary).toBe('Your Snorlax was poisoned.');
    expect(poison.detail.some((d) => d.label === 'Source' && d.value === 'Toxic Spikes')).toBe(
      true,
    );
    const switchCard = result.cards.find(
      (c) => c.category === 'switch' && c.title.includes('Snorlax'),
    )!;
    expect(switchCard.summary).toContain('your Snorlax was poisoned');
    expect(countRuleFirings(result.firings)['status.change']).toBe(2);
  });
});
