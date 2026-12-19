import { useEffect, useMemo, useRef, useState } from 'preact/hooks';

import { Icon } from './Icon';

export interface SearchableSelectOption {
  value: string;
  label: string;
  /** Extra searchable text (official name, flags, category, etc.). */
  searchText?: string;
  /** Section heading shown above this option in the grouped picker. */
  section?: string;
  /** Server-provided column number; options in the same column render together. */
  column?: number;
  /** Generation tab filter (for example 9, 8, ... 1). */
  generation?: number | null;
  /** Hide the favorite star (for example a synthetic "All formats" filter option). */
  favoriteDisabled?: boolean;
}

export interface SearchableSelectProps {
  id?: string;
  ariaLabel: string;
  value: string;
  options: readonly SearchableSelectOption[];
  placeholder?: string;
  disabled?: boolean;
  class?: string;
  favoriteValues?: readonly string[];
  onToggleFavorite?: (value: string) => void;
  onChange: (value: string) => void;
}

interface OptionGroup {
  section: string;
  options: SearchableSelectOption[];
}

interface OptionColumn {
  column: number;
  groups: OptionGroup[];
}

function buildColumns(options: readonly SearchableSelectOption[]): {
  columns: OptionColumn[];
  flat: SearchableSelectOption[];
} {
  const byColumn = new Map<number, OptionColumn>();
  for (const option of options) {
    const columnNumber = option.column ?? 1;
    let column = byColumn.get(columnNumber);
    if (!column) {
      column = { column: columnNumber, groups: [] };
      byColumn.set(columnNumber, column);
    }
    const section = option.section ?? '';
    let group = column.groups.find((candidate) => candidate.section === section);
    if (!group) {
      group = { section, options: [] };
      column.groups.push(group);
    }
    group.options.push(option);
  }
  const columns = [...byColumn.values()].sort((left, right) => left.column - right.column);
  const flat = columns.flatMap((column) => column.groups.flatMap((group) => group.options));
  return { columns, flat };
}

function normalizeQuery(value: string): string {
  return value.toLowerCase().replace(/[^a-z0-9]/g, '');
}

/**
 * Grouped, searchable format picker: supports Showdown's server-provided format sections and
 * columns, generation tabs, favorite formats, keyboard selection, and arbitrarily large mode lists
 * (including all @pkmn/sim formats and server-only modes).
 */
