import React, { useEffect, useState } from 'react';
import { Pencil, Plus, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { User, UserRole } from '../types';
import { Badge } from '../components/Badge';
import { Modal } from '../components/Modal';
import { EmptyState } from '../components/EmptyState';

const ROLE_TONE: Record<UserRole, string> = {
  admin: 'deprecated',
  editor: 'static',
  viewer: 'neutral',
};

export const UsersPage: React.FC = () => {
  const { user: currentUser } = useAuth();
  const [users, setUsers] = useState<User[]>([]);
  const [error, setError] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<User | null>(null);

  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('viewer');
  const [isActive, setIsActive] = useState(true);

  const load = async () => {
    setError('');
    try {
      setUsers(await api.get<User[]>('/users'));
    } catch (err: any) {
      setError(err.message);
    }
  };

  useEffect(() => {
    if (currentUser?.role === 'admin') {
      load().catch(() => {});
    }
  }, [currentUser?.role]);

  if (currentUser?.role !== 'admin') {
    return (
      <EmptyState
        title="Admin Access Required"
        description="Only administrators can manage users and roles."
      />
    );
  }

  const openCreate = () => {
    setError('');
    setUsername('');
    setEmail('');
    setFullName('');
    setPassword('');
    setRole('viewer');
    setIsActive(true);
    setCreateOpen(true);
  };

  const openEdit = (u: User) => {
    setError('');
    setEditing(u);
    setEmail(u.email || '');
    setFullName(u.full_name || '');
    setPassword('');
    setRole(u.role);
    setIsActive(u.is_active);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      await api.post('/users', {
        username,
        password,
        email: email || null,
        full_name: fullName || null,
        role,
        is_active: isActive,
      });
      setCreateOpen(false);
      await load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setError('');
    try {
      await api.put(`/users/${editing.id}`, {
        email: email || null,
        full_name: fullName || null,
        role,
        is_active: isActive,
        password: password || undefined,
      });
      setEditing(null);
      await load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  const handleDelete = async (u: User) => {
    if (!confirm(`Delete user '${u.username}'?`)) return;
    setError('');
    try {
      await api.del(`/users/${u.id}`);
      await load();
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Users &amp; Access</h1>
          <p className="text-xs text-[var(--fg-muted)]">Manage accounts and role-based access (admin, editor, viewer)</p>
        </div>
        <button
          onClick={openCreate}
          className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-medium"
        >
          <Plus className="w-3.5 h-3.5" /> Add User
        </button>
      </div>

      {error && !createOpen && !editing && (
        <div className="p-2.5 rounded-lg bg-rose-500/15 text-rose-400 border border-rose-500/30 text-xs">{error}</div>
      )}

      <div className="rounded-xl border bg-[var(--surface)] overflow-x-auto">
        <table className="w-full text-left text-xs">
          <thead className="border-b bg-[var(--surface-2)]/60 text-[var(--fg-muted)]">
            <tr>
              <th className="px-4 py-2.5 font-medium">Username</th>
              <th className="px-4 py-2.5 font-medium">Name / Email</th>
              <th className="px-4 py-2.5 font-medium">Role</th>
              <th className="px-4 py-2.5 font-medium">Status</th>
              <th className="px-4 py-2.5 font-medium">Last Login</th>
              <th className="px-4 py-2.5 font-medium text-right">Actions</th>
            </tr>
          </thead>
          <tbody className="divide-y">
            {users.map((u) => (
              <tr key={u.id} className="hover:bg-[var(--surface-2)]/40">
                <td className="px-4 py-2.5 font-medium font-mono">
                  {u.username}
                  {u.id === currentUser?.id && <span className="ml-1.5 text-[10px] font-sans text-indigo-400">(you)</span>}
                </td>
                <td className="px-4 py-2.5">
                  <div>{u.full_name || '—'}</div>
                  {u.email && <div className="text-[11px] text-[var(--fg-muted)]">{u.email}</div>}
                </td>
                <td className="px-4 py-2.5">
                  <Badge label={u.role} tone={ROLE_TONE[u.role]} />
                </td>
                <td className="px-4 py-2.5">
                  <Badge label={u.is_active ? 'active' : 'disabled'} tone={u.is_active ? 'active' : 'reserved'} />
                </td>
                <td className="px-4 py-2.5 text-[var(--fg-muted)]">
                  {u.last_login_at ? new Date(u.last_login_at).toLocaleString() : 'Never'}
                </td>
                <td className="px-4 py-2.5 text-right whitespace-nowrap">
                  <button
                    onClick={() => openEdit(u)}
                    className="inline-flex p-1.5 rounded hover:bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)]"
                    title="Edit user"
                  >
                    <Pencil className="w-3.5 h-3.5" />
                  </button>
                  <button
                    onClick={() => handleDelete(u)}
                    disabled={u.id === currentUser?.id}
                    className="inline-flex p-1.5 rounded hover:bg-rose-500/15 text-[var(--fg-muted)] hover:text-rose-400 disabled:opacity-30"
                    title="Delete user"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <Modal open={createOpen} onClose={() => setCreateOpen(false)} title="Add User">
        <form onSubmit={handleCreate} className="space-y-3 text-xs">
          {error && <div className="p-2.5 rounded-lg bg-rose-500/15 text-rose-400 border border-rose-500/30">{error}</div>}
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-[var(--fg-muted)]">Username *</span>
              <input required minLength={3} value={username} onChange={(e) => setUsername(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono" />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Role</span>
              <select value={role} onChange={(e) => setRole(e.target.value as UserRole)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]">
                <option value="viewer">viewer</option>
                <option value="editor">editor</option>
                <option value="admin">admin</option>
              </select>
            </label>
            <label className="block col-span-2">
              <span className="text-[var(--fg-muted)]">Password (min 8 chars) *</span>
              <input required minLength={8} type="password" value={password} onChange={(e) => setPassword(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Full Name</span>
              <input value={fullName} onChange={(e) => setFullName(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Email</span>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
            </label>
          </div>
          <label className="inline-flex items-center gap-2">
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
            <span>Active account</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setCreateOpen(false)} className="px-3 py-1.5 rounded-lg border">Cancel</button>
            <button type="submit" className="px-3 py-1.5 rounded-lg bg-indigo-500 text-white">Create User</button>
          </div>
        </form>
      </Modal>

      <Modal open={!!editing} onClose={() => setEditing(null)} title={`Edit ${editing?.username || ''}`}>
        <form onSubmit={handleUpdate} className="space-y-3 text-xs">
          {error && <div className="p-2.5 rounded-lg bg-rose-500/15 text-rose-400 border border-rose-500/30">{error}</div>}
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-[var(--fg-muted)]">Role</span>
              <select value={role} onChange={(e) => setRole(e.target.value as UserRole)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]">
                <option value="viewer">viewer</option>
                <option value="editor">editor</option>
                <option value="admin">admin</option>
              </select>
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Full Name</span>
              <input value={fullName} onChange={(e) => setFullName(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
            </label>
            <label className="block col-span-2">
              <span className="text-[var(--fg-muted)]">Email</span>
              <input type="email" value={email} onChange={(e) => setEmail(e.target.value)} className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
            </label>
            <label className="block col-span-2">
              <span className="text-[var(--fg-muted)]">Reset Password (optional, min 8 chars)</span>
              <input minLength={8} type="password" value={password} onChange={(e) => setPassword(e.target.value)} placeholder="Leave blank to keep current password" className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]" />
            </label>
          </div>
          <label className="inline-flex items-center gap-2">
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
            <span>Active account</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button type="button" onClick={() => setEditing(null)} className="px-3 py-1.5 rounded-lg border">Cancel</button>
            <button type="submit" className="px-3 py-1.5 rounded-lg bg-indigo-500 text-white">Save Changes</button>
          </div>
        </form>
      </Modal>
    </div>
  );
};
