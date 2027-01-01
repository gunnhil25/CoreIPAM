import React, { useEffect, useRef, useState } from 'react';
import { Link, useSearchParams } from 'react-router-dom';
import {
  ArrowRight,
  Camera,
  Check,
  Database,
  Download,
  FileSpreadsheet,
  ListPlus,
  Monitor,
  Moon,
  Palette,
  Pencil,
  Plus,
  RotateCcw,
  Sparkles,
  Sun,
  Tags,
  Trash2,
  Upload,
  Users,
  X,
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { ThemeMode, useTheme } from '../context/ThemeContext';
import { useHardwareSettings } from '../context/HardwareSettingsContext';
import {
  BackupSnapshotMeta,
  DeviceRoleOption,
  FieldDefEntityType,
  LineStyle,
  OptionCategory,
  OptionItem,
} from '../types';
import { ConfirmModal } from '../components/ConfirmModal';
import { HardwareTrackerImportModal } from '../components/HardwareTrackerImportModal';

type SettingsSectionId = 'general' | 'categories' | 'fields' | 'backups' | 'imports';

const SETTINGS_SECTIONS: Array<{
  id: SettingsSectionId;
  label: string;
  subtitle: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'general', label: 'General & Appearance', subtitle: 'Theme, currency, display', icon: Palette },
  { id: 'categories', label: 'Categories & Roles', subtitle: 'Dropdowns, tags, styles', icon: Tags },
  { id: 'fields', label: 'Field Templates', subtitle: 'Reusable custom fields', icon: ListPlus },
  { id: 'backups', label: 'Backups & Snapshots', subtitle: 'JSON, CSV, server backups', icon: Database },
  { id: 'imports', label: 'Imports & Seed Data', subtitle: 'Migration & sample data', icon: Upload },
];

const THEME_OPTIONS: Array<{
  mode: ThemeMode;
  label: string;
  description: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { mode: 'light', label: 'Light', description: 'Always bright surface', icon: Sun },
  { mode: 'dark', label: 'Dark', description: 'Always dark surface', icon: Moon },
  { mode: 'system', label: 'System', description: 'Match OS preference', icon: Monitor },
];

const NETWORK_OPTION_SCOPES: Array<{ category: OptionCategory; label: string; placeholder: string }> = [
  { category: 'link_type', label: 'Link Types', placeholder: 'e.g. twinax, dac, coax...' },
  { category: 'wireless_security', label: 'Wireless Security', placeholder: 'e.g. WPA3-Enterprise...' },
  { category: 'vpn_protocol', label: 'VPN Protocols', placeholder: 'e.g. tailscale, zerotier...' },
];

const HW_OPTION_SCOPES: Array<{ category: OptionCategory; label: string }> = [
  { category: 'hardware_type', label: 'Hardware Types' },
  { category: 'device_status', label: 'Device Statuses' },
  { category: 'component_category', label: 'Components' },
  { category: 'drive_type', label: 'Drive Types' },
  { category: 'drive_interface', label: 'Interfaces' },
  { category: 'drive_status', label: 'Drive Statuses' },
  { category: 'purchase_category', label: 'Purchase Cats' },
  { category: 'purchase_status', label: 'Purchase Statuses' },
  { category: 'wishlist_role', label: 'Wishlist Roles' },
  { category: 'wishlist_status', label: 'Wishlist Statuses' },
];

const FIELD_ENTITIES: Array<{ value: FieldDefEntityType; label: string }> = [
  { value: 'device', label: 'Devices' },
  { value: 'component', label: 'Components' },
  { value: 'drive', label: 'Drives' },
  { value: 'transaction', label: 'Purchases' },
  { value: 'wishlist', label: 'Wishlist' },
];

const CSV_ENTITIES: Array<{ entity: 'ips' | 'devices' | 'subnets' | 'drives' | 'transactions'; label: string }> = [
  { entity: 'ips', label: 'IP Addresses' },
  { entity: 'devices', label: 'Devices' },
  { entity: 'subnets', label: 'Subnets' },
  { entity: 'drives', label: 'Storage Drives' },
  { entity: 'transactions', label: 'Purchase History' },
];

const LINE_STYLES: Array<{ value: LineStyle; label: string }> = [
  { value: 'solid', label: 'Solid' },
  { value: 'dashed', label: 'Dashed' },
  { value: 'dotted', label: 'Dotted' },
  { value: 'long-dash', label: 'Long Dash' },
];

const TAG_PALETTE = ['#3b82f6', '#10b981', '#8b5cf6', '#f59e0b', '#ef4444', '#06b6d4', '#ec4899', '#64748b'];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function summarizeRestored(restored: Record<string, number>): string {
  return `Restored ${restored.sites ?? 0} sites, ${restored.subnets ?? 0} subnets, ${restored.ip_addresses ?? 0} IPs, ${restored.devices ?? 0} devices.`;
}

function parseSectionParam(value: string | null): SettingsSectionId {
  if (value === 'categories' || value === 'fields' || value === 'backups' || value === 'imports') {
    return value;
  }
  return 'general';
}

