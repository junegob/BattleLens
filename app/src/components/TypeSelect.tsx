import { TypeDropdown } from './TypeDropdown';

export { matchTypes } from './TypeDropdown';

export interface TypeSelectProps {
  id?: string;
  ariaLabel: string;
  value: string;
  types: readonly string[];
  disabled?: boolean;
  onChange: (type: string) => void;
}

/** Searchable Monotype shared-type dropdown; selected value collapses to its type icon. */
export function TypeSelect({
  id,
  ariaLabel,
  value,
  types,
  disabled = false,
  onChange,
}: TypeSelectProps) {
  return (
    <TypeDropdown
      id={id}
      ariaLabel={ariaLabel}
      value={value || null}
      types={types}
      variant="team"
      disabled={disabled}
      onChange={(next) => {
        if (next) onChange(next);
      }}
    />
  );
}
