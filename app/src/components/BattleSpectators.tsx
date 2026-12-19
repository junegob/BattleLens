import { useEffect, useRef, useState } from 'preact/hooks';
import { FloatingTooltipCard, useDismissStaleHover } from './Tooltip';

export interface BattleSpectatorsProps {
  names: readonly string[];
}

/** Compact spectator counter with a hover/focus list of spectator names. */
export function BattleSpectators({ names }: BattleSpectatorsProps) {
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLSpanElement>(null);
  useDismissStaleHover(open, triggerRef, () => setOpen(false));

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

  if (names.length === 0) return null;

  const count = names.length;
  const heading = count === 1 ? '1 spectator' : `${count} spectators`;
  const tipId = 'battle-spectators-tip';

  return (
    <span
      ref={triggerRef}
      class="battle-spectators"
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
        class="battle-spectators-trigger"
        aria-label={`${heading}: show names`}
        aria-describedby={open ? tipId : undefined}
        aria-expanded={open}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={() => setOpen((value) => !value)}
      >
        <span class="battle-spectators-label">Spectators</span>
        <span class="battle-spectators-count">{count}</span>
      </button>
      <FloatingTooltipCard
        open={open}
        triggerRef={triggerRef}
        className="battle-spectators-tooltip"
        id={tipId}
        maxWidthRem={14}
      >
        <strong>{heading}</strong>
        <span class="battle-spectators-names">
          {names.map((name) => (
            <span class="battle-spectator-name" key={name}>
              {name}
            </span>
          ))}
        </span>
      </FloatingTooltipCard>
    </span>
  );
}
