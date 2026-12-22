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
import { BackupSnapshotMeta } from '../types';

function formatBytes(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  return `${(bytes / 1024).toFixed(1)} KB`;
}

function summarizeRestored(restored: Record<string, number>): string {
  return `Restored ${restored.sites ?? 0} sites, ${restored.subnets ?? 0} subnets, ${restored.ip_addresses ?? 0} IPs, ${restored.devices ?? 0} devices.`;
}

export const SettingsPage: React.FC = () => {
  const { user, authEnabled } = useAuth();
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [snapshots, setSnapshots] = useState<BackupSnapshotMeta[]>([]);
  const [busySnapshot, setBusySnapshot] = useState(false);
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
    loadSnapshots().catch(() => {});
  }, [isAdmin]);

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setMessage('');
    try {
      await api.post('/auth/change-password', {
        current_password: currentPassword,
        new_password: newPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setMessage('Password updated successfully.');
    } catch (err: any) {
      setError(err.message || 'Failed to change password.');
    }
  };

  const handleExportJson = async () => {
    setError('');
    setMessage('');
    try {
      const dateTag = new Date().toISOString().slice(0, 10);
      await api.download('/backup/export', `coreipam_backup_${dateTag}.json`);
      setMessage('JSON backup downloaded.');
    } catch (err: any) {
      setError(err.message || 'Export failed.');
    }
  };

  const handleExportCsv = async (entity: 'ips' | 'devices' | 'subnets') => {
    setError('');
    setMessage('');
    try {
      const dateTag = new Date().toISOString().slice(0, 10);
      await api.download(`/backup/export/csv?entity=${entity}`, `coreipam_${entity}_${dateTag}.csv`);
      setMessage(`Exported ${entity} CSV.`);
    } catch (err: any) {
      setError(err.message || 'CSV export failed.');
    }
  };

  const handleImport = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    if (!confirm('Importing a JSON backup will replace all current IPAM data. Continue?')) {
      if (fileRef.current) fileRef.current.value = '';
      return;
    }
    setError('');
    setMessage('');
    try {
      const text = await file.text();
      const parsed = JSON.parse(text);
      const res = await api.post<{ status: string; restored: Record<string, number> }>('/backup/import', parsed);
      setMessage(summarizeRestored(res.restored || {}));
    } catch (err: any) {
      setError(err.message || 'Invalid backup file.');
    } finally {
      if (fileRef.current) fileRef.current.value = '';
    }
  };

  const handleCreateSnapshot = async () => {
    setError('');
    setMessage('');
    setBusySnapshot(true);
    try {
      const snap = await api.post<BackupSnapshotMeta>('/backup/snapshots');
      setMessage(`Created server snapshot: ${snap.filename}`);
      await loadSnapshots();
    } catch (err: any) {
      setError(err.message || 'Failed to create snapshot.');
    } finally {
      setBusySnapshot(false);
    }
  };

  const handleRestoreSnapshot = async (filename: string) => {
    if (!confirm(`Restore '${filename}'? This will replace all current IPAM data.`)) return;
    setError('');
    setMessage('');
    try {
      const res = await api.post<{ status: string; restored: Record<string, number> }>(
        `/backup/snapshots/${encodeURIComponent(filename)}/restore`
      );
      setMessage(summarizeRestored(res.restored || {}));
    } catch (err: any) {
      setError(err.message || 'Restore failed.');
    }
  };

  const handleDeleteSnapshot = async (filename: string) => {
    if (!confirm(`Delete snapshot '${filename}'?`)) return;
    setError('');
    setMessage('');
    try {
      await api.del(`/backup/snapshots/${encodeURIComponent(filename)}`);
      setMessage(`Deleted snapshot: ${filename}`);
      await loadSnapshots();
    } catch (err: any) {
      setError(err.message || 'Delete failed.');
    }
  };

  const handleSeed = async () => {
    setError('');
    setMessage('');
    try {
      const res = await api.post<{ status: string; seeded: Record<string, number> }>('/seed/homelab');
      if (res.seeded.skipped) {
        setMessage('Database already contains data. Sample seed skipped.');
      } else {
        setMessage('Loaded sample homelab dataset.');
      }
    } catch (err: any) {
      setError(err.message || 'Seed failed.');
    }
  };

  return (
    <div className="space-y-5 max-w-3xl">
      <div>
        <h1 className="text-xl font-semibold tracking-tight">Settings &amp; Backup</h1>
        <p className="text-xs text-[var(--fg-muted)]">Manage your account password, JSON/CSV exports, and server snapshots</p>
      </div>

      {message && <div className="p-3 rounded-lg border border-emerald-500/30 bg-emerald-500/15 text-emerald-400 text-xs">{message}</div>}
      {error && <div className="p-3 rounded-lg border border-rose-500/30 bg-rose-500/15 text-rose-400 text-xs">{error}</div>}

      {authEnabled && user && user.id !== 0 && (
        <form onSubmit={handlePasswordChange} className="rounded-xl border bg-[var(--surface)] p-5 space-y-3 text-xs">
          <div>
            <h2 className="text-sm font-semibold">Change My Password</h2>
            <p className="text-xs text-[var(--fg-muted)] mt-0.5">
              Signed in as <span className="font-mono text-[var(--fg)]">{user.username}</span>
            </p>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <label className="block">
              <span className="text-[var(--fg-muted)]">Current Password</span>
              <input required type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">New Password (min 8 chars)</span>
              <input required minLength={8} type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
            </label>
          </div>
          <button type="submit" className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-medium">
            <KeyRound className="w-3.5 h-3.5" /> Update Password
          </button>
        </form>
      )}

      <div className="rounded-xl border bg-[var(--surface)] p-5 space-y-4">
        <div>
          <h2 className="text-sm font-semibold">JSON Backup &amp; CSV Exports</h2>
          <p className="text-xs text-[var(--fg-muted)] mt-0.5">
            Download a full <span className="font-mono">coreipam-v1</span> JSON backup (sites, racks, VLANs, subnets, IPs, devices, links, SSIDs, VPNs, topology layouts) or export CSV tables.
          </p>
        </div>
        <div className="flex flex-wrap gap-2.5">
          <button onClick={handleExportJson} className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-medium">
            <Download className="w-3.5 h-3.5" /> Export JSON Backup
          </button>
          {isAdmin && (
            <>
              <button onClick={() => fileRef.current?.click()} className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border hover:bg-[var(--surface-2)] text-xs font-medium">
                <Upload className="w-3.5 h-3.5" /> Import JSON Backup
              </button>
              <input ref={fileRef} type="file" accept="application/json,.json" onChange={handleImport} className="hidden" />
            </>
          )}
        </div>
        <div className="pt-3 border-t flex flex-wrap items-center gap-2">
          <span className="text-[11px] text-[var(--fg-muted)] mr-1">Export CSV:</span>
          {(['ips', 'devices', 'subnets'] as const).map((entity) => (
            <button
              key={entity}
              onClick={() => handleExportCsv(entity)}
              className="inline-flex items-center gap-1.5 px-2.5 py-1.5 rounded-lg border bg-[var(--surface-2)]/50 hover:bg-[var(--surface-2)] text-[11px] font-medium capitalize"
            >
              <FileSpreadsheet className="w-3 h-3 text-emerald-400" /> {entity}
            </button>
          ))}
        </div>
      </div>

      {isAdmin ? (
        <>
          <div className="rounded-xl border bg-[var(--surface)] p-5 space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div>
                <h2 className="text-sm font-semibold">Server Snapshots</h2>
                <p className="text-xs text-[var(--fg-muted)] mt-0.5">
                  Save and restore timestamped JSON snapshots stored in the server <span className="font-mono">backups/</span> directory.
                </p>
              </div>
              <button
                onClick={handleCreateSnapshot}
                disabled={busySnapshot}
                className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-medium disabled:opacity-50"
              >
                <Camera className="w-3.5 h-3.5" /> {busySnapshot ? 'Saving...' : 'Create Snapshot'}
              </button>
            </div>

            {snapshots.length === 0 ? (
              <p className="text-xs text-[var(--fg-muted)] py-4 text-center border border-dashed rounded-lg">
                No server snapshots saved yet.
              </p>
            ) : (
              <div className="rounded-lg border overflow-x-auto">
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
                      <tr key={s.filename} className="hover:bg-[var(--surface-2)]/40">
                        <td className="px-3 py-2">
                          <div className="font-mono text-[11px] font-medium">{s.filename}</div>
                          <div className="text-[10px] text-[var(--fg-muted)]">{new Date(s.created_at).toLocaleString()}</div>
                        </td>
                        <td className="px-3 py-2 text-[var(--fg-muted)] font-mono text-[11px]">
                          {s.subnet_count}s · {s.ip_count}ip · {s.device_count}d
                        </td>
                        <td className="px-3 py-2 font-mono text-[11px] text-[var(--fg-muted)]">{formatBytes(s.size_bytes)}</td>
                        <td className="px-3 py-2 text-right whitespace-nowrap">
                          <button
                            onClick={() => api.download(`/backup/snapshots/${encodeURIComponent(s.filename)}`, s.filename)}
                            className="inline-flex p-1.5 rounded hover:bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)]"
                            title="Download"
                          >
                            <Download className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleRestoreSnapshot(s.filename)}
                            className="inline-flex p-1.5 rounded hover:bg-indigo-500/15 text-indigo-400"
                            title="Restore"
                          >
                            <RotateCcw className="w-3.5 h-3.5" />
                          </button>
                          <button
                            onClick={() => handleDeleteSnapshot(s.filename)}
                            className="inline-flex p-1.5 rounded hover:bg-rose-500/15 text-[var(--fg-muted)] hover:text-rose-400"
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

          <div className="rounded-xl border bg-[var(--surface)] p-5 space-y-3">
            <div>
              <h2 className="text-sm font-semibold">Sample Homelab Data</h2>
              <p className="text-xs text-[var(--fg-muted)] mt-0.5">
                Populates an example homelab (sites, 12U rack, 4 VLANs, subnets, Proxmox host with VMs/LXCs, links, SSIDs, and VPNs) if your database is empty.
              </p>
            </div>
            <button onClick={handleSeed} className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border border-indigo-500/40 text-indigo-400 hover:bg-indigo-500/15 text-xs font-medium">
              <Sparkles className="w-3.5 h-3.5" /> Load Sample Homelab Data
            </button>
          </div>
        </>
      ) : (
        <div className="rounded-xl border bg-[var(--surface)] p-5 text-xs text-[var(--fg-muted)]">
          Importing JSON backups, managing server snapshots, and loading sample data require the <span className="font-medium text-[var(--fg)]">admin</span> role.
        </div>
      )}
    </div>
  );
};
