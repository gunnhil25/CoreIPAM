import React, { useEffect, useRef, useState } from 'react';
import {
  Camera,
  Download,
  FileSpreadsheet,
  KeyRound,
  RotateCcw,
  Sparkles,
  Trash2,
  Upload,
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { BackupSnapshotMeta } from '../types';
import { ConfirmModal } from '../components/ConfirmModal';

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
  const fileRef = useRef<HTMLInputElement>(null);

  const isAdmin = user?.role === 'admin';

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

  const handleExportCsv = async (entity: 'ips' | 'devices' | 'subnets') => {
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
          {(['ips', 'devices', 'subnets'] as const).map((entity) => (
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
    </div>
  );
};
