import { useEffect, useRef, useState } from 'preact/hooks';

import { Icon } from './Icon';
import { TypeLabel } from './TypeIcon';

export interface TypeSelectProps {
  id?: string;
  ariaLabel: string;
  value: string;
  types: readonly string[];
  disabled?: boolean;
  onChange: (type: string) => void;
}

/** Colour-coded, type-icon dropdown for choosing a shared Monotype team type. */
export function TypeSelect({
  id,
  ariaLabel,
  value,
  types,
  disabled = false,
  onChange,
}: TypeSelectProps) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(() => Math.max(0, types.indexOf(value)));
  const rootRef = useRef<HTMLDivElement | null>(null);
  const listId = `${id ?? 'type-select'}-options`;

  useEffect(() => {
    if (!open) return;
    const handleOutside = (event: Event) => {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener('pointerdown', handleOutside);
    document.addEventListener('focusin', handleOutside);
    return () => {
      document.removeEventListener('pointerdown', handleOutside);
      document.removeEventListener('focusin', handleOutside);
    };
  }, [open]);

  const choose = (type: string) => {
    setOpen(false);
    onChange(type);
  };

  return (
    <div class="type-select" ref={rootRef} data-type={value}>
      <button
        type="button"
        id={id}
        class="type-select-trigger"
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        data-value={value}
        disabled={disabled}
        onClick={() => {
          if (disabled) return;
          setOpen((current) => {
            if (!current) setActiveIndex(Math.max(0, types.indexOf(value)));
            return !current;
          });
        }}
        onKeyDown={(event) => {
          if (disabled) return;
          if (event.key === 'Escape') {
            setOpen(false);
          } else if (event.key === 'ArrowDown') {
            event.preventDefault();
            if (!open) {
              setOpen(true);
              setActiveIndex(Math.max(0, types.indexOf(value)));
            } else {
              setActiveIndex((index) => Math.min(types.length - 1, index + 1));
            }
          } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            setActiveIndex((index) => Math.max(0, index - 1));
          } else if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            if (open && types[activeIndex]) choose(types[activeIndex]!);
            else setOpen(true);
          }
        }}
      >
        <span class="type-select-value">
          <TypeLabel type={value}>{value}</TypeLabel>
        </span>
        <Icon name="chevron" class={`type-select-chevron${open ? ' is-open' : ''}`} />
      </button>
      {open && (
        <div class="type-select-menu" id={listId} role="group" aria-label={`${ariaLabel} options`}>
          {types.map((type, index) => (
            <button
              type="button"
              key={type}
              class={`type-select-option${type === value ? ' is-selected' : ''}${
                index === activeIndex ? ' is-active' : ''
              }`}
              data-type={type}
              data-value={type}
              aria-pressed={type === value}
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
