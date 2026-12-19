import { useEffect, useMemo, useRef, useState } from 'preact/hooks';

import { getAbility } from '../../../coach/src/dex';
import { Icon } from './Icon';
import { FloatingTooltipCard } from './Tooltip';

export interface AbilityControlProps {
  id?: string;
  ariaLabel: string;
  value: string;
  options: readonly string[];
  disabled?: boolean;
  onChange: (value: string) => void;
}

function safeAbility(name: string) {
  if (!name) return null;
  try {
    const found = getAbility(name);
    return found?.exists ? found : null;
  } catch {
    return null;
  }
}

/**
 * App-styled ability dropdown with a description tooltip on hover/focus and full
 * description lines for every option inside the open dropdown. Escape or clicking outside closes the dropdown.
 */
export function AbilityControl({
  id = 'set-ability',
  ariaLabel,
  value,
  options,
  disabled = false,
  onChange,
}: AbilityControlProps) {
  const [tooltipOpen, setTooltipOpen] = useState(false);
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const selectedAbility = useMemo(() => safeAbility(value), [value]);

  const listId = `${id}-options`;
  const tipId = `ability-tip-${(selectedAbility?.name ?? value ?? 'none')
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .toLowerCase()}`;
  const showCard = !menuOpen && tooltipOpen && selectedAbility !== null;
  const description =
    selectedAbility?.shortDesc || selectedAbility?.desc || 'No description available.';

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
      class={`set-id-field id-control id-control-ability${menuOpen ? ' is-open' : ''}`}
      onMouseEnter={() => {
        if (!menuOpen && selectedAbility) setTooltipOpen(true);
      }}
      onMouseLeave={() => setTooltipOpen(false)}
      onMouseOver={() => {
        if (!menuOpen && selectedAbility) setTooltipOpen(true);
      }}
      onMouseOut={(event) => {
        const next = (event as MouseEvent).relatedTarget as Node | null;
        const current = event.currentTarget as HTMLElement | null;
        if (!current || !next || !current.contains(next)) setTooltipOpen(false);
      }}
    >
      <button
        ref={triggerRef}
        type="button"
        id={id}
        class="ability-select-trigger"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={menuOpen}
        aria-controls={menuOpen ? listId : undefined}
        aria-describedby={showCard && selectedAbility ? tipId : undefined}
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
          if (!menuOpen && selectedAbility) setTooltipOpen(true);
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
        <Icon name="spark" class="id-control-icon" />
        <span class="ability-select-value">{selectedAbility?.name ?? value}</span>
        <Icon name="chevron" class="id-control-chevron" />
      </button>

      {menuOpen && (
        <div class="ability-select-popover">
          <div
            class="ability-select-menu"
            id={listId}
            role="group"
            aria-label={`${ariaLabel} options`}
          >
            {options.map((option, index) => {
              const optionInfo = safeAbility(option);
              const optionDescription =
                optionInfo?.shortDesc || optionInfo?.desc || 'No description available.';
              return (
                <button
                  type="button"
                  key={option}
                  aria-pressed={option === value}
                  tabIndex={-1}
                  class={`ability-select-option${option === value ? ' is-selected' : ''}${
                    index === activeIndex ? ' is-active' : ''
                  }`}
                  onMouseEnter={() => setActiveIndex(index)}
                  onFocus={() => setActiveIndex(index)}
                  onClick={() => choose(option)}
                >
                  <span class="ability-select-option-name">{option}</span>
                  <span class="ability-select-option-desc">{optionDescription}</span>
                </button>
              );
            })}
          </div>
        </div>
      )}

      {showCard && selectedAbility && (
        <FloatingTooltipCard
          open={showCard}
          triggerRef={triggerRef}
          className="ability-detail-card"
          id={tipId}
          maxWidthRem={20}
        >
          <span class="ability-detail-head">
            <Icon name="spark" class="ability-detail-icon" />
            <strong>{selectedAbility.name}</strong>
          </span>
          <span class="ability-detail-desc">{description}</span>
        </FloatingTooltipCard>
      )}
    </div>
  );
}
