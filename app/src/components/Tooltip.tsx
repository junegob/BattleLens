import { useEffect, useState } from 'preact/hooks';

import type { ReferenceEntry } from '../../../coach/src/cards/types';
import { ReferenceCard } from './ReferenceCard';

export interface TooltipProps {
  /** Display text shown on the reference trigger. */
  label: string;
  /** Resolved reference entry; when absent the label is rendered as plain text. */
  entry: ReferenceEntry | null;
  /** Optional explicit tooltip id; otherwise derived deterministically from the entry id. */
  id?: string;
}

/**
 * Hover/focus reference tooltip (FR-026, FR-045):
 * - opens on pointer hover or keyboard focus,
 * - closes on pointer leave, blur, a second click, or Escape,
 * - exposes the reference card with role="tooltip" and aria-describedby.
 */
export function Tooltip({ label, entry, id }: TooltipProps) {
  const [open, setOpen] = useState(false);
  const tipId = id ?? `reference-tip-${(entry?.id ?? label).replace(/[^a-zA-Z0-9_-]/g, '-')}`;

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

  if (!entry) {
    return <span class="reference-plain-label">{label}</span>;
  }

  return (
    <span
      class="reference-tooltip"
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onMouseOver={() => setOpen(true)}
      onMouseOut={(event) => {
        const next = (event as MouseEvent).relatedTarget as Node | null;
        const current = event.currentTarget as HTMLElement | null;
        if (!next || !current || !current.contains(next)) setOpen(false);
      }}
    >
      <button
        type="button"
        class="reference-trigger"
        aria-describedby={open ? tipId : undefined}
        aria-expanded={open}
        onFocus={() => setOpen(true)}
        onBlur={() => setOpen(false)}
        onClick={() => setOpen((value) => !value)}
      >
        {label}
      </button>
      {open && <ReferenceCard entry={entry} id={tipId} />}
    </span>
  );
}
