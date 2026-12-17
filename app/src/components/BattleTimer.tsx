import { useEffect, useState } from 'preact/hooks';

import type { TimerState } from '../../../coach/src/protocol/types';
import { Icon } from './Icon';

export interface BattleTimerProps {
  timer: TimerState | null;
}

/** Compact hourglass timer control with full timer details on hover/focus. */
export function BattleTimer({ timer }: BattleTimerProps) {
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open]);

  const summary = timer ? `${timer.turnSecondsLeft ?? '-'}s` : 'Not active';
  const label = timer
    ? `Battle timer: turn timer ${timer.turnSecondsLeft ?? '-'} seconds, total time ${timer.totalSecondsLeft ?? '-'} seconds, grace period ${timer.inGrace ? 'yes' : 'no'}`
    : 'Battle timer: not active';
  const tipId = 'battle-timer-tip';

  return (
    <span
      class="battle-timer"
      onMouseEnter={() => setOpen(true)}
      onMouseOver={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onMouseOut={(event) => {
        const next = (event as MouseEvent).relatedTarget as Node | null;
        const current = event.currentTarget as HTMLElement | null;
        if (!next || !current || !current.contains(next)) setOpen(false);
      }}
    >
      <button
        type="button"
        class="battle-timer-trigger"
        aria-label={label}
        aria-describedby={open ? tipId : undefined}
        aria-expanded={open}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={() => setOpen((value) => !value)}
      >
        <Icon name="hourglass" class="battle-timer-icon" />
        <span class="battle-timer-value">{summary}</span>
      </button>
      {open && (
        <span class="battle-timer-tooltip" role="tooltip" id={tipId}>
          <strong>Battle timer</strong>
          {timer ? (
            <dl class="battle-timer-details">
              <div>
                <dt>Turn timer</dt>
                <dd>{timer.turnSecondsLeft ?? '-'}s</dd>
              </div>
              <div>
                <dt>Total time</dt>
                <dd>{timer.totalSecondsLeft ?? '-'}s</dd>
              </div>
              <div>
                <dt>Grace period</dt>
                <dd>{timer.inGrace ? 'Yes' : 'No'}</dd>
              </div>
            </dl>
          ) : (
            <span>Timer: not active</span>
          )}
        </span>
      )}
    </span>
  );
}
