import { useEffect, useRef, useState } from 'preact/hooks';

import { Icon } from './Icon';
import { TypeLabel } from './TypeIcon';

export interface TeraTypeSelectProps {
  id?: string;
  ariaLabel: string;
  value: string | null;
  types: readonly string[];
  disabled?: boolean;
  onChange: (value: string | null) => void;
}

/** Compact colour-coded tera-type selector using official type icons plus a None option. */
export function TeraTypeSelect({
  id,
  ariaLabel,
  value,
  types,
  disabled = false,
  onChange,
}: TeraTypeSelectProps) {
  const [open, setOpen] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);
  const rootRef = useRef<HTMLDivElement | null>(null);
  const listId = `${id ?? 'tera-select'}-options`;
  const options: Array<string | null> = [null, ...types];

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

  const choose = (next: string | null) => {
    setOpen(false);
    onChange(next);
  };

  return (
    <div
      class={`set-id-field id-control id-control-tera tera-select${open ? ' is-open' : ''}`}
      ref={rootRef}
      data-type={value ?? undefined}
    >
      <button
        type="button"
        id={id}
        class={`tera-select-trigger${value ? '' : ' is-none'}`}
        role="combobox"
        aria-label={ariaLabel}
        aria-expanded={open}
        aria-controls={open ? listId : undefined}
        data-value={value ?? ''}
        data-type={value ?? undefined}
        disabled={disabled}
        title={value ? `Tera Type: ${value}` : 'Tera Type: None'}
        onClick={() => {
          if (disabled) return;
          setOpen((current) => {
            if (!current) setActiveIndex(Math.max(0, options.indexOf(value)));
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
              setActiveIndex(Math.max(0, options.indexOf(value)));
            } else {
              setActiveIndex((index) => Math.min(options.length - 1, index + 1));
            }
          } else if (event.key === 'ArrowUp') {
            event.preventDefault();
            setActiveIndex((index) => Math.max(0, index - 1));
          } else if (event.key === 'Enter' || event.key === ' ') {
            event.preventDefault();
            if (open) choose(options[activeIndex] ?? null);
            else setOpen(true);
          }
        }}
      >
        {value ? (
          <TypeLabel type={value}>{value}</TypeLabel>
        ) : (
          <>
            <Icon name="tera" class="id-control-icon" />
            <span>None</span>
          </>
        )}
        <Icon name="chevron" class="id-control-chevron" />
      </button>
      {open && (
        <div class="tera-select-menu" id={listId} role="group" aria-label={`${ariaLabel} options`}>
          {options.map((type, index) => (
            <button
              type="button"
              key={type ?? 'none'}
              class={`tera-select-option${type === value ? ' is-selected' : ''}${
                index === activeIndex ? ' is-active' : ''
              }${type === null ? ' is-none' : ''}`}
              data-type={type ?? undefined}
              data-value={type ?? ''}
              aria-label={type ?? 'None'}
              title={type ?? 'None'}
              aria-pressed={type === value}
              onMouseEnter={() => setActiveIndex(index)}
              onClick={() => choose(type)}
            >
              {type ? (
                <TypeLabel type={type}>{type}</TypeLabel>
              ) : (
                <>
                  <Icon name="tera" />
                  <span class="sr-only">None</span>
                </>
              )}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
