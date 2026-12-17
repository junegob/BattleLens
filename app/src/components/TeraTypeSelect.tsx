import { TypeDropdown } from './TypeDropdown';

export interface TeraTypeSelectProps {
  id?: string;
  ariaLabel: string;
  value: string | null;
  types: readonly string[];
  disabled?: boolean;
  onChange: (value: string | null) => void;
}

/** Searchable tera-type dropdown; options show icon + name, selected value shows only its icon. */
export function TeraTypeSelect({
  id,
  ariaLabel,
  value,
  types,
  disabled = false,
  onChange,
}: TeraTypeSelectProps) {
  return (
    <TypeDropdown
      id={id}
      ariaLabel={ariaLabel}
      value={value}
      types={types}
      variant="tera"
      includeNone
      disabled={disabled}
      onChange={onChange}
    />
  );
}
