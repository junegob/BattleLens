import type { ComponentChildren } from 'preact';
import { useEffect, useMemo, useState } from 'preact/hooks';

import { getMove } from '../../../coach/src/dex';
import { TypeBadge } from './TypeIcon';

export interface MoveTooltipProps {
  moveName: string;
  id?: string;
  children: ComponentChildren;
}

/**
 * Hover/focus tooltip for an already-added move: category, power, accuracy, PP, priority and
 * the dex effect description. Opens on pointer hover or keyboard focus; Escape or leaving closes.
 */
export function MoveTooltip({ moveName, id, children }: MoveTooltipProps) {
  const [open, setOpen] = useState(false);
  const move = useMemo(() => {
    try {
      const found = getMove(moveName);
      return found?.exists ? found : null;
    } catch {
      return null;
    }
  }, [moveName]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open]);

  if (!move) return <>{children}</>;
  const tipId = id ?? `move-tip-${moveName.replace(/[^a-zA-Z0-9_-]/g, '-').toLowerCase()}`;
  const power = move.basePower > 0 ? String(move.basePower) : '-';
  const accuracy = typeof move.accuracy === 'number' ? `${move.accuracy}%` : 'Always';
  const priority = move.priority > 0 ? `+${move.priority}` : String(move.priority);
  const description = move.shortDesc || move.desc || 'No description available.';

  return (
    <span
      class="move-tooltip-trigger"
      tabIndex={0}
      aria-describedby={open ? tipId : undefined}
      aria-expanded={open}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onMouseOver={() => setOpen(true)}
      onMouseOut={(event) => {
        const next = (event as MouseEvent).relatedTarget as Node | null;
        const current = event.currentTarget as HTMLElement | null;
        if (!next || !current || !current.contains(next)) setOpen(false);
      }}
      onFocus={() => setOpen(true)}
      onBlur={() => setOpen(false)}
    >
      {children}
      {open && (
        <span class="move-detail-card" role="tooltip" id={tipId}>
          <span class="move-detail-head">
            <strong>{move.name}</strong>
            <TypeBadge type={move.type} class="mon-type-chip" />
            <span class="badge picker-meta-badge">{move.category}</span>
          </span>
          <span class="move-detail-stats">
            <span class="move-detail-stat">
              <span>Power</span>
              <strong>{power}</strong>
            </span>
            <span class="move-detail-stat">
              <span>Accuracy</span>
              <strong>{accuracy}</strong>
            </span>
            <span class="move-detail-stat">
              <span>PP</span>
              <strong>{move.pp}</strong>
            </span>
            <span class="move-detail-stat">
              <span>Priority</span>
              <strong>{priority}</strong>
            </span>
          </span>
          <span class="move-detail-desc">{description}</span>
        </span>
      )}
    </span>
  );
}
