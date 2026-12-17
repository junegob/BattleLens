import { useEffect, useMemo, useRef, useState } from 'preact/hooks';

import { Icon } from './Icon';

export interface SearchableSelectOption {
  value: string;
  label: string;
}

export interface SearchableSelectProps {
  id?: string;
  ariaLabel: string;
  value: string;
  options: readonly SearchableSelectOption[];
  placeholder?: string;
  disabled?: boolean;
  class?: string;
  onChange: (value: string) => void;
}

/**
 * Searchable dropdown: an always-editable text input that filters the option list while typing.
 * The chosen value is shown as the input text; a placeholder is shown only when nothing matches.
 */
export function SearchableSelect({
  id,
  ariaLabel,
  value,
  options,
  placeholder = 'Select an option',
  disabled = false,
  class: className,
  onChange,
}: SearchableSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState('');
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const selected = options.find((option) => option.value === value) ?? null;
  const listId = `${id ?? `searchable-${ariaLabel.replace(/\s+/g, '-').toLowerCase()}`}-options`;

  const filtered = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (!needle) return options;
    return options.filter(
      (option) =>
        option.label.toLowerCase().includes(needle) || option.value.toLowerCase().includes(needle),
    );
  }, [options, query]);

  useEffect(() => {
    if (!open) return;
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

  useEffect(() => {
    if (activeIndex >= filtered.length) setActiveIndex(0);
  }, [filtered.length, activeIndex]);

  const openMenu = () => {
    if (disabled) return;
    if (!open) {
      setOpen(true);
      setQuery('');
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
    setOpen(false);
    setQuery('');
  };

  return (
    <div class={`searchable-select${className ? ` ${className}` : ''}`} ref={rootRef}>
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
          placeholder={selected?.label ?? placeholder}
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
              setOpen(false);
              setQuery('');
            } else if (event.key === 'ArrowDown') {
              event.preventDefault();
              if (!open) openMenu();
              else setActiveIndex((index) => Math.min(filtered.length - 1, index + 1));
            } else if (event.key === 'ArrowUp') {
              event.preventDefault();
              setActiveIndex((index) => Math.max(0, index - 1));
            } else if (event.key === 'Enter') {
              if (open && filtered[activeIndex]) {
                event.preventDefault();
                selectOption(filtered[activeIndex]!);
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
            if (open) {
              setOpen(false);
              setQuery('');
            } else {
              openMenu();
            }
          }}
        >
          <Icon name="chevron" class={`nav-chevron${open ? ' is-open' : ''}`} />
        </button>
      </div>
      {open && (
        <div class="searchable-select-menu" id={listId}>
          {filtered.length === 0 ? (
            <p class="searchable-select-empty">No matching options.</p>
          ) : (
            filtered.map((option, index) => (
              <button
                type="button"
                key={option.value}
                data-value={option.value}
                class={`searchable-select-option${
                  option.value === value ? ' is-selected' : ''
                }${index === activeIndex ? ' is-active' : ''}`}
                onMouseEnter={() => setActiveIndex(index)}
                onClick={() => selectOption(option)}
              >
                {option.label}
              </button>
            ))
          )}
        </div>
      )}
    </div>
  );
}
