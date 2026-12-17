import { useEffect, useMemo, useRef, useState } from 'preact/hooks';

import { Icon } from './Icon';
import { TypeIcon, TypeLabel } from './TypeIcon';

export interface TypeDropdownProps {
  id?: string;
  ariaLabel: string;
  value: string | null;
  types: readonly string[];
  variant: 'team' | 'tera';
  includeNone?: boolean;
  disabled?: boolean;
  onChange: (value: string | null) => void;
}

/** Damerau-Levenshtein distance (insert, delete, substitute, adjacent transpose). */
function editDistance(left: string, right: string): number {
  const rows = left.length + 1;
  const cols = right.length + 1;
  const grid: number[][] = Array.from({ length: rows }, () => Array<number>(cols).fill(0));
  for (let row = 0; row < rows; row += 1) grid[row]![0] = row;
  for (let col = 0; col < cols; col += 1) grid[0]![col] = col;
  for (let row = 1; row < rows; row += 1) {
    for (let col = 1; col < cols; col += 1) {
      const cost = left[row - 1] === right[col - 1] ? 0 : 1;
      let best = Math.min(
        grid[row - 1]![col]! + 1,
        grid[row]![col - 1]! + 1,
        grid[row - 1]![col - 1]! + cost,
      );
      if (
        row > 1 &&
        col > 1 &&
        left[row - 1] === right[col - 2] &&
        left[row - 2] === right[col - 1]
      ) {
        best = Math.min(best, grid[row - 2]![col - 2]! + 1);
      }
      grid[row]![col] = best;
    }
  }
  return grid[left.length]![right.length]!;
}

/**
 * Match type names against a query of at least three characters, allowing small typos via edit
 * distance against both the whole name and its matching-length prefix.
 */
export function matchTypes(query: string, types: readonly string[]): string[] {
  const needle = query.trim().toLowerCase();
  if (needle.length < 3) return [];
  const threshold = needle.length <= 3 ? 1 : 2;
  return types
    .map((type) => {
      const lower = type.toLowerCase();
      let score: number;
      if (lower === needle || lower.startsWith(needle) || lower.includes(needle)) {
        score = 0;
      } else {
        const prefix = lower.slice(0, needle.length);
        score = Math.min(editDistance(needle, lower), editDistance(needle, prefix));
      }
      return { type, score };
    })
    .filter((entry) => entry.score <= threshold)
    .sort((left, right) => left.score - right.score || left.type.localeCompare(right.type))
    .map((entry) => entry.type);
}

/**
 * Searchable type dropdown used for the Monotype shared type and Tera type. Options show the type
 * icon and name; the closed trigger shows only the selected type's icon.
 */
