import React, { createContext, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { api } from '../api/client';
import { useAuth } from './AuthContext';
import { AppSettings, CustomFieldDef, FieldDefEntityType, OptionCategory, OptionItem } from '../types';

const DEFAULT_SETTINGS: AppSettings = {
  currency_symbol: '$',
  currency_code: 'AUD',
  compact_tables: 'false',
};

interface HardwareSettingsContextValue {
  settings: AppSettings;
  options: OptionItem[];
  fieldDefs: CustomFieldDef[];
  formatCurrency: (amount: number | null | undefined) => string;
  getOptionsForCategory: (category: OptionCategory) => OptionItem[];
  getOptionNames: (category: OptionCategory) => string[];
  getOptionColor: (category: OptionCategory, name: string, fallback?: string) => string;
  getFieldDefsForEntity: (entity: FieldDefEntityType) => CustomFieldDef[];
  setLocalSetting: (key: string, value: string) => void;
  updateSettings: (patch: Partial<AppSettings>) => Promise<void>;
  refreshHardwareSettings: () => Promise<void>;
}

const HardwareSettingsContext = createContext<HardwareSettingsContextValue | null>(null);

export const HardwareSettingsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { user, workspaceRevision } = useAuth();
  const [settings, setSettings] = useState<AppSettings>(DEFAULT_SETTINGS);
  const [options, setOptions] = useState<OptionItem[]>([]);
  const [fieldDefs, setFieldDefs] = useState<CustomFieldDef[]>([]);

  const refreshHardwareSettings = useCallback(async () => {
    if (!user) return;
    try {
      const [s, opts, defs] = await Promise.all([
        api.get<AppSettings>('/settings'),
        api.get<OptionItem[]>('/options'),
        api.get<CustomFieldDef[]>('/field-defs'),
      ]);
      setSettings({ ...DEFAULT_SETTINGS, ...s });
      setOptions(opts);
      setFieldDefs(defs);
    } catch {
      // leave defaults if unauthenticated or transiently unavailable
    }
  }, [user]);

  useEffect(() => {
    if (user) {
      refreshHardwareSettings();
    }
  }, [user, workspaceRevision, refreshHardwareSettings]);

  const setLocalSetting = useCallback((key: string, value: string) => {
    setSettings((prev) => ({ ...prev, [key]: value }));
  }, []);

  const updateSettings = useCallback(async (patch: Partial<AppSettings>) => {
    const cleanPatch: Record<string, string> = {};
    for (const [k, v] of Object.entries(patch)) {
      if (v !== undefined) cleanPatch[k] = String(v);
    }
    setSettings((prev) => ({ ...prev, ...cleanPatch }));
    const updated = await api.put<AppSettings>('/settings', cleanPatch);
    setSettings({ ...DEFAULT_SETTINGS, ...updated });
  }, []);

  const optionsByCat = useMemo(() => {
    const map = new Map<OptionCategory, OptionItem[]>();
    for (const opt of options) {
      const list = map.get(opt.category) ?? [];
      list.push(opt);
      map.set(opt.category, list);
    }
    return map;
  }, [options]);

  const fieldDefsByEntity = useMemo(() => {
    const map = new Map<FieldDefEntityType, CustomFieldDef[]>();
    for (const fd of fieldDefs) {
      const list = map.get(fd.entity_type) ?? [];
      list.push(fd);
      map.set(fd.entity_type, list);
    }
    return map;
  }, [fieldDefs]);

  const getOptionsForCategory = useCallback(
    (category: OptionCategory) => optionsByCat.get(category) ?? [],
    [optionsByCat]
  );

  const getOptionNames = useCallback(
    (category: OptionCategory) => (optionsByCat.get(category) ?? []).map((o) => o.name),
    [optionsByCat]
  );

  const getOptionColor = useCallback(
    (category: OptionCategory, name: string, fallback = '#6366f1') => {
      const hit = (optionsByCat.get(category) ?? []).find(
        (o) => o.name.toLowerCase() === name.toLowerCase()
      );
      return hit?.color || fallback;
    },
    [optionsByCat]
  );

  const getFieldDefsForEntity = useCallback(
    (entity: FieldDefEntityType) => fieldDefsByEntity.get(entity) ?? [],
    [fieldDefsByEntity]
  );

  const formatCurrency = useCallback(
    (amount: number | null | undefined) => {
      if (amount === null || amount === undefined || Number.isNaN(amount)) return '—';
      const sym = settings.currency_symbol || '$';
      const sign = amount < 0 ? '-' : '';
      const abs = Math.abs(amount);
      const formatted = Number.isInteger(abs)
        ? abs.toLocaleString()
        : abs.toLocaleString(undefined, { minimumFractionDigits: 2, maximumFractionDigits: 2 });
      return `${sign}${sym}${formatted}`;
    },
    [settings.currency_symbol]
  );

  const value = useMemo(
    () => ({
      settings,
      options,
      fieldDefs,
      formatCurrency,
      getOptionsForCategory,
      getOptionNames,
      getOptionColor,
      getFieldDefsForEntity,
      setLocalSetting,
      updateSettings,
      refreshHardwareSettings,
    }),
    [
      settings,
      options,
      fieldDefs,
      formatCurrency,
      getOptionsForCategory,
      getOptionNames,
      getOptionColor,
      getFieldDefsForEntity,
      setLocalSetting,
      updateSettings,
      refreshHardwareSettings,
    ]
  );

  return (
    <HardwareSettingsContext.Provider value={value}>
      {children}
    </HardwareSettingsContext.Provider>
  );
};

export function useHardwareSettings(): HardwareSettingsContextValue {
  const ctx = useContext(HardwareSettingsContext);
  if (!ctx) {
    throw new Error('useHardwareSettings must be used inside HardwareSettingsProvider');
  }
  return ctx;
}
