import { describe, expect, it } from 'vitest';

import { replayFixture } from '../../../coach/src/replay';
import { basicBattle } from '../fixtures/logs';

describe('server notice cards', () => {
  it('places |message| notices in the battle log verbatim', () => {
    const text = 'A moderator says: follow the rules.';
    const result = replayFixture(basicBattle(`|message|${text}`));
    const card = result.cards.find((entry) => entry.category === 'notice')!;
    expect(card).toBeDefined();
    expect(card.title).toBe('Server notice');
    expect(card.side).toBe('field');
    expect(card.rawMessage).toBe(`|message|${text}`);
    expect(
      card.claims.some((claim) => claim.groundedIn === 'server' && claim.detail === text),
    ).toBe(true);
  });

  it('keeps notice cards alongside timeout and battle-end cards for -message lines', () => {
    const text = 'PlayerB lost due to inactivity.';
    const result = replayFixture(basicBattle(`|-message|${text}\n|win|PlayerA`));
    const notice = result.cards.find((entry) => entry.category === 'notice')!;
    expect(notice.claims.some((claim) => claim.detail === text)).toBe(true);
    expect(
      result.cards.some((entry) => entry.category === 'turn' && entry.title === 'Time out'),
    ).toBe(true);
    expect(result.cards.some((entry) => entry.category === 'end')).toBe(true);
  });
});