export const SettingsPage: React.FC = () => {
  const { user } = useAuth();
  const { theme, resolvedTheme, setTheme } = useTheme();
  const toast = useToast();
  const [searchParams, setSearchParams] = useSearchParams();
  const activeSection = parseSectionParam(searchParams.get('section'));

  const setActiveSection = (section: SettingsSectionId) => {
    const next = new URLSearchParams(searchParams);
    if (section === 'general') {
      next.delete('section');
    } else {
      next.set('section', section);
    }
    setSearchParams(next, { replace: true });
  };

  const {
    settings,
    getOptionsForCategory,
    getFieldDefsForEntity,
    updateSettings,
    refreshHardwareSettings,
  } = useHardwareSettings();

  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [busyAction, setBusyAction] = useState(false);

  // Backups & snapshots state
  const [snapshots, setSnapshots] = useState<BackupSnapshotMeta[]>([]);
  const [pendingRestore, setPendingRestore] = useState<string | null>(null);
  const [pendingDeleteSnap, setPendingDeleteSnap] = useState<string | null>(null);
  const [pendingImportPayload, setPendingImportPayload] = useState<{ name: string; parsed: unknown } | null>(null);
  const [pendingResetMode, setPendingResetMode] = useState<'clean' | 'demo' | null>(null);
  const [htImportOpen, setHtImportOpen] = useState(false);
  const fileRef = useRef<HTMLInputElement>(null);

  // Device roles state
  const [roles, setRoles] = useState<DeviceRoleOption[]>([]);
  const [newRoleName, setNewRoleName] = useState('');
  const [editingRoleId, setEditingRoleId] = useState<number | null>(null);
  const [editRoleName, setEditRoleName] = useState('');

  // Network options state
  const [netScope, setNetScope] = useState<OptionCategory>('link_type');
  const [newNetName, setNewNetName] = useState('');
  const [newNetColor, setNewNetColor] = useState('#3b82f6');
  const [newNetStyle, setNewNetStyle] = useState<LineStyle>('solid');
  const [editingNetId, setEditingNetId] = useState<number | null>(null);
  const [editNetName, setEditNetName] = useState('');

  // Hardware & ledger options state
  const [optScope, setOptScope] = useState<OptionCategory>('wishlist_role');
  const [newOptName, setNewOptName] = useState('');
  const [newOptColor, setNewOptColor] = useState('#3b82f6');
  const [editingOptId, setEditingOptId] = useState<number | null>(null);
  const [editOptName, setEditOptName] = useState('');

  // Field templates state
  const [fdEntity, setFdEntity] = useState<FieldDefEntityType>('device');
  const [newFdName, setNewFdName] = useState('');
  const [newFdType, setNewFdType] = useState<'text' | 'number' | 'url' | 'date'>('text');
  const [newFdUnit, setNewFdUnit] = useState('');
  const [editingFdId, setEditingFdId] = useState<number | null>(null);
  const [editFdName, setEditFdName] = useState('');
  const [editFdType, setEditFdType] = useState<'text' | 'number' | 'url' | 'date'>('text');
  const [editFdUnit, setEditFdUnit] = useState('');

  const canEdit = Boolean(user);

  const loadSnapshots = async () => {
    try {
      setSnapshots(await api.get<BackupSnapshotMeta[]>('/backup/snapshots'));
    } catch {
      // ignore initial error
    }
  };

  const loadRoles = async () => {
    try {
      setRoles(await api.get<DeviceRoleOption[]>('/devices/roles'));
    } catch {
      // ignore initial error
    }
  };

  useEffect(() => {
    if (activeSection === 'backups' || activeSection === 'imports') {
      loadSnapshots();
    }
  }, [activeSection]);

  useEffect(() => {
    if (activeSection === 'categories') {
      loadRoles();
    }
  }, [activeSection]);

  const handleExportJson = async () => {
    setError('');
    setMessage('');
    setBusyAction(true);
    try {
      const dateTag = new Date().toISOString().slice(0, 10);
      await api.download('/backup/export', `coreipam_backup_${dateTag}.json`);
      setMessage('JSON backup downloaded.');
      toast.success('Downloaded JSON backup');
    } catch (err: any) {
      setError(err.message || 'Export failed.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleExportCsv = async (entity: 'ips' | 'devices' | 'subnets' | 'drives' | 'transactions') => {
    setError('');
    setMessage('');
    setBusyAction(true);
    try {
      const dateTag = new Date().toISOString().slice(0, 10);
      await api.download(`/backup/export/csv?entity=${entity}`, `coreipam_${entity}_${dateTag}.csv`);
      setMessage(`Exported ${entity} CSV.`);
      toast.success(`Downloaded ${entity} CSV`);
    } catch (err: any) {
      setError(err.message || 'CSV export failed.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (fileRef.current) fileRef.current.value = '';
    if (!file) return;
    setError('');
    setMessage('');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      setPendingImportPayload({ name: file.name, parsed });
    } catch {
      setError('Selected file is not valid JSON.');
    }
  };

  const handleConfirmImport = async () => {
    if (!pendingImportPayload) return;
    setBusyAction(true);
    setError('');
    setMessage('');
    try {
      const res = await api.post<{ status: string; restored: Record<string, number> }>(
        '/backup/import',
        pendingImportPayload.parsed
      );
      const summary = summarizeRestored(res.restored || {});
      setMessage(summary);
      toast.success(summary);
      setPendingImportPayload(null);
    } catch (err: any) {
      setError(err.message || 'Invalid backup file.');
      setPendingImportPayload(null);
    } finally {
      setBusyAction(false);
    }
  };

  const handleCreateSnapshot = async () => {
    setError('');
    setMessage('');
    setBusyAction(true);
    try {
      const snap = await api.post<BackupSnapshotMeta>('/backup/snapshots');
      setMessage(`Created server snapshot: ${snap.filename}`);
      toast.success(`Created snapshot ${snap.filename}`);
      await loadSnapshots();
    } catch (err: any) {
      setError(err.message || 'Failed to create snapshot.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleDownloadSnapshot = async (filename: string) => {
    try {
      await api.download(`/backup/snapshots/${encodeURIComponent(filename)}`, filename);
      toast.success(`Downloaded ${filename}`);
    } catch (err: any) {
      toast.error(err.message || 'Download failed.');
    }
  };

  const handleConfirmRestoreSnapshot = async () => {
    if (!pendingRestore) return;
    setBusyAction(true);
    setError('');
    setMessage('');
    try {
      const res = await api.post<{ status: string; restored: Record<string, number> }>(
        `/backup/snapshots/${encodeURIComponent(pendingRestore)}/restore`
      );
      const summary = summarizeRestored(res.restored || {});
      setMessage(summary);
      toast.success(summary);
      setPendingRestore(null);
    } catch (err: any) {
      setError(err.message || 'Restore failed.');
      setPendingRestore(null);
    } finally {
      setBusyAction(false);
    }
  };

  const handleConfirmDeleteSnapshot = async () => {
    if (!pendingDeleteSnap) return;
    setBusyAction(true);
    setError('');
    setMessage('');
    try {
      await api.del(`/backup/snapshots/${encodeURIComponent(pendingDeleteSnap)}`);
      setMessage(`Deleted snapshot: ${pendingDeleteSnap}`);
      toast.success(`Deleted ${pendingDeleteSnap}`);
      setPendingDeleteSnap(null);
      await loadSnapshots();
    } catch (err: any) {
      setError(err.message || 'Delete failed.');
      setPendingDeleteSnap(null);
    } finally {
      setBusyAction(false);
    }
  };

  const handleSeed = async () => {
    setError('');
    setMessage('');
    setBusyAction(true);
    try {
      const res = await api.post<{ status: string; seeded: Record<string, number> }>('/seed/homelab');
      if (res.seeded.skipped) {
        setMessage('Workspace already contains data. Sample seed skipped.');
        toast.info('Workspace is not empty — sample seed skipped');
      } else {
        setMessage('Loaded sample homelab dataset.');
        toast.success('Loaded sample homelab dataset');
      }
    } catch (err: any) {
      setError(err.message || 'Seed failed.');
    } finally {
      setBusyAction(false);
    }
  };

  const handleConfirmResetWorkspace = async () => {
    if (!pendingResetMode) return;
    setError('');
    setMessage('');
    setBusyAction(true);
    try {
      const res = await api.post<{ status: string; mode: string; pre_reset_snapshot?: string | null }>(
        '/backup/reset',
        { mode: pendingResetMode, create_pre_snapshot: true }
      );
      const snapNote = res.pre_reset_snapshot ? ` (snapshot saved: ${res.pre_reset_snapshot})` : '';
      const msg =
        pendingResetMode === 'demo'
          ? `Workspace reset with sample homelab data${snapNote}.`
          : `Workspace reset to empty state${snapNote}.`;
      setMessage(msg);
      toast.success(msg);
      setPendingResetMode(null);
      await refreshHardwareSettings();
      await loadSnapshots();
    } catch (err: any) {
      setError(err.message || 'Failed to reset workspace.');
      setPendingResetMode(null);
    } finally {
      setBusyAction(false);
    }
  };

  // Device role handlers
  const handleAddRole = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!newRoleName.trim()) return;
    try {
      await api.post('/devices/roles', { name: newRoleName.trim() });
      setNewRoleName('');
      await loadRoles();
      toast.success('Device role added');
    } catch (err: any) {
      toast.error(err.message || 'Failed to add role');
    }
  };

  const handleSaveRole = async (id: number) => {
    if (!editRoleName.trim()) return;
    try {
      await api.put(`/devices/roles/${id}`, { name: editRoleName.trim() });
      setEditingRoleId(null);
      await loadRoles();
      toast.success('Device role renamed');
    } catch (err: any) {
      toast.error(err.message || 'Failed to rename role');
    }
  };

  const handleDeleteRole = async (id: number) => {
    try {
      await api.del(`/devices/roles/${id}`);
      await loadRoles();
      toast.success('Device role removed');
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete role');
    }
  };

  // Option update helper
  const handleRenameOption = async (opt: OptionItem, nextName: string, clearFn: () => void) => {
    const cleaned = nextName.trim();
    if (!cleaned) return;
    if (cleaned === opt.name) {
      clearFn();
      return;
    }
    try {
      await api.put(`/options/${opt.id}`, { name: cleaned });
      clearFn();
      await refreshHardwareSettings();
      toast.success('Option renamed');
    } catch (err: any) {
      toast.error(err.message || 'Failed to rename option');
    }
  };

  const handleUpdateOptionStyle = async (opt: OptionItem, patch: { color?: string; line_style?: LineStyle }) => {
    try {
      await api.put(`/options/${opt.id}`, patch);
      await refreshHardwareSettings();
    } catch (err: any) {
      toast.error(err.message || 'Failed to update option');
    }
  };

  const handleCycleOptionColor = async (opt: OptionItem) => {
    const currentIdx = TAG_PALETTE.findIndex((c) => c.toLowerCase() === (opt.color || '').toLowerCase());
    const nextColor = TAG_PALETTE[(currentIdx + 1) % TAG_PALETTE.length];
    await handleUpdateOptionStyle(opt, { color: nextColor });
  };

  const activeNetMeta = NETWORK_OPTION_SCOPES.find((s) => s.category === netScope)!;

  return (
    <div className="space-y-5 max-w-5xl">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Settings</h1>
        <p className="text-xs text-[var(--fg-muted)]">
          Configure appearance, regional preferences, categories, field templates, backups, and imports
        </p>
      </div>

      <div className="md:grid md:grid-cols-[220px_minmax(0,1fr)] md:gap-6 items-start space-y-4 md:space-y-0">
        {/* Section Navigation Rail */}
        <nav
          aria-label="Settings sections"
          className="flex md:flex-col gap-1 overflow-x-auto pb-1 md:pb-0 md:sticky md:top-6"
        >
          {SETTINGS_SECTIONS.map(({ id, label, subtitle, icon: Icon }) => {
            const active = activeSection === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => {
                  setMessage('');
                  setError('');
                  setActiveSection(id);
                }}
                aria-current={active ? 'page' : undefined}
                className={`flex items-start gap-2.5 px-3 py-2.5 rounded-xl text-left transition-colors shrink-0 md:w-full border ${
                  active
                    ? 'bg-indigo-500/12 border-indigo-500/30 text-[var(--accent-fg)]'
                    : 'border-transparent text-[var(--fg-muted)] hover:text-[var(--fg)] hover:bg-[var(--surface)]'
                }`}
              >
                <Icon className="w-4 h-4 shrink-0 mt-0.5" />
                <div className="min-w-0">
                  <div className={`text-xs font-medium whitespace-nowrap ${active ? 'font-semibold' : ''}`}>
                    {label}
                  </div>
                  <div className="hidden md:block text-[10px] text-[var(--fg-muted)] truncate mt-0.5">
                    {subtitle}
                  </div>
                </div>
              </button>
            );
          })}
        </nav>

        {/* Active Section Content */}
        <div className="space-y-4 min-w-0">
          {message && (
            <div className="p-3 rounded-xl border border-emerald-500/35 bg-emerald-500/15 text-emerald-800 dark:text-emerald-300 text-xs">
              {message}
            </div>
          )}
          {error && (
            <div className="p-3 rounded-xl border border-rose-500/35 bg-rose-500/15 text-rose-800 dark:text-rose-300 text-xs">
              {error}
            </div>
          )}

          {/* Section 1: General & Appearance */}
          {activeSection === 'general' && (
            <>
              <div className="rounded-2xl border bg-[var(--surface)] p-5 space-y-4 text-xs card-elevated">
                <div>
                  <h2 className="text-sm font-semibold">Theme &amp; Appearance</h2>
                  <p className="text-xs text-[var(--fg-muted)] mt-0.5">
                    Choose how CoreIPAM renders across this browser.
                    {theme === 'system' && (
                      <span className="ml-1">
                        Following OS preference (currently <span className="font-medium text-[var(--fg)]">{resolvedTheme}</span>).
                      </span>
                    )}
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  {THEME_OPTIONS.map(({ mode, label, description, icon: Icon }) => {
                    const active = theme === mode;
                    return (
                      <button
                        key={mode}
                        type="button"
                        onClick={() => setTheme(mode)}
                        aria-pressed={active}
                        className={`flex items-start gap-3 p-3.5 rounded-xl border text-left transition-all ${
                          active
                            ? 'border-indigo-500 bg-indigo-500/10 ring-1 ring-indigo-500/30'
                            : 'bg-[var(--surface-2)]/40 hover:bg-[var(--surface-2)]'
                        }`}
                      >
                        <span
                          className={`p-2 rounded-lg shrink-0 ${
                            active ? 'bg-indigo-500 text-white' : 'bg-[var(--surface)] border text-[var(--fg-muted)]'
                          }`}
                        >
                          <Icon className="w-4 h-4" />
                        </span>
                        <div className="min-w-0">
                          <div className="font-semibold text-[var(--fg)]">{label}</div>
                          <div className="text-[11px] text-[var(--fg-muted)] mt-0.5">{description}</div>
                        </div>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="rounded-2xl border bg-[var(--surface)] p-5 space-y-4 text-xs card-elevated">
                <div>
                  <h2 className="text-sm font-semibold">Regional &amp; Table Display</h2>
                  <p className="text-xs text-[var(--fg-muted)] mt-0.5">
                    Currency formatting across Purchase History &amp; Wishlist, plus table density.
                  </p>
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <label className="block">
                    <span className="text-[var(--fg-muted)]">Currency Symbol</span>
                    <input
                      maxLength={4}
                      disabled={!canEdit}
                      value={settings.currency_symbol}
                      onChange={(e) => updateSettings({ currency_symbol: e.target.value })}
                      className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-semibold disabled:opacity-50"
                    />
                  </label>
                  <label className="block">
                    <span className="text-[var(--fg-muted)]">Currency Code</span>
                    <input
                      maxLength={6}
                      disabled={!canEdit}
                      value={settings.currency_code}
                      onChange={(e) => updateSettings({ currency_code: e.target.value.toUpperCase() })}
                      className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-semibold disabled:opacity-50"
                    />
                  </label>
                </div>

                <div className="pt-3 border-t flex items-center justify-between gap-3">
                  <div>
                    <div className="font-medium text-[var(--fg)]">Compact Hardware Tables</div>
                    <div className="text-[11px] text-[var(--fg-muted)]">
                      Use tighter row padding on hardware, storage, and purchase ledger tables
                    </div>
                  </div>
                  <button
                    type="button"
                    role="switch"
                    disabled={!canEdit}
                    aria-checked={settings.compact_tables === 'true'}
                    onClick={() => updateSettings({ compact_tables: String(settings.compact_tables !== 'true') })}
                    className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
                      settings.compact_tables === 'true' ? 'bg-indigo-500' : 'bg-[var(--surface-2)] border'
                    }`}
                  >
                    <span
                      className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${
                        settings.compact_tables === 'true' ? 'translate-x-4.5' : 'translate-x-1'
                      }`}
                    />
                  </button>
                </div>
              </div>

              <div className="rounded-2xl border bg-[var(--surface)] p-5 flex flex-wrap items-center justify-between gap-3 text-xs card-elevated">
                <div className="flex items-start gap-3">
                  <span className="p-2 rounded-lg bg-[var(--surface-2)] border text-[var(--accent-fg)] shrink-0">
                    <Users className="w-4 h-4" />
                  </span>
                  <div>
                    <h2 className="text-sm font-semibold">Account &amp; Security</h2>
                    <p className="text-xs text-[var(--fg-muted)] mt-0.5">
                      Password changes and user account management live on the Users &amp; Access page.
                    </p>
                  </div>
                </div>
                <Link
                  to="/users"
                  className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border bg-[var(--surface-2)]/60 hover:bg-[var(--surface-2)] text-xs font-medium text-[var(--fg)] transition-colors"
                >
                  Go to Users &amp; Account <ArrowRight className="w-3.5 h-3.5" />
                </Link>
              </div>
            </>
          )}

          {/* Section 2: Categories & Roles */}
          {activeSection === 'categories' && (
            <>
              {/* Device Roles */}
              <div className="rounded-2xl border bg-[var(--surface)] p-5 space-y-4 text-xs card-elevated">
                <div>
                  <h2 className="text-sm font-semibold">Device Roles</h2>
                  <p className="text-xs text-[var(--fg-muted)] mt-0.5">
                    Manage roles shown in device forms and topology filters. Renaming automatically updates existing devices.
                  </p>
                </div>
                {canEdit && (
                  <form onSubmit={handleAddRole} className="flex gap-2">
                    <input
                      value={newRoleName}
                      onChange={(e) => setNewRoleName(e.target.value)}
                      placeholder="New role (e.g. firewall, smart-pdu, kvm)..."
                      className="flex-1 px-3 py-1.5 rounded-lg border bg-[var(--surface-2)]"
                    />
                    <button
                      type="submit"
                      disabled={!newRoleName.trim()}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-500 text-white font-medium disabled:opacity-40 shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add
                    </button>
                  </form>
                )}
                <div className="flex flex-wrap gap-1.5">
                  {roles.map((r) =>
                    editingRoleId === r.id ? (
                      <div key={r.id} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border bg-[var(--surface-2)]">
                        <input
                          autoFocus
                          value={editRoleName}
                          onChange={(e) => setEditRoleName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleSaveRole(r.id);
                            } else if (e.key === 'Escape') {
                              setEditingRoleId(null);
                            }
                          }}
                          className="w-28 px-1.5 py-0.5 rounded bg-[var(--surface)] border text-xs outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleSaveRole(r.id)}
                          className="text-emerald-600 dark:text-emerald-400"
                          title="Save"
                        >
                          <Check className="w-3 h-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setEditingRoleId(null)}
                          className="text-[var(--fg-muted)]"
                          title="Cancel"
                        >
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ) : (
                      <span
                        key={r.id}
                        className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border bg-[var(--surface-2)]/60 font-mono"
                      >
                        <span>{r.name}</span>
                        {canEdit && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingRoleId(r.id);
                                setEditRoleName(r.name);
                              }}
                              className="text-[var(--fg-muted)] hover:text-[var(--fg)]"
                              title="Rename role"
                            >
                              <Pencil className="w-2.5 h-2.5" />
                            </button>
                            <button
                              type="button"
                              onClick={() => handleDeleteRole(r.id)}
                              className="text-[var(--fg-muted)] hover:text-rose-500"
                              title="Delete role"
                            >
                              <Trash2 className="w-2.5 h-2.5" />
                            </button>
                          </>
                        )}
                      </span>
                    )
                  )}
                </div>
              </div>

              {/* Network & Topology Options */}
              <div className="rounded-2xl border bg-[var(--surface)] p-5 space-y-4 text-xs card-elevated">
                <div>
                  <h2 className="text-sm font-semibold">Network &amp; Topology Options</h2>
                  <p className="text-xs text-[var(--fg-muted)] mt-0.5">
                    Configure link types (with topology colors and line styles), wireless security modes, and VPN protocols.
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {NETWORK_OPTION_SCOPES.map((s) => (
                    <button
                      key={s.category}
                      type="button"
                      onClick={() => {
                        setNetScope(s.category);
                        setEditingNetId(null);
                      }}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-medium ${
                        netScope === s.category
                          ? 'bg-indigo-500 text-white'
                          : 'bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)]'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>

                {canEdit && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!newNetName.trim()) return;
                      try {
                        await api.post('/options', {
                          category: netScope,
                          name: newNetName.trim(),
                          color: netScope === 'link_type' ? newNetColor : undefined,
                          line_style: netScope === 'link_type' ? newNetStyle : undefined,
                        });
                        setNewNetName('');
                        await refreshHardwareSettings();
                        toast.success('Option added');
                      } catch (err: any) {
                        toast.error(err.message || 'Failed to add option');
                      }
                    }}
                    className="flex flex-wrap items-center gap-2"
                  >
                    <input
                      value={newNetName}
                      onChange={(e) => setNewNetName(e.target.value)}
                      placeholder={activeNetMeta.placeholder}
                      className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg border bg-[var(--surface-2)]"
                    />
                    {netScope === 'link_type' && (
                      <>
                        <select
                          value={newNetStyle}
                          onChange={(e) => setNewNetStyle(e.target.value as LineStyle)}
                          className="px-2.5 py-1.5 rounded-lg border bg-[var(--surface-2)]"
                        >
                          {LINE_STYLES.map((ls) => (
                            <option key={ls.value} value={ls.value}>
                              {ls.label}
                            </option>
                          ))}
                        </select>
                        <div className="flex items-center gap-1">
                          {TAG_PALETTE.map((c) => (
                            <button
                              key={c}
                              type="button"
                              onClick={() => setNewNetColor(c)}
                              className={`w-5 h-5 rounded-full ${
                                newNetColor === c ? 'ring-2 ring-indigo-500 ring-offset-1 ring-offset-[var(--surface)]' : ''
                              }`}
                              style={{ backgroundColor: c }}
                            />
                          ))}
                        </div>
                      </>
                    )}
                    <button
                      type="submit"
                      disabled={!newNetName.trim()}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-500 text-white font-medium disabled:opacity-40 shrink-0"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add
                    </button>
                  </form>
                )}

                {netScope === 'link_type' ? (
                  <div className="space-y-1.5">
                    {getOptionsForCategory('link_type').map((o) => (
                      <div
                        key={o.id}
                        className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 rounded-xl border bg-[var(--surface-2)]/40"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <button
                            type="button"
                            disabled={!canEdit}
                            onClick={() => handleCycleOptionColor(o)}
                            className="w-3.5 h-3.5 rounded-full shrink-0 border border-black/15 disabled:cursor-default"
                            style={{ backgroundColor: o.color || '#6366f1' }}
                            title={canEdit ? 'Click to cycle color' : undefined}
                          />
                          {editingNetId === o.id ? (
                            <div className="inline-flex items-center gap-1">
                              <input
                                autoFocus
                                value={editNetName}
                                onChange={(e) => setEditNetName(e.target.value)}
                                onKeyDown={(e) => {
                                  if (e.key === 'Enter') {
                                    e.preventDefault();
                                    handleRenameOption(o, editNetName, () => setEditingNetId(null));
                                  } else if (e.key === 'Escape') {
                                    setEditingNetId(null);
                                  }
                                }}
                                className="px-2 py-0.5 rounded bg-[var(--surface)] border text-xs outline-none"
                              />
                              <button
                                type="button"
                                onClick={() => handleRenameOption(o, editNetName, () => setEditingNetId(null))}
                                className="text-emerald-600 dark:text-emerald-400"
                              >
                                <Check className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={() => setEditingNetId(null)}
                                className="text-[var(--fg-muted)]"
                              >
                                <X className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ) : (
                            <span className="font-mono font-medium">{o.name}</span>
                          )}
                        </div>
                        <div className="flex items-center gap-2">
                          <select
                            disabled={!canEdit}
                            value={o.line_style || 'solid'}
                            onChange={(e) => handleUpdateOptionStyle(o, { line_style: e.target.value as LineStyle })}
                            className="px-2 py-1 rounded-lg border bg-[var(--surface)] text-[11px] disabled:opacity-60"
                          >
                            {LINE_STYLES.map((ls) => (
                              <option key={ls.value} value={ls.value}>
                                {ls.label}
                              </option>
                            ))}
                          </select>
                          {canEdit && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingNetId(o.id);
                                  setEditNetName(o.name);
                                }}
                                className="p-1 rounded text-[var(--fg-muted)] hover:text-[var(--fg)]"
                                title="Rename"
                              >
                                <Pencil className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  await api.del(`/options/${o.id}`);
                                  await refreshHardwareSettings();
                                }}
                                className="p-1 rounded text-[var(--fg-muted)] hover:text-rose-500"
                                title="Delete"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                ) : (
                  <div className="flex flex-wrap gap-1.5">
                    {getOptionsForCategory(netScope).map((o) =>
                      editingNetId === o.id ? (
                        <div key={o.id} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border bg-[var(--surface-2)]">
                          <input
                            autoFocus
                            value={editNetName}
                            onChange={(e) => setEditNetName(e.target.value)}
                            onKeyDown={(e) => {
                              if (e.key === 'Enter') {
                                e.preventDefault();
                                handleRenameOption(o, editNetName, () => setEditingNetId(null));
                              } else if (e.key === 'Escape') {
                                setEditingNetId(null);
                              }
                            }}
                            className="w-28 px-1.5 py-0.5 rounded bg-[var(--surface)] border text-xs outline-none"
                          />
                          <button
                            type="button"
                            onClick={() => handleRenameOption(o, editNetName, () => setEditingNetId(null))}
                            className="text-emerald-600 dark:text-emerald-400"
                          >
                            <Check className="w-3 h-3" />
                          </button>
                          <button type="button" onClick={() => setEditingNetId(null)} className="text-[var(--fg-muted)]">
                            <X className="w-3 h-3" />
                          </button>
                        </div>
                      ) : (
                        <span key={o.id} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border bg-[var(--surface-2)]/60">
                          <span>{o.name}</span>
                          {canEdit && (
                            <>
                              <button
                                type="button"
                                onClick={() => {
                                  setEditingNetId(o.id);
                                  setEditNetName(o.name);
                                }}
                                className="text-[var(--fg-muted)] hover:text-[var(--fg)]"
                                title="Rename"
                              >
                                <Pencil className="w-2.5 h-2.5" />
                              </button>
                              <button
                                type="button"
                                onClick={async () => {
                                  await api.del(`/options/${o.id}`);
                                  await refreshHardwareSettings();
                                }}
                                className="text-[var(--fg-muted)] hover:text-rose-500"
                                title="Delete"
                              >
                                <Trash2 className="w-2.5 h-2.5" />
                              </button>
                            </>
                          )}
                        </span>
                      )
                    )}
                  </div>
                )}
              </div>

              {/* Hardware, Storage & Ledger Categories */}
              <div className="rounded-2xl border bg-[var(--surface)] p-5 space-y-4 text-xs card-elevated">
                <div>
                  <h2 className="text-sm font-semibold">Hardware, Storage &amp; Ledger Categories</h2>
                  <p className="text-xs text-[var(--fg-muted)] mt-0.5">
                    Add, recolor, rename, or remove dropdown options for active hardware, drives, purchases, and wishlist.
                  </p>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {HW_OPTION_SCOPES.map((s) => (
                    <button
                      key={s.category}
                      type="button"
                      onClick={() => {
                        setOptScope(s.category);
                        setEditingOptId(null);
                      }}
                      className={`px-2.5 py-1 rounded-full text-[11px] font-medium ${
                        optScope === s.category
                          ? 'bg-indigo-500 text-white'
                          : 'bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)]'
                      }`}
                    >
                      {s.label}
                    </button>
                  ))}
                </div>
                {canEdit && (
                  <form
                    onSubmit={async (e) => {
                      e.preventDefault();
                      if (!newOptName.trim()) return;
                      try {
                        await api.post('/options', { category: optScope, name: newOptName.trim(), color: newOptColor });
                        setNewOptName('');
                        await refreshHardwareSettings();
                        toast.success('Option added');
                      } catch (err: any) {
                        toast.error(err.message || 'Failed to add option');
                      }
                    }}
                    className="flex flex-wrap items-center gap-2"
                  >
                    <input
                      value={newOptName}
                      onChange={(e) => setNewOptName(e.target.value)}
                      placeholder="New option (e.g. Zigbee Hub)..."
                      className="flex-1 min-w-[180px] px-3 py-1.5 rounded-lg border bg-[var(--surface-2)]"
                    />
                    <div className="flex items-center gap-1">
                      {TAG_PALETTE.map((c) => (
                        <button
                          key={c}
                          type="button"
                          onClick={() => setNewOptColor(c)}
                          className={`w-5 h-5 rounded-full ${
                            newOptColor === c ? 'ring-2 ring-indigo-500 ring-offset-1 ring-offset-[var(--surface)]' : ''
                          }`}
                          style={{ backgroundColor: c }}
                        />
                      ))}
                    </div>
                    <button
                      type="submit"
                      disabled={!newOptName.trim()}
                      className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-500 text-white font-medium disabled:opacity-40"
                    >
                      <Plus className="w-3.5 h-3.5" /> Add
                    </button>
                  </form>
                )}
                <div className="flex flex-wrap gap-1.5">
                  {getOptionsForCategory(optScope).map((o) =>
                    editingOptId === o.id ? (
                      <div key={o.id} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full border bg-[var(--surface-2)]">
                        <input
                          autoFocus
                          value={editOptName}
                          onChange={(e) => setEditOptName(e.target.value)}
                          onKeyDown={(e) => {
                            if (e.key === 'Enter') {
                              e.preventDefault();
                              handleRenameOption(o, editOptName, () => setEditingOptId(null));
                            } else if (e.key === 'Escape') {
                              setEditingOptId(null);
                            }
                          }}
                          className="w-28 px-1.5 py-0.5 rounded bg-[var(--surface)] border text-xs outline-none"
                        />
                        <button
                          type="button"
                          onClick={() => handleRenameOption(o, editOptName, () => setEditingOptId(null))}
                          className="text-emerald-600 dark:text-emerald-400"
                        >
                          <Check className="w-3 h-3" />
                        </button>
                        <button type="button" onClick={() => setEditingOptId(null)} className="text-[var(--fg-muted)]">
                          <X className="w-3 h-3" />
                        </button>
                      </div>
                    ) : (
                      <span key={o.id} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border bg-[var(--surface-2)]/60">
                        <button
                          type="button"
                          disabled={!canEdit}
                          onClick={() => handleCycleOptionColor(o)}
                          className="w-2.5 h-2.5 rounded-full shrink-0 disabled:cursor-default"
                          style={{ backgroundColor: o.color || '#6366f1' }}
                          title={canEdit ? 'Click to cycle color' : undefined}
                        />
                        <span>{o.name}</span>
                        {canEdit && (
                          <>
                            <button
                              type="button"
                              onClick={() => {
                                setEditingOptId(o.id);
                                setEditOptName(o.name);
                              }}
                              className="text-[var(--fg-muted)] hover:text-[var(--fg)]"
                              title="Rename"
                            >
                              <Pencil className="w-2.5 h-2.5" />
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await api.del(`/options/${o.id}`);
                                await refreshHardwareSettings();
                              }}
                              className="text-[var(--fg-muted)] hover:text-rose-500"
                              title="Delete"
                            >
                              <Trash2 className="w-2.5 h-2.5" />
                            </button>
                          </>
                        )}
                      </span>
                    )
                  )}
                </div>
              </div>
            </>
          )}

          {/* Section 3: Custom Field Templates */}
          {activeSection === 'fields' && (
            <div className="rounded-2xl border bg-[var(--surface)] p-5 space-y-4 text-xs card-elevated">
              <div>
                <h2 className="text-sm font-semibold">Custom Field Templates</h2>
                <p className="text-xs text-[var(--fg-muted)] mt-0.5">
                  Define reusable custom variables (e.g. TDP, Warranty End) shown as 1-click chips inside forms.
                </p>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {FIELD_ENTITIES.map((ent) => (
                  <button
                    key={ent.value}
                    type="button"
                    onClick={() => {
                      setFdEntity(ent.value);
                      setEditingFdId(null);
                    }}
                    className={`px-2.5 py-1 rounded-full text-[11px] font-medium ${
                      fdEntity === ent.value
                        ? 'bg-indigo-500 text-white'
                        : 'bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)]'
                    }`}
                  >
                    {ent.label}
                  </button>
                ))}
              </div>
              {canEdit && (
                <form
                  onSubmit={async (e) => {
                    e.preventDefault();
                    if (!newFdName.trim()) return;
                    try {
                      await api.post('/field-defs', {
                        entity_type: fdEntity,
                        field_name: newFdName.trim(),
                        field_type: newFdType,
                        unit: newFdUnit.trim(),
                      });
                      setNewFdName('');
                      setNewFdUnit('');
                      await refreshHardwareSettings();
                      toast.success('Field template added');
                    } catch (err: any) {
                      toast.error(err.message || 'Failed to add template');
                    }
                  }}
                  className="grid grid-cols-1 sm:grid-cols-4 gap-2"
                >
                  <input
                    value={newFdName}
                    onChange={(e) => setNewFdName(e.target.value)}
                    placeholder="Field name (e.g. Idle Power)"
                    className="sm:col-span-2 px-3 py-1.5 rounded-lg border bg-[var(--surface-2)]"
                  />
                  <select
                    value={newFdType}
                    onChange={(e) => setNewFdType(e.target.value as typeof newFdType)}
                    className="px-2.5 py-1.5 rounded-lg border bg-[var(--surface-2)]"
                  >
                    <option value="text">Text</option>
                    <option value="number">Number</option>
                    <option value="date">Date</option>
                    <option value="url">URL</option>
                  </select>
                  <div className="flex gap-1.5">
                    <input
                      value={newFdUnit}
                      onChange={(e) => setNewFdUnit(e.target.value)}
                      placeholder="Unit (W)"
                      className="w-full px-2.5 py-1.5 rounded-lg border bg-[var(--surface-2)]"
                    />
                    <button
                      type="submit"
                      disabled={!newFdName.trim()}
                      className="px-3 py-1.5 rounded-lg bg-indigo-500 text-white font-medium disabled:opacity-40 shrink-0"
                    >
                      Add
                    </button>
                  </div>
                </form>
              )}
              <div className="space-y-1.5">
                {getFieldDefsForEntity(fdEntity).length === 0 ? (
                  <p className="text-[var(--fg-muted)] py-3 text-center border border-dashed rounded-xl">
                    No templates for this section yet.
                  </p>
                ) : (
                  getFieldDefsForEntity(fdEntity).map((fd) =>
                    editingFdId === fd.id ? (
                      <div key={fd.id} className="grid grid-cols-1 sm:grid-cols-4 gap-2 p-2 rounded-xl border bg-[var(--surface-2)]/60">
                        <input
                          value={editFdName}
                          onChange={(e) => setEditFdName(e.target.value)}
                          className="sm:col-span-2 px-2.5 py-1 rounded-lg border bg-[var(--surface)]"
                        />
                        <select
                          value={editFdType}
                          onChange={(e) => setEditFdType(e.target.value as typeof editFdType)}
                          className="px-2 py-1 rounded-lg border bg-[var(--surface)]"
                        >
                          <option value="text">Text</option>
                          <option value="number">Number</option>
                          <option value="date">Date</option>
                          <option value="url">URL</option>
                        </select>
                        <div className="flex items-center gap-1">
                          <input
                            value={editFdUnit}
                            onChange={(e) => setEditFdUnit(e.target.value)}
                            placeholder="Unit"
                            className="w-full px-2 py-1 rounded-lg border bg-[var(--surface)]"
                          />
                          <button
                            type="button"
                            onClick={async () => {
                              try {
                                await api.put(`/field-defs/${fd.id}`, {
                                  field_name: editFdName.trim(),
                                  field_type: editFdType,
                                  unit: editFdUnit.trim(),
                                });
                                setEditingFdId(null);
                                await refreshHardwareSettings();
                                toast.success('Template updated');
                              } catch (err: any) {
                                toast.error(err.message || 'Failed to update template');
                              }
                            }}
                            className="p-1.5 rounded-lg text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/15"
                            title="Save"
                          >
                            <Check className="w-3.5 h-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => setEditingFdId(null)}
                            className="p-1.5 rounded-lg text-[var(--fg-muted)] hover:bg-[var(--surface)]"
                            title="Cancel"
                          >
                            <X className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    ) : (
                      <div key={fd.id} className="flex items-center justify-between px-3 py-2 rounded-xl border bg-[var(--surface-2)]/40">
                        <span>
                          <strong>{fd.field_name}</strong>{' '}
                          <span className="text-[var(--fg-muted)]">
                            ({fd.field_type}{fd.unit ? `, ${fd.unit}` : ''})
                          </span>
                        </span>
                        {canEdit && (
                          <div className="flex items-center gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setEditingFdId(fd.id);
                                setEditFdName(fd.field_name);
                                setEditFdType(fd.field_type);
                                setEditFdUnit(fd.unit || '');
                              }}
                              className="p-1 text-[var(--fg-muted)] hover:text-[var(--fg)]"
                              title="Edit template"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={async () => {
                                await api.del(`/field-defs/${fd.id}`);
                                await refreshHardwareSettings();
                              }}
                              className="p-1 text-[var(--fg-muted)] hover:text-rose-500"
                              title="Delete template"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          </div>
                        )}
                      </div>
                    )
                  )
                )}
              </div>
            </div>
          )}

          {/* Section 4: Backups & Snapshots */}
          {activeSection === 'backups' && (
            <>
              <div className="rounded-2xl border bg-[var(--surface)] p-5 space-y-4 card-elevated">
                <div>
                  <h2 className="text-sm font-semibold">Full JSON Backup</h2>
                  <p className="text-xs text-[var(--fg-muted)] mt-0.5">
                    Download a full <span className="font-mono">coreipam-v1</span> JSON backup (sites, racks, VLANs,
                    subnets, IPs, devices, hardware, drives, ledger, links, SSIDs, VPNs, topology layouts).
                  </p>
                </div>
                <div className="flex flex-wrap gap-2.5">
                  <button
                    onClick={handleExportJson}
                    disabled={busyAction}
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-medium disabled:opacity-50"
                  >
                    <Download className="w-3.5 h-3.5" /> Export JSON Backup
                  </button>
                  <button
                    onClick={() => fileRef.current?.click()}
                    disabled={busyAction}
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border hover:bg-[var(--surface-2)] text-xs font-medium disabled:opacity-50"
                  >
                    <Upload className="w-3.5 h-3.5" /> Import JSON Backup
                  </button>
                  <input
                    ref={fileRef}
                    type="file"
                    accept="application/json,.json"
                    onChange={handleFilePicked}
                    className="hidden"
                  />
                </div>
              </div>

              <div className="rounded-2xl border bg-[var(--surface)] p-5 space-y-3 card-elevated">
                <div>
                  <h2 className="text-sm font-semibold">CSV Table Exports</h2>
                  <p className="text-xs text-[var(--fg-muted)] mt-0.5">
                    Export individual inventory tables for spreadsheets or audits.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  {CSV_ENTITIES.map(({ entity, label }) => (
                    <button
                      key={entity}
                      disabled={busyAction}
                      onClick={() => handleExportCsv(entity)}
                      className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg border bg-[var(--surface-2)]/50 hover:bg-[var(--surface-2)] text-xs font-medium disabled:opacity-50"
                    >
                      <FileSpreadsheet className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" /> {label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="rounded-2xl border bg-[var(--surface)] p-5 space-y-4 card-elevated">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-sm font-semibold">Workspace Snapshots</h2>
                    <p className="text-xs text-[var(--fg-muted)] mt-0.5">
                      Save and restore timestamped JSON snapshots stored exclusively for this workspace.
                    </p>
                  </div>
                  <button
                    onClick={handleCreateSnapshot}
                    disabled={busyAction}
                    className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-medium disabled:opacity-50"
                  >
                    <Camera className="w-3.5 h-3.5" /> {busyAction ? 'Working...' : 'Create Snapshot'}
                  </button>
                </div>

                {snapshots.length === 0 ? (
                  <p className="text-xs text-[var(--fg-muted)] py-4 text-center border border-dashed rounded-xl">
                    No snapshots saved for this workspace yet.
                  </p>
                ) : (
                  <div className="rounded-xl border overflow-x-auto">
                    <table className="w-full text-left text-xs">
                      <thead className="border-b bg-[var(--surface-2)]/60 text-[var(--fg-muted)]">
                        <tr>
                          <th className="px-3 py-2 font-medium">Filename</th>
                          <th className="px-3 py-2 font-medium">Contents</th>
                          <th className="px-3 py-2 font-medium">Size</th>
                          <th className="px-3 py-2 font-medium text-right">Actions</th>
                        </tr>
                      </thead>
                      <tbody className="divide-y">
                        {snapshots.map((s) => (
                          <tr key={s.filename} className="hover:bg-[var(--surface-2)]/45 transition-colors">
                            <td className="px-3 py-2">
                              <div className="font-mono text-[11px] font-medium">{s.filename}</div>
                              <div className="text-[10px] text-[var(--fg-muted)]">
                                {new Date(s.created_at).toLocaleString()}
                              </div>
                            </td>
                            <td className="px-3 py-2 text-[var(--fg-muted)] font-mono text-[11px]">
                              {s.subnet_count}s · {s.ip_count}ip · {s.device_count}d
                            </td>
                            <td className="px-3 py-2 font-mono text-[11px] text-[var(--fg-muted)]">
                              {formatBytes(s.size_bytes)}
                            </td>
                            <td className="px-3 py-2 text-right whitespace-nowrap">
                              <button
                                onClick={() => handleDownloadSnapshot(s.filename)}
                                className="inline-flex p-1.5 rounded-lg hover:bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)]"
                                title="Download"
                              >
                                <Download className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => setPendingRestore(s.filename)}
                                className="inline-flex p-1.5 rounded-lg hover:bg-indigo-500/15 text-[var(--accent-fg)]"
                                title="Restore"
                              >
                                <RotateCcw className="w-3.5 h-3.5" />
                              </button>
                              <button
                                onClick={() => setPendingDeleteSnap(s.filename)}
                                className="inline-flex p-1.5 rounded-lg hover:bg-rose-500/15 text-[var(--fg-muted)] hover:text-rose-500"
                                title="Delete"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>
                )}
              </div>
            </>
          )}

          {/* Section 5: Imports & Seed Data */}
          {activeSection === 'imports' && (
            <>
              <div className="rounded-2xl border border-indigo-500/35 bg-indigo-500/5 p-5 space-y-3 card-elevated">
                <div>
                  <h2 className="text-sm font-semibold">Import from Hardware Tracker</h2>
                  <p className="text-xs text-[var(--fg-muted)] mt-0.5">
                    Migrate your <span className="font-mono">hardware-tracker</span> JSON backup with a 2-step
                    reconciliation wizard that auto-matches existing devices (IP/name/role) and links unassigned
                    purchases without creating duplicates.
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => setHtImportOpen(true)}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-medium"
                >
                  <Upload className="w-3.5 h-3.5" /> Launch Import Wizard
                </button>
              </div>

              <div className="rounded-2xl border bg-[var(--surface)] p-5 space-y-3 card-elevated">
                <div>
                  <h2 className="text-sm font-semibold">Sample Homelab Data</h2>
                  <p className="text-xs text-[var(--fg-muted)] mt-0.5">
                    Populates an example homelab (sites, 12U rack, 4 VLANs, subnets, Proxmox host with VMs/LXCs,
                    links, SSIDs, and VPNs) if this workspace is empty.
                  </p>
                </div>
                <button
                  onClick={handleSeed}
                  disabled={busyAction}
                  className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-indigo-500/40 text-[var(--accent-fg)] hover:bg-indigo-500/15 text-xs font-medium disabled:opacity-50"
                >
                  <Sparkles className="w-3.5 h-3.5" /> Load Sample Homelab Data
                </button>
              </div>

              <div className="rounded-2xl border border-rose-500/30 bg-rose-500/5 p-5 space-y-3 card-elevated">
                <div>
                  <h2 className="text-sm font-semibold text-rose-700 dark:text-rose-300">Reset Workspace</h2>
                  <p className="text-xs text-[var(--fg-muted)] mt-0.5">
                    Clears all inventory, hardware, drives, purchases, wishlist, and topology data inside this
                    workspace only. An automatic safety snapshot is saved before resetting.
                  </p>
                </div>
                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => setPendingResetMode('clean')}
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-rose-500 hover:bg-rose-600 text-white text-xs font-medium disabled:opacity-50"
                  >
                    <RotateCcw className="w-3.5 h-3.5" /> Reset to Empty Workspace
                  </button>
                  <button
                    type="button"
                    disabled={busyAction}
                    onClick={() => setPendingResetMode('demo')}
                    className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-rose-500/40 text-rose-700 dark:text-rose-300 hover:bg-rose-500/15 text-xs font-medium disabled:opacity-50"
                  >
                    <Sparkles className="w-3.5 h-3.5" /> Reset with Sample Homelab
                  </button>
                </div>
              </div>
            </>
          )}
        </div>
      </div>

      <ConfirmModal
        open={!!pendingImportPayload}
        title="Import JSON Backup?"
        description={
          pendingImportPayload
            ? `Importing "${pendingImportPayload.name}" will replace all current IPAM inventory, subnets, and topology layouts.`
            : ''
        }
        confirmLabel="Replace & Import"
        busy={busyAction}
        onConfirm={handleConfirmImport}
        onClose={() => setPendingImportPayload(null)}
      />

      <ConfirmModal
        open={!!pendingRestore}
        title="Restore Server Snapshot?"
        description={
          pendingRestore
            ? `Restoring "${pendingRestore}" will replace all current IPAM inventory, subnets, and topology layouts.`
            : ''
        }
        confirmLabel="Restore Snapshot"
        busy={busyAction}
        onConfirm={handleConfirmRestoreSnapshot}
        onClose={() => setPendingRestore(null)}
      />

      <ConfirmModal
        open={!!pendingDeleteSnap}
        title="Delete Snapshot?"
        description={pendingDeleteSnap ? `Permanently delete snapshot "${pendingDeleteSnap}" from disk?` : ''}
        busy={busyAction}
        onConfirm={handleConfirmDeleteSnapshot}
        onClose={() => setPendingDeleteSnap(null)}
      />

      <ConfirmModal
        open={!!pendingResetMode}
        title={pendingResetMode === 'demo' ? 'Reset Workspace with Sample Data?' : 'Reset Workspace to Empty?'}
        description="This will wipe all inventory, hardware, storage drives, ledger entries, wishlist items, and topology layouts in this workspace. An automatic snapshot will be saved first."
        confirmLabel={pendingResetMode === 'demo' ? 'Reset & Seed Demo' : 'Reset Workspace'}
        busy={busyAction}
        onConfirm={handleConfirmResetWorkspace}
        onClose={() => setPendingResetMode(null)}
      />

      <HardwareTrackerImportModal
        open={htImportOpen}
        onClose={() => setHtImportOpen(false)}
        onImported={loadSnapshots}
      />
    </div>
  );
};
