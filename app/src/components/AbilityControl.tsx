import { useEffect, useMemo, useState } from 'preact/hooks';

import { getAbility } from '../../../coach/src/dex';
import { Icon } from './Icon';

export interface AbilityControlProps {
  id?: string;
  ariaLabel: string;
  value: string;
  options: readonly string[];
  disabled?: boolean;
  onChange: (value: string) => void;
}

/**
 * App-styled ability select with a hover/focus tooltip showing the ability description from the
 * shared dex. Opens on pointer hover or keyboard focus; Escape or leaving closes it.
 */
export function AbilityControl({
  id = 'set-ability',
  ariaLabel,
  value,
  options,
  disabled = false,
  onChange,
}: AbilityControlProps) {
  const [open, setOpen] = useState(false);
  const ability = useMemo(() => {
    if (!value) return null;
    try {
      const found = getAbility(value);
      return found?.exists ? found : null;
    } catch {
      return null;
    }
  }, [value]);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') {
        event.preventDefault();
        setOpen(false);
      }
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [open]);

  const tipId = `ability-tip-${(ability?.name ?? value ?? 'none')
    .replace(/[^a-zA-Z0-9_-]/g, '-')
    .toLowerCase()}`;
  const description = ability?.shortDesc || ability?.desc || 'No description available.';

  return (
    <label
      class={`set-id-field id-control id-control-ability${open && ability ? ' is-open' : ''}`}
      title={ability ? `${ability.name}: ${description}` : 'Ability'}
      onMouseEnter={() => {
        if (ability) setOpen(true);
      }}
      onMouseLeave={() => setOpen(false)}
      onMouseOver={() => {
        if (ability) setOpen(true);
      }}
      onMouseOut={(event) => {
        const next = (event as MouseEvent).relatedTarget as Node | null;
        const current = event.currentTarget as HTMLElement | null;
        if (!next || !current || !current.contains(next)) setOpen(false);
      }}
    >
      <Icon name="spark" class="id-control-icon" />
      <select
        id={id}
        class="set-id-select"
        aria-label={ariaLabel}
        aria-describedby={open && ability ? tipId : undefined}
        value={value}
        disabled={disabled}
        onFocus={() => {
          if (ability) setOpen(true);
        }}
        onBlur={() => setOpen(false)}
        onChange={(event) => onChange(event.currentTarget.value)}
      >
        {options.map((option) => (
          <option key={option} value={option}>
            {option}
          </option>
        ))}
      </select>
      <Icon name="chevron" class="id-control-chevron" />
      {open && ability && (
        <span class="ability-detail-card" role="tooltip" id={tipId}>
          <span class="ability-detail-head">
            <Icon name="spark" class="ability-detail-icon" />
            <strong>{ability.name}</strong>
          </span>
          <span class="ability-detail-desc">{description}</span>
        </span>
      )}
    </label>
  );
}