export function SearchableSelect({
  id,
  ariaLabel,
  value,
  options,
  placeholder = 'Select an option',
  disabled = false,
  class: className,
  favoriteValues = [],
  onToggleFavorite,
  onChange,
}: SearchableSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const [generation, setGeneration] = useState<number | null>(null);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const selected = options.find((option) => option.value === value) ?? null;
  const listId = `${id ?? `searchable-${ariaLabel.replace(/\s+/g, '-').toLowerCase()}`}-options`;

  const generations = useMemo(
    () =>
      [
        ...new Set(
          options
            .map((option) => option.generation)
            .filter((gen): gen is number => typeof gen === 'number'),
        ),
      ].sort((left, right) => right - left),
    [options],
  );

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    const needleId = normalizeQuery(query);
    return options.filter((option) => {
      if (generation !== null && option.generation !== generation) return false;
      if (!needle) return true;
      const haystack = [option.label, option.value, option.searchText, option.section]
        .filter(Boolean)
        .join(' ')
        .toLowerCase();
      if (haystack.includes(needle)) return true;
      return needleId.length > 0 && normalizeQuery(haystack).includes(needleId);
    });
  }, [generation, options, query]);

  const favoriteSet = useMemo(() => new Set(favoriteValues), [favoriteValues]);
  const favoriteOptions = filtered.filter(
    (option) => !option.favoriteDisabled && favoriteSet.has(option.value),
  );
  const { columns, flat: regularFlat } = useMemo(
    () =>
      buildColumns(
        filtered.filter((option) => option.favoriteDisabled || !favoriteSet.has(option.value)),
      ),
    [filtered, favoriteSet],
  );
  const flat = [...favoriteOptions, ...regularFlat];

  const closeMenu = () => {
    setOpen(false);
    setQuery('');
    setGeneration(null);
  };

  useEffect(() => {
    if (!open) return undefined;
    const handleOutside = (event: Event) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
        setQuery('');
        setGeneration(null);
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    document.addEventListener('focusin', handleOutside);
    return () => {
      document.removeEventListener('pointerdown', handleOutside);
      document.removeEventListener('focusin', handleOutside);
    };
  }, [open]);

  useEffect(() => {
    if (activeIndex >= flat.length) setActiveIndex(0);
  }, [flat.length, activeIndex]);

  const openMenu = () => {
    if (disabled) return;
    if (!open) {
      setOpen(true);
      setQuery('');
      setGeneration(null);
      setActiveIndex(
        Math.max(
          0,
          options.findIndex((option) => option.value === value),
        ),
      );
    }
  };

  const selectOption = (option: SearchableSelectOption) => {
    onChange(option.value);
    closeMenu();
  };

  const renderOption = (option: SearchableSelectOption) => {
    const flatIndex = flat.indexOf(option);
    const isFavorite = favoriteSet.has(option.value);
    return (
      <li key={option.value} class="format-picker-option-row">
        <button
          id={`${listId}-option-${flatIndex}`}
          type="button"
          data-value={option.value}
          data-generation={option.generation ?? undefined}
          data-section={option.section ?? undefined}
          class={`searchable-select-option format-picker-option${
            option.value === value ? ' is-selected' : ''
          }${flatIndex === activeIndex ? ' is-active' : ''}`}
          onMouseEnter={() => setActiveIndex(flatIndex)}
          onClick={() => selectOption(option)}
        >
          {option.label}
        </button>
        {onToggleFavorite && !option.favoriteDisabled && (
          <button
            type="button"
            class={`format-picker-star${isFavorite ? ' is-favorite' : ''}`}
            aria-label={
              isFavorite
                ? `Remove ${option.label} from favorites`
                : `Add ${option.label} to favorites`
            }
            aria-pressed={isFavorite}
            title={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
            onClick={(event) => {
              event.stopPropagation();
              onToggleFavorite(option.value);
            }}
          >
            <Icon name="star" class="format-picker-star-icon" />
          </button>
        )}
      </li>
    );
  };

  return (
    <div class={`searchable-select format-picker${className ? ` ${className}` : ''}`} ref={rootRef}>
      <div class="searchable-select-control">
        <input
          id={id}
          class="searchable-select-input"
          type="text"
          role="combobox"
          aria-label={ariaLabel}
          aria-expanded={open}
          aria-autocomplete="list"
          aria-controls={open ? listId : undefined}
          autoComplete="off"
          data-value={value}
          value={open ? query : (selected?.label ?? '')}
          placeholder={open ? 'Search formats...' : (selected?.label ?? placeholder)}
          disabled={disabled}
          onFocus={openMenu}
          onClick={openMenu}
          onInput={(event) => {
            setQuery(event.currentTarget.value);
            setOpen(true);
            setActiveIndex(0);
          }}
          onKeyDown={(event) => {
            if (event.key === 'Escape') {
              closeMenu();
            } else if (event.key === 'ArrowDown') {
              event.preventDefault();
              if (!open) openMenu();
              else setActiveIndex((index) => Math.min(Math.max(0, flat.length - 1), index + 1));
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              setActiveIndex((index) => Math.max(0, index - 1));
            } else if (event.key === 'Enter') {
              if (open && flat[activeIndex]) {
                event.preventDefault();
                selectOption(flat[activeIndex]!);
              }
            }
          }}
        />
        <button
          type="button"
          class="searchable-select-toggle"
          aria-label={`Toggle ${ariaLabel} options`}
          tabIndex={-1}
          disabled={disabled}
          onClick={() => {
            if (disabled) return;
            if (open) closeMenu();
            else openMenu();
          }}
        >
          <Icon name="chevron" class={`nav-chevron${open ? ' is-open' : ''}`} />
        </button>
      </div>
      {open && (
        <div class="searchable-select-menu format-picker-menu" id={listId} role="group">
          {generations.length > 0 && (
            <div
              class="format-picker-generations"
              role="group"
              aria-label="Filter formats by generation"
            >
              <button
                type="button"
                class={`format-picker-gen-button${generation === null ? ' is-active' : ''}`}
                aria-pressed={generation === null}
                onClick={() => {
                  setGeneration(null);
                  setActiveIndex(0);
                }}
              >
                All
              </button>
              {generations.map((gen) => (
                <button
                  key={gen}
                  type="button"
                  class={`format-picker-gen-button${generation === gen ? ' is-active' : ''}`}
                  aria-pressed={generation === gen}
                  onClick={() => {
                    setGeneration((current) => (current === gen ? null : gen));
                    setActiveIndex(0);
                  }}
                >
                  Gen {gen}
                </button>
              ))}
            </div>
          )}
          {favoriteOptions.length > 0 && (
            <section class="format-picker-section format-picker-favorites">
              <h5 class="format-picker-section-title">Favorites</h5>
              <ul class="format-picker-list">{favoriteOptions.map(renderOption)}</ul>
            </section>
          )}
          {flat.length === 0 ? (
            <p class="searchable-select-empty">No matching formats.</p>
          ) : regularFlat.length > 0 ? (
            <div class="format-picker-columns">
              {columns.map((column) => (
                <div class="format-picker-column" key={column.column}>
                  {column.groups.map((group) => (
                    <section
                      class="format-picker-section"
                      key={`${column.column}:${group.section}`}
                    >
                      {group.section && (
                        <h5 class="format-picker-section-title">{group.section}</h5>
                      )}
                      <ul class="format-picker-list">
                        {group.options.map((option) => renderOption(option))}
                      </ul>
                    </section>
                  ))}
                </div>
              ))}
            </div>
          ) : null}
        </div>
      )}
    </div>
  );
}
