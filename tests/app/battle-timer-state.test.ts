import { describe, expect, it } from 'vitest';

import { tickTimerState } from '../../app/src/state/battle-timer';

describe('tickTimerState', () => {
  it('decrements turn and total seconds while active outside grace', () => {
    expect(
      tickTimerState({ turnSecondsLeft: 120, totalSecondsLeft: 300, inGrace: false }, 1),
    ).toEqual({ turnSecondsLeft: 119, totalSecondsLeft: 299, inGrace: false });
  });

  it('holds total time during grace and stops the turn timer at one second', () => {
    expect(
      tickTimerState({ turnSecondsLeft: 30, totalSecondsLeft: 300, inGrace: true }, 2),
    ).toEqual({ turnSecondsLeft: 28, totalSecondsLeft: 300, inGrace: true });
    expect(tickTimerState({ turnSecondsLeft: 2, totalSecondsLeft: 5, inGrace: false }, 5)).toEqual({
      turnSecondsLeft: 1,
      totalSecondsLeft: 0,
      inGrace: false,
    });
    expect(tickTimerState({ turnSecondsLeft: 1, totalSecondsLeft: 5, inGrace: false }, 3)).toEqual({
      turnSecondsLeft: 1,
      totalSecondsLeft: 5,
      inGrace: false,
    });
  });

  it('leaves pending and inactive timers unchanged', () => {
    expect(tickTimerState(null)).toBeNull();
    const pending = { turnSecondsLeft: null, totalSecondsLeft: null, inGrace: false };
    expect(tickTimerState(pending, 4)).toBe(pending);
  });
});
