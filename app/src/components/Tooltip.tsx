import { render, type ComponentChildren, type JSX } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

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
 * Render floating tooltip content into document.body so it sits above every panel, sticky bar,
 * modal and overflow-clipped container regardless of ancestor transforms or stacking contexts.
 */
export function TooltipPortal({ children }: { children: ComponentChildren }) {
  const hostRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const host = document.createElement('div');
    host.className = 'tooltip-portal-host';
    document.body.appendChild(host);
    hostRef.current = host;
    return () => {
      hostRef.current = null;
      render(null, host);
      host.remove();
    };
  }, []);

  useLayoutEffect(() => {
    if (hostRef.current) render(children, hostRef.current);
  });

  return null;
}

const VIEWPORT_MARGIN = 8;
const TOOLTIP_GAP = 6;
const MAX_TOOLTIP_WIDTH_REM = 26;

export interface FloatingTooltipOptions {
  maxWidthRem?: number;
  gap?: number;
  viewportMargin?: number;
  /** Preferred vertical placement; defaults to automatic viewport fitting. */
  placement?: 'auto' | 'above' | 'below';
  /** Horizontal alignment relative to the trigger; defaults to start-aligned. */
  align?: 'start' | 'center';
  /** Initial height estimate before the card is measured. */
  estimatedHeight?: number;
  /** Optional container bounds to keep the card inside. */
  boundary?: () => DOMRect | null;
}

function computeTooltipStyle(
  trigger: HTMLElement,
  cardHeight: number | null,
  options: FloatingTooltipOptions = {},
): JSX.CSSProperties {
  const viewportMargin = options.viewportMargin ?? VIEWPORT_MARGIN;
  const gap = options.gap ?? TOOLTIP_GAP;
  const maxWidthRem = options.maxWidthRem ?? MAX_TOOLTIP_WIDTH_REM;
  const viewportWidth = document.documentElement.clientWidth || window.innerWidth || 1024;
  const viewportHeight = document.documentElement.clientHeight || window.innerHeight || 768;
  const rootFontSize =
    typeof getComputedStyle === 'function'
      ? Number.parseFloat(getComputedStyle(document.documentElement).fontSize) || 16
      : 16;
  const rect = trigger.getBoundingClientRect();
  const boundary = options.boundary?.() ?? null;
  const minLeft = boundary ? Math.max(viewportMargin, boundary.left + 4) : viewportMargin;
  const maxRight = boundary
    ? Math.min(viewportWidth - viewportMargin, boundary.right - 4)
    : viewportWidth - viewportMargin;
  const availableWidth = Math.max(60, maxRight - minLeft);
  const width = Math.max(
    60,
    Math.min(maxWidthRem * rootFontSize, viewportWidth * 0.8, availableWidth),
  );
  const left =
    options.align === 'center'
      ? Math.max(minLeft, Math.min(rect.left + rect.width / 2 - width / 2, maxRight - width))
      : Math.max(viewportMargin, Math.min(rect.left, viewportWidth - viewportMargin - width));
  const estimatedHeight = cardHeight ?? options.estimatedHeight ?? 240;
  const topBelow = rect.bottom + gap;
  const topAbove = rect.top - gap - estimatedHeight;
  let top: number;
  if (options.placement === 'above' || options.placement === 'below') {
    if (cardHeight !== null) {
      if (options.placement === 'below') {
        top = topBelow + cardHeight <= viewportHeight - viewportMargin ? topBelow : topAbove;
      } else {
        top = topAbove >= viewportMargin ? topAbove : topBelow;
      }
      if (cardHeight <= viewportHeight - viewportMargin * 2) {
        top = Math.max(viewportMargin, Math.min(top, viewportHeight - viewportMargin - cardHeight));
      } else {
        top = viewportMargin;
      }
    } else {
      top = options.placement === 'below' ? topBelow : topAbove;
      top = Math.max(
        viewportMargin,
        Math.min(
          top,
          viewportHeight -
            viewportMargin -
            Math.min(estimatedHeight, viewportHeight - viewportMargin * 2),
        ),
      );
    }
  } else if (cardHeight !== null) {
    const fitsBelow = topBelow + cardHeight <= viewportHeight - viewportMargin;
    const fitsAbove = topAbove >= viewportMargin;
    if (fitsBelow) {
      top = topBelow;
    } else if (fitsAbove) {
      top = topAbove;
    } else if (cardHeight <= viewportHeight - viewportMargin * 2) {
      top = Math.max(
        viewportMargin,
        Math.min(topBelow, viewportHeight - viewportMargin - cardHeight),
      );
    } else {
      top = viewportMargin;
    }
  } else {
    const spaceBelow = viewportHeight - viewportMargin - topBelow;
    const spaceAbove = rect.top - gap - viewportMargin;
    top = spaceBelow >= 240 || spaceBelow >= spaceAbove ? topBelow : topAbove;
    top = Math.max(
      viewportMargin,
      Math.min(
        top,
        viewportHeight -
          viewportMargin -
          Math.min(estimatedHeight, viewportHeight - viewportMargin * 2),
      ),
    );
  }
  return {
    top: `${top}px`,
    bottom: 'auto',
    left: `${left}px`,
    width: `${width}px`,
  };
}

