import { useEffect, useRef, useState } from 'preact/hooks';
import { Icons } from '@pkmn/img';

import { getSpeciesTypes } from '../../../teambuilder/src/monotype';
import { useSpriteSrc } from './SpeciesSprite';
import { useDismissStaleHover, useFloatingTooltipPosition } from './Tooltip';
import { TypeBadge } from './TypeIcon';
import type { OwnPokemonMoveView } from '../state/own-pokemon';

export interface TeamStripMember {
  species: string;
  /** Placeholder for an unrevealed opponent team slot. */
  unknown?: boolean;
  /** Revealed or own-side nickname when it differs from the species name. */
  nickname?: string | null;
  shiny?: boolean;
  active?: boolean;
  fainted?: boolean;
  /** Short HP text when the player is allowed to know it (own team or a revealed opponent). */
  hpLabel?: string | null;
  /** Remaining HP percentage for the at-a-glance bar, or null when unknown/fainted. */
  hpPercent?: number | null;
  status?: string | null;
  /** True when HP/status are actually revealed (own team or an opponent that has been active). */
  healthKnown?: boolean;
  /** Known moves for the player's own Pokemon (from request data or a saved set). */
  moves?: readonly OwnPokemonMoveView[];
  /** 1-based party slot to switch to; present only when the member can be switched in now. */
  switchSlot?: number | null;
}

export interface BattleTeamStripProps {
  side: 'self' | 'opponent';
  members: readonly TeamStripMember[];
  /** Expected party size; opponent slots beyond known members render as ? sprites. */
  totalSlots?: number;
  disabled?: boolean;
  onChooseSwitch?: (slot: number) => void;
  /** Right-click handler for opening own Pokemon details from a team-strip icon. */
  onMemberContextMenu?: (event: MouseEvent, member: TeamStripMember) => void;
}

const STATUS_LABEL: Record<string, string> = {
  brn: 'Burn',
  par: 'Paralysis',
  psn: 'Poison',
  tox: 'Badly poisoned',
  slp: 'Sleep',
  frz: 'Frozen',
};

const STATUS_SHORT: Record<string, string> = {
  brn: 'BRN',
  par: 'PAR',
  psn: 'PSN',
  tox: 'TOX',
  slp: 'SLP',
  frz: 'FRZ',
};

function hpTone(percent: number): 'high' | 'mid' | 'low' {
  if (percent > 50) return 'high';
  if (percent > 20) return 'mid';
  return 'low';
}

function safeTypes(species: string): string[] {
  try {
    return getSpeciesTypes(species);
  } catch {
    return [];
  }
}

function memberDisplayName(member: TeamStripMember): string {
  const nickname = (member.nickname ?? '').trim();
  if (!nickname) return member.species;
  const normalize = (value: string) => value.toLowerCase().replace(/[^a-z0-9]/g, '');
  return normalize(nickname) === normalize(member.species) ? member.species : nickname;
}

function iconDimensions(icon: { css?: Record<string, string | number> }): {
  width: number;
  height: number;
} {
  const width =
    typeof icon.css?.width === 'string'
      ? Number.parseInt(icon.css.width, 10)
      : Number(icon.css?.width);
  const height =
    typeof icon.css?.height === 'string'
      ? Number.parseInt(icon.css.height, 10)
      : Number(icon.css?.height);
  return {
    width: Number.isFinite(width) && width > 0 ? width : 40,
    height: Number.isFinite(height) && height > 0 ? height : 30,
  };
}

function TeamIconArt({ side, member }: { side: 'self' | 'opponent'; member: TeamStripMember }) {
  if (member.unknown) {
    return (
      <span class="battle-team-icon-art battle-team-icon-unknown" aria-hidden="true">
        ?
      </span>
    );
  }
  const icon = Icons.getPokemon(member.species, {
    side: side === 'self' ? 'p1' : 'p2',
    fainted: member.fainted === true,
  });
  const src = useSpriteSrc(icon?.url ?? null);
  if (!icon || !src) {
    return <span class="battle-team-icon-art battle-team-icon-placeholder" aria-hidden="true" />;
  }
  const { width, height } = iconDimensions(icon);
  return (
    <span
      class="battle-team-icon-art"
      aria-hidden="true"
      style={{
        width: `${width}px`,
        height: `${height}px`,
        backgroundImage: `url(${src})`,
        backgroundPosition: `${icon.left}px ${icon.top}px`,
      }}
    />
  );
}