export function TypeDropdown({
  id,
  ariaLabel,
  value,
  types,
  variant,
  includeNone = false,
  disabled = false,
  onChange,
}: TypeDropdownProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const triggerRef = useRef<HTMLButtonElement | null>(null);
  const searchRef = useRef<HTMLInputElement | null>(null);

  const baseId = id ?? (variant === 'tera' ? 'tera-select' : 'type-select');
  const menuId = `${baseId}-options`;
  const searchLabel = `Search ${ariaLabel.toLowerCase()}`;
  const menuClass = variant === 'tera' ? 'tera-select-menu' : 'type-select-menu';
  const optionClass = variant === 'tera' ? 'tera-select-option' : 'type-select-option';

  const options = useMemo<Array<string | null>>(() => {
    const trimmed = query.trim();
    const needle = trimmed.toLowerCase();
    const noneMatches = includeNone && (!needle || 'none'.includes(needle));
    let filtered: string[];
    if (!needle) {
      filtered = [...types];
    } else {
      const direct = types.filter((type) => type.toLowerCase().includes(needle));
      filtered = direct.length > 0 ? direct : matchTypes(trimmed, types);
    }
    return [...(noneMatches ? [null] : []), ...filtered];
  }, [query, types, includeNone]);

  const close = (restoreFocus = false) => {
    setOpen(false);
    setQuery('');
    if (restoreFocus) triggerRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return;
    searchRef.current?.focus();
    const handleOutside = (event: Event) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
        setQuery('');
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    document.addEventListener('focusin', handleOutside);
    return () => {
      document.removeEventListener('pointerdown', handleOutside);
      document.removeEventListener('focusin', handleOutside);
    };
  }, [open]);

  const openMenu = () => {
    if (disabled) return;
    setQuery('');
    const selectedIndex = options.findIndex((option) => option === value);
    setActiveIndex(selectedIndex >= 0 ? selectedIndex : 0);
    setOpen(true);
  };

  const choose = (next: string | null) => {
    setOpen(false);
    setQuery('');
    if (next !== value) onChange(next);
  };

  const rootClass =
    variant === 'tera'
      ? `set-id-field id-control id-control-tera tera-select type-dropdown${open ? ' is-open' : ''}`
      : `type-select type-dropdown${open ? ' is-open' : ''}`;

  return (
    <div class={rootClass} ref={rootRef} data-type={value ?? undefined} data-value={value ?? ''}>
      <button
        type="button"
        id={id}
        ref={triggerRef}
        class={`type-dropdown-trigger${value ? '' : ' is-empty'}`}
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        data-value={value ?? ''}
        data-type={value ?? undefined}
        disabled={disabled}
        onClick={() => {
          if (open) close();
          else openMenu();
        }}
        onKeyDown={(event) => {
          if (disabled) return;
          if (event.key === 'Escape') {
            close();
          } else if (event.key === 'ArrowDown' || event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            if (!open) openMenu();
          }
        }}
      >
        {value ? (
          <TypeLabel type={value}>{value}</TypeLabel>
        ) : includeNone ? (
          <>
            <Icon name="tera" class="id-control-icon" />
            <span class="sr-only">None</span>
          </>
        ) : (
          <span class="type-dropdown-placeholder">Type</span>
        )}
        <Icon name="chevron" class="type-dropdown-chevron" />
      </button>

      {open && (
        <div
          class={`type-dropdown-menu ${menuClass}`}
          id={menuId}
          role="group"
          aria-label={`${ariaLabel} options`}
        >
          <input
            ref={searchRef}
            class="type-dropdown-search"
            type="search"
            aria-label={searchLabel}
            placeholder={searchLabel}
            autoComplete="off"
            spellcheck={false}
            value={query}
            disabled={disabled}
            onInput={(event) => {
              setQuery(event.currentTarget.value);
              setActiveIndex(0);
            }}
            onKeyDown={(event) => {
              if (event.key === 'Escape') {
                event.preventDefault();
                close(true);
              } else if (event.key === 'ArrowDown') {
                event.preventDefault();
                setActiveIndex((index) => Math.min(options.length - 1, index + 1));
              } else if (event.key === 'ArrowUp') {
                event.preventDefault();
                setActiveIndex((index) => Math.max(0, index - 1));
              } else if (event.key === 'Enter') {
                event.preventDefault();
                if (activeIndex >= 0 && activeIndex < options.length) {
                  choose(options[activeIndex] ?? null);
                }
              }
            }}
          />
          <div class="type-dropdown-options" role="group" aria-label={`${ariaLabel} types`}>
            {options.map((option, index) => (
              <button
                type="button"
                key={option ?? 'none'}
                class={`type-dropdown-option ${optionClass}${
                  option === value ? ' is-selected' : ''
                }${index === activeIndex ? ' is-active' : ''}`}
                data-type={option ?? undefined}
                data-value={option ?? ''}
                aria-label={option ?? 'None'}
                aria-pressed={option === value}
                tabIndex={-1}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => choose(option)}
              >
                {option ? (
                  <>
                    <TypeIcon type={option} class="type-dropdown-option-icon" />
                    <span class="type-dropdown-option-name">{option}</span>
                  </>
                ) : (
                  <>
                    <Icon name="tera" class="type-dropdown-none-icon" />
                    <span class="type-dropdown-option-name">None</span>
                  </>
                )}
              </button>
            ))}
            {options.length === 0 && <p class="picker-note">No types match that search.</p>}
          </div>
        </div>
      )}
    </div>
  );
}
