import { describe, expect, it } from 'vitest';

import { statusNextTickText, toxicStageForSide } from '../../app/src/state/status-info';
import { replayFixture } from '../../coach/src/replay';
import { basicBattle } from '../coach/fixtures/logs';

describe('status next-tick helpers', () => {
  it('computes end-of-turn HP damage from the visible max HP', () => {
    expect(statusNextTickText('brn', 100)).toBe('Next tick: 6 HP (1/16 max HP)');
    expect(statusNextTickText('psn', 100)).toBe('Next tick: 12 HP (1/8 max HP)');
    expect(statusNextTickText('tox', 100, { toxicStage: 1 })).toBe('Next tick: 6 HP (1/16 max HP)');
    expect(statusNextTickText('tox', 100, { toxicStage: 3 })).toBe(
      'Next tick: 18 HP (3/16 max HP, toxic stage 3)',
    );
    expect(statusNextTickText('tox', 100, { toxicStage: 99 })).toBe(
      'Next tick: 90 HP (15/16 max HP, toxic stage 15)',
    );
    expect(statusNextTickText('psn', 15)).toBe('Next tick: 1 HP (1/8 max HP)');
    expect(statusNextTickText('brn', 0)).toBe('Next tick: 1/16 max HP');
  });

  it('reflects revealed or own abilities without inferring unrevealed ones', () => {
    expect(statusNextTickText('brn', 100, { ability: 'Magic Guard' })).toBe(
      'Next tick: 0 HP (Magic Guard)',
    );
    expect(statusNextTickText('tox', 100, { ability: 'Magic Guard', toxicStage: 4 })).toBe(
      'Next tick: 0 HP (Magic Guard)',
    );
    expect(statusNextTickText('psn', 100, { ability: 'Poison Heal' })).toBe(
      'Next tick: heals 12 HP (Poison Heal)',
    );
    expect(statusNextTickText('tox', 100, { ability: 'Poison Heal', toxicStage: 4 })).toBe(
      'Next tick: heals 12 HP (Poison Heal)',
    );
    expect(statusNextTickText('brn', 100, { ability: 'Heatproof' })).toBe(
      'Next tick: 3 HP (1/32 max HP, Heatproof)',
    );
    expect(statusNextTickText('brn', 100, { ability: null })).toBe('Next tick: 6 HP (1/16 max HP)');
  });

  it('reports no tick damage for non-damaging status conditions', () => {
    expect(statusNextTickText('par', 100)).toBe('Next tick: no damage');
    expect(statusNextTickText('slp', 100)).toBe('Next tick: no damage');
    expect(statusNextTickText('frz', 100)).toBe('Next tick: no damage');
    expect(statusNextTickText('confusion', 100)).toBe('Next tick: no damage');
    expect(statusNextTickText('unknown', 100)).toBeNull();
  });

  it('tracks the next toxic stage from logged ticks, resets, and switches', () => {
    const log = basicBattle(
      [
        '|move|p2a: Gyarados|Toxic|p1a: Pikachu',
        '|-status|p1a: Pikachu|tox',
        '|-damage|p1a: Pikachu|94/100 tox|[from] psn',
        '|upkeep',
        '|turn|2',
        '|-damage|p1a: Pikachu|82/100 tox|[from] psn',
        '|upkeep',
      ].join('\n'),
    );
    const { events } = replayFixture(log);
    expect(toxicStageForSide(events, 'self')).toBe(3);
    expect(toxicStageForSide(events, 'opponent')).toBe(1);

    const resetLog = basicBattle(
      [
        '|move|p2a: Gyarados|Toxic|p1a: Pikachu',
        '|-status|p1a: Pikachu|tox',
        '|-damage|p1a: Pikachu|94/100 tox|[from] psn',
        '|-damage|p1a: Pikachu|82/100 tox|[from] psn',
        '|upkeep',
        '|switch|p1a: Charizard|Charizard, M|100/100',
      ].join('\n'),
    );
    const reset = replayFixture(resetLog);
    expect(toxicStageForSide(reset.events, 'self')).toBe(1);
  });
});
