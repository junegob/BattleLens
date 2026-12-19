// Local display-only battle timer countdown helper. Server updates remain authoritative and
// the local ticker never sends protocol messages.

import type { TimerState } from '../../../coach/src/protocol/types';

/** Advance a displayed timer by whole elapsed seconds while the player is choosing. */
export function tickTimerState(timer: TimerState | null, elapsedSeconds = 1): TimerState | null {
  if (!timer) return null;
  const wholeSeconds = Math.max(0, Math.floor(elapsedSeconds));
  if (wholeSeconds <= 0) return timer;
  if (timer.turnSecondsLeft === null || timer.turnSecondsLeft <= 1) return timer;
  const turnSecondsLeft = Math.max(1, timer.turnSecondsLeft - wholeSeconds);
  const totalSecondsLeft =
    !timer.inGrace && timer.totalSecondsLeft !== null && timer.totalSecondsLeft > 0
      ? Math.max(0, timer.totalSecondsLeft - wholeSeconds)
      : timer.totalSecondsLeft;
  if (turnSecondsLeft === timer.turnSecondsLeft && totalSecondsLeft === timer.totalSecondsLeft) {
    return timer;
  }
  return { ...timer, turnSecondsLeft, totalSecondsLeft };
}
