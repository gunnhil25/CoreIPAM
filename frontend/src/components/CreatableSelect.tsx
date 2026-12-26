import React, { useEffect, useState } from 'react';
import { List } from 'lucide-react';

const CUSTOM_SENTINEL = '__coreipam_custom__';

interface CreatableSelectProps {
  value: string;
  onChange: (value: string) => void;
  options: string[];
  placeholder?: string;
  required?: boolean;
  className?: string;
}

export const CreatableSelect: React.FC<CreatableSelectProps> = ({
  value,
  onChange,
  options,
  placeholder = 'Enter custom value...',
  required = false,
  className = 'mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]',
}) => {
  const [customMode, setCustomMode] = useState(false);

  const normalizedOptions = Array.from(
    new Set([...options, ...(value && !options.includes(value) ? [value] : [])])
  );

  // If value matches an existing preset option (e.g. modal reopened for another item), exit custom mode
  useEffect(() => {
    if (customMode && value && options.includes(value)) {
      setCustomMode(false);
    }
  }, [value, options, customMode]);

  // If not in custom mode and value is empty while options exist, sync state to options[0]
  useEffect(() => {
    if (!customMode && !value && options.length > 0) {
      onChange(options[0]);
    }
  }, [customMode, value, options, onChange]);

  if (customMode) {
    return (
      <div className="mt-1 flex items-center gap-1.5">
        <input
          required={required}
          autoFocus
          value={value}
          onChange={(e) => onChange(e.target.value)}
          placeholder={placeholder}
          className="w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none focus:border-indigo-500"
        />
        <button
          type="button"
          onClick={() => {
            setCustomMode(false);
            if (!value.trim() && options.length > 0) {
              onChange(options[0]);
            }
          }}
          className="p-2 rounded-lg border bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)] shrink-0"
          title="Back to preset list"
        >
          <List className="w-3.5 h-3.5" />
        </button>
      </div>
    );
  }

  return (
    <select
      required={required}
      value={value}
      onChange={(e) => {
        if (e.target.value === CUSTOM_SENTINEL) {
          onChange('');
          setCustomMode(true);
        } else {
          onChange(e.target.value);
        }
      }}
      className={className}
    >
      {normalizedOptions.length === 0 && (
        <option value="" disabled>
          No options — choose + Custom...
        </option>
      )}
      {normalizedOptions.map((opt) => (
        <option key={opt} value={opt}>
          {opt}
        </option>
      ))}
      <option value={CUSTOM_SENTINEL}>+ Custom...</option>
    </select>
  );
};
