import React from 'react';
import { Plus, X } from 'lucide-react';
import { useHardwareSettings } from '../context/HardwareSettingsContext';
import { FieldDefEntityType } from '../types';

export interface CustomFieldEntry {
  key: string;
  value: string;
}

export function recordToEntries(rec?: Record<string, string> | null): CustomFieldEntry[] {
  if (!rec) return [];
  return Object.entries(rec).map(([key, value]) => ({ key, value: String(value ?? '') }));
}

export function entriesToRecord(entries: CustomFieldEntry[]): Record<string, string> {
  const out: Record<string, string> = {};
  for (const e of entries) {
    const k = e.key.trim();
    if (k) out[k] = e.value.trim();
  }
  return out;
}

export const CustomFieldsEditor: React.FC<{
  entries: CustomFieldEntry[];
  onChange: (next: CustomFieldEntry[]) => void;
  entityType?: FieldDefEntityType;
}> = ({ entries, onChange, entityType }) => {
  const { getFieldDefsForEntity } = useHardwareSettings();
  const templates = entityType ? getFieldDefsForEntity(entityType) : [];
  const existingKeys = new Set(entries.map((e) => e.key.trim().toLowerCase()));
  const unusedTemplates = templates.filter((t) => !existingKeys.has(t.field_name.trim().toLowerCase()));

  const addRow = (key = '') => onChange([...entries, { key, value: '' }]);
  const updateRow = (idx: number, field: 'key' | 'value', val: string) =>
    onChange(entries.map((e, i) => (i === idx ? { ...e, [field]: val } : e)));
  const removeRow = (idx: number) => onChange(entries.filter((_, i) => i !== idx));

  return (
    <div className="border-t pt-3 space-y-2">
      <div className="flex items-center justify-between">
        <span className="text-[var(--fg-muted)] font-medium">Custom Fields ({entries.length})</span>
        <button
          type="button"
          onClick={() => addRow('')}
          className="inline-flex items-center gap-1 text-indigo-400 hover:underline text-[11px]"
        >
          <Plus className="w-3 h-3" /> Add Field
        </button>
      </div>
      {unusedTemplates.length > 0 && (
        <div className="flex flex-wrap gap-1.5">
          {unusedTemplates.map((tpl) => (
            <button
              key={tpl.id}
              type="button"
              onClick={() => addRow(tpl.field_name)}
              className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border border-dashed bg-[var(--surface-2)] text-[10px] text-[var(--fg-muted)] hover:text-[var(--fg)] hover:border-indigo-500/40"
            >
              <Plus className="w-2.5 h-2.5" />
              {tpl.field_name}
              {tpl.unit ? ` (${tpl.unit})` : ''}
            </button>
          ))}
        </div>
      )}
      {entries.length > 0 && (
        <div className="space-y-1.5">
          {entries.map((entry, idx) => (
            <div key={idx} className="grid grid-cols-12 gap-1.5 items-center">
              <input
                value={entry.key}
                onChange={(e) => updateRow(idx, 'key', e.target.value)}
                placeholder="Field name (e.g. Asset Tag)"
                className="col-span-5 px-2.5 py-1.5 rounded-lg border bg-[var(--surface-2)] text-xs"
              />
              <input
                value={entry.value}
                onChange={(e) => updateRow(idx, 'value', e.target.value)}
                placeholder="Value"
                className="col-span-6 px-2.5 py-1.5 rounded-lg border bg-[var(--surface-2)] text-xs"
              />
              <button
                type="button"
                onClick={() => removeRow(idx)}
                className="col-span-1 p-1 text-[var(--fg-muted)] hover:text-rose-400 flex justify-center"
                title="Remove field"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};

export const CustomFieldsBadges: React.FC<{ fields?: Record<string, string> | null }> = ({ fields }) => {
  if (!fields) return null;
  const items = Object.entries(fields).filter(([k]) => k.trim());
  if (items.length === 0) return null;
  return (
    <div className="flex flex-wrap gap-1 mt-1">
      {items.map(([k, v]) => (
        <span
          key={k}
          className="inline-flex items-center gap-1 px-1.5 py-0.5 rounded bg-[var(--surface-2)] border text-[10px] text-[var(--fg-muted)]"
        >
          <span className="font-medium text-[var(--fg)]">{k}:</span> {v}
        </span>
      ))}
    </div>
  );
};
