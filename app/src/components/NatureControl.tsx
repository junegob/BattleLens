import { useEffect, useMemo, useRef, useState } from 'preact/hooks';

import { getNatureEffect } from '../../../teambuilder/src/set-editor';
import { Icon } from './Icon';
import { FloatingTooltipCard } from './Tooltip';

export interface NatureControlProps {
  id?: string;
  ariaLabel: string;
  value: string;
  options: readonly string[];
  disabled?: boolean;
  onChange: (value: string) => void;
}

const STAT_NAMES: Record<string, string> = {
  atk: 'Attack',
  def: 'Defense',
  spa: 'Sp. Atk',
  spd: 'Sp. Def',
  spe: 'Speed',
};

function natureDescription(name: string): string {
  const effect = getNatureEffect(name);
  if (!effect) return 'Nature effects are unavailable.';
  if (!effect.plus || !effect.minus) {
    return 'Neutral: no stats are raised or lowered.';
  }
  const plus = STAT_NAMES[effect.plus] ?? effect.plus;
  const minus = STAT_NAMES[effect.minus] ?? effect.minus;
  return `Raises ${plus} by 10% and lowers ${minus} by 10%.`;
}

/**
 * App-styled nature dropdown with a hover/focus effect tooltip and full description lines for
 * every option inside the open dropdown. Escape or clicking outside closes it.
 */
export function NatureControl({
  id = 'set-nature',
  ariaLabel,
  value,
  options,
  disabled = false,
  onChange,
}: NatureControlProps) {
  const [tooltipOpen, setTooltipOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const hasEffect = useMemo(() => getNatureEffect(value) !== null, [value]);
  const description = useMemo(() => natureDescription(value), [value]);

  const listId = `${id}-options`;
  const tipId = `nature-tip-${(value || 'none').replace(/[^a-zA-Z0-9_-]/g, '-').toLowerCase()}`;
  const showHoverCard = !menuOpen && tooltipOpen && hasEffect;

  useEffect(() => {
    if (!menuOpen) return;
    const handleOutside = (event: Event) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setMenuOpen(false);
      }
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setMenuOpen(false);
        setTooltipOpen(false);
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    document.addEventListener('focusin', handleOutside);
    document.addEventListener('keydown', handleKeyDown);
    return () => {
      document.removeEventListener('pointerdown', handleOutside);
      document.removeEventListener('focusin', handleOutside);
      document.removeEventListener('keydown', handleKeyDown);
    };
  }, [menuOpen]);

  useEffect(() => {
    if (!tooltipOpen || menuOpen) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setTooltipOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [tooltipOpen, menuOpen]);

  const choose = (next: string) => {
    setMenuOpen(false);
    setTooltipOpen(false);
    onChange(next);
  };

  const openMenu = (index?: number) => {
    setActiveIndex(index ?? Math.max(0, options.indexOf(value)));
    setMenuOpen(true);
    setTooltipOpen(false);
  };

  return (
    <div
      ref={rootRef}
      class={`stats-panel-nature set-id-field id-control id-control-nature${
        menuOpen ? ' is-open' : ''
      }`}
      onMouseEnter={() => {
        if (!menuOpen && hasEffect) setTooltipOpen(true);
      }}
      onMouseLeave={() => setTooltipOpen(false)}
      onMouseOver={() => {
        if (!menuOpen && hasEffect) setTooltipOpen(true);
      }}
      onMouseOut={(event) => {
        const next = (event as MouseEvent).relatedTarget as Node | null;
        const current = event.currentTarget as HTMLElement | null;
        if (!next || !current || !current.contains(next)) setTooltipOpen(false);
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        id={id}
        class="nature-select-trigger"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={menuOpen}
        aria-controls={menuOpen ? listId : undefined}
        aria-describedby={showHoverCard ? tipId : undefined}
        data-value={value}
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          if (menuOpen) {
            setMenuOpen(false);
            setTooltipOpen(false);
          } else {
            openMenu();
          }
        }}
        onFocus={() => {
          if (!menuOpen && hasEffect) setTooltipOpen(true);
        }}
        onBlur={() => setTooltipOpen(false)}
        onKeyDown={(event) => {
          if (disabled) return;
          if (event.key === 'Escape') {
            setMenuOpen(false);
            setTooltipOpen(false);
          } else if (event.key === 'ArrowDown') {
            event.preventDefault();
            if (!menuOpen) openMenu(Math.max(0, options.indexOf(value)));
            else setActiveIndex((index) => Math.min(options.length - 1, index + 1));
          } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            if (!menuOpen) openMenu(Math.max(0, options.indexOf(value)));
            else setActiveIndex((index) => Math.max(0, index - 1));
          } else if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            if (menuOpen) {
              const next = options[activeIndex] ?? value;
              if (next) choose(next);
            } else {
              openMenu();
            }
          }
        }}
      >
        <Icon name="nature" class="id-control-icon" />
        <span class="nature-select-value">{value}</span>
        <Icon name="chevron" class="id-control-chevron" />
      </button>

      {menuOpen && (
        <div class="nature-select-popover">
          <div
            class="nature-select-menu"
            id={listId}
            role="group"
            aria-label={`${ariaLabel} options`}
          >
            {options.map((option, index) => (
              <button
                type="button"
                key={option}
                aria-pressed={option === value}
                tabIndex={-1}
                class={`nature-select-option${option === value ? ' is-selected' : ''}${
                  index === activeIndex ? ' is-active' : ''
                }`}
                onMouseEnter={() => setActiveIndex(index)}
                onFocus={() => setActiveIndex(index)}
                onClick={() => choose(option)}
              >
                <span class="nature-select-option-name">{option}</span>
                <span class="nature-select-option-desc">{natureDescription(option)}</span>
              </button>
            ))}
          </div>
        </div>
      )}

      {showHoverCard && (
        <FloatingTooltipCard
          open={showHoverCard}
          triggerRef={triggerRef}
          className="nature-detail-card"
          id={tipId}
          maxWidthRem={20}
        >
          <span class="nature-detail-head">
            <Icon name="nature" class="nature-detail-icon" />
            <strong>{value} Nature</strong>
          </span>
          <span class="nature-detail-desc">{description}</span>
        </FloatingTooltipCard>
      )}
    </div>
  );
}
