import type { ReactNode } from 'react';

interface SegmentedProps<T extends string | number> {
  label: string;
  value: T;
  options: { value: T; label: string }[];
  onChange(value: T): void;
  /** Something to know about the choice as it stands. */
  note?: ReactNode;
}

/** A row of mutually exclusive choices. */
export function Segmented<T extends string | number>({ label, value, options, onChange, note }: SegmentedProps<T>) {
  return (
    <div className="field">
      <span className="field-label">{label}</span>
      <div className="segmented" role="radiogroup" aria-label={label}>
        {options.map((option) => (
          <button
            key={option.value}
            type="button"
            role="radio"
            aria-checked={option.value === value}
            onClick={() => onChange(option.value)}
          >
            {option.label}
          </button>
        ))}
      </div>
      {note}
    </div>
  );
}