/**
 * Dismiss a hover/focus tooltip if the pointer moves outside its trigger (or the trigger becomes
 * disabled) even when a battle re-render replaced the hovered element before mouseout fired.
 */
export function useDismissStaleHover(
  open: boolean,
  triggerRef: { current: HTMLElement | null },
  onDismiss: () => void,
): void {
  const dismissRef = useRef(onDismiss);
  dismissRef.current = onDismiss;
  useEffect(() => {
    if (!open) return undefined;
    const onPointerMove = (event: Event) => {
      const trigger = triggerRef.current;
      if (!trigger) {
        dismissRef.current();
        return;
      }
      if (trigger.matches(':disabled') || trigger.getAttribute('aria-disabled') === 'true') {
        dismissRef.current();
        return;
      }
      const target = event.target;
      if (target instanceof Node && (target === trigger || trigger.contains(target))) return;
      dismissRef.current();
    };
    document.addEventListener('pointermove', onPointerMove, true);
    return () => document.removeEventListener('pointermove', onPointerMove, true);
  }, [open, triggerRef]);
}

/**
 * Position a fixed floating card relative to its trigger, measuring the rendered card so it opens
 * fully inside the viewport above other content and without an internal scrollbar.
 */
export function useFloatingTooltipPosition(
  open: boolean,
  triggerRef: { current: HTMLElement | null },
  cardRef: { current: HTMLElement | null },
  options: FloatingTooltipOptions = {},
): JSX.CSSProperties | null {
  const [position, setPosition] = useState<JSX.CSSProperties | null>(null);
  const maxWidthRem = options.maxWidthRem;
  const gap = options.gap;
  const viewportMargin = options.viewportMargin;

  const updatePosition = () => {
    const trigger = triggerRef.current;
    if (!trigger) return;
    const card = cardRef.current;
    const next = computeTooltipStyle(trigger, card ? card.getBoundingClientRect().height : null, {
      maxWidthRem,
      gap,
      viewportMargin,
    });
    setPosition((current) =>
      current && JSON.stringify(current) === JSON.stringify(next) ? current : next,
    );
  };

  useLayoutEffect(() => {
    if (!open) {
      setPosition(null);
      return undefined;
    }
    updatePosition();
    window.addEventListener('resize', updatePosition);
    window.addEventListener('scroll', updatePosition, true);
    return () => {
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('scroll', updatePosition, true);
    };
  }, [open]);

  useLayoutEffect(() => {
    if (open) updatePosition();
  });

  return position;
}

export interface FloatingTooltipCardProps extends FloatingTooltipOptions {
  open: boolean;
  triggerRef: { current: HTMLElement | null };
  className: string;
  id: string;
  children: ComponentChildren;
}

/**
 * Shared portaled tooltip card positioned against its trigger. Every tooltip renders through this
 * component so no panel, modal, sticky bar or transformed ancestor can cover it.
 */
export function FloatingTooltipCard({
  open,
  triggerRef,
  className,
  id,
  children,
  ...options
}: FloatingTooltipCardProps) {
  const cardRef = useRef<HTMLSpanElement>(null);
  const position = useFloatingTooltipPosition(open, triggerRef, cardRef, options);
  if (!open || !position) return null;
  return (
    <TooltipPortal>
      <span ref={cardRef} class={className} role="tooltip" id={id} style={position}>
        {children}
      </span>
    </TooltipPortal>
  );
}

/**
 * Position a fixed reference card relative to its trigger, measuring the rendered card so it opens
 * fully inside the viewport above other content and without an internal scrollbar.
 */
export function useReferenceTooltipPosition(
  open: boolean,
  triggerRef: { current: HTMLElement | null },
  cardRef: { current: HTMLDivElement | null },
): JSX.CSSProperties | null {
  return useFloatingTooltipPosition(open, triggerRef, cardRef);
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
  const containerRef = useRef<HTMLSpanElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const position = useReferenceTooltipPosition(open, triggerRef, cardRef);
  useDismissStaleHover(open, containerRef, () => setOpen(false));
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
      ref={containerRef}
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
      {open && position && (
        <TooltipPortal>
          <ReferenceCard
            entry={entry}
            id={tipId}
            style={position}
            elementRef={(node) => {
              cardRef.current = node;
            }}
          />
        </TooltipPortal>
      )}
    </span>
  );
}
