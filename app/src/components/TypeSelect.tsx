import { useEffect, useMemo, useRef, useState } from 'preact/hooks';

import { TypeLabel } from './TypeIcon';

export interface TypeSelectProps {
  id?: string;
  ariaLabel: string;
  value: string;
  types: readonly string[];
  disabled?: boolean;
  onChange: (type: string) => void;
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
 * Autocomplete text input for choosing a shared Monotype type. Matches appear only after at least
 * three characters when more than one type fits, using compact icon-only choices.
 */
export function TypeSelect({
  id,
  ariaLabel,
  value,
  types,
  disabled = false,
  onChange,
}: TypeSelectProps) {
  const [inputValue, setInputValue] = useState(value);
  const [editing, setEditing] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const listId = `${id ?? 'type-select'}-suggestions`;

  useEffect(() => {
    if (!editing) setInputValue(value);
  }, [value, editing]);

  const query = inputValue.trim();
  const matches = useMemo(() => matchTypes(query, types), [query, types]);
  const showDropdown = editing && query.length >= 3 && matches.length > 1;

  useEffect(() => {
    if (!editing) return;
    const handleOutside = (event: Event) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        commitValue();
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    return () => document.removeEventListener('pointerdown', handleOutside);
  });

  const choose = (type: string) => {
    setInputValue(type);
    setEditing(false);
    setActiveIndex(0);
    if (type !== value) onChange(type);
  };

  const commitValue = () => {
    const trimmed = inputValue.trim();
    const exact = types.find((type) => type.toLowerCase() === trimmed.toLowerCase());
    if (exact) {
      choose(exact);
      return;
    }
    const candidates = matchTypes(trimmed, types);
    if (candidates.length === 1) {
      choose(candidates[0]!);
      return;
    }
    setInputValue(value);
    setEditing(false);
    setActiveIndex(0);
  };

  return (
    <div class="type-select" ref={rootRef} data-type={value}>
      <input
        id={id}
        class="type-select-input"
        type="text"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={showDropdown}
        aria-autocomplete="list"
        aria-controls={showDropdown ? listId : undefined}
        autoComplete="off"
        spellcheck={false}
        data-value={value}
        value={inputValue}
        placeholder={value}
        disabled={disabled}
        onFocus={(event) => {
          setEditing(true);
          event.currentTarget.select();
        }}
        onClick={() => setEditing(true)}
        onInput={(event) => {
          setInputValue(event.currentTarget.value);
          setEditing(true);
          setActiveIndex(0);
        }}
        onBlur={(event) => {
          const related = event.relatedTarget as Node | null;
          if (related && rootRef.current?.contains(related)) return;
          commitValue();
        }}
        onKeyDown={(event) => {
          if (disabled) return;
          if (event.key === 'Escape') {
            event.preventDefault();
            setInputValue(value);
            setEditing(false);
          } else if (event.key === 'ArrowDown') {
            if (!showDropdown) return;
            event.preventDefault();
            setActiveIndex((index) => Math.min(matches.length - 1, index + 1));
          } else if (event.key === 'ArrowUp') {
            if (!showDropdown) return;
            event.preventDefault();
            setActiveIndex((index) => Math.max(0, index - 1));
          } else if (event.key === 'Enter') {
            if (showDropdown && matches[activeIndex]) {
              event.preventDefault();
              choose(matches[activeIndex]!);
            } else {
              event.preventDefault();
              commitValue();
            }
          }
        }}
      />
      {showDropdown && (
        <div
          class="type-select-menu"
          id={listId}
          role="group"
          aria-label={`${ariaLabel} suggestions`}
        >
          {matches.map((type, index) => (
            <button
              type="button"
              key={type}
              class={`type-select-option${type === value ? ' is-selected' : ''}${
                index === activeIndex ? ' is-active' : ''
              }`}
              data-type={type}
              data-value={type}
              aria-label={type}
              aria-pressed={type === value}
              title={type}
              onMouseEnter={() => setActiveIndex(index)}
              onClick={() => choose(type)}
            >
              <TypeLabel type={type}>{type}</TypeLabel>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
