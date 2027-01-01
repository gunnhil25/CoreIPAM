import React, { useEffect, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import {
  Ban,
  Download,
  Eye,
  KeyRound,
  Pencil,
  Plus,
  RotateCcw,
  Save,
  ShieldCheck,
  Trash2,
  UserCheck,
} from 'lucide-react';
import { api } from '../api/client';
import { useAuth } from '../context/AuthContext';
import { useToast } from '../context/ToastContext';
import { TokenResponse, User, UserRole } from '../types';
import { Badge } from '../components/Badge';
import { Modal } from '../components/Modal';
import { ConfirmModal } from '../components/ConfirmModal';

const ROLE_TONE: Record<UserRole, string> = {
  admin: 'deprecated',
  user: 'static',
};

export const UsersPage: React.FC = () => {
  const {
    user: currentUser,
    authEnabled,
    activeWorkspace,
    switchWorkspace,
    updateProfile,
    applyTokenResponse,
  } = useAuth();
  const toast = useToast();
  const navigate = useNavigate();
  const isAdmin = currentUser?.role === 'admin';

  // My Profile state
  const [myFullName, setMyFullName] = useState(currentUser?.full_name || '');
  const [myEmail, setMyEmail] = useState(currentUser?.email || '');
  const [profileBusy, setProfileBusy] = useState(false);
  const [profileMessage, setProfileMessage] = useState('');
  const [profileError, setProfileError] = useState('');

  // My Account password state
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [pwBusy, setPwBusy] = useState(false);
  const [pwMessage, setPwMessage] = useState('');
  const [pwError, setPwError] = useState('');

  // Admin registration setting
  const [allowRegistration, setAllowRegistration] = useState(false);
  const [regBusy, setRegBusy] = useState(false);

  // Admin user directory state
  const [users, setUsers] = useState<User[]>([]);
  const [pageError, setPageError] = useState('');
  const [modalError, setModalError] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [editing, setEditing] = useState<User | null>(null);
  const [resetPwUser, setResetPwUser] = useState<User | null>(null);
  const [resetPwValue, setResetPwValue] = useState('');
  const [resetPwBusy, setResetPwBusy] = useState(false);
  const [resetWsUser, setResetWsUser] = useState<User | null>(null);
  const [resetWsMode, setResetWsMode] = useState<'clean' | 'demo'>('clean');
  const [resetWsBusy, setResetWsBusy] = useState(false);
  const [deletingUser, setDeletingUser] = useState<User | null>(null);
  const [deleteBusy, setDeleteBusy] = useState(false);

  // Create/Edit form fields
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [fullName, setFullName] = useState('');
  const [password, setPassword] = useState('');
  const [role, setRole] = useState<UserRole>('user');
  const [seedMode, setSeedMode] = useState<'clean' | 'demo'>('clean');
  const [isActive, setIsActive] = useState(true);

  useEffect(() => {
    setMyFullName(currentUser?.full_name || '');
    setMyEmail(currentUser?.email || '');
  }, [currentUser?.id, currentUser?.full_name, currentUser?.email]);

  const load = async () => {
    setPageError('');
    try {
      const [userList, regCfg] = await Promise.all([
        api.get<User[]>('/users'),
        api.get<{ allow_registration: boolean }>('/users/settings'),
      ]);
      setUsers(userList);
      setAllowRegistration(Boolean(regCfg.allow_registration));
    } catch (err: any) {
      setPageError(err.message);
    }
  };

  useEffect(() => {
    if (isAdmin) {
      load();
    }
  }, [isAdmin]);

  const handleProfileSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setProfileError('');
    setProfileMessage('');
    setProfileBusy(true);
    try {
      await updateProfile({
        full_name: myFullName.trim() || null,
        email: myEmail.trim() || null,
      });
      setProfileMessage('Profile updated.');
      toast.success('Profile updated');
    } catch (err: any) {
      setProfileError(err.message || 'Failed to update profile.');
    } finally {
      setProfileBusy(false);
    }
  };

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
      const res = await api.post<Partial<TokenResponse> & { status: string }>('/auth/change-password', {
        current_password: currentPassword,
        new_password: newPassword,
      });
      if (res.access_token && res.user) {
        applyTokenResponse({
          access_token: res.access_token,
          token_type: res.token_type || 'bearer',
          user: res.user,
        });
      }
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      setPwMessage('Password updated successfully. Other active sessions have been signed out.');
      toast.success('Password updated');
    } catch (err: any) {
      setPwError(err.message || 'Failed to change password.');
    } finally {
      setPwBusy(false);
    }
  };

  const handleToggleRegistration = async () => {
    setRegBusy(true);
    try {
      const next = !allowRegistration;
      const res = await api.put<{ allow_registration: boolean }>('/users/settings', {
        allow_registration: next,
      });
      setAllowRegistration(res.allow_registration);
      toast.success(`Self-registration ${res.allow_registration ? 'enabled' : 'disabled'}`);
    } catch (err: any) {
      toast.error(err.message || 'Failed to update registration setting');
    } finally {
      setRegBusy(false);
    }
  };

  const openCreate = () => {
    setModalError('');
    setUsername('');
    setEmail('');
    setFullName('');
    setPassword('');
    setRole('user');
    setSeedMode('clean');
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
        seed_mode: seedMode,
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

  const handleToggleSuspend = async (u: User) => {
    try {
      await api.put(`/users/${u.id}`, { is_active: !u.is_active });
      toast.success(u.is_active ? `Suspended "${u.username}"` : `Reactivated "${u.username}"`);
      await load();
    } catch (err: any) {
      toast.error(err.message || 'Failed to update account status');
    }
  };

  const handleResetUserPassword = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetPwUser) return;
    setResetPwBusy(true);
    try {
      await api.post(`/users/${resetPwUser.id}/reset-password`, { new_password: resetPwValue });
      toast.success(`Reset password for "${resetPwUser.username}"`);
      setResetPwUser(null);
      setResetPwValue('');
      await load();
    } catch (err: any) {
      toast.error(err.message || 'Failed to reset password');
    } finally {
      setResetPwBusy(false);
    }
  };

  const handleExportUserWorkspace = async (u: User) => {
    try {
      const dateTag = new Date().toISOString().slice(0, 10);
      await api.download(`/users/${u.id}/export`, `coreipam_${u.username}_backup_${dateTag}.json`);
      toast.success(`Downloaded backup for "${u.username}"`);
    } catch (err: any) {
      toast.error(err.message || 'Failed to export user workspace');
    }
  };

  const handleResetUserWorkspace = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!resetWsUser) return;
    setResetWsBusy(true);
    try {
      await api.post(`/users/${resetWsUser.id}/reset-workspace`, {
        mode: resetWsMode,
        create_pre_snapshot: true,
      });
      toast.success(`Reset "${resetWsUser.username}" workspace (${resetWsMode})`);
      setResetWsUser(null);
    } catch (err: any) {
      toast.error(err.message || 'Failed to reset workspace');
    } finally {
      setResetWsBusy(false);
    }
  };

  const handleConfirmDelete = async () => {
    if (!deletingUser) return;
    setDeleteBusy(true);
    try {
      await api.del(`/users/${deletingUser.id}`);
      if (activeWorkspace?.id === deletingUser.id) {
        switchWorkspace(null);
      }
      toast.success(`Deleted user "${deletingUser.username}" and workspace`);
      setDeletingUser(null);
      await load();
    } catch (err: any) {
      toast.error(err.message || 'Failed to delete user');
    } finally {
      setDeleteBusy(false);
    }
  };

  const handleOpenWorkspace = (u: User) => {
    if (u.id === currentUser?.id) {
      switchWorkspace(null);
      toast.info('Switched back to your own CoreIPAM instance');
    } else {
      switchWorkspace({
        id: u.id,
        username: u.username,
        full_name: u.full_name,
        role: u.role,
      });
      toast.info(`Viewing @${u.username}'s CoreIPAM instance`);
    }
    navigate('/');
  };

  const isEditingSelf = editing?.id === currentUser?.id;

  return (
    <div className="space-y-5 max-w-6xl">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h1 className="text-xl font-semibold tracking-tight">Users &amp; Access</h1>
          <p className="text-xs text-[var(--fg-muted)]">
            Manage your profile, password, isolated CoreIPAM workspaces, and accounts (user / admin)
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

      {/* My Account, Profile & Change Password */}
      <div className="rounded-2xl border bg-[var(--surface)] p-5 space-y-5 text-xs card-elevated">
        <div className="flex flex-wrap items-start justify-between gap-3">
          <div>
            <h2 className="text-sm font-semibold">My Account &amp; Security</h2>
            {currentUser ? (
              <p className="text-xs text-[var(--fg-muted)] mt-0.5">
                Signed in as <span className="font-mono text-[var(--fg)] font-medium">{currentUser.username}</span>
                {currentUser.full_name ? ` · ${currentUser.full_name}` : ''}
                {currentUser.email ? ` (${currentUser.email})` : ''}
              </p>
            ) : (
              <p className="text-xs text-[var(--fg-muted)] mt-0.5">Manage your profile and password.</p>
            )}
          </div>
          {currentUser && <Badge label={currentUser.role} tone={ROLE_TONE[currentUser.role]} />}
        </div>

        {authEnabled && currentUser && currentUser.id !== 0 ? (
          <div className="space-y-5">
            {/* Profile Details Form */}
            <form onSubmit={handleProfileSave} className="space-y-3">
              {profileMessage && (
                <div className="p-2.5 rounded-lg border border-emerald-500/35 bg-emerald-500/15 text-emerald-800 dark:text-emerald-300">
                  {profileMessage}
                </div>
              )}
              {profileError && (
                <div className="p-2.5 rounded-lg border border-rose-500/35 bg-rose-500/15 text-rose-800 dark:text-rose-300">
                  {profileError}
                </div>
              )}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <label className="block">
                  <span className="text-[var(--fg-muted)]">Full Name</span>
                  <input
                    value={myFullName}
                    onChange={(e) => setMyFullName(e.target.value)}
                    placeholder="Your display name"
                    className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none"
                  />
                </label>
                <label className="block">
                  <span className="text-[var(--fg-muted)]">Email</span>
                  <input
                    type="email"
                    value={myEmail}
                    onChange={(e) => setMyEmail(e.target.value)}
                    placeholder="you@home.lan"
                    className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none"
                  />
                </label>
              </div>
              <button
                type="submit"
                disabled={profileBusy}
                className="inline-flex items-center gap-2 px-3.5 py-2 rounded-lg border bg-[var(--surface-2)] hover:border-indigo-500/40 text-xs font-medium disabled:opacity-50"
              >
                <Save className="w-3.5 h-3.5" /> {profileBusy ? 'Saving...' : 'Save Profile'}
              </button>
            </form>

            {/* Change Password Form */}
            <form onSubmit={handlePasswordChange} className="space-y-3 pt-4 border-t">
              <div className="font-semibold text-[var(--fg)]">Change My Password</div>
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
          </div>
        ) : (
          <div className="flex items-center gap-2 p-3 rounded-xl border border-dashed bg-[var(--surface-2)]/40 text-[var(--fg-muted)]">
            <ShieldCheck className="w-4 h-4 shrink-0 text-indigo-500" />
            <span>
              Authentication is disabled (<span className="font-mono">COREIPAM_AUTH_ENABLED=false</span>), so local
              profile and password changes are inactive.
            </span>
          </div>
        )}
      </div>

      {/* Admin Controls & User Directory */}
      {isAdmin ? (
        <div className="space-y-4">
          {/* Self-Registration Toggle */}
          <div className="rounded-2xl border bg-[var(--surface)] p-4 flex flex-wrap items-center justify-between gap-3 text-xs card-elevated">
            <div>
              <div className="font-semibold text-[var(--fg)]">Allow Self-Registration on Login Page</div>
              <p className="text-[11px] text-[var(--fg-muted)] mt-0.5">
                When enabled, anyone with access to this URL can register a <span className="font-mono">user</span>{' '}
                account with their own isolated CoreIPAM instance.
              </p>
            </div>
            <button
              type="button"
              role="switch"
              disabled={regBusy}
              aria-checked={allowRegistration}
              onClick={handleToggleRegistration}
              className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition-colors disabled:opacity-50 ${
                allowRegistration ? 'bg-indigo-500' : 'bg-[var(--surface-2)] border'
              }`}
            >
              <span
                className={`inline-block h-3.5 w-3.5 rounded-full bg-white shadow transition-transform ${
                  allowRegistration ? 'translate-x-4.5' : 'translate-x-1'
                }`}
              />
            </button>
          </div>

          <div>
            <h2 className="text-sm font-semibold">User Directory</h2>
            <p className="text-xs text-[var(--fg-muted)]">
              Create, suspend, promote/demote, reset passwords, export/reset data, or open any user&apos;s CoreIPAM instance
            </p>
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
                {users.map((u) => {
                  const isSelf = u.id === currentUser?.id;
                  const isViewing =
                    (isSelf && !activeWorkspace) || (activeWorkspace?.id === u.id);
                  return (
                    <tr key={u.id} className="hover:bg-[var(--surface-2)]/45 transition-colors">
                      <td className="px-4 py-2.5 font-medium font-mono">
                        {u.username}
                        {isSelf && (
                          <span className="ml-1.5 text-[10px] font-sans text-[var(--accent-fg)] font-semibold">
                            (you)
                          </span>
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
                        <Badge label={u.is_active ? 'active' : 'suspended'} tone={u.is_active ? 'active' : 'reserved'} />
                      </td>
                      <td className="px-4 py-2.5 text-[var(--fg-muted)]">
                        {u.last_login_at ? new Date(u.last_login_at).toLocaleString() : 'Never'}
                      </td>
                      <td className="px-4 py-2.5 text-right whitespace-nowrap space-x-0.5">
                        <button
                          onClick={() => handleOpenWorkspace(u)}
                          className={`inline-flex p-1.5 rounded-lg transition-colors ${
                            isViewing
                              ? 'bg-indigo-500/15 text-[var(--accent-fg)]'
                              : 'hover:bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)]'
                          }`}
                          title={isSelf ? 'Open my instance' : `Open @${u.username}'s CoreIPAM instance`}
                        >
                          <Eye className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleExportUserWorkspace(u)}
                          className="inline-flex p-1.5 rounded-lg hover:bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)]"
                          title={`Export @${u.username}'s JSON backup`}
                        >
                          <Download className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => {
                            setResetPwUser(u);
                            setResetPwValue('');
                          }}
                          className="inline-flex p-1.5 rounded-lg hover:bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)]"
                          title={`Reset password for @${u.username}`}
                        >
                          <KeyRound className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => {
                            setResetWsUser(u);
                            setResetWsMode('clean');
                          }}
                          className="inline-flex p-1.5 rounded-lg hover:bg-amber-500/15 text-[var(--fg-muted)] hover:text-amber-500"
                          title={`Reset @${u.username}'s workspace`}
                        >
                          <RotateCcw className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => handleToggleSuspend(u)}
                          disabled={isSelf}
                          className="inline-flex p-1.5 rounded-lg hover:bg-amber-500/15 text-[var(--fg-muted)] hover:text-amber-500 disabled:opacity-30 disabled:cursor-not-allowed"
                          title={
                            isSelf
                              ? 'Cannot suspend your own account'
                              : u.is_active
                              ? `Suspend @${u.username}`
                              : `Reactivate @${u.username}`
                          }
                        >
                          {u.is_active ? <Ban className="w-3.5 h-3.5" /> : <UserCheck className="w-3.5 h-3.5 text-emerald-500" />}
                        </button>
                        <button
                          onClick={() => openEdit(u)}
                          className="inline-flex p-1.5 rounded-lg hover:bg-[var(--surface-2)] text-[var(--fg-muted)] hover:text-[var(--fg)]"
                          title="Edit user"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                        </button>
                        <button
                          onClick={() => setDeletingUser(u)}
                          disabled={isSelf}
                          className="inline-flex p-1.5 rounded-lg hover:bg-rose-500/15 text-[var(--fg-muted)] hover:text-rose-500 disabled:opacity-30 disabled:cursor-not-allowed"
                          title={isSelf ? 'Cannot delete your own account' : 'Delete user and workspace'}
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="rounded-2xl border bg-[var(--surface)] p-4 text-xs text-[var(--fg-muted)] card-elevated">
          Your CoreIPAM workspace is isolated to your account. You have full control over your own inventory,
          imports, exports, and snapshots. Contact an administrator for account management.
        </div>
      )}

      {/* Add User Modal */}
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
                <option value="user">user</option>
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
            <label className="block col-span-2">
              <span className="text-[var(--fg-muted)]">Initial Workspace</span>
              <select
                value={seedMode}
                onChange={(e) => setSeedMode(e.target.value as 'clean' | 'demo')}
                className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]"
              >
                <option value="clean">Empty workspace</option>
                <option value="demo">Preload sample homelab data</option>
              </select>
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

      {/* Edit User Modal */}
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
                <option value="user">user</option>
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
              Active account{isEditingSelf ? ' (cannot suspend your own account)' : ''}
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

      {/* Admin Reset Password Modal */}
      <Modal
        open={!!resetPwUser}
        onClose={() => {
          setResetPwUser(null);
          setResetPwValue('');
        }}
        title={resetPwUser ? `Reset Password for ${resetPwUser.username}` : 'Reset Password'}
      >
        <form onSubmit={handleResetUserPassword} className="space-y-3 text-xs">
          <p className="text-[var(--fg-muted)]">
            Setting a new password immediately signs <span className="font-mono text-[var(--fg)]">{resetPwUser?.username}</span> out of all active sessions.
          </p>
          <label className="block">
            <span className="text-[var(--fg-muted)]">New Password (min 8 chars) *</span>
            <input
              required
              autoFocus
              minLength={8}
              type="password"
              value={resetPwValue}
              onChange={(e) => setResetPwValue(e.target.value)}
              className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)] outline-none"
            />
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => {
                setResetPwUser(null);
                setResetPwValue('');
              }}
              className="px-3 py-1.5 rounded-lg border hover:bg-[var(--surface-2)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={resetPwBusy}
              className="px-3.5 py-1.5 rounded-lg bg-indigo-500 hover:bg-indigo-600 text-white font-medium disabled:opacity-50"
            >
              {resetPwBusy ? 'Resetting...' : 'Reset Password'}
            </button>
          </div>
        </form>
      </Modal>

      {/* Admin Reset User Workspace Modal */}
      <Modal
        open={!!resetWsUser}
        onClose={() => setResetWsUser(null)}
        title={resetWsUser ? `Reset ${resetWsUser.username}'s Workspace` : 'Reset Workspace'}
      >
        <form onSubmit={handleResetUserWorkspace} className="space-y-3 text-xs">
          <p className="text-[var(--fg-muted)]">
            An automatic safety snapshot will be saved in <span className="font-mono text-[var(--fg)]">{resetWsUser?.username}</span>&apos;s snapshot folder before clearing their inventory.
          </p>
          <label className="block">
            <span className="text-[var(--fg-muted)]">After Reset</span>
            <select
              value={resetWsMode}
              onChange={(e) => setResetWsMode(e.target.value as 'clean' | 'demo')}
              className="mt-1 w-full px-3 py-2 rounded-lg border bg-[var(--surface-2)]"
            >
              <option value="clean">Empty workspace</option>
              <option value="demo">Preload sample homelab data</option>
            </select>
          </label>
          <div className="flex justify-end gap-2 pt-2">
            <button
              type="button"
              onClick={() => setResetWsUser(null)}
              className="px-3 py-1.5 rounded-lg border hover:bg-[var(--surface-2)]"
            >
              Cancel
            </button>
            <button
              type="submit"
              disabled={resetWsBusy}
              className="px-3.5 py-1.5 rounded-lg bg-rose-500 hover:bg-rose-600 text-white font-medium disabled:opacity-50"
            >
              {resetWsBusy ? 'Resetting...' : 'Reset Workspace'}
            </button>
          </div>
        </form>
      </Modal>

      <ConfirmModal
        open={!!deletingUser}
        title={deletingUser ? `Delete user "${deletingUser.username}"?` : 'Delete User'}
        description="This permanently deletes the account, their isolated CoreIPAM workspace database, and all of their snapshots."
        busy={deleteBusy}
        onConfirm={handleConfirmDelete}
        onClose={() => setDeletingUser(null)}
      />
    </div>
  );
};
