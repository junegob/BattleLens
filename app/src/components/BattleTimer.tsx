import { useEffect, useRef, useState } from 'preact/hooks';
import { FloatingTooltipCard, useDismissStaleHover } from './Tooltip';

import type { TimerState } from '../../../coach/src/protocol/types';
import { tickTimerState } from '../state/battle-timer';
import { Icon } from './Icon';

export interface BattleTimerProps {
  timer: TimerState | null;
  /** True while it is the player's turn to choose and the timer should count down locally. */
  ticking?: boolean;
  /** True when the player can explicitly start or stop the battle timer. */
  canToggle?: boolean;
  onToggle?: () => void;
}

function timerClockNow(): number {
  return typeof performance !== 'undefined' && typeof performance.now === 'function'
    ? performance.now()
    : Date.now();
}

/** Compact hourglass timer control with a local display-only countdown and timer toggle. */
export function BattleTimer({
  timer,
  ticking = false,
  canToggle = false,
  onToggle,
}: BattleTimerProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLSpanElement>(null);
  const [displayTimer, setDisplayTimer] = useState<TimerState | null>(timer);
  const timerKey = timer
    ? `${timer.turnSecondsLeft ?? ''}|${timer.totalSecondsLeft ?? ''}|${timer.inGrace ? '1' : '0'}`
    : 'none';
  const toggleEnabled = canToggle && Boolean(onToggle);
  useDismissStaleHover(open, triggerRef, () => setOpen(false));

  useEffect(() => {
    setDisplayTimer(timer);
    // Server timer snapshots are identified by their values; a new object with identical
    // values must not reset the local one-second countdown.
  }, [timerKey]);

  useEffect(() => {
    if (timerKey === 'none' || !ticking) return undefined;
    if (typeof window === 'undefined' || typeof window.requestAnimationFrame !== 'function') {
      return undefined;
    }
    let frame = 0;
    let last = timerClockNow();
    const step = () => {
      const elapsed = Math.floor((timerClockNow() - last) / 1000);
      if (elapsed > 0) {
        last += elapsed * 1000;
        setDisplayTimer((previous) => tickTimerState(previous, elapsed));
      }
      frame = window.requestAnimationFrame(step);
    };
    frame = window.requestAnimationFrame(step);
    return () => {
      if (typeof window.cancelAnimationFrame === 'function') {
        window.cancelAnimationFrame(frame);
      }
    };
  }, [timerKey, ticking]);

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

  const secondsText = (value: number | null): string => (value === null ? '—' : `${value}s`);
  const summary = displayTimer
    ? displayTimer.turnSecondsLeft !== null
      ? `${displayTimer.turnSecondsLeft}s`
      : 'On'
    : 'Not active';
  const baseLabel = displayTimer
    ? `Battle timer: turn timer ${displayTimer.turnSecondsLeft !== null ? `${displayTimer.turnSecondsLeft} seconds` : 'pending'}, total time ${displayTimer.totalSecondsLeft !== null ? `${displayTimer.totalSecondsLeft} seconds` : 'pending'}, grace period ${displayTimer.inGrace ? 'yes' : 'no'}`
    : 'Battle timer: not active';
  const label = toggleEnabled
    ? `${baseLabel}. Click to ${displayTimer ? 'stop' : 'start'} timer.`
    : baseLabel;
  const tipId = 'battle-timer-tip';
  const critical = Boolean(
    ticking &&
    displayTimer &&
    displayTimer.turnSecondsLeft !== null &&
    displayTimer.turnSecondsLeft <= 10,
  );

  return (
    <span
      ref={triggerRef}
      class={`battle-timer${displayTimer ? ' is-active' : ''}${ticking && displayTimer ? ' is-ticking' : ''}${critical ? ' is-critical' : ''}`}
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
        aria-disabled={toggleEnabled ? undefined : 'true'}
        title={
          toggleEnabled ? (displayTimer ? 'Stop battle timer' : 'Start battle timer') : undefined
        }
        aria-describedby={open ? tipId : undefined}
        aria-expanded={open}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={() => {
          if (toggleEnabled) onToggle?.();
        }}
      >
        <Icon name="hourglass" class="battle-timer-icon" />
        <span class="battle-timer-value">{summary}</span>
      </button>
      <FloatingTooltipCard
        open={open}
        triggerRef={triggerRef}
        className="battle-timer-tooltip"
        id={tipId}
        maxWidthRem={14}
      >
        <strong>Battle timer</strong>
        {displayTimer ? (
          <dl class="battle-timer-details">
            <div>
              <dt>Turn timer</dt>
              <dd>{secondsText(displayTimer.turnSecondsLeft)}</dd>
            </div>
            <div>
              <dt>Total time</dt>
              <dd>{secondsText(displayTimer.totalSecondsLeft)}</dd>
            </div>
            <div>
              <dt>Grace period</dt>
              <dd>{displayTimer.inGrace ? 'Yes' : 'No'}</dd>
            </div>
          </dl>
        ) : (
          <span>Timer: not active</span>
        )}
        {toggleEnabled && (
          <span class="battle-timer-action">
            {displayTimer ? 'Click to stop timer' : 'Click to start timer'}
          </span>
        )}
      </FloatingTooltipCard>
    </span>
  );
}
