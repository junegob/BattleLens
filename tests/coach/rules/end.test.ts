import { describe, expect, it } from 'vitest';

import { countRuleFirings, replayFixture } from '../../../coach/src/replay';
import { basicBattle } from '../fixtures/logs';

describe('battle end rule family', () => {
  it('explains a win by forfeit with result and reason (FR-013/FR-022)', () => {
    const result = replayFixture(basicBattle('|-message|PlayerB forfeited.\n|win|PlayerA'));
    const card = result.cards.find((c) => c.category === 'end')!;
    expect(card).toBeDefined();
    expect(card.title).toBe('Victory');
    expect(card.summary).toBe('You won the battle because the opponent forfeited.');
    expect(card.side).toBe('field');
    expect(card.detail).toEqual([
      { label: 'Result', value: 'Win', kind: 'text' },
      { label: 'Winner', value: 'PlayerA', kind: 'text' },
      { label: 'Reason', value: 'PlayerB forfeited.', kind: 'text' },
    ]);
    expect(
      card.claims.some((c) => c.groundedIn === 'server' && /won the battle/.test(c.text)),
    ).toBe(true);
    expect(card.claims.some((c) => c.groundedIn === 'server' && /end reason/.test(c.text))).toBe(
      true,
    );
    expect(countRuleFirings(result.firings)['battle.end']).toBe(1);
  });

  it('explains losses, ties, and normal wins without inventing a reason', () => {
    const loss = replayFixture(basicBattle('|-message|PlayerA forfeited.\n|win|PlayerB'));
    expect(loss.cards.find((c) => c.category === 'end')!.summary).toBe(
      'You lost the battle because you forfeited.',
    );
    expect(loss.battle.result).toBe('loss');

    const tie = replayFixture(basicBattle('|tie'));
    const tieCard = tie.cards.find((c) => c.category === 'end')!;
    expect(tieCard.title).toBe('Tie');
    expect(tieCard.summary).toBe('The battle ended in a tie.');
    expect(tieCard.detail.some((d) => d.label === 'Result' && d.value === 'Tie')).toBe(true);
    expect(tie.battle.result).toBe('tie');

    const normal = replayFixture(basicBattle('|win|PlayerA'));
    const normalCard = normal.cards.find((c) => c.category === 'end')!;
    expect(normalCard.summary).toBe('You won the battle.');
    expect(normalCard.detail.some((d) => d.label === 'Reason' && /No forfeit/.test(d.value))).toBe(
      true,
    );
    expect(normal.battle.result).toBe('win');
  });

  it('explains an inactivity/timeout result in both a timeout card and the end card (FR-012)', () => {
    const result = replayFixture(
      basicBattle('|-message|PlayerB lost due to inactivity.\n|win|PlayerA'),
    );
    const timeoutCard = result.cards.find((c) => c.category === 'turn' && c.title === 'Time out')!;
    expect(timeoutCard).toBeDefined();
    expect(timeoutCard.summary).toBe('A player ran out of time.');
    expect(
      timeoutCard.detail.some(
        (d) => d.label === 'Server message' && d.value === 'PlayerB lost due to inactivity.',
      ),
    ).toBe(true);
    const endCard = result.cards.find((c) => c.category === 'end')!;
    expect(endCard.summary).toBe('You won the battle because the opponent ran out of time.');
    expect(
      endCard.detail.some(
        (d) => d.label === 'Reason' && d.value === 'PlayerB lost due to inactivity.',
      ),
    ).toBe(true);
  });

  it('resolves the winner relative to the player side from |request| when present', () => {
    const log = basicBattle('|request|{"side":{"id":"p2","name":"PlayerB"}}\n|win|PlayerB');
    const result = replayFixture(log);
    const card = result.cards.find((c) => c.category === 'end')!;
    expect(card.summary).toBe('You won the battle.');
    expect(card.detail.some((d) => d.label === 'Winner' && d.value === 'PlayerB')).toBe(true);
    expect(result.battle.result).toBe('win');
  });
});
