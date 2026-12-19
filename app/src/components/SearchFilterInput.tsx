import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';

import {
  applySearchSuggestion,
  type SearchSuggestion,
} from '../../../teambuilder/src/query-filters';
import { suggestSearchFilters, type PickerSearchKind } from '../../../teambuilder/src/pickers';

export interface SearchFilterInputProps {
  id: string;
  kind?: PickerSearchKind;
  /** Optional custom autocomplete provider; overrides the built-in picker suggestions. */
  suggest?: (query: string, cursor: number) => SearchSuggestion[];
  ariaLabel: string;
  value: string;
  placeholder?: string;
  disabled?: boolean;
  inputRef?: { current: HTMLInputElement | null };
  onValueChange: (value: string) => void;
  onFocusChange?: (focused: boolean) => void;
}

/**
 * Team-builder search input with Discord-style filter autocomplete. Suggestions follow the token
 * at the caret: filter keys, comparison operators, and filter values can be composed with
 * arrow keys + Tab/Enter or a click without leaving the input.
 */
export function SearchFilterInput({
  id,
  kind,
  suggest,
  ariaLabel,
  value,
  placeholder,
  disabled = false,
  inputRef,
  onValueChange,
  onFocusChange,
}: SearchFilterInputProps) {
  const [focused, setFocused] = useState(false);
  const [cursor, setCursor] = useState(value.length);
  const [activeIndex, setActiveIndex] = useState(0);
  const localRef = useRef<HTMLInputElement | null>(null);
  const pendingCursorRef = useRef<number | null>(null);
  const listId = `${id}-suggestions`;

  const suggestions = useMemo(() => {
    if (!focused || disabled) return [];
    if (suggest) return suggest(value, cursor);
    return kind ? suggestSearchFilters(kind, value, cursor) : [];
  }, [focused, disabled, kind, suggest, value, cursor]);
  const suggestionKey = suggestions.map((suggestion) => suggestion.insert).join('\u0001');
  const suggestionsOpen = focused && !disabled && suggestions.length > 0;

  useEffect(() => {
    setActiveIndex(0);
  }, [suggestionKey]);

  useLayoutEffect(() => {
    if (pendingCursorRef.current === null) return;
    const input = localRef.current;
    if (input) {
      const position = pendingCursorRef.current;
      input.setSelectionRange(position, position);
    }
    pendingCursorRef.current = null;
  }, [value]);

  const assignRef = (node: HTMLInputElement | null): void => {
    localRef.current = node;
    if (inputRef) inputRef.current = node;
  };

  const updateCursor = (input: HTMLInputElement): void => {
    const position =
      typeof input.selectionStart === 'number' ? input.selectionStart : input.value.length;
    setCursor(position);
  };

  const accept = (suggestion: (typeof suggestions)[number]): void => {
    const next = applySearchSuggestion(value, cursor, suggestion);
    pendingCursorRef.current = next.cursor;
    setCursor(next.cursor);
    onValueChange(next.value);
  };

  return (
    <div class="filter-search">
      <input
        ref={assignRef}
        id={id}
        aria-label={ariaLabel}
        type="search"
        role="combobox"
        aria-autocomplete="list"
        aria-expanded={suggestionsOpen}
        aria-controls={suggestionsOpen ? listId : undefined}
        aria-activedescendant={
          suggestionsOpen ? `${listId}-${Math.min(activeIndex, suggestions.length - 1)}` : undefined
        }
        autoComplete="off"
        spellcheck={false}
        value={value}
        disabled={disabled}
        placeholder={placeholder}
        onFocus={(event) => {
          setFocused(true);
          updateCursor(event.currentTarget);
          onFocusChange?.(true);
        }}
        onBlur={() => {
          setFocused(false);
          onFocusChange?.(false);
        }}
        onClick={(event) => updateCursor(event.currentTarget)}
        onKeyUp={(event) => updateCursor(event.currentTarget)}
        onInput={(event) => {
          const next = event.currentTarget.value;
          const position =
            typeof event.currentTarget.selectionStart === 'number'
              ? event.currentTarget.selectionStart
              : next.length;
          setCursor(position);
          onValueChange(next);
        }}
        onKeyDown={(event) => {
          if (suggestionsOpen) {
            if (event.key === 'ArrowDown') {
              event.preventDefault();
              setActiveIndex((index) => (index + 1) % suggestions.length);
              return;
            }
            if (event.key === 'ArrowUp') {
              event.preventDefault();
              setActiveIndex((index) => (index - 1 + suggestions.length) % suggestions.length);
              return;
            }
            if (event.key === 'Tab' || event.key === 'Enter') {
              const suggestion = suggestions[Math.min(activeIndex, suggestions.length - 1)];
              if (suggestion) {
                event.preventDefault();
                accept(suggestion);
              }
              return;
            }
          }
        }}
      />
      {suggestionsOpen && (
        <div
          class="filter-search-suggestions"
          id={listId}
          role="group"
          aria-label="Search filter suggestions"
        >
          {suggestions.map((suggestion, index) => (
            <button
              type="button"
              id={`${listId}-${index}`}
              key={suggestion.id}
              tabIndex={-1}
              class={`filter-search-suggestion${index === activeIndex ? ' is-active' : ''}`}
              onMouseEnter={() => setActiveIndex(index)}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => accept(suggestion)}
            >
              <span class="filter-search-suggestion-label">{suggestion.label}</span>
              <span class="filter-search-suggestion-detail">{suggestion.detail}</span>
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