/**
 * Tiny party strip shown above the opponent's active box and below the player's active box.
 * Hovering or focusing an icon shows quick info; clicking an available own bench icon switches to
 * that Pokemon through the same explicit switch action as the switch cards.
 */
export function BattleTeamStrip({
  side,
  members,
  totalSlots,
  disabled = false,
  onChooseSwitch,
  onMemberContextMenu,
}: BattleTeamStripProps) {
  const [openIndex, setOpenIndex] = useState<number | null>(null);
  const slotRefs = useRef<Array<HTMLElement | null>>([]);
  const tooltipRef = useRef<HTMLSpanElement | null>(null);
  const triggerRef = useRef<HTMLElement | null>(null);
  triggerRef.current = openIndex !== null ? (slotRefs.current[openIndex] ?? null) : null;
  const tooltipPosition = useFloatingTooltipPosition(openIndex !== null, triggerRef, tooltipRef, {
    maxWidthRem: 13,
    placement: side === 'self' ? 'above' : 'below',
    align: 'center',
    estimatedHeight: 90,
    boundary: () => triggerRef.current?.closest('.battle-actives')?.getBoundingClientRect() ?? null,
  });
  useDismissStaleHover(openIndex !== null, triggerRef, () => setOpenIndex(null));

  useEffect(() => {
    if (openIndex === null) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpenIndex(null);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [openIndex]);

  const visibleMembers: TeamStripMember[] = [...members];
  if (side === 'opponent' && typeof totalSlots === 'number') {
    const slots = Math.max(0, Math.floor(totalSlots));
    while (visibleMembers.length < slots) {
      visibleMembers.push({ species: '', unknown: true, healthKnown: false });
    }
  }
  if (visibleMembers.length === 0) return null;

  const label = side === 'self' ? 'Your team' : 'Opponent team';

  return (
    <div class={`battle-team-strip battle-team-strip-${side}`} role="group" aria-label={label}>
      {visibleMembers.map((member, index) => {
        const open = openIndex === index;
        const tipId = `battle-${side}-team-tip-${index}`;
        const types = member.unknown ? [] : safeTypes(member.species);
        const displayName = member.unknown ? 'Unknown' : memberDisplayName(member);
        const hasNickname = !member.unknown && displayName !== member.species;
        const clickable =
          side === 'self' &&
          !disabled &&
          !member.fainted &&
          !member.active &&
          typeof member.switchSlot === 'number';
        const stateLabel = member.unknown
          ? 'Unknown'
          : member.fainted
            ? 'Fainted'
            : member.active
              ? 'Active'
              : clickable
                ? 'Ready'
                : 'On bench';
        const statusKey = member.status ? member.status.toLowerCase() : null;
        const statusText = member.status ? (STATUS_LABEL[statusKey ?? ''] ?? member.status) : null;
        const showMeta = Boolean(member.hpLabel) || member.healthKnown === true;
        const barKnown =
          member.healthKnown === true &&
          typeof member.hpPercent === 'number' &&
          Number.isFinite(member.hpPercent);
        const barPercent = barKnown ? Math.max(0, Math.min(100, member.hpPercent as number)) : 0;
        const tone = barKnown ? hpTone(barPercent) : 'low';
        const statusBadge = member.fainted
          ? { key: 'fnt', label: 'FNT' }
          : statusKey
            ? { key: statusKey, label: STATUS_SHORT[statusKey] ?? statusKey.toUpperCase() }
            : null;
        const classes = [
          'battle-team-icon',
          member.unknown ? 'is-unknown' : '',
          member.active ? 'is-active' : '',
          member.fainted ? 'is-fainted' : '',
          clickable ? 'is-clickable' : '',
        ]
          .filter(Boolean)
          .join(' ');
        const handlers = member.unknown
          ? {}
          : {
              onMouseEnter: () => setOpenIndex(index),
              onMouseOver: () => setOpenIndex(index),
              onMouseLeave: () => setOpenIndex((current) => (current === index ? null : current)),
              onMouseOut: (event: MouseEvent) => {
                const next = event.relatedTarget as Node | null;
                const current = event.currentTarget as HTMLElement | null;
                if (!next || !current || !current.contains(next)) {
                  setOpenIndex((value) => (value === index ? null : value));
                }
              },
              onFocus: () => setOpenIndex(index),
              onBlur: () => setOpenIndex((current) => (current === index ? null : current)),
            };
        const tooltip =
          open && !member.unknown && tooltipPosition ? (
            <span
              ref={(node) => {
                tooltipRef.current = node;
              }}
              class="battle-team-tooltip is-floating"
              role="tooltip"
              id={tipId}
              style={tooltipPosition}
            >
              <span class="battle-team-tooltip-head">
                <span class="battle-team-tooltip-name">
                  <strong>{member.unknown ? 'Unknown Pokémon' : displayName}</strong>
                  {hasNickname && <span class="battle-team-tooltip-species">{member.species}</span>}
                </span>
                <span
                  class="battle-team-tooltip-state"
                  data-state={
                    member.unknown
                      ? 'unknown'
                      : member.fainted
                        ? 'fainted'
                        : member.active
                          ? 'active'
                          : clickable
                            ? 'ready'
                            : 'bench'
                  }
                >
                  {stateLabel}
                </span>
              </span>
              {types.length > 0 && (
                <span class="battle-team-tooltip-types">
                  {types.map((type) => (
                    <TypeBadge type={type} class="mon-type-chip" key={type} />
                  ))}
                </span>
              )}
              {showMeta && (
                <span class="battle-team-tooltip-meta">
                  {member.hpLabel && <span>{member.hpLabel}</span>}
                  {member.healthKnown && <span>Status: {statusText ?? 'None'}</span>}
                </span>
              )}
              {member.moves && member.moves.length > 0 && (
                <span class="battle-team-tooltip-moves">
                  <span class="battle-team-tooltip-moves-title">Moves</span>
                  {member.moves.map((move, moveIndex) => (
                    <span class="battle-team-tooltip-move" key={`${move.id}-${moveIndex}`}>
                      <TypeBadge type={move.type} class="mon-type-chip" />
                      <span>{move.name}</span>
                    </span>
                  ))}
                </span>
              )}
              {clickable && <span class="battle-team-tooltip-hint">Click to switch in</span>}
            </span>
          ) : null;

        return (
          <span
            class="battle-team-slot"
            key={`${member.species}-${index}`}
            ref={(node) => {
              slotRefs.current[index] = (node as HTMLElement | null) ?? null;
            }}
          >
            {clickable ? (
              <button
                type="button"
                class={classes}
                aria-label={`Switch to ${displayName}`}
                aria-describedby={open ? tipId : undefined}
                {...handlers}
                onContextMenu={
                  onMemberContextMenu
                    ? (event) => {
                        event.preventDefault();
                        onMemberContextMenu(event, member);
                      }
                    : undefined
                }
                onClick={() => {
                  setOpenIndex(null);
                  onChooseSwitch?.(member.switchSlot as number);
                }}
              >
                <TeamIconArt side={side} member={member} />
                <span class={`battle-team-hp${barKnown ? '' : ' is-unknown'}`} aria-hidden="true">
                  {barKnown && (
                    <span
                      class="battle-team-hp-fill"
                      data-tone={tone}
                      style={{ width: `${barPercent}%` }}
                    />
                  )}
                </span>
                {statusBadge && (
                  <span class="battle-team-status" data-status={statusBadge.key}>
                    {statusBadge.label}
                  </span>
                )}
              </button>
            ) : (
              <span
                class={classes}
                tabIndex={member.unknown ? undefined : 0}
                aria-label={`${side === 'self' ? 'Your' : 'Opponent'} ${member.unknown ? 'unknown Pokémon' : displayName} (${stateLabel})`}
                aria-describedby={open && !member.unknown ? tipId : undefined}
                {...handlers}
                onContextMenu={
                  onMemberContextMenu && !member.unknown
                    ? (event) => {
                        event.preventDefault();
                        onMemberContextMenu(event, member);
                      }
                    : undefined
                }
              >
                <TeamIconArt side={side} member={member} />
                <span class={`battle-team-hp${barKnown ? '' : ' is-unknown'}`} aria-hidden="true">
                  {barKnown && (
                    <span
                      class="battle-team-hp-fill"
                      data-tone={tone}
                      style={{ width: `${barPercent}%` }}
                    />
                  )}
                </span>
                {statusBadge && (
                  <span class="battle-team-status" data-status={statusBadge.key}>
                    {statusBadge.label}
                  </span>
                )}
              </span>
            )}
            {tooltip}
          </span>
        );
      })}
    </div>
  );
}
