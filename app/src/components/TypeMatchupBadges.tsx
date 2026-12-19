import { render, type ComponentChildren, type JSX } from 'preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

import {
  computeTypeComboMatchups,
  formatTypeMultiplier,
  type TypeMultiplierEntry,
} from '../../../coach/src/rules/type-matchups';
import { TypeBadge } from './TypeIcon';
import { useDismissStaleHover, useFloatingTooltipPosition } from './Tooltip';

export interface TypeMatchupBadgesProps {
  /** Type(s) of the Pokemon; every badge in the group shares the combined matchup card. */
  types: readonly string[];
  /** Type badge class, for example `mon-type-chip`. */
  badgeClass?: string;
  /** Class for the group wrapper (preserves existing layout classes such as `preview-types`). */
  class?: string;
  /** Optional content rendered inside the group before the badges (for example a Tera crystal). */
  leading?: ComponentChildren;
  /** Explicit tooltip id so repeated type combos on one screen keep unique ids. */
  id?: string;
  /**
   * When false, renders a hover-only span trigger for use inside another button or label
   * (for example species search cards and lobby team options) where nested buttons are invalid.
   */
  interactive?: boolean;
}

/**
 * Render a fixed tooltip into document.body so overflow-clipped battle panels, preview cards and
 * scroll containers can never cut it off.
 */
function BodyPortal({ children }: { children: ComponentChildren }) {
  const hostRef = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const host = document.createElement('div');
    host.className = 'type-matchup-tooltip-host';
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

function MatchupEntries({
  entries,
  showMultiplier,
}: {
  entries: readonly TypeMultiplierEntry[];
  showMultiplier: boolean;
}) {
  if (entries.length === 0) return <span class="type-matchup-none">None</span>;
  return (
    <>
      {entries.map((entry) => (
        <span
          class="type-matchup-entry"
          data-type={entry.type}
          data-multiplier={entry.multiplier}
          key={entry.type}
        >
          <TypeBadge type={entry.type} class="type-matchup-badge" />
          {showMultiplier && (
            <span class="type-matchup-multiplier">{formatTypeMultiplier(entry.multiplier)}</span>
          )}
        </span>
      ))}
    </>
  );
}

function TypeMatchupCard({
  matchup,
  id,
  style,
  elementRef,
}: {
  matchup: NonNullable<ReturnType<typeof computeTypeComboMatchups>>;
  id: string;
  style: JSX.CSSProperties;
  elementRef: (node: HTMLDivElement | null) => void;
}) {
  return (
    <div
      class="type-matchup-card"
      role="tooltip"
      id={id}
      data-types={matchup.types.join(',')}
      style={style}
      ref={elementRef}
    >
      <div class="type-matchup-card-head">
        <span class="type-matchup-card-badges">
          {matchup.types.map((type) => (
            <TypeBadge type={type} class="type-matchup-head-badge" key={type} />
          ))}
        </span>
        <span class="type-matchup-card-title">Type matchups</span>
      </div>
      <dl class="type-matchup-rows">
        <div class="type-matchup-row" data-matchup="weak">
          <dt>Weak to</dt>
          <dd>
            <MatchupEntries entries={matchup.weakTo} showMultiplier />
          </dd>
        </div>
        <div class="type-matchup-row" data-matchup="resist">
          <dt>Resists</dt>
          <dd>
            <MatchupEntries entries={matchup.resists} showMultiplier />
          </dd>
        </div>
        <div class="type-matchup-row" data-matchup="immune">
          <dt>Immune to</dt>
          <dd>
            <MatchupEntries entries={matchup.immuneTo} showMultiplier={false} />
          </dd>
        </div>
        <div class="type-matchup-row" data-matchup="strong">
          <dt>Strong against</dt>
          <dd>
            {matchup.strongAgainst.length === 0 ? (
              <span class="type-matchup-none">None</span>
            ) : (
              matchup.strongAgainst.map((type) => (
                <span class="type-matchup-entry" data-type={type} key={type}>
                  <TypeBadge type={type} class="type-matchup-badge" />
                </span>
              ))
            )}
          </dd>
        </div>
      </dl>
    </div>
  );
}

/**
 * Pokemon type badge group whose hover/focus card shows what the single type or dual type combo is
 * weak to, resists, is immune to, and can hit super effectively.
 */
export function TypeMatchupBadges({
  types,
  badgeClass,
  class: className,
  leading,
  id,
  interactive = true,
}: TypeMatchupBadgesProps) {
  const displayTypes = types
    .map((type) => String(type ?? '').trim())
    .filter((type, index, all) => type.length > 0 && all.indexOf(type) === index);
  const matchup = computeTypeComboMatchups(displayTypes);
  const [open, setOpen] = useState(false);
  const triggerRef = useRef<HTMLElement | null>(null);
  const cardRef = useRef<HTMLDivElement | null>(null);
  const position = useFloatingTooltipPosition(open && matchup !== null, triggerRef, cardRef, {
    maxWidthRem: 21,
  });
  useDismissStaleHover(open, triggerRef, () => setOpen(false));
  const slug = displayTypes
    .join('-')
    .toLowerCase()
    .replace(/[^a-z0-9_-]/g, '');
  const tipId = id ?? `type-matchup-tip-${slug}`;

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

  if (displayTypes.length === 0) return null;

  const groupClass = className ? `type-matchup-group ${className}` : 'type-matchup-group';
  const badges = displayTypes.map((type) => (
    <TypeBadge type={type} class={badgeClass} key={type} />
  ));

  // Unknown or Stellar-only types still render their badges, just without a chart tooltip.
  if (!matchup) {
    return (
      <span class={groupClass}>
        {leading}
        {badges}
      </span>
    );
  }

  return (
    <span
      class={groupClass}
      onMouseEnter={() => setOpen(true)}
      onMouseOver={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onMouseOut={(event) => {
        const next = (event as MouseEvent).relatedTarget as Node | null;
        const current = event.currentTarget as HTMLElement | null;
        if (!next || !current || !current.contains(next)) setOpen(false);
      }}
    >
      {leading}
      {interactive ? (
        <button
          ref={(node) => {
            triggerRef.current = node;
          }}
          type="button"
          class="type-matchup-trigger"
          aria-label={`${matchup.types.join(' / ')} type matchups`}
          aria-describedby={open && position ? tipId : undefined}
          aria-expanded={open}
          onFocus={() => setOpen(true)}
          onBlur={() => setOpen(false)}
          onClick={() => setOpen((value) => !value)}
        >
          {badges}
        </button>
      ) : (
        <span
          ref={(node) => {
            triggerRef.current = node;
          }}
          class="type-matchup-trigger type-matchup-trigger-static"
          aria-label={`${matchup.types.join(' / ')} type matchups`}
          aria-describedby={open && position ? tipId : undefined}
        >
          {badges}
        </span>
      )}
      {open && position && (
        <BodyPortal>
          <TypeMatchupCard
            matchup={matchup}
            id={tipId}
            style={position}
            elementRef={(node) => {
              cardRef.current = node;
            }}
          />
        </BodyPortal>
      )}
    </span>
  );
}
