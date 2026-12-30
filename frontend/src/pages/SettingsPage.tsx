import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Download,
  FileSpreadsheet,
  KeyRound,
  Plus,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { useHardwareSettings } from '../context/HardwareSettingsContext';
import { BackupSnapshotMeta, FieldDefEntityType, OptionCategory } from '../types';
import { ConfirmModal } from '../components/ConfirmModal';
import { HardwareTrackerImportModal } from '../components/HardwareTrackerImportModal';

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

const TAG_PALETTE = ['#3b82f6', '#10b981', '#8b5cf6', '#f59e0b', '#ef4444', '#06b6d4', '#ec4899', '#64748b'];

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function summarizeRestored(restored: Record<string, number>): string {
  return `Restored ${restored.sites ?? 0} sites, ${restored.subnets ?? 0} subnets, ${restored.ip_addresses ?? 0} IPs, ${restored.devices ?? 0} devices.`;
}

export const SettingsPage: React.FC = () => {
  const { user, authEnabled } = useAuth();
  const toast = useToast();
  const {
    settings,
    getOptionsForCategory,
    getFieldDefsForEntity,
    setLocalSetting,
    updateSettings,
    refreshHardwareSettings,
  } = useHardwareSettings();
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [snapshots, setSnapshots] = useState<BackupSnapshotMeta[]>([]);
  const [busyAction, setBusyAction] = useState(false);
  const [pendingRestore, setPendingRestore] = useState<string | null>(null);
  const [pendingDeleteSnap, setPendingDeleteSnap] = useState<string | null>(null);
  const [pendingImportPayload, setPendingImportPayload] = useState<{ name: string; parsed: unknown } | null>(null);
  const [htImportOpen, setHtImportOpen] = useState(false);
  const [optScope, setOptScope] = useState<OptionCategory>('wishlist_role');
  const [newOptName, setNewOptName] = useState('');
  const [newOptColor, setNewOptColor] = useState('#3b82f6');
  const [fdEntity, setFdEntity] = useState<FieldDefEntityType>('device');
  const [newFdName, setNewFdName] = useState('');
  const [newFdType, setNewFdType] = useState<'text' | 'number' | 'url' | 'date'>('text');
  const [newFdUnit, setNewFdUnit] = useState('');
  const fileRef = useRef<HTMLInputElement>(null);

  const isAdmin = user?.role === 'admin';
  const canEdit = user?.role === 'admin' || user?.role === 'editor';

  const loadSnapshots = async () => {
    if (!isAdmin) return;
    try {
      setSnapshots(await api.get<BackupSnapshotMeta[]>('/backup/snapshots'));
    } catch {
      // ignore initial error
    }
  };

  useEffect(() => {
    loadSnapshots();
  }, [isAdmin]);

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMessage('');
    if (newPassword !== confirmPassword) {
      setError('New password and confirmation do not match.');
      return;
    }
    setBusyAction(true);
    try {
      await api.post('/auth/change-password', {
        current_password: currentPassword,
        new_password: newPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setMessage('Password updated successfully.');
      toast.success('Password updated');
    } catch (err: any) {
      setError(err.message || 'Failed to change password.');
    } finally {
      setBusyAction(false);
    }
  };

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
        setMessage('Database already contains data. Sample seed skipped.');
        toast.info('Database is not empty — sample seed skipped');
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

  return (
    <div className="space-y-5 max-w-3xl">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Settings &amp; Backup</h1>
        <p className="text-xs text-[var(--fg-muted)]">
          Manage your account password, JSON/CSV exports, and Proxmox LXC server snapshots
        </p>
      </div>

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

      {authEnabled && user && user.id !== 0 && (
        <form onSubmit={handlePasswordChange} className="rounded-2xl border bg-[var(--surface)] p-5 space-y-3 text-xs card-elevated">
          <div>
            <h2 className="text-sm font-semibold">Change My Password</h2>
            <p className="text-xs text-[var(--fg-muted)] mt-0.5">
              Signed in as <span className="font-mono text-[var(--fg)]">{user.username}</span>
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <label className="block">
              <span className="text-[var(--fg-muted)]">Current Password</span>
              <input
                required
                type="password"
                value={currentPassword}
                onChange={(e) => setCurrentPassword(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none"
              />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">New Password (min 8)</span>
              <input
                required
                minLength={8}
                type="password"
                value={newPassword}
                onChange={(e) => setNewPassword(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none"
              />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Confirm New Password</span>
              <input
                required
                minLength={8}
                type="password"
                value={confirmPassword}
                onChange={(e) => setConfirmPassword(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none"
              />
            </label>
          </div>
          <button
            type="submit"
            disabled={busyAction}
            className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-medium disabled:opacity-50"
          >
            <KeyRound className="w-3.5 h-3.5" /> Update Password
          </button>
        </form>
      )}

      <div className="rounded-2xl border bg-[var(--surface)] p-5 space-y-4 card-elevated">
        <div>
          <h2 className="text-sm font-semibold">JSON Backup &amp; CSV Exports</h2>
          <p className="text-xs text-[var(--fg-muted)] mt-0.5">
            Download a full <span className="font-mono">coreipam-v1</span> JSON backup (sites, racks, VLANs, subnets,
            IPs, devices, links, SSIDs, VPNs, topology layouts) or export CSV tables.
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
          {isAdmin && (
            <>
              <button
                onClick={() => fileRef.current?.click()}
                disabled={busyAction}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border hover:bg-[var(--surface-2)] text-xs font-medium disabled:opacity-50"
              >
                <Upload className="w-3.5 h-3.5" /> Import JSON Backup
              </button>
              <input ref={fileRef} type="file" accept="application/json,.json" onChange={handleFilePicked} className="hidden" />
            </>
          )}
        </div>
        <div className="pt-3 border-t flex flex-wrap items-center gap-2">
          <span className="text-[11px] text-[var(--fg-muted)] mr-1">Export CSV:</span>
          {(['ips', 'devices', 'subnets', 'drives', 'transactions'] as const).map((entity) => (
            <button
              key={entity}
              disabled={busyAction}
              onClick={() => handleExportCsv(entity)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border bg-[var(--surface-2)]/50 hover:bg-[var(--surface-2)] text-[11px] font-medium capitalize disabled:opacity-50"
            >
              <FileSpreadsheet className="w-3 h-3 text-emerald-600 dark:text-emerald-400" /> {entity}
            </button>
          ))}
        </div>
      </div>

      {canEdit && (
        <div className="rounded-2xl border bg-[var(--surface)] p-5 space-y-4 text-xs card-elevated">
          <div>
            <h2 className="text-sm font-semibold">Hardware &amp; Ledger Preferences</h2>
            <p className="text-xs text-[var(--fg-muted)] mt-0.5">
              Currency formatting across Purchase History &amp; Wishlist, plus table density.
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
            <label className="block">
              <span className="text-[var(--fg-muted)]">Currency Symbol</span>
              <input
                maxLength={4}
                value={settings.currency_symbol}
                onChange={(e) => updateSettings({ currency_symbol: e.target.value })}
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-semibold"
              />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Currency Code</span>
              <input
                maxLength={6}
                value={settings.currency_code}
                onChange={(e) => updateSettings({ currency_code: e.target.value.toUpperCase() })}
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-semibold"
              />
            </label>
            <label className="flex items-center gap-2 pb-2 cursor-pointer">
              <input
                type="checkbox"
                checked={settings.compact_tables === 'true'}
                onChange={(e) => updateSettings({ compact_tables: String(e.target.checked) })}
              />
              <span>Compact hardware tables</span>
            </label>
          </div>

          <div className="pt-3 border-t space-y-3">
            <div className="flex items-center justify-between gap-3">
              <div>
                <div className="font-medium text-[var(--fg)]">Translucent Top Bar</div>
                <div className="text-[11px] text-[var(--fg-muted)]">
                  Frosted glass effect on the sticky header bar while scrolling
                </div>
              </div>
              <button
                type="button"
                role="switch"
                aria-checked={settings.topbar_translucent !== 'false'}
                onClick={() =>
                  updateSettings({
                    topbar_translucent: String(settings.topbar_translucent === 'false'),
                  })
                }
                className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors ${
                  settings.topbar_translucent !== 'false' ? 'bg-indigo-500' : 'bg-[var(--surface-2)] border'
                }`}
              >
                <span
                  className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${
                    settings.topbar_translucent !== 'false' ? 'translate-x-4.5' : 'translate-x-1'
                  }`}
                />
              </button>
            </div>

            {settings.topbar_translucent !== 'false' && (
              <div className="space-y-1.5">
                <div className="flex items-center justify-between text-[11px]">
                  <span className="text-[var(--fg-muted)]">Top Bar Opacity (lower = more translucent)</span>
                  <div className="flex items-center gap-2">
                    <span className="font-mono font-semibold tabular-nums">
                      {settings.topbar_opacity || '55'}%
                    </span>
                    {(settings.topbar_opacity || '55') !== '55' && (
                      <button
                        type="button"
                        onClick={() => updateSettings({ topbar_opacity: '55' })}
                        className="text-[10px] text-[var(--accent-fg)] hover:underline"
                      >
                        Reset
                      </button>
                    )}
                  </div>
                </div>
                <input
                  type="range"
                  min={15}
                  max={95}
                  step={5}
                  value={Number(settings.topbar_opacity ?? 55)}
                  onChange={(e) => setLocalSetting('topbar_opacity', e.target.value)}
                  onPointerUp={(e) => updateSettings({ topbar_opacity: (e.target as HTMLInputElement).value })}
                  onKeyUp={(e) => updateSettings({ topbar_opacity: (e.target as HTMLInputElement).value })}
                  onBlur={(e) => updateSettings({ topbar_opacity: e.target.value })}
                  className="w-full accent-indigo-500 cursor-pointer"
                />
                <div className="flex justify-between text-[10px] text-[var(--fg-muted)]">
                  <span>15% (Very glass)</span>
                  <span>55% (Default)</span>
                  <span>95% (Nearly solid)</span>
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {canEdit && (
        <div className="rounded-2xl border bg-[var(--surface)] p-5 space-y-4 text-xs card-elevated">
          <div>
            <h2 className="text-sm font-semibold">Custom Categories &amp; Tags</h2>
            <p className="text-xs text-[var(--fg-muted)] mt-0.5">
              Add or remove colored dropdown options for hardware, drives, purchases, and wishlist.
            </p>
          </div>
          <div className="flex flex-wrap gap-1.5">
            {HW_OPTION_SCOPES.map((s) => (
              <button
                key={s.category}
                type="button"
                onClick={() => setOptScope(s.category)}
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
                  className={`w-5 h-5 rounded-full ${newOptColor === c ? 'ring-2 ring-indigo-500 ring-offset-1 ring-offset-[var(--surface)]' : ''}`}
                  style={{ backgroundColor: c }}
                />
              ))}
            </div>
            <button type="submit" disabled={!newOptName.trim()} className="inline-flex items-center gap-1 px-3 py-1.5 rounded-lg bg-indigo-500 text-white font-medium disabled:opacity-40">
              <Plus className="w-3.5 h-3.5" /> Add
            </button>
          </form>
          <div className="flex flex-wrap gap-1.5">
            {getOptionsForCategory(optScope).map((o) => (
              <span key={o.id} className="inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border bg-[var(--surface-2)]/60">
                <span className="w-2 h-2 rounded-full" style={{ backgroundColor: o.color || '#6366f1' }} />
                <span>{o.name}</span>
                <button
                  type="button"
                  onClick={async () => {
                    await api.del(`/options/${o.id}`);
                    await refreshHardwareSettings();
                  }}
                  className="text-[var(--fg-muted)] hover:text-rose-500"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </span>
            ))}
          </div>
        </div>
      )}

      {canEdit && (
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
                onClick={() => setFdEntity(ent.value)}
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
            <select value={newFdType} onChange={(e) => setNewFdType(e.target.value as typeof newFdType)} className="px-2.5 py-1.5 rounded-lg border bg-[var(--surface-2)]">
              <option value="text">Text</option>
              <option value="number">Number</option>
              <option value="date">Date</option>
              <option value="url">URL</option>
            </select>
            <div className="flex gap-1.5">
              <input value={newFdUnit} onChange={(e) => setNewFdUnit(e.target.value)} placeholder="Unit (W)" className="w-full px-2.5 py-1.5 rounded-lg border bg-[var(--surface-2)]" />
              <button type="submit" disabled={!newFdName.trim()} className="px-3 py-1.5 rounded-lg bg-indigo-500 text-white font-medium disabled:opacity-40 shrink-0">Add</button>
            </div>
          </form>
          <div className="space-y-1">
            {getFieldDefsForEntity(fdEntity).length === 0 ? (
              <p className="text-[var(--fg-muted)]">No templates for this section yet.</p>
            ) : (
              getFieldDefsForEntity(fdEntity).map((fd) => (
                <div key={fd.id} className="flex items-center justify-between px-3 py-1.5 rounded-lg border bg-[var(--surface-2)]/40">
                  <span>
                    <strong>{fd.field_name}</strong>{' '}
                    <span className="text-[var(--fg-muted)]">({fd.field_type}{fd.unit ? `, ${fd.unit}` : ''})</span>
                  </span>
                  <button
                    type="button"
                    onClick={async () => {
                      await api.del(`/field-defs/${fd.id}`);
                      await refreshHardwareSettings();
                    }}
                    className="text-[var(--fg-muted)] hover:text-rose-500"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              ))
            )}
          </div>
        </div>
      )}

      {isAdmin && (
        <div className="rounded-2xl border border-indigo-500/35 bg-indigo-500/5 p-5 space-y-3 card-elevated">
          <div>
            <h2 className="text-sm font-semibold">Import from Hardware Tracker</h2>
            <p className="text-xs text-[var(--fg-muted)] mt-0.5">
              Migrate your <span className="font-mono">hardware-tracker</span> JSON backup with a 2-step reconciliation wizard that auto-matches existing devices (IP/name/role) and links unassigned purchases without creating duplicates.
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
      )}

      {isAdmin ? (
        <>
          <div className="rounded-2xl border bg-[var(--surface)] p-5 space-y-4 card-elevated">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold">Server Snapshots</h2>
                <p className="text-xs text-[var(--fg-muted)] mt-0.5">
                  Save and restore timestamped JSON snapshots stored in the server <span className="font-mono">backups/</span> directory.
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
                No server snapshots saved yet.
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

          <div className="rounded-2xl border bg-[var(--surface)] p-5 space-y-3 card-elevated">
            <div>
              <h2 className="text-sm font-semibold">Sample Homelab Data</h2>
              <p className="text-xs text-[var(--fg-muted)] mt-0.5">
                Populates an example homelab (sites, 12U rack, 4 VLANs, subnets, Proxmox host with VMs/LXCs, links,
                SSIDs, and VPNs) if your database is empty.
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
        </>
      ) : (
        <div className="rounded-2xl border bg-[var(--surface)] p-5 text-xs text-[var(--fg-muted)] card-elevated">
          Importing JSON backups, managing server snapshots, and loading sample data require the{' '}
          <span className="font-medium text-[var(--fg)]">admin</span> role.
        </div>
      )}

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
        title="Delete Server Snapshot?"
        description={pendingDeleteSnap ? `Permanently delete snapshot "${pendingDeleteSnap}" from disk?` : ''}
        busy={busyAction}
        onConfirm={handleConfirmDeleteSnapshot}
        onClose={() => setPendingDeleteSnap(null)}
      />

      <HardwareTrackerImportModal
        open={htImportOpen}
        onClose={() => setHtImportOpen(false)}
        onImported={loadSnapshots}
      />
    </div>
  );
};
