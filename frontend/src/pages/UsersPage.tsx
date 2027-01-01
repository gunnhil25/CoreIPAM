import React, { useEffect, useState } from 'react';
import { KeyRound, Pencil, Plus, ShieldCheck, Trash2 } from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { User, UserRole } from '../types';
import { Badge } from '../components/Badge';
import { Modal } from '../components/Modal';
import { ConfirmModal } from '../components/ConfirmModal';

const ROLE_TONE: Record<UserRole, string> = {
  admin: 'deprecated',
  editor: 'static',
  viewer: 'neutral',
};

export const UsersPage: React.FC = () => {
  const { user: currentUser, authEnabled } = useAuth();
  const toast = useToast();
  const isAdmin = currentUser?.role === 'admin';

  // My Account password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [pwMessage, setPwMessage] = useState('');
  const [pwError, setPwError] = useState('');

  // Admin user directory state
  const [users, setUsers] = useState<User[]>([]);
  const [pageError, setPageError] = useState('');
  const [modalError, setModalError] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<User | null>(null);
  const [deletingUser, setDeletingUser] = useState<User | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('viewer');
  const [isActive, setIsActive] = useState(true);

  const load = async () => {
    setPageError('');
    try {
      setUsers(await api.get<User[]>('/users'));
    } catch (err: any) {
      setPageError(err.message);
    }
  };

  useEffect(() => {
    if (isAdmin) {
      load();
    }
  }, [isAdmin]);

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    setPwError('');
    setPwMessage('');
    if (newPassword !== confirmPassword) {
      setPwError('New password and confirmation do not match.');
      return;
    }
    setPwBusy(true);
    try {
      await api.post('/auth/change-password', {
        current_password: currentPassword,
        new_password: newPassword,
      });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPwMessage('Password updated successfully.');
      toast.success('Password updated');
    } catch (err: any) {
      setPwError(err.message || 'Failed to change password.');
    } finally {
      setPwBusy(false);
    }
  };

  const openCreate = () => {
    setModalError('');
    setUsername('');
    setEmail('');
    setFullName('');
    setPassword('');
    setRole('viewer');
    setIsActive(true);
    setCreateOpen(true);
  };

  const openEdit = (u: User) => {
    setModalError('');
    setEditing(u);
    setEmail(u.email || '');
    setFullName(u.full_name || '');
    setPassword('');
    setRole(u.role);
    setIsActive(u.is_active);
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setModalError('');
    try {
      await api.post('/users', {
        username: username.trim(),
        password,
        email: email.trim() || null,
        full_name: fullName.trim() || null,
        role,
        is_active: isActive,
      });
      toast.success(`Created user "${username.trim()}"`);
      setCreateOpen(false);
      await load();
    } catch (err: any) {
      setModalError(err.message);
    }
  };

  const handleUpdate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!editing) return;
    setModalError('');
    try {
      await api.put(`/users/${editing.id}`, {
        email: email.trim() || null,
        full_name: fullName.trim() || null,
        role,
        is_active: isActive,
        password: password || undefined,
      });
      toast.success(`Updated user "${editing.username}"`);
      setEditing(null);
      await load();
    } catch (err: any) {
      setModalError(err.message);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingUser) return;
    setDeleteBusy(true);
    try {
      await api.del(`/users/${deletingUser.id}`);
      toast.success(`Deleted user "${deletingUser.username}"`);
      setDeletingUser(null);
      await load();
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete user');
    } finally {
      setDeleteBusy(false);
    }
  };

  const isEditingSelf = editing?.id === currentUser?.id;

  return (
    <div className="space-y-5 max-w-5xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Users &amp; Access</h1>
          <p className="text-xs text-[var(--fg-muted)]">
            Manage your account password, user directory, and role-based access (admin, editor, viewer)
          </p>
        </div>
        {isAdmin && (
          <button
            onClick={openCreate}
            className="inline-flex items-center gap-1.5 px-3 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-medium shadow-sm active:scale-[0.98] transition-all"
          >
            <Plus className="w-3.5 h-3.5" /> Add User
          </button>
        )}
      </div>

      {/* My Account & Change Password */}
      <div className="rounded-2xl border bg-[var(--surface)] p-5 space-y-4 text-xs card-elevated">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold">My Account &amp; Password</h2>
            {currentUser ? (
              <p className="text-xs text-[var(--fg-muted)] mt-0.5">
                Signed in as <span className="font-mono text-[var(--fg)] font-medium">{currentUser.username}</span>
                {currentUser.full_name ? ` · ${currentUser.full_name}` : ''}
                {currentUser.email ? ` (${currentUser.email})` : ''}
              </p>
            ) : (
              <p className="text-xs text-[var(--fg-muted)] mt-0.5">Manage your sign-in password.</p>
            )}
          </div>
          {currentUser && <Badge label={currentUser.role} tone={ROLE_TONE[currentUser.role]} />}
        </div>

        {authEnabled && currentUser && currentUser.id !== 0 ? (
          <form onSubmit={handlePasswordChange} className="space-y-3 pt-1">
            {pwMessage && (
              <div className="p-2.5 rounded-lg border border-emerald-500/35 bg-emerald-500/15 text-emerald-800 dark:text-emerald-300">
                {pwMessage}
              </div>
            )}
            {pwError && (
              <div className="p-2.5 rounded-lg border border-rose-500/35 bg-rose-500/15 text-rose-800 dark:text-rose-300">
                {pwError}
              </div>
            )}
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
              disabled={pwBusy}
              className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white text-xs font-medium disabled:opacity-50"
            >
              <KeyRound className="w-3.5 h-3.5" /> {pwBusy ? 'Updating...' : 'Update Password'}
            </button>
          </form>
        ) : (
          <div className="flex items-center gap-2 p-3 rounded-xl border border-dashed bg-[var(--surface-2)]/40 text-[var(--fg-muted)]">
            <ShieldCheck className="w-4 h-4 shrink-0 text-indigo-500" />
            <span>
              Authentication is disabled (<span className="font-mono">COREIPAM_AUTH_ENABLED=false</span>), so local password changes are inactive.
            </span>
          </div>
        )}
      </div>

      {/* User Directory (Admin only) */}
      {isAdmin ? (
        <div className="space-y-3">
          <div>
            <h2 className="text-sm font-semibold">User Directory</h2>
            <p className="text-xs text-[var(--fg-muted)]">Create, edit, reset passwords, or deactivate accounts</p>
          </div>

          {pageError && (
            <div className="p-2.5 rounded-lg bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30 text-xs">
              {pageError}
            </div>
          )}

          <div className="rounded-2xl border bg-[var(--surface)] overflow-x-auto card-elevated">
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
                  <tr key={u.id} className="hover:bg-[var(--surface-2)]/45 transition-colors">
                    <td className="px-4 py-2.5 font-medium font-mono">
                      {u.username}
                      {u.id === currentUser?.id && (
                        <span className="ml-1.5 text-[10px] font-sans text-[var(--accent-fg)] font-semibold">(you)</span>
                      )}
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
                        className="inline-flex p-1.5 rounded-lg hover:bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)]"
                        title="Edit user"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        onClick={() => setDeletingUser(u)}
                        disabled={u.id === currentUser?.id}
                        className="inline-flex p-1.5 rounded-lg hover:bg-rose-500/15 text-[var(--fg-muted)] hover:text-rose-500 disabled:opacity-30 disabled:cursor-not-allowed"
                        title={u.id === currentUser?.id ? 'Cannot delete your own account' : 'Delete user'}
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border bg-[var(--surface)] p-4 text-xs text-[var(--fg-muted)] card-elevated">
          Viewing and managing other user accounts requires the{' '}
          <span className="font-medium text-[var(--fg)]">admin</span> role.
        </div>
      )}

      <Modal
        open={createOpen}
        onClose={() => {
          setCreateOpen(false);
          setModalError('');
        }}
        title="Add User"
      >
        <form onSubmit={handleCreate} className="space-y-3 text-xs">
          {modalError && (
            <div className="p-2.5 rounded-lg bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30">
              {modalError}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-[var(--fg-muted)]">Username *</span>
              <input
                required
                minLength={3}
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] font-mono outline-none"
              />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Role</span>
              <select
                value={role}
                onChange={(e) => setRole(e.target.value as UserRole)}
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]"
              >
                <option value="viewer">viewer</option>
                <option value="editor">editor</option>
                <option value="admin">admin</option>
              </select>
            </label>
            <label className="block col-span-2">
              <span className="text-[var(--fg-muted)]">Password (min 8 chars) *</span>
              <input
                required
                minLength={8}
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none"
              />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Full Name</span>
              <input
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none"
              />
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Email</span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none"
              />
            </label>
          </div>
          <label className="inline-flex items-center gap-2">
            <input type="checkbox" checked={isActive} onChange={(e) => setIsActive(e.target.checked)} />
            <span>Active account</span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setCreateOpen(false);
                setModalError('');
              }}
              className="px-3 py-1.5 rounded-lg border hover:bg-[var(--surface-2)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-3.5 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white font-medium"
            >
              Create User
            </button>
          </div>
        </form>
      </Modal>

      <Modal
        open={!!editing}
        onClose={() => {
          setEditing(null);
          setModalError('');
        }}
        title={`Edit ${editing?.username || ''}`}
      >
        <form onSubmit={handleUpdate} className="space-y-3 text-xs">
          {modalError && (
            <div className="p-2.5 rounded-lg bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30">
              {modalError}
            </div>
          )}
          <div className="grid grid-cols-2 gap-3">
            <label className="block">
              <span className="text-[var(--fg-muted)]">Role</span>
              <select
                value={role}
                disabled={isEditingSelf}
                onChange={(e) => setRole(e.target.value as UserRole)}
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] disabled:opacity-50"
                title={isEditingSelf ? 'You cannot demote your own active admin account' : undefined}
              >
                <option value="viewer">viewer</option>
                <option value="editor">editor</option>
                <option value="admin">admin</option>
              </select>
            </label>
            <label className="block">
              <span className="text-[var(--fg-muted)]">Full Name</span>
              <input
                value={fullName}
                onChange={(e) => setFullName(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none"
              />
            </label>
            <label className="block col-span-2">
              <span className="text-[var(--fg-muted)]">Email</span>
              <input
                type="email"
                value={email}
                onChange={(e) => setEmail(e.target.value)}
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none"
              />
            </label>
            <label className="block col-span-2">
              <span className="text-[var(--fg-muted)]">Reset Password (optional, min 8 chars)</span>
              <input
                minLength={8}
                type="password"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                placeholder="Leave blank to keep current password"
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none"
              />
            </label>
          </div>
          <label className="inline-flex items-center gap-2">
            <input
              type="checkbox"
              disabled={isEditingSelf}
              checked={isActive}
              onChange={(e) => setIsActive(e.target.checked)}
            />
            <span className={isEditingSelf ? 'opacity-60' : ''}>
              Active account{isEditingSelf ? ' (cannot disable your own account)' : ''}
            </span>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setEditing(null);
                setModalError('');
              }}
              className="px-3 py-1.5 rounded-lg border hover:bg-[var(--surface-2)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="px-3.5 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white font-medium"
            >
              Save Changes
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={!!deletingUser}
        title={deletingUser ? `Delete user "${deletingUser.username}"?` : 'Delete User'}
        description="This user will immediately lose access to CoreIPAM."
        busy={deleteBusy}
        onConfirm={handleConfirmDelete}
        onClose={() => setDeletingUser(null)}
      />
    </div>
  );
};
