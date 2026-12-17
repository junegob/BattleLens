import { useEffect, useRef, useState } from 'preact/hooks';

import type { IconName } from './Icon';
import { Icon } from './Icon';
import type { PokemonSet } from '../../../teambuilder/src/types';

export interface GenderControlProps {
  id?: string;
  ariaLabel: string;
  value: PokemonSet['gender'];
  disabled?: boolean;
  onChange: (value: PokemonSet['gender']) => void;
}

interface GenderOption {
  value: PokemonSet['gender'];
  label: string;
  icon: IconName;
  key: string;
}

const GENDER_OPTIONS: readonly GenderOption[] = [
  { value: '', label: 'Random', icon: 'random', key: 'R' },
  { value: 'M', label: 'Male', icon: 'male', key: 'M' },
  { value: 'F', label: 'Female', icon: 'female', key: 'F' },
  { value: 'N', label: 'Genderless', icon: 'genderless', key: 'N' },
];

/**
 * App-styled gender dropdown with the same menu styling and keyboard behaviour as the ability and
 * nature controls. Escape or clicking outside closes the menu.
 */
export function GenderControl({
  id = 'set-gender',
  ariaLabel,
  value,
  disabled = false,
  onChange,
}: GenderControlProps) {
  const [menuOpen, setMenuOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const selected = GENDER_OPTIONS.find((option) => option.value === value) ?? GENDER_OPTIONS[0]!;
  const listId = `${id}-options`;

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

  const choose = (next: PokemonSet['gender']) => {
    setMenuOpen(false);
    onChange(next);
  };

  const openMenu = (index?: number) => {
    setActiveIndex(
      index ??
        Math.max(
          0,
          GENDER_OPTIONS.findIndex((option) => option.value === value),
        ),
    );
    setMenuOpen(true);
  };

  return (
    <div
      ref={rootRef}
      class={`set-id-field id-control id-control-gender${menuOpen ? ' is-open' : ''}`}
      data-gender={selected.key}
    >
      <button
        type="button"
        id={id}
        class="gender-select-trigger"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={menuOpen}
        aria-controls={menuOpen ? listId : undefined}
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          if (menuOpen) setMenuOpen(false);
          else openMenu();
        }}
        onKeyDown={(event) => {
          if (disabled) return;
          if (event.key === 'Escape') {
            setMenuOpen(false);
          } else if (event.key === 'ArrowDown') {
            event.preventDefault();
            if (!menuOpen) openMenu();
            else setActiveIndex((index) => Math.min(GENDER_OPTIONS.length - 1, index + 1));
          } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            if (!menuOpen) openMenu();
            else setActiveIndex((index) => Math.max(0, index - 1));
          } else if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            if (menuOpen) {
              const next = GENDER_OPTIONS[activeIndex];
              if (next) choose(next.value);
            } else {
              openMenu();
            }
          }
        }}
      >
        <Icon name={selected.icon} class="id-control-icon" />
        <span class="gender-select-value">{selected.label}</span>
        <Icon name="chevron" class="id-control-chevron" />
      </button>

      {menuOpen && (
        <div
          class="gender-select-menu"
          id={listId}
          role="group"
          aria-label={`${ariaLabel} options`}
        >
          {GENDER_OPTIONS.map((option, index) => (
            <button
              type="button"
              key={option.label}
              class={`gender-select-option${option.value === value ? ' is-selected' : ''}${
                index === activeIndex ? ' is-active' : ''
              }`}
              data-gender={option.key}
              aria-pressed={option.value === value}
              tabIndex={-1}
              onMouseEnter={() => setActiveIndex(index)}
              onFocus={() => setActiveIndex(index)}
              onClick={() => choose(option.value)}
            >
              <Icon name={option.icon} class="gender-select-icon" />
              <span class="gender-select-option-name">{option.label}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
