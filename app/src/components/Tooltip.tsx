import type { JSX } from 'preact';
import { useEffect, useRef, useState } from 'preact/hooks';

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

const VIEWPORT_MARGIN = 8;
const TOOLTIP_GAP = 6;
const MAX_TOOLTIP_WIDTH_REM = 26;
const MAX_TOOLTIP_HEIGHT_REM = 24;

function computeTooltipStyle(trigger: HTMLElement): JSX.CSSProperties {
  const viewportWidth = document.documentElement.clientWidth || window.innerWidth || 1024;
  const viewportHeight = document.documentElement.clientHeight || window.innerHeight || 768;
  const rootFontSize =
    typeof getComputedStyle === 'function'
      ? Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
      : 16;
  const rect = trigger.getBoundingClientRect();
  const width = Math.min(MAX_TOOLTIP_WIDTH_REM * rootFontSize, viewportWidth * 0.8);
  const left = Math.max(
    VIEWPORT_MARGIN,
    Math.min(rect.left, viewportWidth - VIEWPORT_MARGIN - width),
  );
  const maxAvailableHeight = Math.min(
    MAX_TOOLTIP_HEIGHT_REM * rootFontSize,
    Math.max(120, viewportHeight - VIEWPORT_MARGIN * 2),
  );
  const spaceBelow = viewportHeight - VIEWPORT_MARGIN - (rect.bottom + TOOLTIP_GAP);
  const spaceAbove = rect.top - TOOLTIP_GAP - VIEWPORT_MARGIN;
  const placeBelow = spaceBelow >= Math.min(maxAvailableHeight, 220) || spaceBelow >= spaceAbove;
  if (placeBelow) {
    return {
      top: `${rect.bottom + TOOLTIP_GAP}px`,
      bottom: 'auto',
      left: `${left}px`,
      width: `${width}px`,
      maxHeight: `${Math.min(maxAvailableHeight, Math.max(80, spaceBelow))}px`,
    };
  }
  return {
    top: 'auto',
    bottom: `${viewportHeight - rect.top + TOOLTIP_GAP}px`,
    left: `${left}px`,
    width: `${width}px`,
    maxHeight: `${Math.min(maxAvailableHeight, Math.max(80, spaceAbove))}px`,
  };
}

/**
 * Hover/focus reference tooltip (FR-026, FR-045):
 * - opens on pointer hover or keyboard focus,
 * - closes on pointer leave, blur, a second click, or Escape,
 * - exposes the reference card with role="tooltip" and aria-describedby,
 * - positions the fixed card relative to the viewport so scroll containers cannot clip it.
 */
export function Tooltip({ label, entry, id }: TooltipProps) {
  const [open, setOpen] = useState(false);
  const [position, setPosition] = useState<JSX.CSSProperties | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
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

  useEffect(() => {
    if (!open) {
      setPosition(null);
      return undefined;
    }
    const updatePosition = () => {
      const trigger = triggerRef.current;
      if (!trigger) return;
      const next = computeTooltipStyle(trigger);
      setPosition((current) =>
        current && JSON.stringify(current) === JSON.stringify(next) ? current : next,
      );
    };
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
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
        ref={triggerRef}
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
      {open && <ReferenceCard entry={entry} id={tipId} style={position ?? undefined} />}
    </span>
  );
}
