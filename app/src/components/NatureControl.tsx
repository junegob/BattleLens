import { useEffect, useMemo, useState } from 'preact/hooks';

import { getNatureEffect } from '../../../teambuilder/src/set-editor';
import { Icon } from './Icon';

export interface NatureControlProps {
  id?: string;
  ariaLabel: string;
  value: string;
  options: readonly string[];
  disabled?: boolean;
  onChange: (value: string) => void;
}

const STAT_NAMES: Record<string, string> = {
  atk: 'Attack',
  def: 'Defense',
  spa: 'Sp. Atk',
  spd: 'Sp. Def',
  spe: 'Speed',
};

function natureDescription(name: string): string {
  const effect = getNatureEffect(name);
  if (!effect) return 'Nature effects are unavailable.';
  if (!effect.plus || !effect.minus) {
    return 'Neutral nature: no stats are raised or lowered.';
  }
  const plus = STAT_NAMES[effect.plus] ?? effect.plus;
  const minus = STAT_NAMES[effect.minus] ?? effect.minus;
  return `Raises ${plus} by 10% and lowers ${minus} by 10%.`;
}

/** App-styled nature select with a hover/focus tooltip describing its stat changes. */
export function NatureControl({
  id = 'set-nature',
  ariaLabel,
  value,
  options,
  disabled = false,
  onChange,
}: NatureControlProps) {
  const [open, setOpen] = useState(false);
  const hasEffect = useMemo(() => getNatureEffect(value) !== null, [value]);
  const description = useMemo(() => natureDescription(value), [value]);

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

  const tipId = `nature-tip-${(value || 'none').replace(/[^a-zA-Z0-9_-]/g, '-').toLowerCase()}`;

  return (
    <label
      class={`stats-panel-nature set-id-field id-control id-control-nature${
        open && hasEffect ? ' is-open' : ''
      }`}
      onMouseEnter={() => {
        if (hasEffect) setOpen(true);
      }}
      onMouseLeave={() => setOpen(false)}
      onMouseOver={() => {
        if (hasEffect) setOpen(true);
      }}
      onMouseOut={(event) => {
        const next = (event as MouseEvent).relatedTarget as Node | null;
        const current = event.currentTarget as HTMLElement | null;
        if (!next || !current || !current.contains(next)) setOpen(false);
      }}
    >
      <Icon name="nature" class="id-control-icon" />
      <select
        id={id}
        class="set-id-select"
        aria-label={ariaLabel}
        aria-describedby={open && hasEffect ? tipId : undefined}
        value={value}
        disabled={disabled}
        onFocus={() => {
          if (hasEffect) setOpen(true);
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
      {open && hasEffect && (
        <span class="nature-detail-card" role="tooltip" id={tipId}>
          <span class="nature-detail-head">
            <Icon name="nature" class="nature-detail-icon" />
            <strong>{value} Nature</strong>
          </span>
          <span class="nature-detail-desc">{description}</span>
        </span>
      )}
    </label>
  );
}
